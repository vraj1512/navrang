jest.mock('react-router-dom', () => ({ Link: ({ children }) => children }), { virtual: true });
jest.mock('lucide-react', () => ({
  AlertTriangle: () => null,
  ArrowLeft: () => null,
  Bot: () => null,
  CheckCircle2: () => null,
  Eye: () => null,
  EyeOff: () => null,
  Plus: () => null,
  RefreshCw: () => null,
  Send: () => null,
  Trash2: () => null,
  X: () => null,
}), { virtual: true });
jest.mock('../utils/api', () => ({
  get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), del: jest.fn(),
}));
jest.mock('./TradePortal.css', () => ({}), { virtual: true });

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get, post } from '../utils/api';
import TradePortal, {
  inr, pnlClass, isMcx, marketStatus, istParts, formatChatError,
  sanitizeChatHistory, loginHealth, severityClass, collectInstruments, latestBrief,
  signalForSymbol, historySeries, sparklinePoints, orderStatusClass, sideClass,
  historyAccountOptions,
} from './TradePortal';

// Build a Date at a specific IST wall-clock time (IST = UTC+5:30, no DST).
const istDate = (isoWall) => new Date(`${isoWall}+05:30`);

test('INR formatting uses Indian digit grouping', () => {
  expect(inr(1234567)).toBe('₹12,34,567');
  expect(inr(10000.5, 2)).toBe('₹10,000.50');
  expect(inr(0)).toBe('₹0');
});

test('missing or garbage values render as a dash, never NaN', () => {
  expect(inr(null)).toBe('—');
  expect(inr(undefined)).toBe('—');
  expect(inr('abc')).toBe('—');
});

test('P&L colouring: green profit, red loss, neutral zero', () => {
  expect(pnlClass(1500)).toBe('tp-pos');
  expect(pnlClass(-200)).toBe('tp-neg');
  expect(pnlClass(0)).toBe('tp-flat');
  expect(pnlClass(null)).toBe('tp-flat');
});

describe('isMcx commodity detection', () => {
  test('MCX exchange wins regardless of symbol', () => {
    expect(isMcx('WHATEVER26FUT', 'MCX')).toBe(true);
    expect(isMcx('', 'mcx')).toBe(true);
  });

  test('commodity symbol roots are recognised on any exchange', () => {
    ['GOLD26DECFUT', 'GOLDM26NOVFUT', 'SILVERMIC26FEBFUT', 'CRUDEOIL26JANFUT',
      'NATURALGAS26JANFUT', 'COPPER26FEBFUT', 'ZINC26JANFUT',
      'ALUMINIUM26FEBFUT', 'LEAD26JANFUT', 'NICKEL26FEBFUT'].forEach((sym) => {
      expect(isMcx(sym, 'NSE')).toBe(true);
    });
    expect(isMcx('goldpetal', '')).toBe(true);
  });

  test('equity symbols are not commodities', () => {
    expect(isMcx('RELIANCE-EQ', 'NSE')).toBe(false);
    expect(isMcx('TCS', 'NSE')).toBe(false);
    expect(isMcx('GOLDBEES-EQ', 'NSE')).toBe(true); // bullion ETF root still matches GOLD by design
    expect(isMcx(null, null)).toBe(false);
    expect(isMcx(undefined, undefined)).toBe(false);
  });
});

describe('marketStatus (IST sessions)', () => {
  test('Tuesday 10:00 IST — both markets open', () => {
    const s = marketStatus(istDate('2026-11-24T10:00:00'));
    expect(s.equity.open).toBe(true);
    expect(s.mcx.open).toBe(true);
  });

  test('Tuesday 09:10 IST — MCX open, equity not yet', () => {
    const s = marketStatus(istDate('2026-11-24T09:10:00'));
    expect(s.equity.open).toBe(false);
    expect(s.mcx.open).toBe(true);
  });

  test('Tuesday 16:00 IST — equity closed, MCX evening session open', () => {
    const s = marketStatus(istDate('2026-11-24T16:00:00'));
    expect(s.equity.open).toBe(false);
    expect(s.mcx.open).toBe(true);
  });

  test('session boundaries are half-open [open, close)', () => {
    const openEq = marketStatus(istDate('2026-11-24T09:15:00'));
    expect(openEq.equity.open).toBe(true);
    const closeEq = marketStatus(istDate('2026-11-24T15:30:00'));
    expect(closeEq.equity.open).toBe(false);
    const closeMcx = marketStatus(istDate('2026-11-24T23:30:00'));
    expect(closeMcx.mcx.open).toBe(false);
    const openMcx = marketStatus(istDate('2026-11-24T09:00:00'));
    expect(openMcx.mcx.open).toBe(true);
  });

  test('weekend closes both markets with a weekend reason', () => {
    const s = marketStatus(istDate('2026-11-22T11:00:00')); // Sunday
    expect(s.equity).toEqual({ open: false, reason: 'weekend' });
    expect(s.mcx).toEqual({ open: false, reason: 'weekend' });
  });

  test('IST clock is computed in Asia/Kolkata regardless of host timezone', () => {
    // 2026-11-24T04:30:00Z is 10:00 IST.
    const p = istParts(new Date('2026-11-24T04:30:00Z'));
    expect(p.hour).toBe(10);
    expect(p.minute).toBe(0);
    expect(p.clock).toBe('10:00:00');
    expect(p.weekday).toBe('Tue');
  });
});

describe('formatChatError', () => {
  test('provider 502 gets an actionable message, not raw internals', () => {
    const msg = formatChatError({ response: { status: 502, data: { detail: 'Traceback line 42' } } });
    expect(msg).toContain('unreachable');
    expect(msg).not.toContain('Traceback');
  });

  test('plain 400 detail strings pass through trimmed', () => {
    expect(formatChatError({ response: { status: 400, data: { detail: '  AI provider key not configured.  ' } } }))
      .toBe('AI provider key not configured.');
  });

  test('falls back to sanitizedMessage then a generic line', () => {
    expect(formatChatError({ sanitizedMessage: 'A server error occurred.' })).toBe('A server error occurred.');
    expect(formatChatError({ response: { status: 400, data: { detail: [{ loc: ['body'] }] } } }))
      .toBe('Could not reach the AI manager. Please try again.');
    expect(formatChatError(undefined)).toBe('Could not reach the AI manager. Please try again.');
  });
});

describe('sanitizeChatHistory (backend: 1–24 msgs, user|assistant, ≤4000 chars)', () => {
  test('drops error/system roles and empty content', () => {
    const out = sanitizeChatHistory([
      { role: 'user', content: 'hi' },
      { role: 'error', content: 'boom' },
      { role: 'system', content: 'x' },
      { role: 'assistant', content: '   ' },
      { role: 'assistant', content: 'hello' },
      null,
    ]);
    expect(out).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' },
    ]);
  });

  test('keeps only the newest 24 turns, oldest first', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ role: 'user', content: `m${i}` }));
    const out = sanitizeChatHistory(many);
    expect(out).toHaveLength(24);
    expect(out[0].content).toBe('m16');
    expect(out[23].content).toBe('m39');
  });

  test('truncates content to 4000 characters', () => {
    const out = sanitizeChatHistory([{ role: 'user', content: 'x'.repeat(5000) }]);
    expect(out[0].content).toHaveLength(4000);
  });
});

describe('loginHealth', () => {
  test('paused beats login status', () => {
    expect(loginHealth({ enabled: false, last_login_status: 'ok' })).toEqual({ tone: 'idle', label: 'Paused' });
  });
  test('ok / error / never map to pill tones', () => {
    expect(loginHealth({ enabled: true, last_login_status: 'ok' }).tone).toBe('ok');
    expect(loginHealth({ enabled: true, last_login_status: 'error' }).tone).toBe('err');
    expect(loginHealth({ enabled: true, last_login_status: 'never' }).label).toBe('Not logged in yet');
    expect(loginHealth(null).label).toBe('Paused');
  });
});

test('severityClass maps backend severities to feed colours', () => {
  expect(severityClass('high')).toBe('sev-high');
  expect(severityClass('medium')).toBe('sev-medium');
  expect(severityClass('info')).toBe('sev-info');
  expect(severityClass(undefined)).toBe('sev-info');
});

describe('collectInstruments (overview correction: detail.snapshot, not card.summary)', () => {
  const details = {
    a1: {
      account: { id: 'a1', label: 'Vraj', client_code: 'V1' },
      snapshot: {
        holdings: [
          { tradingsymbol: 'GOLD26DECFUT', exchange: 'MCX', quantity: 1 },
          { tradingsymbol: 'RELIANCE-EQ', exchange: 'NSE', quantity: 10 },
        ],
        positions: [
          { tradingsymbol: 'CRUDEOIL26JANFUT', exchange: 'MCX', netqty: 2 },
          { tradingsymbol: 'SILVER26FEBFUT', exchange: 'MCX', netqty: 0 },
        ],
      },
    },
    a2: { account: { id: 'a2', client_code: 'M2' }, snapshot: null },
  };

  test('tags rows with the owning account and tolerates null snapshots', () => {
    const rows = collectInstruments(details, 'holdings');
    expect(rows).toHaveLength(2);
    expect(rows[0].accountLabel).toBe('Vraj');
    expect(rows[1].clientCode).toBe('V1');
  });

  test('flat closed positions (netqty 0) are excluded', () => {
    const rows = collectInstruments(details, 'positions');
    expect(rows).toHaveLength(1);
    expect(rows[0].tradingsymbol).toBe('CRUDEOIL26JANFUT');
  });

  test('MCX/equity split across accounts', () => {
    const holdings = collectInstruments(details, 'holdings');
    expect(holdings.filter((h) => isMcx(h.tradingsymbol, h.exchange))).toHaveLength(1);
    expect(holdings.filter((h) => !isMcx(h.tradingsymbol, h.exchange))).toHaveLength(1);
  });

  test('empty input yields no rows', () => {
    expect(collectInstruments({}, 'holdings')).toEqual([]);
    expect(collectInstruments(null, 'positions')).toEqual([]);
  });
});

test('latestBrief picks the newest brief of the requested kind', () => {
  const briefs = [
    { kind: 'morning', brief: 'old', generated_at: '2026-11-23T07:00:00+05:30' },
    { kind: 'morning', brief: 'new', generated_at: '2026-11-24T07:00:00+05:30' },
    { kind: 'closing', brief: 'close', generated_at: '2026-11-23T16:00:00+05:30' },
  ];
  expect(latestBrief(briefs, 'morning').brief).toBe('new');
  expect(latestBrief(briefs, 'closing').brief).toBe('close');
  expect(latestBrief(briefs, 'other')).toBeNull();
  expect(latestBrief(null, 'morning')).toBeNull();
});

describe('signalForSymbol (world links map symbols to signals)', () => {
  const links = [
    {
      signal: { symbol: 'XAU', headline: 'Gold rallies on rate-cut bets', severity: 'high' },
      exposed: [{ symbol: 'GOLD', market_value: 100, accounts: ['Vraj main'] }],
      covered: true,
    },
  ];
  test('finds the signal covering an exposed symbol', () => {
    expect(signalForSymbol('GOLD', links).headline).toBe('Gold rallies on rate-cut bets');
  });
  test('uncovered symbols and bad input return null', () => {
    expect(signalForSymbol('ZINC', links)).toBeNull();
    expect(signalForSymbol('GOLD', null)).toBeNull();
    expect(signalForSymbol('GOLD', [null, {}])).toBeNull();
  });
});

describe('World tab', () => {
  let container;
  let root;

  const GOLD_SIGNAL = {
    symbol: 'XAU', kind: 'bullion', headline: 'Gold rallies on rate-cut bets',
    metric: 'XAU +1.8% d/d', severity: 'high', url: 'https://example.com/gold',
  };
  const WORLD_DATA = {
    macro: {
      source: 'gev', received_at: '2026-11-24T09:00:00+05:30',
      signals: [GOLD_SIGNAL], note: 'Feed note',
    },
    exposure: [
      { symbol: 'GOLD', kind: 'commodity', market_value: 1234567, unrealised: 1500, accounts: ['Vraj main'], positions: 2, holdings: 1 },
      { symbol: 'ZINC', kind: 'commodity', market_value: 500, unrealised: -200, accounts: ['Mummy'], positions: 1, holdings: 0 },
    ],
    links: [{ signal: GOLD_SIGNAL, exposed: [{ symbol: 'GOLD', market_value: 1234567, accounts: ['Vraj main'] }], covered: true }],
    uncovered_symbols: ['ZINC'],
    generated_at: '2026-11-24T09:05:00+05:30',
  };

  const findButton = (label) => Array.from(container.querySelectorAll('button'))
    .find((b) => b.textContent.trim() === label);

  const openWorld = async () => {
    await act(async () => {
      findButton('World').click();
      await Promise.resolve();
    });
  };

  beforeAll(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    get.mockImplementation((url) => {
      if (url === '/angel-trade/overview') {
        return Promise.resolve({ data: { portfolio: { accounts: [], totals: {} }, alerts: [], briefs: [], rules: {} } });
      }
      if (url === '/angel-trade/macro-compare') return Promise.resolve({ data: WORLD_DATA });
      return Promise.resolve({ data: {} });
    });
    post.mockResolvedValue({ data: {} });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    get.mockReset();
    post.mockReset();
  });

  test('World tab sits after Equity and fetches macro-compare only when opened', async () => {
    await act(async () => {
      root.render(<TradePortal />);
      await Promise.resolve();
    });
    const tabLabels = Array.from(container.querySelectorAll('.tp-tab')).map((b) => b.textContent.trim());
    expect(tabLabels.indexOf('World')).toBe(tabLabels.indexOf('Equity') + 1);
    expect(get).not.toHaveBeenCalledWith('/angel-trade/macro-compare', expect.anything());

    await openWorld();
    expect(get).toHaveBeenCalledWith('/angel-trade/macro-compare', { timeout: 20000 });

    // Signal card: severity stripe, badge, headline, metric, source link.
    const card = container.querySelector('.tp-world-card');
    expect(card.className).toContain('sev-high');
    expect(card.textContent).toContain('Gold rallies on rate-cut bets');
    expect(card.textContent).toContain('XAU +1.8% d/d');
    expect(card.textContent).toContain('gev');
    expect(card.querySelector('.tp-world-symbol').textContent).toBe('XAU');
    const link = card.querySelector('a[href="https://example.com/gold"]');
    expect(link).toBeTruthy();

    // Exposure table: INR values, coloured P&L, matched vs unmatched signals.
    const panel = container.querySelector('.tp-world-exposure');
    expect(panel.textContent).toContain('Your exposure vs world');
    expect(panel.textContent).toContain(inr(1234567));
    expect(panel.textContent).toContain('Vraj main');
    expect(panel.querySelectorAll('.tp-pos')).toHaveLength(1);
    expect(panel.querySelectorAll('.tp-neg')).toHaveLength(1);
    expect(panel.textContent).toContain('No world signal');
    expect(panel.textContent).toContain('ZINC');
  });

  test('null macro shows the friendly empty state and watch-run refetch', async () => {
    const nullMacro = { ...WORLD_DATA, macro: null, links: [], uncovered_symbols: ['GOLD', 'ZINC'] };
    get.mockImplementation((url) => {
      if (url === '/angel-trade/overview') {
        return Promise.resolve({ data: { portfolio: { accounts: [], totals: {} }, alerts: [], briefs: [], rules: {} } });
      }
      if (url === '/angel-trade/macro-compare') return Promise.resolve({ data: nullMacro });
      return Promise.resolve({ data: {} });
    });
    await act(async () => {
      root.render(<TradePortal />);
      await Promise.resolve();
    });
    await openWorld();

    expect(container.textContent).toContain('World feeds not fetched yet');
    expect(container.querySelector('.tp-world-card')).toBeNull();

    // After the watch cycle fills the feeds, the refetch shows signals.
    get.mockImplementation((url) => {
      if (url === '/angel-trade/overview') {
        return Promise.resolve({ data: { portfolio: { accounts: [], totals: {} }, alerts: [], briefs: [], rules: {} } });
      }
      if (url === '/angel-trade/macro-compare') return Promise.resolve({ data: WORLD_DATA });
      return Promise.resolve({ data: {} });
    });
    await act(async () => {
      findButton('Fetch world feeds now').click();
      await Promise.resolve();
    });
    expect(post).toHaveBeenCalledWith('/angel-trade/watch/run', {}, { timeout: 180000 });
    expect(get.mock.calls.filter(([url]) => url === '/angel-trade/macro-compare')).toHaveLength(2);
    expect(container.textContent).toContain('Gold rallies on rate-cut bets');
    expect(container.textContent).not.toContain('World feeds not fetched yet');
  });

  test('Refresh button refetches macro-compare', async () => {
    await act(async () => {
      root.render(<TradePortal />);
      await Promise.resolve();
    });
    await openWorld();
    await act(async () => {
      findButton('Refresh').click();
      await Promise.resolve();
    });
    expect(get.mock.calls.filter(([url]) => url === '/angel-trade/macro-compare')).toHaveLength(2);
  });
});

describe('historySeries (snapshot -> trend points)', () => {
  const snaps = [
    { fetched_at: '2026-11-24T10:00:00+05:30', summary: { day_pnl: 200, holdings_value: 5000 } },
    { fetched_at: '2026-11-24T09:00:00+05:30', summary: { day_pnl: -100, holdings_value: 4800 } },
    { fetched_at: 'garbage', summary: { day_pnl: 999 } },
    { fetched_at: '2026-11-24T11:00:00+05:30', summary: { day_pnl: 'abc' } },
    { fetched_at: '2026-11-24T12:00:00+05:30', summary: {} },
    { fetched_at: '2026-11-24T13:00:00+05:30', summary: { day_pnl: 0 } },
  ];

  test('sorts oldest first and keeps only usable rows', () => {
    const s = historySeries(snaps, 'day_pnl');
    expect(s.map((p) => p.v)).toEqual([-100, 200, 0]);
    expect(s[0].t).toBeLessThan(s[1].t);
  });

  test('zero values are kept (0 is a real P&L, not missing)', () => {
    expect(historySeries(snaps, 'day_pnl').some((p) => p.v === 0)).toBe(true);
  });

  test('other fields extract independently', () => {
    expect(historySeries(snaps, 'holdings_value').map((p) => p.v)).toEqual([4800, 5000]);
  });

  test('garbage input yields an empty series, never a crash', () => {
    expect(historySeries(null, 'day_pnl')).toEqual([]);
    expect(historySeries(undefined, 'day_pnl')).toEqual([]);
    expect(historySeries('nope', 'day_pnl')).toEqual([]);
    expect(historySeries([null, {}, { summary: null }], 'day_pnl')).toEqual([]);
  });

  test('same-cycle family snapshots are summed into one point', () => {
    const base = Date.parse('2026-11-24T10:00:00+05:30') / 1000;
    const cycle = [
      { account_id: 'a1', fetched_at: '2026-11-24T10:00:00+05:30', fetched_at_epoch: base, summary: { day_pnl: 200 } },
      { account_id: 'a2', fetched_at: '2026-11-24T10:00:10+05:30', fetched_at_epoch: base + 10, summary: { day_pnl: -50 } },
      { account_id: 'a1', fetched_at: '2026-11-24T10:30:00+05:30', fetched_at_epoch: base + 1800, summary: { day_pnl: 300 } },
    ];
    const s = historySeries(cycle, 'day_pnl');
    expect(s.map((p) => p.v)).toEqual([150, 300]);
  });
});

describe('sparklinePoints (pure SVG geometry, 100x28 viewBox)', () => {
  test('empty input renders nothing', () => {
    expect(sparklinePoints([])).toEqual({ points: '', min: null, max: null });
    expect(sparklinePoints(null)).toEqual({ points: '', min: null, max: null });
  });

  test('single point sits mid-canvas', () => {
    const { points, min, max } = sparklinePoints([42]);
    expect(points).toBe('50,14');
    expect(min).toBe(42);
    expect(max).toBe(42);
  });

  test('constant series is a flat midline', () => {
    expect(sparklinePoints([5, 5, 5]).points).toBe('0,14 50,14 100,14');
  });

  test('rising series starts bottom-left, ends top-right (SVG y is inverted)', () => {
    const { points, min, max } = sparklinePoints([0, 10]);
    expect(points).toBe('0,25 100,3');
    expect(min).toBe(0);
    expect(max).toBe(10);
  });

  test('non-finite values are filtered out', () => {
    const { points, min, max } = sparklinePoints([1, NaN, 'x', 3]);
    expect(points).toBe('0,25 100,3');
    expect(min).toBe(1);
    expect(max).toBe(3);
  });
});

describe('orderStatusClass / sideClass (history badges)', () => {
  test('completed and traded orders are green', () => {
    expect(orderStatusClass('complete')).toBe('complete');
    expect(orderStatusClass('COMPLETE')).toBe('complete');
    expect(orderStatusClass('traded')).toBe('complete');
  });
  test('rejected and cancelled are red', () => {
    expect(orderStatusClass('rejected')).toBe('rejected');
    expect(orderStatusClass('Cancelled after market order')).toBe('cancelled');
  });
  test('pending states are amber/open', () => {
    expect(orderStatusClass('open')).toBe('open');
    expect(orderStatusClass('open pending')).toBe('open');
    expect(orderStatusClass('trigger pending')).toBe('open');
    expect(orderStatusClass('validation pending')).toBe('open');
  });
  test('unknown or missing statuses fall back to neutral', () => {
    expect(orderStatusClass('')).toBe('other');
    expect(orderStatusClass(null)).toBe('other');
    expect(orderStatusClass('something new')).toBe('other');
  });
  test('side pill: BUY green, SELL red, anything else plain', () => {
    expect(sideClass('BUY')).toBe('buy');
    expect(sideClass('buy')).toBe('buy');
    expect(sideClass('SELL')).toBe('sell');
    expect(sideClass('')).toBe('');
    expect(sideClass(null)).toBe('');
    expect(sideClass('SHORT')).toBe('');
  });
});

describe('historyAccountOptions (filter dropdown)', () => {
  test('distinct {id,label} accounts across all row kinds, sorted by label', () => {
    expect(historyAccountOptions({
      snapshots: [{ account_id: 'a1', label: 'Vraj' }, { account_id: 'a2', label: 'Mummy' }],
      orders: [{ account_id: 'a1', account_label: 'Vraj' }],
      trades: [{ account_id: 'a3', account_label: 'Papa' }, { account_id: 'a2', account_label: 'Mummy' }],
    })).toEqual([
      { id: 'a2', label: 'Mummy' },
      { id: 'a3', label: 'Papa' },
      { id: 'a1', label: 'Vraj' },
    ]);
  });
  test('missing labels fall back to client_code then id', () => {
    expect(historyAccountOptions({
      orders: [{ account_id: 'a9', client_code: 'V627219' }],
      trades: [{ account_id: 'a8' }],
    })).toEqual([
      { id: 'a8', label: 'a8' },
      { id: 'a9', label: 'V627219' },
    ]);
  });
  test('rows without an account_id are ignored', () => {
    expect(historyAccountOptions({
      orders: [{ account_label: '  ' }, {}, { account_id: 42 }],
      trades: null,
    })).toEqual([]);
  });
  test('garbage input yields no options', () => {
    expect(historyAccountOptions(null)).toEqual([]);
    expect(historyAccountOptions(undefined)).toEqual([]);
    expect(historyAccountOptions({ orders: 'nope' })).toEqual([]);
  });
});

describe('History tab', () => {
  let container;
  let root;

  const HISTORY_DATA = {
    snapshots: [
      { account_id: 'acc-vraj', client_code: 'V12345', label: 'Vraj', fetched_at: '2026-11-24T09:15:00+05:30', summary: { net: 100000, day_pnl: -500, holdings_value: 4000 } },
      { account_id: 'acc-vraj', client_code: 'V12345', label: 'Vraj', fetched_at: '2026-11-24T15:15:00+05:30', summary: { net: 101000, day_pnl: 1000, holdings_value: 4200 } },
    ],
    orders: [{
      account_id: 'acc-vraj', account_label: 'Vraj', client_code: 'V12345', tradingsymbol: 'GOLDM26NOVFUT',
      transactiontype: 'BUY', quantity: 1, price: 65000, averageprice: 64950,
      status: 'complete', exchange: 'MCX', ordertime: '2026-11-24 10:00:00',
      updatetime: '2026-11-24 10:00:05', text: '',
    }],
    trades: [{
      account_id: 'acc-vraj', account_label: 'Vraj', tradingsymbol: 'GOLDM26NOVFUT', transactiontype: 'BUY',
      fillsize: 1, fillprice: 64950, exchange: 'MCX',
      filltime: '2026-11-24 10:00:05', orderid: '260124000001',
    }],
  };

  const findButton = (label) => Array.from(container.querySelectorAll('button'))
    .find((b) => b.textContent.trim() === label);

  const openHistory = async () => {
    await act(async () => {
      findButton('History').click();
      await Promise.resolve();
    });
  };

  beforeAll(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    get.mockImplementation((url) => {
      if (url === '/angel-trade/overview') {
        return Promise.resolve({ data: { portfolio: { accounts: [], totals: {} }, alerts: [], briefs: [], rules: {} } });
      }
      if (url === '/angel-trade/history') return Promise.resolve({ data: HISTORY_DATA });
      return Promise.resolve({ data: {} });
    });
    post.mockResolvedValue({ data: {} });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    get.mockReset();
    post.mockReset();
  });

  test('History tab sits after World and fetches /angel-trade/history only when opened', async () => {
    await act(async () => {
      root.render(<TradePortal />);
      await Promise.resolve();
    });
    const tabLabels = Array.from(container.querySelectorAll('.tp-tab')).map((b) => b.textContent.trim());
    expect(tabLabels.indexOf('History')).toBe(tabLabels.indexOf('World') + 1);
    expect(get.mock.calls.filter(([url]) => url === '/angel-trade/history')).toHaveLength(0);

    await openHistory();
    expect(get.mock.calls.filter(([url]) => url === '/angel-trade/history')).toHaveLength(1);
    // Sparklines render as pure SVG polylines (no chart library).
    expect(container.querySelectorAll('svg.tp-spark-svg polyline').length).toBe(2);
    expect(container.textContent).toContain('GOLDM26NOVFUT');
    expect(container.textContent).toContain('260124000001');
  });

  test('account filter refetches with ?account_id= and keeps other accounts selectable', async () => {
    await act(async () => {
      root.render(<TradePortal />);
      await Promise.resolve();
    });
    await openHistory();
    const select = container.querySelector('.tp-history-filter select');
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['', 'acc-vraj']);
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['All accounts', 'Vraj']);

    get.mockImplementation((url, opts) => {
      if (url === '/angel-trade/history') {
        expect(opts?.params).toEqual({ account_id: 'acc-vraj' });
        // Filtered response carries only Vraj's rows.
        return Promise.resolve({ data: { ...HISTORY_DATA } });
      }
      return Promise.resolve({ data: {} });
    });
    await act(async () => {
      select.value = 'acc-vraj';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
    expect(get.mock.calls.filter(([url]) => url === '/angel-trade/history')).toHaveLength(2);
  });

  test('history fetch failure shows a retryable error banner, not a crash', async () => {
    get.mockImplementation((url) => {
      if (url === '/angel-trade/overview') {
        return Promise.resolve({ data: { portfolio: { accounts: [], totals: {} }, alerts: [], briefs: [], rules: {} } });
      }
      if (url === '/angel-trade/history') return Promise.reject(new Error('History feed down'));
      return Promise.resolve({ data: {} });
    });
    await act(async () => {
      root.render(<TradePortal />);
      await Promise.resolve();
    });
    await openHistory();
    expect(container.textContent).toContain('History feed down');
    expect(findButton('Retry')).toBeTruthy();

    get.mockImplementation((url) => {
      if (url === '/angel-trade/history') return Promise.resolve({ data: HISTORY_DATA });
      return Promise.resolve({ data: {} });
    });
    await act(async () => {
      findButton('Retry').click();
      await Promise.resolve();
    });
    expect(container.textContent).not.toContain('History feed down');
    expect(container.querySelectorAll('svg.tp-spark-svg polyline').length).toBe(2);
  });

  test('empty history renders graceful empty states', async () => {
    get.mockImplementation((url) => {
      if (url === '/angel-trade/overview') {
        return Promise.resolve({ data: { portfolio: { accounts: [], totals: {} }, alerts: [], briefs: [], rules: {} } });
      }
      if (url === '/angel-trade/history') return Promise.resolve({ data: { snapshots: [], orders: [], trades: [] } });
      return Promise.resolve({ data: {} });
    });
    await act(async () => {
      root.render(<TradePortal />);
      await Promise.resolve();
    });
    await openHistory();
    expect(container.textContent).toContain('No orders recorded yet.');
    expect(container.textContent).toContain('No fills recorded yet.');
    expect(container.textContent).toContain('Not enough snapshots yet.');
  });
});
