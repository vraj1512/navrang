import {
  applyPurityPreset, buildStockPayload, computeNetWeight,
  supplierWastageFor, validateStockRow,
} from './stockBatchUtils';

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

test('uses Jewellery Entry supplier wastage keys for 92 and 84 purity', () => {
  const supplier = { default_wastage: { '92.0': 4, 84: 4.5 } };
  expect(supplierWastageFor(supplier, '92')).toBe('4');
  expect(supplierWastageFor(supplier, '84')).toBe('4.5');
  expect(applyPurityPreset(completeRow, '84', supplier)).toMatchObject({
    supplier_purity: '84', purity: '20K', touch: '833', wastage_percent: '4.5',
  });
});

test('calculates net weight exactly once from physical weights', () => {
  expect(computeNetWeight(completeRow)).toBe(9.65);
});

test('requires both photos for staff but keeps them optional for admin', () => {
  const withoutPhotos = { ...completeRow, image_urls: [], supplier_tag_image_url: '' };
  expect(validateStockRow(withoutPhotos, { imagesRequired: true })).toBe('Add a jewellery photo');
  expect(validateStockRow(withoutPhotos, { imagesRequired: false })).toBe('');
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

test('rolls batch addons into charge fields exactly like single-item entry', () => {
  const rowWithAddons = {
    ...completeRow,
    addons: [
      { addon_type: 'Diamond', label: 'Diamond', quantity: 2, weight: 0.1, rate: 500, amount: 1000 },
      { addon_type: 'Hallmark', label: 'Hallmark', quantity: 1, weight: 0, rate: 45, amount: 45 },
      { addon_type: 'Kundan', label: 'Kundan work', quantity: 1, weight: 0, rate: 0, amount: 300 },
    ],
  };
  const payload = buildStockPayload(
    rowWithAddons,
    { batch_id: 'NJ-260724-01', supplier_batch: '', po_number: '' },
    { id: 'supplier-1', name: 'Rajkot Gold Works' },
  );
  expect(payload.diamond_charges).toBe(1000);
  expect(payload.hallmark_charges).toBe(45);
  expect(payload.other_charges).toBe(300);
  expect(payload.other_charges_desc).toBe('Kundan work:300');
  expect(payload.addons).toHaveLength(3);
});
