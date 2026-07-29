const PUBLIC_PAYMENT_HOSTS = new Set([
  'navrangjewellers.co.in',
  'www.navrangjewellers.co.in',
]);


export function shouldRegisterErpServiceWorker(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  return Boolean(host) && !PUBLIC_PAYMENT_HOSTS.has(host);
}
