export function percentOfQuote(amount, percent) {
  return Math.round(Math.max(0, Number(amount) || 0) * Math.max(0, Number(percent) || 0)) / 100;
}
