import {
  applyManualOrder,
  deriveTotals,
  sortRows,
  toEntry,
  toReturn,
  toSettlement,
} from './derive';

/**
 * The fixture is the sample ledger from design/screens/ledger-2.0.html, with the
 * server's own totals attached. Every number below appears on that screen, so
 * these tests pin the arithmetic the bridge shows.
 */

const entriesFixture = [
  { entry_id: 'e-884213', entry_date: '2026-10-18', entry_fine_total: 412.5, entry_cash_total: 118400 },
  { entry_id: 'e-884190', entry_date: '2026-10-11', entry_fine_total: 268, entry_cash_total: 79600 },
  { entry_id: 'e-884121', entry_date: '2026-10-02', entry_fine_total: 512.75, entry_cash_total: 147300 },
  { entry_id: 'e-884077', entry_date: '2026-09-24', entry_fine_total: 96.5, entry_cash_total: 49160 },
];

const settlementsFixture = [
  {
    id: 's-771204',
    date: '2026-10-20',
    settlement_type: 'rate_cut',
    amount: 150,
    rate_per_gram: 7142,
    cash_equivalent: 1071300,
    cash_paid: 1071300,
  },
  { id: 's-771188', date: '2026-10-17', settlement_type: 'fine_metal', amount: 300 },
  { id: 's-771150', date: '2026-10-09', settlement_type: 'money', amount: 245000, cash_paid: 245000 },
  { id: 's-771099', date: '2026-09-28', settlement_type: 'fine_metal', amount: 246.5 },
  { id: 's-771072', date: '2026-09-24', settlement_type: 'fine_metal', amount: 210 },
  { id: 's-771041', date: '2026-09-22', settlement_type: 'money', amount: 100000, cash_paid: 100000 },
];

const returnsFixture = [{ id: 'r-660412', date: '2026-10-05', amount: 12.75 }];

const payload = {
  supplier: { name: 'Mehta Gold Traders' },
  total_fine_pending: 370.5,
  total_cash_pending: 49460,
};

const build = (overrides = {}) => {
  const entries = entriesFixture.map((row) => toEntry(row, 'sup-1', 'Mehta Gold Traders'));
  const settledRows = [
    ...settlementsFixture.map((row) => toSettlement(row, 'sup-1', 'Mehta Gold Traders')),
    ...returnsFixture.map((row) => toReturn(row, 'sup-1', 'Mehta Gold Traders')),
  ];
  return { entries, settledRows, payload, ...overrides };
};

describe('ledger totals', () => {
  test('the bridge arithmetic agrees with the server to the third decimal', () => {
    const totals = deriveTotals(build());

    expect(totals.entriesFine).toBeCloseTo(1289.75, 3);
    expect(totals.settledFine).toBeCloseTo(906.5, 3);
    expect(totals.returnedFine).toBeCloseTo(12.75, 3);

    // The whole point: frontend maths vs the figure the API sent.
    expect(totals.computedFinePending).toBeCloseTo(payload.total_fine_pending, 3);
    expect(totals.computedCashPending).toBeCloseTo(payload.total_cash_pending, 2);
    expect(totals.finePending).toBe(payload.total_fine_pending);
    expect(totals.cashPending).toBe(payload.total_cash_pending);
  });

  test('a rate cut moves metal into cash without inventing or losing money', () => {
    const totals = deriveTotals(build());

    expect(totals.rateCutCash).toBe(1071300);
    expect(totals.rateCutPaid).toBe(1071300);
    // Cash obligation went up by exactly what was paid, so the net is zero.
    expect(totals.rateCutCash - totals.rateCutPaid).toBe(0);
    expect(totals.entriesCash).toBe(394460);
    expect(totals.cashPaid).toBe(345000);
  });

  test('returns reduce fine but never touch cash', () => {
    const withReturn = deriveTotals(build());
    const withoutReturn = deriveTotals(
      build({ settledRows: build().settledRows.filter((row) => row.kind !== 'ret') })
    );

    expect(withReturn.returnedFine).toBe(12.75);
    expect(withoutReturn.returnedFine).toBe(0);
    expect(withoutReturn.computedFinePending - withReturn.computedFinePending).toBeCloseTo(12.75, 3);
    expect(withReturn.computedCashPending).toBeCloseTo(withoutReturn.computedCashPending, 2);
  });

  test('counts split settlements from returns', () => {
    const totals = deriveTotals(build());
    expect(totals.counts).toEqual({ entries: 4, settlements: 6, returns: 1 });
  });

  test('money to fine converts rupees into added fine', () => {
    const entries = [
      toEntry(
        { entry_id: 'e-1', entry_date: '2026-01-01', entry_fine_total: 1, entry_cash_total: 5000 },
        'sup-1',
        'Samor Gold'
      ),
    ];
    const settledRows = [
      toSettlement(
        {
          id: 's-1',
          date: '2026-01-02',
          settlement_type: 'money_to_fine',
          amount: 0.201,
          cash_paid: 3019,
          rate_per_gram: 15019.9,
        },
        'sup-1',
        'Samor Gold'
      ),
    ];

    const totals = deriveTotals({ entries, settledRows, payload: null });

    expect(totals.settledFine).toBe(0);
    expect(totals.fineFromMoney).toBeCloseTo(0.201, 3);
    expect(totals.cashToFinePaid).toBe(3019);
    expect(totals.computedFinePending).toBeCloseTo(1.201, 3);
    expect(totals.computedCashPending).toBeCloseTo(1981, 2);
    expect(totals.cashClearedPct).toBeCloseTo(60.38, 2);
  });

  test('cleared percentages stay inside 0..100', () => {
    const totals = deriveTotals(build());
    expect(totals.fineClearedPct).toBeGreaterThan(70);
    expect(totals.fineClearedPct).toBeLessThanOrEqual(100);
    expect(totals.cashClearedPct).toBeGreaterThan(95);
    expect(totals.cashClearedPct).toBeLessThanOrEqual(100);
  });

  test('an empty ledger produces zeroes, not NaN', () => {
    const totals = deriveTotals({ entries: [], settledRows: [], payload: null });
    expect(totals.entriesFine).toBe(0);
    expect(totals.computedFinePending).toBe(0);
    expect(totals.computedCashPending).toBe(0);
    expect(totals.fineClearedPct).toBe(0);
    expect(totals.cashClearedPct).toBe(0);
    expect(Number.isNaN(totals.fineClearedPct)).toBe(false);
  });

  test('overpayment is preserved as a negative, not clamped to zero', () => {
    const totals = deriveTotals(
      build({
        settledRows: [
          ...build().settledRows,
          toSettlement({ id: 's-extra', date: '2026-10-21', settlement_type: 'fine_metal', amount: 500 }),
        ],
      })
    );
    expect(totals.computedFinePending).toBeLessThan(0);
  });
});

describe('row normalisation', () => {
  test('a rate cut is tagged rate, a money settlement is tagged cash', () => {
    expect(toSettlement({ id: 'a', settlement_type: 'rate_cut', amount: 1 }, 's', 'n').kind).toBe('rate');
    expect(toSettlement({ id: 'b', settlement_type: 'money', amount: 1 }, 's', 'n').kind).toBe('cash');
    expect(toSettlement({ id: 'c', settlement_type: 'fine_metal', amount: 1 }, 's', 'n').kind).toBe('metal');
  });

  test('an unknown settlement type falls back to cash rather than crashing', () => {
    expect(toSettlement({ id: 'd', settlement_type: 'mystery', amount: 1 }, 's', 'n').kind).toBe('cash');
  });

  test('every voucher page and item photo reaches the thumbnail strip', () => {
    const entry = toEntry(
      {
        entry_id: 'e1',
        entry_date: '2026-10-18',
        entry_fine_total: 10,
        voucher_images: ['v1', 'v2'],
        items: [
          { jewellery_images: ['p1', 'p2'] },
          { jewellery_image: 'p3' },
        ],
      },
      'sup-1',
      'Supplier'
    );
    expect(entry.vouchers).toEqual(['v1', 'v2']);
    expect(entry.photos).toEqual(['p1', 'p2', 'p3']);
  });

  test('a single legacy voucher_image still shows up', () => {
    const entry = toEntry({ entry_id: 'e2', voucher_image: 'legacy', items: [] }, 's', 'n');
    expect(entry.vouchers).toEqual(['legacy']);
  });

  test('supplier ids are stamped onto items so an edit cannot lose them', () => {
    const entry = toEntry({ entry_id: 'e3', items: [{}] }, 'sup-9', 'Nine');
    expect(entry.items[0].supplier_id).toBe('sup-9');
    expect(entry.items[0].supplier_name).toBe('Nine');
  });
});

describe('ordering', () => {
  const rows = [
    { id: 'a', date: '2026-10-01', displayOrder: 2 },
    { id: 'b', date: '2026-10-05', displayOrder: 0 },
    { id: 'c', date: '2026-10-03', displayOrder: 1 },
  ];

  test('newest first is the default reading order', () => {
    expect(sortRows(rows, 'desc').map((r) => r.id)).toEqual(['b', 'c', 'a']);
  });

  test('oldest first reverses it', () => {
    expect(sortRows(rows, 'asc').map((r) => r.id)).toEqual(['a', 'c', 'b']);
  });

  test('manual mode follows display_order, not the date', () => {
    expect(sortRows(rows, 'manual').map((r) => r.id)).toEqual(['b', 'c', 'a']);
    const shuffled = [
      { id: 'x', date: '2026-01-01', displayOrder: 1 },
      { id: 'y', date: '2026-12-31', displayOrder: 0 },
    ];
    expect(sortRows(shuffled, 'manual').map((r) => r.id)).toEqual(['y', 'x']);
  });

  test('rows without a display_order sink to the bottom in manual mode', () => {
    const mixed = [
      { id: 'a', date: '2026-10-01', displayOrder: null },
      { id: 'b', date: '2026-10-05', displayOrder: 3 },
    ];
    expect(sortRows(mixed, 'manual').map((r) => r.id)).toEqual(['b', 'a']);
  });

  test('an explicit id order wins while a move is in flight', () => {
    const ordered = applyManualOrder(sortRows(rows, 'desc'), ['a', 'b', 'c']);
    expect(ordered.map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  test('an empty or missing override changes nothing', () => {
    const base = sortRows(rows, 'desc');
    expect(applyManualOrder(base, null).map((r) => r.id)).toEqual(['b', 'c', 'a']);
    expect(applyManualOrder(base, []).map((r) => r.id)).toEqual(['b', 'c', 'a']);
  });

  test('sorting never mutates the array it was given', () => {
    const original = rows.map((r) => r.id).join(',');
    sortRows(rows, 'asc');
    sortRows(rows, 'manual');
    expect(rows.map((r) => r.id).join(',')).toBe(original);
  });
});

describe('column mapping', () => {
  test('both visual columns map to the wire names the API accepts', async () => {
    const { apiColumn, API_COLUMN } = await import('./derive');
    expect(apiColumn('entries')).toBe('entries');
    expect(apiColumn('settled')).toBe('settled_out');
    expect(Object.keys(API_COLUMN).sort()).toEqual(['entries', 'settled']);
  });

  test('an unknown column throws instead of silently falling back', async () => {
    const { apiColumn } = await import('./derive');
    // An `entries ? 'entries' : 'settled_out'` ternary would send the wrong
    // column here; the explicit map refuses.
    expect(() => apiColumn('returns')).toThrow(/Unknown ledger column/);
    expect(() => apiColumn(undefined)).toThrow(/Unknown ledger column/);
  });
});

describe('entry update target', () => {
  test('builds the PUT url from the id the ledger actually provides', async () => {
    const { entryUpdateUrl } = await import('./derive');
    expect(entryUpdateUrl('abc-123')).toBe('/jewellery-entries/abc-123');
  });

  test('refuses to build a url without an id', async () => {
    const { entryUpdateUrl } = await import('./derive');
    // The bug this guards: draft.id is undefined on a ledger row, so the PUT
    // went to /jewellery-entries/undefined and the API answered 404 "Entry not
    // found". Failing before the request is the only honest outcome.
    expect(() => entryUpdateUrl(undefined)).toThrow(/entryId is required/);
    expect(() => entryUpdateUrl('')).toThrow(/entryId is required/);
  });
});

describe('firm ownership', () => {
  test('every row carries a firm, defaulting legacy rows to NJ', async () => {
    const { toEntry, toSettlement, toReturn } = await import('./derive');
    expect(toEntry({ entry_id: 'e', items: [] }, 's', 'n').firmId).toBe('NJ');
    expect(toSettlement({ id: 's', settlement_type: 'money', amount: 1 }, 's', 'n').firmId).toBe('NJ');
    expect(toReturn({ id: 'r', amount: 1 }, 's', 'n').firmId).toBe('NJ');

    expect(toSettlement({ id: 's', settlement_type: 'money', amount: 1, firm_id: 'IE1' }, 's', 'n').firmId).toBe('IE1');
    expect(toEntry({ entry_id: 'e', items: [], firm_id: 'IE1' }, 's', 'n').firmId).toBe('IE1');
    expect(toReturn({ id: 'r', amount: 1, firm_id: 'IE1' }, 's', 'n').firmId).toBe('IE1');
  });
});
