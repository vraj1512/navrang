import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { useSecondFirm } from '../../contexts/SecondFirmContext';
import { ArrowLeft } from 'lucide-react';

/**
 * BillingPipeline — slim header for billing pages.
 *
 * Previously had a 6-tab row (POS / Invoices / Pending / Udhar / Advance / Reconcile)
 * that duplicated sidebar links. Removed because:
 * - Sidebar has the same items in the Billing submenu
 * - Mobile users can use the bottom nav for quick access
 * - "Reconcile" / Gold Purchase moved into the Inventory submenu in the sidebar
 *
 * Now just shows: back-to-dashboard button + live today-stats badge.
 * Accepts `active` and `collapsed` props for backward compatibility (ignored).
 */
export default function BillingPipeline() {
  const navigate = useNavigate();
  const { currentFirmId } = useSecondFirm();
  const [stats, setStats] = useState(null);

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const r = await get('/billing/today-stats', { params: { firm_id: currentFirmId } });
        setStats(r.data || r);
      } catch {}
    };
    fetchStats();
    const iv = setInterval(fetchStats, 60000);
    return () => clearInterval(iv);
  }, [currentFirmId]); // eslint-disable-line

  const fmt = n => {
    if (!n) return '₹0';
    if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
    if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
    return `₹${n}`;
  };

  return (
    <div className="bg-white border-b border-stone-100">
      <div className="flex items-center justify-between px-4 py-2 gap-2">
        <button
          onClick={() => navigate('/')}
          className="flex items-center gap-2 text-stone-500 dark:text-stone-400 hover:text-stone-700 dark:hover:text-stone-300 transition-colors touch-manipulation active:scale-[0.97] min-h-[44px]"
          aria-label="Back to dashboard"
        >
          <div className="w-10 h-10 rounded-lg bg-stone-100 flex items-center justify-center">
            <ArrowLeft size={14} />
          </div>
          <span className="text-xs font-medium hidden sm:inline">Dashboard</span>
        </button>
        {stats && (
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[hsl(var(--success)/0.08)]">
            <div className="w-1.5 h-1.5 rounded-full bg-[hsl(var(--success))] animate-pulse" />
            <span className="text-[10px] sm:text-xs font-semibold text-[hsl(var(--success))] whitespace-nowrap">
              Today: {stats.today_count} bill{stats.today_count !== 1 ? 's' : ''} · {fmt(stats.today_amount)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
