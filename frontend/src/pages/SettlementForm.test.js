import {
  getSettlementAmountError,
  moneyToFineRate,
} from '../features/settlements/settlementValidation';

describe('supplier settlement amount rules', () => {
  const balance = { fine: 10, cash: 5000 };

  test('allows fine metal above payable as supplier advance metal', () => {
    expect(getSettlementAmountError('fine_metal', 15, balance)).toBe('');
  });

  test('keeps rate-cut overshoots allowed so the surplus becomes advance metal', () => {
    // A rate cut above the current fine payable leaves the supplier holding
    // metal for us. It is an advance, not an error (28.972g ledger incident).
    expect(getSettlementAmountError('rate_cut', 15, balance)).toBe('');
    // Paying a supplier more cash than is owed records cash he now holds for us.
    expect(getSettlementAmountError('money', 9610, balance)).toBe('');
  });

  test('never blocks a settlement on a supplier who already holds an advance', () => {
    const advanced = { fine: -28.972, cash: -4610 };
    expect(getSettlementAmountError('rate_cut', 28.972, advanced)).toBe('');
    expect(getSettlementAmountError('fine_metal', 5, advanced)).toBe('');
    expect(getSettlementAmountError('money', 5000, advanced)).toBe('');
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
