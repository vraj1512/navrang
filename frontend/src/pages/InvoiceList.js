import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../utils/api';
import {
  FileText, Search,
  Loader2, ChevronLeft, ChevronRight
} from 'lucide-react';
import { toast } from 'sonner';
import BillingPipeline from '../components/billing/BillingPipeline';
import InvoiceCard from '../components/billing/InvoiceCard';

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
      if (searchQ.trim()) params.set('search', searchQ.trim());
      params.set('limit', perPage);
      params.set('skip', page * perPage);
      const res = await get(`/invoices?${params.toString()}`);
      const data = res.data || res;
      setInvoices(data.invoices || []);
      setTotal(data.total || 0);
    } catch { toast.error('Failed to load invoices'); }
    finally { setLoading(false); }
  }, [statusFilter, searchQ, page]);

  // Debounce search: wait 400ms after user stops typing before fetching
  const [searchInput, setSearchInput] = useState('');
  const debounceRef = useRef(null);
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setSearchQ(searchInput);
      setPage(0);
    }, 400);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [searchInput]);

  useEffect(() => { fetchInvoices(); }, [fetchInvoices]);

  const totalPages = Math.ceil(total / perPage);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-blue-50/30 p-4" style={{ fontFamily: "'Inter', sans-serif" }}>
      <BillingPipeline active="invoices" />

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
        <input value={searchInput} onChange={e => setSearchInput(e.target.value)}
          placeholder="Search invoice, customer, HUID, description..."
          className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-emerald-400 shadow-sm" />
      </div>

      {/* Invoice List */}
      <div className="space-y-2">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="animate-spin text-slate-400" size={24} />
          </div>
        ) : invoices.length === 0 ? (
          <div className="bg-white rounded-xl shadow-sm p-12 text-center">
            <FileText size={32} className="text-slate-300 mx-auto mb-3" />
            <p className="text-sm text-slate-500">No invoices found</p>
            <button onClick={() => navigate('/pos')} className="mt-3 text-xs font-semibold text-emerald-600">Create your first invoice</button>
          </div>
        ) : invoices.map(inv => (
          <InvoiceCard key={inv.id} invoice={inv} onRefresh={fetchInvoices} />
        ))}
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
