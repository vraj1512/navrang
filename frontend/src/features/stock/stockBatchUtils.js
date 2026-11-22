import { HALLMARK_RATE_PER_PIECE, canonicalAddonType, rollUpAddonCharges } from './posAddons';

export function isCopperCoreRow(row = {}) {
  return (row.addons || []).some((addon) => canonicalAddonType(addon?.addon_type) === 'Copper Core Pipe');
}

export function copperCoreWeight(row = {}) {
  return (row.addons || []).reduce((total, addon) => (
    canonicalAddonType(addon?.addon_type) === 'Copper Core Pipe' ? total + (Number(addon.weight) || 0) : total
  ), 0);
}

export function calculateOldStockChargeAllocation(weight, rate, pieceCount = 1) {
  const numericWeight = Number(weight) || 0;
  const numericRate = Number(rate) || 0;
  if (!(numericWeight > 0) || !(numericRate > 0)) return null;

  const quantity = Math.max(1, Number.parseInt(pieceCount, 10) || 1);
  const metalValue = Math.round(numericWeight * numericRate);
  const diamond = Math.round(metalValue * 0.7);
  return {
    metalValue,
    pieceCount: quantity,
    Diamond: diamond,
    Rhodium: metalValue - diamond,
    Hallmark: quantity * HALLMARK_RATE_PER_PIECE,
  };
}

export const PURITY_PRESETS = [
  { supplierPurity: '92', purity: '22K', touch: '916', label: '92 → 916 (22K)' },
  { supplierPurity: '87.5', purity: '21K', touch: '875', label: '87.5 → 875 (21K; HUID as 833 / 20K)' },
  { supplierPurity: '84', purity: '20K', touch: '833', label: '84 → 833 (20K)' },
  { supplierPurity: '75', purity: '18K', touch: '750', label: '75 → 750 (18K)' },
  { supplierPurity: '58.5', purity: '14K', touch: '585', label: '58.5 → 585 (14K)' },
];

const PURITY_ALIASES = [
  ['92', '91.6', '916', '22', '22K'],
  ['87.5', '875', '21', '21K'],
  ['84', '83.3', '833', '20', '20K'],
  ['75', '75.3', '75.5', '750', '18', '18K'],
  ['58.5', '585', '14', '14K'],
];

function purityToken(value) {
  const text = String(value ?? '').trim().toUpperCase().replaceAll(' ', '');
  if (!text) return '';
  if (text.endsWith('K')) {
    const parsed = Number(text.slice(0, -1));
    return Number.isFinite(parsed) ? `${parsed}K` : text;
  }
  const parsed = Number(text);
  return Number.isFinite(parsed) ? String(parsed) : text;
}

export function normalizePurityPreset(item = {}) {
  const touch = purityToken(item.touch);
  const sourceToken = touch || purityToken(item.purity) || purityToken(item.supplier_purity);
  if (!sourceToken) return null;
  const index = PURITY_ALIASES.findIndex((aliases) => aliases.includes(sourceToken));
  return index >= 0 ? PURITY_PRESETS[index] : null;
}

export function huidPurityForStockTouch(touch) {
  return purityToken(touch) === '875' ? '833' : purityToken(touch);
}

export function hasCanonicalPurityPreset(item = {}) {
  const preset = PURITY_PRESETS.find((option) => option.supplierPurity === purityToken(item.supplier_purity));
  return Boolean(preset && purityToken(item.purity) === preset.purity && purityToken(item.touch) === preset.touch);
}

// BIS hallmark touch -> canonical POS purity fields. Returns null when the
// code BIS carries is not a preset we sell (never invent a purity).
// 833 certificates cover the 21K/875 stock preset too (see huidPurityForStockTouch).
export function purityPatchFromBisTouch(row = {}, bisTouch) {
  if (isSilverRow(row)) return null;
  const touch = purityToken(bisTouch);
  if (!touch) return null;
  let preset = PURITY_PRESETS.find((option) => option.touch === touch);
  if (touch === '833' && purityToken(row.touch) === '875') {
    preset = PURITY_PRESETS.find((option) => option.touch === '875');
  }
  if (!preset) return null;
  if (purityToken(row.purity) === preset.purity && purityToken(row.touch) === preset.touch) return null;
  return { purity: preset.purity, touch: preset.touch, supplier_purity: preset.supplierPurity };
}

export function makeBatchId() {
  const day = new Date().toISOString().slice(2, 10).replaceAll('-', '');
  return `NJ-${day}-R${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
}

export const MAX_PIECE_COUNT = 20;
export const TAG_PRINT_THRESHOLD_GRAMS = 2;
export const DEFAULT_SILVER_SELLING_PERCENT = '90';

export function isSilverRow(row = {}) {
  return String(row.metal || '').trim() === 'Silver';
}

export function isValidSilverPurityPercent(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n <= 100;
}

export function getTagPrintRecommendation(row = {}) {
  if (isSilverRow(row)) return { recommended: true, reason: 'silver', label: 'Silver item' };
  const hasHuid = (row.huids || []).some((slot) => normalizeHuidCode(slot?.huid));
  const gross = Number(row.gross_weight_grams) || 0;
  if (hasHuid) return { recommended: true, reason: 'has_huid', label: 'Has HUID' };
  if (gross > 0 && gross < TAG_PRINT_THRESHOLD_GRAMS) {
    return { recommended: true, reason: 'under_2g', label: 'Under 2g' };
  }
  return { recommended: false, reason: 'not_required', label: 'No physical tag required' };
}

export function getTagPrintDecision(row = {}) {
  const recommendation = getTagPrintRecommendation(row);
  const selected = typeof row.print_selected === 'boolean'
    ? row.print_selected
    : recommendation.recommended;
  const intent = selected
    ? 'print_now'
    : recommendation.recommended ? 'print_later' : 'no_tag';
  return {
    ...recommendation,
    selected,
    intent,
    label: selected && !recommendation.recommended ? 'Manually selected' : recommendation.label,
  };
}

export function isStoredTagPrintRecommended(item = {}) {
  if (typeof item.tag_print_recommended === 'boolean') return item.tag_print_recommended;
  return getTagPrintRecommendation(item).recommended;
}

const PIECE_COUNT_RULES = [
  { count: 3, keywords: ['pendant set', 'pendal set', 'pendent set', 'necklace set', 'bridal set', 'layered set', 'choker set'] },
  { count: 2, keywords: ['tops', 'earring', 'earing', 'jhumka', 'butti', 'bali', 'bangle', 'bangles', 'kada', 'kadi', 'payal', 'anklet', 'pair'] },
];

export function inferPieceCount(category, itemName) {
  const haystack = `${category || ''} ${itemName || ''}`.toLowerCase();
  if (!haystack.trim()) return 1;
  for (const rule of PIECE_COUNT_RULES) {
    if (rule.keywords.some((keyword) => haystack.includes(keyword))) return rule.count;
  }
  return 1;
}

export function inferPhysicalPieceCount(item = {}) {
  const declared = Math.max(1, Number.parseInt(item.piece_count, 10) || 1);
  const inferred = inferPieceCount(item.category, item.item_name);
  const slotCount = Array.isArray(item.huids)
    ? item.huids.filter((slot) => String(slot?.huid || '').trim()).length
    : 0;
  const legacyHuidCount = String(item.huid || '').split(/[,;/]+/).map((code) => code.trim()).filter(Boolean).length;
  return Math.min(MAX_PIECE_COUNT, Math.max(declared, inferred, slotCount, legacyHuidCount));
}

export function makeHuidSlot(defaults = {}) {
  return {
    huid: '',
    weight_grams: '',
    issue_date: new Date().toISOString().slice(0, 10),
    centre: '',
    category: '',
    _weight_auto: true,
    _category_auto: true,
    ...defaults,
  };
}

export function slotFromHuidManagerEntry(entry) {
  return makeHuidSlot({
    huid: normalizeHuidCode(entry?.huid),
    weight_grams: Number(entry?.weight_grams) || '',
    issue_date: entry?.issue_date || '',
    centre: entry?.centre || '',
    category: String(entry?.category || '').trim().slice(0, 100),
    _weight_auto: false,
    _category_auto: false,
    _huid_manager_entry_id: String(entry?.id || '').trim(),
    _huid_manager_purity: String(entry?.purity || '').trim(),
  });
}

export function huidManagerEntryIds(huids) {
  return (huids || [])
    .map((slot) => String(slot?._huid_manager_entry_id || '').trim())
    .filter(Boolean);
}

export function resizeHuids(huids, count) {
  const target = Math.max(1, Math.min(MAX_PIECE_COUNT, Number(count) || 1));
  const current = Array.isArray(huids) ? huids : [];
  if (current.length === target) return current;
  if (current.length > target) return current.slice(0, target);
  const grown = [...current];
  while (grown.length < target) grown.push(makeHuidSlot());
  return grown;
}

export function normalizeHuidCode(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function grossWeightPerPiece(grossWeightGrams, pieceCount) {
  const count = Math.max(1, Number(pieceCount) || 1);
  const gross = Number(grossWeightGrams) || 0;
  return gross > 0 ? Number((gross / count).toFixed(3)) : 0;
}

export function syncHuidSlots(huids, pieceCount, { grossWeightGrams, category } = {}) {
  const perPiece = grossWeightPerPiece(grossWeightGrams, pieceCount);
  return resizeHuids(huids, pieceCount).map((slot) => {
    const hasPositiveWeight = Number(slot.weight_grams) > 0;
    const weightIsAutomatic = slot._weight_auto === true || !hasPositiveWeight;
    const categoryIsAutomatic = slot._category_auto === true || !String(slot.category || '').trim();
    return {
      ...slot,
      category: String(categoryIsAutomatic ? category || '' : slot.category).trim().slice(0, 100),
      weight_grams: weightIsAutomatic ? (perPiece || '') : slot.weight_grams,
      _weight_auto: weightIsAutomatic,
      _category_auto: categoryIsAutomatic,
    };
  });
}

export function prepareImportedHuidSlots(huids, pieceCount, { grossWeightGrams, category } = {}) {
  const importedSlots = (Array.isArray(huids) ? huids : [])
    .filter((slot) => normalizeHuidCode(slot?.huid))
    .map((slot) => ({
      ...slot,
      huid: normalizeHuidCode(slot.huid),
      category: String(slot.category || category || '').trim().slice(0, 100),
      // Legacy Munim files stored net-derived HUID weights. HUID certificates
      // describe the physical piece, so imported review always starts at gross.
      _weight_auto: true,
      _category_auto: !String(slot.category || '').trim(),
    }));
  return syncHuidSlots(importedSlots, pieceCount, { grossWeightGrams, category });
}

export function cleanHuidsForPayload(huids, fallbackCategory = '') {
  return (huids || []).map((slot) => ({
    huid: normalizeHuidCode(slot.huid),
    weight_grams: Number(slot.weight_grams) || 0,
    issue_date: slot.issue_date || null,
    centre: slot.centre || null,
    category: String(slot.category || fallbackCategory || '').trim().slice(0, 100) || null,
  }));
}

export function supplierTagUrlsFromItem(item = {}) {
  const extras = Array.isArray(item.supplier_tag_image_urls) ? item.supplier_tag_image_urls : [];
  return [item.supplier_tag_image_url, ...extras]
    .map((url) => String(url || '').trim())
    .filter(Boolean)
    .filter((url, index, urls) => urls.indexOf(url) === index)
    .slice(0, 2);
}

export function supplierTagFieldsFromUrls(urls = []) {
  const cleaned = (urls || []).map((url) => String(url || '').trim()).filter(Boolean).slice(0, 2);
  return {
    supplier_tag_image_url: cleaned[0] || '',
    supplier_tag_image_urls: cleaned.slice(1),
  };
}

export function makeBlankStockRow(defaults = {}) {
  const isSilver = String(defaults.metal || '').trim() === 'Silver';
  const preset = isSilver ? null : PURITY_PRESETS[0];
  return {
    client_id: crypto.randomUUID(),
    idempotency_key: `stock:${crypto.randomUUID()}`,
    create_status: 'draft',
    created_tag_number: null,
    create_error: '',
    print_selected: isSilver ? true : null,
    item_name: '',
    category: '',
    subcategory: '',
    metal: 'Gold',
    piece_count: 1,
    purity: isSilver ? DEFAULT_SILVER_SELLING_PERCENT : preset.purity,
    touch: isSilver ? DEFAULT_SILVER_SELLING_PERCENT : preset.touch,
    melting: '',
    supplier_purity: isSilver ? '' : preset.supplierPurity,
    wastage_percent: '',
    wastage_auto_filled: false,
    gross_weight_grams: '',
    less_weight_grams: '',
    packaging_weight_grams: '',
    melting_ghat_grams: '',
    use_og_weight: false,
    og_net_weight_grams: '',
    making_code: '',
    making_charges: isSilver ? '0' : '',
    making_charge_type: isSilver ? 'Fixed' : '/g',
    making_charge_rate: isSilver ? '0' : '',
    diamond_charges: '',
    rhodium_charges: '',
    hallmark_charges: '',
    other_charges: '',
    other_charges_desc: '',
    addons: [],
    huid: '',
    huids: isSilver ? [] : [makeHuidSlot()],
    piece_count_auto: true,
    hallmark_state: isSilver ? 'not_hallmarked' : 'stamped_no_huid',
    has_bis_hallmark: false,
    size: '',
    status: isSilver ? 'in_stock' : 'pending_hallmark',
    location: 'showroom',
    shelf: '',
    storage_location_name: '',
    image_urls: [],
    image_rotations: [],
    supplier_tag_image_url: '',
    supplier_tag_image_urls: [],
    supplier_tag_image_rotations: [],
    notes: '',
    ...defaults,
  };
}

export function normalizeRestoredBatchRows(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => row && typeof row === 'object' && !Array.isArray(row))
    .map((row) => {
      const pieceCount = inferPhysicalPieceCount(row);
      const silver = String(row.metal || '').trim() === 'Silver';
      return {
        ...row,
        piece_count: pieceCount,
        huids: silver ? [] : syncHuidSlots(row.huids, pieceCount, { grossWeightGrams: row.gross_weight_grams, category: row.category }),
        addons: (row.addons || []).map((addon) => addon.addon_type === 'Hallmark'
          ? { ...addon, quantity: pieceCount, rate: HALLMARK_RATE_PER_PIECE, amount: pieceCount * HALLMARK_RATE_PER_PIECE }
          : addon),
        // Older builds persisted FastAPI validation arrays here. Rendering those
        // objects as React children crashes the entire restored batch screen.
        create_error: typeof row.create_error === 'string'
          ? row.create_error
          : row.create_error
            ? 'Previous save failed. Review this item and try again.'
            : '',
        // A browser can close while a request is in flight; restored rows must be editable.
        create_status: row.create_status === 'saving' ? 'draft' : row.create_status,
      };
    });
}

export function removeBatchDraftRow(rows, activeIndex, removeIndex) {
  const currentRows = Array.isArray(rows) ? rows : [];
  const index = Number(removeIndex);
  if (!Number.isInteger(index) || index < 0 || index >= currentRows.length) {
    return { rows: currentRows, activeIndex: Math.max(0, Number(activeIndex) || 0), removed: null };
  }
  const removed = currentRows[index];
  if (removed?.create_status === 'created') {
    return { rows: currentRows, activeIndex: Math.max(0, Number(activeIndex) || 0), removed: null };
  }

  const nextRows = currentRows.filter((_, rowIndex) => rowIndex !== index);
  const currentActive = Math.max(0, Number(activeIndex) || 0);
  const nextActive = index < currentActive
    ? currentActive - 1
    : Math.min(currentActive, Math.max(0, nextRows.length - 1));
  return { rows: nextRows, activeIndex: nextActive, removed };
}

export function duplicateStockRow(row) {
  return makeBlankStockRow({
    item_name: row.item_name,
    category: row.category,
    subcategory: row.subcategory,
    metal: row.metal,
    purity: row.purity,
    touch: row.touch,
    supplier_purity: row.supplier_purity,
    wastage_percent: row.wastage_percent,
    less_weight_grams: row.less_weight_grams,
    packaging_weight_grams: row.packaging_weight_grams,
    melting_ghat_grams: row.melting_ghat_grams,
    use_og_weight: Boolean(row.use_og_weight || Number(row.og_net_weight_grams) > 0),
    og_net_weight_grams: row.og_net_weight_grams,
    making_code: row.making_code,
    making_charges: row.making_charges,
    making_charge_type: row.making_charge_type,
    making_charge_rate: row.making_charge_rate,
    diamond_charges: row.diamond_charges,
    rhodium_charges: row.rhodium_charges,
    hallmark_charges: row.hallmark_charges,
    other_charges: row.other_charges,
    other_charges_desc: row.other_charges_desc,
    addons: (row.addons || []).map((addon) => ({ ...addon })),
    piece_count: row.piece_count || 1,
    piece_count_auto: row.piece_count_auto,
    huids: isSilverRow(row) ? [] : resizeHuids([], row.piece_count || 1),
    status: row.status,
    location: row.location,
    shelf: row.shelf,
    storage_location_name: row.storage_location_name,
    notes: row.notes,
    print_selected: null,
  });
}

export function computeNetWeight(row) {
  const n = (value) => Number(value) || 0;
  return Math.max(0, Number((n(row.gross_weight_grams)
    - n(row.less_weight_grams)
    - n(row.packaging_weight_grams)
    - n(row.melting_ghat_grams)
    - copperCoreWeight(row)).toFixed(3)));
}

function wastageKeys(purity) {
  const value = String(purity ?? '').trim();
  const parsed = Number(value);
  if (!value || Number.isNaN(parsed)) return [value];
  return [value, String(parsed), parsed.toFixed(1)];
}

export function supplierWastageFor(supplier, supplierPurity) {
  const defaults = supplier?.default_wastage || {};
  for (const key of wastageKeys(supplierPurity)) {
    if (defaults[key] !== undefined && defaults[key] !== null) return String(defaults[key]);
  }
  return '';
}

export function applySupplierWastage(row, supplier, supplierPurity = row.supplier_purity) {
  const defaultWastage = supplierWastageFor(supplier, supplierPurity);
  const hasManualWastage = String(row.wastage_percent ?? '').trim() !== '' && !row.wastage_auto_filled;

  if (hasManualWastage || !defaultWastage) {
    return !defaultWastage && row.wastage_auto_filled
      ? { ...row, wastage_percent: '', wastage_auto_filled: false }
      : row;
  }

  return {
    ...row,
    wastage_percent: defaultWastage,
    wastage_auto_filled: true,
  };
}

export function applyPurityPreset(row, supplierPurity, supplier) {
  if (isSilverRow(row)) return { ...row, supplier_purity: supplierPurity };
  const preset = PURITY_PRESETS.find((option) => option.supplierPurity === supplierPurity);
  if (!preset) return { ...row, supplier_purity: supplierPurity };
  return applySupplierWastage({
    ...row,
    supplier_purity: preset.supplierPurity,
    purity: preset.purity,
    touch: preset.touch,
  }, supplier, preset.supplierPurity);
}

export function getStockRowIssues(row, { imagesRequired = false } = {}) {
  const issues = [];
  const silver = isSilverRow(row);
  if (!String(row.item_name || '').trim()) {
    issues.push({ field: 'item_name', label: 'item name', message: 'Enter the item name' });
  }
  if (!String(row.category || '').trim()) {
    issues.push({ field: 'category', label: 'category', message: 'Enter the category' });
  }
  if (!(Number(row.gross_weight_grams) > 0)) {
    issues.push({ field: 'gross_weight_grams', label: 'gross weight', message: 'Gross weight must be more than 0' });
  } else if (!(computeNetWeight(row) > 0)) {
    issues.push({
      field: 'net_weight_grams',
      label: 'positive net weight',
      message: 'Net weight must be more than 0 after deductions',
    });
  }
  if (imagesRequired && !row.image_urls?.length) {
    issues.push({ field: 'image_urls', label: 'jewellery photo', message: 'Add a jewellery photo' });
  }
  if (silver) {
    if (!isValidSilverPurityPercent(row.purity)) {
      issues.push({ field: 'purity', label: 'selling purity %', message: 'Enter a selling percentage between 1 and 100' });
    }
    if (!isValidSilverPurityPercent(row.touch)) {
      issues.push({ field: 'touch', label: 'touch %', message: 'Enter a touch percentage between 1 and 100' });
    }
    if (!isValidSilverPurityPercent(row.melting)) {
      issues.push({ field: 'melting', label: 'melting %', message: 'Enter a melting percentage between 1 and 100' });
    }
    return issues;
  }
  if (isCopperCoreRow(row)) return issues;
  const codes = (row.huids || []).map((slot) => normalizeHuidCode(slot.huid)).filter(Boolean);
  const managerPurityMismatch = (row.huids || []).some((slot) => (
    slot?._huid_manager_entry_id
    && slot?._huid_manager_purity
    && String(slot._huid_manager_purity) !== huidPurityForStockTouch(row.touch)
  ));
  if (managerPurityMismatch) {
    issues.push({ field: 'huids', label: 'matching HUID purity', message: 'A selected HUID Manager entry does not match this stock purity' });
  }
  if (codes.some((code) => code.length !== 6)) {
    issues.push({ field: 'huids', label: 'valid HUIDs', message: 'Each HUID must be exactly 6 letters or digits' });
  }
  if (new Set(codes).size !== codes.length) {
    issues.push({ field: 'huids', label: 'unique HUIDs', message: 'Two pieces have the same HUID' });
  }
  return issues;
}

export function validateStockRow(row, options) {
  return getStockRowIssues(row, options)[0]?.message || '';
}

export function buildStockPayload(row, batch, supplier) {
  const silver = isSilverRow(row);
  const numberFields = [
    'gross_weight_grams', 'less_weight_grams', 'packaging_weight_grams',
    'melting_ghat_grams', 'making_charges', 'making_charge_rate',
    'wastage_percent', 'diamond_charges', 'rhodium_charges',
    'hallmark_charges', 'other_charges',
  ];
  const pieceCount = Math.max(1, Number(row.piece_count) || 1);
  let hallmarkAdded = false;
  const addons = (row.addons || []).flatMap((addon) => {
    const isHallmark = addon.addon_type === 'Hallmark';
    if (isHallmark && hallmarkAdded) return [];
    if (isHallmark) hallmarkAdded = true;
    const quantity = isHallmark ? pieceCount : (parseInt(addon.quantity, 10) || 0);
    return [{
      addon_type: canonicalAddonType(addon.addon_type),
      label: addon.label || addon.addon_type,
      quantity,
      weight: Number(addon.weight) || 0,
      rate: isHallmark ? HALLMARK_RATE_PER_PIECE : (Number(addon.rate) || 0),
      amount: isHallmark ? quantity * HALLMARK_RATE_PER_PIECE : (Number(addon.amount) || 0),
    }];
  });
  const rollup = rollUpAddonCharges(addons);
  const ogEntered = row.use_og_weight && String(row.og_net_weight_grams ?? '').trim() !== '';
  const payload = {
    ...row,
    ...rollup,
    addons,
    piece_count: pieceCount,
    huids: silver || isCopperCoreRow(row) ? [] : cleanHuidsForPayload(row.huids, row.category),
    huid_manager_entry_ids: silver || isCopperCoreRow(row) ? [] : huidManagerEntryIds(row.huids),
    batch_id: batch.batch_id,
    supplier_id: supplier?.id || null,
    supplier_name: supplier?.name || null,
    supplier_batch: batch.supplier_batch || null,
    po_number: batch.po_number || null,
    supplier_purity: silver ? null : Number(row.supplier_purity),
    melting: silver ? (Number(row.melting) || 0) : null,
    net_weight_grams: computeNetWeight(row),
    og_net_weight_grams: ogEntered ? Number(row.og_net_weight_grams) : null,
    thumbnail_url: row.image_urls?.[0] || null,
    image_rotations: (row.image_rotations || []).slice(0, row.image_urls?.length || 0),
    ...supplierTagFieldsFromUrls(supplierTagUrlsFromItem(row)),
    supplier_tag_image_rotations: (row.supplier_tag_image_rotations || []).slice(0, supplierTagUrlsFromItem(row).length),
    tag_print_intent: getTagPrintDecision(row).intent,
  };
  [
    'client_id', 'idempotency_key', 'create_status', 'created_tag_number',
    'create_error', 'piece_count_auto', 'wastage_auto_filled',
    'print_selected', 'use_og_weight',
  ].forEach((key) => delete payload[key]);
  numberFields.forEach((key) => { payload[key] = Number(payload[key]) || 0; });
  const makingRate = Number(payload.making_charge_rate || payload.making_charges) || 0;
  payload.making_charge_rate = makingRate;
  payload.making_charges = makingRate;

  if (silver) {
    payload.hallmark_state = 'not_hallmarked';
    payload.has_bis_hallmark = false;
    payload.status = 'in_stock';
  } else if (isCopperCoreRow(row)) {
    payload.hallmark_state = 'stamped_no_huid';
    payload.has_bis_hallmark = false;
  } else {
    const cleanedHuids = payload.huids || [];
    const hasAnyHuid = cleanedHuids.some((slot) => slot.huid);
    if (hasAnyHuid) {
      payload.hallmark_state = 'huid_done';
      payload.has_bis_hallmark = true;
    } else if (row.hallmark_state === 'stamped_no_huid' || row.hallmark_state === 'huid_done') {
      payload.hallmark_state = 'stamped_no_huid';
      payload.has_bis_hallmark = Boolean(row.has_bis_hallmark);
    } else {
      payload.hallmark_state = row.hallmark_state || 'stamped_no_huid';
      payload.has_bis_hallmark = false;
    }
  }

  return payload;
}

export function getBatchItems(data) {
  if (Array.isArray(data)) return data;
  return data?.items || data?.stock_items || [];
}

export function getBatchList(data) {
  if (Array.isArray(data)) return data;
  return data?.batches || data?.items || [];
}

export const DEFAULT_CATEGORIES = [
  'Ring', 'Necklace', 'Necklace Set', 'Bangle Set', 'Bangles', 'Bracelet',
  'Earrings', 'Mangalsutra', 'Chain', 'Pendant', 'Pendant Set', 'Maang Tikka',
  'Nose Ring', 'Toe Ring', 'Anklet', 'Payal', 'Kada', 'Haath Phool',
  'Haar', 'Choker', 'Layered Set', 'Waist Belt',
  'Silver Chain', 'Silver Kadli', 'Silver Payal', 'Silver Ring', 'Silver Bangle',
  'Silver Bracelet', 'Silver Utensil', 'Silver Glass', 'Silver Bowl', 'Silver Thali',
  'Silver Coin', 'Silver Bar', 'Chorsa', 'Mix Silver', 'Other',
];

export const DEFAULT_ITEM_NAMES = [
  'Ladies Ring', 'Gents Ring', 'Engagement Ring', 'Plain Ring',
  'Plain Chain', 'Box Chain', 'Figaro Chain', 'Singapore Chain',
  'Ladies Bangles', 'Gents Kada',
  'Lightweight Necklace', 'Bridal Necklace Set', 'Temple Necklace',
  'Diamond Necklace', 'Kundan Necklace', 'Antique Necklace',
  'Jhumka Earrings', 'Tops Earrings', 'Daily Wear Earrings',
  'Plain Mangalsutra', 'Diamond Mangalsutra', 'Long Mangalsutra',
  'Pendant with Chain', 'Om Pendant', 'Ganesh Pendant',
];

const CATALOG_LS_KEY = 'navrang_stock_catalog_v1';

function readLocalCatalog() {
  try {
    return JSON.parse(localStorage.getItem(CATALOG_LS_KEY) || '{}');
  } catch {
    return {};
  }
}

export function loadCatalogSuggestions(type) {
  const defaults = type === 'category' ? DEFAULT_CATEGORIES : DEFAULT_ITEM_NAMES;
  const local = readLocalCatalog();
  const saved = local[type] || [];
  const seen = new Set();
  const merged = [];
  for (const v of [...saved, ...defaults]) {
    const key = String(v).trim().toUpperCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      merged.push(key);
    }
  }
  return merged;
}

export function saveCatalogEntry(type, value) {
  const trimmed = String(value || '').trim().toUpperCase();
  if (!trimmed || trimmed.length > 80) return;
  const local = readLocalCatalog();
  const existing = local[type] || [];
  if (!existing.some((v) => String(v).trim().toUpperCase() === trimmed)) {
    local[type] = [trimmed, ...existing].slice(0, 150);
    try { localStorage.setItem(CATALOG_LS_KEY, JSON.stringify(local)); } catch { /* storage full */ }
  }
}
