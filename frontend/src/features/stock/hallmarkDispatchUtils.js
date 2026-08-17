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
    pieces: totals.pieces + Math.max(1, Number(item.piece_count) || 1, item.existing_huids?.length || 0),
    gross: totals.gross + Number(item.gross_weight_grams || 0),
    net: totals.net + Number(item.net_weight_grams || 0),
  }), { products: 0, pieces: 0, gross: 0, net: 0 });
}

export function normalizeReturnHuid(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function getDispatchCentres(dispatch) {
  if (dispatch?.centres?.length) return dispatch.centres;
  return dispatch?.centre ? [dispatch.centre] : [];
}

export function buildCentreAssignments(items, centreByTag, centreDetails) {
  const grouped = new Map();
  (items || []).forEach((item) => {
    const code = centreByTag[Number(item.tag_number)] || 'OTHER';
    if (!grouped.has(code)) grouped.set(code, []);
    grouped.get(code).push(Number(item.tag_number));
  });
  return [...grouped.entries()].map(([code, tagNumbers]) => ({
    centre: centreDetails[code],
    tag_numbers: tagNumbers,
  }));
}

export function getInitialReturnPieces(item, today = indiaDate()) {
  const existing = item.existing_huids || [];
  const count = Math.max(1, Number(item.piece_count) || 1, existing.length);
  return Array.from({ length: count }, (_, index) => {
    const piece = existing[index];
    if (!piece) {
      return {
        huid: '', weight_grams: '', issue_date: today,
        category: item.category || '', centre: item.centre?.code || 'OTHER',
      };
    }
    return {
      huid: piece.huid || '',
      weight_grams: piece.weight_grams || '',
      issue_date: piece.issue_date || '',
      category: piece.category || item.category || '',
      centre: item.centre?.code || piece.centre || 'OTHER',
    };
  });
}
