// Toolbar popup: Block <domain> for: [H] [M] [S]  BLOCK NOW
import { getBaseDomain, isBlockableUrl } from './domain.js';
import { parseDuration, formatRemaining } from './duration.js';
import { getBlock } from './blocks.js';
import { incognitoSettingsUrl, shouldShowIncognitoNote } from './incognito.js';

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
    const domain = getBaseDomain(new URL(url).searchParams.get('d') || '');
    if (!domain) { showOnly("This page can't be blocked."); return; }
    await setUp(tab, domain, 'addTime');
    return;
  }
  if (!isBlockableUrl(url)) {
    showOnly("This page can't be blocked.");
    return;
  }

  await setUp(tab, getBaseDomain(new URL(url).hostname), 'block');
}

// mode 'block': "Block <domain> for:" + BLOCK NOW (then reload the tab so the lock shows).
// mode 'addTime': "<domain> is locked — H:MM:SS left" + "Add time:" + ADD TIME.
async function setUp(tab, domain, mode) {
  $('domain').textContent = domain;
  if (mode === 'addTime') {
    $('heading').innerHTML = '';
    $('heading').append(Object.assign(document.createElement('span'), { id: 'domain', textContent: domain }),
      ' is locked — ', Object.assign(document.createElement('span'), { id: 'left' }), ' left');
    $('sub').hidden = false;
    $('block').textContent = 'ADD TIME';
    const refresh = async () => {
      const block = await getBlock(chrome, domain);
      $('left').textContent = formatRemaining((block?.endTime ?? 0) - Date.now());
    };
    await refresh();
    setInterval(refresh, 1000);
  }

  showIncognitoNote().catch(() => {}); // don't hold up the form

  const update = () => { $('block').disabled = readDuration() === 0; };
  fields.forEach((f) => $(f).addEventListener('input', update));
  $('hours').focus();

  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const durationMs = readDuration();
    if (durationMs === 0) return;
    $('block').disabled = true;
    const tabInfo = { id: tab.id, title: tab.title, url: tab.url, incognito: tab.incognito };
    const res = await chrome.runtime.sendMessage({ type: mode, domain, durationMs, tab: mode === 'block' ? tabInfo : undefined });
    if (res?.ok) {
      if (mode === 'block') await chrome.tabs.reload(tab.id);
      window.close();
    } else {
      $('message').hidden = false;
      $('message').textContent = res?.error ?? 'Something went wrong.';
      update();
    }
  });
}

// Under the button while "Allow in Incognito" is off; gone once it's on (checked every time the popup opens).
async function showIncognitoNote() {
  let allowed;
  try { allowed = await chrome.extension.isAllowedIncognitoAccess(); } catch {}
  if (!shouldShowIncognitoNote(allowed)) return;
  const note = $('incognito-note');
  note.hidden = false;
  note.addEventListener('click', async (e) => {
    e.preventDefault();
    await chrome.tabs.create({ url: incognitoSettingsUrl(chrome.runtime.id) });
    window.close();
  });
}

main();
