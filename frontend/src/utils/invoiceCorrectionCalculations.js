import { makingBillableWeight } from './makingWeight';

const num = value => {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const money = value => Math.round((num(value) + Number.EPSILON) * 100) / 100;

export function canAdminEditFinalizedInvoice(user, hasPermission) {
  return user?.role === 'admin' && Boolean(hasPermission);
}

export function finalizedInvoiceEditPath(invoiceId) {
  return `/pos?resume=${encodeURIComponent(invoiceId)}&mode=correction`;
}

export function finalizedInvoiceCorrectionPath(invoiceId) {
  return `/invoices/${encodeURIComponent(invoiceId)}/correction`;
}

export function netInvoicePayment(payment = {}) {
  return Math.max(0, num(payment.amount) - Math.max(0, num(payment.refunded_amount)));
}

export function getInvoiceSplitBlockReason(invoice = {}) {
  if (invoice.old_gold_exchange) return 'Invoices with an old-gold exchange must be corrected before splitting';
  if (invoice.irn || invoice.e_invoice_status === 'Generated') return 'IRN-issued invoices cannot be split automatically';
  if ((invoice.payments || []).some(payment => payment.source === 'cashfree' && payment.verified)) {
    return 'Invoices with a verified Cashfree payment cannot be split';
  }
  if (invoice.cashfree_review_required) return 'Resolve the Cashfree payment review before splitting';
  if ((invoice.payments || []).some(payment => num(payment.refunded_amount) > 0)) {
    return 'Invoices with refunded payments cannot be split automatically';
  }
  return null;
}

export function inferInvoiceTaxMode(invoice = {}) {
  if ((invoice.firm_id || 'NJ') === 'IE1') return 'none';
  const tax = invoice.tax_details || {};
  if (num(tax.igst_percent) > 0 || num(tax.igst_amount) > 0) return 'igst';
  if (
    num(tax.cgst_percent) > 0 || num(tax.cgst_amount) > 0
    || num(tax.sgst_percent) > 0 || num(tax.sgst_amount) > 0
  ) return 'cgst_sgst';
  return 'none';
}

export function inferCorrectionDiscount(invoice = {}) {
  const percent = Math.max(0, num(invoice.discount_percent));
  if (percent > 0) return { mode: 'percent', value: percent };
  return { mode: 'amount', value: Math.max(0, num(invoice.discount_amount)) };
}

export function resolveCorrectionCreatedAt(originalCreatedAt, selectedDate) {
  const original = String(originalCreatedAt || '');
  const date = String(selectedDate || '').trim();
  if (!date) return null;
  if (original.slice(0, 10) === date) return original;
  return `${date}T00:00:00+05:30`;
}

export function calculateCorrectionItem(rawItem = {}, taxMode = 'cgst_sgst') {
  const item = { ...rawItem };
  const grossWeight = Math.max(0, num(item.gross_weight));
  const lessWeight = Math.max(0, num(item.less_weight));
  const computedNet = Math.max(0, grossWeight - lessWeight);
  const netWeight = grossWeight > 0 ? computedNet : Math.max(0, num(item.net_weight));
  const rate = Math.max(0, num(item.metal_rate));
  const metalValue = netWeight * rate;

  let ghatType = item.ghat_type || null;
  let ghatValue = Math.max(0, num(item.ghat_value));
  if (!ghatType && ghatValue <= 0 && num(item.ghat_amount) > 0) {
    ghatType = 'amount';
    ghatValue = Math.max(0, num(item.ghat_amount));
  }
  const ghatAmount = ghatType === 'weight'
    ? ghatValue * rate
    : ghatType === 'amount' ? ghatValue : 0;

  const makingType = item.making_charge_type || 'Fixed';
  const legacyMakingAmount = Math.max(0, num(item.making_charge_amount));
  const rawMakingRate = item.making_charge_rate;
  const makingRate = makingType === 'Fixed'
    && (rawMakingRate === null || rawMakingRate === undefined || rawMakingRate === '' || (num(rawMakingRate) === 0 && legacyMakingAmount > 0))
    ? legacyMakingAmount
    : Math.max(0, num(rawMakingRate));
  const makingAmount = makingType === '/g'
    ? makingBillableWeight(netWeight) * makingRate
    : makingType === '%'
      ? metalValue * makingRate / 100
      : makingRate;

  const addons = Array.isArray(item.addons) ? item.addons.map(addon => ({
    ...addon,
    addon_type: addon.addon_type || 'Other',
    label: addon.label || addon.addon_type || 'Other',
    quantity: Math.max(0, Number.parseInt(addon.quantity, 10) || 0),
    weight: Math.max(0, num(addon.weight)),
    rate: Math.max(0, num(addon.rate)),
    amount: Math.max(0, num(addon.amount)),
  })) : [];
  const addonsTotal = addons.length
    ? addons.reduce((sum, addon) => sum + addon.amount, 0)
    : Math.max(0, num(item.addons_total || item.stone_charge));
  const otherCharges = Math.max(0, num(item.other_charges));
  const beforeTax = metalValue + ghatAmount + makingAmount + addonsTotal + otherCharges;
  const cgst = taxMode === 'cgst_sgst' ? beforeTax * 0.015 : 0;
  const sgst = taxMode === 'cgst_sgst' ? beforeTax * 0.015 : 0;
  const igst = taxMode === 'igst' ? beforeTax * 0.03 : 0;

  return {
    ...item,
    gross_weight: Number(grossWeight.toFixed(3)),
    less_weight: Number(lessWeight.toFixed(3)),
    net_weight: Number(netWeight.toFixed(3)),
    metal_rate: money(rate),
    metal_value: money(metalValue),
    ghat_type: ghatType,
    ghat_value: ghatType === 'weight' ? Number(ghatValue.toFixed(3)) : money(ghatValue),
    ghat_amount: money(ghatAmount),
    making_charge_type: makingType,
    making_charge_rate: money(makingRate),
    making_charge_amount: money(makingAmount),
    addons,
    addons_total: money(addonsTotal),
    stone_charge: money(addonsTotal),
    other_charges: money(otherCharges),
    cgst_amount: money(cgst),
    sgst_amount: money(sgst),
    igst_amount: money(igst),
    total_value_before_tax: money(beforeTax),
    total_value: money(beforeTax + cgst + sgst + igst),
  };
}

export function calculateCorrectionInvoice({
  items = [],
  firmId = 'NJ',
  taxMode = 'cgst_sgst',
  discountMode = 'fixed',
  discountValue = 0,
  payments = [],
  advanceAmount = 0,
  oldGoldExchange = null,
} = {}) {
  const effectiveTaxMode = firmId === 'IE1' ? 'none' : taxMode;
  const calculatedItems = items.map(item => calculateCorrectionItem(item, effectiveTaxMode));
  const subtotal = calculatedItems.reduce((sum, item) => sum + item.total_value_before_tax, 0);
  const gross = calculatedItems.reduce((sum, item) => sum + item.total_value, 0);
  const discount = discountMode === 'percent'
    ? gross * Math.max(0, num(discountValue)) / 100
    : Math.max(0, num(discountValue));
  const exchange = Math.max(0, num(oldGoldExchange?.exchange_value));
  const afterAdjustments = Math.max(0, gross - discount - exchange);
  const grandTotal = Math.round(afterAdjustments);
  const paid = payments.reduce((sum, payment) => sum + netInvoicePayment(payment), 0);
  const advance = Math.max(0, num(advanceAmount));

  return {
    items: calculatedItems,
    subtotal: money(subtotal),
    gross: money(gross),
    discount: money(discount),
    grandTotal: money(grandTotal),
    roundOff: money(grandTotal - afterAdjustments),
    paid: money(paid),
    advance: money(advance),
    balanceDue: money(Math.max(0, grandTotal - paid - advance)),
    overpayment: money(Math.max(0, paid + advance - grandTotal)),
    tax: money(calculatedItems.reduce(
      (sum, item) => sum + item.cgst_amount + item.sgst_amount + item.igst_amount,
      0,
    )),
  };
}

export function createManualCorrectionItem() {
  return {
    description: '', sub_description: '', category: '', qty: 1, hsn: '7113', purity: '22K',
    gross_weight: '', less_weight: '', net_weight: '', metal_rate: '',
    making_charge_type: 'Fixed', making_charge_rate: '', making_charge_amount: 0,
    ghat_type: null, ghat_value: '', ghat_amount: 0,
    addons: [], addons_total: 0, stone_charge: 0, other_charges: 0,
    cgst_amount: 0, sgst_amount: 0, igst_amount: 0,
    total_value_before_tax: 0, total_value: 0,
    huid: '', huid_exempt: false, is_unstock: true, barcode: null, item_id: null,
    item_image: null, item_images: [],
  };
}
