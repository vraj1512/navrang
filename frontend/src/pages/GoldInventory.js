import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Search, Plus, Filter } from 'lucide-react';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const CATEGORY_TABS = ['All 24', 'Gold 12', 'Silver 5', 'Diamond 4', 'Other 3'];

const ITEMS = [
  {
    id: 1, name: 'Gold Ring 22K', sku: 'GR_001', gw: '5.0g', nw: '4.6g',
    stock: 3, mrp: 90263, tags: ['Hallmarked', 'Ladies'],
    tagColors: ['bg-amber-100 text-amber-700', 'bg-purple-100 text-purple-700'],
  },
  {
    id: 2, name: 'Ladies Necklace+Earring Set 22K', sku: 'NS_042', gw: '45.2g', nw: null,
    stock: 1, mrp: 533610, tags: ['Custom Order', 'Premium'],
    tagColors: ['bg-rose-100 text-rose-600', 'bg-indigo-100 text-indigo-700'],
  },
  {
    id: 3, name: 'Diamond Ring 18K', sku: 'DR_007', gw: '3.2g', stone: '0.5ct',
    stock: 2, mrp: 185000, tags: ['Certified'],
    tagColors: ['bg-blue-100 text-blue-700'],
  },
  {
    id: 4, name: 'Silver Anklet Set 92.5%', sku: 'SA_015', gw: '22.0g', nw: '21.5g',
    stock: 4, mrp: 4380, tags: ['Sterling'],
    tagColors: ['bg-gray-100 text-gray-600'],
  },
];

function fmtMoney(n) {
  return `₹${Number(n).toLocaleString('en-IN')}`;
}

export default function GoldInventory() {
  const navigate = useNavigate();
  const [activeCat, setActiveCat] = useState(1);
  const [search, setSearch] = useState('');

  const filtered = ITEMS.filter(item =>
    item.name.toLowerCase().includes(search.toLowerCase()) ||
    item.sku.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-4 bg-white border-b border-gray-100">
        <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-gray-700 text-sm"><ChevronLeft size={18} /> Back</button>
        <span className="font-bold text-gray-900">Inventory</span>
        <button className="w-9 h-9 border border-gray-200 rounded-xl flex items-center justify-center">
          <Filter size={16} className="text-gray-600" />
        </button>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-8 py-5 border-b border-gray-100 bg-white">
        <div>
          <div className="font-bold text-gray-900 text-xl">Inventory</div>
          <div className="text-sm text-gray-500">24 items in stock</div>
        </div>
        <button className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-semibold">
          <Plus size={16} /> Add Item
        </button>
      </div>

      <div className="px-4 md:px-8 py-4 pb-24 md:pb-8">
        {/* Category tabs */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar mb-4 pb-1">
          {CATEGORY_TABS.map((tab, i) => (
            <button
              key={tab}
              onClick={() => setActiveCat(i)}
              className={`flex-shrink-0 px-4 py-1.5 rounded-full text-sm font-medium transition-colors whitespace-nowrap ${
                activeCat === i ? 'bg-emerald-600 text-white' : 'bg-white border border-gray-200 text-gray-600'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative mb-4">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search items..."
            className="w-full pl-9 pr-4 py-2.5 bg-white rounded-2xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-300"
          />
        </div>

        {/* Item cards */}
        <div className="flex flex-col gap-3">
          {filtered.map((item) => (
            <div key={item.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
              <div className="flex items-start justify-between mb-2">
                <div>
                  <div className="font-bold text-gray-900 text-sm">{item.name}</div>
                  <div className="text-xs text-gray-400 mt-0.5">
                    SKU: {item.sku}
                    {item.gw ? ` · GW: ${item.gw}` : ''}
                    {item.nw ? ` · NW: ${item.nw}` : ''}
                    {item.stone ? ` · Stone: ${item.stone}` : ''}
                  </div>
                </div>
                <button className="text-xs border border-emerald-300 text-emerald-700 font-semibold px-3 py-1 rounded-xl hover:bg-emerald-50">
                  Edit
                </button>
              </div>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1 text-xs text-gray-600">
                  📦 Stock: <span className="font-semibold">{item.stock} unit{item.stock !== 1 ? 's' : ''}</span>
                </div>
                <div className="text-emerald-600 font-bold text-sm">MRP {fmtMoney(item.mrp)}</div>
              </div>
              <div className="flex gap-1.5 flex-wrap">
                {item.tags.map((tag, i) => (
                  <span key={tag} className={`text-xs font-semibold px-2 py-0.5 rounded-full ${item.tagColors[i] || 'bg-gray-100 text-gray-600'}`}>
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Mobile FAB */}
      <button className="md:hidden fixed right-4 bottom-20 w-12 h-12 bg-emerald-600 text-white rounded-full flex items-center justify-center shadow-lg z-30">
        <Plus size={22} />
      </button>

      <BottomNavigation />
    </AppLayout>
  );
}
