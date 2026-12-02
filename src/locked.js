// The page every blocked visit lands on. No buttons, nothing to click.
import { getBlock } from './blocks.js';
import { formatRemaining } from './duration.js';
import { identityFor, isPrivateTab, parseLockedPage, returnUrlFor } from './tabcheck.js';

// The exact page you were on rides along after '#'; that's where we go back to when the block ends.
const { domain, title: passedTitle, originalUrl } = parseLockedPage(location.href);
const $ = (id) => document.getElementById(id);
document.title = domain || 'blocked';

// Look identical to the real tab: same title and Chrome's cached icon for that page.
// Also record this tab so it can be reopened if Chrome closes it when the extension reloads.
async function wearIdentity() {
  if (!domain) return;
  const caches = await chrome.storage.local.get(['urlTitles', 'sites']);
  const { title, iconPageUrl } = identityFor(originalUrl, domain, passedTitle, caches);
  document.title = title;
  const icon = document.createElement('link');
  icon.rel = 'icon';
  icon.href = chrome.runtime.getURL('/_favicon/') + '?pageUrl=' + encodeURIComponent(iconPageUrl) + '&size=32';
  document.head.append(icon);
  const tab = await chrome.tabs.getCurrent();
  if (tab && !isPrivateTab(tab)) { // never record incognito tabs
    await chrome.storage.local.set({
      ['locked:' + tab.id]: { domain, windowId: tab.windowId, index: tab.index, title, originalUrl },
    });
  }
}
wearIdentity().catch(() => {});

let endTime = 0;
let leaving = false;

async function load() {
  const block = domain ? await getBlock(chrome, domain) : null;
  endTime = block?.endTime ?? 0;
  tick();
}

async function finish() {
  if (leaving) return;
  leaving = true;
  try { await chrome.runtime.sendMessage({ type: 'sync' }); } catch {}
  // Only leave once the block is really gone, otherwise we'd just bounce back here.
  if (domain && !(await getBlock(chrome, domain))) {
    const tab = await chrome.tabs.getCurrent().catch(() => null);
    if (tab) await chrome.storage.local.remove('locked:' + tab.id);
    location.replace(returnUrlFor(originalUrl, domain));
  }
  else leaving = false;
}

function tick() {
  const left = endTime - Date.now();
  $('countdown').textContent = formatRemaining(left);
  if (left <= 0) finish();
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.blocks) load();
});
setInterval(tick, 1000);
load();
