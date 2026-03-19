import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Plus } from 'lucide-react';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const ADVANCES = [
  { id: 1, name: 'Vraj Anandpara', amount: 25000, status: 'Active', category: 'Gold', date: 'Jan 15, 2026', note: 'Ring purchase deposit' },
  { id: 2, name: 'Meena Shah', amount: 50000, status: 'Active', category: 'Gold', date: 'Feb 03, 2026', note: 'Wedding set advance' },
  { id: 3, name: 'Rajesh Patel', amount: 30000, status: 'Active', category: 'Gold', date: 'Mar 10, 2026', note: 'Gold necklace order' },
];

const KPIS = [
  { label: 'ACTIVE', value: '₹75,000', color: 'text-emerald-600', bg: 'bg-emerald-50' },
  { label: 'USED', value: '₹1,25,000', color: 'text-blue-600', bg: 'bg-blue-50' },
  { label: 'TOTAL', value: '₹2,00,000', color: 'text-amber-600', bg: 'bg-amber-50' },
];

const STATUS_TABS = ['Active', 'Used', 'All'];

export default function AdvanceMoney() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState(0);
  const [showAddModal, setShowAddModal] = useState(false);
  const [advances, setAdvances] = useState(ADVANCES);

  const filtered = advances.filter(a => {
    if (activeTab === 0) return a.status === 'Active';
    if (activeTab === 1) return a.status === 'Used';
    return true;
  });

  const handleReceive = (id) => {
    setAdvances(prev => prev.map(a => a.id === id ? { ...a, status: 'Used' } : a));
    fetch(`/api/advance-money/${id}/receive`, { method: 'POST' }).catch(() => {});
  };

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-4 bg-white border-b border-gray-100">
        <button onClick={() => navigate(-1)} className="text-gray-700">
          <ChevronLeft size={22} />
        </button>
        <span className="font-bold text-gray-900">Advance Money</span>
        <button
          onClick={() => setShowAddModal(true)}
          className="w-8 h-8 bg-emerald-600 text-white rounded-full flex items-center justify-center"
        >
          <Plus size={16} />
        </button>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-8 py-5 border-b border-gray-100 bg-white">
        <div>
          <div className="font-bold text-gray-900 text-xl">Advance Money</div>
          <div className="text-sm text-gray-500">Track customer advance deposits</div>
        </div>
        <button
          onClick={() => setShowAddModal(true)}
          className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-semibold"
        >
          <Plus size={16} /> New Advance
        </button>
      </div>

      <div className="px-4 md:px-8 py-4 pb-24 md:pb-8">
        {/* KPI row */}
        <div className="grid grid-cols-3 gap-2 mb-4">
          {KPIS.map(({ label, value, color, bg }) => (
            <div key={label} className={`${bg} rounded-2xl px-3 py-3`}>
              <div className={`text-[10px] font-bold tracking-wide ${color}`}>{label}</div>
              <div className={`font-bold text-base mt-0.5 ${color}`}>{value}</div>
            </div>
          ))}
        </div>

        {/* Status tabs */}
        <div className="flex gap-2 mb-4">
          {STATUS_TABS.map((tab, i) => (
            <button
              key={tab}
              onClick={() => setActiveTab(i)}
              className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                activeTab === i
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white border border-gray-200 text-gray-600'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Cards */}
        <div className="flex flex-col gap-3">
          {filtered.map((item) => (
            <div key={item.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
              <div className="flex items-start justify-between mb-2">
                <div className="font-bold text-gray-900">{item.name}</div>
                <div className="font-bold text-emerald-600 text-lg">₹{item.amount.toLocaleString('en-IN')}</div>
              </div>
              <div className="flex gap-2 mb-2">
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">{item.status}</span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">{item.category}</span>
              </div>
              <div className="text-xs text-gray-500 mb-3">{item.date} · {item.note}</div>
              <div className="flex justify-end">
                <button
                  onClick={() => handleReceive(item.id)}
                  className="border border-emerald-400 text-emerald-700 font-semibold text-sm px-4 py-1.5 rounded-xl hover:bg-emerald-50"
                >
                  Receive
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {showAddModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end md:items-center justify-center">
          <div className="bg-white rounded-t-3xl md:rounded-2xl p-6 w-full md:max-w-md">
            <div className="font-bold text-gray-900 mb-4">Add Advance</div>
            <div className="space-y-3">
              <input className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" placeholder="Customer name" />
              <input className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" placeholder="Amount (₹)" type="number" />
              <input className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" placeholder="Note / purpose" />
              <button className="w-full bg-emerald-600 text-white font-semibold py-2.5 rounded-xl text-sm">Save Advance</button>
              <button onClick={() => setShowAddModal(false)} className="w-full text-gray-500 text-sm py-1">Cancel</button>
            </div>
          </div>
        </div>
      )}

      <BottomNavigation />
    </AppLayout>
  );
}
