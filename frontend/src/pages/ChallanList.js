import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get } from '../utils/api';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import {
  Plus, Search, FileText, Truck, CheckCircle2, Clock,
  Package, RefreshCw, ChevronRight, X
} from 'lucide-react';

const STATUS_LABELS = {
  open: { label: 'Open', color: 'bg-blue-100 text-blue-700' },
  dispatched: { label: 'Dispatched', color: 'bg-amber-100 text-amber-700' },
  received: { label: 'Received', color: 'bg-emerald-100 text-emerald-700' },
  closed: { label: 'Closed', color: 'bg-gray-100 text-gray-600' },
};

const fmtDate = (iso) => {
  if (!iso) return '—';
  try { return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); }
  catch { return iso.slice(0, 10); }
};

export default function ChallanList() {
  const navigate = useNavigate();
  const { currentFirmId } = useSecondFirm();

  const [challans, setChallans] = useState([]);
  const [stats, setStats] = useState({ total: 0, open: 0, dispatched: 0, closed: 0 });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const fetchStats = useCallback(async () => {
    try {
      const r = await get('/challans/stats/summary');
      setStats(r.data || {});
    } catch { /* non-critical */ }
  }, []);

  const fetchChallans = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page, page_size: 20 });
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (search) params.set('search', search);
      const r = await get(`/challans?${params}`);
      const data = r.data || {};
      setChallans(data.items || []);
      setTotalPages(data.total_pages || 1);
    } catch {
      toast.error('Failed to load challans');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, search]);

  useEffect(() => { fetchStats(); }, [fetchStats]);
  useEffect(() => { fetchChallans(); }, [fetchChallans]);

  const handleSearch = (e) => {
    e.preventDefault();
    setSearch(searchInput);
    setPage(1);
  };

  const totalNW = (challan) =>
    (challan.items || []).reduce((s, i) => s + (parseFloat(i.net_weight) || 0), 0).toFixed(3);

  return (
    <AppLayout>
      <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-red-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white/90 dark:bg-gray-900/90 backdrop-blur-sm border-b border-amber-200 dark:border-gray-700 px-4 py-3">
          <div className="max-w-5xl mx-auto flex items-center justify-between">
            <div>
              <h1 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Truck className="h-5 w-5 text-amber-600" />
                Delivery Challans
              </h1>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">CGST Rule 55 — Digital Challan Portal</p>
            </div>
            <button
              onClick={() => navigate('/challan/new')}
              className="flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold px-4 py-2 rounded-xl"
            >
              <Plus className="h-4 w-4" />
              New Challan
            </button>
          </div>
        </div>

        <div className="max-w-5xl mx-auto px-4 py-4 space-y-4">
          {/* Stats strip */}
          <div className="grid grid-cols-4 gap-3">
            {[
              { label: 'Total', value: stats.total || 0, icon: FileText, color: 'text-gray-600' },
              { label: 'Open', value: stats.open || 0, icon: Clock, color: 'text-blue-600' },
              { label: 'Dispatched', value: stats.dispatched || 0, icon: Truck, color: 'text-amber-600' },
              { label: 'Closed', value: stats.closed || 0, icon: CheckCircle2, color: 'text-emerald-600' },
            ].map(({ label, value, icon: Icon, color }) => (
              <div key={label} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 p-3 text-center">
                <Icon className={`h-4 w-4 mx-auto mb-1 ${color}`} />
                <div className="text-xl font-bold text-gray-900 dark:text-white">{value}</div>
                <div className="text-xs text-gray-500">{label}</div>
              </div>
            ))}
          </div>

          {/* Search + Filter */}
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 p-3 flex flex-col sm:flex-row gap-3">
            <form onSubmit={handleSearch} className="flex-1 flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  value={searchInput}
                  onChange={e => setSearchInput(e.target.value)}
                  placeholder="Search by challan no. or consignee…"
                  className="w-full pl-9 pr-3 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-sm dark:bg-gray-700 dark:text-white"
                />
              </div>
              {searchInput && (
                <button type="button" onClick={() => { setSearchInput(''); setSearch(''); setPage(1); }}
                  className="p-2 text-gray-400 hover:text-gray-600">
                  <X className="h-4 w-4" />
                </button>
              )}
              <button type="submit" className="px-4 py-2 bg-amber-600 text-white rounded-lg text-sm font-semibold">Search</button>
            </form>
            <div className="flex gap-1.5 flex-wrap">
              {['all', 'open', 'dispatched', 'received', 'closed'].map(s => (
                <button key={s} onClick={() => { setStatusFilter(s); setPage(1); }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${statusFilter === s ? 'bg-amber-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200'}`}>
                  {s === 'all' ? 'All' : s}
                </button>
              ))}
            </div>
          </div>

          {/* List */}
          {loading ? (
            <div className="flex justify-center py-16">
              <RefreshCw className="h-6 w-6 animate-spin text-amber-600" />
            </div>
          ) : challans.length === 0 ? (
            <div className="text-center py-16 bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700">
              <Package className="h-12 w-12 mx-auto mb-3 text-gray-300" />
              <p className="text-gray-500 font-medium">No challans found</p>
              <button onClick={() => navigate('/challan/new')}
                className="mt-4 inline-flex items-center gap-1.5 bg-amber-600 text-white text-sm font-semibold px-4 py-2 rounded-xl">
                <Plus className="h-4 w-4" /> Create First Challan
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {challans.map(c => {
                const st = STATUS_LABELS[c.status] || STATUS_LABELS.open;
                return (
                  <button key={c.id} onClick={() => navigate(`/challan/${c.id}`)}
                    className="w-full text-left bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 p-4 hover:border-amber-300 hover:shadow-md transition-all">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <span className="font-mono font-bold text-sm text-gray-900 dark:text-white">{c.challan_number}</span>
                          {currentFirmId === 'IE1' && (
                            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${c.firm_id === 'IE1' ? 'bg-purple-100 text-purple-700' : 'bg-amber-100 text-amber-700'}`}>
                              {c.firm_id === 'IE1' ? 'IE1' : 'NJ'}
                            </span>
                          )}
                          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${st.color}`}>{st.label}</span>
                          <span className="text-xs text-gray-400 dark:text-gray-500 bg-gray-100 dark:bg-gray-700 px-2 py-0.5 rounded-full">{c.purpose}</span>
                        </div>
                        <div className="text-sm font-medium text-gray-800 dark:text-gray-200 truncate">{c.consignee_name}</div>
                        <div className="text-xs text-gray-400 mt-0.5">
                          {fmtDate(c.challan_date)} · {(c.items || []).length} item{(c.items || []).length !== 1 ? 's' : ''} · NW {totalNW(c)} g
                          {c.vehicle_number && <span> · {c.vehicle_number}</span>}
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-gray-400 shrink-0 mt-1" />
                    </div>
                  </button>
                );
              })}

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex justify-center items-center gap-3 pt-2">
                  <button disabled={page === 1} onClick={() => setPage(p => p - 1)}
                    className="px-3 py-1.5 text-sm rounded-lg border disabled:opacity-40">← Prev</button>
                  <span className="text-sm text-gray-500">Page {page} of {totalPages}</span>
                  <button disabled={page === totalPages} onClick={() => setPage(p => p + 1)}
                    className="px-3 py-1.5 text-sm rounded-lg border disabled:opacity-40">Next →</button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <BottomNavigation />
    </AppLayout>
  );
}
