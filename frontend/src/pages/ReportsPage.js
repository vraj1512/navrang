import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, RefreshCw, TrendingUp, TrendingDown, AlertCircle, IndianRupee, FileText, Users, Percent } from 'lucide-react';
import { get } from '../utils/api';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const fmt = n => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
const fmtL = n => {
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(2)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
  return fmt(n);
};

function KpiCard({ label, value, sub, icon: Icon, color = 'emerald', loading }) {
  const colors = {
    emerald: 'bg-emerald-50 text-emerald-600 border-emerald-100',
    amber: 'bg-amber-50 text-amber-600 border-amber-100',
    blue: 'bg-blue-50 text-blue-600 border-blue-100',
    red: 'bg-red-50 text-red-600 border-red-100',
    purple: 'bg-purple-50 text-purple-600 border-purple-100',
  };
  return (
    <div className={`bg-white rounded-2xl p-4 shadow-sm border ${colors[color]} flex flex-col gap-1`}>
      <div className="flex items-center gap-2 mb-1">
        {Icon && <Icon size={14} className={`text-${color}-600`} />}
        <span className="text-xs text-gray-400 font-medium">{label}</span>
      </div>
      {loading ? (
        <div className="h-7 w-24 bg-gray-100 rounded animate-pulse" />
      ) : (
        <div className="text-xl font-bold text-gray-900">{value}</div>
      )}
      {sub && <div className="text-xs text-gray-400 mt-0.5">{sub}</div>}
    </div>
  );
}

function MiniBar({ data, keyField = 'label', valField = 'total' }) {
  const max = Math.max(...data.map(d => d[valField] || 0), 1);
  return (
    <div className="space-y-2">
      {data.map((d, i) => (
        <div key={i} className="flex items-center gap-2">
          <div className="text-xs text-gray-600 w-28 truncate">{d[keyField]}</div>
          <div className="flex-1 bg-gray-100 rounded-full h-2">
            <div className="bg-emerald-500 h-2 rounded-full transition-all" style={{ width: `${(d[valField] / max) * 100}%` }} />
          </div>
          <div className="text-xs font-semibold text-gray-800 w-20 text-right">{fmtL(d[valField])}</div>
        </div>
      ))}
    </div>
  );
}

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

export default function ReportsPage() {
  const navigate = useNavigate();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [loading, setLoading] = useState(true);
  const [invoices, setInvoices] = useState([]);
  const [overdue, setOverdue] = useState(null);
  const [monthlySummary, setMonthlySummary] = useState(null);
  const [paymentCollection, setPaymentCollection] = useState(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const startDate = `${year}-${String(month).padStart(2,'0')}-01`;
      const lastDay = new Date(year, month, 0).getDate();
      const endDate = `${year}-${String(month).padStart(2,'0')}-${lastDay}`;

      const [invRes, overdueRes, monthRes, payRes] = await Promise.allSettled([
        get(`/invoices?status=Finalized&date_from=${startDate}&date_to=${endDate}&limit=200`),
        get('/reports/overdue-summary'),
        get(`/reports/monthly-summary?year=${year}&month=${month}`),
        get(`/reports/payment-collection?start_date=${startDate}&end_date=${endDate}`),
      ]);

      if (invRes.status === 'fulfilled') {
        const d = invRes.value.data || invRes.value;
        setInvoices(d.invoices || []);
      }
      if (overdueRes.status === 'fulfilled') setOverdue(overdueRes.value.data || overdueRes.value);
      if (monthRes.status === 'fulfilled') setMonthlySummary(monthRes.value.data || monthRes.value);
      if (payRes.status === 'fulfilled') setPaymentCollection(payRes.value.data || payRes.value);
    } catch {
      toast.error('Failed to load report data');
    } finally {
      setLoading(false);
    }
  }, [year, month]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  // Compute KPIs from invoices
  const totalRevenue = invoices.reduce((s, inv) => s + (inv.grand_total || 0), 0);
  const billsCount = invoices.length;
  const avgBill = billsCount > 0 ? totalRevenue / billsCount : 0;
  const totalGST = invoices.reduce((s, inv) => {
    const tax = inv.tax_details || {};
    return s + (tax.cgst_amount || 0) + (tax.sgst_amount || 0);
  }, 0);
  const totalOutstanding = invoices.reduce((s, inv) => s + Math.max(0, inv.balance_due || 0), 0);

  // Top customers from invoices
  const customerMap = {};
  invoices.forEach(inv => {
    const key = inv.customer_name || 'Unknown';
    if (!customerMap[key]) customerMap[key] = { label: key, total: 0, bills: 0 };
    customerMap[key].total += inv.grand_total || 0;
    customerMap[key].bills += 1;
  });
  const topCustomers = Object.values(customerMap).sort((a, b) => b.total - a.total).slice(0, 5);

  // Payment method breakdown
  const payMethods = paymentCollection?.debit_payments?.by_method || {};
  const payMethodList = Object.entries(payMethods).map(([method, amount]) => ({ label: method, total: amount })).sort((a, b) => b.total - a.total);

  const monthLabel = `${MONTHS[month - 1]} ${year}`;

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-4 bg-white border-b border-gray-100">
        <button onClick={() => navigate(-1)} className="text-gray-700"><ChevronLeft size={22} /></button>
        <span className="font-bold text-gray-900">Reports</span>
        <button onClick={fetchAll} className="text-gray-500"><RefreshCw size={18} className={loading ? 'animate-spin' : ''} /></button>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-8 py-5 border-b border-gray-100 bg-white">
        <div>
          <div className="font-bold text-gray-900 text-xl">Reports &amp; Analytics</div>
          <div className="text-sm text-gray-500">Real billing data — {monthLabel}</div>
        </div>
        <div className="flex items-center gap-3">
          <select value={month} onChange={e => setMonth(Number(e.target.value))}
            className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-gray-700 bg-white">
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
          <select value={year} onChange={e => setYear(Number(e.target.value))}
            className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-gray-700 bg-white">
            {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <button onClick={fetchAll} className="flex items-center gap-2 border border-gray-200 bg-white text-sm text-gray-700 px-3 py-1.5 rounded-xl hover:bg-gray-50">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {/* Mobile period picker */}
      <div className="md:hidden flex gap-2 px-4 pt-3 pb-1 overflow-x-auto">
        {MONTHS.map((m, i) => (
          <button key={m} onClick={() => setMonth(i + 1)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${month === i + 1 ? 'bg-emerald-600 text-white' : 'bg-white border border-gray-200 text-gray-600'}`}>
            {m}
          </button>
        ))}
      </div>

      <div className="px-4 md:px-8 py-4 pb-24 md:pb-8 space-y-5">

        {/* KPI Grid */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <KpiCard label="Total Revenue" value={fmtL(totalRevenue)} sub={`${billsCount} invoices`} icon={IndianRupee} color="emerald" loading={loading} />
          <KpiCard label="Bills Count" value={billsCount} sub={monthLabel} icon={FileText} color="blue" loading={loading} />
          <KpiCard label="Avg Bill" value={fmtL(avgBill)} sub="per invoice" icon={TrendingUp} color="purple" loading={loading} />
          <KpiCard label="GST Collected" value={fmtL(totalGST)} sub="CGST + SGST @3%" icon={Percent} color="amber" loading={loading} />
        </div>

        {/* Outstanding row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <KpiCard label="Invoice Outstanding" value={fmtL(totalOutstanding)} sub="balance_due on finalized bills" icon={AlertCircle} color="amber" loading={loading} />
          <KpiCard label="Udhar Overdue" value={overdue ? fmtL(overdue.overdue_debits?.total || 0) : '—'} sub={overdue ? `${overdue.overdue_debits?.count || 0} customers` : ''} icon={AlertCircle} color="red" loading={loading} />
          <KpiCard label="Installment Overdue" value={overdue ? fmtL(overdue.overdue_installments?.total || 0) : '—'} sub={overdue ? `${overdue.overdue_installments?.count || 0} plans` : ''} icon={AlertCircle} color="red" loading={loading} />
        </div>

        {/* Top Customers + Payment methods */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Top customers */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="font-bold text-gray-900 text-sm flex items-center gap-2">
                <Users size={14} className="text-emerald-600" /> Top Customers — {monthLabel}
              </div>
              <button onClick={() => navigate('/customers')} className="text-xs text-emerald-600 font-medium">View All →</button>
            </div>
            {loading ? (
              <div className="space-y-2">{[1,2,3].map(i => <div key={i} className="h-5 bg-gray-100 rounded animate-pulse" />)}</div>
            ) : topCustomers.length === 0 ? (
              <div className="text-sm text-gray-400 text-center py-6">No finalized invoices this month</div>
            ) : (
              <MiniBar data={topCustomers} keyField="label" valField="total" />
            )}
            {!loading && topCustomers.length > 0 && (
              <div className="mt-3 divide-y divide-gray-50">
                {topCustomers.map((c, i) => (
                  <div key={i} className="flex items-center justify-between py-2">
                    <div>
                      <div className="text-xs font-semibold text-gray-900">{c.label}</div>
                      <div className="text-[10px] text-gray-400">{c.bills} bill{c.bills !== 1 ? 's' : ''}</div>
                    </div>
                    <div className="text-sm font-bold text-emerald-600">{fmt(c.total)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Payment methods */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
            <div className="font-bold text-gray-900 text-sm mb-3 flex items-center gap-2">
              <IndianRupee size={14} className="text-blue-600" /> Payment Methods — {monthLabel}
            </div>
            {loading ? (
              <div className="space-y-2">{[1,2,3].map(i => <div key={i} className="h-5 bg-gray-100 rounded animate-pulse" />)}</div>
            ) : payMethodList.length === 0 ? (
              <div className="text-sm text-gray-400 text-center py-6">No payment data for this period</div>
            ) : (
              <>
                <MiniBar data={payMethodList} keyField="label" valField="total" />
                <div className="mt-3 pt-3 border-t border-gray-100 text-xs text-gray-500">
                  Total collected: <span className="font-bold text-gray-900">{fmtL(paymentCollection?.total_collected || 0)}</span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Jewellery Entries (from monthly summary) */}
        {monthlySummary && (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
            <div className="font-bold text-gray-900 text-sm mb-3">Jewellery Operations — {monthLabel}</div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="text-center p-3 bg-slate-50 rounded-xl">
                <div className="text-lg font-bold text-slate-900">{monthlySummary.jewellery_entries || 0}</div>
                <div className="text-xs text-gray-400">Entries</div>
              </div>
              <div className="text-center p-3 bg-slate-50 rounded-xl">
                <div className="text-lg font-bold text-slate-900">{monthlySummary.settlements?.count || 0}</div>
                <div className="text-xs text-gray-400">Settlements</div>
              </div>
              <div className="text-center p-3 bg-emerald-50 rounded-xl">
                <div className="text-lg font-bold text-emerald-700">{(monthlySummary.settlements?.total_fine_paid || 0).toFixed(3)}g</div>
                <div className="text-xs text-gray-400">Fine Paid</div>
              </div>
              <div className="text-center p-3 bg-blue-50 rounded-xl">
                <div className="text-lg font-bold text-blue-700">{fmtL(monthlySummary.settlements?.total_cash_paid || 0)}</div>
                <div className="text-xs text-gray-400">Cash Paid</div>
              </div>
            </div>
          </div>
        )}

        {/* Recent Invoices */}
        {!loading && invoices.length > 0 && (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-50 flex items-center justify-between">
              <span className="font-bold text-gray-900 text-sm">Finalized Invoices — {monthLabel}</span>
              <button onClick={() => navigate('/invoices')} className="text-xs text-emerald-600 font-medium">View All →</button>
            </div>
            <div className="divide-y divide-gray-50">
              {invoices.slice(0, 10).map(inv => (
                <div key={inv.id} className="flex items-center justify-between px-4 py-2.5">
                  <div>
                    <div className="text-xs font-semibold text-gray-900">{inv.customer_name}</div>
                    <div className="text-[10px] text-gray-400">{inv.invoice_number} · {new Date(inv.created_at).toLocaleDateString('en-IN', { day:'numeric', month:'short' })}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold text-emerald-600">{fmt(inv.grand_total)}</div>
                    {(inv.balance_due || 0) > 0.5 && (
                      <div className="text-[10px] text-amber-600 font-semibold">Due: {fmt(inv.balance_due)}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
