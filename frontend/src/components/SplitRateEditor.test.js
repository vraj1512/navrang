import { calculateSplitRate, splitRateError } from './SplitRateEditor';

test('calculates the weighted average for a split gold rate', () => {
  const result = calculateSplitRate([
    { weight: '42.5', rate: '14497' },
    { weight: '6.89', rate: '14700' },
  ]);

  expect(result.totalWeight).toBeCloseTo(49.39, 5);
  expect(result.averageRate).toBeCloseTo(14525.318890463657, 8);
  expect(result.totalValue).toBeCloseTo(42.5 * 14497 + 6.89 * 14700, 5);
});

test('requires split weights to equal item net weight', () => {
  expect(splitRateError({
    net_weight: 50,
    rate_splits: [
      { weight: 42.5, rate: 14497 },
      { weight: 6.89, rate: 14700 },
    ],
  })).toBe('Split weights must equal the item net weight');
});

test('rejects a displayed rate that no longer matches the portions', () => {
  expect(splitRateError({
    net_weight: 49.39,
    metal_rate: 14497,
    rate_splits: [
      { weight: 42.5, rate: 14497 },
      { weight: 6.89, rate: 14700 },
    ],
  })).toBe('Average rate does not match the entered portions');
});
