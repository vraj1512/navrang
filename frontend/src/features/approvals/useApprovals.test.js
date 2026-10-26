import { approvalAmount, approvalLabel, approvalSupplierId, approvalTypeLabel } from './useApprovals';

const entry = {
  type: 'jewellery_entry',
  data: {
    items: [
      { supplier_id: 'sup-1', supplier_name: 'Mehta Gold Traders', fine_payable: 12.5 },
      { supplier_id: 'sup-1', supplier_name: 'Mehta Gold Traders', fine_payable: 7.25 },
    ],
  },
};

describe('approval display helpers', () => {
  test('a jewellery entry sums fine across every item', () => {
    expect(approvalAmount(entry)).toBe('19.750 g');
    expect(approvalSupplierId(entry)).toBe('sup-1');
    expect(approvalLabel(entry)).toBe('Mehta Gold Traders');
    expect(approvalTypeLabel(entry)).toBe('Entry');
  });

  test('a settlement reads in the unit it was paid in', () => {
    expect(
      approvalAmount({ type: 'settlement', data: { settlement_type: 'money', amount: 45000 } })
    ).toBe('₹45,000');
    expect(
      approvalAmount({ type: 'settlement', data: { settlement_type: 'fine_metal', amount: 100 } })
    ).toBe('100.000 g');
    expect(
      approvalSupplierId({ type: 'settlement', data: { supplier_id: 'sup-2' } })
    ).toBe('sup-2');
  });

  test('a return reads its returned fine', () => {
    expect(
      approvalAmount({ type: 'supplier_return', data: { fine_metal_returned: 3.125 } })
    ).toBe('3.125 g');
  });

  test('missing numbers render as zero, never NaN', () => {
    expect(approvalAmount({ type: 'settlement', data: {} })).toBe('0.000 g');
    expect(approvalAmount({ type: 'jewellery_entry', data: {} })).toBe('0.000 g');
    expect(approvalSupplierId({ type: 'settlement', data: {} })).toBe(null);
  });

  test('a payment deletion has no amount to show', () => {
    expect(approvalAmount({ type: 'payment_deletion', data: { payment_id: 'p1' } })).toBe('—');
    expect(approvalTypeLabel({ type: 'payment_deletion' })).toBe('Payment deletion');
  });

  test('an unknown type still labels and amounts without throwing', () => {
    expect(approvalTypeLabel({ type: 'mystery' })).toBe('Approval');
    expect(approvalAmount({ type: 'mystery', data: { amount: 5 } })).toBe('5.000 g');
  });
});
