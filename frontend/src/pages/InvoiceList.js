import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../utils/api';
import {
  ArrowLeft, FileText, Printer, Search, Filter, Link2,
  Loader2, ChevronLeft, ChevronRight, Clock, CheckCircle, XCircle
} from 'lucide-react';
import { toast } from 'sonner';

function fmtINR(n) { return (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
function fmtDate(d) {
  if (!d) return '—';
  try { return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch { return d; }
}

const STATUS_COLORS = {
  Draft: 'bg-slate-100 text-slate-600',
  Estimate: 'bg-amber-100 text-amber-700',
  Finalized: 'bg-emerald-100 text-emerald-700',
  Cancelled: 'bg-red-100 text-red-600',
};

const STATUS_ICONS = {
  Draft: Clock,
  Estimate: Clock,
  Finalized: CheckCircle,
  Cancelled: XCircle,
};

export default function InvoiceList() {
  const navigate = useNavigate();
  const [invoices, setInvoices] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [page, setPage] = useState(0);
  const perPage = 20;

  const fetchInvoices = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      params.set('limit', perPage);
      params.set('skip', page * perPage);
      const res = await get(`/invoices?${params.toString()}`);
      const data = res.data || res;
      setInvoices(data.invoices || []);
      setTotal(data.total || 0);
    } catch (err) {
      toast.error('Failed to load invoices');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, page]);

  useEffect(() => { fetchInvoices(); }, [fetchInvoices]);

  const filtered = searchQ
    ? invoices.filter(inv =>
        (inv.invoice_number || '').toLowerCase().includes(searchQ.toLowerCase()) ||
        (inv.customer_name || '').toLowerCase().includes(searchQ.toLowerCase())
      )
    : invoices;

  const totalPages = Math.ceil(total / perPage);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-blue-50/30 p-4" style={{ fontFamily: "'Inter', sans-serif" }}>
      <button onClick={() => navigate('/')} className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 mb-3">
        <ArrowLeft size={16} /> Back to Dashboard
      </button>

      {/* Header */}
      <div className="bg-white rounded-2xl shadow-sm px-4 py-3 flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="bg-emerald-100 rounded-lg w-8 h-8 flex items-center justify-center">
            <FileText size={16} className="text-emerald-600" />
          </div>
          <div>
            <h1 className="text-lg font-semibold" style={{ fontFamily: "'Poppins', sans-serif" }}>All Invoices</h1>
            <p className="text-xs text-slate-400">{total} total invoices</p>
          </div>
        </div>
        <button onClick={() => navigate('/pos')} className="text-xs font-medium px-3 py-1.5 rounded-lg text-white" style={{ background: 'linear-gradient(135deg, #10B981, #059669)' }}>
          + New Invoice
        </button>
      </div>

      {/* Filters */}
      <div className="flex gap-2 mb-4 overflow-x-auto pb-1">
        {['', 'Finalized', 'Draft', 'Estimate', 'Cancelled'].map(s => (
          <button key={s} onClick={() => { setStatusFilter(s); setPage(0); }}
            className={`flex-shrink-0 px-4 py-2 rounded-full text-xs font-medium transition-colors ${
              statusFilter === s ? 'bg-emerald-500 text-white' : 'bg-white text-slate-500 hover:bg-slate-100 border border-slate-200'
            }`}>
            {s || 'All'}
          </button>
        ))}
      </div>

      {/* Search */}
      <div className="relative mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
        <input value={searchQ} onChange={e => setSearchQ(e.target.value)}
          placeholder="Search by invoice number or customer..."
          className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-emerald-400 shadow-sm" />
      </div>

      {/* Invoice List */}
      <div className="space-y-2">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="animate-spin text-slate-400" size={24} />
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-xl shadow-sm p-12 text-center">
            <FileText size={32} className="text-slate-300 mx-auto mb-3" />
            <p className="text-sm text-slate-500">No invoices found</p>
            <button onClick={() => navigate('/pos')} className="mt-3 text-xs font-semibold text-emerald-600">Create your first invoice</button>
          </div>
        ) : filtered.map(inv => {
          const StatusIcon = STATUS_ICONS[inv.status] || Clock;
          return (
            <div key={inv.id} className="bg-white rounded-xl shadow-sm border border-slate-100 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full flex items-center gap-1 ${STATUS_COLORS[inv.status] || 'bg-slate-100 text-slate-600'}`}>
                      <StatusIcon size={10} /> {inv.status}
                    </span>
                    {inv.invoice_number && (
                      <span className="text-xs font-bold text-emerald-600">{inv.invoice_number}</span>
                    )}
                    {inv.connected_bills?.length > 0 && (
                      <span className="text-[10px] px-1.5 py-0.5 bg-blue-50 text-blue-600 rounded flex items-center gap-0.5">
                        <Link2 size={9} /> {inv.connected_bills.length} linked
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-slate-800 mt-1">{inv.customer_name}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {inv.items_count} items · {fmtDate(inv.created_at)}
                    {inv.customer_whatsapp && ` · ${inv.customer_whatsapp}`}
                  </p>
                  {inv.discount_amount > 0 && (
                    <span className="text-[10px] text-red-500">Discount: -₹{fmtINR(inv.discount_amount)}</span>
                  )}
                  {inv.advance_amount > 0 && (
                    <span className="text-[10px] text-amber-600 ml-2">Advance: ₹{fmtINR(inv.advance_amount)}</span>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className="text-base font-bold text-emerald-600">₹{fmtINR(inv.grand_total)}</span>
                  <div className="flex gap-1.5">
                    {inv.status === 'Finalized' && (
                      <button onClick={() => window.open(`/api/invoices/${inv.id}/pdf`, '_blank')}
                        className="flex items-center gap-1 text-[10px] font-semibold text-slate-500 bg-slate-100 px-2 py-1 rounded-md hover:bg-slate-200">
                        <Printer size={10} /> PDF
                      </button>
                    )}
                    <button onClick={() => navigate(`/invoice/${inv.id}`)}
                      className="flex items-center gap-1 text-[10px] font-semibold text-emerald-600 bg-emerald-50 px-2 py-1 rounded-md hover:bg-emerald-100">
                      View
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-6">
          <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0}
            className="p-2 rounded-lg bg-white border border-slate-200 disabled:opacity-30">
            <ChevronLeft size={16} />
          </button>
          <span className="text-xs text-slate-500">Page {page + 1} of {totalPages}</span>
          <button onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1}
            className="p-2 rounded-lg bg-white border border-slate-200 disabled:opacity-30">
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
