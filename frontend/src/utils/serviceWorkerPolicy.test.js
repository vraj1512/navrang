import { shouldRegisterErpServiceWorker, isPublicSiteHost, TRADE_PORTAL_ORIGIN } from './serviceWorkerPolicy';


describe('shouldRegisterErpServiceWorker', () => {
  test.each([
    ['nj.zexus.co', true],
    ['www.nj.zexus.co', true],
    ['localhost', true],
    ['127.0.0.1', true],
    ['navrangjewellers.co.in', false],
    ['www.navrangjewellers.co.in', false],
    ['NAVRANGJEWELLERS.CO.IN', false],
    ['', false],
  ])('%s => %s', (hostname, expected) => {
    expect(shouldRegisterErpServiceWorker(hostname)).toBe(expected);
  });
});

describe('trade portal host gate', () => {
  test('portal origin is the private ERP domain', () => {
    expect(TRADE_PORTAL_ORIGIN).toBe('https://nj.zexus.co');
  });

  test.each([
    ['navrangjewellers.co.in', true],
    ['www.navrangjewellers.co.in', true],
    ['NAVRANGJEWELLERS.CO.IN', true],
    ['nj.zexus.co', false],
    ['localhost', false],
    ['', false],
  ])('isPublicSiteHost(%s) => %s', (hostname, expected) => {
    expect(isPublicSiteHost(hostname)).toBe(expected);
  });
});
