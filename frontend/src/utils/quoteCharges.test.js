import { percentOfQuote } from './quoteCharges';

test('calculates a percentage charge from the whole quotation', () => {
  expect(percentOfQuote(50000, 1.65)).toBe(825);
});
