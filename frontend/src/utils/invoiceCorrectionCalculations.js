import { makingBillableWeight } from './makingWeight';
import { calculateSplitRate } from './rateSplits';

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
  const splitCalculation = calculateSplitRate(item.rate_splits);
  const metalValue = splitCalculation.validCount >= 2 ? splitCalculation.totalValue : netWeight * rate;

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

function applySplitGrandTotal(preview, grandTotal, roundOffAdjustment = 0) {
  const adjustedGrandTotal = money(grandTotal);
  const applied = money(preview.paid + preview.advance);
  return {
    ...preview,
    grandTotal: adjustedGrandTotal,
    roundOff: money(preview.roundOff + roundOffAdjustment),
    balanceDue: money(Math.max(0, adjustedGrandTotal - applied)),
    overpayment: money(Math.max(0, applied - adjustedGrandTotal)),
  };
}

export function calculateSplitInvoicePreviews({
  invoice = {},
  selectedIndexes = [],
  newDiscount = 0,
  newAdvance = 0,
  paymentMoves = [],
} = {}) {
  const firmId = invoice.firm_id || 'NJ';
  const taxMode = inferInvoiceTaxMode(invoice);
  const items = invoice.items || [];
  const selected = new Set(selectedIndexes);
  const sourceItems = items.filter((_, index) => !selected.has(index));
  const newItems = items.filter((_, index) => selected.has(index));
  const payments = invoice.payments || [];

  const sourceBase = calculateCorrectionInvoice({
    items: sourceItems,
    firmId,
    taxMode,
    discountMode: 'fixed',
    discountValue: Math.max(0, num(invoice.discount_amount) - num(newDiscount)),
    payments: payments.map((payment, index) => ({
      ...payment,
      amount: Math.max(0, num(payment.amount) - num(paymentMoves[index])),
    })),
    advanceAmount: Math.max(0, num(invoice.advance_amount) - num(newAdvance)),
  });
  const newBase = calculateCorrectionInvoice({
    items: newItems,
    firmId,
    taxMode,
    discountMode: 'fixed',
    discountValue: Math.max(0, num(newDiscount)),
    payments: payments.map((payment, index) => ({
      ...payment,
      amount: Math.max(0, num(paymentMoves[index])),
    })),
    advanceAmount: Math.max(0, num(newAdvance)),
  });

  const storedGrandTotal = Number.parseFloat(invoice.grand_total);
  const originalGrandTotal = Number.isFinite(storedGrandTotal)
    ? money(storedGrandTotal)
    : money(sourceBase.grandTotal + newBase.grandTotal);
  const preservationAdjustment = money(
    originalGrandTotal - sourceBase.grandTotal - newBase.grandTotal,
  );
  const totalsReconcile = Math.abs(preservationAdjustment) <= 1.01;
  const appliedAdjustment = totalsReconcile ? preservationAdjustment : 0;
  const sourcePreview = applySplitGrandTotal(
    sourceBase,
    sourceBase.grandTotal + appliedAdjustment,
    appliedAdjustment,
  );

  return {
    sourceItems,
    newItems,
    sourcePreview,
    newPreview: applySplitGrandTotal(newBase, newBase.grandTotal),
    originalGrandTotal,
    preservationAdjustment,
    totalsReconcile,
  };
}

function allocateCentsProportionally(amounts, targetAmount) {
  const capacities = amounts.map(amount => Math.max(0, Math.round(num(amount) * 100)));
  const totalCapacity = capacities.reduce((sum, amount) => sum + amount, 0);
  const target = Math.min(totalCapacity, Math.max(0, Math.round(num(targetAmount) * 100)));
  if (!totalCapacity || !target) return capacities.map(() => 0);

  const rawShares = capacities.map(amount => target * amount / totalCapacity);
  const allocations = rawShares.map((share, index) => Math.min(capacities[index], Math.floor(share)));
  let remaining = target - allocations.reduce((sum, amount) => sum + amount, 0);
  const byRemainder = rawShares
    .map((share, index) => ({ index, remainder: share - Math.floor(share) }))
    .sort((left, right) => right.remainder - left.remainder || left.index - right.index);

  for (const { index } of byRemainder) {
    if (!remaining) break;
    if (allocations[index] >= capacities[index]) continue;
    allocations[index] += 1;
    remaining -= 1;
  }
  return allocations.map(amount => amount / 100);
}

export function buildSafeSplitAllocationSuggestion({ invoice = {}, selectedIndexes = [] } = {}) {
  const items = invoice.items || [];
  const selected = new Set(selectedIndexes);
  const firmId = invoice.firm_id || 'NJ';
  const taxMode = inferInvoiceTaxMode(invoice);
  const itemTotals = items.map(item => calculateCorrectionInvoice({
    items: [item], firmId, taxMode,
  }).gross);
  const allItemsTotal = itemTotals.reduce((sum, amount) => sum + amount, 0);
  const newItemsTotal = itemTotals.reduce(
    (sum, amount, index) => sum + (selected.has(index) ? amount : 0),
    0,
  );
  const itemRatio = allItemsTotal > 0 ? newItemsTotal / allItemsTotal : 0;
  const newDiscount = money(num(invoice.discount_amount) * itemRatio);
  const emptyAllocation = calculateSplitInvoicePreviews({
    invoice,
    selectedIndexes,
    newDiscount,
    newAdvance: 0,
    paymentMoves: (invoice.payments || []).map(() => 0),
  });

  const sourceCapacity = Math.max(0, Math.round(emptyAllocation.sourcePreview.grandTotal * 100));
  const newCapacity = Math.max(0, Math.round(emptyAllocation.newPreview.grandTotal * 100));
  const moneySources = [
    Math.max(0, num(invoice.advance_amount)),
    ...(invoice.payments || []).map(payment => netInvoicePayment(payment)),
  ];
  const totalMoney = moneySources.reduce((sum, amount) => sum + amount, 0);
  const totalMoneyCents = Math.round(totalMoney * 100);
  const combinedCapacity = sourceCapacity + newCapacity;
  const minimumMoved = Math.max(0, totalMoneyCents - sourceCapacity);
  const maximumMoved = Math.min(totalMoneyCents, newCapacity);
  const desiredMoved = combinedCapacity > 0
    ? Math.round(totalMoneyCents * newCapacity / combinedCapacity)
    : 0;
  const targetMoved = Math.min(maximumMoved, Math.max(minimumMoved, desiredMoved));
  const allocations = allocateCentsProportionally(moneySources, targetMoved / 100);
  const newAdvance = allocations[0] || 0;
  const paymentMoves = allocations.slice(1);
  const previews = calculateSplitInvoicePreviews({
    invoice,
    selectedIndexes,
    newDiscount,
    newAdvance,
    paymentMoves,
  });

  return {
    ...previews,
    newDiscount,
    newAdvance,
    paymentMoves,
    allocationPossible: previews.totalsReconcile && minimumMoved <= maximumMoved,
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
