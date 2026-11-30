// Service worker: the only place block state changes.
import { startBlock, addTime, syncBlocks, handleAlarm } from './blocks.js';
import { getBaseDomain } from './domain.js';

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
