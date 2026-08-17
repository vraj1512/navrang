import { dispatchTotals, indiaDate, normalizeReturnHuid } from '../features/stock/hallmarkDispatchUtils';

describe('HallmarkDispatch helpers', () => {
  test('totals preserve products, physical pieces, and decimal weights', () => {
    expect(dispatchTotals([
      { piece_count: 2, gross_weight_grams: 1.234, net_weight_grams: 1.111 },
      { piece_count: 1, gross_weight_grams: 2.345, net_weight_grams: 2.222 },
    ])).toEqual({ products: 2, pieces: 3, gross: 3.579, net: 3.333 });
  });

  test('return HUID input is uppercase alphanumeric and capped at six characters', () => {
    expect(normalizeReturnHuid('ab-12 c345')).toBe('AB12C3');
  });

  test('business date uses Asia Kolkata rather than UTC', () => {
    expect(indiaDate(new Date('2026-08-16T20:00:00Z'))).toBe('2026-08-17');
  });
});
