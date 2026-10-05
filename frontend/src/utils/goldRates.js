/**
 * Single source of truth for gold rate derivations shared across pages.
 *
 * Review #5 (Sep 21): the 21K rate was computed as `rate_24k * 0.875` in
 * five hand-copied places (POSNew.js, POS.js x2, StockEntry.js,
 * stockToPosItem.js). If the business factor ever changes, every copy had
 * to be found and updated in sync. This module is the only place the
 * frontend factor lives.
 *
 * 21K = 21/24 fine gold = 0.875 purity.
 *
 * Backend mirrors this in backend/app/utils/gold_rates.py
 * (GOLD_21K_FACTOR). The two must be changed together if ever adjusted.
 */

export const GOLD_21K_FACTOR = 0.875;

/**
 * Derive the 21K rate from a 24K rate, rounded to 2 decimals (paise),
 * matching the backend's money_round behaviour.
 *
 * @param {number|string} rate24k - Today's 24K rate
 * @returns {number} Rounded 21K rate (0 when input is not a positive number)
 */
export function compute21KRate(rate24k) {
  const n = Number(rate24k);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * GOLD_21K_FACTOR * 100) / 100;
}

export function roundQuotationRate(rate) {
  const value = Number(rate);
  return Number.isFinite(value) ? Math.round(value / 10) * 10 : rate;
}
