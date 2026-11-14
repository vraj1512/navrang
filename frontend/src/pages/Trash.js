import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronLeft, Search, RefreshCw, Trash2, RotateCcw, AlertTriangle, X } from 'lucide-react';
import { get, post, del } from '../utils/api';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const TYPE_COLORS = {
  Customer: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]',
  Order: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]',
  Invoice: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]',
  User: 'bg-[hsl(var(--destructive)/0.08)] text-destructive',
  'Bring Back Challan': 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]',
  'Stock Item': 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]',
  'Jewellery Entry': 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]',
  'HUID Entry': 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]',
  Settlement: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]',
  'Cash Deposit': 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]',
  'Installment Plan': 'bg-[hsl(var(--destructive)/0.08)] text-destructive',
  default: 'bg-stone-100 text-stone-600 dark:text-stone-300',
};

export default function Trash() {
  const navigate = useNavigate();
  const { currentFirmId } = useSecondFirm();
  const [items, setItems] = useState([]);
  const [byType, setByType] = useState({});
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState('All');
  const [showEmptyModal, setShowEmptyModal] = useState(false);
  const [emptyConfirmText, setEmptyConfirmText] = useState('');
  const [emptying, setEmptying] = useState(false);

  const fetchTrash = useCallback(async () => {
    try {
      setLoading(true);
      const res = await get('/trash', { params: { firm_id: currentFirmId } });
      const data = res.data || res;
      setItems(data.items || []);
      setByType(data.by_type || {});
      setTotal(data.total || 0);
    } catch {
      toast.error('Failed to load trash');
    } finally {
      setLoading(false);
    }
  }, [currentFirmId]);

  useEffect(() => { fetchTrash(); }, [fetchTrash]);

  const handleRestore = async (item) => {
    if (!window.confirm(`Restore "${item.label}"?`)) return;
    try {
      await post(`/trash/${item.collection}/${item.id}/restore`);
      toast.success('Restored!');
      fetchTrash();
    } catch { toast.error('Failed to restore'); }
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`Permanently delete "${item.label}"? Cannot undo.`)) return;
    try {
      await del(`/trash/${item.collection}/${item.id}`);
      toast.success('Permanently deleted');
      fetchTrash();
    } catch { toast.error('Failed to delete'); }
  };

  const handleEmptyAll = async () => {
    if (emptyConfirmText !== 'DELETE' || emptying) return;
    setEmptying(true);
    try {
      const res = await del(`/trash/empty?firm_id=${currentFirmId}`);
      const data = res.data || res;
      toast.success(`Trash emptied — ${data.total ?? 0} records permanently deleted`);
      setShowEmptyModal(false);
      setEmptyConfirmText('');
      fetchTrash();
    } catch {
      toast.error('Failed to empty trash');
    } finally {
      setEmptying(false);
    }
  };

  const filterTabs = ['All', ...Object.keys(byType)];
  const filtered = items.filter(item => {
    const matchesSearch = !search.trim() || (item.label || '').toLowerCase().includes(search.toLowerCase()) || (item.sub_label || '').toLowerCase().includes(search.toLowerCase());
    const matchesFilter = activeFilter === 'All' || item.type === activeFilter;
    return matchesSearch && matchesFilter;
  });

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 bg-card border-b border-stone-100">
        <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-stone-700 dark:text-stone-300 text-sm font-medium">
          <ChevronLeft size={18} />
        </button>
        <span className="font-bold text-stone-900 dark:text-stone-100">Trash</span>
        <div className="flex items-center gap-2">
          {total > 0 && (
            <button onClick={() => { setEmptyConfirmText(''); setShowEmptyModal(true); }} className="flex items-center gap-1 bg-[hsl(var(--destructive)/0.08)] text-destructive text-xs font-semibold px-2.5 py-1.5 rounded-xl">
              <Trash2 size={13} /> Empty All
            </button>
          )}
          <button onClick={fetchTrash} className="w-9 h-9 border border-stone-200 rounded-xl flex items-center justify-center">
            <RefreshCw size={15} className={`text-stone-600 dark:text-stone-300 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

        <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-stone-100 bg-card">
          <div>
            <h1 className="font-display font-bold text-stone-900 dark:text-stone-100 text-xl">Trash</h1>
            <p className="text-sm text-stone-500 dark:text-stone-400">{total} soft-deleted records</p>
          </div>
          {total > 0 && (
            <button onClick={() => { setEmptyConfirmText(''); setShowEmptyModal(true); }} className="flex items-center gap-2 bg-destructive hover:bg-destructive text-white text-sm font-semibold px-4 py-2 rounded-xl">
              <Trash2 size={15} /> Empty All ({total})
            </button>
          )}
        </div>

      <div className="px-4 md:px-6 py-4 pb-24 md:pb-8">
        {/* Search */}
        <div className="relative mb-3">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search trashed items..."
            className="w-full pl-9 pr-4 py-2.5 bg-card border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        {/* Filter tabs */}
        <div className="flex gap-2 mb-4 overflow-x-auto no-scrollbar">
          {filterTabs.map(tab => (
            <button
              key={tab}
              onClick={() => setActiveFilter(tab)}
              className={`flex-shrink-0 px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${
                activeFilter === tab ? 'bg-stone-800 text-white' : 'bg-white border border-stone-200 text-stone-600 dark:text-stone-300'
              }`}
            >
              {tab} {tab !== 'All' && byType[tab] ? `(${byType[tab]})` : tab === 'All' && total > 0 ? `(${total})` : ''}
            </button>
          ))}
        </div>

        {/* Loading */}
        {loading && items.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-stone-500 dark:text-stone-400">
            <RefreshCw size={24} className="animate-spin mb-3" />
            <span className="text-sm">Loading...</span>
          </div>
        )}

        {/* Empty */}
        {!loading && filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-stone-500 dark:text-stone-400">
            <Trash2 size={32} className="mb-3 opacity-50" />
            <span className="text-sm font-medium">Trash is empty</span>
          </div>
        )}

        {/* Items */}
        <div className="flex flex-col gap-2.5">
          {filtered.map(item => (
            <div key={`${item.collection}-${item.id}`} className="bg-card rounded-card border border-stone-100 shadow-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${TYPE_COLORS[item.type] || TYPE_COLORS.default}`}>
                      {item.type}
                    </span>
                    <span className="font-bold text-stone-900 dark:text-stone-100 text-sm truncate">{item.label}</span>
                  </div>
                  {item.sub_label && <div className="text-xs text-stone-500 dark:text-stone-400">{item.sub_label}</div>}
                  {item.where?.length > 0 && (
                    <div className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">
                      📍 {item.where.join(' · ')}
                    </div>
                  )}
                  {item.deleted_at && (
                    <div className="text-[10px] text-destructive mt-0.5">
                      Deleted {new Date(item.deleted_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      {item.deleted_by && <> by <b>{item.deleted_by}</b></>}
                    </div>
                  )}
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  <button onClick={() => handleRestore(item)} className="flex items-center gap-1 bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] text-xs font-semibold px-2.5 py-1.5 rounded-lg hover:bg-[hsl(var(--success)/0.08)]">
                    <RotateCcw size={11} /> Restore
                  </button>
                  <button onClick={() => handleDelete(item)} className="flex items-center gap-1 bg-[hsl(var(--destructive)/0.08)] text-destructive text-xs font-semibold px-2.5 py-1.5 rounded-lg hover:bg-[hsl(var(--destructive)/0.08)]">
                    <Trash2 size={11} /> Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Empty All confirmation modal */}
      {showEmptyModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={() => !emptying && setShowEmptyModal(false)}>
          <div className="bg-card rounded-card shadow-card-lg max-w-md w-full p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[hsl(var(--destructive)/0.08)] flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5 text-destructive" />
                </div>
                <h2 className="font-bold text-stone-900 dark:text-stone-100 text-lg">Empty entire trash?</h2>
              </div>
              <button onClick={() => setShowEmptyModal(false)} disabled={emptying} className="text-stone-500 dark:text-stone-400 hover:text-stone-600 dark:hover:text-stone-300">
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-stone-600 dark:text-stone-300 mb-1">
              This will <b>permanently delete all {total} records</b> in the trash across every type — invoices, settlements, stock, everything.
            </p>
            <p className="text-xs text-destructive font-medium mb-4">They cannot be restored after this. Recovery would require a server backup.</p>
            <label className="text-xs font-medium text-stone-700 dark:text-stone-300 block mb-1.5">Type DELETE to confirm</label>
            <input
              autoFocus
              value={emptyConfirmText}
              onChange={e => setEmptyConfirmText(e.target.value)}
              placeholder="DELETE"
              className="w-full px-3 py-2.5 border-2 border-stone-200 rounded-xl text-sm focus:outline-none focus:border-[hsl(var(--destructive)/0.3)] mb-4"
              disabled={emptying}
            />
            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowEmptyModal(false)} disabled={emptying} className="px-4 py-2 rounded-xl border border-stone-200 text-sm font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-50">
                Cancel
              </button>
              <button
                onClick={handleEmptyAll}
                disabled={emptyConfirmText !== 'DELETE' || emptying}
                className="px-4 py-2 rounded-xl bg-destructive hover:bg-destructive text-white text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {emptying ? 'Deleting...' : `Permanently delete ${total} records`}
              </button>
            </div>
          </div>
        </div>
      )}

      <BottomNavigation />
    </AppLayout>
  );
}
