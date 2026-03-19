import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, Plus, ArrowRight, TrendingUp, TrendingDown } from 'lucide-react';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const API_BASE = process.env.REACT_APP_BACKEND_URL
  ? `${process.env.REACT_APP_BACKEND_URL}/api`
  : '/api';

// Mini bar chart (bills count sparkline)
function BarSparkline({ data = [2, 1, 3] }) {
  const max = Math.max(...data, 1);
  return (
    <div className="flex items-end gap-1 h-8">
      {data.map((v, i) => (
        <div
          key={i}
          className={`rounded-sm flex-1 transition-all ${i === data.length - 1 ? 'bg-emerald-600' : 'bg-blue-200'}`}
          style={{ height: `${(v / max) * 100}%`, minHeight: '4px' }}
        />
      ))}
    </div>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [summary, setSummary] = useState({
    todaySales: 610046,
    billsToday: 3,
    billsWeek: [1, 2, 3],
    goldRate: 6850,
    recentBills: [
      { id: 'NJ/1/INV/000003', customer: 'Vraj Anandpara', amount: 610046, status: 'Finalized' },
      { id: 'NJ/1/INV/000002', customer: 'Vraj Anandpara', amount: 86293, status: 'Finalized' },
    ],
  });

  useEffect(() => {
    fetch(`${API_BASE}/dashboard/summary`)
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data) setSummary(s => ({ ...s, ...data })); })
      .catch(() => {});
  }, []);

  const fmt = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

  const quickActions = [
    { label: 'New Bill', sub: 'Create invoice', path: '/pos', color: 'bg-emerald-600', textColor: 'text-white', bold: true },
    { label: 'Customers', sub: 'View & manage', path: '/customers', color: 'bg-blue-50', textColor: 'text-blue-700', bold: false },
    { label: 'Advance', sub: 'Collect payments', path: '/advance-money', color: 'bg-amber-50', textColor: 'text-amber-700', bold: false },
    { label: 'Reports', sub: 'Sales analytics', path: '/reports', color: 'bg-purple-50', textColor: 'text-purple-700', bold: false },
  ];

  return (
    <AppLayout>
      {/* ── MOBILE HEADER (hidden on md+) ── */}
      <div className="md:hidden px-4 pt-5 pb-2 flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 flex items-center justify-center text-white font-bold">NJ</div>
            <div>
              <div className="font-semibold text-gray-900 text-sm">Good morning, Vraj 👋</div>
              <div className="text-xs text-gray-500">Junagadh Store</div>
            </div>
          </div>
        </div>
        <button className="relative w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center">
          <Bell size={16} className="text-gray-600" />
          <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">3</span>
        </button>
      </div>

      {/* ── DESKTOP PAGE HEADER (hidden on mobile) ── */}
      <div className="hidden md:flex items-center justify-between px-8 py-5 border-b border-gray-100 bg-white">
        <div>
          <div className="font-bold text-gray-900 text-xl">Dashboard</div>
          <div className="text-sm text-gray-500">Good morning, Vraj · Junagadh Store</div>
        </div>
        <button
          onClick={() => navigate('/pos')}
          className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-semibold"
        >
          <Plus size={16} /> New Invoice
        </button>
      </div>

      <div className="px-4 md:px-8 py-4 md:py-6 pb-24 md:pb-8">
        {/* ── KPI CARDS ── */}
        <div className="grid grid-cols-2 gap-3 mb-6">
          {/* Today Sales */}
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
            <div className="text-xs text-gray-500 mb-1">Today Sales</div>
            <div className="text-2xl font-bold text-gray-900">{fmt(summary.todaySales)}</div>
            <div className="mt-2 inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 text-xs font-semibold px-2 py-0.5 rounded-full">
              <TrendingUp size={10} /> +12%
            </div>
          </div>
          {/* Bills Today */}
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
            <div className="text-xs text-gray-500 mb-1">Bills Today</div>
            <div className="text-2xl font-bold text-gray-900">{summary.billsToday}</div>
            <div className="mt-2">
              <BarSparkline data={summary.billsWeek || [1, 2, 3]} />
            </div>
          </div>
        </div>

        {/* ── QUICK ACTIONS ── */}
        <div className="mb-6">
          <div className="font-semibold text-gray-900 mb-3">Quick Actions</div>
          <div className="grid grid-cols-2 gap-3">
            {quickActions.map(({ label, sub, path, color, textColor }) => (
              <Link
                key={path}
                to={path}
                className={`${color} rounded-2xl p-4 min-h-[90px] flex flex-col justify-between`}
              >
                <div className={`font-bold text-base ${textColor}`}>{label}</div>
                <div className={`text-xs ${textColor} opacity-80`}>{sub}</div>
              </Link>
            ))}
          </div>
        </div>

        {/* ── RECENT BILLS ── */}
        <div className="mb-4">
          <div className="flex items-center justify-between mb-3">
            <div className="font-semibold text-gray-900">// Recent Bills</div>
            <Link to="/invoices" className="text-sm text-emerald-600 font-medium flex items-center gap-1">
              View All <ArrowRight size={14} />
            </Link>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm divide-y divide-gray-50">
            {summary.recentBills.map((bill) => (
              <div key={bill.id} className="flex items-center gap-3 px-4 py-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-gray-800 truncate">{bill.id}</div>
                  <div className="text-xs text-gray-500 truncate">{bill.customer}</div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-bold text-gray-900">{fmt(bill.amount)}</div>
                  <div className="text-xs text-emerald-600 font-medium">✓ {bill.status}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── GST ALERT BANNER ── */}
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex items-center justify-between">
          <span className="text-sm text-amber-800 font-medium">GST filing due in 5 days — take action</span>
          <Link to="/gst-queue" className="text-sm text-amber-700 font-bold flex items-center gap-1">
            File <ArrowRight size={13} />
          </Link>
        </div>

        {/* ── DESKTOP STATS ROW (additional desktop-only KPIs) ── */}
        <div className="hidden md:grid md:grid-cols-4 gap-4 mt-6">
          {[
            { label: 'Gold Rate (22K)', value: `₹${summary.goldRate}/g`, sub: 'Updated today' },
            { label: 'GST Pending', value: '₹1.65L', sub: '4 invoices' },
            { label: 'Active Advances', value: '₹75,000', sub: '3 customers' },
            { label: 'Inventory Items', value: '24', sub: 'In stock' },
          ].map(({ label, value, sub }) => (
            <div key={label} className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
              <div className="text-xs text-gray-500 mb-1">{label}</div>
              <div className="text-xl font-bold text-gray-900">{value}</div>
              <div className="text-xs text-gray-400 mt-0.5">{sub}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Mobile bottom nav */}
      <BottomNavigation />
    </AppLayout>
  );
}
