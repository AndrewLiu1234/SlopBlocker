// Block bookkeeping. `api` is chrome-shaped: the real `chrome` in the extension, a fake in tests.
//
// storage.local:
//   blocks:     { [key]: { endTime, ruleIds: [redirectId, blockId] } }  key = site or 'youtube.com/shorts' (target.js);
//               a Shorts block uses only redirectId
//   nextRuleId: integer, starts at 1

import { parseKey } from './target.js';

const SUBRESOURCE_TYPES = [
  'sub_frame', 'xmlhttprequest', 'script', 'stylesheet', 'image', 'media',
  'font', 'websocket', 'object', 'ping', 'other',
];
const ALARM_PREFIX = 'unblock:';

export const alarmName = (domain) => ALARM_PREFIX + domain;
export const domainFromAlarm = (name) =>
  typeof name === 'string' && name.startsWith(ALARM_PREFIX) ? name.slice(ALARM_PREFIX.length) : null;

// Serialise every change so two quick BLOCK NOW clicks can't hand out the same rule ids.
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

async function readState(api) {
  const { blocks = {}, nextRuleId = 1 } = await api.storage.local.get(['blocks', 'nextRuleId']);
  return { blocks, nextRuleId };
}

// `key` is a site ("youtube.com") or a path block ("youtube.com/shorts", see target.js).
function rulesFor(api, key, [redirectId, blockId]) {
  // '\\0' is the whole original URL; it goes after '#' so the BLOCKED page can return to it exactly.
  const lockedPage = api.runtime.getURL('locked.html') + '?d=' + encodeURIComponent(key) + '#\\0';
  const { domain, path } = parseKey(key);
  if (path) {
    // Path blocks only stop those pages from opening; the rest of the site (and its data) keeps working.
    const host = domain.replace(/\./g, '\\.');
    const p = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return [{
      id: redirectId,
      priority: 1,
      action: { type: 'redirect', redirect: { regexSubstitution: lockedPage } },
      condition: { regexFilter: `^https?://([^/]*\\.)?${host}${p}([/?#].*)?$`, requestDomains: [domain], resourceTypes: ['main_frame'] },
    }];
  }
  return [
    {
      id: redirectId,
      priority: 2, // beats a Shorts redirect (priority 1) so a full-site block is the one shown
      action: { type: 'redirect', redirect: { regexSubstitution: lockedPage } },
      condition: { regexFilter: '^.*$', requestDomains: [domain], resourceTypes: ['main_frame'] },
    },
    {
      id: blockId,
      priority: 1,
      action: { type: 'block' },
      condition: { requestDomains: [domain], resourceTypes: SUBRESOURCE_TYPES },
    },
  ];
}

export async function getBlock(api, domain) {
  const { blocks } = await readState(api);
  return blocks[domain] ?? null;
}

/** Blocks `domain` until at least now + durationMs. Never shortens an existing block. */
export function startBlock(api, domain, durationMs, now) {
  return applyBlock(api, domain, durationMs, (existing) =>
    Math.max(existing?.endTime ?? 0, now + durationMs));
}

/** Adds durationMs on top of the time left. If the block already ran out, starts a new one from now. */
export function addTime(api, domain, durationMs, now) {
  return applyBlock(api, domain, durationMs, (existing) =>
    (existing && existing.endTime > now ? existing.endTime : now) + durationMs);
}

function applyBlock(api, domain, durationMs, computeEnd) {
  return serial(async () => {
    if (!domain) throw new Error('No site to block.');
    if (!(durationMs > 0)) throw new Error('Set a time greater than 0.');
    const state = await readState(api);
    const existing = state.blocks[domain];
    const endTime = computeEnd(existing);
    let ruleIds = existing?.ruleIds;
    if (!ruleIds) {
      ruleIds = [state.nextRuleId, state.nextRuleId + 1];
      state.nextRuleId += 2;
    }
    state.blocks[domain] = { endTime, ruleIds };
    await api.storage.local.set({ blocks: state.blocks, nextRuleId: state.nextRuleId });
    await api.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: ruleIds,
      addRules: rulesFor(api, domain, ruleIds),
    });
    await api.alarms.create(alarmName(domain), { when: endTime });
    return { endTime };
  });
}

async function removeBlock(api, blocks, domain) {
  const entry = blocks[domain];
  if (entry) await api.declarativeNetRequest.updateDynamicRules({ removeRuleIds: entry.ruleIds });
  delete blocks[domain];
  await api.alarms.clear(alarmName(domain));
}

export function endBlock(api, domain) {
  return serial(async () => {
    const { blocks } = await readState(api);
    await removeBlock(api, blocks, domain);
    await api.storage.local.set({ blocks });
  });
}

/** Ends expired blocks; makes sure active ones have their rules and alarm. Safe to call any time. */
//
// With incognito in split mode a second service worker shares storage and rules but not this file's
// queue, so this never writes back a stale copy: it reads the rules first, then re-reads `blocks`
// (a block is always stored before its rules are added), only adds/removes what differs, and only
// writes `blocks` when something actually expired.
export function syncBlocks(api, now) {
  return serial(async () => {
    const current = await api.declarativeNetRequest.getDynamicRules();
    const { blocks } = await readState(api);
    const active = Object.entries(blocks).filter(([, e]) => e.endTime > now);
    const expired = Object.keys(blocks).filter((d) => blocks[d].endTime <= now);

    const keep = new Set(active.flatMap(([, e]) => e.ruleIds));
    const have = new Set(current.map((r) => r.id));
    const removeRuleIds = current.map((r) => r.id).filter((id) => !keep.has(id));
    const addRules = active.flatMap(([d, e]) => rulesFor(api, d, e.ruleIds)).filter((r) => !have.has(r.id));
    if (removeRuleIds.length || addRules.length) {
      try {
        await api.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
      } catch {
        // The other worker added the same missing rule first; just drop the strays.
        await api.declarativeNetRequest.updateDynamicRules({ removeRuleIds });
      }
    }

    if (expired.length) {
      for (const d of expired) await api.alarms.clear(alarmName(d));
      const fresh = (await readState(api)).blocks; // only drop entries that are still expired
      for (const d of expired) if (fresh[d] && fresh[d].endTime <= now) delete fresh[d];
      await api.storage.local.set({ blocks: fresh });
    }
    for (const [domain, entry] of active) {
      await api.alarms.create(alarmName(domain), { when: entry.endTime });
    }
  });
}

/** Alarm handler: only ends blocks whose time has really passed, so a just-extended block survives a late alarm. */
export function handleAlarm(api, name, now) {
  if (!domainFromAlarm(name)) return Promise.resolve();
  return syncBlocks(api, now);
}
