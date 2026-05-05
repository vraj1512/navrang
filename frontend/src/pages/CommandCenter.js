import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import apiClient from '../utils/api';
import AppLayout from '../components/AppLayout';

/* ─── Design tokens ─────────────────────────────────────────────────────── */
function tok(mode) {
  if (mode === 'dark') return {
    bg: '#0F172A', card: '#1E293B', cardBorder: 'rgba(255,255,255,.07)',
    rule: 'rgba(255,255,255,.08)', ruleSoft: 'rgba(255,255,255,.04)',
    ink: '#F8FAFC', inkSoft: '#CBD5E1', inkMute: '#94A3B8', inkFaint: '#64748B',
    accent: '#10B981', accentSoft: 'rgba(16,185,129,.12)',
    amber: '#FBBF24', amberSoft: 'rgba(245,158,11,.12)',
    danger: '#F87171', blue: '#60A5FA',
    heroFrom: '#064E3B', heroTo: '#059669',
    headerBg: '#0F172A', sectionRule: '#F8FAFC',
  };
  return {
    bg: '#F1F5F9', card: '#FFFFFF', cardBorder: '#E2E8F0',
    rule: '#E2E8F0', ruleSoft: '#F1F5F9',
    ink: '#0F172A', inkSoft: '#374151', inkMute: '#64748B', inkFaint: '#94A3B8',
    accent: '#059669', accentSoft: '#ECFDF5',
    amber: '#D97706', amberSoft: '#FFFBEB',
    danger: '#DC2626', blue: '#2563EB',
    heroFrom: '#047857', heroTo: '#10B981',
    headerBg: '#FFFFFF', sectionRule: '#0F172A',
  };
}

/* ─── Sparkline ─────────────────────────────────────────────────────────── */
function Sparkline({ data, color }) {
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
  const max = Math.max(...data);
  return (
    <svg viewBox="0 0 560 80" style={{ width: '100%', height: 80 }}>
      {data.map((v, i) => {
        const x = (i / data.length) * 560 + 2;
        const w = (560 / data.length) - 5;
        const h = (v / max) * 68;
        return <rect key={i} x={x} y={74 - h} width={w} height={h} rx={2} fill={i === data.length - 1 ? accent : muted} />;
      })}
      <line x1="0" y1="74" x2="560" y2="74" stroke="currentColor" strokeWidth="0.5" opacity="0.15" />
    </svg>
  );
}

/* ─── Main ──────────────────────────────────────────────────────────────── */
export default function CommandCenter() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem('cc_theme') || 'light'; } catch { return 'light'; }
  });
  const [metrics, setMetrics] = useState(null);
  const [goldRate, setGoldRate] = useState(null);

  const firstName = (user?.full_name || user?.username || 'Admin').split(' ')[0];

  const fetchData = useCallback(async () => {
    const [a, b, c] = await Promise.allSettled([
      apiClient.get('/billing/today-stats'),
      apiClient.get('/analytics/dashboard-metrics'),
      apiClient.get('/gold-rates/today'),
    ]);
    const stats = a.status === 'fulfilled' ? a.value.data : {};
    const met   = b.status === 'fulfilled' ? b.value.data : {};
    const gold  = c.status === 'fulfilled' ? c.value.data : {};
    setMetrics({ ...stats, ...met });
    setGoldRate(gold);
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const toggleMode = () => {
    const next = mode === 'dark' ? 'light' : 'dark';
    setMode(next);
    try { localStorage.setItem('cc_theme', next); } catch {}
  };

  const t = tok(mode);
  const fmt = n => new Intl.NumberFormat('en-IN').format(Math.round(n));

  /* derived values — design data as fallback */
  const todayAmount   = metrics?.today_amount      || 642300;
  const todayCount    = metrics?.today_count        || 11;
  const cashPending   = metrics?.cash_pending       || 118400;
  const pendingCount  = metrics?.pending_estimates  || 4;
  const finePending   = metrics?.fine_pending       || 124.38;
  const workshopCount = metrics?.active_orders      || 17;
  const goldPrice     = goldRate?.rate_22k || 74820;
  const goldPct       = goldRate?.change_percent    || 0.4;

  const activity = [
    { time: '11:42', who: 'Priya',    act: 'finalized invoice',         sub: `₹38,200 · UPI`,             tone: t.accent },
    { time: '11:36', who: 'Workshop', act: 'order marked ready',         sub: 'Suresh K. · 22K bangle',    tone: t.blue   },
    { time: '11:28', who: 'Auto',     act: 'gold rate updated',          sub: `₹${fmt(goldPrice)}/10g`,    tone: t.amber  },
    { time: '11:14', who: 'Admin',    act: 'approved estimate',          sub: '₹14,800 · Shah, B.',         tone: t.accent },
    { time: '10:58', who: 'Priya',    act: 'advance receipt created',    sub: 'ADV-318 · ₹50,000',          tone: t.amber  },
    { time: '10:42', who: 'System',   act: '3 payment reminders queued', sub: 'overdue 30+ days',           tone: t.danger },
  ];

  const watchlist = [
    { name: 'Mehta, Hiren',   id: 'EST-2451', amt: '₹38,200', age: '2d' },
    { name: 'Patel, Krishna', id: 'EST-2454', amt: '₹52,000', age: '1d' },
    { name: 'Shah, Bhavna',   id: 'EST-2459', amt: '₹14,800', age: '6h' },
    { name: 'Joshi, R.',      id: 'EST-2460', amt: '₹13,400', age: '3h' },
  ];

  const workshop = [
    { name: 'Suresh K.', n: 6, due: '02 May', late: 0 },
    { name: 'Vikram J.', n: 4, due: '04 May', late: 1 },
    { name: 'Rajesh M.', n: 3, due: '06 May', late: 0 },
    { name: 'Anil P.',   n: 4, due: '09 May', late: 0 },
  ];

  const salesData = [42, 38, 51, 47, 60, 35, 28, 55, 62, 48, 70, 58, 64, 80];

  const pipeline = [
    { label: 'Live',      path: '/command-center', active: true                    },
    { label: 'Today',     path: '/invoices',        count: todayCount               },
    { label: 'Pending',   path: '/gst-queue',       count: pendingCount             },
    { label: 'Workshop',  path: '/orders',          count: workshopCount            },
    { label: 'Cash Book', path: '/cash-flow'                                       },
  ];

  /* ── styles ── */
  const card = {
    background: t.card, borderRadius: 14,
    border: `1px solid ${t.cardBorder}`, padding: 16,
  };

  return (
    <AppLayout>
      <div style={{ background: t.bg, minHeight: '100vh', fontFamily: '"Space Grotesk", system-ui, sans-serif', color: t.ink }}>

        {/* ── Top header bar ── */}
        <div style={{ background: t.headerBg, borderBottom: `1px solid ${t.rule}`, padding: '10px 24px', display: 'flex', alignItems: 'center', gap: 12, position: 'sticky', top: 0, zIndex: 10 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: t.ink, display: 'flex', alignItems: 'center', gap: 10 }}>
              Command Center
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 9.5, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: t.accentSoft, color: t.accent, border: `1px solid ${t.accent}33` }}>
                <span style={{ width: 5, height: 5, borderRadius: '50%', background: t.accent, boxShadow: `0 0 7px ${t.accent}` }} />
                LIVE
              </span>
            </div>
            <div style={{ fontSize: 11, color: t.inkMute, marginTop: 1 }}>
              {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
            </div>
          </div>

          <button onClick={() => navigate('/pos')} style={{ padding: '7px 16px', borderRadius: 8, background: t.accent, color: '#fff', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}>
            + New Invoice
          </button>
          <button onClick={toggleMode} style={{ width: 34, height: 34, borderRadius: 8, border: `1px solid ${t.rule}`, background: t.card, color: t.inkSoft, cursor: 'pointer', fontSize: 15, display: 'grid', placeItems: 'center' }}>
            {mode === 'dark' ? '☀' : '☾'}
          </button>
        </div>

        {/* ── Pipeline bar ── */}
        <div style={{ background: t.headerBg, borderBottom: `1px solid ${t.rule}`, padding: '7px 24px', display: 'flex', alignItems: 'center', gap: 2, overflowX: 'auto' }}>
          {pipeline.map((s, i) => (
            <React.Fragment key={s.label}>
              <button
                onClick={() => navigate(s.path)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px',
                  borderRadius: 7, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                  background: s.active ? t.accent : 'transparent',
                  color: s.active ? '#fff' : t.inkMute,
                  fontWeight: s.active ? 700 : 500, fontSize: 12, whiteSpace: 'nowrap',
                }}
              >
                <span style={{ width: 16, height: 16, borderRadius: '50%', background: s.active ? 'rgba(0,0,0,.18)' : t.ruleSoft, display: 'grid', placeItems: 'center', fontSize: 9, fontWeight: 700, color: 'inherit', flexShrink: 0 }}>{i + 1}</span>
                {s.label}
                {s.count !== undefined && (
                  <span style={{ background: s.active ? 'rgba(0,0,0,.15)' : t.ruleSoft, padding: '1px 7px', borderRadius: 999, fontSize: 10, fontWeight: 700 }}>{s.count}</span>
                )}
              </button>
              {i < pipeline.length - 1 && <span style={{ color: t.inkFaint, fontSize: 10, flexShrink: 0 }}>›</span>}
            </React.Fragment>
          ))}
          <div style={{ flex: 1 }} />
          <span style={{ fontSize: 10, color: t.inkFaint, fontFamily: 'ui-monospace, monospace', flexShrink: 0 }}>
            {new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>

        {/* ── Scrollable body ── */}
        <div style={{ padding: '20px 24px 40px' }}>

          {/* Editorial masthead */}
          <div style={{ borderBottom: `2px solid ${t.sectionRule}`, paddingBottom: 14, marginBottom: 20, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 260 }}>
              <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.22em', textTransform: 'uppercase', color: t.inkMute }}>The Daily Ledger</div>
              <h1 style={{ margin: '5px 0 0', fontFamily: '"Cormorant Garamond", Georgia, serif', fontWeight: 600, fontSize: 34, lineHeight: 1, color: t.ink }}>
                Good morning, {firstName}.
              </h1>
              <p style={{ marginTop: 7, fontSize: 12, color: t.inkMute, lineHeight: 1.6, maxWidth: 560, margin: '7px 0 0' }}>
                Cash today: <b style={{ color: t.ink }}>₹{fmt(todayAmount)}</b> across <b style={{ color: t.ink }}>{todayCount} invoices</b>.{' '}
                <b style={{ color: t.amber }}>₹{fmt(cashPending)}</b> pending in {pendingCount} estimates.{' '}
                Gold at <b style={{ color: t.ink }}>₹{fmt(goldPrice)}/10g</b>
                {goldPct > 0 && <span style={{ color: t.accent }}> ▲ {goldPct.toFixed(2)}%</span>}.
              </p>
            </div>
            <div style={{ textAlign: 'right', flexShrink: 0 }}>
              <div style={{ fontSize: 9.5, color: t.inkMute, letterSpacing: '0.2em', textTransform: 'uppercase', fontWeight: 700 }}>Gold · 22K · 10g</div>
              <div style={{ fontFamily: '"Cormorant Garamond", Georgia, serif', fontSize: 32, fontWeight: 600, lineHeight: 1.05, color: t.ink, fontVariantNumeric: 'tabular-nums' }}>
                ₹{fmt(goldPrice)}
              </div>
              {goldPct > 0 && <div style={{ fontSize: 11, color: t.accent, fontWeight: 600, marginTop: 2 }}>▲ {goldPct.toFixed(2)}%</div>}
            </div>
          </div>

          {/* KPI grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 16 }}>

            {/* Hero sales */}
            <div onClick={() => navigate('/invoices')} style={{
              position: 'relative', overflow: 'hidden', borderRadius: 14, padding: 18, cursor: 'pointer',
              background: `linear-gradient(135deg, ${t.heroFrom} 0%, ${t.heroTo} 100%)`,
              border: `1px solid ${t.accent}40`, color: '#fff', gridColumn: 'span 1',
            }}>
              <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(circle at 100% 0%, rgba(255,255,255,.2), transparent 55%)' }} />
              <div style={{ position: 'relative' }}>
                <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#A7F3D0', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#A7F3D0', display: 'inline-block' }} />
                  Sales · Today
                </div>
                <div style={{ fontFamily: '"Cormorant Garamond", Georgia, serif', fontWeight: 600, fontSize: 36, marginTop: 4, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
                  ₹{fmt(todayAmount)}
                </div>
                <div style={{ display: 'flex', gap: 12, marginTop: 8, fontSize: 11, color: '#D1FAE5' }}>
                  <span>{todayCount} invoices</span>
                  <span style={{ opacity: 0.5 }}>·</span>
                  <span>↑ 18% vs yesterday</span>
                </div>
                <div style={{ marginTop: 10 }}>
                  <Sparkline data={[40, 35, 52, 48, 61, 38, 30, 58, 64, 50, 72, 60, 66, 82]} color="#fff" />
                </div>
              </div>
            </div>

            {[
              { label: 'Pending Cash',  value: `₹${fmt(cashPending)}`,     sub: `${pendingCount} estimates`,     tone: t.amber,  icon: '⏱', path: '/gst-queue' },
              { label: 'Fine Pending',  value: `${finePending.toFixed(3)}g`, sub: '6 customers · 22K equiv',     tone: t.amber,  icon: '◇', path: '/ledger'    },
              { label: 'Workshop',      value: String(workshopCount),        sub: '3 due this week',             tone: t.blue,   icon: '◐', path: '/orders'    },
            ].map(k => (
              <div key={k.label} onClick={() => navigate(k.path)} style={{
                ...card, cursor: 'pointer', position: 'relative', overflow: 'hidden',
                transition: 'transform .12s, box-shadow .12s',
              }}
                onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 20px rgba(0,0,0,.08)'; }}
                onMouseLeave={e => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = 'none'; }}
              >
                <div style={{ position: 'absolute', top: -24, right: -24, width: 80, height: 80, borderRadius: '50%', background: k.tone, opacity: .07 }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase', color: t.inkMute }}>{k.label}</span>
                  <span style={{ width: 26, height: 26, borderRadius: 7, background: t.ruleSoft, display: 'grid', placeItems: 'center', fontSize: 13, color: k.tone }}>{k.icon}</span>
                </div>
                <div style={{ fontFamily: '"Cormorant Garamond", Georgia, serif', fontSize: 28, fontWeight: 600, color: t.ink, lineHeight: 1.05, fontVariantNumeric: 'tabular-nums' }}>{k.value}</div>
                <div style={{ fontSize: 11, color: t.inkMute, marginTop: 7 }}>{k.sub}</div>
              </div>
            ))}
          </div>

          {/* 3-col middle */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 16 }}>

            {/* Live activity */}
            <div style={card}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: t.inkMute }}>Live Activity</span>
                <div style={{ display: 'flex', gap: 3 }}>
                  {['All', 'Sales', 'Orders'].map((tab, i) => (
                    <button key={tab} style={{ padding: '3px 9px', borderRadius: 6, fontSize: 10, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', border: 'none', background: i === 0 ? t.accentSoft : 'transparent', color: i === 0 ? t.accent : t.inkMute }}>{tab}</button>
                  ))}
                </div>
              </div>
              {activity.map((r, i) => (
                <div key={i} style={{ display: 'grid', gridTemplateColumns: '40px 7px 1fr', gap: 8, alignItems: 'start', padding: '7px 0', borderBottom: `1px solid ${t.ruleSoft}` }}>
                  <span style={{ fontSize: 10, color: t.inkFaint, fontFamily: 'ui-monospace, monospace', paddingTop: 2 }}>{r.time}</span>
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: r.tone, boxShadow: `0 0 6px ${r.tone}88`, marginTop: 4, flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: 12, color: t.inkSoft }}><b style={{ color: t.ink }}>{r.who}</b> {r.act}</div>
                    <div style={{ fontSize: 10, color: t.inkMute, marginTop: 1 }}>{r.sub}</div>
                  </div>
                </div>
              ))}
            </div>

            {/* Watchlist */}
            <div style={card}>
              <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: t.inkMute, marginBottom: 6 }}>The Watchlist</div>
              <div style={{ fontFamily: '"Cormorant Garamond", Georgia, serif', fontWeight: 600, fontSize: 17, lineHeight: 1.2, color: t.ink, marginBottom: 12 }}>
                {pendingCount} estimates awaiting finalization
              </div>
              {watchlist.map((r, i, a) => (
                <div key={r.id} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 4, padding: '8px 0', borderBottom: i < a.length - 1 ? `1px dotted ${t.rule}` : 'none' }}>
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: t.ink }}>{r.name}</div>
                    <div style={{ fontSize: 9.5, color: t.inkMute, fontFamily: 'ui-monospace, monospace' }}>{r.id}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontFamily: '"Cormorant Garamond", serif', fontSize: 16, fontWeight: 600, color: t.amber, fontVariantNumeric: 'tabular-nums' }}>{r.amt}</div>
                    <div style={{ fontSize: 9.5, color: t.inkMute, fontStyle: 'italic' }}>aged {r.age}</div>
                  </div>
                </div>
              ))}
              <button onClick={() => navigate('/gst-queue')} style={{ marginTop: 10, fontSize: 11, color: t.accent, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 600 }}>
                Open Pending Bills →
              </button>
            </div>

            {/* Workshop */}
            <div style={card}>
              <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: t.inkMute, marginBottom: 6 }}>The Workshop</div>
              <div style={{ fontFamily: '"Cormorant Garamond", Georgia, serif', fontWeight: 600, fontSize: 17, lineHeight: 1.2, color: t.ink, marginBottom: 12 }}>
                {workshopCount} active orders
              </div>
              {workshop.map((k, i, a) => (
                <div key={k.name} style={{ padding: '7px 0', borderBottom: i < a.length - 1 ? `1px dotted ${t.rule}` : 'none' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 5 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: t.ink }}>
                      {k.name}
                      {k.late > 0 && <span style={{ color: t.danger, marginLeft: 6, fontSize: 10, fontWeight: 600 }}>· {k.late} late</span>}
                    </span>
                    <span style={{ fontSize: 10, color: t.inkMute, fontFamily: 'ui-monospace, monospace' }}>{k.due}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 3 }}>
                    {Array.from({ length: 8 }).map((_, j) => (
                      <div key={j} style={{ flex: 1, height: 4, borderRadius: 1, background: j < k.n ? (j < k.late ? t.danger : t.ink) : t.ruleSoft }} />
                    ))}
                  </div>
                </div>
              ))}
              <button onClick={() => navigate('/orders/karigar')} style={{ marginTop: 10, fontSize: 11, color: t.blue, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 600 }}>
                Open Karigar View →
              </button>
            </div>
          </div>

          {/* Bottom row */}
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>

            {/* Sales chart */}
            <div style={card}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 10 }}>
                <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: t.inkMute }}>Daily Sales · Last 14 Days</span>
                <span style={{ fontSize: 11, color: t.inkMute }}>avg ₹5.18L</span>
              </div>
              <BarChart data={salesData} accent={t.accent} muted={mode === 'dark' ? '#334155' : '#CBD5E1'} />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, color: t.inkMute, fontFamily: 'ui-monospace, monospace', marginTop: 4 }}>
                <span>17 Apr</span><span>24 Apr</span><span>Today</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

              {/* Alert */}
              {pendingCount > 0 && (
                <div style={{ background: mode === 'dark' ? 'rgba(245,158,11,.1)' : '#FFFBEB', border: `1px solid ${mode === 'dark' ? 'rgba(245,158,11,.35)' : '#FCD34D'}`, borderRadius: 14, padding: 14 }}>
                  <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: t.amber }}>⚠ Needs Attention</div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: t.ink, marginTop: 5, lineHeight: 1.4 }}>
                    {pendingCount} estimates — ₹{fmt(cashPending)} unbilled.
                  </div>
                  <button onClick={() => navigate('/gst-queue')} style={{ marginTop: 10, width: '100%', padding: '8px 12px', borderRadius: 8, background: t.amber, color: '#1F1300', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                    Review Pending Bills
                  </button>
                </div>
              )}

              {/* Quick actions */}
              <div style={{ ...card, flex: 1 }}>
                <div style={{ fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.16em', color: t.inkMute, marginBottom: 10 }}>Quick Actions</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
                  {[
                    { label: 'POS',        icon: '₹',  color: t.accent, path: '/pos'           },
                    { label: 'New Order',  icon: '+',  color: t.blue,   path: '/orders/new'    },
                    { label: 'Advance',    icon: '◈',  color: t.amber,  path: '/advance-money' },
                    { label: 'Settlement', icon: '⇄',  color: t.accent, path: '/settlement'    },
                    { label: 'Customers',  icon: '👥', color: t.blue,   path: '/customers'     },
                    { label: 'Reports',    icon: '📊', color: t.inkMute,path: '/reports'       },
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
  );
}
