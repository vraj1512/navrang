export function indiaDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function dispatchTotals(items) {
  return (items || []).reduce((totals, item) => ({
    products: totals.products + 1,
    pieces: totals.pieces + Math.max(1, Number(item.piece_count) || 1),
    gross: totals.gross + Number(item.gross_weight_grams || 0),
    net: totals.net + Number(item.net_weight_grams || 0),
  }), { products: 0, pieces: 0, gross: 0, net: 0 });
}

export function normalizeReturnHuid(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}
