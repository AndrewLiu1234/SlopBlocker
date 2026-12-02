// A block "key" says what is blocked: a whole site ("youtube.com") or just YouTube Shorts ("youtube.com/shorts").
import { getBaseDomain, isBlockableUrl } from './domain.js';

export const SHORTS_KEY = 'youtube.com/shorts';

/** "youtube.com/shorts" -> { domain: "youtube.com", path: "/shorts" }; a site -> path "". */
export function parseKey(key) {
  const slash = key.indexOf('/');
  return slash === -1 ? { domain: key, path: '' } : { domain: key.slice(0, slash), path: key.slice(slash) };
}

/** Only the Shorts key or a site's base domain is ever accepted (e.g. from a locked page's address). */
export function normalizeKey(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === SHORTS_KEY) return SHORTS_KEY;
  return getBaseDomain(s.split('/')[0]);
}

/** True when `url` is covered by `key`: the site or any subdomain, and for Shorts only /shorts pages. */
export function keyMatchesUrl(key, url) {
  if (!isBlockableUrl(url)) return false;
  const { domain, path } = parseKey(key);
  const u = new URL(url);
  const host = u.hostname.toLowerCase().replace(/\.+$/, '');
  if (host !== domain && !host.endsWith('.' + domain)) return false;
  return !path || u.pathname === path || u.pathname.startsWith(path + '/');
}

export const keyLabel = (key) => (key === SHORTS_KEY ? 'youtube.com Shorts' : key);

/** The BLOCK SHORTS ONLY button shows on any YouTube page. */
export const canBlockShorts = (url) =>
  isBlockableUrl(url) && getBaseDomain(new URL(url).hostname) === parseKey(SHORTS_KEY).domain;
