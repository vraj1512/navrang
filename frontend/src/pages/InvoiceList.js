import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Search, Plus } from 'lucide-react';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const NAV_TABS = ['POS', 'Invoices', 'GST', 'Advances'];
const STATUS_FILTERS = ['All  12', 'Draft  3', 'Finalized  8', 'Est.  1'];

const INVOICES = [
  { id: 'NJ/2025/000064', customer: 'Vraj Anandpara', date: '19 May 2025', summary: 'Gold Ring (1), Necklace Set (1) · 22K · 3 items', amount: 610046, status: 'Finalized', statusColor: 'bg-emerald-100 text-emerald-700' },
  { id: 'NJ/2025/000063', customer: 'Meena Shah', date: '18 May 2025', summary: 'Diamond Ring (1) · 18K · 1 item', amount: 224500, status: 'Draft', statusColor: 'bg-amber-100 text-amber-700' },
  { id: 'NJ/2025/000062', customer: 'Rajesh Patel', date: '17 May 2025', summary: 'Bridal Bangles Set (1) · 22K · 1 item', amount: 124500, status: 'Finalized', statusColor: 'bg-emerald-100 text-emerald-700' },
  { id: 'NJ/2025/000061', customer: 'Anita Varma', date: '17 May 2025', summary: 'Silver Anklets (2) · 92.5% · 2 items', amount: 89500, status: 'Estimate', statusColor: 'bg-gray-100 text-gray-600' },
  { id: 'NJ/2025/000060', customer: 'Priya Sharma', date: '16 May 2025', summary: 'Gold Necklace (1), Earrings (1) · 22K · 2 items', amount: 452000, status: 'Finalized', statusColor: 'bg-emerald-100 text-emerald-700' },
];

function fmtMoney(n) { return `₹${Number(n).toLocaleString('en-IN')}`; }

export default function InvoiceList() {
  const navigate = useNavigate();
  const [activeNav, setActiveNav] = useState(0);
  const [activeFilter, setActiveFilter] = useState(0);
  const [search, setSearch] = useState('');

  const filtered = INVOICES.filter(inv =>
    inv.id.toLowerCase().includes(search.toLowerCase()) ||
    inv.customer.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 bg-white border-b border-gray-100">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-slate-700 flex items-center justify-center text-white font-bold text-xs">NJ</div>
          <span className="font-bold text-gray-900 text-base">Invoice Pipeline</span>
        </div>
        <div className="flex items-center gap-2">
          <button className="w-9 h-9 border border-gray-200 rounded-xl flex items-center justify-center">
            <Search size={15} className="text-gray-600" />
          </button>
          <button
            onClick={() => navigate('/pos')}
            className="bg-emerald-600 text-white text-sm font-semibold px-3 py-1.5 rounded-xl flex items-center gap-1"
          >
            <Plus size={14} /> New
          </button>
        </div>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-8 py-5 border-b border-gray-100 bg-white">
        <div>
          <div className="font-bold text-gray-900 text-xl">Invoice Pipeline</div>
          <div className="text-sm text-gray-500">All billing records</div>
        </div>
        <button onClick={() => navigate('/pos')} className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-semibold">
          <Plus size={16} /> New Invoice
        </button>
      </div>

      {/* Top nav tabs — matching the design with POS/Invoices/GST/Advances */}
      <div className="flex border-b border-gray-100 bg-white px-4 md:px-8">
        {NAV_TABS.map((tab, i) => (
          <button
            key={tab}
            onClick={() => setActiveNav(i)}
            className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors ${
              activeNav === i
                ? 'border-emerald-600 text-emerald-600'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="px-4 md:px-8 py-4 pb-24 md:pb-8">
        {/* Status filter pills */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar mb-4">
          {STATUS_FILTERS.map((filter, i) => (
            <button
              key={filter}
              onClick={() => setActiveFilter(i)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                activeFilter === i
                  ? 'bg-slate-800 text-white'
                  : 'bg-white border border-gray-200 text-gray-600'
              }`}
            >
              {filter}
            </button>
          ))}
        </div>

        {/* Invoice list */}
        <div className="flex flex-col divide-y divide-gray-100 bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
          {filtered.map((inv) => (
            <div
              key={inv.id}
              className="px-4 py-4 hover:bg-gray-50 cursor-pointer"
              onClick={() => navigate(`/invoices/${inv.id}`)}
            >
              <div className="flex items-start justify-between">
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-gray-900 text-sm">{inv.id}</div>
                  <div className="text-xs text-gray-500">{inv.customer} · {inv.date}</div>
                  <div className="text-xs text-gray-400 mt-0.5 truncate">{inv.summary}</div>
                </div>
                <div className="ml-3 text-right flex-shrink-0">
                  <div className="font-bold text-emerald-600 text-sm">{fmtMoney(inv.amount)}</div>
                  <span className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-full mt-1 ${inv.statusColor}`}>
                    {inv.status}
                  </span>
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
