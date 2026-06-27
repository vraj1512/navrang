import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronLeft, TrendingUp, TrendingDown } from 'lucide-react';
import { get, post } from '../utils/api';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const METAL_RATES = [
  { karat: '24K Hallmark', sub: 'Pure Gold', rate: 7400, unit: '/g', highlight: false },
  { karat: '22K BIS', sub: 'BIS Hallmark Standard', rate: 6850, unit: '/g', highlight: true },
  { karat: '18K Gold', sub: 'Mixed Alloy', rate: 5900, unit: '/g', highlight: false },
  { karat: 'Silver 92.5%', sub: 'Sterling Silver', rate: 82, unit: '/g', highlight: false },
];

const RATE_HISTORY = [
  { date: 'Mon', rate: 6720 },
  { date: 'Tue', rate: 6735 },
  { date: 'Wed', rate: 6760 },
  { date: 'Thu', rate: 6780 },
  { date: 'Fri', rate: 6800 },
  { date: 'Sat', rate: 6820 },
  { date: 'Today', rate: 6850 },
];

// Mini bar chart for trend
function TrendChart({ data }) {
  const max = Math.max(...data.map(d => d.rate));
  const min = Math.min(...data.map(d => d.rate));
  const range = max - min || 1;
  return (
    <div className="flex items-end gap-2 h-16">
      {data.map((d, i) => {
        const pct = ((d.rate - min) / range) * 80 + 20;
        const isToday = d.date === 'Today';
        return (
          <div key={d.date} className="flex-1 flex flex-col items-center gap-1">
            <div
              className="w-full rounded-t-sm transition-all"
              style={{
                height: `${pct}%`,
                background: isToday
                  ? '#D97706'
                  : `rgba(217,119,6,${0.2 + (i / data.length) * 0.6})`,
              }}
            />
            <span className={`text-[9px] ${isToday ? 'text-amber-700 font-bold' : 'text-gray-400'}`}>{d.date}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function GoldRatesPage() {
  const navigate = useNavigate();
  const [rateInput, setRateInput] = useState('');
  const [currentRate, setCurrentRate] = useState(6850);
  const [saving, setSaving] = useState(false);
  const [metals, setMetals] = useState(METAL_RATES);

  const [todayRate, setTodayRate] = useState(null);

  useEffect(() => {
    get('/gold-rates/today')
      .then(res => {
        const data = res.data || res;
        if (data) {
          setTodayRate(data);
          setCurrentRate(data.rate_22k || 6850);
        }
      })
      .catch((err) => {
        if (err?.response?.status === 404) {
          // No rate entered yet — normal for a fresh account, don't show error
          setTodayRate(null);
        } else {
          toast.error('Failed to load gold rates');
        }
      });
  }, []);

  const handleUpdate = async () => {
    if (!rateInput) return;
    setSaving(true);
    try {
      await post('/gold-rates', { rate_22k: parseFloat(rateInput) });
      setCurrentRate(parseFloat(rateInput));
      setRateInput('');
    } catch (_) {}
    setSaving(false);
  };

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-4 bg-amber-50 border-b border-amber-100">
        <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-gray-700 text-sm font-medium">
          <ChevronLeft size={18} /> Back
        </button>
        <span className="font-bold text-gray-900">Gold Rate Manager</span>
        <span className="text-xs bg-white border border-amber-200 text-amber-700 font-semibold px-2 py-1 rounded-full">18 Mar 2026</span>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-8 py-5 border-b border-amber-100 bg-amber-50">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center text-2xl">🥇</div>
          <div>
            <div className="font-bold text-gray-900 text-xl">Gold Rate Manager</div>
            <div className="text-sm text-gray-500">Set &amp; track metal rates for billing</div>
          </div>
        </div>
        <div className="text-sm text-amber-700 font-semibold border border-amber-200 bg-white px-3 py-1.5 rounded-full">
          18 Mar 2026, 10:30 AM
        </div>
      </div>

      <div className="px-4 md:px-8 py-4 pb-24 md:pb-8 bg-amber-50 min-h-screen">
        {/* Today's rate hero */}
        <div className="bg-white rounded-2xl p-5 shadow-sm border border-amber-100 mb-4">
          <div className="flex items-center justify-between mb-2">
            <div className="text-sm text-gray-500">Today's Rate</div>
            <span className="text-xs bg-amber-100 text-amber-700 font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
              ● 22K BIS
            </span>
          </div>
          <div className="text-4xl font-extrabold text-amber-600">₹{currentRate.toLocaleString('en-IN')}/gram</div>
          <div className="flex items-center justify-between mt-3">
            {todayRate?.change_from_yesterday != null ? (
              <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full ${todayRate.change_from_yesterday >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'}`}>
                {todayRate.change_from_yesterday >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                {todayRate.change_from_yesterday >= 0 ? '+' : ''}₹{todayRate.change_from_yesterday} vs yesterday
              </span>
            ) : (
              <span className="text-gray-400 text-sm">No previous data</span>
            )}
            <span className="text-xs text-gray-400">Updated {todayRate?.updated_at ? new Date(todayRate.updated_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'}</span>
          </div>
        </div>

        {/* Metal rates */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 mb-4 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-50">
            <span className="font-bold text-gray-900">Metal Rates</span>
            <span className="text-xs text-gray-400">Per Gram</span>
          </div>
          {metals.map(({ karat, sub, rate, unit, highlight }) => (
            <div
              key={karat}
              className={`flex items-center justify-between px-4 py-3 border-b border-gray-50 last:border-0 ${
                highlight ? 'border-2 border-amber-400 rounded-xl mx-2 my-1 bg-amber-50/50' : ''
              }`}
            >
              <div>
                <div className={`font-semibold text-sm ${highlight ? 'text-amber-600' : 'text-gray-900'}`}>{karat}</div>
                <div className={`text-xs ${highlight ? 'text-amber-500' : 'text-gray-400'}`}>{sub}</div>
              </div>
              <div className={`font-bold text-sm ${highlight ? 'text-amber-600' : 'text-gray-700'}`}>
                ₹{rate.toLocaleString('en-IN')}{unit}
              </div>
            </div>
          ))}
        </div>

        {/* 7-Day trend chart */}
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 mb-4">
          <div className="font-bold text-gray-900 mb-3">7-Day Rate Trend</div>
          <TrendChart data={RATE_HISTORY} />
        </div>

        {/* Quick update */}
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
          <div className="font-bold text-gray-900 mb-3">Quick Update</div>
          <input
            type="number"
            value={rateInput}
            onChange={e => setRateInput(e.target.value)}
            placeholder="Enter rate per gram..."
            className="w-full border border-amber-300 focus:ring-2 focus:ring-amber-200 rounded-xl px-4 py-2.5 text-sm text-gray-700 mb-3 focus:outline-none"
          />
          <button
            onClick={handleUpdate}
            disabled={saving || !rateInput}
            className="w-full bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold py-3 rounded-xl text-sm flex items-center justify-center gap-2"
          >
            ✓ {saving ? 'Updating...' : 'Update Rate'}
          </button>
        </div>

        {/* Desktop: history table */}
        <div className="hidden md:block mt-4 bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-50 font-bold text-gray-900">Rate History</div>
          <table className="w-full text-sm">
            <thead className="bg-amber-50">
              <tr>
                <th className="text-left px-4 py-2 text-amber-800 font-semibold text-xs">Date</th>
                <th className="text-left px-4 py-2 text-amber-800 font-semibold text-xs">22K Rate</th>
                <th className="text-left px-4 py-2 text-amber-800 font-semibold text-xs">24K Rate</th>
                <th className="text-left px-4 py-2 text-amber-800 font-semibold text-xs">Change</th>
                <th className="text-left px-4 py-2 text-amber-800 font-semibold text-xs">Trend</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {RATE_HISTORY.slice().reverse().map((r, i) => {
                const prev = RATE_HISTORY[RATE_HISTORY.length - 2 - i];
                const change = prev ? r.rate - prev.rate : 0;
                return (
                  <tr key={r.date} className="hover:bg-gray-50">
                    <td className="px-4 py-2.5 font-medium text-gray-700">{r.date}</td>
                    <td className="px-4 py-2.5 font-bold text-amber-600">₹{r.rate}/g</td>
                    <td className="px-4 py-2.5 text-gray-600">₹{Math.round(r.rate * 1.08)}/g</td>
                    <td className="px-4 py-2.5">
                      {change !== 0 && (
                        <span className={`inline-flex items-center gap-0.5 text-xs font-semibold px-2 py-0.5 rounded-full ${
                          change > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-600'
                        }`}>
                          {change > 0 ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
                          {change > 0 ? '+' : ''}{change}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {change > 0 ? '📈' : change < 0 ? '📉' : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
