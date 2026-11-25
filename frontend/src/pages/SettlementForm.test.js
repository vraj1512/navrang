import {
  getSettlementAmountError,
  moneyToFineRate,
} from '../features/settlements/settlementValidation';

describe('supplier settlement amount rules', () => {
  const balance = { fine: 10, cash: 5000 };

  test('allows fine metal above payable as supplier advance metal', () => {
    expect(getSettlementAmountError('fine_metal', 15, balance)).toBe('');
  });

  test('keeps rate-cut overshoots blocked but allows cash paid ahead', () => {
    expect(getSettlementAmountError('rate_cut', 15, balance)).toBe('Amount exceeds fine payable (10.000g)');
    // Paying a supplier more cash than is owed records cash he now holds for us.
    expect(getSettlementAmountError('money', 9610, balance)).toBe('');
  });

  test('rejects invalid amounts', () => {
    expect(getSettlementAmountError('fine_metal', 0, balance)).toBe('Please enter a valid amount');
    expect(getSettlementAmountError('fine_metal', 'not-a-number', balance)).toBe('Please enter a valid amount');
  });

  test('money to fine checks both the cash and the grams', () => {
    expect(getSettlementAmountError('money_to_fine', 0.201, balance, 3019)).toBe('');
    // Added fine may exceed the current payable; only cash is capped.
    expect(getSettlementAmountError('money_to_fine', 11, balance, 3019)).toBe('');
    expect(getSettlementAmountError('money_to_fine', 0.201, balance, 6000)).toBe(
      'Cash exceeds cash payable (₹5000.00)'
    );
    expect(getSettlementAmountError('money_to_fine', 0.201, balance, '')).toBe(
      'Please enter the cash to convert'
    );
  });

  test('derives the agreed rupees-per-gram rate', () => {
    expect(moneyToFineRate(3019, 0.201)).toBeCloseTo(15019.9005, 3);
    expect(moneyToFineRate(0, 0.201)).toBe(0);
    expect(moneyToFineRate(3019, 0)).toBe(0);
  });
});
