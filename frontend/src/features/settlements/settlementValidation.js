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
  // Every settlement type may intentionally exceed what the ledger says is
  // owed. The surplus is an advance WITH the supplier, not an error:
  //   - fine_metal / rate_cut overshoot -> negative fine payable (he holds
  //     our metal)
  //   - money overshoot                  -> negative cash payable (he holds
  //     our cash)
  // The ledger, Balance Tracker and SettlementForm all already render a
  // negative balance as 'Excess paid' / 'Advance With Supplier'. Owner
  // decisions: 2026-08-24 (advance metal), 2026-11-25 (Haydar, ₹4,610 cash),
  // 2026-12-08 (rate-cut overshoot, the last remaining blocker).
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
