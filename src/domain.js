// Works out which site to block from a hostname or URL.

const TWO_PART_ENDINGS = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk',
  'com.au', 'net.au', 'org.au',
  'co.nz', 'co.jp', 'co.in', 'co.kr', 'com.br', 'com.mx',
]);

// "xx.<country>" endings like co.za, com.cn, edu.au.
const CC_SECOND_LEVEL = new Set(['co', 'com', 'net', 'org', 'gov', 'ac', 'edu', 'ne', 'or', 'go']);

// Hosts where each subdomain is someone else's site.
const SHARED_HOSTS = new Set([
  'github.io', 'vercel.app', 'netlify.app', 'pages.dev', 'web.app', 'firebaseapp.com',
  'herokuapp.com', 'blogspot.com', 'wordpress.com', 'tumblr.com', 'substack.com',
]);

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** "music.youtube.com" -> "youtube.com". Returns null for an empty hostname. */
export function getBaseDomain(hostname) {
  const host = String(hostname ?? '').trim().toLowerCase().replace(/\.+$/, '');
  if (!host) return null;
  if (IPV4.test(host)) return host;
  const labels = host.split('.');
  if (labels.length <= 2) return host;
  const lastTwo = labels.slice(-2).join('.');
  const [second, last] = labels.slice(-2);
  const twoPart = TWO_PART_ENDINGS.has(lastTwo) || SHARED_HOSTS.has(lastTwo)
    || (last.length === 2 && CC_SECOND_LEVEL.has(second));
  const keep = twoPart ? 3 : 2;
  return labels.slice(-keep).join('.');
}

/** True only for regular http(s) web pages. */
export function isBlockableUrl(url) {
  try {
    const u = new URL(url);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname !== '';
  } catch {
    return false;
  }
}
