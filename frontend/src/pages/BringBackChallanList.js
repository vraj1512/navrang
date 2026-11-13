import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, Download, Truck, Package } from 'lucide-react';
import { get } from '../utils/api';
import { toast } from 'sonner';

export default function BringBackChallanList() {
  const navigate = useNavigate();
  const [challans, setChallans] = useState([]);
  const [stats, setStats] = useState({ total: 0, pending: 0, delivered: 0 });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const fetchStats = async () => {
    try {
      const r = await get('/bring-back-challans/stats/summary');
      setStats(r.data || { total: 0, pending: 0, delivered: 0 });
    } catch (e) {
      console.error('Failed to load stats:', e);
    }
  };

  const fetchChallans = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({ page, page_size: 20 });
      if (search) params.append('search', search);
      if (statusFilter) params.append('status', statusFilter);
      const r = await get(`/bring-back-challans?${params}`);
      setChallans(r.data.items || []);
      setTotalPages(r.data.total_pages || 1);
    } catch (e) {
      toast.error(e?.sanitizedMessage || 'Failed to load challans');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  useEffect(() => {
    fetchChallans();
  }, [page, search, statusFilter]);

  const fmtDate = (iso) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch {
      return iso.slice(0, 10);
    }
  };

  const fmtMoney = (n) => {
    if (!n) return '—';
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
  };

  const totalWeight = (c) => {
    return (c.items || []).reduce((s, i) => s + (parseFloat(i.weight_grams) || 0), 0).toFixed(3);
  };

  const statusColor = (status) => {
    if (status === 'delivered') return 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] dark:bg-[hsl(var(--success)/0.1)] dark:text-[hsl(var(--success))]';
    if (status === 'pending') return 'bg-[#E9D9B4]/40 text-[#9C7530] dark:bg-amber-900/30 dark:text-[#C89B4B]';
    return 'bg-stone-100 text-stone-800 dark:bg-stone-700 dark:text-stone-300';
  };

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-stone-900">
      {/* Header */}
      <div className="bg-white dark:bg-stone-800 border-b border-stone-200 dark:border-stone-700">
        <div className="px-4 py-4">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h1 className="text-2xl font-bold text-stone-900 dark:text-white flex items-center gap-2">
                <Truck className="h-6 w-6 text-[#5C4A3F] dark:text-[#CBBBA9]" />
                Bring Back Challans
              </h1>
              <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
                Track jewelry being brought from suppliers to Navrang
              </p>
            </div>
            <button
              onClick={() => navigate('/bring-back-challan/new')}
              className="flex items-center gap-2 px-4 py-2 bg-[#F1ECE3] dark:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] rounded-lg hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] transition-colors"
            >
              <Plus className="h-4 w-4" />
              Create Challan
            </button>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-3 gap-4">
            <div className="bg-[#F1ECE3] dark:bg-muted rounded-lg p-3">
              <div className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] font-medium">Total Challans</div>
              <div className="text-2xl font-bold text-[#5C4A3F] dark:text-[#A08D7B] mt-1">{stats.total}</div>
            </div>
            <div className="bg-[#E9D9B4]/40 dark:bg-amber-900/20 rounded-lg p-3">
              <div className="text-xs text-[#9C7530] dark:text-[#C89B4B] font-medium">Pending Delivery</div>
              <div className="text-2xl font-bold text-[#9C7530] dark:text-[#C89B4B] mt-1">{stats.pending}</div>
            </div>
            <div className="bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] rounded-lg p-3">
              <div className="text-xs text-[hsl(var(--success))] font-medium">Delivered</div>
              <div className="text-2xl font-bold text-[hsl(var(--success))] mt-1">{stats.delivered}</div>
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="px-4 pb-4 flex gap-3">
          <div className="flex-1 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-500 dark:text-stone-400" />
            <input
              type="text"
              placeholder="Search by challan #, supplier, or delivery person..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="w-full pl-10 pr-4 py-2 border border-stone-300 dark:border-stone-600 rounded-lg bg-white dark:bg-stone-700 text-stone-900 dark:text-white"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="px-4 py-2 border border-stone-300 dark:border-stone-600 rounded-lg bg-white dark:bg-stone-700 text-stone-900 dark:text-white"
          >
            <option value="">All Status</option>
            <option value="pending">Pending</option>
            <option value="delivered">Delivered</option>
          </select>
        </div>
      </div>

      {/* List */}
      <div className="p-4">
        {loading ? (
          <div className="text-center py-12 text-stone-500 dark:text-stone-400">Loading...</div>
        ) : challans.length === 0 ? (
          <div className="text-center py-12">
            <Package className="h-12 w-12 text-stone-500 dark:text-stone-400 mx-auto mb-3" />
            <p className="text-stone-500 dark:text-stone-400">No challans found</p>
            <button
              onClick={() => navigate('/bring-back-challan/new')}
              className="mt-4 text-[#5C4A3F] dark:text-[#CBBBA9] hover:text-[#5C4A3F] dark:hover:text-[#CBBBA9] font-medium"
            >
              Create your first challan
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {challans.map((c) => (
              <div
                key={c.id}
                onClick={() => navigate(`/bring-back-challan/${c.id}`)}
                className="bg-white dark:bg-stone-800 rounded-lg border border-stone-200 dark:border-stone-700 p-4 hover:shadow-md transition-shadow cursor-pointer"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1">
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-sm text-stone-900 dark:text-white">{c.challan_number}</span>
                      <span className={`text-xs font-medium px-2 py-1 rounded-full ${statusColor(c.delivery_status)}`}>
                        {c.delivery_status}
                      </span>
                    </div>
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                      {fmtDate(c.created_at)} · {(c.items || []).length} item{(c.items || []).length !== 1 ? 's' : ''} · {totalWeight(c)} g
                    </p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      window.open(`${process.env.REACT_APP_BACKEND_URL}/api/bring-back-challans/${c.id}/pdf`, '_blank');
                    }}
                    className="p-2 hover:bg-stone-100 dark:hover:bg-stone-700 rounded-lg transition-colors"
                    title="Download PDF"
                  >
                    <Download className="h-4 w-4 text-stone-600 dark:text-stone-400" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <span className="text-stone-500 dark:text-stone-400">From:</span>
                    <span className="ml-2 font-medium text-stone-900 dark:text-white">{c.supplier_name}</span>
                  </div>
                  <div>
                    <span className="text-stone-500 dark:text-stone-400">Delivery Person:</span>
                    <span className="ml-2 font-medium text-stone-900 dark:text-white">{c.delivery_person_name}</span>
                  </div>
                </div>

                <div className="mt-2 pt-3 border-t border-stone-200 dark:border-stone-700 flex items-center justify-between text-sm">
                  <div>
                    <span className="text-stone-500 dark:text-stone-400">Insurance Value:</span>
                    <span className="ml-2 font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{fmtMoney(c.insurance_value)}</span>
                  </div>
                  {c.is_paid && (
                    <span className="text-xs bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] dark:bg-[hsl(var(--success)/0.1)] px-2 py-1 rounded">
                      Paid: {fmtMoney(c.payment_amount)}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="mt-6 flex justify-center gap-2">
            <button
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
              className="px-4 py-2 border border-stone-300 dark:border-stone-600 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed hover:bg-stone-50 dark:hover:bg-stone-700"
            >
              Previous
            </button>
            <span className="px-4 py-2 text-stone-700 dark:text-stone-300">
              Page {page} of {totalPages}
            </span>
            <button
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="px-4 py-2 border border-stone-300 dark:border-stone-600 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed hover:bg-stone-50 dark:hover:bg-stone-700"
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
