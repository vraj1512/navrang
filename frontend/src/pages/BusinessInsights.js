import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowLeft, CheckCircle2, Clock, Download,
  Loader2, RefreshCw, Search, ShieldCheck, TrendingDown, Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { get } from '../utils/api';

const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const grams = (n) => `${Number(n || 0).toFixed(3)} g`;

const TABS = [
  { id: 'health', label: 'Data Health', icon: ShieldCheck },
  { id: 'ageing', label: 'Stock Ageing', icon: Clock },
  { id: 'duplicates', label: 'Duplicate Bills', icon: AlertTriangle },
  { id: 'suppliers', label: 'Suppliers', icon: Users },
  { id: 'cash', label: 'Cash Check', icon: Activity },
  { id: 'audit', label: 'Activity Log', icon: TrendingDown },
  { id: 'search', label: 'Quick Search', icon: Search },
];

function Card({ title, children, tone = 'white' }) {
  const bg = tone === 'amber' ? 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-[#D9C9A8] dark:border-[#4A3D2A]' : tone === 'green' ? 'bg-[hsl(var(--success)/0.08)] border-[hsl(var(--success)/0.3)]' : 'bg-white border-stone-200';
  return (
    <section className={`rounded-card border ${bg} p-4 shadow-sm`}>
      {title && <h3 className="mb-3 text-sm font-bold text-stone-900 dark:text-stone-100">{title}</h3>}
      {children}
    </section>
  );
}

function Stat({ label, value, sub }) {
  return (
    <div className="rounded-xl border border-stone-200 bg-card p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">{label}</p>
      <p className="mt-1 text-xl font-bold text-stone-900 dark:text-stone-100">{value}</p>
      {sub && <p className="text-[11px] text-stone-500 dark:text-stone-400">{sub}</p>}
    </div>
  );
}

function csvDownload(rows, headers, filename) {
  const lines = [headers, ...rows.map((r) => headers.map((h) => r[h] ?? ''))];
  const csv = lines.map((line) => line.map((v) => {
    const t = String(v ?? '');
    return /[",\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
  }).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
}

export default function BusinessInsights() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('health');
  const [data, setData] = useState({});
  const [loading, setLoading] = useState(false);
  const [searchQ, setSearchQ] = useState('');

  const load = useCallback(async (which = tab) => {
    setLoading(true);
    try {
      let res;
      if (which === 'health') res = await get('/insights/data-health');
      else if (which === 'ageing') res = await get('/insights/stock-ageing?days_old=90');
      else if (which === 'duplicates') res = await get('/insights/duplicate-invoices?window_days=3');
      else if (which === 'suppliers') res = await get('/insights/supplier-performance?limit=40');
      else if (which === 'cash') res = await get('/insights/cash-reconciliation');
      else if (which === 'audit') res = await get('/insights/audit-log?limit=100');
      else res = { data: { query: '', customers: [], invoices: [], stock: [] } };
      setData((d) => ({ ...d, [which]: res.data || res }));
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not load insights');
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => { if (tab !== 'search') load(tab); }, [tab, load]);

  async function runSearch(e) {
    e?.preventDefault();
    if (searchQ.trim().length < 2) { toast.error('Type at least 2 characters'); return; }
    setLoading(true);
    try {
      const res = await get(`/insights/global-search?q=${encodeURIComponent(searchQ.trim())}`);
      setData((d) => ({ ...d, search: res.data || res }));
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Search failed');
    } finally {
      setLoading(false);
    }
  }

  const health = data.health;
  const ageing = data.ageing;
  const dupes = data.duplicates;
  const suppliers = data.suppliers;
  const cash = data.cash;
  const audit = data.audit;
  const search = data.search;

  return (
    <div className="min-h-screen bg-[#FBF8F1] pb-24">
      <div className="flex items-center justify-between border-b border-stone-100 bg-card px-4 py-4 md:px-8">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('/command-center')} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-stone-100" aria-label="Back"><ArrowLeft size={18} /></button>
          <div>
            <h1 className="font-display text-lg font-bold text-stone-900 dark:text-stone-100">Business Insights</h1>
            <p className="text-xs text-stone-500 dark:text-stone-400">Health, ageing, duplicates, suppliers and activity</p>
          </div>
        </div>
        <button onClick={() => (tab === 'search' ? runSearch() : load(tab))} disabled={loading} className="flex h-10 items-center gap-1.5 rounded-xl border border-stone-200 px-3 text-sm font-semibold text-stone-700 dark:text-stone-300 disabled:opacity-50">
          {loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />} Refresh
        </button>
      </div>

      <div className="flex gap-2 overflow-x-auto px-4 py-3 md:px-8">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.id} onClick={() => setTab(t.id)} className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${tab === t.id ? 'bg-[hsl(var(--success))] text-white' : 'border border-stone-200 bg-white text-stone-600 dark:text-stone-300'}`}>
              <Icon size={13} /> {t.label}
            </button>
          );
        })}
      </div>

      <div className="mx-auto max-w-6xl space-y-4 px-4 md:px-8">
        {loading && !health && !ageing && !dupes && !suppliers && !cash && !audit && (
          <div className="grid place-items-center py-16"><Loader2 className="animate-spin text-[hsl(var(--success))]" /></div>
        )}

        {tab === 'health' && health && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Status" value={health.healthy ? 'Healthy' : 'Attention'} sub={health.healthy ? 'No integrity issues' : 'Review below'} />
              <Stat label="AI Index" value={health.counts?.indexed_records ?? 0} sub="records searchable" />
              <Stat label="Customers" value={health.counts?.customers ?? 0} />
              <Stat label="Suppliers" value={health.counts?.suppliers ?? 0} />
              <Stat label="Finalized bills" value={health.counts?.invoices_finalized ?? 0} sub={`${health.counts?.invoices_cancelled ?? 0} cancelled`} />
              <Stat label="Stock available" value={health.counts?.stock_available ?? 0} />
              <Stat label="Stock sold" value={health.counts?.stock_sold ?? 0} />
              <Stat label="Orphaned sold tags" value={health.counts?.orphaned_sold_stock ?? 0} sub="should be 0" />
            </div>
            <Card title="Nightly checks">
              {health.checks?.length ? (
                <ul className="space-y-2">
                  {health.checks.map((c, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm">
                      {c.healthy ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[hsl(var(--success))]" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[#7A591D] dark:text-[#C89B4B]" />}
                      <span className="text-stone-700 dark:text-stone-300"><strong>{c.check}</strong> · {String(c.checked_at || '').slice(0, 19)} · {String(c.message ?? '')}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-stone-500 dark:text-stone-400">No checks recorded yet.</p>}
            </Card>
          </>
        )}

        {tab === 'ageing' && ageing && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
              {Object.entries(ageing.buckets || {}).map(([k, v]) => <Stat key={k} label={`${k} days`} value={v} />)}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Dead stock" value={ageing.dead_count} sub={`unsold over ${ageing.days_threshold} days`} />
              <Stat label="Available gold" value={grams(ageing.total_available_net_grams)} />
            </div>
            <Card title={`Dead stock (${ageing.dead_count})`}>
              <div className="mb-2 flex justify-end">
                <button onClick={() => csvDownload(ageing.dead_stock || [], ['tag_number', 'item_name', 'category', 'purity', 'net_weight_grams', 'age_days', 'entry_date'], 'dead-stock.csv')} className="flex items-center gap-1.5 rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-stone-300"><Download size={13} /> CSV</button>
              </div>
              <div className="max-h-96 overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-stone-50 text-left text-xs uppercase text-stone-500 dark:text-stone-400">
                    <tr><th className="px-2 py-2">Tag</th><th className="px-2 py-2">Item</th><th className="px-2 py-2">Purity</th><th className="px-2 py-2">Net</th><th className="px-2 py-2">Age</th><th className="px-2 py-2">Entered</th></tr>
                  </thead>
                  <tbody>
                    {(ageing.dead_stock || []).map((r, i) => (
                      <tr key={i} className="border-t border-stone-100">
                        <td className="px-2 py-1.5 font-mono font-semibold">{r.tag_number}</td>
                        <td className="px-2 py-1.5">{r.item_name}</td>
                        <td className="px-2 py-1.5">{r.purity}</td>
                        <td className="px-2 py-1.5 font-mono">{grams(r.net_weight_grams)}</td>
                        <td className="px-2 py-1.5">{r.age_days}d</td>
                        <td className="px-2 py-1.5 text-stone-500 dark:text-stone-400">{r.entry_date}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        )}

        {tab === 'duplicates' && dupes && (
          <>
            <Stat label="Possible duplicates" value={dupes.suspect_count} sub={`same customer + amount within ${dupes.window_days} days`} />
            <Card title="Review these pairs" tone={dupes.suspect_count ? 'amber' : 'green'}>
              {dupes.suspects?.length ? (
                <ul className="space-y-2">
                  {dupes.suspects.map((s, i) => (
                    <li key={i} className="rounded-lg border border-[#D9C9A8] dark:border-[#4A3D2A] bg-card p-3 text-sm">
                      <div className="font-semibold text-stone-900 dark:text-stone-100">{s.customer_name} · {money(s.grand_total)}</div>
                      <div className="text-xs text-stone-600 dark:text-stone-300">Bills {s.invoices?.join(' and ')} on {s.dates?.join(' / ')}</div>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-[hsl(var(--success))]">No duplicate-looking bills found. ✅</p>}
            </Card>
          </>
        )}

        {tab === 'suppliers' && suppliers && (
          <Card title={`Supplier activity (${suppliers.count})`}>
            <div className="max-h-[32rem] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-stone-50 text-left text-xs uppercase text-stone-500 dark:text-stone-400">
                  <tr><th className="px-2 py-2">Supplier</th><th className="px-2 py-2">Entries</th><th className="px-2 py-2">Fine from entries</th><th className="px-2 py-2">Settlements</th><th className="px-2 py-2">Fine settled</th><th className="px-2 py-2">Cash settled</th><th className="px-2 py-2">Last entry</th></tr>
                </thead>
                <tbody>
                  {(suppliers.suppliers || []).map((s, i) => (
                    <tr key={i} className="border-t border-stone-100">
                      <td className="px-2 py-1.5 font-medium">{s.supplier_name}</td>
                      <td className="px-2 py-1.5">{s.entries}</td>
                      <td className="px-2 py-1.5 font-mono">{grams(s.fine_from_entries)}</td>
                      <td className="px-2 py-1.5">{s.settlements}</td>
                      <td className="px-2 py-1.5 font-mono">{grams(s.fine_settled)}</td>
                      <td className="px-2 py-1.5 font-mono">{money(s.cash_settled)}</td>
                      <td className="px-2 py-1.5 text-stone-500 dark:text-stone-400">{String(s.last_entry || '').slice(0, 10)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {tab === 'cash' && cash && (
          <>
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Cash collected" value={money(cash.cash_collected)} />
              <Stat label="Cash deposited" value={money(cash.cash_deposited)} sub={cash.date} />
              <Stat label="Difference" value={money(cash.difference)} />
            </div>
            <Card title="Collections by payment method">
              <ul className="space-y-1.5 text-sm">
                {Object.entries(cash.collections_by_method || {}).sort((a, b) => b[1] - a[1]).map(([m, v]) => (
                  <li key={m} className="flex justify-between border-b border-stone-100 pb-1"><span className="text-stone-700 dark:text-stone-300">{m}</span><span className="font-mono font-semibold">{money(v)}</span></li>
                ))}
              </ul>
              <p className="mt-3 text-[11px] text-stone-500 dark:text-stone-400">{cash.note}</p>
            </Card>
          </>
        )}

        {tab === 'audit' && audit && (
          <Card title={`Recent activity (${audit.count})`}>
            <div className="max-h-[32rem] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-stone-50 text-left text-xs uppercase text-stone-500 dark:text-stone-400">
                  <tr><th className="px-2 py-2">When</th><th className="px-2 py-2">Action</th><th className="px-2 py-2">Type</th><th className="px-2 py-2">By</th><th className="px-2 py-2">Firm</th></tr>
                </thead>
                <tbody>
                  {(audit.entries || []).map((e, i) => (
                    <tr key={i} className="border-t border-stone-100">
                      <td className="px-2 py-1.5 text-stone-500 dark:text-stone-400">{String(e.timestamp || '').slice(0, 19)}</td>
                      <td className="px-2 py-1.5 font-semibold">{e.action}</td>
                      <td className="px-2 py-1.5">{e.resource_type}</td>
                      <td className="px-2 py-1.5">{e.user}</td>
                      <td className="px-2 py-1.5">{e.firm_id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {tab === 'search' && (
          <>
            <form onSubmit={runSearch} className="flex gap-2">
              <input value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Customer name, phone, invoice number or stock tag…" className="h-12 flex-1 rounded-xl border border-stone-200 px-4 text-sm outline-none focus:border-[hsl(var(--success)/0.3)]" />
              <button type="submit" disabled={loading} className="flex h-12 items-center gap-1.5 rounded-xl bg-[hsl(var(--success))] px-5 text-sm font-semibold text-white disabled:opacity-50">
                {loading ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />} Search
              </button>
            </form>
            {search?.query && (
              <div className="grid gap-3 md:grid-cols-3">
                <Card title={`Customers (${search.customers?.length || 0})`}>
                  <ul className="space-y-1.5 text-sm">
                    {(search.customers || []).map((c, i) => <li key={i} className="border-b border-stone-100 pb-1"><span className="font-medium">{c.name}</span> <span className="text-stone-500 dark:text-stone-400">{c.contact}</span></li>)}
                    {!search.customers?.length && <li className="text-stone-500 dark:text-stone-400">None</li>}
                  </ul>
                </Card>
                <Card title={`Invoices (${search.invoices?.length || 0})`}>
                  <ul className="space-y-1.5 text-sm">
                    {(search.invoices || []).map((i2, i) => <li key={i} className="border-b border-stone-100 pb-1"><span className="font-mono">{i2.invoice_number}</span> · {i2.customer_name} · {money(i2.grand_total)}</li>)}
                    {!search.invoices?.length && <li className="text-stone-500 dark:text-stone-400">None</li>}
                  </ul>
                </Card>
                <Card title={`Stock (${search.stock?.length || 0})`}>
                  <ul className="space-y-1.5 text-sm">
                    {(search.stock || []).map((s, i) => <li key={i} className="border-b border-stone-100 pb-1"><span className="font-mono font-semibold">{s.tag_number}</span> · {s.item_name} · {s.status} · {grams(s.net_weight_grams)}</li>)}
                    {!search.stock?.length && <li className="text-stone-500 dark:text-stone-400">None</li>}
                  </ul>
                </Card>
                <Card title={`Suppliers (${search.suppliers?.length || 0})`}>
                  <ul className="space-y-1.5 text-sm">
                    {(search.suppliers || []).map((s, i) => <li key={i} className="border-b border-stone-100 pb-1"><span className="font-medium">{s.name}</span> <span className="text-stone-500 dark:text-stone-400">{s.contact}</span></li>)}
                    {!search.suppliers?.length && <li className="text-stone-500 dark:text-stone-400">None</li>}
                  </ul>
                </Card>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}