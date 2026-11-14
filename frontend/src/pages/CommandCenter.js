import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import apiClient from '../utils/api';
import AppLayout from '../components/AppLayout';
import AISearch from '../components/AISearch';

/* ─── Design tokens ─────────────────────────────────────────────────────── */
function tok(mode) {
  if (mode === 'dark') return {
    bg: '#1A1310', card: '#241C18', cardBorder: 'rgba(243,230,204,.08)',
    rule: 'rgba(243,230,204,.10)', ruleSoft: 'rgba(243,230,204,.05)',
    ink: '#F3E6CC', inkSoft: '#C4A882', inkMute: '#8A7060', inkFaint: '#6E5A4C',
    accent: '#C89B4B', accentSoft: 'rgba(200,155,75,.14)',
    amber: '#C89B4B', amberSoft: 'rgba(181,138,58,.14)',
    danger: '#E4B8B8', blue: '#C4A882',
    heroFrom: '#5C0E1B', heroTo: '#7A1F2E',
    headerBg: '#1A1310', sectionRule: '#F3E6CC',
  };
  return {
    bg: '#F7F4EF', card: '#FFFFFF', cardBorder: '#E7DCC6',
    rule: '#E7DCC6', ruleSoft: '#F1ECE3',
    ink: '#1F1612', inkSoft: '#5C4A3F', inkMute: '#9A8674', inkFaint: '#B3A18E',
    accent: '#7A591D', accentSoft: '#F5EEDC',
    amber: '#9C7530', amberSoft: '#F5EEDC',
    danger: '#8A1414', blue: '#5C4A3F',
    heroFrom: '#5C0E1B', heroTo: '#7A1F2E',
    headerBg: '#FFFFFF', sectionRule: '#1F1612',
  };
}

/* ─── Sparkline ─────────────────────────────────────────────────────────── */
function Sparkline({ data, color }) {
  if (!data || data.length < 2) return null;
  const max = Math.max(...data), min = Math.min(...data), range = max - min || 1;
  const W = 260, H = 44;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * W},${H - ((v - min) / range) * (H - 6) - 3}`).join(' ');
  const area = `M0,${H} L${pts.split(' ').join(' L')} L${W},${H} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: H }}>
      <path d={area} fill={color} opacity="0.2" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

/* ─── Bar chart ─────────────────────────────────────────────────────────── */
function BarChart({ data, accent, muted }) {
  if (!data || !data.length) return null;
  const max = Math.max(...data) || 1;
  return (
    <svg viewBox="0 0 560 80" style={{ width: '100%', height: 80 }}>
      {data.map((v, i) => {
        const x = (i / data.length) * 560 + 2;
        const w = (560 / data.length) - 5;
        const h = Math.max(2, (v / max) * 68);
        return <rect key={i} x={x} y={74 - h} width={w} height={h} rx={2} fill={i === data.length - 1 ? accent : muted} />;
      })}
      <line x1="0" y1="74" x2="560" y2="74" stroke="currentColor" strokeWidth="0.5" opacity="0.15" />
    </svg>
  );
}

/* ─── Loading skeleton ──────────────────────────────────────────────────── */
function Skeleton({ w = '100%', h = 20, r = 6 }) {
  return <div className="cc-skel" style={{ width: w, height: h, borderRadius: r }} />;
}

/* ─── Helpers ───────────────────────────────────────────────────────────── */
const fmt = n => new Intl.NumberFormat('en-IN').format(Math.round(n || 0));
const fmtTime = d => {
  try { return new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }); } catch { return '--:--'; }
};
const timeAgo = d => {
  try {
    if (!d) return '';
    const t = new Date(d).getTime();
    if (!Number.isFinite(t)) return '';
    const diff = (Date.now() - t) / 60000;
    if (!Number.isFinite(diff)) return '';
    if (diff < 1) return 'just now';
    if (diff < 60) return `${Math.round(diff)}m ago`;
    if (diff < 1440) return `${Math.round(diff / 60)}h ago`;
    return `${Math.round(diff / 1440)}d ago`;
  } catch { return ''; }
};

export default function CommandCenter() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { currentFirmId } = useSecondFirm();

  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem('cc_theme') || 'light'; } catch { return 'light'; }
  });
  const [loading, setLoading] = useState(true);

  /* ── real data state ── */
  const [todayStats, setTodayStats]   = useState(null);   // /billing/today-stats
  const [metrics, setMetrics]         = useState(null);   // /analytics/dashboard-metrics
  const [goldRate, setGoldRate]       = useState(null);   // /gold-rates/today
  const [activity, setActivity]       = useState([]);     // /analytics/recent-activity
  const [estimates, setEstimates]     = useState([]);     // /invoices?status=Estimate
  const [orders, setOrders]           = useState([]);     // /orders?status=in_progress,booked,ready
  const [orderMeta, setOrderMeta]     = useState(null);   // /analytics/order-metrics
  const [challans, setChallans]       = useState([]);     // /bring-back-challans?status=pending
  const [challanStats, setChallanStats] = useState(null); // /bring-back-challans/stats/summary
  const [supplierDues, setSupplierDues] = useState([]);   // /ledger (all suppliers)

  const firm = currentFirmId || 'NJ';
  const firstName = (user?.full_name || user?.username || 'Admin').split(' ')[0];

  /* ── greeting + weather (same as Dashboard) ── */
  const [weather, setWeather]           = useState(null);
  const [greeting, setGreeting]         = useState('');
  const [greetingIcon, setGreetingIcon] = useState('');

  useEffect(() => {
    const h = new Date().getHours();
    if (h >= 5  && h < 12) { setGreeting('Good morning');   setGreetingIcon('🌅'); }
    else if (h >= 12 && h < 17) { setGreeting('Good afternoon'); setGreetingIcon('☀️'); }
    else if (h >= 17 && h < 21) { setGreeting('Good evening');   setGreetingIcon('🌆'); }
    else                         { setGreeting('Good night');     setGreetingIcon('🌙'); }
  }, []);

  useEffect(() => {
    let lat = 21.5222, lon = 70.4579; // Junagadh default
    const fetchWeather = async (la, lo) => {
      try {
        const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&current=temperature_2m,weather_code&timezone=Asia%2FKolkata&forecast_days=1`);
        const d = await r.json();
        const temp = Math.round(d.current.temperature_2m);
        const code = d.current.weather_code;
        let icon, label;
        if      (code === 0)   { icon = '☀️';  label = 'Clear sky'; }
        else if (code <= 3)    { icon = '⛅';  label = 'Partly cloudy'; }
        else if (code <= 48)   { icon = '🌫️'; label = 'Foggy'; }
        else if (code <= 67)   { icon = '🌧️'; label = 'Rainy'; }
        else if (code <= 77)   { icon = '❄️';  label = 'Snow'; }
        else if (code <= 82)   { icon = '🌦️'; label = 'Showers'; }
        else if (code <= 99)   { icon = '⛈️';  label = 'Thunderstorm'; }
        else                   { icon = '🌡️'; label = 'Cloudy'; }
        setWeather({ temp, icon, label });
      } catch { /* silently skip if offline */ }
    };
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        pos => fetchWeather(pos.coords.latitude, pos.coords.longitude),
        ()  => fetchWeather(lat, lon),
        { timeout: 5000 }
      );
    } else {
      fetchWeather(lat, lon);
    }
  }, []);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    const params = { firm_id: firm };

    const [statsR, metR, goldR, actR, estR, ordR, ordMetR, challanR, challanStatsR, ledgerR] = await Promise.allSettled([
      apiClient.get('/billing/today-stats', { params }),
      apiClient.get('/analytics/dashboard-metrics', { params }),
      apiClient.get('/gold-rates/today'),
      apiClient.get('/analytics/recent-activity', { params: { limit: 6 } }),
      apiClient.get('/invoices', { params: { status: 'Estimate', page_size: 4, page: 1, ...params } }),
      apiClient.get('/orders', { params: { status: 'in_progress,booked,ready', page_size: 5, page: 1, ...params } }),
      apiClient.get('/analytics/order-metrics', { params }),
      apiClient.get('/bring-back-challans', { params: { status: 'pending', page_size: 5, page: 1, ...params } }),
      apiClient.get('/bring-back-challans/stats/summary', { params }),
      apiClient.get('/ledger', { params }),
    ]);

    if (statsR.status === 'fulfilled')  setTodayStats(statsR.value.data);
    if (metR.status   === 'fulfilled')  setMetrics(metR.value.data);
    if (goldR.status  === 'fulfilled')  setGoldRate(goldR.value.data);
    if (actR.status   === 'fulfilled')  setActivity(actR.value.data?.activity || []);
    if (estR.status   === 'fulfilled') {
      const d = estR.value.data;
      setEstimates(d?.invoices || d?.items || d?.data || []);
    }
    if (ordR.status   === 'fulfilled') {
      const d = ordR.value.data;
      setOrders(d?.orders || d?.items || d?.data || []);
    }
    if (ordMetR.status === 'fulfilled') setOrderMeta(ordMetR.value.data);
    if (challanR.status === 'fulfilled') {
      const d = challanR.value.data;
      setChallans(d?.items || d?.data || []);
    }
    if (challanStatsR.status === 'fulfilled') setChallanStats(challanStatsR.value.data);
    if (ledgerR.status === 'fulfilled') {
      const list = Array.isArray(ledgerR.value.data) ? ledgerR.value.data : [];
      const owing = list.filter(
        (row) => (row.total_fine_pending > 0.01) || (row.total_cash_pending > 0.01)
      );
      owing.sort(
        (a, b) =>
          (b.total_fine_pending || 0) + (b.total_cash_pending || 0) / 7000 -
          ((a.total_fine_pending || 0) + (a.total_cash_pending || 0) / 7000)
      );
      setSupplierDues(owing);
    }
    setLoading(false);
  }, [firm]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const toggleMode = () => {
    const next = mode === 'dark' ? 'light' : 'dark';
    setMode(next);
    try { localStorage.setItem('cc_theme', next); } catch {}
  };

  /* ── derived values ── */
  const t = tok(mode);
  const card = { background: t.card, borderRadius: 14, border: `1px solid ${t.cardBorder}`, padding: 16 };

  const todayAmount     = todayStats?.today_amount      || 0;
  const todayCount      = todayStats?.today_count        || 0;
  const pendingCount    = todayStats?.pending_estimates  || 0;
  const cashPending     = metrics?.total_cash_pending   || 0;
  const finePending     = metrics?.total_fine_pending   || 0;
  const workshopCount   = orderMeta?.in_progress != null
                            ? (orderMeta.in_progress + (orderMeta.pending || 0))
                            : (orders.length);
  const challanPending  = challanStats?.pending || 0;
  const goldPrice22     = goldRate?.rate_22k || 0;
  const goldPrice24     = goldRate?.rate_24k || 0;
  const goldChange      = goldRate?.change_from_yesterday || 0;
  const goldTrend       = goldRate?.trend || 'stable';

  /* activity feed */
  const activityTone = (item) => {
    if (item.type === 'settlement') return t.accent;
    if (item.type === 'entry')      return t.blue;
    return t.inkMute;
  };
  const activityIcon = (item) => {
    if (item.type === 'settlement') return '⇄';
    if (item.type === 'entry')      return '💎';
    return '•';
  };

  /* pipeline */
  const pipeline = [
    { label: 'Live',      path: '/command-center', active: true                       },
    { label: 'Today',     path: '/invoices',       count: todayCount                  },
    { label: 'Pending',   path: '/gst-queue',      count: pendingCount                },
    { label: 'Workshop',  path: '/orders',         count: workshopCount               },
    { label: 'Suppliers', path: '/ledger',         count: supplierDues.length         },
    { label: 'Cash Book', path: '/cash-flow'                                          },
    { label: "What's New", path: '/updates'                                          },
  ];

  return (
    <>
      <style>{`
        /* Skeleton shimmer via transform on a pseudo-element. Animating
           background-position repaints every frame, and a global shimmer
           keyframe here was overriding the transform-based one in
           InstallmentGrid.css. Renamed cc-shimmer to stop the collision. */
        .cc-skel { position: relative; overflow: hidden; background: #E2E8F0; }
        .cc-skel::before { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, transparent, #F6EFDD, transparent); transform: translateX(-100%); animation: cc-shimmer 1.4s ease-in-out infinite; }
        @keyframes cc-shimmer { 0%{transform:translateX(-100%)} 100%{transform:translateX(100%)} }
        @keyframes pulse-dot { 0%,100%{opacity:1} 50%{opacity:0.4} }

        /* Command Center responsive grid */
        .cc-kpi    { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:12px; margin-bottom:16px; }
        .cc-mid    { display:grid; grid-template-columns:repeat(3,1fr); gap:12px; margin-bottom:16px; }
        .cc-bot    { display:grid; grid-template-columns:2fr 1fr; gap:12px; }
        .cc-header { padding:10px 24px; }
        .cc-pipe   { padding:7px 24px; }
        .cc-body   { padding:20px 24px 40px; }
        .cc-mast   { display:flex; align-items:flex-end; justify-content:space-between; gap:16px; flex-wrap:wrap; }
        .cc-h1     { font-size:34px; }
        .cc-sub    { font-size:12.5px; }
        .cc-gold   { display:block; }
        .cc-hero-val { font-size:36px; }
        .cc-kpi-val  { font-size:28px; }
        .cc-hdr-btns { display:flex; gap:8px; align-items:center; }
        .cc-main-dash-btn { display:flex; }

        @media (max-width: 768px) {
          .cc-mid  { grid-template-columns:1fr; }
          .cc-bot  { grid-template-columns:1fr; }
          .cc-header { padding:8px 14px; }
          .cc-pipe   { padding:6px 14px; }
          .cc-body   { padding:14px 14px 24px; }
          .cc-mast   { flex-direction:column; align-items:flex-start; gap:10px; }
          .cc-h1     { font-size:26px; }
          .cc-sub    { font-size:11.5px; }
          .cc-gold   { display:none; }
          .cc-hero-val { font-size:28px; }
          .cc-kpi-val  { font-size:22px; }
          .cc-main-dash-btn { display:none; }
        }

        @media (max-width: 480px) {
          .cc-kpi  { grid-template-columns:repeat(2,1fr); }
          .cc-h1   { font-size:22px; }
        }
      `}</style>
      <AppLayout>
        <div style={{ background: t.bg, minHeight: '100vh', fontFamily: '"Space Grotesk", system-ui, sans-serif', color: t.ink }}>

          {/* ── Header ── */}
          <div className="cc-header" style={{ background: t.headerBg, borderBottom: `1px solid ${t.rule}`, display: 'flex', alignItems: 'center', gap: 8, position: 'sticky', top: 0, zIndex: 10 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: t.ink, display: 'flex', alignItems: 'center', gap: 10 }}>
                Command Center
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 9.5, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: t.accentSoft, color: t.accent, border: `1px solid ${t.accent}33` }}>
                  <span style={{ width: 5, height: 5, borderRadius: '50%', background: t.accent, animation: 'pulse-dot 1.5s infinite' }} />
                  LIVE
                </span>
              </div>
              <div style={{ fontSize: 11, color: t.inkMute, marginTop: 1 }}>
                {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              </div>
            </div>

            <button
              className="flex items-center gap-1.5"
              onClick={() => navigate('/dashboard')}
              style={{ padding: '7px 14px', borderRadius: 8, background: 'transparent', color: t.inkMute, border: `1px solid ${t.rule}`, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}
            >
              ←<span className="hidden sm:inline"> Dashboard</span>
            </button>

            <AISearch firmId={firm} />

            <button onClick={() => navigate('/pos')} style={{ padding: '7px 16px', borderRadius: 8, background: t.accent, color: '#fff', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}>
              + New Invoice
            </button>
            <button onClick={fetchAll} title="Refresh" style={{ width: 34, height: 34, borderRadius: 8, border: `1px solid ${t.rule}`, background: t.card, color: t.inkSoft, cursor: 'pointer', fontSize: 14, display: 'grid', placeItems: 'center' }}>
              ↻
            </button>
            <button onClick={toggleMode} style={{ width: 34, height: 34, borderRadius: 8, border: `1px solid ${t.rule}`, background: t.card, color: t.inkSoft, cursor: 'pointer', fontSize: 15, display: 'grid', placeItems: 'center' }}>
              {mode === 'dark' ? '☀' : '☾'}
            </button>
          </div>

          {/* ── Pipeline bar ── */}
          <div className="cc-pipe" style={{ background: t.headerBg, borderBottom: `1px solid ${t.rule}`, display: 'flex', alignItems: 'center', gap: 2, overflowX: 'auto' }}>
            {pipeline.map((s, i) => (
              <React.Fragment key={s.label}>
                <button
                  onClick={() => navigate(s.path)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px',
                    borderRadius: 7, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                    background: (s.active || location.pathname === s.path) ? t.accent : 'transparent',
                    color: (s.active || location.pathname === s.path) ? '#fff' : t.inkMute,
                    fontWeight: (s.active || location.pathname === s.path) ? 700 : 500, fontSize: 12, whiteSpace: 'nowrap',
                  }}
                >
                  <span style={{ width: 16, height: 16, borderRadius: '50%', background: (s.active || location.pathname === s.path) ? 'rgba(0,0,0,.18)' : t.ruleSoft, display: 'grid', placeItems: 'center', fontSize: 9, fontWeight: 700, color: 'inherit', flexShrink: 0 }}>{i + 1}</span>
                  {s.label}
                  {s.count != null && s.count > 0 && (
                    <span style={{ background: (s.active || location.pathname === s.path) ? 'rgba(0,0,0,.15)' : t.ruleSoft, padding: '1px 7px', borderRadius: 999, fontSize: 10, fontWeight: 700 }}>{s.count}</span>
                  )}
                </button>
                {i < pipeline.length - 1 && <span style={{ color: t.inkFaint, fontSize: 10, flexShrink: 0 }}>›</span>}
              </React.Fragment>
            ))}
            <div style={{ flex: 1 }} />
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 10, color: t.inkFaint, fontFamily: 'ui-monospace, monospace', flexShrink: 0 }}>
              {weather && (
                <span style={{ fontFamily: 'system-ui, sans-serif', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span>{weather.icon} {weather.temp}°C</span>
                  <span style={{ color: t.rule }}>·</span>
                </span>
              )}
              {new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>

          {/* ── Body ── */}
          <div className="cc-body">

            {/* Editorial masthead */}
            <div className="cc-mast" style={{ borderBottom: `2px solid ${t.sectionRule}`, paddingBottom: 14, marginBottom: 20 }}>
              <div style={{ flex: 1, minWidth: 260 }}>
                <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.22em', textTransform: 'uppercase', color: t.inkMute }}>The Daily Ledger</div>
                <h1 className="cc-h1" style={{ margin: '5px 0 0', fontFamily: 'Fraunces, Georgia, "Times New Roman", serif', fontWeight: 600, lineHeight: 1, color: t.ink }}>
                  {greeting ? `${greeting}, ${firstName}. ${greetingIcon}` : `Welcome, ${firstName}.`}
                </h1>
                {loading ? (
                  <div style={{ marginTop: 10 }}><Skeleton h={14} w="80%" /></div>
                ) : (
                  <p style={{ margin: '8px 0 0', fontSize: 12.5, color: t.inkMute, lineHeight: 1.6 }}>
                    Cash today:{' '}
                    <b style={{ color: t.ink }}>₹{fmt(todayAmount)}</b> across{' '}
                    <b style={{ color: t.ink }}>{todayCount} {todayCount === 1 ? 'invoice' : 'invoices'}</b>.{' '}
                    {cashPending > 0 && <><b style={{ color: t.amber }}>₹{fmt(cashPending)}</b> cash pending from suppliers. </>}
                    {goldPrice22 > 0 && <>Gold 22K at <b style={{ color: t.ink }}>₹{fmt(goldPrice22 * 10)}/10g</b>
                      {goldChange !== 0 && <span style={{ color: goldTrend === 'up' ? t.accent : t.danger }}>{goldTrend === 'up' ? ' ▲' : ' ▼'} ₹{fmt(Math.abs(goldChange))}</span>}.
                    </>}
                  </p>
                )}
              </div>
              {goldPrice22 > 0 && (
                <div className="cc-gold" onClick={() => navigate('/gold-rates')} role="button" style={{ cursor: 'pointer', textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontSize: 9.5, color: t.inkMute, letterSpacing: '0.2em', textTransform: 'uppercase', fontWeight: 700 }}>Gold · 22K · 10g</div>
                  <div style={{ fontFamily: 'Fraunces, Georgia, "Times New Roman", serif', fontSize: 32, fontWeight: 600, lineHeight: 1.1, color: t.ink, fontVariantNumeric: 'tabular-nums' }}>
                    ₹{fmt(goldPrice22 * 10)}
                  </div>
                  {goldChange !== 0 && (
                    <div style={{ fontSize: 11, color: goldTrend === 'up' ? t.accent : t.danger, fontWeight: 600, marginTop: 2 }}>
                      {goldTrend === 'up' ? '▲' : '▼'} ₹{fmt(Math.abs(goldChange))} today
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* ── KPI grid ── */}
            <div className="cc-kpi">

              {/* Hero sales card */}
              <div
                onClick={() => navigate('/invoices')}
                style={{ position: 'relative', overflow: 'hidden', borderRadius: 14, padding: 18, cursor: 'pointer', background: `linear-gradient(135deg, ${t.heroFrom} 0%, ${t.heroTo} 100%)`, border: `1px solid ${t.accent}40`, color: '#fff' }}
              >
                <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(circle at 100% 0%, rgba(255,255,255,.2), transparent 55%)' }} />
                <div style={{ position: 'relative' }}>
                  <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#A7F3D0', display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#A7F3D0', display: 'inline-block', animation: 'pulse-dot 2s infinite' }} />
                    Sales · Today
                  </div>
                  {loading ? <div style={{ marginTop: 8 }}><Skeleton h={36} w="70%" /></div> : (
                    <>
                      <div className="cc-hero-val" style={{ fontFamily: 'Fraunces, Georgia, "Times New Roman", serif', fontWeight: 600, marginTop: 4, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
                        ₹{fmt(todayAmount)}
                      </div>
                      <div style={{ fontSize: 11, color: '#D1FAE5', marginTop: 8 }}>
                        {todayCount} {todayCount === 1 ? 'invoice' : 'invoices'} · {todayStats?.today_finalized || 0} finalized
                      </div>
                    </>
                  )}
                </div>
              </div>

              {[
                {
                  label: 'Pending Bills',
                  value: pendingCount > 0 ? `${pendingCount}` : '—',
                  sub: pendingCount > 0 ? 'estimates to finalize' : 'all clear',
                  tone: pendingCount > 0 ? t.amber : t.accent,
                  icon: '⏱', path: '/gst-queue',
                },
                {
                  label: 'Cash Pending',
                  value: cashPending > 0 ? `₹${fmt(cashPending)}` : '—',
                  sub: cashPending > 0 ? 'from suppliers' : 'all settled',
                  tone: cashPending > 0 ? t.amber : t.accent,
                  icon: '◈', path: '/ledger',
                },
                {
                  label: 'Fine Pending',
                  value: finePending > 0 ? `${finePending.toFixed(3)}g` : '—',
                  sub: finePending > 0 ? 'gold to settle' : 'all settled',
                  tone: finePending > 0 ? t.amber : t.accent,
                  icon: '◇', path: '/ledger',
                },
                {
                  label: 'Workshop',
                  value: workshopCount > 0 ? String(workshopCount) : '—',
                  sub: workshopCount > 0 ? 'active orders' : 'no active orders',
                  tone: t.blue,
                  icon: '◐', path: '/orders',
                },
              ].map(k => (
                <div
                  key={k.label} onClick={() => navigate(k.path)}
                  style={{ ...card, cursor: 'pointer', position: 'relative', overflow: 'hidden', transition: 'transform .12s, box-shadow .12s' }}
                  onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 20px rgba(0,0,0,.08)'; }}
                  onMouseLeave={e => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = 'none'; }}
                >
                  <div style={{ position: 'absolute', top: -24, right: -24, width: 80, height: 80, borderRadius: '50%', background: k.tone, opacity: .07 }} />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase', color: t.inkMute }}>{k.label}</span>
                    <span style={{ width: 26, height: 26, borderRadius: 7, background: t.ruleSoft, display: 'grid', placeItems: 'center', fontSize: 13, color: k.tone }}>{k.icon}</span>
                  </div>
                  {loading ? <Skeleton h={28} w="60%" /> : (
                    <>
                      <div className="cc-kpi-val" style={{ fontFamily: 'Fraunces, Georgia, "Times New Roman", serif', fontWeight: 600, color: t.ink, lineHeight: 1.05, fontVariantNumeric: 'tabular-nums' }}>{k.value}</div>
                      <div style={{ fontSize: 11, color: t.inkMute, marginTop: 7 }}>{k.sub}</div>
                    </>
                  )}
                </div>
              ))}
            </div>

            {/* ── 3-col middle ── */}
            <div className="cc-mid">

              {/* Live activity — real data */}
              <div style={card}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                  <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: t.inkMute }}>Live Activity</span>
                  <button onClick={fetchAll} style={{ fontSize: 10, color: t.accent, background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}>Refresh</button>
                </div>
                {loading ? (
                  Array.from({ length: 5 }).map((_, i) => <div key={i} style={{ padding: '8px 0', borderBottom: `1px solid ${t.ruleSoft}` }}><Skeleton h={12} w="80%" /></div>)
                ) : activity.length === 0 ? (
                  <div style={{ fontSize: 12, color: t.inkMute, padding: '16px 0', textAlign: 'center' }}>No recent activity</div>
                ) : (
                  activity.slice(0, 6).map((r, i) => (
                    <div key={i} style={{ display: 'grid', gridTemplateColumns: '40px 7px 1fr', gap: 8, alignItems: 'start', padding: '7px 0', borderBottom: `1px solid ${t.ruleSoft}` }}>
                      <span style={{ fontSize: 10, color: t.inkFaint, fontFamily: 'ui-monospace, monospace', paddingTop: 2 }}>{fmtTime(r.date)}</span>
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: activityTone(r), boxShadow: `0 0 6px ${activityTone(r)}88`, marginTop: 4, flexShrink: 0 }} />
                      <div>
                        <div style={{ fontSize: 12, color: t.ink }}>{r.description}</div>
                        <div style={{ fontSize: 10, color: t.inkMute, marginTop: 1 }}>
                          {r.amount ? `₹${fmt(r.amount)} · ` : ''}{timeAgo(r.date)}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Watchlist — real pending estimates */}
              <div style={card}>
                <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: t.inkMute, marginBottom: 6 }}>Pending Estimates</div>
                <div style={{ fontFamily: 'Fraunces, Georgia, "Times New Roman", serif', fontWeight: 600, fontSize: 17, lineHeight: 1.2, color: t.ink, marginBottom: 12 }}>
                  {loading ? <Skeleton h={18} w="70%" /> : `${pendingCount} estimate${pendingCount !== 1 ? 's' : ''} to finalize`}
                </div>
                {loading ? (
                  Array.from({ length: 3 }).map((_, i) => <div key={i} style={{ padding: '8px 0', borderBottom: `1px dashed ${t.rule}` }}><Skeleton h={12} w="90%" /></div>)
                ) : estimates.length === 0 ? (
                  <div style={{ fontSize: 12, color: t.accent, padding: '12px 0', fontWeight: 600 }}>✓ All estimates cleared</div>
                ) : (
                  estimates.slice(0, 4).map((inv, i, a) => (
                    <div
                      key={inv.id}
                      onClick={() => navigate('/gst-queue')}
                      style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 4, padding: '8px 0', borderBottom: i < a.length - 1 ? `1px dotted ${t.rule}` : 'none', cursor: 'pointer' }}
                    >
                      <div>
                        <div style={{ fontSize: 12.5, fontWeight: 600, color: t.ink }}>{inv.customer_name || inv.customer?.name || 'Customer'}</div>
                        <div style={{ fontSize: 9.5, color: t.inkMute, fontFamily: 'ui-monospace, monospace' }}>{inv.invoice_number || inv.id?.slice(-8)}</div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontFamily: 'Fraunces, Georgia, serif', fontSize: 16, fontWeight: 600, color: t.amber, fontVariantNumeric: 'tabular-nums' }}>
                          ₹{fmt(inv.grand_total)}
                        </div>
                        <div style={{ fontSize: 9.5, color: t.inkMute, fontStyle: 'italic' }}>{timeAgo(inv.created_at)}</div>
                      </div>
                    </div>
                  ))
                )}
                <button onClick={() => navigate('/gst-queue')} style={{ marginTop: 10, fontSize: 11, color: t.accent, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 600 }}>
                  Open Pending Bills →
                </button>
              </div>

              {/* Workshop — real orders */}
              <div style={card}>
                <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: t.inkMute, marginBottom: 6 }}>Workshop Orders</div>
                <div style={{ fontFamily: 'Fraunces, Georgia, "Times New Roman", serif', fontWeight: 600, fontSize: 17, lineHeight: 1.2, color: t.ink, marginBottom: 12 }}>
                  {loading ? <Skeleton h={18} w="60%" /> : `${workshopCount} active order${workshopCount !== 1 ? 's' : ''}`}
                </div>
                {loading ? (
                  Array.from({ length: 4 }).map((_, i) => <div key={i} style={{ padding: '8px 0', borderBottom: `1px dashed ${t.rule}` }}><Skeleton h={12} w="80%" /></div>)
                ) : orders.length === 0 ? (
                  <div style={{ fontSize: 12, color: t.accent, padding: '12px 0', fontWeight: 600 }}>✓ Workshop clear</div>
                ) : (
                  orders.slice(0, 4).map((ord, i, a) => {
                    const items = ord.items || [];
                    const done = items.filter(x => x.status === 'completed').length;
                    const total = Math.max(items.length, 1);
                    const isOverdue = ord.expected_delivery_date && new Date(ord.expected_delivery_date) < new Date();
                    return (
                      <div
                        key={ord.id}
                        onClick={() => navigate(`/orders/${ord.id}`)}
                        style={{ padding: '7px 0', borderBottom: i < a.length - 1 ? `1px dotted ${t.rule}` : 'none', cursor: 'pointer' }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 5 }}>
                          <span style={{ fontSize: 12.5, fontWeight: 600, color: t.ink }}>
                            {ord.customer_name || ord.customer?.name || 'Customer'}
                            {isOverdue && <span style={{ color: t.danger, marginLeft: 6, fontSize: 10, fontWeight: 600 }}>· overdue</span>}
                          </span>
                          <span style={{ fontSize: 10, color: t.inkMute, fontFamily: 'ui-monospace, monospace' }}>
                            {ord.expected_delivery_date ? new Date(ord.expected_delivery_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '—'}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: 3 }}>
                          {Array.from({ length: Math.min(total, 8) }).map((_, j) => (
                            <div key={j} style={{ flex: 1, height: 4, borderRadius: 1, background: j < done ? (isOverdue ? t.danger : t.accent) : t.ruleSoft }} />
                          ))}
                        </div>
                        <div style={{ fontSize: 9.5, color: t.inkMute, marginTop: 3 }}>{done}/{total} items · {ord.order_number || ord.id?.slice(-6)}</div>
                      </div>
                    );
                  })
                )}
                <button onClick={() => navigate('/orders/karigar')} style={{ marginTop: 10, fontSize: 11, color: t.blue, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 600 }}>
                  Open Karigar View →
                </button>
              </div>
            </div>

            {/* ── Bring Back Challans (new section) ── */}
            {user?.role === 'admin' && (
              <div style={card}>
                <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: t.inkMute, marginBottom: 6 }}>Bring Back Challans</div>
                <div style={{ fontFamily: 'Fraunces, Georgia, "Times New Roman", serif', fontWeight: 600, fontSize: 17, lineHeight: 1.2, color: t.ink, marginBottom: 12 }}>
                  {loading ? <Skeleton h={18} w="60%" /> : `${challanPending} pending deliver${challanPending !== 1 ? 'ies' : 'y'}`}
                </div>
                {loading ? (
                  Array.from({ length: 3 }).map((_, i) => <div key={i} style={{ padding: '8px 0', borderBottom: `1px dashed ${t.rule}` }}><Skeleton h={12} w="85%" /></div>)
                ) : challans.length === 0 ? (
                  <div style={{ fontSize: 12, color: t.accent, padding: '12px 0', fontWeight: 600 }}>✓ All challans delivered</div>
                ) : (
                  challans.slice(0, 4).map((ch, i, a) => (
                    <div
                      key={ch.id}
                      onClick={() => navigate(`/bring-back-challan/${ch.id}`)}
                      style={{ padding: '7px 0', borderBottom: i < a.length - 1 ? `1px dotted ${t.rule}` : 'none', cursor: 'pointer' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
                        <span style={{ fontSize: 12.5, fontWeight: 600, color: t.ink }}>{ch.supplier_name}</span>
                        <span style={{ fontSize: 10, color: t.inkMute, fontFamily: 'ui-monospace, monospace' }}>{ch.challan_number}</span>
                      </div>
                      <div style={{ fontSize: 9.5, color: t.inkMute }}>
                        {(ch.items || []).length} item{(ch.items || []).length !== 1 ? 's' : ''} · 
                        {(ch.items || []).reduce((s, it) => s + (parseFloat(it.weight_grams) || 0), 0).toFixed(1)}g ·
                        {ch.delivery_person_name}
                      </div>
                    </div>
                  ))
                )}
                <button onClick={() => navigate('/bring-back-challan')} style={{ marginTop: 10, fontSize: 11, color: t.accent, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 600 }}>
                  View All Challans →
                </button>
              </div>
            )}

            {/* ── Bottom row ── */}
            <div className="cc-bot">

              {/* Sales sparkline placeholder — real data when history API available */}
              <div style={card}>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 10 }}>
                  <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: t.inkMute }}>Today at a Glance</span>
                  <span style={{ fontSize: 11, color: t.inkMute }}>
                    {loading ? '' : `${todayCount} bills · ₹${fmt(todayAmount)}`}
                  </span>
                </div>
                {loading ? <Skeleton h={80} /> : (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 12, marginBottom: 4 }}>
                      {[
                        { label: 'Finalized', value: todayStats?.today_finalized || 0, unit: 'invoices', color: t.accent },
                        { label: 'Drafts', value: todayStats?.pending_drafts || 0, unit: 'pending', color: t.blue },
                        { label: 'Estimates', value: pendingCount, unit: 'to bill', color: t.amber },
                        { label: 'Total Bills', value: todayStats?.total_invoices || 0, unit: 'all time', color: t.inkMute },
                      ].map(s => (
                        <div key={s.label} style={{ background: t.ruleSoft, borderRadius: 10, padding: '12px 14px' }}>
                          <div style={{ fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.14em', color: t.inkMute }}>{s.label}</div>
                          <div style={{ fontFamily: 'Fraunces, Georgia, serif', fontSize: 26, fontWeight: 600, color: s.color, fontVariantNumeric: 'tabular-nums', lineHeight: 1.1, marginTop: 2 }}>{s.value}</div>
                          <div style={{ fontSize: 10, color: t.inkMute }}>{s.unit}</div>
                        </div>
                      ))}
                    </div>
                    {goldPrice22 > 0 && goldPrice24 > 0 && (
                      <div style={{ background: t.ruleSoft, borderRadius: 10, padding: '10px 14px', marginTop: 8, display: 'flex', gap: 24 }}>
                        {[
                          { label: '24K / 10g', value: goldPrice24 * 10 },
                          { label: '22K / 10g', value: goldPrice22 * 10 },
                          { label: '22K / gram', value: goldPrice22 },
                        ].map(g => (
                          <div key={g.label}>
                            <div style={{ fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.14em', color: t.inkMute }}>{g.label}</div>
                            <div style={{ fontFamily: 'Fraunces, Georgia, serif', fontSize: 18, fontWeight: 600, color: t.amber, fontVariantNumeric: 'tabular-nums' }}>₹{fmt(g.value)}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* Alert */}
                {!loading && pendingCount > 0 && (
                  <div style={{ background: mode === 'dark' ? 'rgba(245,158,11,.1)' : '#FFFBEB', border: `1px solid ${mode === 'dark' ? 'rgba(245,158,11,.35)' : '#FCD34D'}`, borderRadius: 14, padding: 14 }}>
                    <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: t.amber }}>⚠ Needs Attention</div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: t.ink, marginTop: 5, lineHeight: 1.4 }}>
                      {pendingCount} estimate{pendingCount !== 1 ? 's' : ''} — ₹{fmt(cashPending || 0)} unbilled.
                    </div>
                    <button onClick={() => navigate('/gst-queue')} style={{ marginTop: 10, width: '100%', padding: '8px 12px', borderRadius: 8, background: t.amber, color: '#1F1300', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                      Review Pending Bills
                    </button>
                  </div>
                )}

                {/* Supplier dues — one row per supplier that still owes metal or cash */}
                <div style={card}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                    <span style={{ fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.16em', color: t.inkMute }}>
                      Supplier Dues
                    </span>
                    <button
                      onClick={() => navigate('/ledger')}
                      style={{ fontSize: 10, color: t.accent, background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700 }}
                    >
                      Open ledger →
                    </button>
                  </div>

                  {loading ? (
                    Array.from({ length: 3 }).map((_, i) => (
                      <div key={i} style={{ padding: '7px 0', borderBottom: `1px solid ${t.ruleSoft}` }}>
                        <Skeleton h={12} w="85%" />
                      </div>
                    ))
                  ) : supplierDues.length === 0 ? (
                    <div style={{ fontSize: 12, color: t.accent, fontWeight: 600, padding: '8px 0' }}>
                      ✓ Every supplier is settled
                    </div>
                  ) : (
                    <>
                      {supplierDues.slice(0, 4).map((row) => (
                        <button
                          key={row.supplier_id}
                          onClick={() => navigate(`/ledger?supplier=${row.supplier_id}`)}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '1fr auto',
                            gap: 8,
                            alignItems: 'center',
                            width: '100%',
                            textAlign: 'left',
                            padding: '8px 0',
                            borderTop: 'none',
                            borderRight: 'none',
                            borderLeft: 'none',
                            borderBottom: `1px solid ${t.ruleSoft}`,
                            background: 'transparent',
                            cursor: 'pointer',
                            fontFamily: 'inherit',
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = t.accentSoft; }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                        >
                          <span style={{ fontSize: 12, color: t.ink, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {row.supplier_name}
                          </span>
                          <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11, color: t.inkMute, textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {row.total_fine_pending > 0.01 && (
                              <span style={{ color: t.ink, fontWeight: 700 }}>
                                {row.total_fine_pending.toFixed(3)}g
                              </span>
                            )}
                            {row.total_fine_pending > 0.01 && row.total_cash_pending > 0.01 && ' · '}
                            {row.total_cash_pending > 0.01 && (
                              <span style={{ color: t.inkSoft }}>₹{fmt(row.total_cash_pending)}</span>
                            )}
                          </span>
                        </button>
                      ))}
                      {supplierDues.length > 4 && (
                        <button
                          onClick={() => navigate('/ledger')}
                          style={{ marginTop: 8, width: '100%', padding: '7px 10px', borderRadius: 8, background: t.ruleSoft, border: `1px solid ${t.cardBorder}`, color: t.ink, fontSize: 11.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
                        >
                          +{supplierDues.length - 4} more supplier{supplierDues.length - 4 !== 1 ? 's' : ''} owing
                        </button>
                      )}
                    </>
                  )}
                </div>

                {/* Quick actions */}
                <div style={{ ...card, flex: 1 }}>
                  <div style={{ fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.16em', color: t.inkMute, marginBottom: 10 }}>Quick Actions</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
                    {[
                      { label: 'POS',           icon: '₹',  color: t.accent,   path: '/pos'           },
                      { label: 'New Order',     icon: '+',  color: t.blue,     path: '/orders/new'    },
                      { label: 'Advance',       icon: '◈',  color: t.amber,    path: '/advance-money' },
                      { label: 'Settlement',    icon: '⇄',  color: t.accent,   path: '/settlement'    },
                      { label: 'Supplier Ledger', icon: '◇', color: t.amber,   path: '/ledger'        },
                      { label: 'Customers',     icon: '👥', color: t.blue,     path: '/customers'     },
                      { label: 'Reports',       icon: '📊', color: t.inkMute,  path: '/reports'       },
                      { label: 'HUID Manager',  icon: '🏷',  color: t.accent,   path: '/huid-manager'  },
                      { label: 'Stock Report',  icon: '▦',  color: t.amber,    path: '/stock/report'  },
                      { label: 'System Ops',    icon: '⚙',  color: t.blue,     path: '/system-ops'    },
                      { label: 'Purge',         icon: '🗑',  color: t.amber,    path: '/supplier-purge'},
                      { label: 'Gallery',       icon: '🖼',  color: t.accent,   path: '/supplier-gallery' },
                    ].map(q => (
                      <button key={q.label} onClick={() => navigate(q.path)} style={{
                        display: 'flex', alignItems: 'center', gap: 8, padding: '9px 10px',
                        background: t.ruleSoft, border: `1px solid ${t.cardBorder}`, borderRadius: 8,
                        color: t.ink, fontSize: 12, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit',
                        transition: 'background .12s',
                      }}
                        onMouseEnter={e => e.currentTarget.style.background = t.accentSoft}
                        onMouseLeave={e => e.currentTarget.style.background = t.ruleSoft}
                      >
                        <span style={{ width: 22, height: 22, borderRadius: 5, background: `${q.color}22`, color: q.color, display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 11, flexShrink: 0 }}>
                          {q.icon}
                        </span>
                        {q.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </AppLayout>
    </>
  );
}
