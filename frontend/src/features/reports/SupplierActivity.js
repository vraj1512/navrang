import React, { useEffect, useState } from 'react';
import { Hammer, ChevronDown } from 'lucide-react';
import { get } from '../../utils/api';

const g3 = (n) => `${Number(n || 0).toFixed(3)}g`;
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

/**
 * Karigar activity report — wires GET /reports/supplier-activity (individual
 * supplier report that existed with no UI). Pick a karigar and look-back
 * window; entries/settlements totals come straight from the backend.
 */
export default function SupplierActivity({ firmId }) {
  const [suppliers, setSuppliers] = useState([]);
  const [supplierId, setSupplierId] = useState('');
  const [days, setDays] = useState(30);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [listLoading, setListLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    get('/suppliers', { params: { page: 1, page_size: 100, firm_id: firmId } })
      .then(res => {
        if (!alive) return;
        const items = res.data?.items || [];
        setSuppliers(items);
        if (items.length) setSupplierId(items[0].id);
      })
      .catch(() => { /* picker stays empty */ })
      .finally(() => { if (alive) setListLoading(false); });
    return () => { alive = false; };
  }, [firmId]);

  useEffect(() => {
    if (!supplierId) return;
    let alive = true;
    setLoading(true);
    get('/reports/supplier-activity', { params: { supplier_id: supplierId, days, firm_id: firmId } })
      .then(res => { if (alive) setReport(res.data || null); })
      .catch(() => { if (alive) setReport(null); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [supplierId, days, firmId]);

  const a = report?.activity;
  const pendingFine = a ? (a.fine_from_entries || 0) - (a.fine_from_settlements || 0) : 0;
  const pendingCash = a ? (a.cash_from_entries || 0) - (a.cash_from_settlements || 0) : 0;

  return (
    <div className="bg-card rounded-card shadow-card border border-stone-100 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="font-bold text-stone-900 dark:text-stone-100 text-sm flex items-center gap-2">
          <Hammer size={14} className="text-[#7A591D] dark:text-[#C89B4B]" /> Karigar Activity
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <select
              value={supplierId}
              onChange={e => setSupplierId(e.target.value)}
              disabled={listLoading || suppliers.length === 0}
              className="appearance-none rounded-lg border border-stone-200 dark:border-stone-600 bg-card pl-2.5 pr-7 py-1.5 text-xs text-stone-700 dark:text-stone-300 max-w-[180px]"
              aria-label="Choose karigar"
            >
              {suppliers.length === 0 && <option value="">{listLoading ? 'Loading…' : 'No suppliers'}</option>}
              {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <ChevronDown size={12} className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
          </div>
          <select
            value={days}
            onChange={e => setDays(Number(e.target.value))}
            className="rounded-lg border border-stone-200 dark:border-stone-600 bg-card px-2 py-1.5 text-xs text-stone-700 dark:text-stone-300"
            aria-label="Look-back window"
          >
            <option value={7}>7 days</option>
            <option value={30}>30 days</option>
            <option value={90}>90 days</option>
            <option value={365}>1 year</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="space-y-2">{[1, 2, 3].map(i => <div key={i} className="h-10 bg-stone-100 dark:bg-stone-700 rounded animate-pulse" />)}</div>
      ) : !a ? (
        <div className="text-sm text-stone-500 dark:text-stone-400 text-center py-6">
          {suppliers.length ? 'No activity report available for this karigar' : 'No suppliers found'}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <div className="text-center p-3 bg-stone-50 dark:bg-stone-800/60 rounded-xl">
              <div className="text-lg font-bold text-stone-900 dark:text-stone-100">{a.jewellery_entries}</div>
              <div className="text-[10px] text-stone-500 dark:text-stone-400">Entries · {days}d</div>
            </div>
            <div className="text-center p-3 bg-stone-50 dark:bg-stone-800/60 rounded-xl">
              <div className="text-lg font-bold text-stone-900 dark:text-stone-100">{a.settlements_count}</div>
              <div className="text-[10px] text-stone-500 dark:text-stone-400">Settlements</div>
            </div>
            <div className="text-center p-3 bg-[#F7EEDB] dark:bg-[#3A2F1D] rounded-xl">
              <div className="text-lg font-bold text-[#7A591D] dark:text-[#C89B4B]">{g3(a.fine_from_entries)}</div>
              <div className="text-[10px] text-stone-500 dark:text-stone-400">Fine issued</div>
            </div>
            <div className="text-center p-3 bg-[hsl(var(--success)/0.08)] rounded-xl">
              <div className="text-lg font-bold text-[hsl(var(--success))]">{g3(a.fine_from_settlements)}</div>
              <div className="text-[10px] text-stone-500 dark:text-stone-400">Fine settled</div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs border-t border-stone-100 dark:border-stone-700 pt-3">
            <span className="text-stone-500 dark:text-stone-400">
              Cash: {inr(a.cash_from_entries)} charged · {inr(a.cash_from_settlements)} settled
            </span>
            <span className={`font-bold ${pendingFine > 0.0005 || pendingCash > 0.5 ? 'text-[#7A591D] dark:text-[#C89B4B]' : 'text-[hsl(var(--success))]'}`}>
              Period net: {g3(pendingFine)} fine · {inr(pendingCash)} cash
            </span>
          </div>
          {(report?.recent_settlements || []).length > 0 && (
            <div className="mt-3 divide-y divide-stone-50 dark:divide-stone-700/50">
              {report.recent_settlements.slice(0, 5).map((s, i) => (
                <div key={s.id || i} className="flex items-center justify-between py-2 text-xs">
                  <span className="text-stone-600 dark:text-stone-300">
                    {s.settlement_date ? new Date(s.settlement_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'}
                    <span className="ml-2 text-stone-400">{s.settlement_type || 'settlement'}</span>
                  </span>
                  <span className="font-semibold tabular-nums text-stone-800 dark:text-stone-100">
                    {g3(s.fine_paid)} · {inr(s.cash_paid)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}