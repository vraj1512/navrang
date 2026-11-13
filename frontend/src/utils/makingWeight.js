/**
 * Billable weight for MAKING CHARGES only (not gold/metal value).
 *
 * Owner rule (2026-11-14, applies app-wide — POS, invoices, orders):
 *   - exact whole grams          → unchanged            (5.000 → 5.0)
 *   - fraction .001 up to .500   → round up to .5       (5.001..5.500 → 5.5)
 *   - fraction above .500        → round up to whole    (5.501..5.999 → 6.0)
 *
 * Mirrors the backend Python helper app/utils/money_utils.py:calculate_making_weight
 * (weights quantized to 3dp first, then < .5 / >= .5 bands) so the on-screen
 * preview matches what the server stores. Gold value must keep using the
 * EXACT weight — only making charges use this billable weight.
 *
 * @param {number|string} weight grams
 * @returns {number} billable weight for making charges
 */
export function makingBillableWeight(weight) {
  const w = Number(weight) || 0;
  if (w <= 0) return 0;
  // Quantize to 3dp (shop weights are 3dp) — integer math avoids float dust.
  const w3 = Math.round(w * 1000) / 1000;
  const whole = Math.floor(w3);
  const frac3 = Math.round((w3 - whole) * 1000);
  if (frac3 === 0) return whole;          // exact whole
  if (frac3 <= 500) return whole + 0.5;   // .001–.500 → half gram
  return whole + 1;                       // .501–.999 → next whole gram
}

export default makingBillableWeight;