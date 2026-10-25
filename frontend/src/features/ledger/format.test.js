import {
  grams,
  rupees,
  parseLedgerDate,
  formatDate,
  formatRail,
  dateSortKey,
  signedGrams,
  sum,
} from './format';

describe('ledger formatting', () => {
  test('grams always carry three decimals', () => {
    expect(grams(1234.5)).toBe('1,234.500');
    expect(grams(0)).toBe('0.000');
    expect(grams(null)).toBe('0.000');
  });

  test('rupees use Indian grouping with no decimals by default', () => {
    expect(rupees(49460)).toBe('49,460');
    expect(rupees(1071300)).toBe('10,71,300');
    expect(rupees(7142, 2)).toBe('7,142.00');
  });

  test('a plain date never shifts to the previous day', () => {
    // The bug this guards: new Date('2026-10-18') is UTC midnight, which is
    // 17 Oct for anyone west of Greenwich.
    const parsed = parseLedgerDate('2026-10-18');
    expect(parsed.day).toBe(18);
    expect(parsed.month).toBe(9);
    expect(parsed.year).toBe(2026);
    expect(formatDate('2026-10-18')).toBe('18 Oct 2026');
  });

  test('a full ISO timestamp keeps its calendar day', () => {
    expect(formatDate('2026-10-05T00:00:00+05:30')).toBe('05 Oct 2026');
    expect(formatRail('2026-09-24T18:30:00+05:30')).toEqual({ day: '24', month: 'Sep 26' });
  });

  test('unparseable dates are inert, not NaN', () => {
    expect(parseLedgerDate('')).toBeNull();
    expect(parseLedgerDate('not a date')).toBeNull();
    expect(dateSortKey('not a date')).toBe(0);
    expect(formatDate(null)).toBe('—');
  });

  test('sort keys order correctly across a year boundary', () => {
    const a = dateSortKey('2025-12-31');
    const b = dateSortKey('2026-01-01');
    expect(a).toBeLessThan(b);
  });

  test('signed grams pick the right minus sign', () => {
    expect(signedGrams(-300)).toBe('−300.000');
    expect(signedGrams(12.5)).toBe('+12.500');
  });

  test('sum tolerates missing values', () => {
    expect(sum([{ v: 1 }, { v: null }, {}], (x) => x.v)).toBe(1);
  });
});
