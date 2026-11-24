/**
 * Login bounce targets (?next=).
 *
 * The trade portal lives on trade.zexus.co and the Godview front door on
 * :8443. A visitor without a session gets sent to /login?next=<where they
 * wanted to go>. After sign-in we must return them there — but ONLY to our
 * own https hosts. This helper is the single allowlist for that decision
 * so an attacker-supplied ?next= can never turn the login page into an
 * open redirect.
 */

// Bare hosts (no scheme, no port) we own. Subdomains of these are allowed.
const OWNED_DOMAINS = ['zexus.co', 'navrangjewellers.co.in'];

/**
 * Whether a hostname is one of our own hosts (exact match or a real
 * subdomain — "evilzexus.co" and "zexus.co.evil.com" must NOT match).
 */
export function isOwnedHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host) return false;
  return OWNED_DOMAINS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`)
  );
}

/**
 * Resolve a safe post-login redirect from a raw ?next= value.
 * Returns an absolute https URL string for our own hosts, or null for
 * anything else (missing, relative, http, foreign host, weird scheme).
 */
export function safeNextUrl(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null; // relative paths like "/trade" are intentionally refused:
    // the whole point of ?next= is a cross-origin bounce back.
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (!isOwnedHost(url.hostname)) return null;
  return url.toString();
}