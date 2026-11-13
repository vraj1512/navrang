import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { get } from '../utils/api';
import { ArrowLeft, Plus, List, Clock, CheckCircle, Truck, LayoutDashboard, ChevronRight } from 'lucide-react';

const PAGES = [
  { id: 'new',       label: 'New Order',  icon: Plus,            path: '/orders/new',                  primary: true },
  { id: 'all',       label: 'All Orders', icon: List,            path: '/orders' },
  { id: 'progress',  label: 'In Progress',icon: Clock,           path: '/orders?status=in_progress' },
  { id: 'ready',     label: 'Ready',      icon: CheckCircle,     path: '/orders?status=ready' },
  { id: 'delivered', label: 'Delivered',  icon: Truck,           path: '/orders?status=delivered' },
  { id: 'dashboard', label: 'Dashboard',  icon: LayoutDashboard, path: '/orders/dashboard' },
];

/**
 * Resolve which nav item is active based on current URL path + query params.
 * Mirrors BillingPipeline's `active` prop approach but derives it automatically
 * so callers don't need to pass anything extra.
 */
function resolveActive(pathname, search) {
  if (pathname === '/orders/new')       return 'new';
  if (pathname === '/orders/dashboard') return 'dashboard';
  if (pathname === '/orders') {
    const params = new URLSearchParams(search);
    const status = params.get('status');
    if (status === 'in_progress') return 'progress';
    if (status === 'ready')       return 'ready';
    if (status === 'delivered')   return 'delivered';
    return 'all';
  }
  return null;
}

/**
 * Format a rupee value compactly — same helper as BillingPipeline.
 */
function fmt(n) {
  if (!n && n !== 0) return '₹0';
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(1)}Cr`;
  if (n >= 100000)   return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000)     return `₹${(n / 1000).toFixed(1)}K`;
  return `₹${n}`;
}

/**
 * OrderPipeline — horizontal nav bar for the Order module.
 *
 * Props:
 *   active    {string}  — optional override for which page is highlighted.
 *                         If omitted the component auto-detects from the URL.
 *   collapsed {boolean} — hide the nav pills (keeps the stats + back button).
 *
 * Stats are fetched from GET /orders/dashboard/summary.
 * On 404 or any network error the stats silently show zeros — the UI never crashes.
 */
export default function OrderPipeline({ active: activeProp, collapsed = false }) {
  const navigate  = useNavigate();
  const location  = useLocation();

  const activeId  = activeProp ?? resolveActive(location.pathname, location.search);

  const [stats, setStats] = useState(null);

  useEffect(() => {
    let cancelled = false;

    const fetchStats = async () => {
      try {
        const r = await get('/orders/dashboard/summary');
        if (!cancelled) setStats(r.data || r);
      } catch {
        // Graceful degradation — show zeros, never crash
      }
    };

    fetchStats();
    const iv = setInterval(fetchStats, 60000);
    return () => { cancelled = true; clearInterval(iv); };
  }, []);

  // Badge counts driven by dashboard summary fields
  const badgeFor = (id) => {
    if (!stats) return null;
    if (id === 'progress')  return stats.in_progress  || null;
    if (id === 'ready')     return stats.ready         || null;
    if (id === 'all')       return stats.active_orders_count || null;
    return null;
  };

  return (
    <div className="bg-white border-b border-stone-100">
      {/* Top row: back button + live stats */}
      <div className="flex items-center justify-between px-4 py-2">
        <button
          onClick={() => navigate('/')}
          className="flex items-center gap-2 text-stone-500 dark:text-stone-400 hover:text-stone-700 dark:hover:text-stone-300 transition-colors"
        >
          <div className="w-7 h-7 rounded-lg bg-stone-100 flex items-center justify-center">
            <ArrowLeft size={14} />
          </div>
          <span className="text-xs font-medium hidden sm:inline">Dashboard</span>
        </button>

        {stats && (
          <div className="flex items-center gap-3">
            {/* In-progress pill */}
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]">
              <div className="w-1.5 h-1.5 rounded-full bg-[#B58A3A] animate-pulse" />
              <span className="text-[10px] font-semibold text-[#9C7530] dark:text-[#C89B4B]">
                {stats.in_progress ?? 0} in progress
              </span>
            </div>
            {/* Ready pill */}
            {(stats.ready ?? 0) > 0 && (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[hsl(var(--success)/0.08)]">
                <div className="w-1.5 h-1.5 rounded-full bg-[hsl(var(--success))]" />
                <span className="text-[10px] font-semibold text-[hsl(var(--success))]">
                  {stats.ready} ready
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Navigation pills — horizontal scroll on mobile */}
      {!collapsed && (
        <div className="flex items-center justify-center gap-1 px-3 pb-2 overflow-x-auto scrollbar-hide">
          {PAGES.map((p, i) => {
            const Icon    = p.icon;
            const isActive = p.id === activeId;
            const badge   = badgeFor(p.id);

            return (
              <React.Fragment key={p.id}>
                {i > 0 && <ChevronRight size={10} className="text-stone-300 flex-shrink-0" />}
                <button
                  onClick={() => navigate(p.path)}
                  className={[
                    'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors flex-shrink-0',
                    isActive
                      ? 'bg-[hsl(var(--success))] text-white shadow-sm shadow-card'
                      : p.primary
                        ? 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)] border border-[hsl(var(--success)/0.3)]'
                        : 'bg-stone-100 text-stone-600 dark:text-stone-300 hover:bg-stone-200',
                  ].join(' ')}
                >
                  <Icon size={13} />
                  {p.label}
                  {badge > 0 && (
                    <span
                      className={[
                        'text-[9px] font-bold px-1.5 rounded-full',
                        isActive
                          ? 'bg-white/25 text-white'
                          : p.id === 'progress'
                            ? 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#9C7530] dark:text-[#C89B4B]'
                            : 'bg-stone-200 text-stone-600 dark:text-stone-300',
                      ].join(' ')}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
