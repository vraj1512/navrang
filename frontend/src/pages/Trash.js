import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const TRASH_ITEMS = [
  { id: 1, type: 'Customer', name: 'Mahesh Trivedi', subtitle: 'Deleted 15 Mar 2026 · Contact: 9876543210 · Junagadh', typeColor: 'bg-blue-100 text-blue-700' },
  { id: 2, type: 'Order', name: 'Gold Necklace Repair #ORD-2891', subtitle: 'Deleted 14 Mar 2026 · Customer: Priya Desai', typeColor: 'bg-amber-100 text-amber-700' },
  { id: 3, type: 'Invoice', name: 'NJ/1/INV/000005', subtitle: 'Deleted 12 Mar 2026 · Customer: Kavya Mehta', typeColor: 'bg-purple-100 text-purple-700' },
  { id: 4, type: 'Estimate', name: 'NJ/E/EST/000003', subtitle: 'Deleted 11 Mar 2026 · Customer: Ravi Shah', typeColor: 'bg-gray-100 text-gray-600' },
  { id: 5, type: 'Customer', name: 'Priya Desai', subtitle: 'Deleted 10 Mar 2026 · Contact: 9876123450', typeColor: 'bg-blue-100 text-blue-700' },
];

const FILTER_TABS = ['All (5)', 'Customers (3)', 'Orders (1)', 'Invoices (1)', 'Estimates (1)'];

export default function Trash() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState(0);
  const [search, setSearch] = useState('');
  const [items, setItems] = useState(TRASH_ITEMS);

  const filtered = items.filter(item =>
    item.name.toLowerCase().includes(search.toLowerCase())
  );

  const handleRestore = (id) => {
    setItems(prev => prev.filter(i => i.id !== id));
    fetch(`/api/trash/${id}/restore`, { method: 'POST' }).catch(() => toast.error('Failed to restore item'));
  };

  const handleDelete = (id) => {
    setItems(prev => prev.filter(i => i.id !== id));
    fetch(`/api/trash/${id}`, { method: 'DELETE' }).catch(() => toast.error('Failed to delete item'));
  };

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-4 bg-white border-b border-gray-100">
        <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-gray-700 text-sm font-medium">
          <ChevronLeft size={18} /> Back
        </button>
        <span className="font-bold text-gray-900">Trash</span>
        <span className="text-red-500 text-sm font-medium">Empty Trash</span>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-8 py-5 border-b border-gray-100 bg-white">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-red-50 flex items-center justify-center">
            <span className="text-red-500 text-xl">🗑️</span>
          </div>
          <div>
            <div className="font-bold text-gray-900 text-xl">Trash</div>
            <div className="text-sm text-gray-500">7 soft-deleted records across all modules</div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="bg-red-50 text-red-600 text-sm font-semibold px-3 py-1 rounded-full">7 items</span>
          <button className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-xl text-sm font-semibold">
            🗑️ Empty All Trash
          </button>
        </div>
      </div>

      <div className="px-4 md:px-8 py-4 pb-24 md:pb-8 bg-red-50/30 min-h-screen">
        {/* Mobile: search + tabs */}
        <div className="md:hidden mb-4">
          <div className="relative mb-3">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search trashed items..."
              className="w-full pl-9 pr-4 py-2.5 bg-gray-100 rounded-xl text-sm focus:outline-none"
            />
          </div>
          <div className="bg-white rounded-xl border border-gray-200 flex overflow-hidden">
            {['All', 'Invoices', 'Estimates'].map((tab, i) => (
              <button
                key={tab}
                onClick={() => setActiveTab(i)}
                className={`flex-1 py-2.5 text-sm font-medium transition-colors ${
                  activeTab === i ? 'bg-white text-gray-900 font-semibold' : 'bg-gray-50 text-gray-500'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {/* Desktop: filter tabs */}
        <div className="hidden md:flex gap-2 mb-5 overflow-x-auto">
          {FILTER_TABS.map((tab, i) => (
            <button
              key={tab}
              onClick={() => setActiveTab(i)}
              className={`flex-shrink-0 px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
                activeTab === i ? 'bg-emerald-600 text-white' : 'bg-white border border-gray-200 text-gray-600'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Items */}
        <div className="flex flex-col gap-3">
          {filtered.map((item) => (
            <div key={item.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
              {/* Mobile style */}
              <div className="md:hidden">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${item.typeColor}`}>{item.type}</span>
                      <span className="font-semibold text-gray-900 text-sm">{item.name}</span>
                    </div>
                    <div className="text-xs text-amber-600">{item.subtitle.split('·')[0].trim()}</div>
                    <div className="text-xs text-gray-500">{item.subtitle.split('·').slice(1).join('·').trim()}</div>
                  </div>
                  <button onClick={() => handleDelete(item.id)} className="text-red-400 ml-2">🗑️</button>
                </div>
                <div className="flex gap-2 mt-3">
                  <button
                    onClick={() => handleRestore(item.id)}
                    className="flex-1 border border-emerald-300 text-emerald-700 text-sm font-semibold py-1.5 rounded-xl"
                  >
                    Restore
                  </button>
                </div>
              </div>

              {/* Desktop style */}
              <div className="hidden md:flex items-center gap-4">
                <input type="checkbox" className="w-4 h-4 rounded border-gray-300" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${item.typeColor}`}>{item.type}</span>
                    <span className="font-bold text-gray-900">{item.name}</span>
                  </div>
                  <div className="text-xs text-gray-500">{item.subtitle}</div>
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  <button
                    onClick={() => handleRestore(item.id)}
                    className="flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold px-3 py-1.5 rounded-xl"
                  >
                    ↺ Restore
                  </button>
                  <button
                    onClick={() => handleDelete(item.id)}
                    className="flex items-center gap-1 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-sm font-semibold px-3 py-1.5 rounded-xl"
                  >
                    🗑️ Delete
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
