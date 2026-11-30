// Toolbar popup: Block <domain> for: [H] [M] [S]  BLOCK NOW
import { getBaseDomain, isBlockableUrl } from './domain.js';
import { parseDuration, formatRemaining } from './duration.js';
import { getBlock } from './blocks.js';

const $ = (id) => document.getElementById(id);
const fields = ['hours', 'minutes', 'seconds'];
const readDuration = () => parseDuration(Object.fromEntries(fields.map((f) => [f, $(f).value])));

function showOnly(text) {
  $('heading').hidden = true;
  $('form').hidden = true;
  $('message').hidden = false;
  $('message').textContent = text;
}

async function main() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url ?? '';
  const lockedPage = chrome.runtime.getURL('locked.html');

  if (url.startsWith(lockedPage)) {
    const domain = new URL(url).searchParams.get('d') || '';
    const block = await getBlock(chrome, domain);
    showOnly(`${domain} is locked — ${formatRemaining((block?.endTime ?? 0) - Date.now())} left`);
    return;
  }
  if (!isBlockableUrl(url)) {
    showOnly("This page can't be blocked.");
    return;
  }

  const domain = getBaseDomain(new URL(url).hostname);
  $('domain').textContent = domain;
  const update = () => { $('block').disabled = readDuration() === 0; };
  fields.forEach((f) => $(f).addEventListener('input', update));
  $('hours').focus();

  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const durationMs = readDuration();
    if (durationMs === 0) return;
    $('block').disabled = true;
    const res = await chrome.runtime.sendMessage({ type: 'block', domain, durationMs });
    if (res?.ok) {
      await chrome.tabs.reload(tab.id);
      window.close();
    } else {
      $('message').hidden = false;
      $('message').textContent = res?.error ?? 'Something went wrong.';
      update();
    }
  });
}

main();
