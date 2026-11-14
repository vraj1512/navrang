import React, { useState, useEffect } from 'react';
import { get } from '../utils/api';
import AppLayout from '../components/AppLayout';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { toast } from 'sonner';
import { Users } from 'lucide-react';

const PERIODS = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
  { key: 'all', label: 'All Time' },
];

function fmt(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export default function StaffInvoiceReport() {
  const [period, setPeriod] = useState('month');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const { user } = useAuth();
  const { currentFirmId } = useSecondFirm();

  useEffect(() => { fetchReport(); }, [period, currentFirmId]);

  async function fetchReport() {
    setLoading(true);
    try {
      const res = await get(`/reports/staff-invoice-report?period=${period}&firm_id=${currentFirmId || 'NJ'}`);
      const d = res.data || res;
      setData(d);
    } catch {
      toast.error('Failed to load report');
    } finally {
      setLoading(false);
    }
  }

  const rows = data?.rows || [];
  const activeFirm = currentFirmId || data?.firm_id || 'NJ';

  // Compute summary totals across all rows
  const summary = rows.reduce(
    (acc, r) => {
      acc.njCount += r.nj?.count || 0;
      acc.njTotal += r.nj?.total || 0;
      acc.ie1Count += r.ie1?.count || 0;
      acc.ie1Total += r.ie1?.total || 0;
      return acc;
    },
    { njCount: 0, njTotal: 0, ie1Count: 0, ie1Total: 0 }
  );

  const periodLabel = PERIODS.find(p => p.key === period)?.label || period;

  return (
    <AppLayout>
      <div className="bg-stone-50 min-h-screen">
        {/* Desktop header */}
        <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-stone-100 bg-card">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[hsl(var(--success)/0.08)] flex items-center justify-center">
              <Users size={18} className="text-[hsl(var(--success))]" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-stone-900 dark:text-stone-100">Staff Invoice Report</h1>
              <p className="text-xs text-stone-500 dark:text-stone-400">Invoice breakdown by staff and firm</p>
            </div>
          </div>
          {/* Period filter pills */}
          <div className="flex items-center gap-2">
            {PERIODS.map(p => (
              <button
                key={p.key}
                onClick={() => setPeriod(p.key)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  period === p.key
                    ? 'bg-stone-800 text-white'
                    : 'bg-white border border-stone-200 text-stone-600 dark:text-stone-300 hover:bg-stone-50'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Mobile header */}
        <div className="md:hidden flex items-center justify-between px-4 py-3 bg-card border-b border-stone-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[hsl(var(--success)/0.08)] flex items-center justify-center">
              <Users size={16} className="text-[hsl(var(--success))]" />
            </div>
            <h1 className="text-sm font-semibold text-stone-900 dark:text-stone-100">Staff Invoice Report</h1>
          </div>
        </div>

        {/* Mobile period pills */}
        <div className="md:hidden flex gap-2 px-4 py-3 bg-card border-b border-stone-100 overflow-x-auto">
          {PERIODS.map(p => (
            <button
              key={p.key}
              onClick={() => setPeriod(p.key)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                period === p.key
                  ? 'bg-stone-800 text-white'
                  : 'bg-white border border-stone-200 text-stone-600 dark:text-stone-300 hover:bg-stone-50'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="px-4 py-4 md:px-6 md:py-5 space-y-4">
          {loading ? (
            <div className="text-center py-20 text-stone-500 dark:text-stone-400 text-sm">Loading report...</div>
          ) : rows.length === 0 ? (
            <div className="text-center py-20 text-stone-500 dark:text-stone-400 text-sm">No invoices found for this period.</div>
          ) : (
            <>
              {/* Summary card */}
              <div className="bg-card rounded-card border border-stone-100 shadow-card px-5 py-4">
                <p className="text-xs font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wide mb-3">
                  Total — {periodLabel}
                </p>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <span className="text-stone-700 dark:text-stone-300 font-medium">
                    {rows.length} {rows.length === 1 ? 'staff' : 'staff'}
                  </span>
                  <span className="text-stone-300">|</span>
                  {(activeFirm === 'NJ' || activeFirm === 'IE1') && (
                    <span>
                      <span className="text-xs font-bold text-[hsl(var(--success))] bg-[hsl(var(--success)/0.08)] px-2 py-0.5 rounded-full mr-1.5">NJ</span>
                      <span className="font-semibold text-stone-800 dark:text-stone-100">{summary.njCount} invoices</span>
                      <span className="text-[hsl(var(--success))] ml-1">{fmt(summary.njTotal)}</span>
                    </span>
                  )}
                  {activeFirm === 'IE1' && (
                    <>
                      <span className="text-stone-300">|</span>
                      <span>
                        <span className="text-xs font-bold text-[#7A591D] dark:text-[#C89B4B] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-2 py-0.5 rounded-full mr-1.5">IE1</span>
                        <span className="font-semibold text-stone-800 dark:text-stone-100">{summary.ie1Count} invoices</span>
                        <span className="text-[hsl(var(--success))] ml-1">{fmt(summary.ie1Total)}</span>
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Per-staff cards */}
              {rows.map(row => (
                <div key={row.username} className="bg-card rounded-card border border-stone-100 shadow-card overflow-hidden">
                  {/* Card header */}
                  <div className="flex items-center gap-3 px-5 py-4 border-b border-stone-100">
                    <div className="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center flex-shrink-0">
                      <Users size={16} className="text-stone-500 dark:text-stone-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-stone-900 dark:text-stone-100 truncate">
                          {row.full_name || row.username}
                        </span>
                        <span
                          className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                            row.role === 'admin'
                              ? 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]'
                              : 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]'
                          }`}
                        >
                          {row.role}
                        </span>
                      </div>
                      <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">@{row.username}</p>
                    </div>
                  </div>

                  {/* 3-column stats */}
                  <div className="grid grid-cols-3 divide-x divide-stone-100">
                    {/* Active firm */}
                    {(activeFirm === 'NJ' || activeFirm === 'IE1') && <div className="px-4 py-3 flex flex-col gap-1">
                      <span className="text-xs font-bold text-[hsl(var(--success))] bg-[hsl(var(--success)/0.08)] px-2 py-0.5 rounded-full self-start">
                        NJ Firm
                      </span>
                      <p className="font-bold text-lg text-stone-900 dark:text-stone-100 leading-tight">
                        {row.nj?.count ?? 0}
                        <span className="text-xs font-normal text-stone-500 dark:text-stone-400 ml-1">invoices</span>
                      </p>
                      <p className="text-sm text-[hsl(var(--success))]">{fmt(row.nj?.total)}</p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">{row.nj?.finalized ?? 0} finalized</p>
                    </div>}

                    {activeFirm === 'IE1' && <div className="px-4 py-3 flex flex-col gap-1">
                      <span className="text-xs font-bold text-[#7A591D] dark:text-[#C89B4B] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-2 py-0.5 rounded-full self-start">
                        IE1 Firm
                      </span>
                      <p className="font-bold text-lg text-stone-900 dark:text-stone-100 leading-tight">
                        {row.ie1?.count ?? 0}
                        <span className="text-xs font-normal text-stone-500 dark:text-stone-400 ml-1">invoices</span>
                      </p>
                      <p className="text-sm text-[hsl(var(--success))]">{fmt(row.ie1?.total)}</p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">{row.ie1?.finalized ?? 0} finalized</p>
                    </div>}

                    {/* Total */}
                    <div className="px-4 py-3 flex flex-col gap-1">
                      <span className="text-xs font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wide">
                        Total
                      </span>
                      <p className="font-bold text-lg text-stone-900 dark:text-stone-100 leading-tight">
                        {row.total_count ?? 0}
                      </p>
                      <p className="text-sm text-[hsl(var(--success))]">{fmt(row.total_amount)}</p>
                    </div>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
