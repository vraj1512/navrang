/**
 * Billable weight for MAKING CHARGES only (not gold/metal value).
 *
 * Shop rule (applies app-wide — POS, invoices, orders):
 *   - exact whole number        → unchanged          (5.00 → 5.0)
 *   - fraction .01 to .50       → round up to .5      (5.01..5.50 → 5.5)
 *   - fraction .51 to .99       → round up to whole   (5.51..5.99 → 6.0)
 *
 * Mirrors the backend Python helper app/utils/money_utils.py:calculate_making_weight
 * so the on-screen preview matches what the server stores. Gold value must keep
 * using the EXACT weight — only making charges use this billable weight.
 *
 * @param {number|string} weight grams
 * @returns {number} billable weight for making charges
 */
export function makingBillableWeight(weight) {
  const w = Number(weight) || 0;
  if (w <= 0) return 0;
  const whole = Math.floor(w);
  const frac = Number((w - whole).toFixed(3));
  if (frac === 0) return whole;              // exact whole
  if (frac >= 0.01 && frac <= 0.50) return whole + 0.5;
  if (frac >= 0.51 && frac <= 0.99) return whole + 1;
  return w;                                  // sub-0.01 remainder: leave as-is
}

export default makingBillableWeight;
