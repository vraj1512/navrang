import { GOLD_21K_FACTOR, compute21KRate, roundQuotationRate } from './goldRates';

describe('compute21KRate', () => {
  it('derives 21K from 24K with the exact 21/24 factor', () => {
    expect(GOLD_21K_FACTOR).toBe(0.875);
    expect(compute21KRate(10000)).toBe(8750);
  });

  it('rounds to paise', () => {
    // 7318 * 0.875 = 6403.25 exactly
    expect(compute21KRate(7318)).toBe(6403.25);
    // 7321 * 0.875 = 6405.875 -> 6405.88
    expect(compute21KRate(7321)).toBe(6405.88);
  });

  it('returns 0 for missing or invalid input instead of NaN', () => {
    expect(compute21KRate(null)).toBe(0);
    expect(compute21KRate(undefined)).toBe(0);
    expect(compute21KRate('')).toBe(0);
    expect(compute21KRate('abc')).toBe(0);
    expect(compute21KRate(-5)).toBe(0);
  });

  it('accepts numeric strings', () => {
    expect(compute21KRate('10000')).toBe(8750);
  });
});

describe('roundQuotationRate', () => {
  test('rounds a fetched quotation rate to the nearest ten rupees', () => {
    expect(roundQuotationRate(13807.27)).toBe(13810);
    expect(roundQuotationRate(13804.99)).toBe(13800);
    expect(roundQuotationRate(compute21KRate(13807.27))).toBe(12080);
  });
});
