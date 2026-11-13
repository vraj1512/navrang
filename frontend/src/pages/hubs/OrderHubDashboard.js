import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get } from '../../utils/api';
import { useSecondFirm } from '../../contexts/SecondFirmContext';
import { Card } from '../../components/ui/card';
import AppLayout from '../../components/AppLayout';
import {
  Package,
  Clock,
  CheckCircle,
  PlusCircle,
  Mic,
  Camera,
  ShoppingBag,
  LayoutDashboard,
  Users,
  AlertCircle,
  RefreshCw,
  ChevronRight
} from 'lucide-react';

/**
 * Order Hub Dashboard — high-level overview entry point
 * Matches Admin/Finance hub quality standard
 */
const OrderHubDashboard = () => {
  const navigate = useNavigate();
  const { currentFirmId } = useSecondFirm();

  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState({
    total: 0,
    today: 0,
    in_progress: 0,
    ready: 0,
    pending: 0,
    overdue: 0,
    due_today: 0
  });
  const [karigarList, setKarigarList] = useState([]);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    const [metricsRes, summaryRes, karigarRes] = await Promise.all([
      get('/analytics/order-metrics', { params: { firm_id: currentFirmId } }).catch(() => ({ data: null })),
      get('/orders/dashboard/summary', { params: { firm_id: currentFirmId } }).catch(() => ({ data: null })),
      get('/orders/dashboard/by-karigar', { params: { firm_id: currentFirmId } }).catch(() => ({ data: null }))
    ]);

    // Merge analytics + summary for richer data
    const m = metricsRes.data || {};
    const s = summaryRes.data || {};

    setMetrics({
      total: m.total || s.total_orders || 0,
      today: m.today || 0,
      in_progress: m.in_progress || s.in_progress || 0,
      ready: s.ready || 0,
      pending: m.pending || s.booked || 0,
      overdue: s.overdue || 0,
      due_today: s.due_this_week || 0  // best proxy from summary
    });

    if (Array.isArray(karigarRes.data)) {
      setKarigarList(karigarRes.data.slice(0, 3));
    }

    if (isRefresh) {
      setRefreshing(false);
      toast.success('Refreshed');
    } else {
      setLoading(false);
    }
  };

  const handleRefresh = () => fetchData(true);

  // ── KPI data ──────────────────────────────────────────────────────────────
  const kpiCards = [
    {
      label: 'Total Orders',
      value: metrics.total,
      color: 'text-[#5C4A3F] dark:text-[#CBBBA9]',
      bg: 'bg-[#F1ECE3] dark:bg-muted',
      icon: ShoppingBag,
      iconColor: 'text-[#5C4A3F] dark:text-[#CBBBA9]'
    },
    {
      label: 'Today Booked',
      value: metrics.today,
      color: 'text-[#5C4A3F] dark:text-[#CBBBA9]',
      bg: 'bg-[#F1ECE3] dark:bg-muted',
      icon: PlusCircle,
      iconColor: 'text-[#5C4A3F] dark:text-[#CBBBA9]'
    },
    {
      label: 'In Progress',
      value: metrics.in_progress,
      color: 'text-[#7A591D] dark:text-[#C89B4B]',
      bg: 'bg-[#E9D9B4]/40 dark:bg-amber-900/20',
      icon: Clock,
      iconColor: 'text-[#7A591D] dark:text-[#C89B4B]'
    },
    {
      label: 'Ready for Pickup',
      value: metrics.ready,
      color: 'text-[hsl(var(--success))]',
      bg: 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)]',
      icon: CheckCircle,
      iconColor: 'text-[hsl(var(--success))]',
      highlight: metrics.ready > 0
    }
  ];

  // ── Quick actions ─────────────────────────────────────────────────────────
  const quickActions = [
    {
      label: 'New Order',
      icon: PlusCircle,
      route: '/orders/new',
      color: 'bg-[hsl(var(--success))]',
      desc: 'Create an order',
      primary: true
    },
    {
      label: 'Voice Entry',
      icon: Mic,
      route: '/orders/voice',
      color: 'bg-[#F1ECE3] dark:bg-[#2A231D]',
      desc: 'AI-powered'
    },
    {
      label: 'Scan Order',
      icon: Camera,
      route: '/orders/scan',
      color: 'bg-[#F1ECE3] dark:bg-[#2A231D]',
      desc: 'OCR scan'
    },
    {
      label: 'All Orders',
      icon: Package,
      route: '/orders',
      color: 'bg-[#F1ECE3] dark:bg-[#2A231D]',
      desc: 'View list'
    },
    {
      label: 'Order Dashboard',
      icon: LayoutDashboard,
      route: '/orders/dashboard',
      color: 'bg-stone-600',
      desc: 'Analytics'
    },
    {
      label: 'Karigar View',
      icon: Users,
      route: '/orders/karigar',
      color: 'bg-[#B58A3A]',
      desc: "Artisan's view"
    }
  ];

  // ── Skeleton loader ────────────────────────────────────────────────────────
  const Skeleton = ({ className = '' }) => (
    <div className={`animate-pulse bg-stone-200 dark:bg-stone-700 rounded-lg ${className}`} />
  );

  // ── Alert bar visibility ───────────────────────────────────────────────────
  const showAlert = !loading && (metrics.overdue > 0 || metrics.ready > 0);

  return (
    <AppLayout>
    <div className="min-h-screen bg-muted">

      {/* ── Header ── */}
      <div className="bg-card border-b border-border sticky top-0 z-50">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <button
              onClick={() => navigate('/')}
              className="flex items-center gap-2 text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors text-sm font-medium"
            >
              <span className="hidden sm:inline">Back to Dashboard</span>
            </button>

            <div className="flex-1 text-center">
              <h1 className="text-xl sm:text-2xl font-bold text-stone-900 dark:text-white flex items-center justify-center gap-2">
                <Package className="w-6 h-6 sm:w-7 sm:h-7 text-[#5C4A3F] dark:text-[#CBBBA9]" />
                Order Hub
              </h1>
              <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 mt-0.5">
                {loading ? 'Loading...' : `${metrics.in_progress} in production · ${metrics.ready} ready`}
              </p>
            </div>

            <button
              onClick={handleRefresh}
              disabled={refreshing}
              className="p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors"
              title="Refresh"
              aria-label="Refresh order hub data"
            >
              <RefreshCw className={`w-5 h-5 text-stone-500 dark:text-stone-400 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 space-y-6">

        {/* ── Urgency alert bar ── */}
        {showAlert && (
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 bg-[#E9D9B4]/40 dark:bg-amber-900/20 border border-[#D9C9A8] dark:border-amber-800 rounded-xl">
            <AlertCircle className="w-5 h-5 text-[#7A591D] dark:text-[#C89B4B] flex-shrink-0" />
            <div className="flex flex-wrap gap-4 flex-1">
              {metrics.overdue > 0 && (
                <button
                  onClick={() => navigate('/orders?status=in_progress')}
                  className="text-sm font-semibold text-[#7A591D] dark:text-[#C89B4B] hover:underline"
                >
                  {metrics.overdue} order{metrics.overdue !== 1 ? 's' : ''} overdue
                </button>
              )}
              {metrics.ready > 0 && (
                <button
                  onClick={() => navigate('/orders?status=ready')}
                  className="text-sm font-semibold text-[hsl(var(--success))] hover:underline"
                >
                  {metrics.ready} ready for pickup
                </button>
              )}
            </div>
            <ChevronRight className="w-4 h-4 text-[#7A591D] dark:text-[#C89B4B] flex-shrink-0 hidden sm:block" />
          </div>
        )}

        {/* ── KPI grid ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {kpiCards.map((kpi) => (
            <Card
              key={kpi.label}
              className={`p-4 sm:p-6 hover:shadow-lg transition-colors cursor-default ${
                kpi.highlight
                  ? 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] ring-1 ring-green-300 dark:ring-green-700'
                  : 'bg-card'
              }`}
            >
              <div className="flex items-start justify-between mb-3">
                <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 uppercase font-medium leading-tight">
                  {kpi.label}
                </p>
                <div className={`w-8 h-8 rounded-lg ${kpi.bg} flex items-center justify-center flex-shrink-0`}>
                  <kpi.icon className={`w-4 h-4 ${kpi.iconColor}`} />
                </div>
              </div>
              {loading ? (
                <Skeleton className="h-8 w-16 mt-1" />
              ) : (
                <p className={`text-2xl sm:text-3xl font-bold ${kpi.color}`}>{kpi.value}</p>
              )}
            </Card>
          ))}
        </div>

        {/* ── Quick actions ── */}
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
            <Package className="w-5 h-5 text-[#5C4A3F] dark:text-[#CBBBA9]" />
            Quick Actions
          </h2>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
            {quickActions.map((action) => (
              <button
                key={action.label}
                onClick={() => navigate(action.route)}
                className={`group flex flex-col items-center justify-center p-4 sm:p-5 rounded-xl shadow-sm border active:scale-[0.97] transition-colors ${
                  action.primary
                    ? 'bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] border-[hsl(var(--success)/0.3)] text-white shadow-card dark:shadow-card hover:shadow-md'
                    : 'bg-white dark:bg-stone-800 border-stone-200 dark:border-stone-700 hover:shadow-lg hover:border-border dark:hover:border-border'
                }`}
              >
                <div className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center mb-2 transition-transform ${
                  action.primary ? 'bg-white/20' : action.color
                }`}>
                  <action.icon className={`w-5 h-5 sm:w-6 sm:h-6 ${action.primary ? 'text-white' : 'text-white'}`} />
                </div>
                <span className={`text-sm font-semibold text-center leading-tight ${
                  action.primary ? 'text-white' : 'text-stone-900 dark:text-white'
                }`}>
                  {action.label}
                </span>
                <span className={`text-xs text-center mt-0.5 hidden sm:block ${
                  action.primary ? 'text-[hsl(var(--success))]' : 'text-stone-500 dark:text-stone-400'
                }`}>
                  {action.desc}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* ── Mini Karigar Workload ── */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg sm:text-xl font-bold text-stone-900 dark:text-white flex items-center gap-2">
              <Users className="w-5 h-5 text-[#7A591D] dark:text-[#C89B4B]" />
              Karigar Workload
            </h2>
            <button
              onClick={() => navigate('/orders/karigar')}
              className="text-sm text-[#5C4A3F] dark:text-[#CBBBA9] font-medium hover:underline"
            >
              Full View →
            </button>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Card key={i} className="bg-card p-4">
                  <Skeleton className="h-5 w-1/3 mb-2" />
                  <Skeleton className="h-3 w-full" />
                </Card>
              ))}
            </div>
          ) : karigarList.length === 0 ? (
            <Card className="bg-card p-6 sm:p-8 text-center">
              <p className="text-stone-500 dark:text-stone-400 text-sm">No active karigar assignments</p>
            </Card>
          ) : (
            <div className="space-y-3">
              {karigarList.map((k, idx) => {
                const name = k.karigar_name || 'Unassigned';
                const count = k.items_count || 0;
                // Overdue items = items where delivery_date is in the past
                const today = new Date().toISOString().slice(0, 10);
                const overdueCount = (k.items || []).filter(
                  (item) => item.delivery_date && item.delivery_date.slice(0, 10) < today
                ).length;
                const maxCount = karigarList[0]?.items_count || 1;
                const pct = Math.round((count / maxCount) * 100);

                return (
                  <Card
                    key={k.karigar_id || idx}
                    className="bg-card p-4 hover:shadow-md transition-shadow"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-[#E9D9B4]/40 dark:bg-amber-900/30 flex items-center justify-center flex-shrink-0">
                          <span className="text-[#7A591D] dark:text-[#C89B4B] font-bold text-xs">
                            {name.charAt(0).toUpperCase()}
                          </span>
                        </div>
                        <span className="font-semibold text-stone-900 dark:text-white text-sm truncate">{name}</span>
                      </div>
                      <div className="flex items-center gap-3 flex-shrink-0 ml-2">
                        <span className="text-xs text-stone-600 dark:text-stone-400 font-medium">
                          {count} item{count !== 1 ? 's' : ''}
                        </span>
                        {overdueCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] text-destructive text-xs font-bold">
                            {overdueCount} overdue
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="h-2 bg-stone-100 dark:bg-stone-700 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-colors ${
                          overdueCount > 0 ? 'bg-destructive' : 'bg-[#B58A3A]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  </AppLayout>
  );
};

export default OrderHubDashboard;
