const PUBLIC_PAYMENT_HOSTS = new Set([
  'navrangjewellers.co.in',
  'www.navrangjewellers.co.in',
]);

// The family trade portal lives ONLY on the private ERP domain, never on
// the public jewellery site (owner decision 2026-11-24).
export const TRADE_PORTAL_ORIGIN = 'https://nj.zexus.co';

export function isPublicSiteHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  return PUBLIC_PAYMENT_HOSTS.has(host);
}


export function shouldRegisterErpServiceWorker(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  return Boolean(host) && !PUBLIC_PAYMENT_HOSTS.has(host);
}
