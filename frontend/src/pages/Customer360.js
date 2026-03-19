import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, MoreVertical } from 'lucide-react';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const DETAIL_TABS = ['Purchases', 'Advances', 'Ledger'];

const PURCHASES = [
  { id: 'INV-2025-001', date: '15 Mar 2026', items: 'Gold Ring, Necklace', amount: 124500, status: 'Finalized', color: 'text-emerald-600' },
  { id: 'INV-2025-002', date: '08 Mar 2026', items: 'Diamond Earrings', amount: 85200, status: 'Finalized', color: 'text-emerald-600' },
  { id: 'INV-2025-003', date: '22 Feb 2026', items: 'Silver Bangles x4', amount: 18750, status: 'Estimate', color: 'text-amber-600' },
  { id: 'INV-2025-004', date: '10 Feb 2026', items: 'Gold Chain', amount: 34800, status: 'Finalized', color: 'text-emerald-600' },
];

function initials(name) {
  return name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
}
function fmtMoney(n) {
  return `₹${Number(n).toLocaleString('en-IN')}`;
}

export default function Customer360() {
  const navigate = useNavigate();
  const { customerId } = useParams();
  const [activeTab, setActiveTab] = useState(0);

  const customer = {
    name: 'Vraj Anandpara',
    phone: '+91 98765 43210',
    gstin: 'GSTIN: 24ABCDE1234F1Z5',
    city: 'Junagarh, Gujarat',
    totalPurchase: 1240339,
    outstanding: 25000,
  };

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-4 bg-white border-b border-gray-100">
        <button onClick={() => navigate(-1)} className="text-gray-700"><ChevronLeft size={22} /></button>
        <span className="font-bold text-gray-900">{customer.name}</span>
        <button className="text-gray-600"><MoreVertical size={20} /></button>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center gap-4 px-8 py-5 border-b border-gray-100 bg-white">
        <button onClick={() => navigate('/customers')} className="text-gray-500 hover:text-gray-800 text-sm flex items-center gap-1">
          <ChevronLeft size={16} /> Customers
        </button>
        <span className="text-gray-300">/</span>
        <span className="font-bold text-gray-900">{customer.name}</span>
        <div className="ml-auto flex gap-2">
          <button className="border border-gray-200 text-sm text-gray-700 px-3 py-1.5 rounded-xl">Send WhatsApp</button>
          <button className="bg-emerald-600 text-white text-sm font-semibold px-4 py-2 rounded-xl">New Bill</button>
        </div>
      </div>

      <div className="px-4 md:px-8 py-4 pb-24 md:pb-8">
        {/* Profile card */}
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 mb-4">
          <div className="flex items-start gap-4">
            <div className="w-16 h-16 rounded-full bg-emerald-600 flex items-center justify-center text-white font-bold text-lg flex-shrink-0">
              {initials(customer.name)}
            </div>
            <div>
              <div className="font-bold text-gray-900 text-base">{customer.name}</div>
              <div className="text-sm text-gray-500">{customer.phone}</div>
              <div className="text-sm text-gray-500">{customer.gstin}</div>
              <div className="text-sm text-emerald-600 font-medium">{customer.city}</div>
            </div>
          </div>
        </div>

        {/* KPI row */}
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-4">
            <div className="text-[10px] font-bold text-emerald-700 tracking-wide uppercase">Total Purchase</div>
            <div className="text-2xl font-extrabold text-emerald-700 mt-1">{fmtMoney(customer.totalPurchase)}</div>
          </div>
          <div className="bg-amber-50 border border-amber-100 rounded-2xl p-4">
            <div className="text-[10px] font-bold text-amber-700 tracking-wide uppercase">Outstanding</div>
            <div className="text-2xl font-extrabold text-amber-600 mt-1">{fmtMoney(customer.outstanding)}</div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 bg-gray-100 rounded-xl p-1 mb-4">
          {DETAIL_TABS.map((tab, i) => (
            <button
              key={tab}
              onClick={() => setActiveTab(i)}
              className={`flex-1 py-2 text-sm font-medium rounded-lg transition-colors ${
                activeTab === i ? 'bg-white text-gray-900 shadow-sm font-semibold' : 'text-gray-500'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Tab content: Purchases */}
        {activeTab === 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm divide-y divide-gray-50">
            {PURCHASES.map(({ id, date, items, amount, status, color }) => (
              <div key={id} className="flex items-center justify-between px-4 py-3.5">
                <div>
                  <div className="font-bold text-gray-900 text-sm">{id}</div>
                  <div className="text-xs text-gray-400">{date} · {items}</div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-gray-900 text-sm">{fmtMoney(amount)}</div>
                  <div className={`text-xs font-semibold ${color} flex items-center gap-0.5 justify-end`}>
                    {status === 'Finalized' ? '● ' : ''}
                    {status}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Tab content: Advances */}
        {activeTab === 1 && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 text-center text-gray-400 text-sm">
            No advances on record
          </div>
        )}

        {/* Tab content: Ledger */}
        {activeTab === 2 && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 text-center text-gray-400 text-sm">
            Ledger coming soon
          </div>
        )}
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
