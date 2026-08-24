export function getSettlementAmountError(settlementType, enteredAmount, currentBalance) {
  const entered = Number(enteredAmount);
  if (!Number.isFinite(entered) || entered <= 0) return 'Please enter a valid amount';
  if (settlementType === 'money' && entered > currentBalance.cash) {
    return `Amount exceeds cash payable (₹${currentBalance.cash.toFixed(2)})`;
  }
  // Fine metal may intentionally exceed payable and become supplier-held advance metal.
  if (settlementType === 'rate_cut' && entered > currentBalance.fine) {
    return `Amount exceeds fine payable (${currentBalance.fine.toFixed(3)}g)`;
  }
  return '';
}
