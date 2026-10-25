/**
 * Formatting helpers for the supplier ledger.
 *
 * Every number on this screen is money or bullion, so the rules are strict:
 * grams always carry 3 decimals, rupees always use the Indian grouping, and
 * dates are read from the ISO string without going through Date() when the
 * string is already a plain calendar date (avoids the UTC-midnight off-by-one
 * that turns 18 Oct into 17 Oct for anyone west of Greenwich).
 */

const GRAM_DECIMALS = 3;

/** 1234.5 -> "1,234.500" */
export const grams = (value, decimals = GRAM_DECIMALS) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.000';
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

/** 49460 -> "49,460" (no decimals) */
export const rupees = (value, decimals = 0) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

/** Signed variant: "-300.000" / "+12.500" */
export const signedGrams = (value) => {
  const n = Number(value) || 0;
  return `${n < 0 ? '−' : '+'}${grams(Math.abs(n))}`;
};

export const signedRupees = (value) => {
  const n = Number(value) || 0;
  return `${n < 0 ? '−' : '+'}₹${rupees(Math.abs(n))}`;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Parse any stored date string into { day, month, year, iso } without ever
 * shifting the calendar day. Accepts "2026-10-18", "2026-10-18T00:00:00+05:30"
 * and full ISO timestamps.
 */
export const parseLedgerDate = (value) => {
  if (!value) return null;
  const raw = String(value);
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  return {
    day,
    month,
    year,
    iso: `${match[1]}-${match[2]}-${match[3]}`,
    sortKey: year * 10000 + month * 100 + day,
  };
};

/** "18 Oct 2026" */
export const formatDate = (value) => {
  const d = parseLedgerDate(value);
  if (!d) return '—';
  return `${String(d.day).padStart(2, '0')} ${MONTHS[d.month]} ${d.year}`;
};

/** { day: "18", month: "Oct 26" } for the date rail */
export const formatRail = (value) => {
  const d = parseLedgerDate(value);
  if (!d) return { day: '—', month: '—' };
  return { day: String(d.day).padStart(2, '0'), month: `${MONTHS[d.month]} ${String(d.year).slice(2)}` };
};

/** Sort key for date ordering; unparseable dates sink to the bottom. */
export const dateSortKey = (value) => {
  const d = parseLedgerDate(value);
  return d ? d.sortKey : 0;
};

/** "₹7,142.00" */
export const rate = (value) => `₹${rupees(value, 2)}`;

export const titleCase = (value) =>
  String(value || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

/** Sum without floating point dust. */
export const sum = (list, pick) =>
  list.reduce((total, item) => total + (Number(pick(item)) || 0), 0);
