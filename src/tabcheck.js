// Decides whether an already-open tab is on a blocked site.
import { isBlockableUrl } from './domain.js';
import { keyLabel, keyMatchesUrl, parseKey } from './target.js';

/** Incognito tabs: nothing about them is ever written to disk. */
export const isPrivateTab = (tab) => tab?.incognito === true;

/** Returns the active block key that `url` falls under, or null. Whole-site blocks win over Shorts-style ones. */
export function findBlockedDomain(url, blocks, now) {
  if (!blocks || !isBlockableUrl(url)) return null;
  const keys = Object.keys(blocks).sort((a, b) => !!parseKey(a).path - !!parseKey(b).path);
  for (const key of keys) {
    if (blocks[key].endTime > now && keyMatchesUrl(key, url)) return key;
  }
  return null;
}

// Same site as the block key (any page on it, Shorts or not).
const onSite = (url, key) => keyMatchesUrl(parseKey(key).domain, url);

/** BLOCKED page address. The exact original URL rides raw after '#' so it survives untouched. */
export function lockedPageUrl(base, domain, originalUrl, title) {
  const q = new URLSearchParams({ d: domain });
  if (title) q.set('t', title);
  return `${base}locked.html?${q}#${originalUrl ?? ''}`;
}

export function parseLockedPage(href) {
  const hashAt = href.indexOf('#');
  const main = hashAt === -1 ? href : href.slice(0, hashAt);
  const q = new URL(main).searchParams;
  return { domain: q.get('d') || '', title: q.get('t') || '', originalUrl: hashAt === -1 ? '' : href.slice(hashAt + 1) };
}

/** Where to go when the block ends: the exact page you were on, if it's a real page on that site. */
export function returnUrlFor(originalUrl, domain) {
  return onSite(originalUrl, domain) ? originalUrl : `https://${parseKey(domain).domain}/`;
}

/**
 * How the BLOCKED tab should look in the tab strip. Title: the one passed in, else the
 * remembered title of that exact page, else the site's own name, else the domain.
 * Icon: Chrome's cached icon for that page if visited, else for the site's home page.
 */
export function identityFor(originalUrl, domain, title, { urlTitles = {}, sites = {} } = {}) {
  const site = sites[parseKey(domain).domain];
  const known = onSite(originalUrl, domain) ? urlTitles[originalUrl] : undefined;
  return {
    title: title || known || site?.title || keyLabel(domain),
    iconPageUrl: known ? originalUrl : site?.url || (onSite(originalUrl, domain) ? originalUrl : `https://${parseKey(domain).domain}/`),
  };
}

/** Adds url -> title to a small most-recent-first cache, ignoring Chrome's "loading" placeholder titles. */
export function rememberTitle(urlTitles, url, title, max = 300) {
  const bare = url.replace(/^https?:\/\//, '');
  if (!title || title === url || title === bare) return urlTitles;
  const next = { ...urlTitles };
  delete next[url];
  next[url] = title;
  const keys = Object.keys(next);
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) delete next[k];
  return next;
}

/**
 * Chrome closes an extension's own pages when the extension reloads. Given the recorded
 * locked tabs (keyed by old tab id) and the ids of tabs that still exist, list the ones
 * to reopen, sorted by window then position.
 */
export function planReopen(entries, liveTabIds) {
  return Object.entries(entries ?? {})
    .map(([id, e]) => ({ oldId: Number(id), ...e }))
    .filter((e) => !liveTabIds.has(e.oldId))
    .sort((a, b) => a.windowId - b.windowId || a.index - b.index)
    .map(({ oldId, domain, windowId, index, title, originalUrl }) => ({ oldId, domain, windowId, index, title, originalUrl }));
}
