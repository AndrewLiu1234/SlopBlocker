// Service worker: the only place block state changes.
import { startBlock, addTime, syncBlocks, handleAlarm } from './blocks.js';
import { getBaseDomain, isBlockableUrl } from './domain.js';
import { normalizeKey } from './target.js';
import { findBlockedDomain, planReopen, lockedPageUrl, rememberTitle, isPrivateTab } from './tabcheck.js';

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  (async () => {
    if (msg?.type === 'block') {
      if (msg.tab) await rememberTab(msg.tab);
      const domain = normalizeKey(msg.domain); // a site or the YouTube Shorts key
      const { endTime } = await startBlock(chrome, domain, Number(msg.durationMs), Date.now());
      return { ok: true, endTime };
    }
    if (msg?.type === 'addTime') {
      const domain = normalizeKey(msg.domain); // a site or the YouTube Shorts key
      const { endTime } = await addTime(chrome, domain, Number(msg.durationMs), Date.now());
      return { ok: true, endTime };
    }
    if (msg?.type === 'sync') {
      await syncBlocks(chrome, Date.now());
      return { ok: true };
    }
    return { ok: false, error: 'Unknown message.' };
  })().then(reply, (err) => reply({ ok: false, error: String(err?.message ?? err) }));
  return true; // reply asynchronously
});

chrome.alarms.onAlarm.addListener((alarm) => handleAlarm(chrome, alarm.name, Date.now()));

// Incognito runs in split mode: a second copy of this worker shares the block list but maybe not
// its alarms or rules. Whenever the list changes (from either copy), make sure this copy has the
// rules and an end-time alarm for every active block. syncBlocks only writes when something
// expired, so this settles after at most one extra pass.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.blocks) syncBlocks(chrome, Date.now()).catch(() => {});
});

chrome.runtime.onStartup.addListener(async () => {
  await syncBlocks(chrome, Date.now());
  await forgetMissingLockedTabs(); // after a browser restart old tab ids mean nothing
});
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await syncBlocks(chrome, Date.now());
  if (reason === 'update') await reopenLockedTabs(); // includes reloading the extension
});

// --- Remember what pages look like, so a BLOCKED tab can look identical to the real one. ---
// urlTitles: { url: title } for recent pages. sites: { domain: { title, url } } from each site's home page.
let cacheQueue = Promise.resolve();
function rememberTab(tab) {
  if (isPrivateTab(tab) || tab?.id == null || tab.id < 0 || !isBlockableUrl(tab.url) || !tab.title) return Promise.resolve();
  const run = cacheQueue.then(async () => {
    const { urlTitles = {}, sites = {} } = await chrome.storage.local.get(['urlTitles', 'sites']);
    const nextTitles = rememberTitle(urlTitles, tab.url, tab.title);
    const u = new URL(tab.url);
    const domain = getBaseDomain(u.hostname);
    const isHome = u.pathname === '/' && !u.search && nextTitles[tab.url];
    const nextSites = isHome ? { ...sites, [domain]: { title: tab.title, url: tab.url } } : sites;
    await chrome.storage.local.set({ urlTitles: nextTitles, sites: nextSites });
  });
  cacheQueue = run.catch(() => {});
  return run;
}

// --- Lock already-open tabs: check a tab whenever you enter it or its address changes. ---
async function lockTabIfBlocked(tab) {
  if (tab?.id == null || tab.id < 0 || !tab.url) return;
  const { blocks } = await chrome.storage.local.get('blocks');
  const domain = findBlockedDomain(tab.url, blocks, Date.now());
  if (!domain) return;
  const url = lockedPageUrl(chrome.runtime.getURL(''), domain, tab.url, tab.title);
  try { await chrome.tabs.update(tab.id, { url }); } catch {} // tab may have closed
}

async function lockActiveTab(windowId) {
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (tab) { await rememberTab(tab); await lockTabIfBlocked(tab); }
}

// Switching to a tab.
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try { const tab = await chrome.tabs.get(tabId); await rememberTab(tab); await lockTabIfBlocked(tab); } catch {}
});
// Address changes, including in-page navigation (e.g. clicking around YouTube without a reload).
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.title || changeInfo.url) await rememberTab(tab).catch(() => {});
  if (changeInfo.url) {
    if (!changeInfo.url.startsWith(chrome.runtime.getURL('locked.html'))) {
      chrome.storage.local.remove('locked:' + tabId).catch(() => {});
    }
    // The title still belongs to the previous page here, so don't pass it on.
    lockTabIfBlocked({ ...tab, id: tabId, url: changeInfo.url, title: '' });
  }
});
chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.local.remove('locked:' + tabId).catch(() => {});
});
// Switching back to a Chrome window.
chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId !== chrome.windows.WINDOW_ID_NONE) lockActiveTab(windowId).catch(() => {});
});

// --- Reopen locked tabs that Chrome closed because the extension reloaded. ---
async function lockedEntries() {
  const all = await chrome.storage.local.get(null);
  return Object.fromEntries(Object.entries(all)
    .filter(([k]) => k.startsWith('locked:'))
    .map(([k, v]) => [k.slice('locked:'.length), v]));
}

async function liveTabIds() {
  return new Set((await chrome.tabs.query({})).map((t) => t.id));
}

// In split mode the incognito copy of this worker sees only incognito tabs and never records locked tabs,
// so reopening/forgetting is left to the normal copy (otherwise it would treat normal tabs as gone).
const inIncognito = () => chrome.extension?.inIncognitoContext === true;

async function forgetMissingLockedTabs() {
  if (inIncognito()) return;
  const plan = planReopen(await lockedEntries(), await liveTabIds());
  await chrome.storage.local.remove(plan.map((e) => 'locked:' + e.oldId));
}

async function reopenLockedTabs() {
  if (inIncognito()) return;
  const plan = planReopen(await lockedEntries(), await liveTabIds());
  const windows = new Set((await chrome.windows.getAll()).map((w) => w.id));
  for (const e of plan) {
    await chrome.storage.local.remove('locked:' + e.oldId);
    const url = lockedPageUrl(chrome.runtime.getURL(''), e.domain, e.originalUrl, e.title);
    const where = windows.has(e.windowId) ? { windowId: e.windowId, index: e.index } : {};
    try { await chrome.tabs.create({ ...where, url, active: false }); } catch {}
  }
}
