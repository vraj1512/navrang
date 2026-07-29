import { shouldRegisterErpServiceWorker } from './serviceWorkerPolicy';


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
