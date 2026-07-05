import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Plus, Filter, RefreshCw, Calendar, MoreVertical, Download, X } from 'lucide-react';
import { get } from '../utils/api';
import apiClient from '../utils/api';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import BillingPipeline from '../components/billing/BillingPipeline';
import InvoiceCard from '../components/billing/InvoiceCard';
import ConvertRevealTap from '../components/billing/ConvertRevealTap';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';

/* ─── Invoice Excel Export Modal ─────────────────────────────────────────── */
function ExportModal({ onClose, currentFirmId }) {
  const todayStr = new Date().toISOString().split('T')[0];
  const firstOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0];

  const [mode, setMode] = useState('date');          // 'date' | 'number'
  const [startDate, setStartDate] = useState(firstOfMonth);
  const [endDate, setEndDate] = useState(todayStr);
  const [startInv, setStartInv] = useState('');
  const [endInv, setEndInv] = useState('');
  const [loading, setLoading] = useState(false);

  const download = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ firm_id: currentFirmId || 'NJ' });
      if (mode === 'date') {
        if (startDate) params.set('start_date', startDate);
        if (endDate)   params.set('end_date', endDate);
      } else {
        if (startInv) params.set('start_invoice', startInv);
        if (endInv)   params.set('end_invoice', endInv);
      }
      const res = await apiClient.get(`/exports/invoices/csv?${params}`, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `invoices_${new Date().toISOString().slice(0,10)}.csv`;
      document.body.appendChild(a); a.click();
      document.body.removeChild(a); URL.revokeObjectURL(url);
      toast.success('Downloaded — open in Excel');
      onClose();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Export failed');
    } finally { setLoading(false); }
  };

  const inp = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-emerald-400';

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/40 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white rounded-t-2xl md:rounded-2xl w-full max-w-sm p-5 shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="font-bold text-gray-900 text-base flex items-center gap-2">
              <Download size={16} className="text-emerald-600" /> Export Invoices to Excel
            </div>
            <div className="text-xs text-gray-400 mt-0.5">Downloads as .csv — open in Microsoft Excel or Google Sheets</div>
          </div>
          <button onClick={onClose}><X size={18} className="text-gray-400" /></button>
        </div>

        {/* Columns preview */}
        <div className="bg-slate-50 rounded-xl p-3 mb-4 text-[10px] text-slate-500 leading-5 font-mono">
          Invoice No. · Name · <span className="italic text-slate-400">[your tag]</span> · Taxable · Final Amount · Discount ·
          Total Receivable · Bank Rec · Cash Rec · Advance Cash · Advance Bank ·
          CGST · SGST · Total GST · Debit
        </div>

        {/* Filter mode toggle */}
        <div className="flex rounded-xl overflow-hidden border border-gray-200 mb-4 text-sm font-semibold">
          <button onClick={() => setMode('date')}
            className={`flex-1 py-2 transition-colors ${mode === 'date' ? 'bg-emerald-600 text-white' : 'text-gray-500 hover:bg-gray-50'}`}>
            By Date Range
          </button>
          <button onClick={() => setMode('number')}
            className={`flex-1 py-2 transition-colors ${mode === 'number' ? 'bg-emerald-600 text-white' : 'text-gray-500 hover:bg-gray-50'}`}>
            By Invoice #
          </button>
        </div>

        {mode === 'date' ? (
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div>
              <label className="text-xs font-medium text-gray-600 mb-1 block">From date</label>
              <input type="date" value={startDate} max={todayStr} onChange={e => setStartDate(e.target.value)} className={inp} />
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600 mb-1 block">To date</label>
              <input type="date" value={endDate} max={todayStr} onChange={e => setEndDate(e.target.value)} className={inp} />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div>
              <label className="text-xs font-medium text-gray-600 mb-1 block">From Invoice #</label>
              <input type="number" min="1" value={startInv} onChange={e => setStartInv(e.target.value)} placeholder="e.g. 1" className={inp} />
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600 mb-1 block">To Invoice #</label>
              <input type="number" min="1" value={endInv} onChange={e => setEndInv(e.target.value)} placeholder="e.g. 100" className={inp} />
            </div>
          </div>
        )}

        <button onClick={download} disabled={loading}
          className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2">
          {loading ? <><RefreshCw size={14} className="animate-spin" /> Generating…</> : <><Download size={14} /> Download Excel (.csv)</>}
        </button>
        <p className="text-[10px] text-center text-gray-400 mt-2">Only Finalized invoices are included. Opens in Excel / Numbers / Google Sheets.</p>
      </div>
    </div>
  );
}

/* ─── CA Pack (Bulk PDF ZIP) Modal ───────────────────────────────────────── */
function CaPackModal({ onClose, currentFirmId }) {
  const [startInv, setStartInv] = useState('');
  const [endInv, setEndInv]     = useState('');
  const [job, setJob]           = useState(null);   // {job_id, total, status, progress}
  const [polling, setPolling]   = useState(false);
  const pollRef = React.useRef(null);

  const start = async () => {
    if (!startInv || !endInv) { toast.error('Enter both invoice numbers'); return; }
    if (parseInt(endInv) < parseInt(startInv)) { toast.error('End # must be ≥ Start #'); return; }
    try {
      const res = await apiClient.post(
        `/exports/invoices/bulk-zip?start_invoice=${startInv}&end_invoice=${endInv}`
      );
      setJob({ job_id: res.data.job_id, total: res.data.total, status: 'queued', progress: 0 });
      setPolling(true);
    } catch (e) { toast.error(e?.response?.data?.detail || 'Failed to start export'); }
  };

  // Poll every 1.5 s while processing
  React.useEffect(() => {
    if (!polling || !job?.job_id) return;
    pollRef.current = setInterval(async () => {
      try {
        const res = await apiClient.get(`/exports/bulk-jobs/${job.job_id}`);
        const d = res.data;
        setJob(prev => ({ ...prev, ...d }));
        if (d.status === 'done' || d.status === 'error') {
          setPolling(false);
          clearInterval(pollRef.current);
        }
      } catch { clearInterval(pollRef.current); setPolling(false); }
    }, 1500);
    return () => clearInterval(pollRef.current);
  }, [polling, job?.job_id]);

  const download = async () => {
    try {
      const res = await apiClient.get(`/exports/bulk-jobs/${job.job_id}/download`, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/zip' }));
      const a = document.createElement('a'); a.href = url;
      a.download = `invoices_pack_${startInv}_to_${endInv}.zip`;
      document.body.appendChild(a); a.click();
      document.body.removeChild(a); URL.revokeObjectURL(url);
      toast.success('Downloaded! PDF invoices ready — send the ZIP to your CA.');
    } catch { toast.error('Download failed'); }
  };

  const pct = job?.total ? Math.round((job.progress || 0) / job.total * 100) : 0;
  const inp = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-emerald-400 font-mono';

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/40 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white rounded-t-2xl md:rounded-2xl w-full max-w-sm p-5 shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-1">
          <div className="font-bold text-gray-900 text-base flex items-center gap-2">
            <Download size={16} className="text-purple-600" /> CA Invoice Pack
          </div>
          <button onClick={onClose}><X size={18} className="text-gray-400" /></button>
        </div>
        <p className="text-xs text-gray-400 mb-4">
          Generates a ZIP of proper PDF invoices with full colours and backgrounds — ready to send directly to your CA.
          ZIP is auto-deleted from the server after you download it.
        </p>

        {!job ? (
          <>
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div>
                <label className="text-xs font-medium text-gray-600 mb-1 block">From Invoice #</label>
                <input type="number" min="1" value={startInv} onChange={e => setStartInv(e.target.value)}
                  placeholder="e.g. 1" className={inp} />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600 mb-1 block">To Invoice #</label>
                <input type="number" min="1" value={endInv} onChange={e => setEndInv(e.target.value)}
                  placeholder="e.g. 35" className={inp} />
              </div>
            </div>
            {startInv && endInv && parseInt(endInv) >= parseInt(startInv) && (
              <div className="text-[11px] text-emerald-700 bg-emerald-50 rounded-xl px-3 py-2 mb-3 font-semibold">
                Up to {parseInt(endInv) - parseInt(startInv) + 1} invoices will be packed
              </div>
            )}
            <button onClick={start}
              className="w-full bg-purple-600 hover:bg-purple-700 text-white py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2">
              <Download size={14} /> Generate ZIP in Background
            </button>
          </>
        ) : (
          <div className="space-y-4">
            {/* Status */}
            <div className="flex items-center gap-3">
              <div className={`w-3 h-3 rounded-full flex-shrink-0 ${
                job.status === 'done' ? 'bg-emerald-500' :
                job.status === 'error' ? 'bg-red-500' :
                'bg-blue-500 animate-pulse'
              }`} />
              <div>
                <div className="text-sm font-semibold text-gray-800 capitalize">
                  {job.status === 'queued' ? 'Queued — starting…' :
                   job.status === 'processing' ? `Processing ${job.progress} of ${job.total} invoices…` :
                   job.status === 'done' ? `Done! ${job.total} invoices ready` :
                   `Error: ${job.error || 'Unknown error'}`}
                </div>
                {job.status !== 'done' && job.status !== 'error' && (
                  <div className="text-xs text-gray-400">Processing in background — stay on this page</div>
                )}
              </div>
            </div>

            {/* Progress bar */}
            {(job.status === 'processing' || job.status === 'done') && (
              <div>
                <div className="flex justify-between text-xs text-gray-500 mb-1">
                  <span>{job.progress} / {job.total} invoices</span>
                  <span>{pct}%</span>
                </div>
                <div className="w-full bg-gray-100 rounded-full h-2">
                  <div className="bg-emerald-500 h-2 rounded-full transition-all duration-300"
                    style={{ width: `${pct}%` }} />
                </div>
              </div>
            )}

            {job.status === 'done' && (
              <button onClick={download}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2">
                <Download size={16} /> Download ZIP ({job.total} invoices)
              </button>
            )}

            {job.status === 'error' && (
              <button onClick={() => setJob(null)}
                className="w-full border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm">
                Try Again
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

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
  const [showExport, setShowExport] = useState(false);
  const [showCaPack, setShowCaPack] = useState(false);
  // Sorting
  const [sortBy, setSortBy]       = useState('invoice_number');
  const [sortOrder, setSortOrder] = useState('desc');
  // Page size: 0 = "All"
  const [pageSize, setPageSize]   = useState(15);

  // Close admin menu on outside click
  useEffect(() => {
    if (!adminMenuOpen) return;
    const onClick = (e) => {
      if (adminMenuRef.current && !adminMenuRef.current.contains(e.target)) setAdminMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [adminMenuOpen]);

  const pageRef = useRef(0);
  const reqIdRef = useRef(0);

  const fetchInvoices = useCallback(async () => {
    const myReqId = ++reqIdRef.current;
    try {
      setLoading(true);
      const effectiveLimit = pageSize === 0 ? 10000 : pageSize;
      const skip = pageSize === 0 ? 0 : pageRef.current * pageSize;
      let url = `/invoices?limit=${effectiveLimit}&skip=${skip}&firm_id=${currentFirmId}`;
      url += `&sort_by=${sortBy}&sort_order=${sortOrder}`;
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
  }, [statusFilter, search, dateFilter, customFrom, customTo, currentFirmId, missingHuid, sortBy, sortOrder, pageSize]);

  // Single effect — fires whenever page, filters, search, or sort change
  useEffect(() => {
    pageRef.current = page;
    fetchInvoices();
  }, [page, statusFilter, dateFilter, customFrom, customTo, search, currentFirmId, missingHuid, sortBy, sortOrder, pageSize]); // eslint-disable-line

  // Debounced search — reset to page 0 on new search query (triggers the effect above)
  const isSearchMount = useRef(true);
  useEffect(() => {
    if (isSearchMount.current) { isSearchMount.current = false; return; }
    const t = setTimeout(() => setPage(0), 400);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line

  // Patch a single invoice in local state — no re-fetch needed
  const handleUpdateInvoice = useCallback((id, patch) => {
    setInvoices(prev => prev.map(inv => inv.id === id ? { ...inv, ...patch } : inv));
  }, []);

  // Toggle sort: same field flips asc/desc; new field defaults to desc
  const handleSort = (field) => {
    if (sortBy === field) {
      setSortOrder(o => o === 'desc' ? 'asc' : 'desc');
    } else {
      setSortBy(field);
      setSortOrder('desc');
    }
    setPage(0);
  };

  const totalPages = pageSize === 0 ? 1 : Math.ceil(total / pageSize);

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
          <h1 className="font-bold text-gray-900 text-xl"><ConvertRevealTap>Invoices</ConvertRevealTap></h1>
          <p className="text-sm text-gray-500">{total} total records</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }}
              type="search"
              inputMode="search"
              enterKeyHint="search"
              placeholder="Search HUID (or HUID1,HUID2), name, invoice #..."
              className="pl-9 pr-4 py-2 border border-gray-200 rounded-xl text-sm w-64 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400"
            />
          </div>
          <button onClick={() => navigate('/pos')} className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-semibold transition-colors">
            <Plus size={16} /> New Invoice
          </button>
          {user?.role === 'admin' && (
            <button onClick={() => setShowExport(true)}
              className="flex items-center gap-1.5 border border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-3 py-2 rounded-xl text-sm font-semibold transition-colors"
              title="Export to Excel">
              <Download size={15} /> Excel
            </button>
          )}
          {user?.role === 'admin' && (
            <button onClick={() => setShowCaPack(true)}
              className="flex items-center gap-1.5 border border-purple-200 text-purple-700 bg-purple-50 hover:bg-purple-100 px-3 py-2 rounded-xl text-sm font-semibold transition-colors"
              title="Generate CA invoice ZIP">
              <Download size={15} /> CA Pack
            </button>
          )}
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
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }}
                type="search"
                inputMode="search"
                enterKeyHint="search"
                placeholder="Search HUID (or HUID1,HUID2), name, invoice #, WhatsApp..."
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
              onClick={() => { setStatusFilter(f.value); setPage(0); }}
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

        {/* ── Sort + Page-size toolbar ── */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 py-1 mb-1">
          {/* Sort controls */}
          <div className="flex items-center gap-1 flex-wrap">
            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mr-1">Sort:</span>
            {[
              { key: 'invoice_number', label: 'Invoice #' },
              { key: 'created_at',     label: 'Date'      },
              { key: 'customer_name',  label: 'Customer'  },
              { key: 'grand_total',    label: 'Amount'    },
              { key: 'balance_due',    label: 'Balance'   },
            ].map(({ key, label }) => {
              const active = sortBy === key;
              return (
                <button
                  key={key}
                  onClick={() => handleSort(key)}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors border ${
                    active
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-gray-600 border-gray-200 hover:border-emerald-400 hover:text-emerald-700'
                  }`}
                >
                  {label}
                  {active ? (
                    sortOrder === 'desc'
                      ? <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5"/><polyline points="5 12 12 19 19 12"/></svg>
                      : <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14"/><polyline points="19 12 12 5 5 12"/></svg>
                  ) : (
                    <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" opacity="0.4"><path d="M12 19V5"/><polyline points="5 12 12 19 19 12"/></svg>
                  )}
                </button>
              );
            })}
          </div>

          {/* Page-size selector */}
          <div className="flex items-center gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mr-1">Show:</span>
            {[15, 20, 40, 50, 100, 0].map(n => (
              <button
                key={n}
                onClick={() => { setPageSize(n); setPage(0); }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors border ${
                  pageSize === n
                    ? 'bg-slate-700 text-white border-slate-700'
                    : 'bg-white text-gray-600 border-gray-200 hover:border-slate-400'
                }`}
              >
                {n === 0 ? 'All' : n}
              </button>
            ))}
            <span className="text-[10px] text-gray-400 ml-1">of {total}</span>
          </div>
        </div>

        {/* Invoice list */}
        {invoices.length > 0 && (
          <div className="flex flex-col gap-2.5">
            {invoices.map(inv => (
              <InvoiceCard key={inv.id} invoice={inv} onRefresh={fetchInvoices} onUpdateInvoice={handleUpdateInvoice} />
            ))}
          </div>
        )}

        {/* Pagination — hidden when showing All */}
        {pageSize !== 0 && totalPages > 1 && (
          <div className="flex items-center justify-center gap-2 mt-6 flex-wrap">
            <button
              onClick={() => setPage(0)} disabled={page === 0}
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-gray-200 disabled:opacity-30 hover:bg-gray-50"
            >«</button>
            <button
              onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-200 disabled:opacity-30 hover:bg-gray-50"
            >← Prev</button>

            {/* Page number buttons — show window around current page */}
            {Array.from({ length: totalPages }, (_, i) => i)
              .filter(i => i === 0 || i === totalPages - 1 || Math.abs(i - page) <= 2)
              .reduce((acc, i, idx, arr) => {
                if (idx > 0 && arr[idx - 1] !== i - 1) acc.push('…');
                acc.push(i);
                return acc;
              }, [])
              .map((item, idx) =>
                item === '…'
                  ? <span key={`e${idx}`} className="text-gray-400 text-xs px-1">…</span>
                  : <button key={item} onClick={() => setPage(item)}
                      className={`w-8 h-8 rounded-lg text-xs font-semibold border transition-colors ${
                        item === page
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'border-gray-200 hover:bg-gray-50 text-gray-600'
                      }`}>
                      {item + 1}
                    </button>
              )}

            <button
              onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-200 disabled:opacity-30 hover:bg-gray-50"
            >Next →</button>
            <button
              onClick={() => setPage(totalPages - 1)} disabled={page >= totalPages - 1}
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-gray-200 disabled:opacity-30 hover:bg-gray-50"
            >»</button>
            <span className="text-xs text-gray-400 ml-1">
              {page * pageSize + 1}–{Math.min((page + 1) * pageSize, total)} of {total}
            </span>
          </div>
        )}
      </div>

      <BottomNavigation />
      {showExport && <ExportModal onClose={() => setShowExport(false)} currentFirmId={currentFirmId} />}
      {showCaPack && <CaPackModal onClose={() => setShowCaPack(false)} currentFirmId={currentFirmId} />}
    </AppLayout>
  );
}
