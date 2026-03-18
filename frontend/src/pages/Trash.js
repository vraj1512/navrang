import React, { useState, useEffect, useCallback } from 'react';
import { get, del, post } from '../utils/api';
import { Trash2, RotateCcw, AlertTriangle, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';

const TF = "'JetBrains Mono', monospace";
const GREEN = '#00D084';
const DARK = '#000000';
const BORDER = '#E0E0E0';
const GRAY = '#777777';
const LGRAY = '#888888';

const TYPE_TAGS = {
  User: { color: '#7C3AED', label: 'USER' },
  Customer: { color: '#2563EB', label: 'CUSTOMER' },
  Supplier: { color: '#D97706', label: 'SUPPLIER' },
  Order: { color: '#059669', label: 'ORDER' },
  'Cash Flow': { color: '#0891B2', label: 'CASH_FLOW' },
  'Order Template': { color: '#DB2777', label: 'TEMPLATE' },
  'Supplier Return': { color: '#EA580C', label: 'RETURN' },
};

function fmtDate(dateStr) {
  if (!dateStr) return '—';
  try { return new Date(dateStr).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); }
  catch { return dateStr; }
}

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
    <div className="min-h-[calc(100vh-64px)] flex flex-col" style={{ background: '#F5F5F5', fontFamily: TF }}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 sm:px-10 h-12" style={{ background: DARK }}>
        <div className="flex items-center gap-3">
          <span className="font-bold text-lg" style={{ color: GREEN }}>&gt;</span>
          <span className="text-sm font-medium text-white">trash_bin</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-xs hidden sm:inline" style={{ color: '#555' }}>// {items.length} soft-deleted records across DB</span>
          {items.length > 0 && (
            <button onClick={() => setConfirmEmptyOpen(true)} className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-bold" style={{ background: '#DC2626', color: '#fff' }}>
              <Trash2 size={12} /> EMPTY ALL
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex px-4 sm:px-10 bg-white" style={{ borderBottom: `1px solid ${BORDER}` }}>
        {tabs.map(tab => {
          const isActive = activeTab === tab;
          const count = tab === 'All' ? items.length : (byType[tab] || 0);
          return (
            <button key={tab} onClick={() => { setActiveTab(tab); setSelected(new Set()); }}
              className="px-4 py-3 text-xs font-medium transition-colors"
              style={{
                color: isActive ? GREEN : LGRAY,
                fontWeight: isActive ? 700 : 400,
                borderBottom: isActive ? `2px solid ${GREEN}` : '2px solid transparent',
              }}>
              {isActive ? `[${tab.toUpperCase()}]` : tab.toLowerCase()} {count}
            </button>
          );
        })}
      </div>

      {/* Bulk actions */}
      {selected.size > 0 && (
        <div className="flex items-center justify-between px-4 sm:px-10 py-2" style={{ background: '#1A1A1A' }}>
          <span className="text-xs font-bold" style={{ color: GREEN }}>{selected.size} selected</span>
          <div className="flex gap-2">
            <button onClick={handleBulkRestore} disabled={actionLoading === 'bulk'} className="px-3 py-1.5 text-[10px] font-bold flex items-center gap-1 disabled:opacity-40" style={{ background: GREEN, color: DARK }}>
              <RotateCcw size={11} /> RESTORE
            </button>
            <button onClick={handleBulkDelete} disabled={actionLoading === 'bulk'} className="px-3 py-1.5 text-[10px] font-bold flex items-center gap-1 disabled:opacity-40" style={{ background: '#DC2626', color: '#fff' }}>
              <Trash2 size={11} /> DELETE
            </button>
          </div>
        </div>
      )}

      {/* Content */}
      <div className="flex-1 px-4 sm:px-10 py-6">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <RefreshCw className="animate-spin" size={24} color={GRAY} />
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white border p-16 text-center" style={{ borderColor: BORDER }}>
            <div className="text-xs" style={{ color: LGRAY }}>// {activeTab === 'All' ? 'trash_is_empty' : `no_deleted_${activeTab.toLowerCase()}_records`}</div>
            <div className="text-sm mt-2" style={{ color: GRAY }}>Nothing here. Deleted records will appear in this bin.</div>
          </div>
        ) : (
          <div className="space-y-1">
            {/* Select all row */}
            <div className="flex items-center gap-3 px-4 py-2 text-[10px]" style={{ color: LGRAY }}>
              <button onClick={toggleAll} className="w-4 h-4 border flex items-center justify-center"
                style={{ borderColor: selected.size === filtered.length ? GREEN : '#ccc', background: selected.size === filtered.length ? GREEN : 'transparent' }}>
                {selected.size === filtered.length && filtered.length > 0 && <span style={{ color: DARK, fontSize: 10 }}>✓</span>}
              </button>
              <span>select_all ({filtered.length})</span>
            </div>

            {filtered.map(item => {
              const tag = TYPE_TAGS[item.type] || { color: GRAY, label: item.type?.toUpperCase() || 'UNKNOWN' };
              return (
                <div key={`${item.collection}-${item.id}`} className="flex items-center bg-white border" style={{ borderColor: selected.has(item.id) ? GREEN : BORDER }}>
                  {/* Checkbox */}
                  <button onClick={() => toggleSelect(item.id)} className="w-11 h-11 flex items-center justify-center flex-shrink-0">
                    <div className="w-4 h-4 border flex items-center justify-center"
                      style={{ borderColor: selected.has(item.id) ? GREEN : '#ccc', background: selected.has(item.id) ? GREEN : 'transparent' }}>
                      {selected.has(item.id) && <span style={{ color: DARK, fontSize: 10 }}>✓</span>}
                    </div>
                  </button>

                  {/* Content */}
                  <div className="flex-1 py-2.5 pr-3 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-bold px-1.5 py-0.5" style={{ color: tag.color, background: tag.color + '15' }}>[{tag.label}]</span>
                      <span className="text-xs font-bold truncate">{item.label || '—'}</span>
                    </div>
                    <div className="text-[10px] mt-0.5" style={{ color: LGRAY }}>
                      deleted_at: {fmtDate(item.deleted_at)} {item.sub_label && `:: ${item.sub_label}`}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex gap-1 pr-3 flex-shrink-0">
                    <button onClick={() => handleRestore(item)} disabled={!!actionLoading}
                      className="flex items-center gap-1 px-2.5 py-1.5 text-[9px] font-bold disabled:opacity-30" style={{ background: GREEN, color: DARK }}>
                      <RotateCcw size={11} /> {actionLoading === `r-${item.id}` ? '...' : 'RESTORE'}
                    </button>
                    <button onClick={() => handleDelete(item)} disabled={!!actionLoading}
                      className="flex items-center gap-1 px-2.5 py-1.5 text-[9px] font-bold disabled:opacity-30" style={{ background: '#DC2626', color: '#fff' }}>
                      <Trash2 size={11} /> {actionLoading === `d-${item.id}` ? '...' : 'DELETE'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Empty Trash Modal */}
      {confirmEmptyOpen && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-white border max-w-md w-full p-6" style={{ borderColor: BORDER, fontFamily: TF }}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 flex items-center justify-center" style={{ background: '#DC2626' }}>
                <AlertTriangle size={20} color="#fff" />
              </div>
              <div>
                <div className="text-sm font-bold">$ empty_trash --force</div>
                <div className="text-[10px] mt-1" style={{ color: LGRAY }}>
                  // permanently delete all {items.length} records. cannot be undone.
                </div>
              </div>
            </div>
            <div className="flex gap-2 justify-end mt-6">
              <button onClick={() => setConfirmEmptyOpen(false)} className="px-4 py-2 border text-xs font-bold" style={{ borderColor: DARK }}>cancel</button>
              <button onClick={handleEmptyTrash} disabled={actionLoading === 'empty'}
                className="px-4 py-2 text-xs font-bold disabled:opacity-50" style={{ background: '#DC2626', color: '#fff' }}>
                {actionLoading === 'empty' ? 'deleting...' : '$ confirm --empty-all'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
