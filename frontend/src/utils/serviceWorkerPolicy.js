const PUBLIC_PAYMENT_HOSTS = new Set([
  'navrangjewellers.co.in',
  'www.navrangjewellers.co.in',
]);

// The family trade portal lives ONLY on its dedicated private domain
// trade.zexus.co (owner decision 2026-11-24), never on the public jewellery
// site. nj.zexus.co stays a working alias so old bookmarks keep opening it.
export const TRADE_PORTAL_ORIGIN = 'https://trade.zexus.co';
export const TRADE_PORTAL_ALIAS_ORIGINS = ['https://nj.zexus.co'];

export function isPublicSiteHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  return PUBLIC_PAYMENT_HOSTS.has(host);
}


export function shouldRegisterErpServiceWorker(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  return Boolean(host) && !PUBLIC_PAYMENT_HOSTS.has(host);
}
