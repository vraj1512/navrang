import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, RefreshCw, AlertCircle, TrendingUp, DollarSign, Zap, BarChart2, BookOpen } from 'lucide-react';
import apiClient from '../utils/api';

const C2U = 0.01; // 1 credit = $0.01
const usd = (c) => (c == null || isNaN(c)) ? 0 : c * C2U;
const money = (n, dp = 2) =>
  (n == null || isNaN(n)) ? '–' :
  '$' + Number(n).toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp });
const fmtK = (n) => {
  if (n == null || isNaN(n)) return '–';
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  return String(Math.round(n));
};

function tierOf(ppm) {
  if (!ppm || ppm <= 0) return { k: 'none', label: '—' };
  if (ppm < 3) return { k: 'cheap', label: 'Cheap' };
  if (ppm <= 12) return { k: 'mid', label: 'Mid' };
  return { k: 'premium', label: 'Premium' };
}
function TierChip({ ppm }) {
  const t = tierOf(ppm);
  const cls = {
    cheap: 'bg-green-100 text-green-800',
    mid: 'bg-blue-100 text-blue-700',
    premium: 'bg-amber-100 text-amber-800',
    none: 'bg-gray-100 text-gray-500',
  }[t.k];
  return <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide ${cls}`}>{t.label}</span>;
}

function familyInfo(id) {
  const n = (id || '').toLowerCase();
  if (n.includes('image')) return 'Image generation only';
  if (n.includes('opus')) return 'Deepest reasoning. Complex architecture, tricky bugs, long multi-step logic.';
  if (n.includes('sonnet')) return 'Balanced workhorse. Best value for daily coding & ERP tasks.';
  if (n.includes('haiku')) return 'Fast & cheap. Simple edits, summaries, bulk classification.';
  if (n.includes('fable')) return 'Lightweight creative. Cheap drafts and short generations.';
  if (n.includes('codex') || n.includes('spark')) return 'OpenAI code model. Good for focused code generation.';
  if (n.startsWith('gpt')) return 'OpenAI alternative. Handy second opinion vs Claude.';
  return 'General purpose.';
}

function StatCard({ label, value, sub, gold }) {
  return (
    <div className={`rounded-xl border p-4 ${gold ? 'bg-[#5C0E1B] border-[#8A1414]' : 'bg-white border-[#F0E8D6]'}`}>
      <div className={`text-[11px] uppercase tracking-wide font-medium ${gold ? 'text-[#EBDCB6]/70' : 'text-[#9A8674]'}`}>{label}</div>
      <div className={`text-xl font-bold mt-1 tabular-nums ${gold ? 'text-[#EBDCB6]' : 'text-[#1F1612]'}`}>{value}</div>
      {sub && <div className={`text-[11px] mt-0.5 ${gold ? 'text-[#EBDCB6]/60' : 'text-[#9A8674]'}`}>{sub}</div>}
    </div>
  );
}

const PROJECTS = ['general', 'navrang', 'gattuwala', 'yugm', 'conclave', 'strixlab', 'emerald'];

function drawChart(canvas, snaps) {
  if (!canvas || !snaps || snaps.length < 2) return;
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth || 800, H = 180;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr);
  g.clearRect(0, 0, W, H);
  const base = snaps[0][1];
  const t0 = snaps[0][0];
  const xs = snaps.map(s => s[0] - t0);
  const ys = snaps.map(s => usd(s[1] - base));
  const xmax = Math.max(...xs, 1), ymax = Math.max(...ys, 0.001);
  const pL = 52, pR = 14, pT = 14, pB = 24;
  const X = x => pL + (x / xmax) * (W - pL - pR);
  const Y = y => H - pB - (y / ymax) * (H - pT - pB);
  g.strokeStyle = '#F0E8D6'; g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const yy = pT + i * (H - pT - pB) / 4;
    g.beginPath(); g.moveTo(pL, yy); g.lineTo(W - pR, yy); g.stroke();
    g.fillStyle = '#9A8674'; g.font = '10px -apple-system,sans-serif';
    g.fillText('$' + (ymax * (1 - i / 4)).toFixed(2), 4, yy + 3);
  }
  g.beginPath(); g.moveTo(X(xs[0]), Y(ys[0]));
  for (let i = 1; i < xs.length; i++) g.lineTo(X(xs[i]), Y(ys[i]));
  g.strokeStyle = '#C8A96E'; g.lineWidth = 2; g.stroke();
  g.lineTo(X(xs[xs.length - 1]), H - pB);
  g.lineTo(X(xs[0]), H - pB);
  g.closePath();
  g.fillStyle = 'rgba(200,169,110,.12)'; g.fill();
  g.fillStyle = '#5C0E1B'; g.font = 'bold 11px -apple-system,sans-serif';
  g.fillText(money(ys[ys.length - 1]) + ' tracked so far', pL + 6, pT + 12);
}

function topEntry(obj) {
  let best = null;
  Object.keys(obj || {}).forEach(k => { if (!best || obj[k] > best[1]) best = [k, obj[k]]; });
  return best;
}

export default function ApiCredits() {
  const navigate = useNavigate();
  const [usage, setUsage] = useState(null);
  const [models, setModels] = useState(null);
  const [hist, setHist] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [project, setProject] = useState('general');
  const [customProj, setCustomProj] = useState('');
  const [saved, setSaved] = useState(false);
  const [lastUpdated, setLastUpdated] = useState('');
  const chartRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const [uRes, mRes, hRes] = await Promise.all([
        apiClient.get('/tuftech/usage'),
        apiClient.get('/tuftech/models').catch(() => ({ data: { data: [] } })),
        apiClient.get('/tuftech/history').catch(() => ({ data: null })),
      ]);
      setUsage(uRes.data); setModels(mRes.data); setHist(hRes.data);
      if (hRes.data?.current_project) setProject(hRes.data.current_project);
      setErr(''); setLastUpdated(new Date().toLocaleTimeString());
    } catch (e) { setErr(e?.response?.data?.detail || e?.message || 'Failed to load'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (hist?.snapshots?.length > 1 && chartRef.current) drawChart(chartRef.current, hist.snapshots); }, [hist]);

  const saveProject = async (lbl) => {
    try { await apiClient.post('/tuftech/project', { label: lbl }); setSaved(true); setTimeout(() => setSaved(false), 1500); } catch { }
  };

  if (loading) return (
    <div className="min-h-screen bg-[#FBF8F1] flex items-center justify-center">
      <div className="animate-spin w-8 h-8 border-4 border-[#5C0E1B] border-t-transparent rounded-full" />
    </div>
  );

  const usedCr = usage?.total_usage || 0;
  const remCr = usage?.remaining || 0;
  const quotaCr = usage?.total_quota || 1;
  const usedPct = (usedCr / quotaCr) * 100;
  const barColor = usedPct >= 90 ? 'bg-red-500' : usedPct >= 70 ? 'bg-amber-500' : 'bg-green-600';
  const today = new Date().toLocaleDateString('en-CA');
  const todayCr = hist?.daily?.[today]?.credits || 0;
  const rows = (usage?.model_usage || []).filter(m => m.usage > 0).sort((a, b) => b.usage - a.usage);
  const useMap = {};
  rows.forEach(m => { const s = usd(m.usage); useMap[m.model_name] = { spent: s, count: m.count, tokens: m.tokens, ppm: m.tokens ? s / m.tokens * 1e6 : null }; });
  const allIds = [...new Set([...(models?.data || []).map(m => m.id), ...Object.keys(useMap)])];
  const sortedModels = allIds.sort((a, b) => { const ua = useMap[a], ub = useMap[b]; if (ua && ub) return ub.spent - ua.spent; if (ua) return -1; if (ub) return 1; return a.localeCompare(b); });
  const usedModels = rows.filter(m => m.tokens > 0).map(m => ({ name: m.model_name, ppm: usd(m.usage) / m.tokens * 1e6 })).sort((a, b) => a.ppm - b.ppm);
  const cheapest = usedModels[0], priciest = usedModels[usedModels.length - 1];
  const sonnetRec = usedModels.find(m => m.name.includes('sonnet')) || usedModels[Math.floor(usedModels.length / 2)];
  const opus = rows.find(m => m.model_name === 'claude-opus-4-8');
  const sonnetRow = rows.find(m => m.model_name === 'claude-sonnet-5');
  const projects = Object.keys(hist?.projects || {}).sort((a, b) => (hist.projects[b] || 0) - (hist.projects[a] || 0));
  const ptot = projects.reduce((s, k) => s + (hist?.projects[k] || 0), 0);
  const dailyDays = Object.keys(hist?.daily || {}).sort().reverse();
  let burnRate = null;
  if (hist?.first_ts && hist?.last_ts && hist.last_ts > hist.first_ts) {
    const hrs = (hist.last_ts - hist.first_ts) / 3600;
    burnRate = usd(hist.since_tracked_credits || 0) / Math.max(hrs, 1 / 60);
  }
  const isKnownProj = PROJECTS.includes(project);

  return (
    <div className="min-h-screen bg-[#FBF8F1]">
      <div className="max-w-5xl mx-auto px-4 py-6 pb-16">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate(-1)} className="p-2 rounded-lg hover:bg-[#F0E8D6] text-[#5C0E1B]"><ArrowLeft size={18} /></button>
            <div><h1 className="text-xl font-bold text-[#1F1612]">API Credits</h1>
              <p className="text-xs text-[#9A8674]">Tuftech proxy · {lastUpdated ? 'updated ' + lastUpdated : 'loading…'} · auto-refresh 15s</p></div>
          </div>
          <button onClick={load} className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[#F0E8D6] bg-white text-[#5C0E1B] text-sm hover:bg-[#FBF8F1]"><RefreshCw size={14} /> Refresh</button>
        </div>
        {err && <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{err}</div>}

        {/* Live Utilisation */}
        <div className="bg-white rounded-2xl border border-[#F0E8D6] p-5 mb-4 shadow-sm">
          <h2 className="text-[11px] font-bold uppercase tracking-widest text-[#5C0E1B] mb-3">Live Credit Utilisation</h2>
          <div className="flex items-baseline gap-3 mb-3 flex-wrap">
            <span className="text-4xl font-extrabold text-[#C8A96E] tabular-nums">{money(usd(remCr))}</span>
            <span className="text-[#9A8674]">remaining of <b className="text-[#1F1612]">{money(usd(quotaCr))}</b></span>
          </div>
          <div className="h-3 bg-[#F0E8D6] rounded-full overflow-hidden mb-1">
            <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${Math.min(100, usedPct).toFixed(1)}%` }} />
          </div>
          <div className="flex justify-between text-xs text-[#9A8674] mb-4"><span>{usedPct.toFixed(1)}% used</span><span>{(100 - usedPct).toFixed(1)}% left</span></div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatCard label="Total Spent" value={money(usd(usedCr))} sub={String(Math.round(usedCr)) + ' credits'} />
            <StatCard label="Remaining" value={money(usd(remCr))} sub={String(Math.round(remCr)) + ' credits'} />
            <StatCard label="Total Quota" value={money(usd(quotaCr))} sub={String(Math.round(quotaCr)) + ' credits'} />
            <StatCard label="Spent Today" value={money(usd(todayCr))} sub="saved · resets midnight" />
          </div>
          <p className="text-[11px] text-[#9A8674] mt-3">1 credit = <b>US$0.01</b>. One shared balance — every model draws from the same pot.</p>
        </div>

        {/* Project Tracker */}
        <div className="bg-white rounded-2xl border border-[#F0E8D6] p-5 mb-4 shadow-sm">
          <h2 className="text-[11px] font-bold uppercase tracking-widest text-[#5C0E1B] mb-3">Project Tracker</h2>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <label className="text-xs text-[#9A8674] uppercase tracking-wide">Active project</label>
            <select value={isKnownProj ? project : '__custom__'} onChange={e => { if (e.target.value === '__custom__') return; setProject(e.target.value); saveProject(e.target.value); }} className="border border-[#F0E8D6] rounded-lg px-3 py-1.5 text-sm text-[#1F1612] bg-[#FBF8F1]">
              {PROJECTS.map(p => <option key={p}>{p}</option>)}
              <option value="__custom__">+ custom…</option>
            </select>
            {!isKnownProj && <input className="border border-[#F0E8D6] rounded-lg px-3 py-1.5 text-sm bg-[#FBF8F1] text-[#1F1612]" value={customProj} placeholder="custom label" onChange={e => setCustomProj(e.target.value)} onBlur={() => { if (customProj.trim()) { setProject(customProj.trim()); saveProject(customProj.trim()); } }} />}
            {saved && <span className="text-green-600 text-xs font-medium">saved ✓</span>}
            <span className="text-xs text-[#9A8674]">Spend from now is tagged to this label.</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatCard label="This Session" value={money(usd(hist?.since_tracked_credits))} sub="since server started" />
            <StatCard label="Spent Today" value={money(usd(todayCr))} sub={topEntry(hist?.daily?.[today]?.by_model) ? 'top: ' + topEntry(hist?.daily?.[today]?.by_model)?.[0] : 'no data yet'} />
            <StatCard label="Since Tracking Began" value={money(usd(hist?.since_tracked_credits))} sub={hist?.first_ts ? 'since ' + new Date(hist.first_ts * 1000).toLocaleDateString() : '–'} />
            <StatCard label="Burn Rate" value={burnRate != null ? money(burnRate, 2) + '/h' : '–'} sub="session $/hour" />
          </div>
          <p className="text-[11px] text-[#9A8674] mt-3">Tracking saved to DB every ~60s while server runs. Never back-counts pre-existing usage.</p>
        </div>

        {/* Chart + breakdowns */}
        <div className="bg-white rounded-2xl border border-[#F0E8D6] p-5 mb-4 shadow-sm">
          <h2 className="text-[11px] font-bold uppercase tracking-widest text-[#5C0E1B] mb-3">Spend Over Time</h2>
          <canvas ref={chartRef} style={{ width: '100%', height: '180px', display: 'block', borderRadius: '10px', background: '#FBF8F1', border: '1px solid #F0E8D6' }} />
          {(!hist?.snapshots || hist.snapshots.length < 2) && <p className="text-xs text-[#9A8674] mt-2">Collecting data… line appears once spend moves (a few polls after startup).</p>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-5">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#5C0E1B] mb-2">Daily Summary</h3>
              <table className="w-full text-sm"><thead><tr className="text-[11px] uppercase text-[#9A8674]"><th className="text-left pb-1">Date</th><th className="text-right pb-1">Spent</th><th className="text-left pb-1 pl-3">Top model</th></tr></thead>
                <tbody>{dailyDays.length === 0 ? <tr><td colSpan={3} className="text-[#9A8674] text-xs py-2">No data yet.</td></tr> : dailyDays.map(d => { const top = topEntry(hist.daily[d]?.by_model); return (<tr key={d} className="border-t border-[#F0E8D6]"><td className="py-2 text-[#1F1612]">{d}</td><td className="text-right tabular-nums">{money(usd(hist.daily[d]?.credits))}</td><td className="pl-3 text-xs text-[#9A8674] truncate max-w-[120px]">{top ? top[0] : '–'}</td></tr>); })}</tbody>
              </table>
            </div>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#5C0E1B] mb-2">Spend by Project</h3>
              <table className="w-full text-sm"><thead><tr className="text-[11px] uppercase text-[#9A8674]"><th className="text-left pb-1">Project</th><th className="text-right pb-1">Spent</th><th className="text-right pb-1">Share</th></tr></thead>
                <tbody>{projects.length === 0 ? <tr><td colSpan={3} className="text-[#9A8674] text-xs py-2">No data yet. Set a project label and use the API.</td></tr> : projects.map(k => (<tr key={k} className="border-t border-[#F0E8D6]"><td className="py-2 font-medium text-[#1F1612]">{k}</td><td className="text-right tabular-nums">{money(usd(hist.projects[k]))}</td><td className="text-right text-[#9A8674]">{ptot ? (hist.projects[k] / ptot * 100).toFixed(1) : 0}%</td></tr>))}</tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Models Used table */}
        <div className="bg-white rounded-2xl border border-[#F0E8D6] p-5 mb-4 shadow-sm overflow-x-auto">
          <h2 className="text-[11px] font-bold uppercase tracking-widest text-[#5C0E1B] mb-3">Models You've Used</h2>
          <table className="w-full text-sm min-w-[680px]">
            <thead><tr className="text-[11px] uppercase text-[#9A8674] border-b border-[#F0E8D6]">
              <th className="text-left pb-2">Model</th><th className="pb-2">Tier</th><th className="text-right pb-2">Reqs</th><th className="text-right pb-2">Tokens</th><th className="text-right pb-2">Spent</th><th className="text-right pb-2">$/Req</th><th className="text-right pb-2">Eff $/1M</th><th className="text-right pb-2">Share</th>
            </tr></thead>
            <tbody>{rows.map(m => { const s = usd(m.usage), pr = m.count ? s / m.count : 0, ppm = m.tokens ? s / m.tokens * 1e6 : null, share = usedCr ? m.usage / usedCr * 100 : 0, hi = m.model_name === 'claude-opus-4-8' || m.model_name === 'claude-sonnet-5'; return (<tr key={m.model_name} className={`border-b border-[#F0E8D6] ${hi ? 'bg-[#FBF8F1]' : ''}`}><td className="py-2 font-semibold text-[#1F1612] text-xs">{m.model_name}{hi && <span className="ml-2 text-[10px] bg-[#EBDCB6] text-[#5C0E1B] px-1.5 py-0.5 rounded-full">workhorse</span>}</td><td className="text-center py-2"><TierChip ppm={ppm} /></td><td className="text-right tabular-nums text-xs">{m.count.toLocaleString()}</td><td className="text-right tabular-nums text-xs">{fmtK(m.tokens)}</td><td className="text-right tabular-nums font-medium">{money(s)}</td><td className="text-right tabular-nums text-[#9A8674] text-xs">{money(pr, 4)}</td><td className="text-right tabular-nums text-xs">{ppm == null ? '–' : money(ppm)}</td><td className="text-right tabular-nums text-[#9A8674] text-xs">{share.toFixed(1)}%</td></tr>); })}</tbody>
          </table>
          <p className="text-[11px] text-[#9A8674] mt-2">Eff $/1M tok = blended rate (input+output). Real price you paid. Tier: green &lt;$3 · blue $3–12 · amber &gt;$12 per 1M tokens.</p>
        </div>

        {/* Model Guide */}
        <div className="bg-white rounded-2xl border border-[#F0E8D6] p-5 mb-4 shadow-sm">
          <h2 className="text-[11px] font-bold uppercase tracking-widest text-[#5C0E1B] mb-4">Model Guide — Which to Use</h2>
          {usedModels.length > 1 && cheapest && priciest && sonnetRec && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
              <div className="rounded-xl border-l-4 border-green-500 border border-[#F0E8D6] bg-green-50 p-3"><div className="font-bold text-sm text-green-800 mb-1">Bulk / everyday → cheapest</div><p className="text-xs text-green-700"><b>{cheapest.name}</b> at <b>{money(cheapest.ppm)}/1M</b>. Simple edits, summaries, classification, high-volume jobs.</p></div>
              <div className="rounded-xl border-l-4 border-blue-500 border border-[#F0E8D6] bg-blue-50 p-3"><div className="font-bold text-sm text-blue-800 mb-1">Daily coding → balanced</div><p className="text-xs text-blue-700"><b>{sonnetRec.name}</b> (~<b>{money(sonnetRec.ppm)}/1M</b>). Best quality-per-dollar for features and debugging.</p></div>
              <div className="rounded-xl border-l-4 border-amber-500 border border-[#F0E8D6] bg-amber-50 p-3"><div className="font-bold text-sm text-amber-800 mb-1">Hardest problems → premium</div><p className="text-xs text-amber-700"><b>{priciest.name}</b> at <b>{money(priciest.ppm)}/1M</b> (~{(priciest.ppm / Math.max(cheapest.ppm, 0.0001)).toFixed(0)}× cheapest). Save for deep reasoning only.</p></div>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[620px]">
              <thead><tr className="text-[11px] uppercase text-[#9A8674] border-b border-[#F0E8D6]"><th className="text-left pb-2">Model</th><th className="text-left pb-2 pl-2">Best For</th><th className="pb-2">Tier</th><th className="text-right pb-2">Eff $/1M</th><th className="text-right pb-2">Spent</th><th className="text-left pb-2 pl-2">Status</th></tr></thead>
              <tbody>{sortedModels.map(id => { const u = useMap[id]; return (<tr key={id} className={`border-b border-[#F0E8D6] ${!u ? 'opacity-50' : ''}`}><td className="py-2 font-semibold text-[#1F1612] text-xs">{id}</td><td className="pl-2 text-xs text-[#9A8674] max-w-[200px]">{familyInfo(id)}</td><td className="text-center"><TierChip ppm={u?.ppm} /></td><td className="text-right tabular-nums text-xs">{u?.ppm != null ? money(u.ppm) : '—'}</td><td className="text-right tabular-nums text-xs">{u ? money(u.spent) : '—'}</td><td className="pl-2 text-xs text-[#9A8674]">{u ? `used · ${u.count.toLocaleString()} calls` : 'unused'}</td></tr>); })}</tbody>
            </table>
          </div>
          <p className="text-[11px] text-[#9A8674] mt-2">All models from proxy joined with your usage. Eff $/1M shown only for models you've called — derived from real spend.</p>
        </div>

        {/* ELI5 */}
        <div className="bg-white rounded-2xl border border-[#F0E8D6] p-5 shadow-sm">
          <h2 className="text-[11px] font-bold uppercase tracking-widest text-[#5C0E1B] mb-3">ELI5 — What Am I Looking At?</h2>
          <div className="border-l-4 border-[#C8A96E] bg-[#FBF8F1] rounded-lg p-4 mb-3 text-sm text-[#1F1612] leading-relaxed"><b>Credits are like a prepaid mobile recharge worth {money(usd(quotaCr))}.</b> Every time a model answers you, it deducts a few cents. Total Spent is gone; Remaining is the balance left. One card, shared by every model — a pricier model eats it faster.</div>
          <div className="border-l-4 border-[#C8A96E] bg-[#FBF8F1] rounded-lg p-4 mb-3 text-sm text-[#1F1612] leading-relaxed"><b>Requests</b> = how many times you talked to that model. <b>Tokens</b> = word-pieces in + out (~¾ of a word each). <b>$/Request</b> = average cost of one chat. <b>Eff $/1M tok</b> = the model's real price tag — bigger = pricier per unit of thinking.</div>
          <div className="border-l-4 border-[#C8A96E] bg-[#FBF8F1] rounded-lg p-4 mb-3 text-sm text-[#1F1612] leading-relaxed"><b>Active project</b> is a label you set above. The proxy can't detect which app spent the money, so the dashboard tags whatever burns now to that label. Flip it when you switch between navrang / yugm / gattuwala work.</div>
          {opus && sonnetRow && (
            <div className="border-l-4 border-green-500 bg-green-50 rounded-lg p-4 text-sm text-[#1F1612] leading-relaxed">
              <div className="text-[11px] font-bold uppercase tracking-wide text-green-700 mb-2">Worked Example (your live numbers)</div>
              <b>Opus-4-8</b> cost <b>{money(usd(opus.usage))}</b> over <b>{opus.count.toLocaleString()}</b> calls ≈ <b>{money(usd(opus.usage) / opus.count, 4)}</b>/call (eff <b>{money(usd(opus.usage) / opus.tokens * 1e6)}/1M tok</b>).<br />
              <b>Sonnet-5</b> cost <b>{money(usd(sonnetRow.usage))}</b> over <b>{sonnetRow.count.toLocaleString()}</b> calls ≈ <b>{money(usd(sonnetRow.usage) / sonnetRow.count, 4)}</b>/call (eff <b>{money(usd(sonnetRow.usage) / sonnetRow.tokens * 1e6)}/1M tok</b>).<br /><br />
              Opus is ~<b>{(usd(opus.usage) / opus.count / (usd(sonnetRow.usage) / sonnetRow.count)).toFixed(1)}×</b> the price of a Sonnet call. Your <b>{money(usd(remCr))}</b> remaining ≈ <b>{Math.round(usd(remCr) / (usd(opus.usage) / opus.count)).toLocaleString()}</b> more Opus calls <i>or</i> ~<b>{Math.round(usd(remCr) / (usd(sonnetRow.usage) / sonnetRow.count)).toLocaleString()}</b> more Sonnet calls.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ApiCredits() {
  const navigate = useNavigate();
  const [usage, setUsage] = useState(null);
  const [models, setModels] = useState(null);
  const [hist, setHist] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [project, setProject] = useState('general');
  const [customProj, setCustomProj] = useState('');
  const [saved, setSaved] = useState(false);
  const [lastUpdated, setLastUpdated] = useState('');
  const chartRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const [uRes, mRes, hRes] = await Promise.all([
        apiClient.get('/tuftech/usage'),
        apiClient.get('/tuftech/models').catch(() => ({ data: { data: [] } })),
        apiClient.get('/tuftech/history').catch(() => ({ data: null })),
      ]);
      setUsage(uRes.data);
      setModels(mRes.data);
      setHist(hRes.data);
      if (hRes.data?.current_project) setProject(hRes.data.current_project);
      setErr('');
      setLastUpdated(new Date().toLocaleTimeString());
    } catch (e) {
      setErr(e?.response?.data?.detail || e?.message || 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (hist?.snapshots?.length > 1 && chartRef.current) {
      drawChart(chartRef.current, hist.snapshots);
    }
  }, [hist]);

  const saveProject = async (lbl) => {
    try {
      await apiClient.post('/tuftech/project', { label: lbl });
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
      load();
    } catch { }
  };

  if (loading) return (
    <div className="min-h-screen bg-[#FBF8F1] flex items-center justify-center">
      <div className="animate-spin w-8 h-8 border-4 border-[#5C0E1B] border-t-transparent rounded-full" />
    </div>
  );

  // ---------- derived data ----------
  const QUOTA_CREDITS = 393500; // $3,935.00 at $0.01/credit
  const totalUsed = usage?.total_usage ?? 0;
  const remaining = usage?.remaining ?? 0;
  const spentPct = QUOTA_CREDITS > 0 ? Math.min(100, (totalUsed / QUOTA_CREDITS) * 100) : 0;
  const barColor = spentPct >= 90 ? '#8A1414' : spentPct >= 70 ? '#B45309' : '#15803d';

  const today = new Date().toISOString().slice(0, 10);
  const todayData = hist?.daily?.[today];
  const todaySpent = usd(todayData?.credits ?? 0);

  const sessionSpent = usd(hist?.session_credits ?? 0);
  const sinceTracked = usd(hist?.since_tracked_credits ?? 0);
  const burnRate = (() => {
    const ft = hist?.first_ts, lt = hist?.last_ts, sc = hist?.since_tracked_credits;
    if (!ft || !lt || !sc) return null;
    const hrs = (new Date(lt) - new Date(ft)) / 3600000;
    return hrs > 0.1 ? usd(sc) / hrs : null;
  })();

  const modelRows = (usage?.model_usage || []).map(m => {
    const tok = hist?.models_total?.[m.model_name] ?? 0;
    const ppm = tok > 0 ? (usd(m.usage) / (tok / 1e6)) : 0;
    const perReq = m.count > 0 ? usd(m.usage) / m.count : 0;
    return { ...m, tok, ppm, perReq };
  }).sort((a, b) => b.usage - a.usage);
  const modelTotalUsd = modelRows.reduce((s, r) => s + usd(r.usage), 0);

  const allModels = models?.data || [];
  const usedSet = new Set(modelRows.map(r => r.model_name));

  const projRows = hist?.projects
    ? Object.entries(hist.projects).sort((a, b) => b[1] - a[1])
    : [];
  const projTotalUsd = projRows.reduce((s, [, v]) => s + usd(v), 0);

  const dailyRows = hist?.daily
    ? Object.entries(hist.daily).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 30)
    : [];

  // Recommendation cards: cheapest / mid / premium model by effective $/1M tok
  const sortedByPpm = [...modelRows].filter(r => r.tok > 0).sort((a, b) => a.ppm - b.ppm);
  const cheapModel = sortedByPpm.find(r => tierOf(r.ppm).k === 'cheap');
  const midModel = sortedByPpm.find(r => tierOf(r.ppm).k === 'mid');
  const premModel = sortedByPpm.find(r => tierOf(r.ppm).k === 'premium');

  return (
    <div className="min-h-screen bg-[#FBF8F1]">
      <div className="max-w-5xl mx-auto px-4 py-6 space-y-6">

        {/* Header */}
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)} className="p-2 rounded-lg hover:bg-[#EBDCB6]/60 text-[#5C4A3F] transition-colors">
            <ArrowLeft size={18} />
          </button>
          <div className="flex-1">
            <h1 className="text-xl font-bold text-[#1F1612]">API Credits</h1>
            <p className="text-xs text-[#9A8674]">Tuftech billing — auto-refreshes every 15 s{lastUpdated ? ` · last ${lastUpdated}` : ''}</p>
          </div>
          <button onClick={load} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#F0E8D6] bg-white text-xs text-[#5C4A3F] hover:bg-[#FBF8F1] transition-colors">
            <RefreshCw size={13} /> Refresh now
          </button>
        </div>

        {err && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
            <AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {err}
          </div>
        )}

        {/* Live Utilisation */}
        <section className="rounded-2xl border border-[#F0E8D6] bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#5C0E1B] flex items-center gap-2"><TrendingUp size={15} /> Live Utilisation</h2>
          <div className="text-center py-2">
            <p className="text-4xl font-bold text-[#1F1612] tabular-nums">{money(usd(remaining))}</p>
            <p className="text-sm text-[#9A8674] mt-1">remaining of $3,935.00 total quota</p>
          </div>
          <div className="w-full bg-[#F0E8D6] rounded-full h-3 overflow-hidden">
            <div className="h-3 rounded-full transition-all duration-700" style={{ width: spentPct + '%', background: barColor }} />
          </div>
          <p className="text-xs text-[#9A8674] text-right">{spentPct.toFixed(1)}% used</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatCard label="Total Spent" value={money(usd(totalUsed))} />
            <StatCard label="Remaining" value={money(usd(remaining))} gold />
            <StatCard label="Total Quota" value="$3,935.00" />
            <StatCard label="Spent Today" value={money(todaySpent, 4)} sub={today} />
          </div>
        </section>

        {/* Project Tracker */}
        <section className="rounded-2xl border border-[#F0E8D6] bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#5C0E1B] flex items-center gap-2"><DollarSign size={15} /> Project Tracker</h2>
          <div className="flex flex-wrap gap-2 items-end">
            <div className="flex-1 min-w-[150px]">
              <label className="text-xs text-[#9A8674] block mb-1">Active project</label>
              <select
                value={PROJECTS.includes(project) ? project : 'custom'}
                onChange={e => setProject(e.target.value)}
                className="w-full rounded-lg border border-[#F0E8D6] px-3 py-2 text-sm bg-[#FBF8F1] text-[#1F1612] focus:outline-none focus:border-[#C8A96E]"
              >
                {PROJECTS.map(p => <option key={p} value={p}>{p}</option>)}
                <option value="custom">custom…</option>
              </select>
            </div>
            {(!PROJECTS.includes(project) || project === 'custom') && (
              <div className="flex-1 min-w-[140px]">
                <label className="text-xs text-[#9A8674] block mb-1">Custom label</label>
                <input
                  value={customProj}
                  onChange={e => setCustomProj(e.target.value)}
                  placeholder="my-project"
                  className="w-full rounded-lg border border-[#F0E8D6] px-3 py-2 text-sm bg-[#FBF8F1] text-[#1F1612] focus:outline-none focus:border-[#C8A96E]"
                />
              </div>
            )}
            <button
              onClick={() => saveProject(PROJECTS.includes(project) && project !== 'custom' ? project : customProj.trim())}
              className="px-4 py-2 rounded-lg bg-[#5C0E1B] text-[#EBDCB6] text-sm font-medium hover:bg-[#8A1414] transition-colors"
            >
              {saved ? 'Saved!' : 'Set project'}
            </button>
          </div>
          {hist?.current_project && (
            <p className="text-xs text-[#9A8674]">Currently tracking: <span className="font-semibold text-[#5C0E1B]">{hist.current_project}</span></p>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatCard label="This Session" value={money(sessionSpent)} />
            <StatCard label="Today" value={money(todaySpent, 4)} />
            <StatCard label="Since Tracking Began" value={money(sinceTracked)} gold />
            <StatCard label="Burn Rate" value={burnRate != null ? money(burnRate, 4) + '/hr' : '—'} sub="avg since first snapshot" />
          </div>
        </section>

        {/* Spend Over Time Chart */}
        <section className="rounded-2xl border border-[#F0E8D6] bg-white p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#5C0E1B] flex items-center gap-2"><BarChart2 size={15} /> Spend Over Time</h2>
          {(hist?.snapshots?.length ?? 0) < 2 ? (
            <p className="text-sm text-[#9A8674] py-8 text-center">Not enough snapshots yet — check back after a few API calls.</p>
          ) : (
            <canvas ref={chartRef} className="w-full rounded border border-[#F0E8D6]" style={{ height: 180 }} />
          )}
        </section>

        {/* Daily Summary */}
        <section className="rounded-2xl border border-[#F0E8D6] bg-white p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#5C0E1B] flex items-center gap-2"><Zap size={15} /> Daily Summary</h2>
          {dailyRows.length === 0 ? (
            <p className="text-sm text-[#9A8674]">No daily data yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#F0E8D6]">
                    <th className="text-left py-2 px-2 text-xs text-[#9A8674] font-medium">Date</th>
                    <th className="text-right py-2 px-2 text-xs text-[#9A8674] font-medium">Spent</th>
                    <th className="text-right py-2 px-2 text-xs text-[#9A8674] font-medium">Top Model</th>
                  </tr>
                </thead>
                <tbody>
                  {dailyRows.map(([date, data]) => {
                    const topM = data.by_model
                      ? Object.entries(data.by_model).sort((a, b) => b[1] - a[1])[0]
                      : null;
                    return (
                      <tr key={date} className="border-b border-[#F0E8D6]/50 hover:bg-[#FBF8F1]">
                        <td className="py-2 px-2 text-[#1F1612] font-mono text-xs">{date}</td>
                        <td className="py-2 px-2 text-right text-[#1F1612] tabular-nums">{money(usd(data.credits), 4)}</td>
                        <td className="py-2 px-2 text-right text-[#9A8674] text-xs">{topM ? topM[0].replace('claude-', '') : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* By Project */}
        {projRows.length > 0 && (
          <section className="rounded-2xl border border-[#F0E8D6] bg-white p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#5C0E1B] flex items-center gap-2"><DollarSign size={15} /> By Project</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#F0E8D6]">
                    <th className="text-left py-2 px-2 text-xs text-[#9A8674] font-medium">Project</th>
                    <th className="text-right py-2 px-2 text-xs text-[#9A8674] font-medium">Spent</th>
                    <th className="text-right py-2 px-2 text-xs text-[#9A8674] font-medium">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {projRows.map(([label, credits]) => (
                    <tr key={label} className={`border-b border-[#F0E8D6]/50 hover:bg-[#FBF8F1] ${label === hist?.current_project ? 'bg-[#EBDCB6]/20' : ''}`}>
                      <td className="py-2 px-2 text-[#1F1612] font-medium">{label}{label === hist?.current_project ? <span className="ml-1.5 text-[10px] text-[#C8A96E]">active</span> : ''}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{money(usd(credits), 4)}</td>
                      <td className="py-2 px-2 text-right text-[#9A8674]">{projTotalUsd > 0 ? (usd(credits) / projTotalUsd * 100).toFixed(1) + '%' : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Models Used */}
        {modelRows.length > 0 && (
          <section className="rounded-2xl border border-[#F0E8D6] bg-white p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#5C0E1B] flex items-center gap-2"><BarChart2 size={15} /> Models Used</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#F0E8D6]">
                    {['Model', 'Tier', 'Reqs', 'Tokens', 'Spent', '$/req', 'Eff $/1M tok', 'Share'].map(h => (
                      <th key={h} className={`py-2 px-2 text-[#9A8674] font-medium ${h === 'Model' ? 'text-left' : 'text-right'}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {modelRows.map(r => {
                    const isHighlight = r.model_name.includes('opus-4') || r.model_name.includes('sonnet-5');
                    return (
                      <tr key={r.model_name} className={`border-b border-[#F0E8D6]/50 hover:bg-[#FBF8F1] ${isHighlight ? 'bg-[#EBDCB6]/20' : ''}`}>
                        <td className="py-2 px-2 text-[#1F1612] font-medium max-w-[160px] truncate">{r.model_name}</td>
                        <td className="py-2 px-2 text-right"><TierChip ppm={r.ppm} /></td>
                        <td className="py-2 px-2 text-right tabular-nums">{fmtK(r.count)}</td>
                        <td className="py-2 px-2 text-right tabular-nums">{fmtK(r.tok)}</td>
                        <td className="py-2 px-2 text-right tabular-nums">{money(usd(r.usage), 4)}</td>
                        <td className="py-2 px-2 text-right tabular-nums">{r.count > 0 ? money(r.perReq, 6) : '—'}</td>
                        <td className="py-2 px-2 text-right tabular-nums">{r.tok > 0 ? money(r.ppm, 2) : '—'}</td>
                        <td className="py-2 px-2 text-right text-[#9A8674]">{modelTotalUsd > 0 ? (usd(r.usage) / modelTotalUsd * 100).toFixed(1) + '%' : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Model Guide */}
        <section className="rounded-2xl border border-[#F0E8D6] bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#5C0E1B] flex items-center gap-2"><BookOpen size={15} /> Model Guide</h2>

          {/* Recommendation cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { label: 'Cheapest', model: cheapModel, border: 'border-green-200 bg-green-50', badge: 'bg-green-100 text-green-800' },
              { label: 'Mid-range', model: midModel, border: 'border-blue-200 bg-blue-50', badge: 'bg-blue-100 text-blue-700' },
              { label: 'Premium', model: premModel, border: 'border-amber-200 bg-amber-50', badge: 'bg-amber-100 text-amber-800' },
            ].map(({ label, model, border, badge }) => (
              <div key={label} className={`rounded-xl border ${border} p-3`}>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide ${badge}`}>{label}</span>
                {model ? (
                  <>
                    <p className="font-semibold text-[#1F1612] mt-2 text-xs">{model.model_name}</p>
                    <p className="text-[11px] text-[#5C4A3F] mt-0.5">{money(model.ppm, 2)}/1M tok</p>
                  </>
                ) : (
                  <p className="text-xs text-[#9A8674] mt-2">No data yet</p>
                )}
              </div>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#F0E8D6]">
                  {['Model', 'Best For', 'Tier', 'Eff $/1M', 'Spent', 'Status'].map(h => (
                    <th key={h} className={`py-2 px-2 text-[#9A8674] font-medium ${h === 'Model' || h === 'Best For' ? 'text-left' : 'text-right'}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {allModels.map(m => {
                  const used = modelRows.find(r => r.model_name === m.id);
                  return (
                    <tr key={m.id} className="border-b border-[#F0E8D6]/50 hover:bg-[#FBF8F1]">
                      <td className="py-2 px-2 text-[#1F1612] font-medium max-w-[140px] truncate">{m.id}</td>
                      <td className="py-2 px-2 text-[#5C4A3F] max-w-[200px]">{familyInfo(m.id)}</td>
                      <td className="py-2 px-2 text-right"><TierChip ppm={used?.ppm ?? 0} /></td>
                      <td className="py-2 px-2 text-right tabular-nums">{used && used.tok > 0 ? money(used.ppm, 2) : '—'}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{used ? money(usd(used.usage), 4) : '—'}</td>
                      <td className="py-2 px-2 text-right">
                        {used
                          ? <span className="text-[#15803d] font-medium">used {fmtK(used.count)} calls</span>
                          : <span className="text-[#9A8674]">unused</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* ELI5 Panel */}
        <section className="rounded-2xl border border-[#F0E8D6] bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#5C0E1B] flex items-center gap-2"><BookOpen size={15} /> Plain-Language Guide</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border-2 border-[#C8A96E]/50 bg-[#EBDCB6]/20 p-4">
              <p className="font-bold text-[#5C0E1B] text-xs mb-1">What is a credit?</p>
              <p className="text-xs text-[#5C4A3F]">1 credit = $0.01 (one US cent). You pre-bought 393,500 credits = $3,935. Every AI call burns some credits. Cheaper models burn fewer; premium models burn more.</p>
            </div>
            <div className="rounded-xl border-2 border-[#C8A96E]/50 bg-[#EBDCB6]/20 p-4">
              <p className="font-bold text-[#5C0E1B] text-xs mb-1">What are tokens?</p>
              <p className="text-xs text-[#5C4A3F]">Tokens are chunks of text the AI reads and writes — roughly 3-4 characters each. You pay per 1,000 tokens in + out. The "Eff $/1M tok" column shows the real cost after accounting for how many tokens each call uses.</p>
            </div>
            <div className="rounded-xl border-2 border-[#C8A96E]/50 bg-[#EBDCB6]/20 p-4">
              <p className="font-bold text-[#5C0E1B] text-xs mb-1">What is project tracking?</p>
              <p className="text-xs text-[#5C4A3F]">Each API call is tagged with a project label (navrang, yugm, etc.). The "By Project" table shows exactly which project is burning the most credits, so you can cut costs in the right place.</p>
            </div>
          </div>
          <div className="rounded-xl border-2 border-green-200 bg-green-50 p-4 space-y-2">
            <p className="font-bold text-green-800 text-xs">Worked example — Opus vs Sonnet</p>
            {premModel && cheapModel ? (
              <p className="text-xs text-green-700">
                Writing a 1,000-token response: <strong>{cheapModel.model_name}</strong> costs ~{money(cheapModel.ppm / 1000, 5)} vs <strong>{premModel.model_name}</strong> at ~{money(premModel.ppm / 1000, 5)} — that is {premModel.ppm > 0 && cheapModel.ppm > 0 ? Math.round(premModel.ppm / cheapModel.ppm) + 'x' : '?'} more expensive. Use Sonnet for daily ERP coding and save Opus for the hardest architecture decisions.
              </p>
            ) : (
              <p className="text-xs text-green-700">Use Sonnet for daily ERP coding; save Opus for the hardest architecture decisions. Sonnet is typically 4-8x cheaper per token.</p>
            )}
          </div>
        </section>

      </div>
    </div>
  );
}
