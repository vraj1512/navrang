import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, TrendingUp } from 'lucide-react';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const CATEGORY_TABS = ['Sales', 'GST', 'Inventory'];
const PERIOD_TABS = ['This Month', 'Last Month', 'Custom'];
const MOBILE_PERIOD_TABS = ['Today', 'This Week', 'This Month'];

const DAILY_SALES = [
  { day: 'Mon', val: 40 }, { day: 'Tue', val: 60 }, { day: 'Wed', val: 30 },
  { day: 'Thu', val: 80 }, { day: 'Fri', val: 65 }, { day: 'Sat', val: 70 }, { day: 'Sun', val: 90 },
];

function BarChart({ data, color = '#059669', highlight = 'Sun' }) {
  const max = Math.max(...data.map(d => d.val), 1);
  return (
    <div className="flex items-end gap-2 h-20">
      {data.map(({ day, val }) => {
        const active = day === highlight;
        return (
          <div key={day} className="flex-1 flex flex-col items-center gap-1">
            <div
              className="w-full rounded-t-sm transition-all"
              style={{
                height: `${(val / max) * 100}%`,
                background: active ? '#047857' : color,
                opacity: active ? 1 : 0.5 + 0.5 * (val / max),
              }}
            />
            <span className={`text-[9px] font-medium ${active ? 'text-emerald-700 font-bold' : 'text-gray-400'}`}>{day}</span>
          </div>
        );
      })}
    </div>
  );
}

const KPIS = [
  { label: 'Total Revenue', value: '₹18.4L', trend: '▲ 12% vs last', trendColor: 'text-emerald-600' },
  { label: 'Bills', value: '142', trend: '▲ 8 vs last', trendColor: 'text-emerald-600' },
  { label: 'Avg Bill', value: '₹12,958', trend: '▲ 5% vs last', trendColor: 'text-emerald-600' },
  { label: 'GST Collected', value: '₹1.65L', trend: '3% rate applied', trendColor: 'text-gray-400' },
];

const MOBILE_KPIS = [
  { label: 'Total Sales', value: '₹6,10,046', trend: '↑ +12% vs yesterday', trendColor: 'text-emerald-600' },
  { label: 'Bills Count', value: '3', chart: true },
];

export default function ReportsPage() {
  const navigate = useNavigate();
  const [catTab, setCatTab] = useState(0);
  const [periodTab, setPeriodTab] = useState(0);
  const [mobilePeriod, setMobilePeriod] = useState(0);

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-4 bg-white border-b border-gray-100">
        <button onClick={() => navigate(-1)} className="text-gray-700"><ChevronLeft size={22} /></button>
        <span className="font-bold text-gray-900">Reports</span>
        <span className="text-xs text-gray-400">18 Mar</span>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-8 py-5 border-b border-gray-100 bg-white">
        <div>
          <div className="font-bold text-gray-900 text-xl">Reports &amp; Analytics</div>
          <div className="text-sm text-gray-500">Business performance overview</div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-gray-500">Mar 2026</span>
          <button className="border border-gray-200 bg-white text-sm text-gray-700 px-3 py-1.5 rounded-xl">Export PDF</button>
        </div>
      </div>

      <div className="px-4 md:px-8 py-4 pb-24 md:pb-8">
        {/* Desktop: Category tabs */}
        <div className="hidden md:flex gap-2 mb-5">
          {CATEGORY_TABS.map((tab, i) => (
            <button
              key={tab}
              onClick={() => setCatTab(i)}
              className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
                catTab === i ? 'bg-emerald-600 text-white' : 'bg-white border border-gray-200 text-gray-600'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
        {/* Desktop: Period tabs */}
        <div className="hidden md:flex gap-2 mb-5">
          {PERIOD_TABS.map((tab, i) => (
            <button
              key={tab}
              onClick={() => setPeriodTab(i)}
              className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
                periodTab === i ? 'bg-indigo-600 text-white' : 'bg-white border border-gray-200 text-blue-600'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Mobile: period tabs */}
        <div className="md:hidden flex gap-2 mb-5">
          {MOBILE_PERIOD_TABS.map((tab, i) => (
            <button
              key={tab}
              onClick={() => setMobilePeriod(i)}
              className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
                mobilePeriod === i ? 'bg-emerald-600 text-white' : 'bg-white border border-gray-200 text-gray-600'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 gap-3 mb-5">
          {KPIS.map(({ label, value, trend, trendColor }) => (
            <div key={label} className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
              <div className="text-xs text-gray-400 mb-1">{label}</div>
              <div className="text-2xl font-bold text-gray-900">{value}</div>
              <div className={`text-xs font-medium mt-1 ${trendColor}`}>{trend}</div>
            </div>
          ))}
        </div>

        {/* Mobile Sales KPIs (two-column like design) */}
        <div className="md:hidden grid grid-cols-2 gap-3 mb-5">
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
            <div className="text-xs text-gray-400 mb-1">Total Sales</div>
            <div className="text-xl font-bold text-gray-900">₹6,10,046</div>
            <div className="text-xs text-emerald-600 font-medium mt-1">↑ +12% vs yesterday</div>
          </div>
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
            <div className="text-xs text-gray-400 mb-1">Bills Count</div>
            <div className="text-xl font-bold text-gray-900">3</div>
            <div className="flex items-end gap-0.5 mt-2 h-6">
              {[1,2,3,2,3].map((h,i) => (
                <div key={i} className={`flex-1 rounded-sm ${i===4?'bg-emerald-600':i===3?'bg-emerald-400':'bg-emerald-200'}`} style={{height:`${h*40}%`}}/>
              ))}
            </div>
          </div>
        </div>

        {/* Bar chart: Daily sales */}
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 mb-4">
          <div className="flex items-center justify-between mb-3">
            <div className="font-bold text-gray-900 text-sm">
              {window.innerWidth !== undefined && window.innerWidth < 768
                ? '// Sales This Week'
                : 'Daily Sales — March 2026'}
            </div>
            <button className="text-xs text-emerald-600 font-medium hidden md:block">View All →</button>
          </div>
          <BarChart data={DAILY_SALES} highlight="Sun" />
        </div>

        {/* Desktop: top customers */}
        <div className="hidden md:block bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-50 font-bold text-gray-900">Top Customers — March 2026</div>
          <div className="divide-y divide-gray-50">
            {[
              { name: 'Vraj Anandpara', bills: 3, total: '₹6,10,046' },
              { name: 'Meena Shah', bills: 2, total: '₹1,50,000' },
              { name: 'Rajesh Patel', bills: 1, total: '₹1,24,500' },
            ].map(({ name, bills, total }) => (
              <div key={name} className="flex items-center justify-between px-4 py-3">
                <div>
                  <div className="font-semibold text-gray-900 text-sm">{name}</div>
                  <div className="text-xs text-gray-400">{bills} bill{bills > 1 ? 's' : ''}</div>
                </div>
                <div className="font-bold text-emerald-600">{total}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
