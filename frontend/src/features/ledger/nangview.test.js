import { isNangLedgerRow, nangRowSummary } from './derive';

/**
 * Nang (diamond/stone setting) ledger view helpers.
 *
 * Figures come from a real voucher: LONGSET C-376=2256 S-22=132 TO=2388 at
 * ₹6/pc, HAR BUTTI 871×6=5226 +209 Pota =5435. Legacy prod rows predate
 * item_kind: gold-zero items whose money lives in extra_charges.
 */

const nangItem = (over = {}) => ({
  item_kind: 'nang',
  c_pcs: 376,
  s_pcs: 22,
  rate_per_pc: 6,
  pota_amount: 0,
  fine_payable: 0,
  net_weight: 0,
  extra_charges: 2388,
  ...over,
});

const goodsItem = (over = {}) => ({
  item_kind: 'goods',
  goods_qty: 10,
  goods_rate: 34,
  fine_payable: 0,
  net_weight: 0,
  extra_charges: 340,
  ...over,
});

const legacyItem = (over = {}) => ({
  // No item_kind: exactly what production rows look like today.
  purity: 0,
  gross_weight: 0,
  net_weight: 0,
  fine_payable: 0,
  extra_charges: 5435,
  item_description: 'HAR BUTTI',
  ...over,
});

const goldItem = (over = {}) => ({
  purity: 91.6,
  gross_weight: 12,
  net_weight: 11.5,
  fine_payable: 10.83,
  extra_charges: 0,
  ...over,
});

const row = (items) => ({ items });

describe('isNangLedgerRow', () => {
  it('detects an explicit nang item without supplier context', () => {
    expect(isNangLedgerRow(row([nangItem()]))).toBe(true);
  });

  it('detects an explicit goods item without supplier context', () => {
    expect(isNangLedgerRow(row([goodsItem()]))).toBe(true);
  });

  it('detects legacy gold-zero rows only in nang mode', () => {
    const legacy = row([legacyItem()]);
    expect(isNangLedgerRow(legacy, true)).toBe(true);
    expect(isNangLedgerRow(legacy, false)).toBe(false);
  });

  it('keeps gold rows as gold even inside a nang supplier ledger', () => {
    expect(isNangLedgerRow(row([goldItem()]), true)).toBe(false);
  });

  it('does not treat a mixed legacy row (gold + zero item) as pure nang', () => {
    expect(isNangLedgerRow(row([goldItem(), legacyItem()]), true)).toBe(false);
  });

  it('treats a mixed row with an explicit nang item as nang', () => {
    expect(isNangLedgerRow(row([nangItem(), goldItem()]), false)).toBe(true);
  });

  it('is false for empty or missing rows', () => {
    expect(isNangLedgerRow(row([]), true)).toBe(false);
    expect(isNangLedgerRow(null, true)).toBe(false);
    expect(isNangLedgerRow(undefined)).toBe(false);
  });

  it('handles legacy rows with string zeros from the wire', () => {
    expect(isNangLedgerRow(row([legacyItem({ fine_payable: '0', net_weight: '0.000' })]), true)).toBe(true);
  });
});

describe('nangRowSummary', () => {
  it('sums C + S pcs and shows the uniform rate (real voucher: 376 + 22 = 398)', () => {
    expect(nangRowSummary(row([nangItem()]))).toBe('398 pcs · ₹6/pc');
  });

  it('sums pcs across multiple nang items', () => {
    const second = nangItem({ c_pcs: 871, s_pcs: 0, pota_amount: 209, extra_charges: 5435 });
    // 398 + 871 = 1269 pcs, both at ₹6/pc.
    expect(nangRowSummary(row([nangItem(), second]))).toBe('1,269 pcs · ₹6/pc');
  });

  it('drops the rate when items disagree on it', () => {
    const dearer = nangItem({ rate_per_pc: 7, extra_charges: 2786 });
    expect(nangRowSummary(row([nangItem(), dearer]))).toBe('796 pcs');
  });

  it('ignores goods items in the pcs count', () => {
    expect(nangRowSummary(row([nangItem(), goodsItem()]))).toBe('398 pcs · ₹6/pc');
  });

  it('labels an all-goods row as Goods', () => {
    expect(nangRowSummary(row([goodsItem()]))).toBe('Goods');
  });

  it('falls back to Nang setting for legacy rows without piece data', () => {
    expect(nangRowSummary(row([legacyItem()]))).toBe('Nang setting');
    expect(nangRowSummary(row([]))).toBe('Nang setting');
    expect(nangRowSummary(null)).toBe('Nang setting');
  });

  it('does not show a rate of zero', () => {
    expect(nangRowSummary(row([nangItem({ rate_per_pc: 0 })]))).toBe('398 pcs');
  });
});
