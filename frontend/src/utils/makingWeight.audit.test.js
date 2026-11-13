/**
 * AUDIT 2026-11-14 (F1, FIXED): making-charge billable weight parity.
 *
 * Owner rule confirmed 2026-11-14:
 *   - exact whole grams        → unchanged          (5.000 → 5.0)
 *   - fraction .001 up to .500 → half gram          (5.001..5.500 → 5.5)
 *   - fraction above .500      → next whole gram    (5.501..5.999 → 6.0)
 *
 * Backend mirror: app/utils/money_utils.py calculate_making_weight (Decimal,
 * quantized to 3dp, same bands). These tests pin the FIXED behaviour on the
 * frontend; the backend regression suite is
 * backend/tests/test_audit_gold_money_2026_11_14.py (F1 section).
 */
import { makingBillableWeight } from './makingWeight';

describe('makingBillableWeight (owner rule 2026-11-14)', () => {
  test('documented shop rule examples', () => {
    expect(makingBillableWeight('5.00')).toBe(5);
    expect(makingBillableWeight('5.25')).toBe(5.5);
    expect(makingBillableWeight('5.49')).toBe(5.5);
    expect(makingBillableWeight('5.50')).toBe(5.5);
    expect(makingBillableWeight('5.51')).toBe(6);
    expect(makingBillableWeight('1.80')).toBe(2);
  });

  test('zero and negative weights bill nothing', () => {
    expect(makingBillableWeight(0)).toBe(0);
    expect(makingBillableWeight(-3)).toBe(0);
    expect(makingBillableWeight('abc')).toBe(0);
  });

  test('owner band: 5.001g to 5.499g bills making on 5.5g', () => {
    for (const w of ['5.001', '5.1', '5.25', '5.495', '5.499', '5.500']) {
      expect(makingBillableWeight(w)).toBe(5.5);
    }
  });

  test('owner band: 5.51g to 5.999g bills making on 6g', () => {
    for (const w of ['5.501', '5.51', '5.75', '5.995', '5.999']) {
      expect(makingBillableWeight(w)).toBe(6);
    }
  });

  test('exact whole grams stay exact', () => {
    expect(makingBillableWeight('5.000')).toBe(5);
    expect(makingBillableWeight('12')).toBe(12);
  });

  test('tiny fractions above zero round to the half gram (no raw fallthrough)', () => {
    expect(makingBillableWeight('5.005')).toBe(5.5);
    expect(makingBillableWeight('0.001')).toBe(0.5);
    expect(makingBillableWeight('0.501')).toBe(1);
  });

  test('weights beyond 3dp are quantized to 3dp first (parity with backend)', () => {
    // 5.4996 → 3dp 5.500 → half gram; 5.5004 → 3dp 5.500 → half gram
    expect(makingBillableWeight('5.4996')).toBe(5.5);
    expect(makingBillableWeight('5.5004')).toBe(5.5);
    // 5.5006 → 3dp 5.501 → next whole gram
    expect(makingBillableWeight('5.5006')).toBe(6);
  });
});