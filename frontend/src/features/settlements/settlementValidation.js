/** Rupees per gram for a cash-to-fine settlement. */
export function moneyToFineRate(cashPaid, fineGrams) {
  const cash = Number(cashPaid);
  const grams = Number(fineGrams);
  if (!Number.isFinite(cash) || !Number.isFinite(grams) || cash <= 0 || grams <= 0) return 0;
  return cash / grams;
}

export function getSettlementAmountError(settlementType, enteredAmount, currentBalance, cashPaid) {
  const entered = Number(enteredAmount);
  if (!Number.isFinite(entered) || entered <= 0) return 'Please enter a valid amount';
  // Money may intentionally exceed the cash payable: paying a supplier more
  // than is owed records the surplus as cash he now holds for us (a negative
  // cash payable), exactly like over-delivered fine metal. Owner decision
  // 2026-11-25 (Haydar: paid ₹4,610 extra and it was refused).
  // Fine metal may intentionally exceed payable and become supplier-held advance metal.
  if (settlementType === 'rate_cut' && entered > currentBalance.fine) {
    return `Amount exceeds fine payable (${currentBalance.fine.toFixed(3)}g)`;
  }
  if (settlementType === 'money_to_fine') {
    // These grams are ADDED to fine payable, so they may exceed it (the
    // supplier simply holds advance metal). Only the cash side is capped.
    const cash = Number(cashPaid);
    if (!Number.isFinite(cash) || cash <= 0) return 'Please enter the cash to convert';
    if (cash > currentBalance.cash) {
      return `Cash exceeds cash payable (₹${currentBalance.cash.toFixed(2)})`;
    }
  }
  return '';
}
