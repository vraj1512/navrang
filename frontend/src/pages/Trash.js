import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, del, post } from '../utils/api';
import { Trash2, RotateCcw, AlertTriangle, RefreshCw, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';

const TYPE_TAGS = {
  User: { color: 'bg-purple-100 text-purple-700', label: 'User' },
  Customer: { color: 'bg-blue-100 text-blue-700', label: 'Customer' },
  Supplier: { color: 'bg-orange-100 text-orange-700', label: 'Supplier' },
  Order: { color: 'bg-amber-100 text-amber-700', label: 'Order' },
  'Cash Flow': { color: 'bg-cyan-100 text-cyan-700', label: 'Cash Flow' },
  'Order Template': { color: 'bg-pink-100 text-pink-700', label: 'Template' },
  'Supplier Return': { color: 'bg-orange-100 text-orange-700', label: 'Return' },
};

function fmtDate(dateStr) {
  if (!dateStr) return '--';
  try { return new Date(dateStr).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); }
  catch { return dateStr; }
}

export default function Trash() {
  const navigate = useNavigate();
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
      const res = await get('/trash');
      const data = res.data || res;
      setItems(data.items || []);
      setByType(data.by_type || {});
      setSelected(new Set());
    } catch { toast.error('Failed to load trash'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchTrash(); }, [fetchTrash]);

  const filtered = activeTab === 'All' ? items : items.filter(i => i.type === activeTab);
  const tabs = ['All', ...Object.keys(byType).filter(t => byType[t] > 0)];

  const toggleSelect = (id) => {
    setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  };
  const toggleAll = () => {
    selected.size === filtered.length ? setSelected(new Set()) : setSelected(new Set(filtered.map(i => i.id)));
  };

  const handleRestore = async (item) => {
    setActionLoading(`r-${item.id}`);
    try { await post(`/trash/${item.collection}/${item.id}/restore`, {}); toast.success(`${item.label} restored`); await fetchTrash(); }
    catch { toast.error('Failed to restore'); }
    finally { setActionLoading(null); }
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`Permanently delete "${item.label}"? Cannot be undone.`)) return;
    setActionLoading(`d-${item.id}`);
    try { await del(`/trash/${item.collection}/${item.id}`); toast.success(`${item.label} permanently deleted`); await fetchTrash(); }
    catch { toast.error('Failed to delete'); }
    finally { setActionLoading(null); }
  };

  const handleBulkRestore = async () => {
    const toRestore = filtered.filter(i => selected.has(i.id));
    setActionLoading('bulk');
    let done = 0;
    for (const item of toRestore) { try { await post(`/trash/${item.collection}/${item.id}/restore`, {}); done++; } catch {} }
    toast.success(`Restored ${done}/${toRestore.length}`); await fetchTrash(); setActionLoading(null);
  };

  const handleBulkDelete = async () => {
    const toDelete = filtered.filter(i => selected.has(i.id));
    if (!window.confirm(`Permanently delete ${toDelete.length} items?`)) return;
    setActionLoading('bulk');
    let done = 0;
    for (const item of toDelete) { try { await del(`/trash/${item.collection}/${item.id}`); done++; } catch {} }
    toast.success(`Deleted ${done}/${toDelete.length}`); await fetchTrash(); setActionLoading(null);
  };

  const handleEmptyTrash = async () => {
    setActionLoading('empty');
    try { await del('/trash/empty'); toast.success('Trash emptied'); setConfirmEmptyOpen(false); await fetchTrash(); }
    catch { toast.error('Failed to empty trash'); }
    finally { setActionLoading(null); }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-red-50 p-4" style={{ fontFamily: "'Inter', sans-serif" }}>
      <button onClick={() => navigate('/')} className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 mb-3">
        <ArrowLeft size={16} /> Back to Dashboard
      </button>
      {/* Header */}
      <div className="bg-white rounded-2xl shadow-sm px-4 py-3 flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="bg-red-100 rounded-lg w-8 h-8 flex items-center justify-center">
            <Trash2 size={16} className="text-red-600" />
          </div>
          <h1 className="text-lg font-semibold" style={{ fontFamily: "'Poppins', sans-serif" }}>Trash</h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="bg-red-100 text-red-600 text-xs font-medium px-3 py-1 rounded-full">
            {items.length} items
          </span>
          {items.length > 0 && (
            <button onClick={() => setConfirmEmptyOpen(true)} className="bg-red-600 text-white text-xs font-medium px-3 py-1.5 rounded-lg hover:bg-red-700 transition-colors">
              Empty All
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-3 mb-4 scrollbar-hide">
        {tabs.map(tab => {
          const isActive = activeTab === tab;
          const count = tab === 'All' ? items.length : (byType[tab] || 0);
          return (
            <button key={tab} onClick={() => { setActiveTab(tab); setSelected(new Set()); }}
              className={`flex-shrink-0 px-4 py-2 rounded-full text-xs font-medium transition-colors ${
                isActive ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
              }`}>
              {tab} ({count})
            </button>
          );
        })}
      </div>

      {/* Bulk actions */}
      {selected.size > 0 && (
        <div className="bg-white rounded-xl shadow-sm flex items-center justify-between px-4 py-2.5 mb-4">
          <span className="text-xs font-semibold text-emerald-600">{selected.size} selected</span>
          <div className="flex gap-2">
            <button onClick={handleBulkRestore} disabled={actionLoading === 'bulk'}
              className="px-3 py-1.5 text-xs font-medium rounded-lg text-white disabled:opacity-40"
              style={{ background: 'linear-gradient(135deg, #10B981, #059669)' }}>
              <span className="flex items-center gap-1"><RotateCcw size={12} /> Restore</span>
            </button>
            <button onClick={handleBulkDelete} disabled={actionLoading === 'bulk'}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-red-100 text-red-600 disabled:opacity-40">
              <span className="flex items-center gap-1"><Trash2 size={12} /> Delete</span>
            </button>
          </div>
        </div>
      )}

      {/* Content */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <RefreshCw className="animate-spin text-slate-400" size={24} />
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm p-12 text-center">
          <Trash2 size={40} className="mx-auto text-slate-300 mb-3" />
          <p className="text-sm text-slate-500">
            {activeTab === 'All' ? 'Trash is empty' : `No deleted ${activeTab.toLowerCase()} records`}
          </p>
          <p className="text-xs text-slate-400 mt-1">Deleted records will appear here.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {/* Select all */}
          <div className="flex items-center gap-3 px-2 py-1">
            <button onClick={toggleAll}
              className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-colors ${
                selected.size === filtered.length && filtered.length > 0
                  ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-300'
              }`}>
              {selected.size === filtered.length && filtered.length > 0 && <span className="text-xs">&#10003;</span>}
            </button>
            <span className="text-xs text-slate-400">Select all ({filtered.length})</span>
          </div>

          {filtered.map(item => {
            const tag = TYPE_TAGS[item.type] || { color: 'bg-slate-100 text-slate-600', label: item.type || 'Unknown' };
            return (
              <div key={`${item.collection}-${item.id}`}
                className={`bg-white rounded-xl shadow-sm p-4 transition-all ${selected.has(item.id) ? 'ring-2 ring-emerald-400' : ''}`}>
                <div className="flex items-start gap-3">
                  {/* Checkbox */}
                  <button onClick={() => toggleSelect(item.id)}
                    className={`w-5 h-5 rounded border-2 flex-shrink-0 flex items-center justify-center mt-0.5 transition-colors ${
                      selected.has(item.id) ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-300'
                    }`}>
                    {selected.has(item.id) && <span className="text-xs">&#10003;</span>}
                  </button>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${tag.color}`}>{tag.label}</span>
                      <span className="text-sm font-bold text-slate-800 truncate">{item.label || '--'}</span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      Deleted {fmtDate(item.deleted_at)}{item.sub_label ? ` \u00B7 ${item.sub_label}` : ''}
                    </p>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex gap-2 mt-3 ml-8">
                  <button onClick={() => handleRestore(item)} disabled={!!actionLoading}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg text-white disabled:opacity-30"
                    style={{ background: 'linear-gradient(135deg, #10B981, #059669)' }}>
                    <RotateCcw size={12} /> {actionLoading === `r-${item.id}` ? '...' : 'Restore'}
                  </button>
                  <button onClick={() => handleDelete(item)} disabled={!!actionLoading}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-red-100 text-red-600 disabled:opacity-30">
                    <Trash2 size={12} /> {actionLoading === `d-${item.id}` ? '...' : 'Delete'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Empty All Trash button at bottom */}
      {!loading && items.length > 0 && (
        <div className="mt-6">
          <button onClick={() => setConfirmEmptyOpen(true)}
            className="w-full py-3 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 transition-colors">
            Empty All Trash
          </button>
        </div>
      )}

      {/* Empty Trash Modal */}
      {confirmEmptyOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-red-100 rounded-xl flex items-center justify-center">
                <AlertTriangle size={20} className="text-red-600" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-800">Empty Trash</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Permanently delete all {items.length} records. This cannot be undone.
                </p>
              </div>
            </div>
            <div className="flex gap-2 justify-end mt-6">
              <button onClick={() => setConfirmEmptyOpen(false)}
                className="px-4 py-2 border border-slate-200 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-50">
                Cancel
              </button>
              <button onClick={handleEmptyTrash} disabled={actionLoading === 'empty'}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-red-600 text-white hover:bg-red-700 disabled:opacity-50">
                {actionLoading === 'empty' ? 'Deleting...' : 'Confirm Empty All'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
