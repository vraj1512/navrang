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

import {
  inr, pnlClass, isMcx, marketStatus, istParts, formatChatError,
  sanitizeChatHistory, loginHealth, severityClass, collectInstruments, latestBrief,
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