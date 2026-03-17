import React, { useState, useEffect, useCallback } from 'react';
import { get, del, post } from '../utils/api';
import { Trash2, RotateCcw, AlertTriangle, RefreshCw, CheckSquare, Square } from 'lucide-react';
import { toast } from 'sonner';

const COLLECTION_LABELS = {
  users: 'Users',
  customers: 'Customers',
  suppliers: 'Suppliers',
  orders: 'Orders',
  cash_flow_entries: 'Cash Flow',
  order_templates: 'Order Templates',
  supplier_returns: 'Supplier Returns',
};

const TYPE_COLORS = {
  User: 'bg-purple-100 text-purple-700',
  Customer: 'bg-blue-100 text-blue-700',
  Supplier: 'bg-amber-100 text-amber-700',
  Order: 'bg-green-100 text-green-700',
  'Cash Flow': 'bg-cyan-100 text-cyan-700',
  'Order Template': 'bg-pink-100 text-pink-700',
  'Supplier Return': 'bg-orange-100 text-orange-700',
};

export default function Trash() {
  const [items, setItems] = useState([]);
  const [byType, setByType] = useState({});
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('All');
  const [selected, setSelected] = useState(new Set());
  const [confirmEmptyOpen, setConfirmEmptyOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(null);

  const fetchTrash = useCallback(async () => {
    setLoading(true);
    try {
      const data = await get('/api/trash');
      setItems(data.items || []);
      setByType(data.by_type || {});
      setSelected(new Set());
    } catch {
      toast.error('Failed to load trash');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchTrash(); }, [fetchTrash]);

  const filtered = activeTab === 'All' ? items : items.filter(i => i.type === activeTab);
  const tabs = ['All', ...Object.keys(byType).filter(t => byType[t] > 0)];

  const toggleSelect = (id) => {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (selected.size === filtered.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(filtered.map(i => i.id)));
    }
  };

  const handleRestore = async (item) => {
    setActionLoading(`restore-${item.id}`);
    try {
      await post(`/api/trash/${item.collection}/${item.id}/restore`, {});
      toast.success(`${item.label} restored`);
      await fetchTrash();
    } catch {
      toast.error('Failed to restore');
    } finally {
      setActionLoading(null);
    }
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`Permanently delete "${item.label}"? This cannot be undone.`)) return;
    setActionLoading(`delete-${item.id}`);
    try {
      await del(`/api/trash/${item.collection}/${item.id}`);
      toast.success(`${item.label} permanently deleted`);
      await fetchTrash();
    } catch {
      toast.error('Failed to delete');
    } finally {
      setActionLoading(null);
    }
  };

  const handleBulkRestore = async () => {
    const toRestore = filtered.filter(i => selected.has(i.id));
    setActionLoading('bulk');
    let done = 0;
    for (const item of toRestore) {
      try {
        await post(`/api/trash/${item.collection}/${item.id}/restore`, {});
        done++;
      } catch { /* continue */ }
    }
    toast.success(`Restored ${done} of ${toRestore.length} items`);
    await fetchTrash();
    setActionLoading(null);
  };

  const handleBulkDelete = async () => {
    const toDelete = filtered.filter(i => selected.has(i.id));
    if (!window.confirm(`Permanently delete ${toDelete.length} items? This cannot be undone.`)) return;
    setActionLoading('bulk');
    let done = 0;
    for (const item of toDelete) {
      try {
        await del(`/api/trash/${item.collection}/${item.id}`);
        done++;
      } catch { /* continue */ }
    }
    toast.success(`Permanently deleted ${done} of ${toDelete.length} items`);
    await fetchTrash();
    setActionLoading(null);
  };

  const handleEmptyTrash = async () => {
    setActionLoading('empty');
    try {
      await del('/api/trash/empty');
      toast.success('Trash emptied — all soft-deleted records permanently removed');
      setConfirmEmptyOpen(false);
      await fetchTrash();
    } catch {
      toast.error('Failed to empty trash');
    } finally {
      setActionLoading(null);
    }
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return '—';
    try {
      return new Date(dateStr).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch { return dateStr; }
  };

  return (
    <div className="p-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Trash2 size={24} className="text-red-500" /> Trash
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {items.length} soft-deleted record{items.length !== 1 ? 's' : ''} across all modules
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={fetchTrash} disabled={loading} className="flex items-center gap-2 px-4 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm font-semibold hover:bg-gray-200 disabled:opacity-50">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
          {items.length > 0 && (
            <button onClick={() => setConfirmEmptyOpen(true)} className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-semibold hover:bg-red-700">
              <Trash2 size={16} /> Empty All Trash
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-4 flex-wrap">
        {tabs.map(tab => (
          <button
            key={tab}
            onClick={() => { setActiveTab(tab); setSelected(new Set()); }}
            className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors ${activeTab === tab ? 'bg-slate-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
          >
            {tab} {tab === 'All' ? `(${items.length})` : `(${byType[tab] || 0})`}
          </button>
        ))}
      </div>

      {/* Bulk actions */}
      {selected.size > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 mb-4 flex items-center justify-between">
          <span className="text-sm font-semibold text-amber-800">{selected.size} item{selected.size > 1 ? 's' : ''} selected</span>
          <div className="flex gap-2">
            <button onClick={handleBulkRestore} disabled={actionLoading === 'bulk'} className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50">
              <RotateCcw size={14} /> Restore Selected
            </button>
            <button onClick={handleBulkDelete} disabled={actionLoading === 'bulk'} className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm font-semibold hover:bg-red-700 disabled:opacity-50">
              <Trash2 size={14} /> Delete Selected
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      {loading ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-400">
          <RefreshCw size={32} className="animate-spin mx-auto mb-3 opacity-40" />
          Loading trash...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-16 text-center">
          <Trash2 size={48} className="mx-auto mb-4 text-gray-200" />
          <p className="text-gray-400 font-medium">
            {activeTab === 'All' ? 'Trash is empty' : `No deleted ${activeTab} records`}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 w-10">
                  <button onClick={toggleAll} className="text-gray-500 hover:text-gray-700">
                    {selected.size === filtered.length && filtered.length > 0
                      ? <CheckSquare size={16} />
                      : <Square size={16} />}
                  </button>
                </th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Type</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Name / Label</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Details</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Deleted On</th>
                <th className="px-4 py-3 text-right font-semibold text-gray-600">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.map(item => (
                <tr key={`${item.collection}-${item.id}`} className={`hover:bg-slate-50 transition-colors ${selected.has(item.id) ? 'bg-amber-50' : ''}`}>
                  <td className="px-4 py-3">
                    <button onClick={() => toggleSelect(item.id)} className="text-gray-400 hover:text-gray-700">
                      {selected.has(item.id) ? <CheckSquare size={16} className="text-amber-600" /> : <Square size={16} />}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${TYPE_COLORS[item.type] || 'bg-gray-100 text-gray-600'}`}>
                      {item.type}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-semibold text-gray-900">{item.label || '—'}</td>
                  <td className="px-4 py-3 text-gray-500 text-xs">{item.sub_label || '—'}</td>
                  <td className="px-4 py-3 text-gray-500 text-xs">{formatDate(item.deleted_at)}</td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2 justify-end">
                      <button
                        onClick={() => handleRestore(item)}
                        disabled={!!actionLoading}
                        className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold hover:bg-emerald-100 disabled:opacity-40"
                      >
                        <RotateCcw size={12} />
                        {actionLoading === `restore-${item.id}` ? '...' : 'Restore'}
                      </button>
                      <button
                        onClick={() => handleDelete(item)}
                        disabled={!!actionLoading}
                        className="flex items-center gap-1 px-2.5 py-1.5 bg-red-50 text-red-700 border border-red-200 rounded-lg text-xs font-semibold hover:bg-red-100 disabled:opacity-40"
                      >
                        <Trash2 size={12} />
                        {actionLoading === `delete-${item.id}` ? '...' : 'Delete'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Empty Trash Confirm Modal */}
      {confirmEmptyOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-md w-full">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-red-100 rounded-full flex items-center justify-center flex-shrink-0">
                <AlertTriangle size={20} className="text-red-600" />
              </div>
              <div>
                <h3 className="font-bold text-gray-900">Empty All Trash?</h3>
                <p className="text-sm text-gray-500">This will permanently delete all {items.length} soft-deleted records. This cannot be undone.</p>
              </div>
            </div>
            <div className="flex gap-3 justify-end mt-6">
              <button onClick={() => setConfirmEmptyOpen(false)} className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm font-semibold hover:bg-gray-200">Cancel</button>
              <button onClick={handleEmptyTrash} disabled={actionLoading === 'empty'} className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-semibold hover:bg-red-700 disabled:opacity-50">
                {actionLoading === 'empty' ? 'Deleting...' : 'Yes, Empty Trash'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
