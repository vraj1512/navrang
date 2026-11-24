import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Bell, Bot, CheckCircle2, Coins, Eye, EyeOff,
  Globe, History, LayoutDashboard, Plus, RefreshCw, Send, Settings,
  Trash2, TrendingUp, X,
} from 'lucide-react';
import { del, get, patch, post, put } from '../utils/api';
import './TradePortal.css';

// Navrang Trade — standalone family trading portal (/trade).
// Full-screen dark night-desk, NO ERP chrome. Admin-only, read-only against
// the broker: nothing here can place, modify or cancel an order.
// Design: near-black green-tinted neutrals, ONE lime accent (primary action,
// active nav, hero chart). Token reference: repo-root DESIGN.md (2026-11-24).
// Data: GET /angel-trade/overview (cards carry snapshot.summary; full
// holdings/positions/funds come lazily from GET /angel-one/accounts/{id}).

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

// Market status for the sidebar session chips. Equity 09:15–15:30, MCX
// 09:00–23:30, Mon–Fri only (exchange holidays are not modelled).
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

// ---- History tab (GET /angel-trade/history) -------------------------------
// Contract (backend app/services/angel_trade_history.py):
// { days, snapshots: [{account_id, client_code, label, fetched_at,
//   fetched_at_epoch, summary:{net,available_cash,day_pnl,holdings_value,
//   holdings_pnl}, errors}], orders: [...], trades: [...] }
// Filter param is account_id (the Mongo account id), never the label.

const toFinite = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// Snapshots -> FAMILY trend points, oldest first, for the sparklines and the
// overview hero chart. One point per fetch cycle: accounts refreshed in the
// same cycle share an epoch bucket (30s tolerance), and their summary values
// are summed. Rows with an unparseable fetched_at or a non-numeric requested
// field are skipped.
export const historySeries = (snapshots, field) => {
  const buckets = new Map();
  (Array.isArray(snapshots) ? snapshots : []).forEach((s) => {
    const t = Date.parse(s?.fetched_at);
    const v = toFinite(s?.summary?.[field]);
    if (!Number.isFinite(t) || v === null) return;
    const epoch = toFinite(s?.fetched_at_epoch) ?? t / 1000;
    let key = null;
    for (const k of buckets.keys()) {
      if (Math.abs(k - epoch) <= 30) { key = k; break; }
    }
    if (key === null) { key = epoch; buckets.set(key, { t, v: 0 }); }
    const b = buckets.get(key);
    b.v += v;
    b.t = Math.min(b.t, t);
  });
  return Array.from(buckets.values()).sort((a, b) => a.t - b.t);
};

// Pure SVG sparkline geometry in a 100x28 viewBox (preserveAspectRatio=none
// stretches it; non-scaling-stroke keeps the line weight honest). A single
// point renders as a flat midline; a constant series sits mid-height.
export const sparklinePoints = (values, width = 100, height = 28, pad = 3) => {
  const vals = (Array.isArray(values) ? values : []).map(Number).filter(Number.isFinite);
  if (!vals.length) return { points: '', min: null, max: null };
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min;
  const usable = height - pad * 2;
  const step = vals.length > 1 ? width / (vals.length - 1) : 0;
  const points = vals.map((v, i) => {
    const x = vals.length > 1 ? i * step : width / 2;
    const y = span > 0 ? pad + (1 - (v - min) / span) * usable : height / 2;
    return `${Number(x.toFixed(2))},${Number(y.toFixed(2))}`;
  }).join(' ');
  return { points, min, max };
};

// Order status -> badge tone (Angel One statuses, case-insensitive).
export const orderStatusClass = (status) => {
  const s = String(status || '').toLowerCase();
  if (s === 'complete' || s === 'traded') return 'complete';
  if (s.includes('reject')) return 'rejected';
  if (s.includes('cancel')) return 'cancelled';
  if (s === 'open' || s.includes('pending') || s === 'trigger pending' || s === 'validation pending') return 'open';
  return 'other';
};

// BUY/SELL side -> tone pill class.
export const sideClass = (side) => {
  const s = String(side || '').toUpperCase();
  if (s === 'BUY') return 'buy';
  if (s === 'SELL') return 'sell';
  return '';
};

// Distinct {id, label} accounts across snapshots + orders + trades, sorted
// by label, for the filter. The option VALUE is account_id (what the backend
// filters on); the label is display-only.
export const historyAccountOptions = (data) => {
  const byId = new Map();
  ['snapshots', 'orders', 'trades'].forEach((key) => {
    (Array.isArray(data?.[key]) ? data[key] : []).forEach((r) => {
      const id = r?.account_id;
      if (typeof id !== 'string' || !id.trim()) return;
      if (byId.has(id)) return;
      const rawLabel = key === 'snapshots' ? r?.label : r?.account_label;
      const label = (typeof rawLabel === 'string' && rawLabel.trim())
        ? rawLabel.trim()
        : (r?.client_code || id);
      byId.set(id, { id, label });
    });
  });
  return Array.from(byId.values()).sort((a, b) => a.label.localeCompare(b.label));
};

// ---- Data completeness (owner: "the UI drops broker fields") --------------

// MCX carryforward positions carry buyavgprice/sellavgprice "0.0"; the real
// cost basis lives in cfbuyavgprice/cfsellavgprice. Pick the first NON-ZERO
// value across the given broker fields; null when every candidate is zero
// or unparseable (rendered as a dash, never a misleading ₹0).
export const positionAvg = (row, fields) => {
  for (const f of (Array.isArray(fields) ? fields : [])) {
    const n = toFinite(row?.[f]);
    if (n !== null && n !== 0) return n;
  }
  return null;
};

// Broker percentage strings (h.pnlpercentage e.g. "-21.24") -> "+1.24%" /
// "−21.24%"; dash when missing or unparseable.
export const pctText = (value, digits = 2) => {
  const n = toFinite(value);
  if (n === null) return '—';
  const abs = Math.abs(n).toFixed(digits);
  if (n > 0) return `+${abs}%`;
  if (n < 0) return `−${abs}%`;
  return `${abs}%`;
};

// snapshot.errors is a per-section map ({} when clean). Non-empty entries
// become section names for the card warning chip ("funds, holdings").
export const snapshotErrorSections = (errors) => {
  if (!errors || typeof errors !== 'object' || Array.isArray(errors)) return [];
  return Object.entries(errors)
    .filter(([, v]) => v !== null && v !== undefined && v !== false && String(v).trim() !== '')
    .map(([k]) => k);
};

// snapshot.funds carries 14 broker string fields; the card shows the ones
// that explain where the money sits. availablelimitmargin can be negative
// (a shortfall) and must read in the negative colour, not muted.
export const FUNDS_FIELDS = [
  ['availablecash', 'Available cash'],
  ['net', 'Net'],
  ['utiliseddebits', 'Margin utilised'],
  ['utilisedpayout', 'Payout utilised'],
  ['collateral', 'Collateral'],
  ['m2munrealized', 'M2M unrealised'],
  ['m2mrealized', 'M2M realised'],
  ['availablelimitmargin', 'Available limit margin'],
  ['availableintradaypayin', 'Intraday payin available'],
];
export const NEGATIVE_FUNDS_FIELDS = new Set(['availablecash', 'net', 'availablelimitmargin']);

const fmtTime = (iso) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }); } catch { return String(iso); }
};

// Compact IST label for chart axes/tooltips ("24 Nov, 15:15").
const fmtShort = (ms) => {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(new Date(ms));
  } catch { return ''; }
};

const EMPTY_FORM = { label: '', client_code: '', api_key: '', pin: '', totp_secret: '' };

const TABS = [
  ['overview', 'Overview', LayoutDashboard],
  ['commodities', 'Commodities', Coins],
  ['equity', 'Equity', TrendingUp],
  ['world', 'World', Globe],
  ['history', 'History', History],
  ['alerts', 'Alerts', Bell],
  ['ai', 'AI Manager', Bot],
  ['settings', 'Settings', Settings],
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

const Metric = ({ label, value, valueClass = '', hero = false }) => (
  <div className={`tp-metric${hero ? ' hero' : ''}`}>
    <div className="tp-metric-label">{label}</div>
    <div className={`tp-metric-value tp-num ${valueClass}`}>{value}</div>
  </div>
);

// Signature detail: a live status dot wherever a connection or session has
// a real state. No dots anywhere else.
const HealthPill = ({ account }) => {
  const h = loginHealth(account);
  return (
    <span className={`tp-pill ${h.tone}`}>
      {h.tone === 'err' ? <AlertTriangle size={14} /> : <span className="tp-health-dot" aria-hidden="true" />}
      {h.label}
    </span>
  );
};

// Pure-SVG trend sparkline (no chart library). Quiet neutral line; P&L
// series take the semantic tone of their latest value. Zero baseline when
// the series crosses it.
const Sparkline = ({ title, values, latest, colorBySign = false }) => {
  const { points, min, max } = sparklinePoints(values);
  const latestNum = toFinite(latest);
  const lineTone = colorBySign && latestNum !== null ? (latestNum > 0 ? 'pos' : latestNum < 0 ? 'neg' : '') : '';
  const span = min !== null && max !== null && max > min ? max - min : 0;
  const zeroY = span > 0 ? 3 + (1 - (0 - min) / span) * 22 : null;
  const showZero = zeroY !== null && min < 0 && max > 0;
  return (
    <div className="tp-spark-card">
      <div className="tp-spark-head">
        <span className="tp-spark-title">{title}</span>
        <span className={`tp-spark-latest tp-num ${colorBySign ? pnlClass(latestNum) : ''}`}>{inr(latestNum)}</span>
      </div>
      {points ? (
        <svg className="tp-spark-svg" viewBox="0 0 100 28" preserveAspectRatio="none" role="img"
          aria-label={`${title} trend, ${values.length} snapshot(s)`}>
          {showZero && <line className="tp-spark-zero" x1="0" x2="100" y1={zeroY} y2={zeroY} />}
          <polyline className={`tp-spark-line ${lineTone}`} points={points} />
        </svg>
      ) : <div className="tp-spark-empty">Not enough snapshots yet.</div>}
      {min !== null && (
        <div className="tp-spark-range tp-num">
          <span>Low {inr(min)}</span>
          <span>High {inr(max)}</span>
        </div>
      )}
    </div>
  );
};

// The single rich moment: family-net area chart on Overview. Pure SVG,
// 1000x300 viewBox stretched to ~300px; lime line, quiet vertical-bar
// texture and a soft green glow behind the plot ONLY. Dashed crosshair +
// floating value tooltip on hover. Same sparklinePoints geometry as the
// small sparklines, so behaviour stays consistent across the portal.
const HERO_W = 1000;
const HERO_H = 300;
const HeroChart = ({ series, fallbackNet }) => {
  const [hover, setHover] = useState(null);
  const wrapRef = useRef(null);
  const values = useMemo(() => series.map((p) => p.v), [series]);
  const { points, min, max } = useMemo(() => sparklinePoints(values, HERO_W, HERO_H, 14), [values]);
  const pts = useMemo(() => points.split(' ').filter(Boolean).map((p) => p.split(',').map(Number)), [points]);
  if (!pts.length) {
    return (
      <div className="tp-hero-empty">
        <span className="tp-hero-figure tp-num">{inr(fallbackNet)}</span>
        <span>No trend snapshots yet — the desk records the family net every 30 minutes.</span>
      </div>
    );
  }
  const gridYs = [14, 82, 150, 218, 286];
  const gridValue = (y) => (min !== null && max > min ? max - ((y - 14) / (HERO_H - 28)) * (max - min) : min);
  const areaPath = `M ${pts[0][0]} ${HERO_H} L ${points.split(' ').join(' L ')} L ${pts[pts.length - 1][0]} ${HERO_H} Z`;
  const last = pts[pts.length - 1];
  const hoverPt = hover !== null ? pts[hover] : null;
  const hoverLeftPct = hoverPt ? (hoverPt[0] / HERO_W) * 100 : 0;
  const hoverTopPct = hoverPt ? (hoverPt[1] / HERO_H) * 100 : 0;
  const onMove = (e) => {
    const el = wrapRef.current;
    if (!el || pts.length < 2) return;
    const rect = el.getBoundingClientRect();
    const fx = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
    setHover(Math.round(fx * (pts.length - 1)));
  };
  return (
    <div className="tp-hero-plot">
      <div className="tp-hero-axis tp-num" aria-hidden="true">
        {gridYs.map((y) => <span key={y} style={{ top: `${(y / HERO_H) * 100}%` }}>{inr(gridValue(y))}</span>)}
      </div>
      <div className="tp-hero-canvas" ref={wrapRef} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <svg className="tp-hero-svg" viewBox={`0 0 ${HERO_W} ${HERO_H}`} preserveAspectRatio="none" role="img"
          aria-label={`Family net trend, ${values.length} snapshot(s)`}>
          <defs>
            <linearGradient id="tp-hero-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(201,242,79,0.16)" />
              <stop offset="100%" stopColor="rgba(201,242,79,0)" />
            </linearGradient>
          </defs>
          {gridYs.map((y) => <line key={y} className="tp-hero-grid" x1="0" x2={HERO_W} y1={y} y2={y} />)}
          <path className="tp-hero-area" d={areaPath} fill="url(#tp-hero-fill)" />
          {/* Quiet vertical-bar texture under the line, one bar per snapshot. */}
          {pts.map(([x, y], i) => (
            <line key={i} className="tp-hero-bar" x1={x} x2={x} y1={y + 3} y2={HERO_H} />
          ))}
          <polyline className="tp-hero-line" points={points} />
          {hoverPt && (
            <line className="tp-hero-crosshair" x1={hoverPt[0]} x2={hoverPt[0]} y1="0" y2={HERO_H} />
          )}
          <circle className="tp-hero-dot" cx={hoverPt ? hoverPt[0] : last[0]} cy={hoverPt ? hoverPt[1] : last[1]} r="4" />
        </svg>
        {hoverPt && (
          <div className="tp-hero-tip" style={{
            left: `${hoverLeftPct}%`,
            top: `${hoverTopPct}%`,
            transform: `translate(${hoverLeftPct > 62 ? 'calc(-100% - 12px)' : '12px'}, calc(-100% - 8px))`,
          }}>
            <span className="tp-hero-tip-value tp-num">{inr(series[hover].v)}</span>
            <span className="tp-hero-tip-time tp-num">{fmtShort(series[hover].t)} IST</span>
          </div>
        )}
      </div>
      <div className="tp-hero-times tp-num" aria-hidden="true">
        <span>{fmtShort(series[0].t)}</span>
        <span>{fmtShort(series[series.length - 1].t)} IST</span>
      </div>
    </div>
  );
};

const Table = ({ rows, cols, empty = 'Nothing here yet.' }) => {
  if (!rows || !rows.length) return <div className="tp-empty">{empty}</div>;
  return (
    <div className="tp-table-wrap">
      <table className="tp-table">
        <thead><tr>{cols.map(([label, , numeric]) => <th key={label} className={numeric ? 'tp-num' : undefined}>{label}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>{cols.map(([label, render, numeric]) => <td key={label} className={numeric ? 'tp-num' : undefined}>{render(row)}</td>)}</tr>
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

  // Lazy per-account detail cache for the Commodities/Equity tables and the
  // Overview funds breakdown (full funds only exist in the detail payload).
  const [details, setDetails] = useState({});
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');

  // World tab — macro signals vs the family commodity book, fetched lazily.
  const [worldData, setWorldData] = useState(null);
  const [worldLoading, setWorldLoading] = useState(false);
  const [worldError, setWorldError] = useState('');
  const worldFetchedRef = useRef(false);

  // History tab — snapshots trend + orders + trades, fetched lazily.
  const [historyData, setHistoryData] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historyAccount, setHistoryAccount] = useState('');
  const [historyAccounts, setHistoryAccounts] = useState([]); // known labels, kept across filtered fetches
  const historyFetchedRef = useRef(false);

  // Overview hero chart — family net trend from the same history endpoint,
  // fetched once when the overview first has accounts (silent, no spinner).
  const [heroSeries, setHeroSeries] = useState([]);
  const heroFetchedRef = useRef(false);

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
    // eslint-disable-next-line
  }, [tab, cards.length]);

  // Hero trend: one silent history fetch once accounts exist. A failure just
  // leaves the calm empty state under the figure — never an error banner.
  useEffect(() => {
    if (!cards.length || heroFetchedRef.current) return;
    heroFetchedRef.current = true;
    let alive = true;
    get('/angel-trade/history', { timeout: 20000 })
      .then((res) => { if (alive) setHeroSeries(historySeries(res.data?.snapshots, 'net')); })
      .catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line
  }, [cards.length]);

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

  const loadHistory = useCallback(async (accountId = '') => {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const opts = { timeout: 20000 };
      if (accountId) opts.params = { account_id: accountId };
      const res = await get('/angel-trade/history', opts);
      const data = res.data || {};
      setHistoryData(data);
      // A filtered response only carries one account's rows; merge so the
      // dropdown keeps every known member selectable.
      setHistoryAccounts((prev) => {
        const byId = new Map(prev.map((a) => [a.id, a]));
        historyAccountOptions(data).forEach((a) => { if (!byId.has(a.id)) byId.set(a.id, a); });
        return Array.from(byId.values()).sort((a, b) => a.label.localeCompare(b.label));
      });
    } catch (err) {
      setHistoryError(err.sanitizedMessage || err.message || 'Could not load trade history');
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  // Fetch history the first time the History tab opens (lazy, like World).
  useEffect(() => {
    if (tab === 'history' && !historyFetchedRef.current) {
      historyFetchedRef.current = true;
      loadHistory(historyAccount);
    }
    // eslint-disable-next-line
  }, [tab, loadHistory]);

  useEffect(() => {
    if (tab === 'settings' && overview && !rulesForm) setRulesForm({ ...rules });
    // eslint-disable-next-line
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
        : `All ${results.length} accounts refreshed.`);
      await load({ silent: true });
      if (Object.keys(details).length) await loadDetails(cards);
      get('/angel-trade/history', { timeout: 20000 })
        .then((r) => setHeroSeries(historySeries(r.data?.snapshots, 'net')))
        .catch(() => {});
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
        setNotice(`Account ${res.data.client_code} added and login verified.`);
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
    ['Qty', (h) => h.quantity, true],
    ['T1 qty', (h) => { const n = toFinite(h.t1quantity); return n ? n : '—'; }, true],
    ['Avg', (h) => inr(h.averageprice, 2), true],
    ['LTP', (h) => inr(h.ltp, 2), true],
    ['Value', (h) => {
      const q = toFinite(h.quantity); const l = toFinite(h.ltp);
      return q !== null && l !== null ? inr(q * l) : '—';
    }, true],
    ['P&L', (h) => <span className={pnlClass(h.profitandloss)}>{inr(h.profitandloss)}</span>, true],
    ['P&L %', (h) => <span className={pnlClass(h.pnlpercentage)}>{pctText(h.pnlpercentage)}</span>, true],
  ];
  // Carryforward-aware averages: buyavgprice || cfbuyavgprice (first non-zero).
  const positionCols = [
    ['Account', (p) => p.accountLabel],
    ['Symbol', (p) => (
      <>
        {p.tradingsymbol}
        {p.producttype && <span className="tp-tag">{String(p.producttype).toLowerCase()}</span>}
      </>
    )],
    ['Exch', (p) => p.exchange || '—'],
    ['Net qty', (p) => p.netqty, true],
    ['Lot', (p) => p.lotsize ?? '—', true],
    ['Buy avg', (p) => inr(positionAvg(p, ['buyavgprice', 'cfbuyavgprice']), 2), true],
    ['Sell avg', (p) => inr(positionAvg(p, ['sellavgprice', 'cfsellavgprice']), 2), true],
    ['LTP', (p) => inr(p.ltp, 2), true],
    ['Expiry', (p) => p.expirydate || '—'],
    ['Unrealised', (p) => <span className={pnlClass(p.unrealised)}>{inr(p.unrealised)}</span>, true],
    ['Realised', (p) => <span className={pnlClass(p.realised)}>{inr(p.realised)}</span>, true],
  ];

  const worldCols = [
    ['Symbol', (r) => <>{r.symbol} <span className="tp-world-kind">{r.kind === 'equity' ? 'share' : r.kind}</span></>],
    ['Market value', (r) => inr(r.market_value), true],
    ['Unrealised', (r) => <span className={pnlClass(r.unrealised)}>{inr(r.unrealised)}</span>, true],
    ['Accounts', (r) => (r.accounts || []).join(', ') || '—'],
    ['World signal', (r) => {
      const sig = signalForSymbol(r.symbol, worldData?.links);
      return sig ? sig.headline : <span className="tp-world-nosignal">No world signal</span>;
    }],
  ];

  // History tables — orders and trades from GET /angel-trade/history.
  const historyOrders = Array.isArray(historyData?.orders) ? historyData.orders : [];
  const historyTrades = Array.isArray(historyData?.trades) ? historyData.trades : [];
  const historySnapshots = Array.isArray(historyData?.snapshots) ? historyData.snapshots : [];
  const dayPnlSeries = historySeries(historySnapshots, 'day_pnl');
  const holdingsSeries = historySeries(historySnapshots, 'holdings_value');
  const accountOptions = historyAccounts;

  const sidePill = (side) => {
    const cls = sideClass(side);
    const text = String(side || '—').toUpperCase();
    return cls ? <span className={`tp-side ${cls}`}>{text}</span> : text;
  };

  const orderCols = [
    ['Account', (o) => o.account_label || o.client_code || '—'],
    ['Symbol', (o) => o.tradingsymbol || '—'],
    ['Side', (o) => sidePill(o.transactiontype)],
    ['Qty', (o) => o.quantity ?? '—', true],
    ['Price', (o) => inr(o.price, 2), true],
    ['Avg', (o) => inr(o.averageprice, 2), true],
    ['Status', (o) => (
      <>
        <span className={`tp-order-status ${orderStatusClass(o.status)}`}>{o.status || '—'}</span>
        {o.text && <span className="tp-order-text">{o.text}</span>}
      </>
    )],
    ['Exch', (o) => o.exchange || '—'],
    ['Time', (o) => <span className="tp-num">{fmtTime(o.updatetime || o.ordertime) || '—'}</span>],
  ];
  const tradeCols = [
    ['Account', (t) => t.account_label || '—'],
    ['Symbol', (t) => t.tradingsymbol || '—'],
    ['Side', (t) => sidePill(t.transactiontype)],
    ['Fill qty', (t) => t.fillsize ?? '—', true],
    ['Fill price', (t) => inr(t.fillprice, 2), true],
    ['Exch', (t) => t.exchange || '—'],
    ['Fill time', (t) => <span className="tp-num">{fmtTime(t.filltime) || '—'}</span>],
    ['Order id', (t) => <span className="tp-num">{t.orderid || '—'}</span>],
  ];

  // Expandable broker funds breakdown on the account cards. Overview cards
  // only carry snapshot.summary; full funds live in the lazily loaded
  // detail payload, so offer a Load affordance when they are not here yet.
  const fundsBlock = (id, snapshot) => {
    const funds = details[id]?.snapshot?.funds || snapshot?.funds;
    if (!funds || !Object.keys(funds).length) {
      return (
        <div className="tp-funds-empty">
          <span>Full funds come from the account snapshot.</span>
          <button className="tp-btn small" onClick={() => loadDetails(cards)} disabled={detailsLoading || !cards.length}>
            <RefreshCw size={14} className={detailsLoading ? 'tp-spin' : ''} />
            {detailsLoading ? 'Loading…' : 'Load'}
          </button>
        </div>
      );
    }
    return (
      <div className="tp-kv tp-num tp-funds-kv">
        {FUNDS_FIELDS.map(([key, label]) => {
          const n = toFinite(funds[key]);
          const tone = NEGATIVE_FUNDS_FIELDS.has(key) ? pnlClass(n) : '';
          return <div key={key}><span>{label}</span> <b className={tone}>{inr(n)}</b></div>;
        })}
      </div>
    );
  };

  const accountCards = (withActions) => (
    <div className="tp-cards">
      {cards.map(({ account, snapshot }) => {
        const s = snapshot?.summary || {};
        const errSections = snapshotErrorSections(snapshot?.errors);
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
              <div className="tp-banner error">{account.last_error}</div>
            )}
            {errSections.length > 0 && (
              <span className="tp-pill warn" title={`Snapshot sections failed: ${errSections.join(', ')}`}>
                <AlertTriangle size={14} /> {errSections.join(', ')} fetch failed
              </span>
            )}
            <div className="tp-kv tp-num">
              <div><span>Net</span> <b className={pnlClass(s.net)}>{inr(s.net)}</b></div>
              <div><span>Cash</span> <b className={pnlClass(s.available_cash)}>{inr(s.available_cash)}</b></div>
              <div><span>Day P&L</span> <b className={pnlClass(s.day_pnl)}>{inr(s.day_pnl)}</b></div>
              <div><span>Holdings</span> <b>{inr(s.holdings_value)}</b></div>
              <div><span>Holdings P&L</span> <b className={pnlClass(s.holdings_pnl)}>{inr(s.holdings_pnl)}</b></div>
              <div><span>Margin used</span> <b>{inr(s.used_margin)}</b></div>
              <div><span>Positions</span> <b>{s.positions_count ?? 0}</b></div>
              <div><span>Open orders</span> <b>{s.open_orders_count ?? 0}</b></div>
            </div>
            <details className="tp-funds">
              <summary>Funds detail</summary>
              {fundsBlock(account.id, snapshot)}
            </details>
            {snapshot?.fetched_at && (
              <div className="tp-card-sub">Updated {fmtTime(snapshot.fetched_at)} IST</div>
            )}
            {withActions && (
              <div className="tp-card-actions">
                <button className="tp-btn small" onClick={() => refreshOne(account.id)} disabled={busyId === account.id}>
                  <RefreshCw size={14} className={busyId === account.id ? 'tp-spin' : ''} /> Refresh
                </button>
                <button className="tp-btn small" onClick={() => toggleEnabled(account)} disabled={busyId === account.id}>
                  {account.enabled ? 'Pause' : 'Resume'}
                </button>
                <button className="tp-btn small danger" onClick={() => removeAccount(account)} disabled={busyId === account.id}>
                  <Trash2 size={14} /> Remove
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
      {detailsError && <div className="tp-banner error"><AlertTriangle size={14} /> {detailsError}</div>}
      <div className="tp-panel tp-toolbar">
        <span className="tp-hint">
          {detailsLoading ? 'Loading account snapshots…' : `${label} across ${Object.keys(details).length} accounts. Read-only — orders can never be placed from here.`}
        </span>
        <button className="tp-btn small tp-push" onClick={() => loadDetails(cards)} disabled={detailsLoading || !cards.length}>
          <RefreshCw size={14} className={detailsLoading ? 'tp-spin' : ''} /> Reload details
        </button>
      </div>
      <div className="tp-panel">
        <h3>Positions <span className="tp-count-note tp-num">{positions.length} open</span></h3>
        <Table rows={positions} cols={positionCols} empty={detailsLoading ? 'Loading…' : `No open ${label.toLowerCase()} positions.`} />
      </div>
      <div className="tp-panel">
        <h3>Holdings <span className="tp-count-note tp-num">{holdings.length}</span></h3>
        <Table rows={holdings} cols={holdingCols} empty={detailsLoading ? 'Loading…' : `No ${label.toLowerCase()} holdings.`} />
      </div>
    </>
  );

  const morning = latestBrief(briefs, 'morning');
  const closing = latestBrief(briefs, 'closing');

  const marketChip = (name, m) => (
    <span className={`tp-chip ${m.open ? 'open' : 'closed'} ${m.reason === 'weekend' ? 'weekend' : ''}`}>
      <span className="tp-dot" /> {name} {m.open ? 'open' : m.reason === 'weekend' ? 'weekend' : 'closed'}
    </span>
  );

  return (
    <div className="trade-portal">
      <aside className="tp-sidebar">
        <div className="tp-brand">
          <span className="tp-brand-mark" aria-hidden="true" />
          Navrang Trade
        </div>
        <nav className="tp-tabs" aria-label="Trade portal sections">
          {TABS.map(([key, label, Icon]) => (
            <button key={key} className={`tp-tab ${tab === key ? 'active' : ''}`} onClick={() => setTab(key)}
              aria-current={tab === key ? 'page' : undefined}>
              <Icon size={16} aria-hidden="true" />
              {label}
              {key === 'alerts' && alerts.length > 0 && <span className="tp-count tp-num">{alerts.length}</span>}
            </button>
          ))}
        </nav>
        <div className="tp-side-foot">
          <span className="tp-clock tp-num">{clock.clock} IST</span>
          <div className="tp-side-markets">
            {marketChip('Equity', markets.equity)}
            {marketChip('MCX', markets.mcx)}
          </div>
          <Link className="tp-link" to="/"><ArrowLeft size={14} /> Back to ERP</Link>
          <span className="tp-side-note">Read-only broker view</span>
        </div>
      </aside>

      <div className="tp-main">
        <header className="tp-topbar">
          <div className="tp-stats" aria-label="Family totals">
            <div className="tp-stat">
              <span className="tp-stat-label">Net</span>
              <span className={`tp-stat-value tp-num ${pnlClass(totals.net)}`}>{inr(totals.net)}</span>
            </div>
            <div className="tp-stat">
              <span className="tp-stat-label">Day P&L</span>
              <span className={`tp-stat-value tp-num ${pnlClass(totals.day_pnl)}`}>{inr(totals.day_pnl)}</span>
            </div>
            <div className="tp-stat">
              <span className="tp-stat-label">Holdings</span>
              <span className="tp-stat-value tp-num">{inr(totals.holdings_value)}</span>
            </div>
          </div>
          <button className="tp-btn primary tp-push" onClick={refreshAll} disabled={refreshingAll || !cards.length}>
            <RefreshCw size={16} className={refreshingAll ? 'tp-spin' : ''} />
            {refreshingAll ? 'Refreshing…' : 'Refresh all'}
          </button>
        </header>

        <main className="tp-body">
          {error && (
            <div className="tp-banner error">
              <AlertTriangle size={14} /> <span>{error}</span>
              <button className="tp-btn small tp-push" onClick={() => setError('')} aria-label="Dismiss error"><X size={14} /></button>
            </div>
          )}
          {notice && (
            <div className="tp-banner notice">
              <CheckCircle2 size={14} /> <span>{notice}</span>
              <button className="tp-btn small tp-push" onClick={() => setNotice('')} aria-label="Dismiss notice"><X size={14} /></button>
            </div>
          )}

          {loading && !overview ? (
            <div className="tp-empty">Loading family desk…</div>
          ) : (
            <>
              {tab === 'overview' && (
                <>
                  <div className="tp-hero">
                    <div className="tp-hero-head">
                      <div>
                        <div className="tp-hero-label">Family net</div>
                        <div className={`tp-hero-figure tp-num ${pnlClass(totals.net)}`}>{inr(totals.net)}</div>
                      </div>
                      <div className={`tp-hero-delta tp-num ${pnlClass(totals.day_pnl)}`}>
                        {inr(totals.day_pnl)} today
                      </div>
                    </div>
                    <HeroChart series={heroSeries} fallbackNet={totals.net} />
                  </div>
                  <div className="tp-totals">
                    <Metric label="Available cash" value={inr(totals.available_cash)} valueClass={pnlClass(totals.available_cash)} />
                    <Metric label="Day P&L" value={inr(totals.day_pnl)} valueClass={pnlClass(totals.day_pnl)} />
                    <Metric label="Holdings value" value={inr(totals.holdings_value)} />
                    <Metric label="Holdings P&L" value={inr(totals.holdings_pnl)} valueClass={pnlClass(totals.holdings_pnl)} />
                  </div>
                  {!cards.length ? (
                    <div className="tp-panel tp-empty-state">
                      <p className="tp-empty-title">No Angel One accounts yet</p>
                      <p className="tp-hint">
                        Add each family account (client code, 4-digit PIN, TOTP secret, SmartAPI key) in Settings.
                      </p>
                      <button className="tp-btn" onClick={() => { setTab('settings'); setShowAdd(true); }}>
                        <Plus size={14} /> Add your first account
                      </button>
                    </div>
                  ) : accountCards(false)}
                  {alerts.length > 0 && (
                    <div className="tp-panel">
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
                  <div className="tp-panel tp-toolbar">
                    <span className="tp-hint">
                      {worldLoading ? 'Loading world signals…' : 'World signals vs the family book: MCX commodities and shares. Read-only.'}
                    </span>
                    <button className="tp-btn small tp-push" onClick={loadWorld} disabled={worldLoading}>
                      <RefreshCw size={14} className={worldLoading ? 'tp-spin' : ''} /> Refresh
                    </button>
                  </div>
                  {worldError && <div className="tp-banner error"><AlertTriangle size={14} /> {worldError}</div>}
                  {worldData && !worldData.macro && (
                    <div className="tp-panel tp-world-empty">
                      <p>World feeds not fetched yet — the watch cycle fills this every 30 minutes</p>
                      <button className="tp-btn" onClick={fetchWorldNow} disabled={watchBusy || worldLoading}>
                        <RefreshCw size={14} className={watchBusy ? 'tp-spin' : ''} />
                        {watchBusy ? 'Running watch cycle…' : 'Fetch world feeds now'}
                      </button>
                    </div>
                  )}
                  {worldData?.macro && (
                    <div className="tp-panel">
                      <h3>World signals <span className="tp-count-note tp-num">{(worldData.macro.signals || []).length}</span></h3>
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

              {tab === 'history' && (
                <>
                  <div className="tp-panel tp-toolbar">
                    <span className="tp-hint">
                      {historyLoading ? 'Loading trade history…' : 'Family trade history: snapshot trend, orders and fills. Read-only.'}
                    </span>
                    <div className="tp-history-controls tp-push">
                      <label className="tp-history-filter">
                        <span className="tp-label">Account</span>
                        <select className="tp-select" value={historyAccount}
                          onChange={(e) => { setHistoryAccount(e.target.value); loadHistory(e.target.value); }}
                          disabled={historyLoading}>
                          <option value="">All accounts</option>
                          {accountOptions.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                          {historyAccount && !accountOptions.some((a) => a.id === historyAccount) && (
                            <option value={historyAccount}>{historyAccount}</option>
                          )}
                        </select>
                      </label>
                      <button className="tp-btn small" onClick={() => loadHistory(historyAccount)} disabled={historyLoading}>
                        <RefreshCw size={14} className={historyLoading ? 'tp-spin' : ''} /> Refresh
                      </button>
                    </div>
                  </div>
                  {historyError && (
                    <div className="tp-banner error">
                      <AlertTriangle size={14} /> <span>{historyError}</span>
                      <button className="tp-btn small tp-push" onClick={() => loadHistory(historyAccount)} disabled={historyLoading}>Retry</button>
                    </div>
                  )}
                  {historyLoading && !historyData && <div className="tp-empty">Loading trade history…</div>}
                  {historyData && (
                    <>
                      <div className="tp-panel">
                        <h3>Family trend <span className="tp-count-note tp-num">{historySnapshots.length} snapshot{historySnapshots.length === 1 ? '' : 's'}</span></h3>
                        <div className="tp-spark-grid">
                          <Sparkline title="Day P&L" values={dayPnlSeries.map((p) => p.v)}
                            latest={dayPnlSeries.length ? dayPnlSeries[dayPnlSeries.length - 1].v : null} colorBySign />
                          <Sparkline title="Holdings value" values={holdingsSeries.map((p) => p.v)}
                            latest={holdingsSeries.length ? holdingsSeries[holdingsSeries.length - 1].v : null} />
                        </div>
                        {dayPnlSeries.length > 0 && (
                          <div className="tp-world-note">
                            {fmtTime(new Date(dayPnlSeries[0].t).toISOString())} — {fmtTime(new Date(dayPnlSeries[dayPnlSeries.length - 1].t).toISOString())} IST
                          </div>
                        )}
                      </div>
                      <div className="tp-panel">
                        <h3>Orders <span className="tp-count-note tp-num">{historyOrders.length}</span></h3>
                        <Table rows={historyOrders} cols={orderCols}
                          empty={historyLoading ? 'Loading…' : 'No orders recorded yet.'} />
                      </div>
                      <div className="tp-panel">
                        <h3>Trades <span className="tp-count-note tp-num">{historyTrades.length}</span></h3>
                        <Table rows={historyTrades} cols={tradeCols}
                          empty={historyLoading ? 'Loading…' : 'No fills recorded yet.'} />
                      </div>
                    </>
                  )}
                </>
              )}

              {tab === 'alerts' && (
                <div className="tp-panel">
                  <h3>Alert feed <span className="tp-count-note tp-num">{alerts.length}</span></h3>
                  {!alerts.length && <div className="tp-empty">No alerts. Thresholds are configured in Settings.</div>}
                  {alerts.map((a) => (
                    <div key={a._id} className={`tp-alert ${severityClass(a.severity)}`}>
                      <div className="tp-alert-main">
                        <div className="tp-alert-title">{a.title}</div>
                        <div className="tp-alert-body">{a.body}</div>
                        <div className="tp-alert-meta">
                          {String(a.severity || 'info')} · {a.account_label || a.client_code || 'family'} · {fmtTime(a.created_at)} IST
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
                      <div key={kind} className="tp-panel">
                        <h3>{title}</h3>
                        {brief ? (
                          <>
                            <div className="tp-brief-text">{brief.brief}</div>
                            <div className="tp-alert-meta">Generated {fmtTime(brief.generated_at)} IST</div>
                          </>
                        ) : <div className="tp-empty">No {kind} brief yet.</div>}
                        <button className="tp-btn small" onClick={() => generateBrief(kind)} disabled={!!briefBusy}>
                          <Bot size={14} className={briefBusy === kind ? 'tp-spin' : ''} />
                          {briefBusy === kind ? 'Generating…' : `Generate ${kind} brief`}
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="tp-panel">
                    <h3>AI Manager <span className="tp-count-note">advisory only, read-only</span></h3>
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
                        {chatBusy && <div className="tp-msg assistant tp-thinking">Thinking…</div>}
                      </div>
                      <div className="tp-suggestions">
                        {SUGGESTED_PROMPTS.map((p) => (
                          <button key={p} className="tp-suggest" onClick={() => sendChat(p)} disabled={chatBusy}>{p}</button>
                        ))}
                      </div>
                      <form className="tp-chat-form" onSubmit={(e) => { e.preventDefault(); sendChat(chatInput); }}>
                        <input className="tp-input" value={chatInput} onChange={(e) => setChatInput(e.target.value)}
                          placeholder="Ask the AI manager…" maxLength={4000} disabled={chatBusy} aria-label="Message to the AI manager" />
                        <button className="tp-btn" type="submit" disabled={chatBusy || !chatInput.trim()}>
                          <Send size={14} /> Send
                        </button>
                      </form>
                    </div>
                  </div>
                  <div className="tp-panel tp-toolbar">
                    <span className="tp-hint">
                      Run the full watch cycle now: refresh every account, sweep alert rules, AI suggestion if anything fired.
                    </span>
                    <button className="tp-btn tp-push" onClick={runWatch} disabled={watchBusy}>
                      <RefreshCw size={14} className={watchBusy ? 'tp-spin' : ''} />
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
                    <div className="tp-toggles">
                      {RULE_TOGGLES.map(([key, label]) => (
                        <label key={key} className="tp-toggle">
                          <input type="checkbox" checked={!!rulesForm?.[key]}
                            onChange={(e) => setRulesForm({ ...rulesForm, [key]: e.target.checked })} />
                          {label}
                        </label>
                      ))}
                    </div>
                    <button className="tp-btn tp-form-actions" type="submit" disabled={rulesSaving || !rulesForm}>
                      {rulesSaving ? 'Saving…' : 'Save rules'}
                    </button>
                  </form>
                  <div className="tp-panel">
                    <div className="tp-panel-head">
                      <h3>Accounts <span className="tp-count-note tp-num">{cards.length}</span></h3>
                      <button className="tp-btn small tp-push" onClick={() => setShowAdd(true)}>
                        <Plus size={14} /> Add account
                      </button>
                    </div>
                    {cards.length ? accountCards(true) : <div className="tp-empty">No accounts configured.</div>}
                    <p className="tp-footnote">
                      Credentials are write-only: encrypted server-side, never displayed again. The portal is strictly read-only.
                    </p>
                  </div>
                </>
              )}
            </>
          )}
        </main>
      </div>

      {showAdd && (
        <div className="tp-modal-backdrop" onClick={() => !saving && setShowAdd(false)}>
          <form className="tp-modal" onSubmit={addAccount} onClick={(e) => e.stopPropagation()}>
            <div className="tp-modal-head">
              <h2>Add Angel One account</h2>
              <button type="button" className="tp-btn small" onClick={() => setShowAdd(false)} aria-label="Close"><X size={14} /></button>
            </div>
            <p className="tp-hint">
              PIN and TOTP secret are encrypted on the server and never shown again. The portal only reads
              your portfolio — it cannot place, modify or cancel any order.
            </p>
            <p className="tp-hint">
              Each family member’s account needs its own free SmartAPI app and API key, created while
              logged in as that member at smartapi.angelbroking.com. Angel One requires a static IP and
              won’t let two apps share one: give each member’s app a different IP (e.g. your home
              broadband IP for the second app). The IP only gates order placement, which this portal
              never does — reads work from the server regardless.
            </p>
            {[
              ['label', 'Name (e.g. Vraj, Mummy, Papa)', false],
              ['client_code', 'Client code (e.g. V12345)', true],
              ['api_key', 'SmartAPI API key (from smartapi.angelbroking.com)', true],
              ['totp_secret', 'TOTP secret (base32, from Angel One app SmartAPI TOTP setup)', true],
            ].map(([key, label, required]) => (
              <label key={key} className="tp-field">
                <span className="tp-label">{label}</span>
                <input className="tp-input" type="text" required={required} value={form[key]}
                  onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
              </label>
            ))}
            <label className="tp-field">
              <span className="tp-label">Trading PIN (4 digits)</span>
              <div className="tp-pin-wrap">
                <input className="tp-input" type={showPin ? 'text' : 'password'} required inputMode="numeric" pattern="\d{4,6}"
                  value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value })} />
                <button type="button" onClick={() => setShowPin(!showPin)}
                  className="tp-pin-toggle" aria-label={showPin ? 'Hide PIN' : 'Show PIN'}>
                  {showPin ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </label>
            <button className="tp-btn primary tp-modal-submit" type="submit" disabled={saving}>
              {saving ? 'Saving & testing login…' : 'Save & test login'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}