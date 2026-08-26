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
      <div className="bg-gray-50 min-h-screen">
        {/* Desktop header */}
        <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-white">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center">
              <Users size={18} className="text-emerald-600" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-gray-900">Staff Invoice Report</h1>
              <p className="text-xs text-gray-400">Invoice breakdown by staff and firm</p>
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
                    ? 'bg-slate-800 text-white'
                    : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Mobile header */}
        <div className="md:hidden flex items-center justify-between px-4 py-3 bg-white border-b border-gray-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 flex items-center justify-center">
              <Users size={16} className="text-emerald-600" />
            </div>
            <h1 className="text-sm font-semibold text-gray-900">Staff Invoice Report</h1>
          </div>
        </div>

        {/* Mobile period pills */}
        <div className="md:hidden flex gap-2 px-4 py-3 bg-white border-b border-gray-100 overflow-x-auto">
          {PERIODS.map(p => (
            <button
              key={p.key}
              onClick={() => setPeriod(p.key)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                period === p.key
                  ? 'bg-slate-800 text-white'
                  : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="px-4 py-4 md:px-6 md:py-5 space-y-4">
          {loading ? (
            <div className="text-center py-20 text-gray-400 text-sm">Loading report...</div>
          ) : rows.length === 0 ? (
            <div className="text-center py-20 text-gray-400 text-sm">No invoices found for this period.</div>
          ) : (
            <>
              {/* Summary card */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm px-5 py-4">
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
                  Total — {periodLabel}
                </p>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <span className="text-gray-700 font-medium">
                    {rows.length} {rows.length === 1 ? 'staff' : 'staff'}
                  </span>
                  <span className="text-gray-300">|</span>
                  {(activeFirm === 'NJ' || activeFirm === 'IE1') && (
                    <span>
                      <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full mr-1.5">NJ</span>
                      <span className="font-semibold text-gray-800">{summary.njCount} invoices</span>
                      <span className="text-emerald-600 ml-1">{fmt(summary.njTotal)}</span>
                    </span>
                  )}
                  {activeFirm === 'IE1' && (
                    <>
                      <span className="text-gray-300">|</span>
                      <span>
                        <span className="text-xs font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full mr-1.5">IE1</span>
                        <span className="font-semibold text-gray-800">{summary.ie1Count} invoices</span>
                        <span className="text-emerald-600 ml-1">{fmt(summary.ie1Total)}</span>
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Per-staff cards */}
              {rows.map(row => (
                <div key={row.username} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                  {/* Card header */}
                  <div className="flex items-center gap-3 px-5 py-4 border-b border-gray-100">
                    <div className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0">
                      <Users size={16} className="text-gray-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-gray-900 truncate">
                          {row.full_name || row.username}
                        </span>
                        <span
                          className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                            row.role === 'admin'
                              ? 'bg-purple-50 text-purple-700'
                              : 'bg-blue-50 text-blue-700'
                          }`}
                        >
                          {row.role}
                        </span>
                      </div>
                      <p className="text-xs text-gray-400 mt-0.5">@{row.username}</p>
                    </div>
                  </div>

                  {/* 3-column stats */}
                  <div className="grid grid-cols-3 divide-x divide-gray-100">
                    {/* Active firm */}
                    {(activeFirm === 'NJ' || activeFirm === 'IE1') && <div className="px-4 py-3 flex flex-col gap-1">
                      <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full self-start">
                        NJ Firm
                      </span>
                      <p className="font-bold text-lg text-gray-900 leading-tight">
                        {row.nj?.count ?? 0}
                        <span className="text-xs font-normal text-gray-400 ml-1">invoices</span>
                      </p>
                      <p className="text-sm text-emerald-600">{fmt(row.nj?.total)}</p>
                      <p className="text-xs text-gray-400">{row.nj?.finalized ?? 0} finalized</p>
                    </div>}

                    {activeFirm === 'IE1' && <div className="px-4 py-3 flex flex-col gap-1">
                      <span className="text-xs font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full self-start">
                        IE1 Firm
                      </span>
                      <p className="font-bold text-lg text-gray-900 leading-tight">
                        {row.ie1?.count ?? 0}
                        <span className="text-xs font-normal text-gray-400 ml-1">invoices</span>
                      </p>
                      <p className="text-sm text-emerald-600">{fmt(row.ie1?.total)}</p>
                      <p className="text-xs text-gray-400">{row.ie1?.finalized ?? 0} finalized</p>
                    </div>}

                    {/* Total */}
                    <div className="px-4 py-3 flex flex-col gap-1">
                      <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                        Total
                      </span>
                      <p className="font-bold text-lg text-gray-900 leading-tight">
                        {row.total_count ?? 0}
                      </p>
                      <p className="text-sm text-emerald-600">{fmt(row.total_amount)}</p>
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
