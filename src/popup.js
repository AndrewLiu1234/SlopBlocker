// Toolbar popup: Block <domain> for: [H] [M] [S]  BLOCK NOW
import { getBaseDomain, isBlockableUrl } from './domain.js';
import { parseDuration, formatRemaining } from './duration.js';
import { getBlock } from './blocks.js';
import { incognitoSettingsUrl, shouldShowIncognitoNote } from './incognito.js';
import { SHORTS_KEY, canBlockShorts, keyLabel, keyMatchesUrl, normalizeKey } from './target.js';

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
    const domain = normalizeKey(new URL(url).searchParams.get('d') || '');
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
// `domain` is a block key: a site, or SHORTS_KEY on a blocked Short.
async function setUp(tab, domain, mode) {
  $('domain').textContent = domain;
  // BLOCK SHORTS ONLY: on any YouTube page (not on the BLOCKED page).
  const shortsButton = mode === 'block' && canBlockShorts(tab.url) ? $('shorts') : null;
  if (shortsButton) shortsButton.hidden = false;
  if (mode === 'addTime') {
    $('heading').innerHTML = '';
    $('heading').append(Object.assign(document.createElement('span'), { id: 'domain', textContent: keyLabel(domain) }),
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

  const update = () => {
    const empty = readDuration() === 0;
    $('block').disabled = empty;
    if (shortsButton) shortsButton.disabled = empty;
  };
  fields.forEach((f) => $(f).addEventListener('input', update));
  $('hours').focus();

  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const durationMs = readDuration();
    if (durationMs === 0) return;
    const key = shortsButton && e.submitter === shortsButton ? SHORTS_KEY : domain;
    $('block').disabled = true;
    if (shortsButton) shortsButton.disabled = true;
    const tabInfo = { id: tab.id, title: tab.title, url: tab.url, incognito: tab.incognito };
    const res = await chrome.runtime.sendMessage({ type: mode, domain: key, durationMs, tab: mode === 'block' ? tabInfo : undefined });
    if (res?.ok) {
      // Reload only if this page is now blocked (BLOCK SHORTS ONLY on the home page leaves you there).
      if (mode === 'block' && keyMatchesUrl(key, tab.url)) await chrome.tabs.reload(tab.id);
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
