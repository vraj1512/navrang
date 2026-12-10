import { isNangItem, isNangRow, nangPcs } from '../nang/nang';
import { dateSortKey, rupees, sum } from './format';

/**
 * Pure derivation for the supplier ledger.
 *
 * Kept out of the hook so the money maths can be tested without React, and so
 * there is exactly one place where a ledger row is normalised.
 */

export const toEntry = (entry, supplierId, supplierName) => {
  const items = (entry.items || []).map((item) => ({
    ...item,
    supplier_id: item.supplier_id || supplierId,
    supplier_name: item.supplier_name || supplierName,
  }));

  const vouchers = entry.voucher_images?.length
    ? entry.voucher_images
    : entry.voucher_image
      ? [entry.voucher_image]
      : [];

  const photos = [];
  items.forEach((item) => {
    if (item.jewellery_images?.length) photos.push(...item.jewellery_images);
    else if (item.jewellery_image) photos.push(item.jewellery_image);
  });

  return {
    key: `E:${entry.entry_id}`,
    id: entry.entry_id,
    shortId: entry.entry_short_id || `E-${String(entry.entry_id).slice(-6)}`,
    date: entry.entry_date,
    items,
    fine: Number(entry.entry_fine_total) || 0,
    cash: Number(entry.entry_cash_total) || 0,
    status: entry.status || 'approved',
    notes: entry.notes || '',
    createdBy: entry.created_by_name || '',
    vouchers,
    photos,
    displayOrder: entry.display_order,
    firmId: entry.firm_id || 'NJ',
    raw: entry,
  };
};

/**
 * Per-row nang detection for the ledger.
 *
 * Explicit item_kind wins; `nangMode` (the supplier is a nang-setting supplier)
 * is the fallback for legacy prod rows that predate item_kind: gold-zero items
 * whose money lives entirely in extra_charges. A gold item inside a nang
 * supplier's ledger still renders as gold.
 */
export const isNangLedgerRow = (row, nangMode = false) => {
  if (isNangRow(row)) return true;
  if (!nangMode || !(row?.items || []).length) return false;
  return row.items.every((item) => !Number(item?.fine_payable) && !Number(item?.net_weight));
};

/**
 * Collapsed-line summary for a nang row: "2,388 pcs · ₹6/pc", "Goods",
 * or plain "Nang setting" for legacy rows with no piece counts.
 */
export const nangRowSummary = (row) => {
  const items = row?.items || [];
  const nangItems = items.filter((item) => item?.item_kind === 'nang');
  if (nangItems.length) {
    const pcs = nangItems.reduce((total, item) => total + nangPcs(item), 0);
    const rates = [...new Set(nangItems.map((item) => Number(item.rate_per_pc) || 0))];
    const ratePart = rates.length === 1 && rates[0] > 0 ? ` · ₹${rupees(rates[0])}/pc` : '';
    return `${rupees(pcs)} pcs${ratePart}`;
  }
  if (items.length && items.every(isNangItem)) return 'Goods';
  return 'Nang setting';
};

export const SETTLEMENT_KIND = {
  fine_metal: 'metal',
  rate_cut: 'rate',
  money: 'cash',
  money_to_fine: 'm2f',
};

export const toSettlement = (settlement, supplierId, supplierName) => {
  const vouchers = settlement.voucher_images?.length
    ? settlement.voucher_images
    : settlement.voucher_image
      ? [settlement.voucher_image]
      : [];

  return {
    key: `S:${settlement.id}`,
    id: settlement.id,
    shortId: settlement.short_id || `S-${String(settlement.id).slice(-6)}`,
    date: settlement.date,
    kind: SETTLEMENT_KIND[settlement.settlement_type] || 'cash',
    type: settlement.type,
    settlementType: settlement.settlement_type,
    supplierId,
    supplierName,
    amount: Number(settlement.amount) || 0,
    ratePerGram: settlement.rate_per_gram ?? null,
    cashEquivalent: settlement.cash_equivalent ?? null,
    cashPaid: settlement.cash_paid ?? null,
    amountDisplay: settlement.amount_display || '',
    notes: settlement.notes || '',
    courier: settlement.courier || '',
    insuranceValue: settlement.insurance_value ?? null,
    paymentMethod: settlement.payment_method || null,
    vouchers,
    photos: [],
    displayOrder: settlement.display_order,
    firmId: settlement.firm_id || 'NJ',
    raw: settlement,
  };
};

export const toReturn = (ret, supplierId, supplierName) => {
  const vouchers = ret.voucher_images?.length
    ? ret.voucher_images
    : ret.voucher_image
      ? [ret.voucher_image]
      : [];

  return {
    key: `R:${ret.id}`,
    id: ret.id,
    shortId: ret.short_id || `RV-${String(ret.id).slice(-6)}`,
    date: ret.date,
    kind: 'ret',
    type: 'Return',
    supplierId,
    supplierName,
    amount: Number(ret.amount) || 0,
    reason: ret.reason || '',
    notes: ret.notes || '',
    courier: ret.courier || '',
    tracking: ret.tracking_number || '',
    insuranceValue: ret.insurance_value ?? null,
    entryId: ret.entry_id || null,
    entryShortId: ret.entry_short_id || null,
    itemDescription: ret.item_description || '',
    vouchers,
    photos: ret.return_images || [],
    displayOrder: ret.display_order,
    firmId: ret.firm_id || 'NJ',
    raw: ret,
  };
};

/** Reorder rows to match an explicit id list; unknown ids keep their position. */
export const applyManualOrder = (rows, order) => {
  if (!order || !order.length) return rows;
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...rows].sort((a, b) => {
    const ai = rank.has(a.id) ? rank.get(a.id) : Number.MAX_SAFE_INTEGER;
    const bi = rank.has(b.id) ? rank.get(b.id) : Number.MAX_SAFE_INTEGER;
    return ai - bi;
  });
};

export const sortRows = (rows, mode) => {
  if (mode === 'manual') {
    return [...rows].sort((a, b) => {
      const ao = a.displayOrder ?? Number.MAX_SAFE_INTEGER;
      const bo = b.displayOrder ?? Number.MAX_SAFE_INTEGER;
      if (ao !== bo) return ao - bo;
      return dateSortKey(b.date) - dateSortKey(a.date);
    });
  }
  return [...rows].sort((a, b) => {
    const delta = dateSortKey(b.date) - dateSortKey(a.date);
    return mode === 'asc' ? -delta : delta;
  });
};

/**
 * Every figure the bridge displays.
 *
 * `computedFinePending` and `computedCashPending` are the frontend's own
 * arithmetic. They are exposed so a test (and, in development, an eye) can
 * check them against the server's `total_fine_pending` /
 * `total_cash_pending`. If those two ever disagree, one of the two is wrong and
 * the ledger is lying to somebody.
 */
export const deriveTotals = ({ entries = [], settledRows = [], payload = null }) => {
  const entriesFine = sum(entries, (e) => e.fine);
  const entriesCash = sum(entries, (e) => e.cash);

  const settledFine = sum(
    settledRows.filter((s) => s.kind === 'metal' || s.kind === 'rate'),
    (s) => s.amount
  );
  // Money-to-fine translates cash into fine, so these grams ADD to the balance.
  const fineFromMoney = sum(
    settledRows.filter((s) => s.kind === 'm2f'),
    (s) => s.amount
  );
  const returnedFine = sum(
    settledRows.filter((s) => s.kind === 'ret'),
    (s) => s.amount
  );
  const rateCutCash = sum(
    settledRows.filter((s) => s.kind === 'rate'),
    (s) => s.cashEquivalent || 0
  );
  const rateCutPaid = sum(
    settledRows.filter((s) => s.kind === 'rate'),
    (s) => s.cashPaid || 0
  );
  const rateCutRTGS = sum(
    settledRows.filter((s) => s.kind === 'rate' && s.paymentMethod === 'rtgs'),
    (s) => s.cashEquivalent || 0
  );
  const rateCutCashMode = sum(
    settledRows.filter((s) => s.kind === 'rate' && s.paymentMethod === 'cash'),
    (s) => s.cashEquivalent || 0
  );
  const cashPaid = sum(
    settledRows.filter((s) => s.kind === 'cash'),
    (s) => s.amount
  );
  const cashPaidRTGS = sum(
    settledRows.filter((s) => s.kind === 'cash' && s.paymentMethod === 'rtgs'),
    (s) => s.amount
  );
  const cashPaidCashMode = sum(
    settledRows.filter((s) => s.kind === 'cash' && s.paymentMethod === 'cash'),
    (s) => s.amount
  );
  // Money-to-fine rows store grams in `amount`, so their cash lives in cashPaid.
  const cashToFinePaid = sum(
    settledRows.filter((s) => s.kind === 'm2f'),
    (s) => s.cashPaid || 0
  );

  const finePending = Number(payload?.total_fine_pending) || 0;
  const cashPending = Number(payload?.total_cash_pending) || 0;

  const computedFinePending = entriesFine - settledFine - returnedFine + fineFromMoney;
  const computedCashPending =
    entriesCash + rateCutCash - cashPaid - rateCutPaid - cashToFinePaid;

  const fineClearedPct =
    entriesFine > 0
      ? Math.max(0, Math.min(100, ((settledFine + returnedFine - fineFromMoney) / entriesFine) * 100))
      : 0;

  const cashObligation = entriesCash + rateCutCash;
  const cashCleared = cashPaid + rateCutPaid + cashToFinePaid;
  const cashClearedPct = cashObligation > 0 ? Math.min(100, (cashCleared / cashObligation) * 100) : 0;

  return {
    entriesFine,
    entriesCash,
    settledFine,
    fineFromMoney,
    returnedFine,
    rateCutCash,
    rateCutPaid,
    rateCutRTGS,
    rateCutCashMode,
    cashPaid,
    cashPaidRTGS,
    cashPaidCashMode,
    cashToFinePaid,
    finePending,
    cashPending,
    computedFinePending,
    computedCashPending,
    fineClearedPct,
    cashClearedPct,
    counts: {
      entries: entries.length,
      settlements: settledRows.filter((s) => s.kind !== 'ret').length,
      returns: settledRows.filter((s) => s.kind === 'ret').length,
    },
    breakdown: payload?.calculation_breakdown || null,
  };
};

/**
 * The wire name for a visual column.
 *
 * Explicit map, not a ternary: an `entries ? 'entries' : 'settled_out'`
 * fallback silently sends the wrong column if a third one is ever added.
 */
export const API_COLUMN = Object.freeze({
  entries: 'entries',
  settled: 'settled_out',
});

export const apiColumn = (column) => {
  const mapped = API_COLUMN[column];
  if (!mapped) throw new Error(`Unknown ledger column: ${column}`);
  return mapped;
};

/**
 * The PUT target for an entry edit.
 *
 * The ledger API names the field `entry_id`, not `id`. Reading `draft.id` here
 * produced `/jewellery-entries/undefined`, which the API correctly answered with
 * 404 "Entry not found". Failing loudly beats sending a request that cannot
 * succeed.
 */
export const entryUpdateUrl = (entryId) => {
  if (!entryId) throw new Error('entryId is required to update an entry');
  return `/jewellery-entries/${entryId}`;
};
