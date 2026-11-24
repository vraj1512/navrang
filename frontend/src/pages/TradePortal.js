import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Bot, CheckCircle2, Eye, EyeOff, Plus,
  RefreshCw, Send, Trash2, X,
} from 'lucide-react';
import { del, get, patch, post, put } from '../utils/api';
import './TradePortal.css';

// Navrang Trade — standalone family trading portal (/trade).
// Full-screen dark terminal, NO ERP chrome. Admin-only, read-only against
// the broker: nothing here can place, modify or cancel an order.
// Data: GET /angel-trade/overview (cards carry snapshot.summary; full
// holdings/positions come lazily from GET /angel-one/accounts/{id}).

export const inr = (value, digits = 0) => {
  const n = Number(value);
  if (value === null || value === undefined || Number.isNaN(n)) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR',
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(n);
};

export const pnlClass = (value) => {
  const n = Number(value) || 0;
  if (n > 0) return 'tp-pos';
  if (n < 0) return 'tp-neg';
  return 'tp-flat';
};

// Commodity detection: MCX exchange wins outright; otherwise recognise the
// base metal / energy / bullion roots in the symbol (e.g. GOLDM26NOVFUT).
export const MCX_SYMBOL_RE = /^(GOLD|SILVER|CRUDEOIL|NATURALGAS|COPPER|ZINC|ALUMINIUM|LEAD|NICKEL)/i;

export const isMcx = (symbol, exchange) => {
  if (String(exchange || '').toUpperCase() === 'MCX') return true;
  return MCX_SYMBOL_RE.test(String(symbol || '').trim());
};

// Live IST clock parts, computed via Intl so the host timezone never matters.
export const istParts = (now = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', hourCycle: 'h23',
    weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(now);
  const pick = (type) => parts.find((p) => p.type === type)?.value || '';
  return {
    weekday: pick('weekday'),
    hour: Number(pick('hour')), minute: Number(pick('minute')), second: Number(pick('second')),
    clock: `${pick('hour')}:${pick('minute')}:${pick('second')}`,
  };
};

// Market status for the top-bar chips. Equity 09:15–15:30, MCX 09:00–23:30,
// Mon–Fri only (exchange holidays are not modelled).
export const marketStatus = (now = new Date()) => {
  const { weekday, hour, minute } = istParts(now);
  const weekend = weekday === 'Sat' || weekday === 'Sun';
  const mins = hour * 60 + minute;
  const session = (openMin, closeMin) => {
    if (weekend) return { open: false, reason: 'weekend' };
    return { open: mins >= openMin && mins < closeMin, reason: 'weekday' };
  };
  return {
    equity: session(9 * 60 + 15, 15 * 60 + 30),
    mcx: session(9 * 60, 23 * 60 + 30),
  };
};

// The AI endpoint reports provider failures as 400/502 with a plain detail
// string. Surface something actionable instead of a raw axios message.
export const formatChatError = (err) => {
  const status = err?.response?.status;
  const detail = err?.response?.data?.detail;
  if (status === 502 || status === 503) {
    return 'The AI manager is unreachable right now (provider error). Your portfolio data is unaffected — try again shortly.';
  }
  if (typeof detail === 'string' && detail.trim()) return detail.trim();
  const sanitized = err?.sanitizedMessage;
  if (typeof sanitized === 'string' && sanitized.trim()) return sanitized.trim();
  return 'Could not reach the AI manager. Please try again.';
};

// Backend chat contract: 1–24 messages, roles user|assistant, non-empty,
// each ≤4000 chars. Keep the newest 24 valid turns, oldest first.
export const sanitizeChatHistory = (messages) => (messages || [])
  .filter((m) => m && (m.role === 'user' || m.role === 'assistant')
    && typeof m.content === 'string' && m.content.trim())
  .slice(-24)
  .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));

// Overview card -> login health pill.
export const loginHealth = (account) => {
  if (!account || !account.enabled) return { tone: 'idle', label: 'Paused' };
  if (account.last_login_status === 'ok') return { tone: 'ok', label: 'Connected' };
  if (account.last_login_status === 'error') return { tone: 'err', label: 'Login error' };
  return { tone: 'idle', label: 'Not logged in yet' };
};

export const severityClass = (severity) => {
  const s = String(severity || '').toLowerCase();
  if (s === 'high' || s === 'critical') return 'sev-high';
  if (s === 'medium' || s === 'warning') return 'sev-medium';
  return 'sev-info';
};

// Flatten per-account snapshots into instrument rows tagged with the owner.
export const collectInstruments = (details, kind) => {
  const rows = [];
  Object.entries(details || {}).forEach(([id, detail]) => {
    const account = detail?.account || {};
    const list = detail?.snapshot?.[kind] || [];
    list.forEach((row) => {
      if (kind === 'positions' && Number(row.netqty) === 0) return;
      rows.push({
        ...row,
        accountId: id,
        accountLabel: account.label || account.client_code || id,
        clientCode: account.client_code || '',
      });
    });
  });
  return rows;
};

// Match an exposure symbol to the world signal that covers it (macro-compare
// links carry the backend's own symbol mapping; never re-derive it here).
export const signalForSymbol = (symbol, links) => {
  const link = (links || []).find((l) => l && l.signal
    && (l.exposed || []).some((e) => e && e.symbol === symbol));
  return link ? link.signal : null;
};

export const latestBrief = (briefs, kind) => {
  const list = (briefs || []).filter((b) => b && b.kind === kind && b.generated_at);
  if (!list.length) return null;
  return list.reduce((best, b) => (String(b.generated_at) > String(best.generated_at) ? b : best));
};

const fmtTime = (iso) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }); } catch { return String(iso); }
};

const EMPTY_FORM = { label: '', client_code: '', api_key: '', pin: '', totp_secret: '' };

const TABS = [
  ['overview', 'Overview'],
  ['commodities', 'Commodities'],
  ['equity', 'Equity'],
  ['world', 'World'],
  ['alerts', 'Alerts'],
  ['ai', 'AI Manager'],
  ['settings', 'Settings'],
];

const SUGGESTED_PROMPTS = [
  'Where are we losing money?',
  'Is any account low on margin?',
  'Summarise MCX exposure',
  'Which holdings should we watch today?',
];

const RULE_FIELDS = [
  ['day_loss_limit', 'Day loss limit (₹)', 'number'],
  ['day_profit_target', 'Day profit target (₹)', 'number'],
  ['low_cash_below', 'Low cash below (₹)', 'number'],
  ['margin_used_above', 'Margin used above (%)', 'number'],
  ['holding_drop_percent', 'Holding drop (%)', 'number'],
  ['cooldown_hours', 'Alert cooldown (hours)', 'number'],
];
const RULE_TOGGLES = [
  ['login_failed', 'Alert on login failures'],
  ['order_rejected', 'Alert on rejected orders'],
  ['ai_watch', 'AI watch suggestions'],
];

const Metric = ({ label, value, valueClass = '' }) => (
  <div className="tp-metric">
    <div className="tp-metric-label">{label}</div>
    <div className={`tp-metric-value tp-num ${valueClass}`}>{value}</div>
  </div>
);

const HealthPill = ({ account }) => {
  const h = loginHealth(account);
  return (
    <span className={`tp-pill ${h.tone}`}>
      {h.tone === 'ok' ? <CheckCircle2 size={12} /> : h.tone === 'err' ? <AlertTriangle size={12} /> : null}
      {h.label}
    </span>
  );
};

const Table = ({ rows, cols, empty = 'Nothing here yet.' }) => {
  if (!rows || !rows.length) return <div className="tp-empty">{empty}</div>;
  return (
    <div className="tp-table-wrap">
      <table className="tp-table">
        <thead><tr>{cols.map(([label]) => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>{cols.map(([label, render]) => <td key={label} className="tp-num">{render(row)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default function TradePortal() {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('overview');
  const [now, setNow] = useState(() => new Date());
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [watchBusy, setWatchBusy] = useState(false);
  const [busyId, setBusyId] = useState('');

  // Lazy per-account detail cache for the Commodities/Equity tables.
  const [details, setDetails] = useState({});
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');

  // World tab — macro signals vs the family commodity book, fetched lazily.
  const [worldData, setWorldData] = useState(null);
  const [worldLoading, setWorldLoading] = useState(false);
  const [worldError, setWorldError] = useState('');
  const worldFetchedRef = useRef(false);

  // AI manager state — chat history lives in component state only.
  const [messages, setMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [briefBusy, setBriefBusy] = useState('');
  const chatLogRef = useRef(null);

  // Settings state.
  const [rulesForm, setRulesForm] = useState(null);
  const [rulesSaving, setRulesSaving] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [showPin, setShowPin] = useState(false);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const res = await get('/angel-trade/overview', { timeout: 20000 });
      setOverview(res.data);
      setError('');
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Could not load the trade overview');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Live IST clock + 60s silent overview refresh.
  useEffect(() => {
    const clock = setInterval(() => setNow(new Date()), 1000);
    const poll = setInterval(() => load({ silent: true }), 60000);
    return () => { clearInterval(clock); clearInterval(poll); };
  }, [load]);

  const cards = overview?.portfolio?.accounts || [];
  const totals = overview?.portfolio?.totals || {};
  const alerts = overview?.alerts || [];
  const briefs = overview?.briefs || [];
  const rules = overview?.rules || {};

  const loadDetails = useCallback(async (accountCards) => {
    const ids = accountCards.filter((c) => c.account?.enabled).map((c) => c.account.id);
    if (!ids.length) return;
    setDetailsLoading(true);
    setDetailsError('');
    const results = await Promise.allSettled(ids.map((id) => get(`/angel-one/accounts/${id}`, { timeout: 20000 })));
    const next = {};
    const failed = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') next[ids[i]] = r.value.data;
      else failed.push(accountCards.find((c) => c.account.id === ids[i])?.account?.client_code || ids[i]);
    });
    setDetails(next);
    if (failed.length) setDetailsError(`Could not load details for: ${failed.join(', ')}`);
    setDetailsLoading(false);
  }, []);

  // Fetch instrument detail lazily the first time an instruments tab opens.
  useEffect(() => {
    if ((tab === 'commodities' || tab === 'equity') && cards.length && !Object.keys(details).length && !detailsLoading) {
      loadDetails(cards);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, cards.length]);

  const loadWorld = useCallback(async () => {
    setWorldLoading(true);
    setWorldError('');
    try {
      const res = await get('/angel-trade/macro-compare', { timeout: 20000 });
      setWorldData(res.data);
    } catch (err) {
      setWorldError(err.sanitizedMessage || err.message || 'Could not load world signals');
    } finally {
      setWorldLoading(false);
    }
  }, []);

  // Fetch world signals the first time the World tab opens.
  useEffect(() => {
    if (tab === 'world' && !worldFetchedRef.current) {
      worldFetchedRef.current = true;
      loadWorld();
    }
  }, [tab, loadWorld]);

  useEffect(() => {
    if (tab === 'settings' && overview && !rulesForm) setRulesForm({ ...rules });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, overview]);

  useEffect(() => {
    if (chatLogRef.current) chatLogRef.current.scrollTop = chatLogRef.current.scrollHeight;
  }, [messages, chatBusy]);

  const refreshAll = async () => {
    setRefreshingAll(true);
    setError(''); setNotice('');
    try {
      const res = await post('/angel-one/refresh-all', {}, { timeout: 120000 });
      const results = res.data.accounts || [];
      const failed = results.filter((r) => !r.ok);
      setNotice(failed.length
        ? `Refreshed ${results.length - failed.length}/${results.length} accounts. Failed: ${failed.map((f) => f.client_code).join(', ')}`
        : `All ${results.length} account(s) refreshed.`);
      await load({ silent: true });
      if (Object.keys(details).length) await loadDetails(cards);
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Refresh failed');
    } finally {
      setRefreshingAll(false);
    }
  };

  const refreshOne = async (id) => {
    setBusyId(id);
    setError('');
    try {
      await post(`/angel-one/accounts/${id}/refresh`, {}, { timeout: 60000 });
      await load({ silent: true });
      if (details[id]) {
        const res = await get(`/angel-one/accounts/${id}`, { timeout: 20000 });
        setDetails((d) => ({ ...d, [id]: res.data }));
      }
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Refresh failed');
    } finally {
      setBusyId('');
    }
  };

  const runWatch = async () => {
    setWatchBusy(true);
    setError(''); setNotice('');
    try {
      await post('/angel-trade/watch/run', {}, { timeout: 180000 });
      setNotice('Watch cycle complete — accounts refreshed, alerts swept, AI checked.');
      await load({ silent: true });
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Watch cycle failed');
    } finally {
      setWatchBusy(false);
    }
  };

  // Empty-state action: run the watch cycle (which fills the macro feeds),
  // then pull the comparison again.
  const fetchWorldNow = async () => {
    await runWatch();
    await loadWorld();
  };

  const sendChat = async (text) => {
    const content = String(text || '').trim();
    if (!content || chatBusy) return;
    const history = sanitizeChatHistory([...messages, { role: 'user', content }]);
    setMessages((m) => [...m, { role: 'user', content }]);
    setChatInput('');
    setChatBusy(true);
    try {
      const res = await post('/angel-trade/ai/chat', { messages: history }, { timeout: 90000 });
      setMessages((m) => [...m, {
        role: 'assistant',
        content: res.data.reply || '(empty reply)',
        contextAt: res.data.context_at,
        accountsInContext: res.data.accounts_in_context,
      }]);
    } catch (err) {
      setMessages((m) => [...m, { role: 'error', content: formatChatError(err) }]);
    } finally {
      setChatBusy(false);
    }
  };

  const generateBrief = async (kind) => {
    setBriefBusy(kind);
    setError('');
    try {
      await post('/angel-trade/ai/brief', { kind }, { timeout: 90000 });
      await load({ silent: true });
    } catch (err) {
      setError(formatChatError(err));
    } finally {
      setBriefBusy('');
    }
  };

  const saveRules = async (e) => {
    e.preventDefault();
    setRulesSaving(true);
    setError(''); setNotice('');
    try {
      const payload = {};
      RULE_FIELDS.forEach(([key]) => {
        const v = rulesForm?.[key];
        if (v !== '' && v !== null && v !== undefined && !Number.isNaN(Number(v))) payload[key] = Number(v);
      });
      RULE_TOGGLES.forEach(([key]) => { payload[key] = !!rulesForm?.[key]; });
      await put('/angel-trade/rules', payload);
      setNotice('Alert rules saved.');
      await load({ silent: true });
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Could not save rules');
    } finally {
      setRulesSaving(false);
    }
  };

  const addAccount = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(''); setNotice('');
    try {
      const res = await post('/angel-one/accounts', form, { timeout: 60000 });
      const test = res.data.login_test;
      if (test && test.ok) {
        setNotice(`Account ${res.data.client_code} added and login verified ✓`);
      } else {
        setError(`Account saved, but login test failed: ${test ? test.error : 'unknown error'}. Fix the PIN/API key/TOTP by removing and re-adding the account, then Refresh.`);
      }
      setShowAdd(false);
      setForm(EMPTY_FORM);
      await load({ silent: true });
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Could not add account');
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (account) => {
    setBusyId(account.id);
    try {
      await patch(`/angel-one/accounts/${account.id}`, { enabled: !account.enabled });
      await load({ silent: true });
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Update failed');
    } finally {
      setBusyId('');
    }
  };

  const removeAccount = async (account) => {
    // Native confirm is the repo-wide pattern for destructive actions.
    if (!window.confirm(`Remove Angel One account ${account.client_code} (${account.label})? Stored credentials and snapshots are deleted.`)) return;
    setBusyId(account.id);
    try {
      await del(`/angel-one/accounts/${account.id}`);
      setDetails((d) => { const n = { ...d }; delete n[account.id]; return n; });
      await load({ silent: true });
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Delete failed');
    } finally {
      setBusyId('');
    }
  };

  const markets = marketStatus(now);
  const clock = istParts(now);

  const allHoldings = collectInstruments(details, 'holdings');
  const allPositions = collectInstruments(details, 'positions');
  const mcxHoldings = allHoldings.filter((h) => isMcx(h.tradingsymbol, h.exchange));
  const mcxPositions = allPositions.filter((p) => isMcx(p.tradingsymbol, p.exchange));
  const eqHoldings = allHoldings.filter((h) => !isMcx(h.tradingsymbol, h.exchange));
  const eqPositions = allPositions.filter((p) => !isMcx(p.tradingsymbol, p.exchange));

  const holdingCols = [
    ['Account', (h) => h.accountLabel],
    ['Symbol', (h) => h.tradingsymbol],
    ['Exch', (h) => h.exchange || '—'],
    ['Qty', (h) => h.quantity],
    ['Avg', (h) => inr(h.averageprice, 2)],
    ['LTP', (h) => inr(h.ltp, 2)],
    ['P&L', (h) => <span className={pnlClass(h.profitandloss)}>{inr(h.profitandloss)}</span>],
  ];
  const positionCols = [
    ['Account', (p) => p.accountLabel],
    ['Symbol', (p) => p.tradingsymbol],
    ['Exch', (p) => p.exchange || '—'],
    ['Net qty', (p) => p.netqty],
    ['Buy avg', (p) => inr(p.buyavgprice, 2)],
    ['Sell avg', (p) => inr(p.sellavgprice, 2)],
    ['Unrealised', (p) => <span className={pnlClass(p.unrealised)}>{inr(p.unrealised)}</span>],
    ['Realised', (p) => <span className={pnlClass(p.realised)}>{inr(p.realised)}</span>],
  ];

  const worldCols = [
    ['Symbol', (r) => <>{r.symbol} <span className="tp-world-kind">{r.kind === 'equity' ? 'share' : r.kind}</span></>],
    ['Market value', (r) => inr(r.market_value)],
    ['Unrealised', (r) => <span className={pnlClass(r.unrealised)}>{inr(r.unrealised)}</span>],
    ['Accounts', (r) => (r.accounts || []).join(', ') || '—'],
    ['World signal', (r) => {
      const sig = signalForSymbol(r.symbol, worldData?.links);
      return sig ? sig.headline : <span className="tp-world-nosignal">No world signal</span>;
    }],
  ];

  const accountCards = (withActions) => (
    <div className="tp-cards">
      {cards.map(({ account, snapshot }) => {
        const s = snapshot?.summary || {};
        return (
          <div key={account.id} className="tp-card">
            <div className="tp-card-head">
              <div>
                <div className="tp-card-title">{account.label}</div>
                <div className="tp-card-sub tp-num">{account.client_code}</div>
              </div>
              <HealthPill account={account} />
            </div>
            {account.last_error && account.last_login_status === 'error' && (
              <div className="tp-banner error" style={{ marginTop: 8, marginBottom: 0 }}>{account.last_error}</div>
            )}
            <div className="tp-kv tp-num">
              <div><span>Net:</span> <b>{inr(s.net)}</b></div>
              <div><span>Cash:</span> <b>{inr(s.available_cash)}</b></div>
              <div><span>Day P&L:</span> <b className={pnlClass(s.day_pnl)}>{inr(s.day_pnl)}</b></div>
              <div><span>Holdings:</span> <b>{inr(s.holdings_value)}</b></div>
              <div><span>Holdings P&L:</span> <b className={pnlClass(s.holdings_pnl)}>{inr(s.holdings_pnl)}</b></div>
              <div><span>Margin used:</span> <b>{inr(s.used_margin)}</b></div>
              <div><span>Positions:</span> <b>{s.positions_count ?? 0}</b></div>
              <div><span>Open orders:</span> <b>{s.open_orders_count ?? 0}</b></div>
            </div>
            {snapshot?.fetched_at && (
              <div className="tp-card-sub" style={{ marginTop: 8 }}>Updated {fmtTime(snapshot.fetched_at)} IST</div>
            )}
            {withActions && (
              <div className="tp-card-actions">
                <button className="tp-btn small" onClick={() => refreshOne(account.id)} disabled={busyId === account.id}>
                  <RefreshCw size={12} className={busyId === account.id ? 'tp-spin' : ''} /> Refresh
                </button>
                <button className="tp-btn small" onClick={() => toggleEnabled(account)} disabled={busyId === account.id}>
                  {account.enabled ? 'Pause' : 'Resume'}
                </button>
                <button className="tp-btn small danger" onClick={() => removeAccount(account)} disabled={busyId === account.id}>
                  <Trash2 size={12} /> Remove
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  const instrumentsView = (holdings, positions, label) => (
    <>
      {detailsError && <div className="tp-banner error"><AlertTriangle size={15} /> {detailsError}</div>}
      <div className="tp-panel" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--tp-dim)' }}>
          {detailsLoading ? 'Loading account snapshots…' : `${label} across ${Object.keys(details).length} account(s). Read-only — orders can never be placed from here.`}
        </span>
        <button className="tp-btn small" style={{ marginLeft: 'auto' }} onClick={() => loadDetails(cards)} disabled={detailsLoading || !cards.length}>
          <RefreshCw size={12} className={detailsLoading ? 'tp-spin' : ''} /> Reload details
        </button>
      </div>
      <div className="tp-panel">
        <h3>Positions ({positions.length} open)</h3>
        <Table rows={positions} cols={positionCols} empty={detailsLoading ? 'Loading…' : `No open ${label.toLowerCase()} positions.`} />
      </div>
      <div className="tp-panel">
        <h3>Holdings ({holdings.length})</h3>
        <Table rows={holdings} cols={holdingCols} empty={detailsLoading ? 'Loading…' : `No ${label.toLowerCase()} holdings.`} />
      </div>
    </>
  );

  const morning = latestBrief(briefs, 'morning');
  const closing = latestBrief(briefs, 'closing');

  return (
    <div className="trade-portal">
      <header className="tp-topbar">
        <div className="tp-brand">Navrang Trade <small>— Family Desk</small></div>
        <span className="tp-clock tp-num">{clock.clock} IST</span>
        <span className={`tp-chip ${markets.equity.open ? 'open' : 'closed'} ${markets.equity.reason === 'weekend' ? 'weekend' : ''}`}>
          <span className="tp-dot" /> Equity {markets.equity.open ? 'OPEN' : markets.equity.reason === 'weekend' ? 'WEEKEND' : 'CLOSED'}
        </span>
        <span className={`tp-chip ${markets.mcx.open ? 'open' : 'closed'} ${markets.mcx.reason === 'weekend' ? 'weekend' : ''}`}>
          <span className="tp-dot" /> MCX {markets.mcx.open ? 'OPEN' : markets.mcx.reason === 'weekend' ? 'WEEKEND' : 'CLOSED'}
        </span>
        <div className="tp-top-actions">
          <button className="tp-btn" onClick={refreshAll} disabled={refreshingAll || !cards.length}>
            <RefreshCw size={13} className={refreshingAll ? 'tp-spin' : ''} />
            {refreshingAll ? 'Refreshing…' : 'Refresh all'}
          </button>
          <Link className="tp-link" to="/"><ArrowLeft size={12} style={{ verticalAlign: '-2px' }} /> Back to ERP</Link>
        </div>
      </header>

      <nav className="tp-tabs">
        {TABS.map(([key, label]) => (
          <button key={key} className={`tp-tab ${tab === key ? 'active' : ''}`} onClick={() => setTab(key)}>
            {label}
            {key === 'alerts' && alerts.length > 0 && <span className="tp-count">{alerts.length}</span>}
          </button>
        ))}
      </nav>

      <main className="tp-body">
        {error && (
          <div className="tp-banner error">
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} /> <span>{error}</span>
            <button className="tp-btn small" style={{ marginLeft: 'auto' }} onClick={() => setError('')}><X size={12} /></button>
          </div>
        )}
        {notice && (
          <div className="tp-banner notice">
            <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 2 }} /> <span>{notice}</span>
            <button className="tp-btn small" style={{ marginLeft: 'auto' }} onClick={() => setNotice('')}><X size={12} /></button>
          </div>
        )}

        {loading && !overview ? (
          <div className="tp-empty">Loading family desk…</div>
        ) : (
          <>
            {tab === 'overview' && (
              <>
                <div className="tp-totals">
                  <Metric label="Family net" value={inr(totals.net)} />
                  <Metric label="Available cash" value={inr(totals.available_cash)} />
                  <Metric label="Day P&L" value={inr(totals.day_pnl)} valueClass={pnlClass(totals.day_pnl)} />
                  <Metric label="Holdings value" value={inr(totals.holdings_value)} />
                  <Metric label="Holdings P&L" value={inr(totals.holdings_pnl)} valueClass={pnlClass(totals.holdings_pnl)} />
                </div>
                {!cards.length ? (
                  <div className="tp-panel" style={{ textAlign: 'center', padding: 32 }}>
                    <p style={{ fontWeight: 700 }}>No Angel One accounts yet</p>
                    <p style={{ color: 'var(--tp-dim)', fontSize: 13 }}>
                      Add each family account (client code, 4-digit PIN, TOTP secret, SmartAPI key) in Settings.
                    </p>
                    <button className="tp-btn primary" onClick={() => { setTab('settings'); setShowAdd(true); }}>
                      <Plus size={14} /> Add your first account
                    </button>
                  </div>
                ) : accountCards(false)}
                {alerts.length > 0 && (
                  <div className="tp-panel" style={{ marginTop: 12 }}>
                    <h3>Latest alerts</h3>
                    {alerts.slice(0, 3).map((a) => (
                      <div key={a._id} className={`tp-alert ${severityClass(a.severity)}`}>
                        <div>
                          <div className="tp-alert-title">{a.title}</div>
                          <div className="tp-alert-meta">{a.account_label || a.client_code} · {fmtTime(a.created_at)}</div>
                        </div>
                      </div>
                    ))}
                    <button className="tp-btn small" onClick={() => setTab('alerts')}>View all {alerts.length} alerts</button>
                  </div>
                )}
              </>
            )}

            {tab === 'commodities' && instrumentsView(mcxHoldings, mcxPositions, 'MCX commodities')}
            {tab === 'equity' && instrumentsView(eqHoldings, eqPositions, 'Equity')}

            {tab === 'world' && (
              <>
                <div className="tp-panel" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, color: 'var(--tp-dim)' }}>
                    {worldLoading ? 'Loading world signals…' : 'World signals vs the family book: MCX commodities and shares. Read-only.'}
                  </span>
                  <button className="tp-btn small" style={{ marginLeft: 'auto' }} onClick={loadWorld} disabled={worldLoading}>
                    <RefreshCw size={12} className={worldLoading ? 'tp-spin' : ''} /> Refresh
                  </button>
                </div>
                {worldError && <div className="tp-banner error"><AlertTriangle size={15} /> {worldError}</div>}
                {worldData && !worldData.macro && (
                  <div className="tp-panel tp-world-empty">
                    <p>World feeds not fetched yet — the watch cycle fills this every 30 minutes</p>
                    <button className="tp-btn primary" onClick={fetchWorldNow} disabled={watchBusy || worldLoading}>
                      <RefreshCw size={13} className={watchBusy ? 'tp-spin' : ''} />
                      {watchBusy ? 'Running watch cycle…' : 'Fetch world feeds now'}
                    </button>
                  </div>
                )}
                {worldData?.macro && (
                  <div className="tp-panel">
                    <h3>World signals ({(worldData.macro.signals || []).length})</h3>
                    {!(worldData.macro.signals || []).length && <div className="tp-empty">No world signals in the latest feed.</div>}
                    <div className="tp-world-grid">
                      {(worldData.macro.signals || []).map((sig, i) => (
                        <div key={i} className={`tp-world-card ${severityClass(sig.severity)}`}>
                          <div className="tp-world-head">
                            <span className="tp-world-symbol">{sig.symbol}</span>
                            {sig.kind && <span className="tp-world-kind">{sig.kind}</span>}
                          </div>
                          <div className="tp-world-headline">{sig.headline}</div>
                          {sig.metric && <div className="tp-world-metric tp-num">{sig.metric}</div>}
                          <div className="tp-world-meta">
                            {worldData.macro.source} · {fmtTime(worldData.macro.received_at)} IST
                            {sig.url && <> · <a className="tp-link" href={sig.url} target="_blank" rel="noreferrer">Source</a></>}
                          </div>
                        </div>
                      ))}
                    </div>
                    {worldData.macro.note && <div className="tp-world-note">{worldData.macro.note}</div>}
                  </div>
                )}
                {worldData && (
                  <div className="tp-panel tp-world-exposure">
                    <h3>Your exposure vs world</h3>
                    <Table rows={worldData.exposure || []} cols={worldCols} empty="No holdings or open positions right now." />
                    {(worldData.uncovered_symbols || []).length > 0 && (
                      <div className="tp-world-note">No world signal coverage for: {worldData.uncovered_symbols.join(', ')}</div>
                    )}
                    {worldData.generated_at && (
                      <div className="tp-world-note">Generated {fmtTime(worldData.generated_at)} IST</div>
                    )}
                  </div>
                )}
                {worldLoading && !worldData && <div className="tp-empty">Loading world signals…</div>}
              </>
            )}

            {tab === 'alerts' && (
              <div className="tp-panel">
                <h3>Alert feed ({alerts.length})</h3>
                {!alerts.length && <div className="tp-empty">No alerts. Thresholds are configured in Settings.</div>}
                {alerts.map((a) => (
                  <div key={a._id} className={`tp-alert ${severityClass(a.severity)}`}>
                    <div style={{ flex: 1 }}>
                      <div className="tp-alert-title">{a.title}</div>
                      <div className="tp-alert-body">{a.body}</div>
                      <div className="tp-alert-meta">
                        {String(a.severity || 'info').toUpperCase()} · {a.account_label || a.client_code || 'family'} · {fmtTime(a.created_at)} IST
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === 'ai' && (
              <>
                <div className="tp-briefs">
                  {[['morning', morning, 'Morning brief'], ['closing', closing, 'Closing brief']].map(([kind, brief, title]) => (
                    <div key={kind} className="tp-panel" style={{ marginBottom: 0 }}>
                      <h3>{title}</h3>
                      {brief ? (
                        <>
                          <div className="tp-brief-text">{brief.brief}</div>
                          <div className="tp-alert-meta">Generated {fmtTime(brief.generated_at)} IST</div>
                        </>
                      ) : <div className="tp-empty">No {kind} brief yet.</div>}
                      <button className="tp-btn small" style={{ marginTop: 8 }} onClick={() => generateBrief(kind)} disabled={!!briefBusy}>
                        <Bot size={12} className={briefBusy === kind ? 'tp-spin' : ''} />
                        {briefBusy === kind ? 'Generating…' : `Generate ${kind} brief`}
                      </button>
                    </div>
                  ))}
                </div>
                <div className="tp-panel">
                  <h3>AI Manager · advisory only, read-only</h3>
                  <div className="tp-chat">
                    <div className="tp-chat-log" ref={chatLogRef}>
                      {!messages.length && (
                        <div className="tp-empty">
                          Ask about the family portfolio — the AI sees live funds, holdings, positions and alerts for every account.
                        </div>
                      )}
                      {messages.map((m, i) => (
                        <div key={i} className={`tp-msg ${m.role}`}>
                          {m.content}
                          {m.role === 'assistant' && m.contextAt && (
                            <div className="tp-msg-meta">Context: {m.accountsInContext} account(s) · {fmtTime(m.contextAt)} IST</div>
                          )}
                        </div>
                      ))}
                      {chatBusy && <div className="tp-msg assistant" style={{ color: 'var(--tp-dim)' }}>Thinking…</div>}
                    </div>
                    <div className="tp-suggestions">
                      {SUGGESTED_PROMPTS.map((p) => (
                        <button key={p} className="tp-suggest" onClick={() => sendChat(p)} disabled={chatBusy}>{p}</button>
                      ))}
                    </div>
                    <form className="tp-chat-form" onSubmit={(e) => { e.preventDefault(); sendChat(chatInput); }}>
                      <input className="tp-input" value={chatInput} onChange={(e) => setChatInput(e.target.value)}
                        placeholder="Ask the AI manager…" maxLength={4000} disabled={chatBusy} />
                      <button className="tp-btn primary" type="submit" disabled={chatBusy || !chatInput.trim()}>
                        <Send size={13} /> Send
                      </button>
                    </form>
                  </div>
                </div>
                <div className="tp-panel" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, color: 'var(--tp-dim)' }}>
                    Run the full watch cycle now: refresh every account, sweep alert rules, AI suggestion if anything fired.
                  </span>
                  <button className="tp-btn" style={{ marginLeft: 'auto' }} onClick={runWatch} disabled={watchBusy}>
                    <RefreshCw size={13} className={watchBusy ? 'tp-spin' : ''} />
                    {watchBusy ? 'Running watch cycle…' : 'Run watch cycle'}
                  </button>
                </div>
              </>
            )}

            {tab === 'settings' && (
              <>
                <form className="tp-panel" onSubmit={saveRules}>
                  <h3>Alert rules</h3>
                  <div className="tp-rules-grid">
                    {RULE_FIELDS.map(([key, label]) => (
                      <label key={key}>
                        <span className="tp-label">{label}</span>
                        <input className="tp-input tp-num" type="number" min="0" step="any"
                          value={rulesForm?.[key] ?? ''}
                          onChange={(e) => setRulesForm({ ...rulesForm, [key]: e.target.value })} />
                      </label>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 12 }}>
                    {RULE_TOGGLES.map(([key, label]) => (
                      <label key={key} className="tp-toggle">
                        <input type="checkbox" checked={!!rulesForm?.[key]}
                          onChange={(e) => setRulesForm({ ...rulesForm, [key]: e.target.checked })} />
                        {label}
                      </label>
                    ))}
                  </div>
                  <button className="tp-btn primary" type="submit" style={{ marginTop: 12 }} disabled={rulesSaving || !rulesForm}>
                    {rulesSaving ? 'Saving…' : 'Save rules'}
                  </button>
                </form>
                <div className="tp-panel">
                  <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
                    <h3 style={{ margin: 0 }}>Accounts ({cards.length})</h3>
                    <button className="tp-btn primary small" style={{ marginLeft: 'auto' }} onClick={() => setShowAdd(true)}>
                      <Plus size={12} /> Add account
                    </button>
                  </div>
                  {cards.length ? accountCards(true) : <div className="tp-empty">No accounts configured.</div>}
                  <p style={{ fontSize: 11, color: 'var(--tp-faint)', marginTop: 10 }}>
                    Credentials are write-only: encrypted server-side, never displayed again. The portal is strictly read-only.
                  </p>
                </div>
              </>
            )}
          </>
        )}
      </main>

      {showAdd && (
        <div className="tp-modal-backdrop" onClick={() => !saving && setShowAdd(false)}>
          <form className="tp-modal" onSubmit={addAccount} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2>Add Angel One account</h2>
              <button type="button" className="tp-btn small" onClick={() => setShowAdd(false)}><X size={14} /></button>
            </div>
            <p style={{ fontSize: 11, color: 'var(--tp-dim)' }}>
              PIN and TOTP secret are encrypted on the server and never shown again. The portal only reads
              your portfolio — it cannot place, modify or cancel any order.
            </p>
            {[
              ['label', 'Name (e.g. Vraj, Mummy, Papa)', false],
              ['client_code', 'Client code (e.g. V12345)', true],
              ['api_key', 'SmartAPI API key (from smartapi.angelbroking.com)', true],
              ['totp_secret', 'TOTP secret (base32, from Angel One app SmartAPI TOTP setup)', true],
            ].map(([key, label, required]) => (
              <label key={key} className="tp-field" style={{ display: 'block' }}>
                <span className="tp-label">{label}</span>
                <input className="tp-input" type="text" required={required} value={form[key]}
                  onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
              </label>
            ))}
            <label className="tp-field" style={{ display: 'block' }}>
              <span className="tp-label">Trading PIN (4 digits)</span>
              <div style={{ position: 'relative' }}>
                <input className="tp-input" type={showPin ? 'text' : 'password'} required inputMode="numeric" pattern="\d{4,6}"
                  value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value })} style={{ paddingRight: 34 }} />
                <button type="button" onClick={() => setShowPin(!showPin)}
                  style={{ position: 'absolute', right: 8, top: 8, background: 'none', border: 'none', color: 'var(--tp-dim)', cursor: 'pointer' }}>
                  {showPin ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </label>
            <button className="tp-btn primary" type="submit" disabled={saving} style={{ width: '100%', marginTop: 14, justifyContent: 'center' }}>
              {saving ? 'Saving & testing login…' : 'Save & test login'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}