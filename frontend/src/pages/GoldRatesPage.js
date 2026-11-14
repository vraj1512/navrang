import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ChevronLeft, RefreshCw, TrendingDown, TrendingUp, Globe } from 'lucide-react';
import { toast } from 'sonner';
import { get, post, put } from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import AppLayout from '../components/AppLayout';
import RateProfilesCard from '../components/RateProfilesCard';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, Area, AreaChart } from 'recharts';

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

export const money = (value) => Number(value).toLocaleString('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export const RATE_CARDS = [
  { key: 'cash_10g', label: 'Cash 10g', detail: 'Radhika original', unit: '10g' },
  { key: 'gst_10g', label: 'GST 10g', detail: 'Radhika original', unit: '10g' },
  { key: 'rate_24k', label: '24K Cash', detail: 'Cash 10g divided by 10', unit: 'gram' },
  { key: 'rate_24k_gst', label: '24K GST', detail: 'GST 10g divided by 10', unit: 'gram' },
  { key: 'rate_22k', label: '916 / 22K Cash', detail: '24K Cash x 92%', unit: 'gram' },
  { key: 'rate_22k_gst', label: '916 / 22K GST', detail: '24K GST x 92%', unit: 'gram' },
  { key: 'rate_20k', label: '20K', detail: '24K Cash x 89%', unit: 'gram' },
];

export function formatRate(value, unit = 'gram') {
  const number = Number(value);
  return value == null || value === '' || !Number.isFinite(number) || number <= 0
    ? '—'
    : `₹${money(number)}${unit === 'gram' ? '/g' : ''}`;
}

function friendlyError(error, fallback) {
  return error?.sanitizedMessage || (
    typeof error?.response?.data?.detail === 'string'
      ? error.response.data.detail
      : fallback
  );
}

function formatUpdatedAt(value) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function TrendChart({ rates }) {
  if (!rates.length) return <div className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">No saved history yet</div>;
  const values = rates.map((entry) => Number(entry.rate_22k || 0));
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = max - min || 1;
  return (
    <div className="flex h-24 items-end gap-2">
      {rates.map((entry, index) => {
        const height = ((Number(entry.rate_22k || 0) - min) / range) * 68 + 24;
        return (
          <div key={entry.id || entry.rate_date || index} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <div className="w-full rounded-t bg-[#B58A3A]" style={{ height: `${height}%`, opacity: 0.35 + ((index + 1) / rates.length) * 0.65 }} />
            <span className="max-w-full truncate text-[10px] text-stone-500 dark:text-stone-400">
              {entry.rate_date ? new Date(`${entry.rate_date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : 'Today'}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// Helper to format numbers with proper locale
function formatNumber(value, options = {}) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return Number(value).toLocaleString('en-IN', options);
}

// OHLC Card Component
function OHLCCard({ label, value, color }) {
  return (
    <div className="rounded-lg border border-stone-100 bg-card px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">{label}</div>
      <div className={`text-lg font-bold tabular-nums ${color}`}>
        {value || '—'}
      </div>
    </div>
  );
}

// Market Item Display Component
function MarketItem({ label, value, unit, subtitle, highlight = false, netChange }) {
  const showChange = netChange != null && Number.isFinite(Number(netChange));
  const isPositive = showChange && Number(netChange) >= 0;
  
  return (
    <div className={`bg-white px-6 py-4 ${highlight ? 'border-l-4 border-[#D9C9A8] dark:border-[#4A3D2A]' : ''}`}>
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">{label}</div>
        {showChange && (
          <div className={`inline-flex items-center gap-1 text-xs font-semibold ${
            isPositive ? 'text-[hsl(var(--success))]' : 'text-destructive'
          }`}>
            {isPositive ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
            {isPositive ? '+' : ''}{formatNumber(netChange, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        )}
      </div>
      <div className={`text-2xl font-bold tabular-nums ${highlight ? 'text-[#7A591D] dark:text-[#C89B4B]' : 'text-stone-900 dark:text-stone-100'}`}>
        {value || '—'}
      </div>
      {subtitle && <div className="text-xs text-stone-500 dark:text-stone-400 mt-1">{subtitle}</div>}
    </div>
  );
}

// Radhika Live Market Section Component
function RadhikaLiveMarketSection({ radhikaData, history, onRangeChange, selectedRange, loadingHistory }) {
  if (!radhikaData) {
    return (
      <section className="mb-4 rounded-lg border border-[#E8E0D2] bg-card p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]">
            <Globe size={20} className="text-[#7A591D] dark:text-[#C89B4B]" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">Radhika Live Market</h2>
            <p className="text-xs text-stone-500 dark:text-stone-400">Real-time market feed · Updated continuously</p>
          </div>
        </div>
        <div className="py-8 text-center text-sm text-stone-500 dark:text-stone-400">No market data available</div>
      </section>
    );
  }

  const items = radhikaData.items || {};
  const lastUpdated = radhikaData.updated_at ? formatUpdatedAt(radhikaData.updated_at) : radhikaData.date;
  const isStale = radhikaData.stale === true;

  // Hero items
  const goldUSD = items['GOLD$'] || {};
  const usdInr = items['$'] || {};
  const silverChorsa = items['1k-98.2'] || {};
  const silver999 = items['1k999'] || {};

  // Prepare chart data from history
  const chartData = history.map(h => {
    const hItems = h.items || {};
    return {
      date: h.date,
      shortDate: new Date(h.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      goldUSD: hItems['GOLD$']?.ltp || hItems['Gold']?.ltp || null,
      usdInr: hItems['$']?.ltp || null,
    };
  }).filter(d => d.goldUSD !== null || d.usdInr !== null);

  const CustomTooltip = ({ active, payload }) => {
    if (!active || !payload || !payload.length) return null;
    const data = payload[0].payload;
    return (
      <div className="rounded-lg border border-[#E8E0D2] bg-card px-3 py-2 shadow-lg">
        <div className="text-xs font-semibold text-stone-900 dark:text-stone-100 mb-1">{data.date}</div>
        {payload.map((entry, idx) => (
          <div key={idx} className="text-xs text-stone-700 dark:text-stone-300">
            <span className="font-medium">{entry.name}:</span>{' '}
            {entry.dataKey === 'goldUSD' 
              ? `$${formatNumber(entry.value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
              : `₹${formatNumber(entry.value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            }
          </div>
        ))}
      </div>
    );
  };

  return (
    <section className="mb-4 rounded-lg border border-[#E8E0D2] bg-card overflow-hidden">
      {/* Header */}
      <div className="border-b border-[#E8E0D2] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-6 py-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-card shadow-sm">
              <Globe size={20} className="text-[#7A591D] dark:text-[#C89B4B]" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">Radhika Live Market</h2>
              <p className="text-xs text-stone-600 dark:text-stone-300">Real-time market feed · Updated continuously</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isStale && (
              <span className="text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-2 py-1 rounded">Stale</span>
            )}
            {lastUpdated && (
              <div className="text-xs text-stone-500 dark:text-stone-400">Updated {lastUpdated}</div>
            )}
          </div>
        </div>
      </div>

      {/* Hero Numbers - 4 key items */}
      <div className="border-b border-[#E8E0D2] bg-background px-6 py-5">
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* GOLD$ (USD/oz) - Hero #1 */}
          <div className="border-l-4 border-[#D9C9A8] dark:border-[#4A3D2A] pl-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">Gold Spot</div>
            <div className="text-3xl font-bold text-[#7A591D] dark:text-[#C89B4B] tabular-nums">
              ${goldUSD.ltp ? formatNumber(goldUSD.ltp, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
            </div>
            <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">USD per troy ounce</div>
            {goldUSD.net_change != null && (
              <div className={`inline-flex items-center gap-1 mt-2 text-sm font-semibold ${
                Number(goldUSD.net_change) >= 0 ? 'text-[hsl(var(--success))]' : 'text-destructive'
              }`}>
                {Number(goldUSD.net_change) >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                {Number(goldUSD.net_change) >= 0 ? '+' : ''}${formatNumber(goldUSD.net_change, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            )}
          </div>

          {/* $ (USD/INR) - Hero #2 */}
          <div className="border-l-4 border-[#D9C9A8] dark:border-[#4A3D2A] pl-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">USD / INR</div>
            <div className="text-3xl font-bold text-[#7A591D] dark:text-[#C89B4B] tabular-nums">
              ₹{usdInr.ltp ? formatNumber(usdInr.ltp, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
            </div>
            <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">Exchange rate</div>
            {usdInr.net_change != null && (
              <div className={`inline-flex items-center gap-1 mt-2 text-sm font-semibold ${
                Number(usdInr.net_change) >= 0 ? 'text-[hsl(var(--success))]' : 'text-destructive'
              }`}>
                {Number(usdInr.net_change) >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                {Number(usdInr.net_change) >= 0 ? '+' : ''}₹{formatNumber(usdInr.net_change, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            )}
          </div>

          {/* 1k-98.2 (Silver Chorsa) - Hero #3 */}
          <div className="border-l-4 border-[#D9C9A8] dark:border-[#4A3D2A] pl-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">Silver Chorsa</div>
            <div className="text-3xl font-bold text-[#7A591D] dark:text-[#C89B4B] tabular-nums">
              ₹{silverChorsa.ltp ? formatNumber(silverChorsa.ltp, { minimumFractionDigits: 0, maximumFractionDigits: 0 }) : '—'}
            </div>
            <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">INR per kg · 98.2% purity</div>
            {silverChorsa.net_change != null && (
              <div className={`inline-flex items-center gap-1 mt-2 text-sm font-semibold ${
                Number(silverChorsa.net_change) >= 0 ? 'text-[hsl(var(--success))]' : 'text-destructive'
              }`}>
                {Number(silverChorsa.net_change) >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                {Number(silverChorsa.net_change) >= 0 ? '+' : ''}₹{formatNumber(silverChorsa.net_change, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
              </div>
            )}
          </div>

          {/* 1k999 (999 Silver) - Hero #4 */}
          <div className="border-l-4 border-[#D9C9A8] dark:border-[#4A3D2A] pl-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">Silver 999</div>
            <div className="text-3xl font-bold text-[#7A591D] dark:text-[#C89B4B] tabular-nums">
              ₹{silver999.ltp ? formatNumber(silver999.ltp, { minimumFractionDigits: 0, maximumFractionDigits: 0 }) : '—'}
            </div>
            <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">INR per kg · 99.9% purity</div>
            {silver999.net_change != null && (
              <div className={`inline-flex items-center gap-1 mt-2 text-sm font-semibold ${
                Number(silver999.net_change) >= 0 ? 'text-[hsl(var(--success))]' : 'text-destructive'
              }`}>
                {Number(silver999.net_change) >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                {Number(silver999.net_change) >= 0 ? '+' : ''}₹{formatNumber(silver999.net_change, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
              </div>
            )}
          </div>
        </div>

        {/* OHLC Strip for Gold */}
        {goldUSD.ltp && (
          <div className="mt-6">
            <div className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-3">Gold Spot OHLC</div>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <OHLCCard label="Open" value={goldUSD.open ? `$${formatNumber(goldUSD.open, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null} color="text-stone-700 dark:text-stone-300" />
              <OHLCCard label="High" value={goldUSD.high ? `$${formatNumber(goldUSD.high, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null} color="text-[hsl(var(--success))]" />
              <OHLCCard label="Low" value={goldUSD.low ? `$${formatNumber(goldUSD.low, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null} color="text-destructive" />
              <OHLCCard label="Close" value={goldUSD.close ? `$${formatNumber(goldUSD.close, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null} color="text-[#7A591D] dark:text-[#C89B4B]" />
              <OHLCCard label="LTP" value={goldUSD.ltp ? `$${formatNumber(goldUSD.ltp, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null} color="text-[#7A591D] dark:text-[#C89B4B]" />
            </div>
          </div>
        )}
      </div>

      {/* Gold Items */}
      <div className="border-b border-[#E8E0D2]">
        <div className="bg-[#FAF8F3] px-6 py-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600 dark:text-stone-300">Gold</h3>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-px bg-[#E8E0D2]">
          {['10g', '92', '22c', '20c', '18c', '14c', '9c', 'GST', '(92)', '(22c)', '(20c)', '(18c)', '(14c)', '(9c)', 'Gold', 'GoldM'].map(key => {
            const item = items[key];
            if (!item || !item.ltp) return null;
            return (
              <MarketItem
                key={key}
                label={key}
                value={`₹${formatNumber(item.ltp, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                subtitle={`Buy: ${item.buy ? '₹' + formatNumber(item.buy, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'} · Sell: ${item.sell ? '₹' + formatNumber(item.sell, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}`}
                netChange={item.net_change}
              />
            );
          })}
        </div>
      </div>

      {/* Silver Items */}
      <div className="border-b border-[#E8E0D2]">
        <div className="bg-[#FAF8F3] px-6 py-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600 dark:text-stone-300">Silver</h3>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-px bg-[#E8E0D2]">
          {['SILVER$', '999GST', 'Silver', 'SilverM'].map(key => {
            const item = items[key];
            if (!item || !item.ltp) return null;
            return (
              <MarketItem
                key={key}
                label={key}
                value={key === 'SILVER$' ? `$${formatNumber(item.ltp, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `₹${formatNumber(item.ltp, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                subtitle={`Buy: ${item.buy ? (key === 'SILVER$' ? '$' : '₹') + formatNumber(item.buy, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'} · Sell: ${item.sell ? (key === 'SILVER$' ? '$' : '₹') + formatNumber(item.sell, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}`}
                netChange={item.net_change}
              />
            );
          })}
        </div>
      </div>

      {/* Indices */}
      <div className="border-b border-[#E8E0D2]">
        <div className="bg-[#FAF8F3] px-6 py-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600 dark:text-stone-300">Indices</h3>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-px bg-[#E8E0D2]">
          {['$-INDEX', 'SENSEX', 'NIFTY', 'BANKNIFTY', 'D-JONES', 'NASDAQ'].map(key => {
            const item = items[key];
            if (!item || !item.ltp) return null;
            return (
              <MarketItem
                key={key}
                label={key}
                value={formatNumber(item.ltp, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                netChange={item.net_change}
              />
            );
          })}
        </div>
      </div>

      {/* Commodities */}
      <div className="border-b border-[#E8E0D2]">
        <div className="bg-[#FAF8F3] px-6 py-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600 dark:text-stone-300">Commodities</h3>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-px bg-[#E8E0D2]">
          {['GNEW', 'GMINI', 'SNEW', 'SMINI', 'CR$', 'CrudeOil', 'C-OILNEW', 'Copper', 'COPPERNEW', 'Zinc', 'Lead', 'NaturalGas', 'Aluminium'].map(key => {
            const item = items[key];
            if (!item || !item.ltp) return null;
            return (
              <MarketItem
                key={key}
                label={key}
                value={key.includes('$') || key.includes('CR') ? `$${formatNumber(item.ltp, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `₹${formatNumber(item.ltp, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                netChange={item.net_change}
              />
            );
          })}
        </div>
      </div>

      {/* Charts Section */}
      {chartData.length > 0 && (
        <div className="border-t border-[#E8E0D2] px-6 py-5 bg-[#FAF8F3]">
          {/* Range Selector */}
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-stone-900 dark:text-stone-100">Price Trends</h3>
            <div className="inline-flex rounded-lg border border-[#E8E0D2] bg-card p-1">
              {[
                { label: '30D', value: 30 },
                { label: '90D', value: 90 },
                { label: '1Y', value: 365 },
              ].map(({ label, value }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onRangeChange(value)}
                  disabled={loadingHistory}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    selectedRange === value
                      ? 'bg-[#9C7530] text-white'
                      : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100'
                  } disabled:opacity-50`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Gold Price Chart */}
          {chartData.some(d => d.goldUSD !== null) && (
            <div className="mb-6">
              <div className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-3">Gold Spot (USD/oz)</div>
              <ResponsiveContainer width="100%" height={200}>
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="goldGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#B58A3A" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#B58A3A" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <XAxis 
                    dataKey="shortDate" 
                    tick={{ fontSize: 11, fill: '#9A8674' }}
                    stroke="#E7DCC6"
                    tickLine={false}
                  />
                  <YAxis 
                    tick={{ fontSize: 11, fill: '#9A8674' }}
                    stroke="#E7DCC6"
                    tickLine={false}
                    tickFormatter={(value) => `$${value.toLocaleString('en-US')}`}
                    domain={['dataMin - 50', 'dataMax + 50']}
                  />
                  <Tooltip content={<CustomTooltip />} />
                  <Area 
                    type="monotone" 
                    dataKey="goldUSD" 
                    stroke="#B58A3A" 
                    strokeWidth={2}
                    fill="url(#goldGradient)" 
                    name="Gold"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* USD/INR Chart */}
          {chartData.some(d => d.usdInr !== null) && (
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-3">USD/INR Exchange Rate</div>
              <ResponsiveContainer width="100%" height={160}>
                <LineChart data={chartData}>
                  <XAxis 
                    dataKey="shortDate" 
                    tick={{ fontSize: 11, fill: '#9A8674' }}
                    stroke="#E7DCC6"
                    tickLine={false}
                  />
                  <YAxis 
                    tick={{ fontSize: 11, fill: '#9A8674' }}
                    stroke="#E7DCC6"
                    tickLine={false}
                    tickFormatter={(value) => `₹${value.toFixed(0)}`}
                    domain={['dataMin - 1', 'dataMax + 1']}
                  />
                  <Tooltip content={<CustomTooltip />} />
                  <Line 
                    type="monotone" 
                    dataKey="usdInr" 
                    stroke="#5C0E1B" 
                    strokeWidth={2}
                    dot={false}
                    name="USD/INR"
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default function GoldRatesPage() {
  const navigate = useNavigate();
  const [savedRates, setSavedRates] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [syncError, setSyncError] = useState('');
  const [rateSource, setRateSource] = useState('cash');
  const [savingSource, setSavingSource] = useState(false);

  // Radhika market state
  const [radhikaData, setRadhikaData] = useState(null);
  const [radhikaHistory, setRadhikaHistory] = useState([]);
  const [radhikaRange, setRadhikaRange] = useState(365);
  const [loadingRadhika, setLoadingRadhika] = useState(true);
  const [loadingRadhikaHistory, setLoadingRadhikaHistory] = useState(false);

  const { user } = useAuth();

  const loadSaved = useCallback(async ({ showLoading = false } = {}) => {
    if (showLoading) setLoading(true);
    const [todayResult, historyResult, sourceResult] = await Promise.allSettled([
      get('/gold-rates/today'),
      get('/gold-rates/history?days=730'),
      get('/settings/pos-gold-rate-source'),
    ]);

    let nextError = '';
    if (todayResult.status === 'fulfilled') {
      setSavedRates(todayResult.value.data || todayResult.value);
    } else if (todayResult.reason?.response?.status === 404) {
      setSavedRates(null);
    } else {
      nextError = friendlyError(todayResult.reason, "Could not load today's gold rates.");
    }

    if (historyResult.status === 'fulfilled') {
      const data = historyResult.value.data || historyResult.value;
      setHistory(data.rates || []);
    } else {
      nextError = nextError || friendlyError(historyResult.reason, "Could not load gold rate history.");
    }
    if (sourceResult?.status === 'fulfilled') {
      const data = sourceResult.value.data || sourceResult.value;
      setRateSource(data.source === 'gst' ? 'gst' : 'cash');
    }
    setLoadError(nextError);
    setLoading(false);
  }, []);

  const loadRadhikaRates = useCallback(async () => {
    setLoadingRadhika(true);
    try {
      const [todayResult, historyResult] = await Promise.allSettled([
        get('/radhika/rates'),
        get(`/radhika/history?limit=${radhikaRange}`),
      ]);

      if (todayResult.status === 'fulfilled') {
        const data = todayResult.value.data || todayResult.value;
        setRadhikaData(data);
      } else if (todayResult.reason?.response?.status === 401) {
        console.warn('Radhika rates: authentication required');
        setRadhikaData(null);
      }

      if (historyResult.status === 'fulfilled') {
        const data = historyResult.value.data || historyResult.value;
        setRadhikaHistory(data.snapshots || []);
      }
    } catch (error) {
      console.warn('Radhika rates not available:', error);
    } finally {
      setLoadingRadhika(false);
    }
  }, [radhikaRange]);

  const handleRadhikaRangeChange = async (newRange) => {
    if (newRange === radhikaRange) return;
    setRadhikaRange(newRange);
    setLoadingRadhikaHistory(true);
    try {
      const result = await get(`/radhika/history?limit=${newRange}`);
      const data = result.data || result;
      setRadhikaHistory(data.snapshots || []);
    } catch (error) {
      console.warn('Failed to load Radhika history:', error);
    } finally {
      setLoadingRadhikaHistory(false);
    }
  };

  useEffect(() => {
    loadSaved({ showLoading: true });
    loadRadhikaRates();
    const intervalId = window.setInterval(() => {
      loadSaved();
      loadRadhikaRates();
    }, REFRESH_INTERVAL_MS);
    return () => window.clearInterval(intervalId);
  }, [loadSaved, loadRadhikaRates]);

  async function syncNow() {
    setSyncing(true);
    setSyncError('');
    try {
      const response = await post('/gold-rates/radhika/sync', {});
      const saved = response.data || response;
      setSavedRates(saved);
      await loadSaved();
      toast.success('Gold rates updated from Radhika');
    } catch (error) {
      const message = friendlyError(error, "Could not update rates from Radhika. Try again.");
      setSyncError(message);
      toast.error(message);
    } finally {
      setSyncing(false);
    }
  }

  async function saveRateSource(source) {
    setRateSource(source);
    setSavingSource(true);
    try {
      await put('/settings/pos-gold-rate-source?source=' + source);
      toast.success('POS rate source saved');
    } catch (error) {
      setRateSource(source === 'gst' ? 'cash' : 'gst');
      toast.error(friendlyError(error, "Could not save POS rate preference."));
    } finally {
      setSavingSource(false);
    }
  }

  const lastUpdated = formatUpdatedAt(
    savedRates?.last_updated || savedRates?.updated_at || savedRates?.created_at,
  );

  return (
    <AppLayout>
      <div className="min-h-screen bg-[#FAF8F3] pb-24 md:pb-8">
        <header className="border-b border-[#E8E0D2] bg-card">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 md:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button type="button" onClick={() => navigate(-1)} className="inline-flex h-10 w-10 flex-none items-center justify-center rounded-lg hover:bg-stone-100" aria-label="Go back">
                <ChevronLeft size={20} />
              </button>
              <div className="min-w-0">
                <h1 className="font-display truncate text-lg font-bold text-stone-900 dark:text-stone-100 md:text-xl">Gold Rate Manager</h1>
                <p className="truncate text-xs text-stone-500 dark:text-stone-400">Radhika Live · International Markets</p>
              </div>
            </div>
            <button type="button" onClick={syncNow} disabled={syncing} className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#9C7530] px-3 text-sm font-semibold text-white transition-colors hover:bg-[#8A6A2C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B58A3A] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
              <RefreshCw size={16} className={syncing ? 'animate-spin' : ''} />
              <span>{syncing ? 'Updating' : 'Update now'}</span>
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-4 md:px-8 md:py-6">
          {/* Radhika Live Market Section - NEW */}
          {!loadingRadhika && (
            <RadhikaLiveMarketSection 
              radhikaData={radhikaData}
              history={radhikaHistory}
              onRangeChange={handleRadhikaRangeChange}
              selectedRange={radhikaRange}
              loadingHistory={loadingRadhikaHistory}
            />
          )}

          {/* Shop Rates Section */}
          <section className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
            {RATE_CARDS.map((card) => (
              <div key={card.key} className="rounded-lg border border-[#E8E0D2] bg-card p-4">
                <div className="text-xs font-semibold uppercase text-stone-500 dark:text-stone-400">{card.label}</div>
                <div className="mt-2 whitespace-nowrap text-lg font-bold tabular-nums text-stone-900 dark:text-stone-100 md:text-xl">{loading ? 'Loading…' : formatRate(savedRates?.[card.key], card.unit)}</div>
                <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">{card.detail}</div>
              </div>
            ))}
          </section>

          {user?.role === 'admin' && (
            <section className="mb-4 border-y border-[#E8E0D2] bg-card px-4 py-3 sm:rounded-lg sm:border">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><div className="font-semibold text-stone-900 dark:text-stone-100">POS 22K rate source</div><div className="mt-1 text-xs text-stone-500 dark:text-stone-400">Choose the rate used for new POS items.</div></div>
                <div className="flex rounded-lg border border-[#E8E0D2] p-1" role="group" aria-label="POS 22K rate source">
                  <button type="button" disabled={savingSource} onClick={() => saveRateSource('cash')} className={rateSource === 'cash' ? 'rounded-md bg-[#9C7530] px-3 py-2 text-sm font-semibold text-white' : 'rounded-md px-3 py-2 text-sm font-semibold text-stone-600 dark:text-stone-300'}>22K Cash</button>
                  <button type="button" disabled={savingSource} onClick={() => saveRateSource('gst')} className={rateSource === 'gst' ? 'rounded-md bg-[#9C7530] px-3 py-2 text-sm font-semibold text-white' : 'rounded-md px-3 py-2 text-sm font-semibold text-stone-600 dark:text-stone-300'}>22K GST</button>
                </div>
              </div>
            </section>
          )}

          {user?.role === 'admin' && <RateProfilesCard />}

          <section className="mb-4 border-y border-[#E8E0D2] bg-card px-4 py-3 sm:rounded-lg sm:border">
            <div className="font-semibold text-stone-900 dark:text-stone-100">{savedRates ? "Today's rate is ready" : "No rate saved yet"}</div>
            <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">
              {lastUpdated ? `Last updated ${lastUpdated}` : "Use Update now to fetch today's Radhika rates."}
            </div>
            <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">Checks for new rates every 5 minutes.</div>
          </section>

          {(loadError || syncError) && (
            <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] px-3 py-3 text-sm text-destructive">
              <AlertCircle size={18} className="mt-0.5 flex-none" />
              <span>{syncError || loadError}</span>
            </div>
          )}

          <section className="mb-4 rounded-lg border border-[#E8E0D2] bg-card p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold text-stone-900 dark:text-stone-100">Two-year 916 history</h2>
              {savedRates?.change_from_yesterday != null && (
                <span className={`inline-flex items-center gap-1 text-xs font-semibold ${savedRates.change_from_yesterday >= 0 ? 'text-[hsl(var(--success))]' : 'text-destructive'}`}>
                  {savedRates.change_from_yesterday >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                  {savedRates.change_from_yesterday >= 0 ? '+' : ''}₹{money(savedRates.change_from_yesterday)}
                </span>
              )}
            </div>
            <TrendChart rates={history} />
          </section>

          <section className="overflow-hidden rounded-lg border border-[#E8E0D2] bg-card">
            <div className="border-b border-stone-100 px-4 py-3 font-bold text-stone-900 dark:text-stone-100">Saved rates</div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[650px] text-sm">
                <thead className="bg-[#FAF8F3] text-left text-xs uppercase text-stone-500 dark:text-stone-400">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">24K Cash</th>
                    <th className="px-4 py-3">24K GST</th>
                    <th className="px-4 py-3">22K Cash</th>
                    <th className="px-4 py-3">22K GST</th>
                    <th className="px-4 py-3">20K</th>
                    <th className="px-4 py-3">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {history.slice().reverse().map((entry) => (
                    <tr key={entry.id || entry.rate_date}>
                      <td className="px-4 py-3 font-medium text-stone-800 dark:text-stone-100">{entry.rate_date}</td>
                      <td className="px-4 py-3">₹{money(entry.rate_24k)}</td>
                      <td className="px-4 py-3">{entry.rate_24k_gst ? `₹${money(entry.rate_24k_gst)}` : '—'}</td>
                      <td className="px-4 py-3 font-semibold text-[#7A591D] dark:text-[#C89B4B]">₹{money(entry.rate_22k)}</td>
                      <td className="px-4 py-3 font-semibold text-[hsl(var(--success))]">{entry.rate_22k_gst ? `₹${money(entry.rate_22k_gst)}` : '—'}</td>
                      <td className="px-4 py-3">{entry.rate_20k ? `₹${money(entry.rate_20k)}` : '—'}</td>
                      <td className="px-4 py-3 text-stone-500 dark:text-stone-400">{entry.source === 'radhika_api' ? 'Radhika' : 'Manual'}</td>
                    </tr>
                  ))}
                  {!history.length && !loading && <tr><td colSpan="7" className="px-4 py-8 text-center text-stone-500 dark:text-stone-400">No saved rates</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </main>
      </div>
    </AppLayout>
  );
}
