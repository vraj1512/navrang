import { isOwnedHost, safeNextUrl } from './loginRedirect';

describe('isOwnedHost', () => {
  test.each([
    ['trade.zexus.co', true],
    ['nj.zexus.co', true],
    ['api.nj.zexus.co', true],
    ['zexus.co', true],
    ['navrangjewellers.co.in', true],
    ['www.navrangjewellers.co.in', true],
    ['TRADE.ZEXUS.CO', true],
    ['evilzexus.co', false],
    ['zexus.co.evil.com', false],
    ['navrangjewellers.co.in.evil.com', false],
    ['evil.com', false],
    ['', false],
    [null, false],
  ])('%s => %s', (host, expected) => {
    expect(isOwnedHost(host)).toBe(expected);
  });
});

describe('safeNextUrl', () => {
  test('accepts the trade portal', () => {
    expect(safeNextUrl('https://trade.zexus.co/trade'))
      .toBe('https://trade.zexus.co/trade');
  });

  test('accepts the Godview front door with port', () => {
    expect(safeNextUrl('https://nj.zexus.co:8443/'))
      .toBe('https://nj.zexus.co:8443/');
  });

  test('accepts the new Godview front door host', () => {
    expect(safeNextUrl('https://trade.zexus.co:8443/'))
      .toBe('https://trade.zexus.co:8443/');
  });

  test.each([
    ['https://evil.com/'],
    ['https://evilzexus.co/'],
    ['https://zexus.co.evil.com/'],
    ['http://trade.zexus.co/trade'],
    ['javascript:alert(1)'],
    ['data:text/html,hi'],
    ['/trade'],
    ['//evil.com'],
    ['https://user:pass@trade.zexus.co/'],
    [''],
    [null],
    [undefined],
    [42],
  ])('refuses %p', (raw) => {
    expect(safeNextUrl(raw)).toBeNull();
  });
});