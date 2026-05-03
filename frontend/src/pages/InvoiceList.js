import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Plus, Filter, RefreshCw, Calendar, MoreVertical } from 'lucide-react';
import { get } from '../utils/api';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import BillingPipeline from '../components/billing/BillingPipeline';
import InvoiceCard from '../components/billing/InvoiceCard';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';

const DATE_FILTERS = [
  { label: 'All Time', value: '' },
  { label: 'Today', value: 'today' },
  { label: 'This Week', value: 'week' },
  { label: 'This Month', value: 'month' },
  { label: 'Custom', value: 'custom' },
];

function getDateRange(filter) {
  const now = new Date();
  const fmt = d => d.toISOString().split('T')[0];
  switch (filter) {
    case 'today': return { from: fmt(now), to: fmt(now) };
    case 'week': { const d = new Date(now); d.setDate(d.getDate() - 7); return { from: fmt(d), to: fmt(now) }; }
    case 'month': { const d = new Date(now.getFullYear(), now.getMonth(), 1); return { from: fmt(d), to: fmt(now) }; }
    default: return { from: '', to: '' };
  }
}

const STATUS_FILTERS = [
  { label: 'All', value: '' },
  { label: 'Draft', value: 'Draft' },
  { label: 'Finalized', value: 'Finalized' },
  { label: 'Estimate', value: 'Estimate' },
];

const fmt = n => `₹${(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

export default function InvoiceList() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { currentFirmId } = useSecondFirm();
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [showSearch, setShowSearch] = useState(false);
  const [dateFilter, setDateFilter] = useState('');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [missingHuid, setMissingHuid] = useState(false);
  const [adminMenuOpen, setAdminMenuOpen] = useState(false);
  const adminMenuRef = useRef(null);

  // Close admin menu on outside click
  useEffect(() => {
    if (!adminMenuOpen) return;
    const onClick = (e) => {
      if (adminMenuRef.current && !adminMenuRef.current.contains(e.target)) setAdminMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [adminMenuOpen]);
  const PAGE_SIZE = 30;

  const pageRef = useRef(0);
  const reqIdRef = useRef(0);

  const fetchInvoices = useCallback(async () => {
    const myReqId = ++reqIdRef.current;
    try {
      setLoading(true);
      const skip = pageRef.current * PAGE_SIZE;
      let url = `/invoices?limit=${PAGE_SIZE}&skip=${skip}&firm_id=${currentFirmId}`;
      if (statusFilter) url += `&status=${statusFilter}`;
      if (search.trim()) url += `&search=${encodeURIComponent(search.trim())}`;
      if (missingHuid) url += `&missing_huid=true`;
      // Date range filter
      const range = dateFilter === 'custom' ? { from: customFrom, to: customTo } : getDateRange(dateFilter);
      if (range.from) url += `&date_from=${range.from}`;
      if (range.to) url += `&date_to=${range.to}`;
      const res = await get(url);
      const data = res.data || res;
      // Stale-response guard — only the latest fetch's response wins
      if (myReqId !== reqIdRef.current) return;
      setInvoices(data.invoices || []);
      setTotal(data.total || 0);
    } catch (err) {
      if (myReqId !== reqIdRef.current) return;
      toast.error('Failed to load invoices');
    } finally {
      if (myReqId === reqIdRef.current) setLoading(false);
    }
  }, [statusFilter, search, dateFilter, customFrom, customTo, currentFirmId, missingHuid]);

  // Single effect — fires whenever page, filters, or search change
  useEffect(() => {
    pageRef.current = page;
    fetchInvoices();
  }, [page, statusFilter, dateFilter, customFrom, customTo, search, currentFirmId, missingHuid]); // eslint-disable-line

  // Debounced search — reset to page 0 on new search query (triggers the effect above)
  const isSearchMount = useRef(true);
  useEffect(() => {
    if (isSearchMount.current) { isSearchMount.current = false; return; }
    const t = setTimeout(() => setPage(0), 400);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line

  const totalPages = Math.ceil(total / PAGE_SIZE);

  // Count by status from current results (approximate)
  const counts = invoices.reduce((acc, inv) => {
    acc[inv.status] = (acc[inv.status] || 0) + 1;
    return acc;
  }, {});

  return (
    <AppLayout>
      <BillingPipeline active="invoices" />

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-white">
        <div>
          <h1 className="font-bold text-gray-900 text-xl">Invoices</h1>
          <p className="text-sm text-gray-500">{total} total records</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search HUID, name, invoice #..."
              className="pl-9 pr-4 py-2 border border-gray-200 rounded-xl text-sm w-64 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400"
            />
          </div>
          <button onClick={() => navigate('/pos')} className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-semibold transition-colors">
            <Plus size={16} /> New Invoice
          </button>
          {user?.role === 'admin' && (
            <div className="relative" ref={adminMenuRef}>
              <button
                onClick={() => setAdminMenuOpen(v => !v)}
                className="w-10 h-10 flex items-center justify-center rounded-xl border border-gray-200 bg-white text-slate-600 hover:bg-slate-50"
                title="Admin tools"
              >
                <MoreVertical size={18}/>
              </button>
              {adminMenuOpen && (
                <div className="absolute right-0 top-full mt-1 z-30 bg-white border border-slate-200 rounded-xl shadow-lg py-1 min-w-[200px]">
                  <button
                    onClick={async () => {
                      setAdminMenuOpen(false);
                      if (!window.confirm('Recalculate balance_due for ALL invoices? Safe to run multiple times.')) return;
                      try {
                        const { post: apiPost } = await import('../utils/api');
                        const r = await apiPost('/invoices/recalculate-balances');
                        const data = r.data || r;
                        toast.success(data.message || `${data.fixed} invoices fixed`);
                        fetchInvoices();
                      } catch (e) { toast.error(e?.response?.data?.detail || 'Recalculation failed'); }
                    }}
                    className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >🔧 Fix Balances</button>
                  <button
                    onClick={async () => {
                      setAdminMenuOpen(false);
                      const startNum = prompt('Reset invoice counter. Next invoice will be #:', '1');
                      if (!startNum || isNaN(parseInt(startNum))) return;
                      const n = parseInt(startNum);
                      try {
                        const { post: apiPost } = await import('../utils/api');
                        await apiPost(`/invoices/reset-counter?new_start=${n}`);
                        toast.success(`Counter reset. Next invoice: NJ/1/INV/${String(n).padStart(4,'0')}`);
                        fetchInvoices();
                      } catch(e) {
                        const msg = e?.response?.data?.detail || 'Reset failed';
                        if (msg.includes('Cannot reset')) {
                          if (window.confirm(`${msg}\n\nForce reset anyway? (DANGEROUS)`)) {
                            const { post: apiPost } = await import('../utils/api');
                            await apiPost(`/invoices/reset-counter?new_start=${n}&force=true`);
                            toast.success('Counter force-reset');
                            fetchInvoices();
                          }
                        } else { toast.error(msg); }
                      }
                    }}
                    className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >Reset Invoice Counter</button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Mobile header */}
      <div className="md:hidden">
        <div className="flex items-center justify-between px-4 py-3 bg-white border-b border-gray-100">
          <span className="font-bold text-gray-900 text-base">Invoices</span>
          <div className="flex items-center gap-2">
            <button onClick={() => setShowSearch(!showSearch)} className="w-9 h-9 border border-gray-200 rounded-xl flex items-center justify-center">
              <Search size={15} className="text-gray-600" />
            </button>
            <button onClick={() => { setPage(0); }} className="w-9 h-9 border border-gray-200 rounded-xl flex items-center justify-center">
              <RefreshCw size={15} className={`text-gray-600 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button onClick={() => navigate('/pos')} className="bg-emerald-600 text-white text-sm font-semibold px-3 py-1.5 rounded-xl flex items-center gap-1">
              <Plus size={14} /> New
            </button>
          </div>
        </div>
        {showSearch && (
          <div className="px-4 py-2 bg-white border-b border-gray-100">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                autoFocus
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search HUID, name, invoice #, WhatsApp..."
                className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
            </div>
          </div>
        )}
      </div>

      <div className="px-4 md:px-6 py-3 pb-24 md:pb-8">
        {/* Status filter pills */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar mb-3">
          {STATUS_FILTERS.map(f => (
            <button
              key={f.label}
              onClick={() => setStatusFilter(f.value)}
              className={`flex-shrink-0 px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${
                statusFilter === f.value
                  ? 'bg-slate-800 text-white'
                  : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
            >
              {f.label}
              {f.value === '' && total > 0 && <span className="ml-1.5 text-xs opacity-70">{total}</span>}
            </button>
          ))}
        </div>

        {/* Date filter — collapsed by default; show active label as a badge */}
        <details className="mb-3 group" open={!!dateFilter}>
          <summary className="flex items-center gap-2 cursor-pointer text-xs font-medium text-gray-600 select-none list-none">
            <Calendar size={13} className="text-gray-400 flex-shrink-0" />
            <span>Filter by date</span>
            {dateFilter && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-semibold">
                {DATE_FILTERS.find(f => f.value === dateFilter)?.label || 'Custom'}
              </span>
            )}
            <span className="ml-auto text-gray-400 group-open:rotate-180 transition-transform">▾</span>
          </summary>
          <div className="mt-2 flex gap-2 overflow-x-auto no-scrollbar items-center">
            {DATE_FILTERS.map(f => (
              <button
                key={f.value}
                onClick={() => setDateFilter(f.value)}
                className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  dateFilter === f.value
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white border border-gray-200 text-gray-500 hover:bg-gray-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          {dateFilter === 'custom' && (
            <div className="mt-2 flex gap-2 items-center flex-wrap">
              <input type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)}
                className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30" />
              <span className="text-xs text-gray-400">to</span>
              <input type="date" value={customTo} onChange={e => setCustomTo(e.target.value)}
                className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30" />
            </div>
          )}
        </details>

        {/* BIS Compliance: Missing HUID filter — NJ mode only */}
        {currentFirmId !== 'IE1' && (
          <div className="mb-3">
            <button
              onClick={() => { setMissingHuid(v => !v); setPage(0); }}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors border ${
                missingHuid
                  ? 'bg-orange-100 border-orange-400 text-orange-700'
                  : 'bg-white border-gray-200 text-gray-600 hover:bg-orange-50 hover:border-orange-300'
              }`}
              title="BIS Rule: Gold/Silver items with net weight above 2g must have a HUID. Exceptions: items with 'copper' or 'jadtar' in the description."
            >
              <span className={`w-2 h-2 rounded-full ${missingHuid ? 'bg-orange-500' : 'bg-gray-300'}`} />
              {missingHuid ? `Missing HUID (${total} invoices)` : 'Missing HUID Check'}
            </button>
            {missingHuid && (
              <p className="text-xs text-orange-600 mt-1 ml-1">
                Showing finalized invoices with items &gt;2g net weight and no HUID. Copper &amp; jadtar items are excluded (BIS exempt).
              </p>
            )}
          </div>
        )}

        {/* Loading */}
        {loading && invoices.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-gray-400">
            <RefreshCw size={24} className="animate-spin mb-3" />
            <span className="text-sm">Loading invoices...</span>
          </div>
        )}

        {/* Empty state */}
        {!loading && invoices.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-gray-400">
            <Filter size={32} className="mb-3 opacity-50" />
            <span className="text-sm font-medium">No invoices found</span>
            <span className="text-xs mt-1">
              {search ? 'Try a different search term' : 'Create your first invoice from POS'}
            </span>
            <button onClick={() => navigate('/pos')} className="mt-4 bg-emerald-600 text-white px-4 py-2 rounded-xl text-sm font-semibold">
              Create Invoice
            </button>
          </div>
        )}

        {/* Invoice list */}
        {invoices.length > 0 && (
          <div className="flex flex-col gap-2.5">
            {invoices.map(inv => (
              <InvoiceCard key={inv.id} invoice={inv} onRefresh={fetchInvoices} />
            ))}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-3 mt-6">
            <button
              onClick={() => setPage(p => Math.max(0, p - 1))}
              disabled={page === 0}
              className="px-3 py-1.5 text-sm font-medium rounded-lg border border-gray-200 disabled:opacity-40"
            >
              Previous
            </button>
            <span className="text-sm text-gray-500">
              Page {page + 1} of {totalPages}
            </span>
            <button
              onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              className="px-3 py-1.5 text-sm font-medium rounded-lg border border-gray-200 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        )}
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
