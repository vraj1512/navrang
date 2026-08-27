import {
  canAdminEditFinalizedInvoice,
  buildSafeSplitAllocationSuggestion,
  calculateCorrectionInvoice,
  calculateCorrectionItem,
  finalizedInvoiceCorrectionPath,
  finalizedInvoiceEditPath,
  getInvoiceSplitBlockReason,
  inferCorrectionDiscount,
  inferInvoiceTaxMode,
  netInvoicePayment,
  resolveCorrectionCreatedAt,
} from './invoiceCorrectionCalculations';


describe('invoice correction calculations', () => {
  test('detects IGST, local GST, and genuinely tax-free NJ invoices', () => {
    expect(inferInvoiceTaxMode({ firm_id: 'IE1' })).toBe('none');
    expect(inferInvoiceTaxMode({ firm_id: 'NJ', tax_details: {} })).toBe('none');
    expect(inferInvoiceTaxMode({ tax_details: { cgst_percent: 1.5 } })).toBe('cgst_sgst');
    expect(inferInvoiceTaxMode({ tax_details: { igst_amount: 30 } })).toBe('igst');
  });

  test('preserves legacy fixed making, ghat, addons, and other charges', () => {
    const item = calculateCorrectionItem({
      description: 'Legacy ring',
      gross_weight: 2,
      less_weight: 0.2,
      net_weight: 9,
      metal_rate: 1000,
      making_charge_type: 'Fixed',
      making_charge_rate: 0,
      making_charge_amount: 200,
      ghat_amount: 50,
      addons: [],
      addons_total: 30,
      other_charges: 20,
    }, 'cgst_sgst');

    expect(item.net_weight).toBe(1.8);
    expect(item.metal_value).toBe(1800);
    expect(item.making_charge_amount).toBe(200);
    expect(item.ghat_type).toBe('amount');
    expect(item.ghat_amount).toBe(50);
    expect(item.addons_total).toBe(30);
    expect(item.other_charges).toBe(20);
    expect(item.total_value_before_tax).toBe(2100);
    expect(item.total_value).toBe(2163);
  });

  test('uses exact split portions instead of rounded average rate', () => {
    const item = calculateCorrectionItem({
      description: 'Split-rate bangles',
      gross_weight: 10000,
      less_weight: 0,
      net_weight: 10000,
      metal_rate: 14497,
      rate_splits: [
        { weight: 9951, rate: 14497 },
        { weight: 49, rate: 14498 },
      ],
      making_charge_type: 'Fixed',
      making_charge_rate: 0,
    }, 'none');

    expect(item.metal_value).toBe(9951 * 14497 + 49 * 14498);
    expect(item.metal_value).toBe(10000 * 14497 + 49);
  });

  test('invoice total includes discounts, old-gold exchange, payments, and advance', () => {
    const result = calculateCorrectionInvoice({
      firmId: 'NJ',
      taxMode: 'none',
      items: [{
        description: 'Chain', gross_weight: 2, less_weight: 0, net_weight: 2,
        metal_rate: 1000, making_charge_type: 'Fixed', making_charge_rate: 100,
        addons: [{ addon_type: 'Other', amount: 50 }], other_charges: 25,
      }],
      discountMode: 'fixed',
      discountValue: 75,
      oldGoldExchange: { exchange_value: 100 },
      payments: [{ amount: 500 }],
      advanceAmount: 300,
    });

    expect(result.gross).toBe(2175);
    expect(result.grandTotal).toBe(2000);
    expect(result.paid).toBe(500);
    expect(result.advance).toBe(300);
    expect(result.balanceDue).toBe(1200);
    expect(result.overpayment).toBe(0);
  });

  test('IE1 remains tax-free even if a GST mode is passed by mistake', () => {
    const result = calculateCorrectionInvoice({
      firmId: 'IE1',
      taxMode: 'cgst_sgst',
      items: [{
        description: 'Bangle', gross_weight: 1, less_weight: 0, net_weight: 1,
        metal_rate: 1000, making_charge_type: 'Fixed', making_charge_rate: 0,
      }],
    });

    expect(result.tax).toBe(0);
    expect(result.grandTotal).toBe(1000);
  });

  test('legacy zero percent keeps a real fixed discount', () => {
    expect(inferCorrectionDiscount({ discount_percent: 0, discount_amount: 125 })).toEqual({
      mode: 'amount', value: 125,
    });
    expect(inferCorrectionDiscount({ discount_percent: 2, discount_amount: 125 })).toEqual({
      mode: 'percent', value: 2,
    });
  });

  test('unchanged invoice date keeps the exact original timestamp', () => {
    const original = '2026-08-10T17:42:19.123+05:30';
    expect(resolveCorrectionCreatedAt(original, '2026-08-10')).toBe(original);
    expect(resolveCorrectionCreatedAt(original, '2026-08-11')).toBe('2026-08-11T00:00:00+05:30');
  });

  test('payment totals subtract refunds', () => {
    expect(netInvoicePayment({ amount: 1000, refunded_amount: 250 })).toBe(750);
    expect(netInvoicePayment({ amount: 100, refunded_amount: 150 })).toBe(0);
  });

  test('split eligibility blocks invoice states the backend cannot split', () => {
    expect(getInvoiceSplitBlockReason({ old_gold_exchange: { exchange_value: 500 } })).toMatch(/old-gold/i);
    expect(getInvoiceSplitBlockReason({ irn: 'issued' })).toMatch(/IRN/i);
    expect(getInvoiceSplitBlockReason({ payments: [{ amount: 100, refunded_amount: 20 }] })).toMatch(/refunded/i);
    expect(getInvoiceSplitBlockReason({ payments: [] })).toBeNull();
  });

  test('admin edit button and POS Step 3 share the finalized correction contract', () => {
    expect(canAdminEditFinalizedInvoice({ role: 'admin' }, true)).toBe(true);
    expect(canAdminEditFinalizedInvoice({ role: 'staff' }, true)).toBe(false);
    expect(canAdminEditFinalizedInvoice({ role: 'admin' }, false)).toBe(false);
    expect(finalizedInvoiceEditPath('invoice 82')).toBe('/pos?resume=invoice%2082&mode=correction');
    expect(finalizedInvoiceCorrectionPath('invoice 82')).toBe('/invoices/invoice%2082/correction');
  });

  test('split allocation follows rounded invoice capacity instead of overpaying by ratio', () => {
    const invoice = {
      firm_id: 'IE1',
      grand_total: 201,
      discount_amount: 0,
      advance_amount: 0,
      payments: [{ method: 'Cash', amount: 201 }],
      items: [
        { description: 'Item 1', gross_weight: 1, less_weight: 0, metal_rate: 100.4, making_charge_type: 'Fixed', making_charge_rate: 0 },
        { description: 'Item 2', gross_weight: 1, less_weight: 0, metal_rate: 100.4, making_charge_type: 'Fixed', making_charge_rate: 0 },
      ],
    };

    const suggestion = buildSafeSplitAllocationSuggestion({ invoice, selectedIndexes: [1] });

    expect(suggestion.preservationAdjustment).toBe(1);
    expect(suggestion.paymentMoves).toEqual([100]);
    expect(suggestion.sourcePreview.grandTotal).toBe(101);
    expect(suggestion.sourcePreview.paid).toBe(101);
    expect(suggestion.sourcePreview.overpayment).toBe(0);
    expect(suggestion.newPreview.grandTotal).toBe(100);
    expect(suggestion.newPreview.paid).toBe(100);
    expect(suggestion.newPreview.overpayment).toBe(0);
  });

  test('split allocation safely shares both advance and payment money', () => {
    const invoice = {
      firm_id: 'IE1',
      grand_total: 1000,
      discount_amount: 0,
      advance_amount: 200,
      payments: [{ method: 'UPI', amount: 800 }],
      items: [
        { description: 'Item 1', gross_weight: 1, less_weight: 0, metal_rate: 400, making_charge_type: 'Fixed', making_charge_rate: 0 },
        { description: 'Item 2', gross_weight: 1, less_weight: 0, metal_rate: 600, making_charge_type: 'Fixed', making_charge_rate: 0 },
      ],
    };

    const suggestion = buildSafeSplitAllocationSuggestion({ invoice, selectedIndexes: [1] });

    expect(suggestion.allocationPossible).toBe(true);
    expect(suggestion.newAdvance).toBe(120);
    expect(suggestion.paymentMoves).toEqual([480]);
    expect(suggestion.sourcePreview.paid + suggestion.sourcePreview.advance).toBe(400);
    expect(suggestion.newPreview.paid + suggestion.newPreview.advance).toBe(600);
    expect(suggestion.sourcePreview.overpayment).toBe(0);
    expect(suggestion.newPreview.overpayment).toBe(0);
  });
});
