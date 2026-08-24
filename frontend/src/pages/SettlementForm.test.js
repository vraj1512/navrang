import { getSettlementAmountError } from '../features/settlements/settlementValidation';

describe('supplier settlement amount rules', () => {
  const balance = { fine: 10, cash: 5000 };

  test('allows fine metal above payable as supplier advance metal', () => {
    expect(getSettlementAmountError('fine_metal', 15, balance)).toBe('');
  });

  test('keeps rate-cut and money overshoots blocked', () => {
    expect(getSettlementAmountError('rate_cut', 15, balance)).toBe('Amount exceeds fine payable (10.000g)');
    expect(getSettlementAmountError('money', 6000, balance)).toBe('Amount exceeds cash payable (₹5000.00)');
  });

  test('rejects invalid amounts', () => {
    expect(getSettlementAmountError('fine_metal', 0, balance)).toBe('Please enter a valid amount');
    expect(getSettlementAmountError('fine_metal', 'not-a-number', balance)).toBe('Please enter a valid amount');
  });
});
