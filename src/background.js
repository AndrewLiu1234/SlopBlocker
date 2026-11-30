// Service worker: the only place block state changes.
import { startBlock, addTime, syncBlocks, handleAlarm } from './blocks.js';
import { getBaseDomain } from './domain.js';
import { findBlockedDomain } from './tabcheck.js';

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  (async () => {
    if (msg?.type === 'block') {
      const domain = getBaseDomain(msg.domain);
      const { endTime } = await startBlock(chrome, domain, Number(msg.durationMs), Date.now());
      return { ok: true, endTime };
    }
    if (msg?.type === 'addTime') {
      const domain = getBaseDomain(msg.domain);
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

chrome.runtime.onStartup.addListener(() => syncBlocks(chrome, Date.now()));
chrome.runtime.onInstalled.addListener(() => syncBlocks(chrome, Date.now()));

// --- Lock already-open tabs: check a tab whenever you enter it or its address changes. ---
async function lockTabIfBlocked(tabId, url) {
  if (tabId == null || tabId < 0 || !url) return;
  const { blocks } = await chrome.storage.local.get('blocks');
  const domain = findBlockedDomain(url, blocks, Date.now());
  if (!domain) return;
  const lockedUrl = chrome.runtime.getURL('locked.html?d=' + encodeURIComponent(domain));
  try { await chrome.tabs.update(tabId, { url: lockedUrl }); } catch {} // tab may have closed
}

async function lockActiveTab(windowId) {
  const query = windowId == null ? { active: true, lastFocusedWindow: true } : { active: true, windowId };
  const [tab] = await chrome.tabs.query(query);
  if (tab) await lockTabIfBlocked(tab.id, tab.url);
}

// Switching to a tab.
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try { const tab = await chrome.tabs.get(tabId); await lockTabIfBlocked(tab.id, tab.url); } catch {}
});
// Address changes, including in-page navigation (e.g. clicking around YouTube without a reload).
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url) lockTabIfBlocked(tabId, changeInfo.url);
});
// Switching back to a Chrome window.
chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId !== chrome.windows.WINDOW_ID_NONE) lockActiveTab(windowId).catch(() => {});
});
