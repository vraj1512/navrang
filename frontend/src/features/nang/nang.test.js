import {
  NANG_RATE_DEFAULT,
  isNangSupplier,
  isNangItem,
  emptyNangItem,
  emptyGoodsItem,
  calcNangTotal,
  calcGoodsTotal,
  calcNangItemTotal,
  toNangPayload,
} from './nang';

/**
 * Fixtures are the two real paper vouchers from the nang sitting suppliers:
 *   LONGSET    C-376=2256  S-22=132  TO=2388        (₹6/pc, no pota)
 *   HAR BUTTI  871x6=5226  +209 Pota  =5435
 */

const longsetVoucher = {
  item_kind: 'nang',
  item_description: 'Longset',
  c_pcs: '376',
  s_pcs: '22',
  rate_per_pc: '6',
  pota_amount: '',
};

const harButtiVoucher = {
  item_kind: 'nang',
  item_description: 'Karan savaliya har butti',
  c_pcs: '871',
  s_pcs: '',
  rate_per_pc: '6',
  pota_amount: '209',
};

const supplier = { id: 'sup-nang-1', name: 'Haydarbhai Nang sitting' };

describe('calcNangTotal matches the real vouchers', () => {
  test('LONGSET: C 376 + S 22 at ₹6 = ₹2388', () => {
    expect(calcNangTotal(longsetVoucher)).toBe(2388);
  });

  test('HAR BUTTI: 871 × ₹6 + ₹209 pota = ₹5435', () => {
    expect(calcNangTotal(harButtiVoucher)).toBe(5435);
  });

  test('missing/blank fields count as zero, never NaN', () => {
    expect(calcNangTotal({ item_kind: 'nang' })).toBe(0);
    expect(calcNangTotal(emptyNangItem())).toBe(0);
  });
});

describe('calcGoodsTotal', () => {
  test('qty × rate when both are given', () => {
    expect(calcGoodsTotal({ item_kind: 'goods', goods_qty: '12', goods_rate: '35' })).toBe(420);
  });

  test('falls back to the entered amount when qty or rate is absent', () => {
    expect(calcGoodsTotal({ item_kind: 'goods', extra_charges: '500' })).toBe(500);
    expect(calcGoodsTotal({ item_kind: 'goods', goods_qty: '12', extra_charges: '500' })).toBe(500);
    expect(calcGoodsTotal({ item_kind: 'goods', goods_rate: '35', extra_charges: '500' })).toBe(500);
  });

  test('calcNangItemTotal routes by kind', () => {
    expect(calcNangItemTotal(longsetVoucher)).toBe(2388);
    expect(calcNangItemTotal({ item_kind: 'goods', goods_qty: '10', goods_rate: '6' })).toBe(60);
  });
});

describe('toNangPayload', () => {
  test('nang item: gold pinned to 0, ₹ total in extra_charges, pcs are ints', () => {
    const payload = toNangPayload(
      { ...longsetVoucher, s_pcs: 22, purity: '92', gross_weight: '10', net_weight: '9' },
      supplier
    );
    expect(payload.supplier_id).toBe('sup-nang-1');
    expect(payload.supplier_name).toBe('Haydarbhai Nang sitting');
    expect(payload.item_kind).toBe('nang');
    expect(payload.purity).toBe(0);
    expect(payload.gross_weight).toBe(0);
    expect(payload.net_weight).toBe(0);
    expect(payload.wastage_percent).toBe(0);
    expect(payload.ghat_weight).toBe(0);
    expect(payload.fine_payable).toBe(0);
    expect(payload.extra_charges).toBe(2388);
    expect(payload.c_pcs).toBe(376);
    expect(payload.s_pcs).toBe(22);
    expect(Number.isInteger(payload.c_pcs)).toBe(true);
    expect(Number.isInteger(payload.s_pcs)).toBe(true);
    expect(payload.rate_per_pc).toBe(6);
    expect(payload.pota_amount).toBe(0);
    expect(payload.item_description).toBe('Longset');
  });

  test('fractional pcs inputs are coerced to ints on the wire', () => {
    const payload = toNangPayload({ ...longsetVoucher, c_pcs: '376.4', s_pcs: '22.6' }, supplier);
    expect(payload.c_pcs).toBe(376);
    expect(payload.s_pcs).toBe(23);
    expect(Number.isInteger(payload.c_pcs)).toBe(true);
    expect(Number.isInteger(payload.s_pcs)).toBe(true);
  });

  test('nang item with pota lands ₹5435 in extra_charges', () => {
    const payload = toNangPayload(harButtiVoucher, supplier);
    expect(payload.extra_charges).toBe(5435);
    expect(payload.pota_amount).toBe(209);
    expect(payload.fine_payable).toBe(0);
  });

  test('goods item: gold pinned to 0, amount overridable, no pcs fields', () => {
    // qty × rate consistent with the amount: keep qty/rate on the wire
    const payload = toNangPayload(
      { ...emptyGoodsItem(), item_description: 'Moti', goods_qty: '10', goods_rate: '35', extra_charges: '350' },
      supplier
    );
    expect(payload.item_kind).toBe('goods');
    expect(payload.fine_payable).toBe(0);
    expect(payload.gross_weight).toBe(0);
    expect(payload.extra_charges).toBe(350);
    expect(payload.goods_qty).toBe(10);
    expect(payload.goods_rate).toBe(35);
    expect(payload.c_pcs).toBeUndefined();
    expect(payload.s_pcs).toBeUndefined();

    // User OVERRODE the amount (300 ≠ 10×35): amount wins, qty/rate zeroed
    // so the backend qty*rate check cannot reject the PUT.
    const override = toNangPayload(
      { ...emptyGoodsItem(), item_description: 'Moti', goods_qty: '10', goods_rate: '35', extra_charges: '300' },
      supplier
    );
    expect(override.extra_charges).toBe(300);
    expect(override.goods_qty).toBe(0);
    expect(override.goods_rate).toBe(0);

    const freeAmount = toNangPayload({ ...emptyGoodsItem(), extra_charges: '300' }, supplier);
    expect(freeAmount.extra_charges).toBe(300);
  });

  test('fractional pcs: wire total recomputed from ROUNDED pcs (backend ±₹1 safe)', () => {
    const payload = toNangPayload(
      { ...longsetVoucher, c_pcs: '10.4', s_pcs: '0', rate_per_pc: '6' },
      supplier
    );
    expect(payload.c_pcs).toBe(10);
    // 10.4×6=62.4 would fail backend check vs rounded 10×6=60; wire must be 60
    expect(payload.extra_charges).toBe(60);
  });
});

describe('isNangSupplier', () => {
  test('matches both real supplier names case-insensitively', () => {
    expect(isNangSupplier({ name: 'Haydarbhai Nang sitting' })).toBe(true);
    expect(isNangSupplier({ name: 'Sefudinbhai Nang Sitting' })).toBe(true);
    expect(isNangSupplier({ name: 'HAYDARBHAI NANG SITTING' })).toBe(true);
    expect(isNangSupplier({ name: 'sefudinbhai nang  sitting' })).toBe(true);
  });

  test('explicit supplier_type wins regardless of name', () => {
    expect(isNangSupplier({ name: 'Some Vendor', supplier_type: 'nang' })).toBe(true);
  });

  test('rejects gold suppliers and empty input', () => {
    expect(isNangSupplier({ name: 'Mehta Gold Traders' })).toBe(false);
    expect(isNangSupplier({ name: 'Zaveri Bazaar Jewellers' })).toBe(false);
    expect(isNangSupplier(null)).toBe(false);
    expect(isNangSupplier(undefined)).toBe(false);
    expect(isNangSupplier({})).toBe(false);
  });
});

describe('blank item shapes', () => {
  test('emptyNangItem defaults to rate 6 and kind nang', () => {
    const item = emptyNangItem();
    expect(item.item_kind).toBe('nang');
    expect(item.rate_per_pc).toBe(String(NANG_RATE_DEFAULT));
    expect(NANG_RATE_DEFAULT).toBe(6);
    expect(item.c_pcs).toBe('');
    expect(item.s_pcs).toBe('');
    expect(item.pota_amount).toBe('');
    expect(isNangItem(item)).toBe(true);
  });

  test('emptyGoodsItem starts as goods with blank qty/rate', () => {
    const item = emptyGoodsItem();
    expect(item.item_kind).toBe('goods');
    expect(item.goods_qty).toBe('');
    expect(item.goods_rate).toBe('');
    expect(isNangItem(item)).toBe(true);
    expect(isNangItem({ purity: '92' })).toBe(false);
  });
});