/**
 * Nang (diamond/stone setting) suppliers — shared contract.
 *
 * These suppliers (Haydarbhai Nang sitting, Sefudinbhai Nang Sitting) do
 * per-piece setting labour and sell small goods (moti/pearls etc). No gold
 * ever moves: fine_payable is always 0 and the money lives in extra_charges.
 *
 * Paper voucher shape (verified against real vouchers):
 *   LONGSET  C-376=2256  S-22=132  TO=2388      (₹6/pc)
 *   HAR BUTTI  871x6=5226  +209 Pota  =5435
 * C and S are both swarovski stones (same rate). P/Pota is an extra cash line.
 *
 * Wire fields on JewelleryItem (all optional, absent on gold items):
 *   item_kind: 'nang' | 'goods'
 *   c_pcs, s_pcs: int          — swarovski piece counts (nang)
 *   rate_per_pc: float         — ₹ per piece, usually 6 (nang)
 *   pota_amount: float         — extra ₹ pota line (nang)
 *   goods_qty, goods_rate      — optional qty × rate helper (goods/moti)
 * extra_charges always carries the final ₹ total (ledger math already uses it).
 */

export const NANG_RATE_DEFAULT = 6;

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

const round2 = (v) => Math.round(v * 100) / 100;

/** Supplier-level detection: explicit type wins, name is the legacy fallback. */
export const isNangSupplier = (supplier) =>
  Boolean(supplier) &&
  (supplier.supplier_type === 'nang' || /nang\s*sitting/i.test(supplier.name || ''));

/** Item-level detection: stored kind, independent of supplier naming. */
export const isNangItem = (item) => item?.item_kind === 'nang' || item?.item_kind === 'goods';

/** A ledger entry row is a nang row if any item carries a nang kind. */
export const isNangRow = (row) => (row?.items || []).some(isNangItem);

export const nangPcs = (item) => num(item?.c_pcs) + num(item?.s_pcs);

/** ₹ total for a setting-labour item: (C + S) × rate + pota. */
export const calcNangTotal = (item) =>
  round2(nangPcs(item) * num(item?.rate_per_pc) + num(item?.pota_amount));

/** ₹ total for a goods item: qty × rate when both given, else the entered amount. */
export const calcGoodsTotal = (item) => {
  const qty = num(item?.goods_qty);
  const rate = num(item?.goods_rate);
  if (qty > 0 && rate > 0) return round2(qty * rate);
  return round2(num(item?.extra_charges));
};

/** ₹ total for either kind. */
export const calcNangItemTotal = (item) =>
  item?.item_kind === 'goods' ? calcGoodsTotal(item) : calcNangTotal(item);

const baseBlank = () => ({
  purity: '',
  gross_weight: '',
  net_weight: '',
  wastage_percent: '',
  ghat_weight: '',
  fine_payable: 0,
  extra_charges: '',
  item_description: '',
  jewellery_image: null,
  jewellery_images: [],
  jewellery_previews: [],
  jewellery_preview: '',
});

export const emptyNangItem = () => ({
  ...baseBlank(),
  item_kind: 'nang',
  c_pcs: '',
  s_pcs: '',
  rate_per_pc: String(NANG_RATE_DEFAULT),
  pota_amount: '',
});

export const emptyGoodsItem = () => ({
  ...baseBlank(),
  item_kind: 'goods',
  goods_qty: '',
  goods_rate: '',
});

/**
 * Submission payload for one nang/goods item. Gold fields are pinned to zero
 * so the existing fine-payable validator passes and no gold hits the books.
 */
export const toNangPayload = (item, supplier) => {
  const kind = item.item_kind === 'goods' ? 'goods' : 'nang';
  const payload = {
    supplier_id: supplier.id,
    supplier_name: supplier.name,
    purity: 0,
    gross_weight: 0,
    net_weight: 0,
    wastage_percent: 0,
    ghat_weight: 0,
    fine_payable: 0,
    item_kind: kind,
    extra_charges: calcNangItemTotal(item),
    item_description: item.item_description || '',
    jewellery_image: item.jewellery_image || null,
    jewellery_images: item.jewellery_images || [],
  };
  if (kind === 'nang') {
    payload.c_pcs = Math.max(0, Math.round(num(item.c_pcs)));
    payload.s_pcs = Math.max(0, Math.round(num(item.s_pcs)));
    payload.rate_per_pc = num(item.rate_per_pc);
    payload.pota_amount = num(item.pota_amount);
    // Recompute from the ROUNDED pcs so the wire total always matches the
    // backend's (c_pcs+s_pcs)*rate+pota check (±₹1). Fractional typed pcs
    // would otherwise round on the wire but not in the total.
    payload.extra_charges = round2(
      (payload.c_pcs + payload.s_pcs) * payload.rate_per_pc + payload.pota_amount
    );
  } else {
    const qty = num(item.goods_qty);
    const rate = num(item.goods_rate);
    const amount = round2(num(item.extra_charges));
    // The user may override the amount. The backend rejects qty*rate that
    // disagrees with extra_charges, so an overridden amount is sent as a
    // free-amount goods line (qty/rate zeroed) instead of failing the PUT.
    if (qty > 0 && rate > 0 && Math.abs(amount - round2(qty * rate)) <= 1) {
      payload.goods_qty = qty;
      payload.goods_rate = rate;
    } else {
      payload.goods_qty = 0;
      payload.goods_rate = 0;
    }
    payload.extra_charges = amount;
  }
  return payload;
};