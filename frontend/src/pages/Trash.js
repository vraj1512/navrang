import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronLeft, Search, RefreshCw, Trash2, RotateCcw } from 'lucide-react';
import { get, post, del } from '../utils/api';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const TYPE_COLORS = {
  Customer: 'bg-blue-100 text-blue-700',
  Order: 'bg-amber-100 text-amber-700',
  Invoice: 'bg-purple-100 text-purple-700',
  User: 'bg-red-100 text-red-700',
  'Bring Back Challan': 'bg-indigo-100 text-indigo-700',
  'Stock Item': 'bg-emerald-100 text-emerald-700',
  'Jewellery Entry': 'bg-yellow-100 text-yellow-700',
  'HUID Entry': 'bg-teal-100 text-teal-700',
  Settlement: 'bg-orange-100 text-orange-700',
  'Cash Deposit': 'bg-green-100 text-green-700',
  'Installment Plan': 'bg-pink-100 text-pink-700',
  default: 'bg-gray-100 text-gray-600',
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

  const filterTabs = ['All', ...Object.keys(byType)];
  const filtered = items.filter(item => {
    const matchesSearch = !search.trim() || (item.label || '').toLowerCase().includes(search.toLowerCase()) || (item.sub_label || '').toLowerCase().includes(search.toLowerCase());
    const matchesFilter = activeFilter === 'All' || item.type === activeFilter;
    return matchesSearch && matchesFilter;
  });

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 bg-white border-b border-gray-100">
        <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-gray-700 text-sm font-medium">
          <ChevronLeft size={18} />
        </button>
        <span className="font-bold text-gray-900">Trash</span>
        <button onClick={fetchTrash} className="w-9 h-9 border border-gray-200 rounded-xl flex items-center justify-center">
          <RefreshCw size={15} className={`text-gray-600 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-white">
        <div>
          <h1 className="font-bold text-gray-900 text-xl">Trash</h1>
          <p className="text-sm text-gray-500">{total} soft-deleted records</p>
        </div>
      </div>

      <div className="px-4 md:px-6 py-4 pb-24 md:pb-8">
        {/* Search */}
        <div className="relative mb-3">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search trashed items..."
            className="w-full pl-9 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
          />
        </div>

        {/* Filter tabs */}
        <div className="flex gap-2 mb-4 overflow-x-auto no-scrollbar">
          {filterTabs.map(tab => (
            <button
              key={tab}
              onClick={() => setActiveFilter(tab)}
              className={`flex-shrink-0 px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${
                activeFilter === tab ? 'bg-slate-800 text-white' : 'bg-white border border-gray-200 text-gray-600'
              }`}
            >
              {tab} {tab !== 'All' && byType[tab] ? `(${byType[tab]})` : tab === 'All' && total > 0 ? `(${total})` : ''}
            </button>
          ))}
        </div>

        {/* Loading */}
        {loading && items.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-gray-400">
            <RefreshCw size={24} className="animate-spin mb-3" />
            <span className="text-sm">Loading...</span>
          </div>
        )}

        {/* Empty */}
        {!loading && filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-gray-400">
            <Trash2 size={32} className="mb-3 opacity-50" />
            <span className="text-sm font-medium">Trash is empty</span>
          </div>
        )}

        {/* Items */}
        <div className="flex flex-col gap-2.5">
          {filtered.map(item => (
            <div key={`${item.collection}-${item.id}`} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${TYPE_COLORS[item.type] || TYPE_COLORS.default}`}>
                      {item.type}
                    </span>
                    <span className="font-bold text-gray-900 text-sm truncate">{item.label}</span>
                  </div>
                  {item.sub_label && <div className="text-xs text-gray-500">{item.sub_label}</div>}
                  {item.where?.length > 0 && (
                    <div className="text-[10px] text-gray-500 mt-0.5">
                      📍 {item.where.join(' · ')}
                    </div>
                  )}
                  {item.deleted_at && (
                    <div className="text-[10px] text-red-400 mt-0.5">
                      Deleted {new Date(item.deleted_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      {item.deleted_by && <> by <b>{item.deleted_by}</b></>}
                    </div>
                  )}
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  <button onClick={() => handleRestore(item)} className="flex items-center gap-1 bg-emerald-50 text-emerald-700 text-xs font-semibold px-2.5 py-1.5 rounded-lg hover:bg-emerald-100">
                    <RotateCcw size={11} /> Restore
                  </button>
                  <button onClick={() => handleDelete(item)} className="flex items-center gap-1 bg-red-50 text-red-600 text-xs font-semibold px-2.5 py-1.5 rounded-lg hover:bg-red-100">
                    <Trash2 size={11} /> Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
