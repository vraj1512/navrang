/**
 * AUDIT 2026-11-14 (F1): making-charge billable weight parity.
 *
 * The shop rule (BUSINESS_RULES.md §1.5) and this module's own doc comment say
 * fraction .01-.50 -> .5 and .51-.99 -> next whole gram. The backend mirror
 * (app/utils/money_utils.py calculate_making_weight) instead uses closed
 * Decimal bands 0.01-0.49 / 0.50 / 0.51-0.99, so 3-decimal fractions like
 * .495 and .995 fall through and are billed RAW on the server while this
 * module rounds them. POS preview and stored invoice disagree.
 *
 * These tests PIN current frontend behaviour (all pass). The parity bugs are
 * asserted as strict xfails in backend/tests/test_audit_gold_money_2026_11_14.py
 * (F1): when the backend fix lands those xfails flip to XPASS and must be
 * converted to plain passes, and the pinned expectations here updated.
 */
import { makingBillableWeight } from './makingWeight';

describe('makingBillableWeight (audit F1)', () => {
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

  // F1: frontend rounds .495 -> .5 (frac toFixed(3) then <= 0.50 band).
  // Backend calculate_making_weight('5.495') returns 5.495 (falls through).
  // This test PINS the frontend behaviour; the backend xfail asserts parity.
  test('frontend rounds .495 up to the half gram (backend currently does not)', () => {
    expect(makingBillableWeight('5.495')).toBe(5.5);
  });

  test('frontend keeps .995 raw, same as backend (both violate the .51-.99 rule)', () => {
    // frac .995 is > .99 so BOTH implementations fall through. The shop rule
    // says anything above .51 rounds to the next whole gram, so 5.995 should
    // bill 6.0. Pinned here as current (wrong per rule) behaviour on both ends.
    expect(makingBillableWeight('5.995')).toBe(5.995);
  });

  test('sub-0.01 remainder is left as-is on both ends', () => {
    expect(makingBillableWeight('5.005')).toBe(5.005);
  });
});