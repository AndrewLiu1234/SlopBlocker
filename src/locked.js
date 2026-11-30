// The page every blocked visit lands on. No buttons, nothing to click.
import { getBlock } from './blocks.js';
import { formatRemaining } from './duration.js';

const domain = new URLSearchParams(location.search).get('d') || '';
const $ = (id) => document.getElementById(id);
document.title = domain ? `BLOCKED: ${domain}` : 'BLOCKED';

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
  if (domain && !(await getBlock(chrome, domain))) location.replace(`https://${domain}/`);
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
