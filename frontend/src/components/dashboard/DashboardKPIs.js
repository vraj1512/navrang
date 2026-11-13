import React, { useState, useEffect } from 'react';
import { IndianRupee, FileText, Clock, Coins, TrendingUp } from 'lucide-react';
import { get } from '../../utils/api';

/**
 * DashboardKPIs – Today's key metrics strip for the admin dashboard.
 * Design ref: SMydA.png (Dashboard top row stat cards)
 * Fetches summary from /dashboard/kpis and renders 4 StatCard-style tiles.
 */
const DashboardKPIs = () => {
  const [kpis, setKpis] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchKPIs = async () => {
      try {
        // Try the dashboard summary endpoint – fallback gracefully if not available
        const res = await get('/orders/dashboard/summary');
        setKpis(res.data || res);
      } catch {
        // Silently fail – KPIs are enhancement-only
        setKpis(null);
      } finally {
        setLoading(false);
      }
    };
    fetchKPIs();
  }, []);

  const fmtINR = (n) =>
    n == null
      ? '—'
      : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 });

  const tiles = [
    {
      label: "Today's Sales",
      value: kpis ? `₹${fmtINR(kpis.today_sales ?? kpis.totalSalesToday)}` : '—',
      icon: IndianRupee,
      iconBg: 'bg-[hsl(var(--success)/0.08)]',
      iconClr: 'text-[hsl(var(--success))]',
      trend: kpis?.sales_growth,
    },
    {
      label: 'Invoices Today',
      value: kpis?.invoice_count_today ?? kpis?.invoicesToday ?? '—',
      icon: FileText,
      iconBg: 'bg-[#F1ECE3] dark:bg-[#2A231D]',
      iconClr: 'text-[#5C4A3F] dark:text-[#CBBBA9]',
    },
    {
      label: 'GST Pending',
      value: kpis?.pending_gst ?? kpis?.pendingGST ?? '—',
      icon: Clock,
      iconBg: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]',
      iconClr: 'text-[#7A591D] dark:text-[#C89B4B]',
    },
    {
      label: 'Gold Rate (22K)',
      value: kpis?.gold_rate_22k ? `₹${fmtINR(kpis.gold_rate_22k)}/g` : '—',
      icon: Coins,
      iconBg: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]',
      iconClr: 'text-[#7A591D] dark:text-[#C89B4B]',
      amber: true,
    },
  ];

  if (!loading && !kpis) return null; // Don't show skeleton forever if endpoint missing

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6 m-stagger">
      {tiles.map((tile) => (
        <div
          key={tile.label}
          className="bg-white rounded-[14px] border border-stone-100 p-4 sm:p-5 shadow-[0_1px_3px_0_rgba(0,0,0,0.07)] flex flex-col gap-2"
        >
          {/* Header */}
          <div className="flex items-center justify-between">
            <span className="text-xs sm:text-sm font-medium text-stone-500 dark:text-stone-400">{tile.label}</span>
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${tile.iconBg}`}>
              {tile.icon && <tile.icon className={`w-4 h-4 sm:w-5 sm:h-5 ${tile.iconClr}`} />}
            </div>
          </div>
          {/* Value */}
          <div className={`text-xl sm:text-2xl font-bold tracking-tight ${tile.amber ? 'text-[#7A591D] dark:text-[#C89B4B]' : 'text-stone-900 dark:text-stone-100'}`}>
            {loading ? (
              <div className="h-7 w-24 bg-stone-100 rounded animate-pulse" />
            ) : (
              tile.value
            )}
          </div>
          {/* Trend */}
          {tile.trend != null && !loading && (
            <div className={`flex items-center gap-1 text-xs font-medium ${tile.trend >= 0 ? 'text-[hsl(var(--success))]' : 'text-destructive'}`}>
              <TrendingUp className="w-3.5 h-3.5" />
              {Math.abs(tile.trend)}% vs yesterday
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export default DashboardKPIs;
