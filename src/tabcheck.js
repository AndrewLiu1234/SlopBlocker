// Decides whether an already-open tab is on a blocked site.
import { isBlockableUrl } from './domain.js';

/** Returns the blocked domain that `url` falls under (itself or a subdomain), or null. */
export function findBlockedDomain(url, blocks, now) {
  if (!blocks || !isBlockableUrl(url)) return null;
  const host = new URL(url).hostname.toLowerCase().replace(/\.+$/, '');
  for (const [domain, entry] of Object.entries(blocks)) {
    if (entry.endTime <= now) continue;
    if (host === domain || host.endsWith('.' + domain)) return domain;
  }
  return null;
}
