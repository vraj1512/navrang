import {
  buildCentreAssignments, dispatchTotals, getDispatchCentres,
  getInitialReturnPieces, indiaDate, normalizeReturnHuid,
} from '../features/stock/hallmarkDispatchUtils';

describe('HallmarkDispatch helpers', () => {
  test('totals preserve products, physical pieces, and decimal weights', () => {
    expect(dispatchTotals([
      { piece_count: 2, gross_weight_grams: 1.234, net_weight_grams: 1.111 },
      { piece_count: 1, gross_weight_grams: 2.345, net_weight_grams: 2.222 },
    ])).toEqual({ products: 2, pieces: 3, gross: 3.579, net: 3.333 });
    expect(dispatchTotals([{ piece_count: 1, existing_huids: [{}, {}, {}] }]).pieces).toBe(3);
  });

  test('return HUID input is uppercase alphanumeric and capped at six characters', () => {
    expect(normalizeReturnHuid('ab-12 c345')).toBe('AB12C3');
  });

  test('business date uses Asia Kolkata rather than UTC', () => {
    expect(indiaDate(new Date('2026-08-16T20:00:00Z'))).toBe('2026-08-17');
  });

  test('groups selected products into multiple centre assignments', () => {
    const assignments = buildCentreAssignments(
      [{ tag_number: 14456 }, { tag_number: 14457 }, { tag_number: 14458 }],
      { 14456: 'VAB', 14457: 'SHREEJI', 14458: 'VAB' },
      {
        VAB: { code: 'VAB', name: 'VAB', phone: '1', address: 'A' },
        SHREEJI: { code: 'SHREEJI', name: 'Shreeji', phone: '2', address: 'B' },
      },
    );

    expect(assignments).toEqual([
      { centre: expect.objectContaining({ code: 'VAB' }), tag_numbers: [14456, 14458] },
      { centre: expect.objectContaining({ code: 'SHREEJI' }), tag_numbers: [14457] },
    ]);
  });

  test('prefills all three imported HUIDs with their original weights', () => {
    const pieces = getInitialReturnPieces({
      piece_count: 1,
      category: 'TOPS',
      centre: { code: 'SHREEJI' },
      existing_huids: [
        { huid: 'ABC123', weight_grams: 1.111, issue_date: '2026-08-15', category: 'TOPS', centre: 'VAB' },
        { huid: 'DEF456', weight_grams: 1.222, issue_date: '2026-08-16', category: 'TOPS', centre: 'VAB' },
        { huid: 'GHI789', weight_grams: 1.333, issue_date: '2026-08-17', category: 'TOPS', centre: 'VAB' },
      ],
    });

    expect(pieces.map((piece) => [piece.huid, piece.weight_grams])).toEqual([
      ['ABC123', 1.111], ['DEF456', 1.222], ['GHI789', 1.333],
    ]);
    expect(new Set(pieces.map((piece) => piece.centre))).toEqual(new Set(['SHREEJI']));
  });

  test('supports legacy and multi-centre dispatch summaries', () => {
    expect(getDispatchCentres({ centre: { code: 'VAB' } })).toEqual([{ code: 'VAB' }]);
    expect(getDispatchCentres({ centres: [{ code: 'VAB' }, { code: 'SHREEJI' }] })).toHaveLength(2);
  });
});
