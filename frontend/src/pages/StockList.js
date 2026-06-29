import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Search, Plus, RefreshCw, Package, Printer, Trash2, Pencil } from 'lucide-react';
import { get, post, del } from '../utils/api';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

// Status values mirror backend StockStatus enum (app/models/stock.py) exactly.
const STATUS_LABELS = {
  pending_hallmark: 'Pending Hallmark',
  sent_for_hallmarking: 'Sent for Hallmarking',
  in_stock: 'In Stock',
  reserved: 'Reserved',
  on_approval: 'On Approval',
  sold: 'Sold',
  returned: 'Returned',
  damaged: 'Damaged',
  melted: 'Melted',
};
const STATUS_OPTIONS = Object.keys(STATUS_LABELS);
const LOCATION_OPTIONS = ['showroom', 'vault', 'karigar', 'other'];

const STATUS_COLORS = {
  in_stock: 'bg-green-100 text-green-700',
  pending_hallmark: 'bg-amber-100 text-amber-700',
  sent_for_hallmarking: 'bg-amber-100 text-amber-700',
  reserved: 'bg-blue-100 text-blue-700',
  on_approval: 'bg-indigo-100 text-indigo-700',
  sold: 'bg-gray-200 text-gray-600',
  returned: 'bg-orange-100 text-orange-700',
  damaged: 'bg-red-100 text-red-700',
  melted: 'bg-gray-300 text-gray-700',
};

function fmtWeight(g) {
  if (g === null || g === undefined || g === '') return '—';
  return `${Number(g).toFixed(3)}g`;
}

export default function StockList() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);

  // filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('page_size', '20');
      if (statusFilter) params.set('status', statusFilter);
      if (locationFilter) params.set('location', locationFilter);
      if (search.trim()) params.set('search', search.trim());
      const r = await get(`/stock?${params.toString()}`);
      setItems(r.items || []);
      setTotalPages(r.total_pages || 1);
      setTotal(r.total || 0);
      setAccessDenied(false);
    } catch (e) {
      if (e?.response?.status === 403) { setAccessDenied(true); }
      else { toast.error('Could not load stock'); }
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, locationFilter, search]);

  useEffect(() => { load(); }, [load]);

  // stats are cheap + independent of filters — load once
  useEffect(() => {
    get('/stock/stats/summary')
      .then(setStats)
      .catch(() => { /* stats are optional; ignore */ });
  }, []);

  async function changeStatus(tagNumber, newStatus) {
    try {
      await post(`/stock/${tagNumber}/status`, { new_status: newStatus });
      toast.success(`Tag ${tagNumber} → ${STATUS_LABELS[newStatus] || newStatus}`);
      load();
    } catch {
      toast.error('Status change failed');
    }
  }

  async function printLabel(tagNumber) {
    try {
      const r = await get(`/stock/${tagNumber}/zpl`);
      const blob = new Blob([r.zpl || ''], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tag-${tagNumber}.zpl`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Label for tag ${tagNumber} downloaded — send to Zebra ZD220`);
    } catch {
      toast.error('Could not generate label');
    }
  }

  async function removeItem(tagNumber) {
    if (!window.confirm(`Delete tag ${tagNumber}? It moves to Trash (soft-delete). Sold/invoiced items cannot be deleted.`)) return;
    try {
      await del(`/stock/${tagNumber}`);
      toast.success(`Tag ${tagNumber} deleted`);
      load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Delete failed');
    }
  }

  if (accessDenied) {
    return (
      <AppLayout>
        <div className="p-6 text-center text-gray-600">
          You do not have access to Stock. Ask an admin for the <b>inventory_read</b> permission.
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="max-w-6xl mx-auto px-3 pb-24 md:pb-6">
        {/* Header */}
        <div className="flex items-center justify-between py-3">
          <div className="flex items-center gap-2">
            <button onClick={() => navigate(-1)} className="p-1.5 rounded-lg hover:bg-gray-100">
              <ChevronLeft size={20} />
            </button>
            <h1 className="text-lg font-semibold flex items-center gap-2">
              <Package size={18} /> Stock Items
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={load} className="p-2 rounded-lg hover:bg-gray-100" title="Refresh">
              <RefreshCw size={16} />
            </button>
            <button
              onClick={() => navigate('/stock/new')}
              className="flex items-center gap-1 bg-amber-600 text-white text-sm px-3 py-2 rounded-lg hover:bg-amber-700"
            >
              <Plus size={16} /> Add Item
            </button>
          </div>
        </div>

        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2 mb-3">
            <div className="bg-white border rounded-lg p-3">
              <div className="text-xs text-gray-500">In-stock items</div>
              <div className="text-xl font-semibold">{stats.total_items_in_stock ?? '—'}</div>
            </div>
            <div className="bg-white border rounded-lg p-3">
              <div className="text-xs text-gray-500">In-stock weight</div>
              <div className="text-xl font-semibold">{fmtWeight(stats.total_weight_grams)}</div>
            </div>
            <div className="bg-white border rounded-lg p-3 col-span-2 md:col-span-1">
              <div className="text-xs text-gray-500">Showing</div>
              <div className="text-xl font-semibold">{total} matches</div>
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-wrap gap-2 mb-3">
          <div className="flex items-center gap-1 bg-white border rounded-lg px-2 flex-1 min-w-[180px]">
            <Search size={16} className="text-gray-400" />
            <input
              value={search}
              onChange={(e) => { setPage(1); setSearch(e.target.value); }}
              placeholder="Search name / HUID / tag…"
              className="py-2 text-sm outline-none w-full"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => { setPage(1); setStatusFilter(e.target.value); }}
            className="bg-white border rounded-lg px-2 py-2 text-sm"
          >
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </select>
          <select
            value={locationFilter}
            onChange={(e) => { setPage(1); setLocationFilter(e.target.value); }}
            className="bg-white border rounded-lg px-2 py-2 text-sm"
          >
            <option value="">All locations</option>
            {LOCATION_OPTIONS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>

        {/* List */}
        {loading ? (
          <div className="text-center text-gray-400 py-10">Loading…</div>
        ) : items.length === 0 ? (
          <div className="text-center text-gray-400 py-10">No items found.</div>
        ) : (
          <div className="space-y-2">
            {items.map((it) => (
              <div key={it.id} className="bg-white border rounded-lg p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-sm font-semibold">#{it.tag_number}</span>
                      <span className="font-medium truncate">{it.item_name}</span>
                      <span className={`text-[11px] px-1.5 py-0.5 rounded ${STATUS_COLORS[it.status] || 'bg-gray-100 text-gray-600'}`}>
                        {STATUS_LABELS[it.status] || it.status}
                      </span>
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      {it.category} · {it.purity} · net {fmtWeight(it.net_weight_grams)}
                      {it.huid ? ` · HUID ${it.huid}` : ''}
                      {it.location ? ` · ${it.location}` : ''}
                      {it.shelf ? ` (${it.shelf})` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button onClick={() => printLabel(it.tag_number)} className="p-1.5 rounded hover:bg-gray-100" title="Print label">
                      <Printer size={15} />
                    </button>
                    <button onClick={() => navigate(`/stock/${it.tag_number}/edit`)} className="p-1.5 rounded hover:bg-gray-100" title="Edit">
                      <Pencil size={15} />
                    </button>
                    <button onClick={() => removeItem(it.tag_number)} className="p-1.5 rounded hover:bg-gray-100 text-red-600" title="Delete">
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
                {/* quick status change */}
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-[11px] text-gray-400">Set status:</span>
                  <select
                    value={it.status}
                    onChange={(e) => changeStatus(it.tag_number, e.target.value)}
                    className="text-xs border rounded px-1 py-0.5 bg-gray-50"
                  >
                    {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-3 mt-4">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 text-sm border rounded-lg disabled:opacity-40"
            >Prev</button>
            <span className="text-sm text-gray-500">Page {page} / {totalPages}</span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 text-sm border rounded-lg disabled:opacity-40"
            >Next</button>
          </div>
        )}
      </div>
      <BottomNavigation />
    </AppLayout>
  );
}
