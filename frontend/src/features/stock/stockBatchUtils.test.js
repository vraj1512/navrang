import {
  applyPurityPreset, applySupplierWastage, buildStockPayload, calculateOldStockChargeAllocation, cleanHuidsForPayload, computeNetWeight,
  getStockRowIssues, getTagPrintDecision, getTagPrintRecommendation, grossWeightPerPiece, hasCanonicalPurityPreset, huidPurityForStockTouch, inferPhysicalPieceCount, inferPieceCount, normalizeHuidCode,
  huidManagerEntryIds, normalizePurityPreset, prepareImportedHuidSlots,
  makeHuidSlot, normalizeRestoredBatchRows, resizeHuids, slotFromHuidManagerEntry, syncHuidSlots, supplierTagFieldsFromUrls, supplierTagUrlsFromItem, supplierWastageFor, validateStockRow,
  removeBatchDraftRow, duplicateStockRow, purityPatchFromBisTouch,
} from './stockBatchUtils';
import { ADDON_TYPES, COMMON_ADDONS, MORE_ADDON_TYPES, makeAddon, recalcAddon } from './posAddons';

test('shows corrected addon names and Copper Core Pipe in quick charges', () => {
  expect(COMMON_ADDONS).toContain('Oxodized');
  expect(COMMON_ADDONS).toContain('Copper Core Pipe');
  expect(ADDON_TYPES.some(({ type }) => type === 'Swarovski')).toBe(true);
  expect(ADDON_TYPES.some(({ type }) => type === 'Copper Core Pipe')).toBe(true);
  expect(MORE_ADDON_TYPES.map(({ type }) => type)).toEqual(expect.arrayContaining(['Poto', 'Moti']));
});

test('splits old-stock value 70/30 and keeps hallmark fixed at 75 per piece', () => {
  expect(calculateOldStockChargeAllocation(0.25, 15000, 1)).toEqual({
    metalValue: 3750, pieceCount: 1, Diamond: 2625, Rhodium: 1125, Hallmark: 75,
  });
  expect(calculateOldStockChargeAllocation(0.25, 15000, 2).Hallmark).toBe(150);
  expect(calculateOldStockChargeAllocation(0.25, 15000, 3).Hallmark).toBe(225);
});

test('creates Hallmark from the current physical piece count', () => {
  expect(makeAddon('Hallmark', inferPieceCount('TOPS', 'EARINGS'))).toMatchObject({ quantity: 2, rate: 75, amount: 150 });
  expect(makeAddon('Hallmark', 3)).toMatchObject({ quantity: 3, rate: 75, amount: 225 });
});

test('prevents hallmark rate and amount from changing away from 75 per piece', () => {
  expect(recalcAddon({ addon_type: 'Hallmark', quantity: 2, rate: 999, amount: 999 }, 'amount', 500)).toMatchObject({
    quantity: 2, rate: 75, amount: 150,
  });
});

const completeRow = {
  client_id: 'client-1',
  idempotency_key: 'stock:key-1',
  create_status: 'draft',
  created_tag_number: null,
  create_error: '',
  item_name: 'Ladies Ring',
  category: 'Ring',
  subcategory: '',
  metal: 'Gold',
  piece_count: 1,
  purity: '22K',
  touch: '916',
  supplier_purity: '92',
  wastage_percent: '4',
  gross_weight_grams: '10',
  less_weight_grams: '0.2',
  packaging_weight_grams: '0.1',
  melting_ghat_grams: '0.05',
  making_code: 'AJ9.5',
  making_charges: '',
  making_charge_type: 'Fixed',
  making_charge_rate: '',
  diamond_charges: '',
  rhodium_charges: '',
  hallmark_charges: '',
  other_charges: '',
  huid: '',
  has_bis_hallmark: false,
  size: '',
  status: 'pending_hallmark',
  location: 'showroom',
  shelf: '',
  storage_location_name: '',
  image_urls: ['/api/images/ring.jpg'],
  supplier_tag_image_url: '/api/images/tag.jpg',
  notes: '',
};

test('uses supplier purity wastage defaults without replacing manual wastage', () => {
  const supplier = { default_wastage: { '92.0': 4, 84: 4.5 } };
  expect(supplierWastageFor(supplier, '92')).toBe('4');
  expect(supplierWastageFor(supplier, '84')).toBe('4.5');
  expect(applyPurityPreset({ ...completeRow, wastage_auto_filled: true }, '84', supplier)).toMatchObject({
    supplier_purity: '84', purity: '20K', touch: '833', wastage_percent: '4.5',
  });
  expect(applyPurityPreset({ ...completeRow, wastage_percent: '7', wastage_auto_filled: false }, '84', supplier))
    .toMatchObject({ wastage_percent: '7', wastage_auto_filled: false });
  expect(applySupplierWastage({ ...completeRow, wastage_percent: '4', wastage_auto_filled: true }, supplier, '84'))
    .toMatchObject({ wastage_percent: '4.5', wastage_auto_filled: true });
  expect(applySupplierWastage({ ...completeRow, wastage_percent: '4', wastage_auto_filled: true }, { default_wastage: {} }, '84'))
    .toMatchObject({ wastage_percent: '', wastage_auto_filled: false });
});

test.each([
  [{ purity: '91.6' }, { supplierPurity: '92', purity: '22K', touch: '916' }],
  [{ touch: '875' }, { supplierPurity: '87.5', purity: '21K', touch: '875' }],
  [{ purity: '87.5' }, { supplierPurity: '87.5', purity: '21K', touch: '875' }],
  [{ touch: '833' }, { supplierPurity: '84', purity: '20K', touch: '833' }],
  [{ supplier_purity: '92', touch: '', purity: '83.30' }, { supplierPurity: '84', purity: '20K', touch: '833' }],
  [{ supplier_purity: '92', touch: '', purity: '75.50' }, { supplierPurity: '75', purity: '18K', touch: '750' }],
  [{ purity: '750' }, { supplierPurity: '75', purity: '18K', touch: '750' }],
  [{ supplier_purity: 58.5 }, { supplierPurity: '58.5', purity: '14K', touch: '585' }],
])('normalizes imported legacy purity to the POS preset', (source, expected) => {
  expect(normalizePurityPreset(source)).toMatchObject(expected);
});

test('only accepts a complete canonical POS purity tuple', () => {
  expect(hasCanonicalPurityPreset({ supplier_purity: '92', purity: '22K', touch: '916' })).toBe(true);
  expect(hasCanonicalPurityPreset({ supplier_purity: '92', purity: '18K', touch: '750' })).toBe(false);
  expect(hasCanonicalPurityPreset({ supplier_purity: '87.5', purity: '21K', touch: '875' })).toBe(true);
  expect(normalizePurityPreset({ purity: '21K', touch: '875' })).toMatchObject({ purity: '21K', touch: '875' });
  expect(normalizePurityPreset({ supplier_purity: '92', touch: '', purity: '87.5' })).toMatchObject({ supplierPurity: '87.5', purity: '21K', touch: '875' });
  expect(huidPurityForStockTouch('875')).toBe('833');
  expect(huidPurityForStockTouch('916')).toBe('916');
});

test('BIS touch maps to a canonical POS purity patch only when it differs', () => {
  const row22 = { metal: 'Gold', purity: '22K', touch: '916', supplier_purity: '92' };
  // Same purity already set -> no patch (no useless state churn).
  expect(purityPatchFromBisTouch(row22, '916')).toBeNull();
  // Wrong default corrected from the certificate.
  expect(purityPatchFromBisTouch(row22, '750')).toEqual({ purity: '18K', touch: '750', supplier_purity: '75' });
  expect(purityPatchFromBisTouch(row22, '585')).toEqual({ purity: '14K', touch: '585', supplier_purity: '58.5' });
  // 833 certificate on a 21K/875 row keeps the 875 stock preset.
  const row21 = { metal: 'Gold', purity: '21K', touch: '875', supplier_purity: '87.5' };
  expect(purityPatchFromBisTouch(row21, '833')).toBeNull();
  expect(purityPatchFromBisTouch(row22, '833')).toEqual({ purity: '20K', touch: '833', supplier_purity: '84' });
  // Unknown touch or silver never produces a patch.
  expect(purityPatchFromBisTouch(row22, '999')).toBeNull();
  expect(purityPatchFromBisTouch(row22, '')).toBeNull();
  expect(purityPatchFromBisTouch({ metal: 'Silver', purity: '92', touch: '92' }, '916')).toBeNull();
});

test('subtracts Copper Core Pipe weight from gold net weight exactly once', () => {
  expect(computeNetWeight({ ...completeRow, addons: [{ addon_type: 'Copper Core Pipe', weight: 2 }] })).toBe(7.65);
  expect(buildStockPayload({ ...completeRow, addons: [{ addon_type: 'Copper Core Pipe', weight: 2, quantity: 1, amount: 0 }], huids: [{ huid: 'ABC123' }] }, { batch_id: 'B-1', supplier_batch: '', po_number: '' }, null)).toMatchObject({
    net_weight_grams: 7.65,
    huids: [],
    huid_manager_entry_ids: [],
    hallmark_state: 'stamped_no_huid',
  });
});

test('blocks a stock row when deductions reduce net weight to zero', () => {
  const zeroNetRow = {
    ...completeRow,
    gross_weight_grams: '5',
    less_weight_grams: '4.5',
    packaging_weight_grams: '0.5',
    melting_ghat_grams: '0',
  };

  expect(getStockRowIssues(zeroNetRow)).toContainEqual({
    field: 'net_weight_grams',
    label: 'positive net weight',
    message: 'Net weight must be more than 0 after deductions',
  });
});

test('repairs piece count and Hallmark when restoring an old TOPS batch draft', () => {
  const [restored] = normalizeRestoredBatchRows([{
    category: 'TOPS', item_name: 'EARINGS', piece_count: 1, huids: [{ huid: 'QRP11S' }, { huid: 'QM3NLF' }],
    addons: [{ addon_type: 'Hallmark', quantity: 1, rate: 75, amount: 75 }],
  }]);
  expect(restored.piece_count).toBe(2);
  expect(restored.huids).toHaveLength(2);
  expect(restored.addons[0]).toMatchObject({ quantity: 2, rate: 75, amount: 150 });
});

test('keeps legacy FastAPI validation objects out of restored batch JSX', () => {
  const [restored] = normalizeRestoredBatchRows([{
    ...completeRow,
    create_status: 'failed',
    create_error: [{
      loc: ['body', 'net_weight_grams'],
      msg: 'Value error, Net weight must be greater than zero after deductions',
      type: 'value_error',
    }],
  }]);

  expect(restored.create_status).toBe('failed');
  expect(typeof restored.create_error).toBe('string');
  expect(restored.create_error).toBe('Previous save failed. Review this item and try again.');
});

test('removes a draft row and keeps the correct neighboring row active', () => {
  const rows = [
    { ...completeRow, client_id: 'first', item_name: 'Ring' },
    { ...completeRow, client_id: 'second', item_name: 'Tops' },
    { ...completeRow, client_id: 'third', item_name: 'Pendant' },
  ];

  expect(removeBatchDraftRow(rows, 2, 1)).toMatchObject({
    removed: { client_id: 'second' },
    activeIndex: 1,
    rows: [{ client_id: 'first' }, { client_id: 'third' }],
  });
  expect(removeBatchDraftRow(rows, 0, 2)).toMatchObject({
    removed: { client_id: 'third' },
    activeIndex: 0,
  });
});

test('does not remove a stock row that was already created', () => {
  const rows = [{ ...completeRow, create_status: 'created', created_tag_number: 14001 }];
  expect(removeBatchDraftRow(rows, 0, 0)).toEqual({ rows, activeIndex: 0, removed: null });
});

test('requires the jewellery photo for staff but keeps the supplier tag photo optional', () => {
  const withoutPhotos = { ...completeRow, image_urls: [], supplier_tag_image_url: '' };
  expect(validateStockRow(withoutPhotos, { imagesRequired: true })).toBe('Add a jewellery photo');
  expect(validateStockRow({ ...completeRow, supplier_tag_image_url: '' }, { imagesRequired: true })).toBe('');
  expect(validateStockRow(withoutPhotos, { imagesRequired: false })).toBe('');
});

test('reports only real requirements for an imported row', () => {
  const importedRow = {
    ...completeRow,
    making_code: '',
    wastage_percent: '',
    supplier_tag_image_url: '',
  };

  expect(getStockRowIssues(importedRow, { imagesRequired: true })).toEqual([]);
});

test('builds a backend stock payload with batch, supplier and numeric values', () => {
  const payload = buildStockPayload(
    completeRow,
    { batch_id: 'STK-20260721-TEST', supplier_batch: 'JUL-21', po_number: '' },
    { id: 'supplier-1', name: 'Rajkot Gold Works' },
  );
  expect(payload).toMatchObject({
    batch_id: 'STK-20260721-TEST',
    supplier_id: 'supplier-1',
    supplier_name: 'Rajkot Gold Works',
    supplier_purity: 92,
    wastage_percent: 4,
    net_weight_grams: 9.65,
    thumbnail_url: '/api/images/ring.jpg',
  });
  expect(payload.idempotency_key).toBeUndefined();
});

test('keeps the first supplier tag photo plus one extra for the back', () => {
  expect(supplierTagUrlsFromItem({
    supplier_tag_image_url: '/api/images/tag-front.jpg',
    supplier_tag_image_urls: ['/api/images/tag-back.jpg', '/api/images/tag-front.jpg', ''],
  })).toEqual(['/api/images/tag-front.jpg', '/api/images/tag-back.jpg']);
  expect(supplierTagFieldsFromUrls(['/api/images/tag-front.jpg', '/api/images/tag-back.jpg', '/api/images/extra.jpg'])).toEqual({
    supplier_tag_image_url: '/api/images/tag-front.jpg',
    supplier_tag_image_urls: ['/api/images/tag-back.jpg'],
  });
  expect(buildStockPayload(
    {
      ...completeRow,
      supplier_tag_image_url: '/api/images/tag-front.jpg',
      supplier_tag_image_urls: ['/api/images/tag-back.jpg'],
      supplier_tag_image_rotations: [90, 180],
    },
    { batch_id: 'STK-20260721-TEST' },
    { id: 'supplier-1', name: 'Rajkot Gold Works' },
  )).toMatchObject({
    supplier_tag_image_url: '/api/images/tag-front.jpg',
    supplier_tag_image_urls: ['/api/images/tag-back.jpg'],
    supplier_tag_image_rotations: [90, 180],
  });
});

test('recommends tags below 2g or with HUID and keeps exactly 2g untagged by default', () => {
  expect(getTagPrintRecommendation({ gross_weight_grams: '1.999', huids: [] })).toMatchObject({
    recommended: true, reason: 'under_2g',
  });
  expect(getTagPrintRecommendation({ gross_weight_grams: '2.000', huids: [] })).toMatchObject({
    recommended: false, reason: 'not_required',
  });
  expect(getTagPrintRecommendation({
    gross_weight_grams: '8.500',
    huids: [{ huid: 'AB12CD' }],
  })).toMatchObject({ recommended: true, reason: 'has_huid' });
});

test('maps manual print selection to explicit backend intent', () => {
  expect(getTagPrintDecision({ gross_weight_grams: '1.999', huids: [], print_selected: false })).toMatchObject({
    selected: false, intent: 'print_later',
  });
  expect(getTagPrintDecision({ gross_weight_grams: '5', huids: [], print_selected: false })).toMatchObject({
    selected: false, intent: 'no_tag',
  });
  expect(getTagPrintDecision({ gross_weight_grams: '5', huids: [], print_selected: true })).toMatchObject({
    selected: true, intent: 'print_now', label: 'Manually selected',
  });
});

test('includes the physical tag intent in the stock payload', () => {
  const payload = buildStockPayload(
    { ...completeRow, gross_weight_grams: '2.000', huids: [], print_selected: false },
    { batch_id: 'NJ-260814-01', supplier_batch: '', po_number: '' },
    { id: 'supplier-1', name: 'Rajkot Gold Works' },
  );
  expect(payload.tag_print_intent).toBe('no_tag');
  expect(payload.print_selected).toBeUndefined();
});

test('rolls batch addons into charge fields exactly like single-item entry', () => {
  const rowWithAddons = {
    ...completeRow,
    addons: [
      { addon_type: 'Diamond', label: 'Diamond', quantity: 2, weight: 0.1, rate: 500, amount: 1000 },
      { addon_type: 'Hallmark', label: 'Hallmark', quantity: 1, weight: 0, rate: 75, amount: 75 },
      { addon_type: 'Kundan', label: 'Kundan work', quantity: 1, weight: 0, rate: 0, amount: 300 },
    ],
  };
  const payload = buildStockPayload(
    rowWithAddons,
    { batch_id: 'NJ-260724-01', supplier_batch: '', po_number: '' },
    { id: 'supplier-1', name: 'Rajkot Gold Works' },
  );
  expect(payload.diamond_charges).toBe(1000);
  expect(payload.hallmark_charges).toBe(75);
  expect(payload.other_charges).toBe(300);
  expect(payload.other_charges_desc).toBe('Kundan work:300');
  expect(payload.addons).toHaveLength(3);
});

test('saves no-HUID hallmark and BIS hallmark as exclusive choices', () => {
  const batch = { batch_id: 'NJ-260812-01', supplier_batch: '', po_number: '' };
  const supplier = { id: 'supplier-1', name: 'Rajkot Gold Works' };

  const withoutTriangle = buildStockPayload({
    ...completeRow,
    huids: [],
    hallmark_state: 'stamped_no_huid',
    has_bis_hallmark: false,
  }, batch, supplier);
  const bisWithoutHuid = buildStockPayload({
    ...completeRow,
    huids: [],
    hallmark_state: 'stamped_no_huid',
    has_bis_hallmark: true,
  }, batch, supplier);
  const notHallmarked = buildStockPayload({
    ...completeRow,
    huids: [],
    hallmark_state: 'not_hallmarked',
    has_bis_hallmark: true,
  }, batch, supplier);

  expect(withoutTriangle).toMatchObject({ hallmark_state: 'stamped_no_huid', has_bis_hallmark: false });
  expect(bisWithoutHuid).toMatchObject({ hallmark_state: 'stamped_no_huid', has_bis_hallmark: true });
  expect(notHallmarked).toMatchObject({ hallmark_state: 'not_hallmarked', has_bis_hallmark: false });
});

test('removing the last HUID returns a BIS item to HUID pending', () => {
  const payload = buildStockPayload({
    ...completeRow,
    huid: 'AB12CD',
    huids: [],
    hallmark_state: 'huid_done',
    has_bis_hallmark: true,
  }, { batch_id: 'NJ-260812-02', supplier_batch: '', po_number: '' }, { id: 'supplier-1', name: 'Rajkot Gold Works' });

  expect(payload).toMatchObject({
    hallmark_state: 'stamped_no_huid',
    has_bis_hallmark: true,
  });
});

test('reconciles legacy piece count from category and imported HUIDs', () => {
  expect(inferPhysicalPieceCount({ category: 'TOPS', item_name: 'EARINGS', piece_count: 1 })).toBe(2);
  expect(inferPhysicalPieceCount({ category: 'Unknown', piece_count: 1, huids: [{ huid: 'QRP11S' }, { huid: 'QM3NLF' }] })).toBe(2);
  expect(inferPhysicalPieceCount({ category: 'Ring', piece_count: 1, huids: [{ huid: '' }, { huid: '' }] })).toBe(1);
  expect(inferPhysicalPieceCount({ category: 'Pendant Set', piece_count: 1 })).toBe(3);
  expect(inferPhysicalPieceCount({ category: 'PENDENT SET', item_name: 'TOPS BUTTI', piece_count: 3 })).toBe(3);
});

test('infers piece count from category and item name', () => {
  expect(inferPieceCount('Necklace Set', 'Bridal Pendant Set')).toBe(3);
  expect(inferPieceCount('Earrings', 'Jhumka')).toBe(2);
  expect(inferPieceCount('Tops', '')).toBe(2);
  expect(inferPieceCount('Bangles', '')).toBe(2);
  expect(inferPieceCount('Ring', 'Ladies Ring')).toBe(1);
  expect(inferPieceCount('', '')).toBe(1);
});

test('resizes HUID slots up and down while keeping filled ones', () => {
  const grown = resizeHuids([{ huid: '7A9K2M', weight_grams: '4.2', issue_date: '2026-07-24', centre: 'VAB' }], 3);
  expect(grown).toHaveLength(3);
  expect(grown[0].huid).toBe('7A9K2M');
  expect(grown[1].huid).toBe('');
  const shrunk = resizeHuids(grown, 1);
  expect(shrunk).toHaveLength(1);
  expect(shrunk[0].huid).toBe('7A9K2M');
});

test('normalizes HUID codes to 6-char uppercase alphanumeric', () => {
  expect(normalizeHuidCode('7a9k2m')).toBe('7A9K2M');
  expect(normalizeHuidCode('ab-12 cd99')).toBe('AB12CD');
  expect(normalizeHuidCode('')).toBe('');
});

test('cleans HUID slots into backend shape', () => {
  const cleaned = cleanHuidsForPayload([
    { huid: '7a9k2m', weight_grams: '4.21', issue_date: '2026-07-24', centre: 'VAB', category: ' Ring ' },
    { huid: '', weight_grams: '', issue_date: '', centre: '' },
  ], 'Fallback');
  expect(cleaned[0]).toEqual({ huid: '7A9K2M', weight_grams: 4.21, issue_date: '2026-07-24', centre: 'VAB', category: 'Ring' });
  expect(cleaned[1]).toEqual({ huid: '', weight_grams: 0, issue_date: null, centre: null, category: 'Fallback' });
});

test('imports HUID Manager details and keeps the record id out of huids payload', () => {
  const slot = slotFromHuidManagerEntry({
    id: 'manager-1',
    huid: 'ab12cd',
    weight_grams: 4.215,
    issue_date: '2026-06-30',
    centre: 'VAB',
    category: ' Ring ',
  });

  expect(slot).toMatchObject({
    huid: 'AB12CD',
    weight_grams: 4.215,
    issue_date: '2026-06-30',
    centre: 'VAB',
    category: 'Ring',
    _huid_manager_entry_id: 'manager-1',
    _huid_manager_purity: '',
    _weight_auto: false,
    _category_auto: false,
  });
  expect(huidManagerEntryIds([slot, slot, makeHuidSlot()])).toEqual(['manager-1', 'manager-1']);
  expect(cleanHuidsForPayload([slot], 'Fallback')[0]).not.toHaveProperty('_huid_manager_entry_id');
});

test('flags a selected HUID Manager entry after stock purity changes', () => {
  const mismatch = {
    ...completeRow,
    touch: '833',
    purity: '20K',
    huids: [slotFromHuidManagerEntry({
      id: 'manager-916',
      huid: 'AB12CD',
      purity: '916',
      weight_grams: 10,
      issue_date: '2026-06-30',
      centre: 'VAB',
      category: 'Ring',
    })],
  };

  expect(validateStockRow(mismatch, { imagesRequired: false }))
    .toBe('A selected HUID Manager entry does not match this stock purity');
});

test('derives per-piece HUID weights from gross weight while preserving manual overrides', () => {
  expect(grossWeightPerPiece('5', 2)).toBe(2.5);
  const synced = syncHuidSlots([
    { huid: '7A9K2M', weight_grams: '', category: '', _weight_auto: true, _category_auto: true },
    { huid: '8B9K2M', weight_grams: '2.2', category: 'TOPS', _weight_auto: false, _category_auto: false },
  ], 2, { grossWeightGrams: '5', category: 'Earrings' });
  expect(synced[0]).toMatchObject({ weight_grams: 2.5, category: 'Earrings', _weight_auto: true, _category_auto: true });
  expect(synced[1]).toMatchObject({ weight_grams: '2.2', category: 'TOPS', _weight_auto: false, _category_auto: false });

  const resynced = syncHuidSlots(synced, 2, { grossWeightGrams: '6', category: 'Tops' });
  expect(resynced[0]).toMatchObject({ weight_grams: 3, category: 'Tops' });
  expect(resynced[1]).toMatchObject({ weight_grams: '2.2', category: 'TOPS' });
});

test('replaces legacy Munim net-derived HUID weights with gross piece weights', () => {
  const slots = prepareImportedHuidSlots([
    { huid: 'AB12CD', weight_grams: 4.335, issue_date: '2026-06-24', centre: 'OTHER' },
    { huid: 'EF34GH', weight_grams: 4.335, issue_date: '2026-06-24', centre: 'OTHER' },
  ], 2, { grossWeightGrams: 10.33, category: 'Pendant Set' });

  expect(slots).toHaveLength(2);
  expect(slots).toEqual(expect.arrayContaining([
    expect.objectContaining({ huid: 'AB12CD', weight_grams: 5.165, category: 'Pendant Set', _weight_auto: true }),
    expect.objectContaining({ huid: 'EF34GH', weight_grams: 5.165, category: 'Pendant Set', _weight_auto: true }),
  ]));
});

test('rejects malformed and duplicate HUIDs on a row', () => {
  const shortHuid = { ...completeRow, huids: [{ huid: 'ABC', weight_grams: '', issue_date: '', centre: '' }] };
  expect(validateStockRow(shortHuid, { imagesRequired: false })).toBe('Each HUID must be exactly 6 letters or digits');
  const dupes = {
    ...completeRow,
    huids: [
      { huid: '7A9K2M', weight_grams: '', issue_date: '', centre: '' },
      { huid: '7A9K2M', weight_grams: '', issue_date: '', centre: '' },
    ],
  };
  expect(validateStockRow(dupes, { imagesRequired: false })).toBe('Two pieces have the same HUID');
});

test('canonicalizes hallmark to 75 times the physical piece count in payloads', () => {
  const payload = buildStockPayload({
    ...completeRow,
    piece_count: 3,
    addons: [
      { addon_type: 'Hallmark', label: 'Hallmark', quantity: 1, rate: 500, amount: 500 },
      { addon_type: 'Hallmark', label: 'Duplicate', quantity: 9, rate: 999, amount: 999 },
    ],
  }, { batch_id: 'NJ-260724-01', supplier_batch: '', po_number: '' }, { id: 's1', name: 'X' });

  expect(payload.addons).toHaveLength(1);
  expect(payload.addons[0]).toMatchObject({ quantity: 3, rate: 75, amount: 225 });
  expect(payload.hallmark_charges).toBe(225);
});

test('includes piece count and cleaned HUIDs in the payload', () => {
  const row = {
    ...completeRow,
    piece_count: 2,
    huids: [
      { huid: '7a9k2m', weight_grams: '4.2', issue_date: '2026-07-24', centre: 'VAB', _huid_manager_entry_id: 'manager-7' },
      { huid: '', weight_grams: '', issue_date: '', centre: '' },
    ],
  };
  const payload = buildStockPayload(row, { batch_id: 'NJ-260724-01', supplier_batch: '', po_number: '' }, { id: 's1', name: 'X' });
  expect(payload.piece_count).toBe(2);
  expect(payload.huids).toHaveLength(2);
  expect(payload.huids[0].huid).toBe('7A9K2M');
  expect(payload.huids[0].category).toBe('Ring');
  expect(payload.huid_manager_entry_ids).toEqual(['manager-7']);
  expect(payload.piece_count_auto).toBeUndefined();
});

test('OG weight: included when toggled on and filled, cleared otherwise', () => {
  const batch = { batch_id: 'NJ-TEST', supplier_batch: '', po_number: '' };
  const supplier = { id: 's1', name: 'X' };
  // duplicateStockRow → makeBlankStockRow needs crypto.randomUUID, unavailable in jsdom
  const realCrypto = global.crypto;
  if (!global.crypto?.randomUUID) {
    global.crypto = { randomUUID: () => 'test-uuid' };
  }

  // Toggled on with a value → sent through as a number
  const withOg = buildStockPayload(
    { ...completeRow, use_og_weight: true, og_net_weight_grams: '16.410' },
    batch, supplier,
  );
  expect(withOg.og_net_weight_grams).toBe(16.41);
  expect(withOg.use_og_weight).toBeUndefined();
  // Selling NW untouched
  expect(withOg.net_weight_grams).toBe(computeNetWeight(completeRow));

  // Toggle off → explicitly cleared to null (unsets a previously saved OG)
  const withoutOg = buildStockPayload(
    { ...completeRow, use_og_weight: false, og_net_weight_grams: '16.410' },
    batch, supplier,
  );
  expect(withoutOg.og_net_weight_grams).toBeNull();

  // Toggle on but empty → also cleared
  const emptyOg = buildStockPayload(
    { ...completeRow, use_og_weight: true, og_net_weight_grams: '' },
    batch, supplier,
  );
  expect(emptyOg.og_net_weight_grams).toBeNull();

  // Duplicating a row with OG carries the toggle and value forward
  const dup = duplicateStockRow({ ...completeRow, use_og_weight: true, og_net_weight_grams: '16.410' });
  expect(dup.use_og_weight).toBe(true);
  expect(dup.og_net_weight_grams).toBe('16.410');
});
