import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useSecondFirm } from '../../contexts/SecondFirmContext';
import { toast } from 'sonner';
import PullToRefresh from 'react-simple-pull-to-refresh';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { get } from '../../utils/api';
import PaymentsToday from '../../features/orders/PaymentsToday';
import {
  Package,
  AlertCircle,
  Mic,
  Camera,
  PenTool,
  CheckCircle2,
  Search,
  ShoppingBag,
  Gem,
  ArrowLeft,
  Clock,
  Users,
  TrendingUp,
  AlertTriangle,
  CalendarCheck
} from 'lucide-react';

/**
 * Order Analytics Dashboard — in-depth view with karigar workload,
 * purity breakdown, due-today section, and today's snapshot strip.
 */
const OrderDashboard = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { currentFirmId } = useSecondFirm();

  // ── State ──────────────────────────────────────────────────────────────────
  const [summary, setSummary] = useState(null);
  const [ordersDueSoon, setOrdersDueSoon] = useState([]);
  const [karigarData, setKarigarData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    fetchAllData();
  }, [currentFirmId]); // eslint-disable-line

  // ── Fetch all data in parallel ─────────────────────────────────────────────
  const fetchAllData = async () => {
    setLoading(true);
    try {
      const [summaryRes, dueSoonRes, karigarRes] = await Promise.all([
        get(`/orders/dashboard/summary?firm_id=${currentFirmId}`).catch(() => ({ data: null })),
        get(`/orders/dashboard/due-soon?days=14&limit=50&firm_id=${currentFirmId}`).catch(() => ({ data: null })),
        get(`/orders/dashboard/by-karigar?firm_id=${currentFirmId}`).catch(() => ({ data: null }))
      ]);

      setSummary(summaryRes.data || null);
      setOrdersDueSoon(dueSoonRes.data?.orders || []);
      setKarigarData(Array.isArray(karigarRes.data) ? karigarRes.data.slice(0, 5) : []);
    } catch (err) {
      console.error('OrderDashboard fetch error:', err);
      toast.error('Could not load dashboard data');
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    await fetchAllData();
    toast.success('Dashboard refreshed!');
    return Promise.resolve();
  };

  const handleSearchOrder = () => {
    if (searchQuery.trim()) {
      navigate(`/orders?search=${encodeURIComponent(searchQuery)}`);
    }
  };

  // ── Helpers ────────────────────────────────────────────────────────────────
  const getStatusColor = (status) => {
    const colors = {
      booked: 'bg-[#F1ECE3] text-[#5C4A3F] dark:bg-muted dark:text-[#A08D7B]',
      in_progress: 'bg-[#E9D9B4]/40 text-[#7A591D] dark:bg-[#3A2F1D] dark:text-[#C89B4B]',
      ready: 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] dark:bg-[hsl(var(--success)/0.1)] dark:text-[hsl(var(--success))]',
      delivered: 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300',
      on_hold: 'bg-[#E9D9B4]/40 text-[#7A591D] dark:bg-[#3A2F1D] dark:text-[#C89B4B]',
      cancelled: 'bg-[hsl(var(--destructive)/0.08)] text-destructive dark:bg-[hsl(var(--destructive)/0.1)] dark:text-destructive'
    };
    return colors[status] || 'bg-stone-100 text-stone-700 dark:text-stone-300';
  };

  const getStatusLabel = (status) => {
    const labels = {
      booked: 'Booked',
      in_progress: 'Production',
      ready: 'Ready',
      delivered: 'Delivered',
      on_hold: 'On Hold',
      cancelled: 'Cancelled'
    };
    return labels[status] || status;
  };

  const formatCurrency = (amount) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(amount || 0);

  const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }).format(new Date(dateString));
  };

  // ── Derived data ───────────────────────────────────────────────────────────
  const todayStr = new Date().toISOString().slice(0, 10);

  const dueToday = ordersDueSoon.filter(
    (o) => o.expected_delivery_date?.slice(0, 10) === todayStr
  );

  const overdueOrders = ordersDueSoon.filter((o) => o.is_overdue);
  const upcomingOrders = ordersDueSoon.filter((o) => !o.is_overdue && !dueToday.includes(o));

  // Purity breakdown from summary (inventory data from active orders)
  const purityRows = summary
    ? [
        { label: '22K', weight: summary.inventory_22k },
        { label: '18K', weight: summary.inventory_18k },
        { label: '24K', weight: summary.inventory_24k },
        { label: '20K', weight: summary.inventory_20k }
      ].filter((r) => r.weight > 0)
    : [];

  // ── Quick actions ──────────────────────────────────────────────────────────
  const quickActions = [
    {
      title: 'New Order',
      description: 'Manual entry',
      icon: PenTool,
      path: '/orders/new',
      gradient: ' ',
      bgLight: 'bg-[#F1ECE3] dark:bg-muted'
    },
    {
      title: 'Voice Order',
      description: 'AI-powered',
      icon: Mic,
      path: '/orders/voice',
      gradient: ' ',
      bgLight: 'bg-[#F1ECE3] dark:bg-muted',
      badge: 'AI'
    },
    {
      title: 'Scan Order',
      description: 'OCR scan',
      icon: Camera,
      path: '/orders/scan',
      gradient: ' ',
      bgLight: 'bg-[#F1ECE3] dark:bg-muted',
      badge: 'AI'
    },
    {
      title: 'All Orders',
      description: 'View list',
      icon: ShoppingBag,
      path: '/orders',
      gradient: ' ',
      bgLight: 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)]'
    }
  ];

  // ── Skeleton ───────────────────────────────────────────────────────────────
  const Skeleton = ({ className = '' }) => (
    <div className={`animate-pulse bg-stone-200 dark:bg-stone-700 rounded-lg ${className}`} />
  );

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-stone-900">

      {/* ── Header ── */}
      <div className="bg-white dark:bg-stone-800 border-b border-stone-200 dark:border-stone-700 shadow-sm sticky top-0 z-40">
        <div className="px-4 py-4">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/')}
              className="hover:bg-stone-100 dark:hover:bg-stone-700"
              title="Back to Dashboard"
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-[hsl(var(--success))] rounded-lg flex items-center justify-center flex-shrink-0">
                <Gem className="h-6 w-6 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-stone-900 dark:text-white">Order Analytics</h1>
                <p className="text-sm text-stone-500 dark:text-stone-400">
                  {loading ? 'Loading...' : `${summary?.total_orders || 0} total orders`}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <PullToRefresh onRefresh={handleRefresh} pullingContent="">
        <div className="px-4 py-6 max-w-7xl mx-auto space-y-6">

          {/* ── Today's payments + receipt/order lookup ── */}
          <PaymentsToday firmId={currentFirmId} />

          {/* ── Today's snapshot strip ── */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              {
                label: 'Booked Today',
                value: loading ? null : (summary?.booked ?? 0),
                icon: ShoppingBag,
                color: 'text-[#5C4A3F] dark:text-[#CBBBA9]',
                bg: 'bg-[#F1ECE3] dark:bg-muted'
              },
              {
                label: 'In Progress',
                value: loading ? null : (summary?.in_progress ?? 0),
                icon: Clock,
                color: 'text-[#7A591D] dark:text-[#C89B4B]',
                bg: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]'
              },
              {
                label: 'Ready',
                value: loading ? null : (summary?.ready ?? 0),
                icon: CheckCircle2,
                color: 'text-[hsl(var(--success))]',
                bg: 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)]'
              },
              {
                label: 'Delivered',
                value: loading ? null : (summary?.delivered ?? 0),
                icon: CalendarCheck,
                color: 'text-[#5C4A3F] dark:text-[#CBBBA9]',
                bg: 'bg-[#F1ECE3] dark:bg-muted'
              }
            ].map((snap) => (
              <Card
                key={snap.label}
                className="p-4 bg-white dark:bg-stone-800 border-2 flex items-center gap-3"
              >
                <div className={`w-10 h-10 rounded-lg ${snap.bg} flex items-center justify-center flex-shrink-0`}>
                  <snap.icon className={`h-5 w-5 ${snap.color}`} />
                </div>
                <div className="min-w-0">
                  {snap.value === null ? (
                    <Skeleton className="h-6 w-10 mb-1" />
                  ) : (
                    <p className={`text-xl font-bold ${snap.color}`}>{snap.value}</p>
                  )}
                  <p className="text-xs text-stone-500 dark:text-stone-400 truncate">{snap.label}</p>
                </div>
              </Card>
            ))}
          </div>

          {/* ── Urgency alerts ── */}
          {!loading && (summary?.overdue > 0 || dueToday.length > 0) && (
            <div className="flex flex-wrap items-center gap-3 px-4 py-3 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#6B5836] rounded-xl">
              <AlertCircle className="w-5 h-5 text-[#7A591D] dark:text-[#C89B4B] flex-shrink-0" />
              <div className="flex flex-wrap gap-4">
                {summary?.overdue > 0 && (
                  <button
                    onClick={() => navigate('/orders?status=in_progress')}
                    className="text-sm font-semibold text-[#7A591D] dark:text-[#C89B4B] hover:underline"
                  >
                    {summary.overdue} order{summary.overdue !== 1 ? 's' : ''} overdue
                  </button>
                )}
                {dueToday.length > 0 && (
                  <span className="text-sm font-semibold text-[#7A591D] dark:text-[#C89B4B]">
                    {dueToday.length} due today
                  </span>
                )}
              </div>
            </div>
          )}

          {/* ── Search ── */}
          <Card className="p-4 border-2">
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-stone-500 dark:text-stone-400" />
                <Input
                  type="text"
                  placeholder="Search Order ID, Customer, or Mobile..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && handleSearchOrder()}
                  className="pl-10 bg-stone-50 dark:bg-stone-800 border-stone-200 dark:border-stone-700"
                />
              </div>
              <Button
                onClick={handleSearchOrder}
                className="bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white"
              >
                Search
              </Button>
            </div>
          </Card>

          {/* ── Metrics Grid ── */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="p-4 bg-white dark:bg-stone-800 border-2">
              <div className="w-10 h-10 bg-[#F1ECE3] dark:bg-muted rounded-lg flex items-center justify-center mb-3">
                <ShoppingBag className="h-5 w-5 text-[#5C4A3F] dark:text-[#CBBBA9]" />
              </div>
              {loading ? <Skeleton className="h-8 w-16 mb-1" /> : (
                <p className="text-2xl font-bold text-stone-900 dark:text-white">{summary?.total_orders || 0}</p>
              )}
              <p className="text-sm text-stone-500 dark:text-stone-400">Total Orders</p>
            </Card>

            <Card className="p-4 bg-[hsl(var(--success))] border-0">
              <div className="w-10 h-10 bg-white/15 rounded-lg flex items-center justify-center mb-3">
                <Gem className="h-5 w-5 text-white" />
              </div>
              {loading ? <Skeleton className="h-8 w-20 mb-1 bg-white/30" /> : (
                <p className="text-2xl font-bold text-white">{(summary?.inventory_weight || 0).toFixed(1)}g</p>
              )}
              <p className="text-sm text-[hsl(var(--success))]">Gold in Production</p>
            </Card>

            <Card className="p-4 bg-white dark:bg-stone-800 border-2">
              <div className="w-10 h-10 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-lg flex items-center justify-center mb-3">
                <Package className="h-5 w-5 text-[#7A591D] dark:text-[#C89B4B]" />
              </div>
              {loading ? <Skeleton className="h-8 w-16 mb-1" /> : (
                <p className="text-2xl font-bold text-stone-900 dark:text-white">{summary?.in_progress || 0}</p>
              )}
              <p className="text-sm text-stone-500 dark:text-stone-400">In Production</p>
            </Card>

            <Card className="p-4 bg-white dark:bg-stone-800 border-2">
              <div className="w-10 h-10 bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] rounded-lg flex items-center justify-center mb-3">
                <AlertTriangle className="h-5 w-5 text-destructive" />
              </div>
              {loading ? <Skeleton className="h-8 w-16 mb-1" /> : (
                <p className="text-2xl font-bold text-destructive">{summary?.overdue || 0}</p>
              )}
              <p className="text-sm text-stone-500 dark:text-stone-400">Overdue Orders</p>
            </Card>
          </div>

          {/* ── Due Today highlighted section ── */}
          {!loading && dueToday.length > 0 && (
            <div>
              <h3 className="text-xl font-bold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
                <CalendarCheck className="h-5 w-5 text-[hsl(var(--success))]" />
                Due Today
                <span className="ml-1 px-2 py-0.5 rounded-full bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))] text-sm font-bold">
                  {dueToday.length}
                </span>
              </h3>
              <div className="space-y-3">
                {dueToday.map((order) => (
                  <Card
                    key={order.id}
                    onClick={() => navigate(`/orders/${order.id}`)}
                    className="p-4 bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] hover:border-[hsl(var(--success)/0.3)] hover:shadow-lg transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-10 h-10 bg-[hsl(var(--success))] rounded-full flex items-center justify-center flex-shrink-0">
                        <span className="text-white font-bold text-sm">
                          {order.customer_name?.charAt(0) || 'N'}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-1">
                          <h4 className="font-bold text-sm text-stone-900 dark:text-white truncate">
                            {order.customer_name}
                          </h4>
                          <p className="font-bold text-[hsl(var(--success))] text-sm flex-shrink-0 ml-2">
                            {formatCurrency(order.grand_total)}
                          </p>
                        </div>
                        <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
                          <span>{order.order_number}</span>
                          <Badge className={getStatusColor(order.status)}>
                            {getStatusLabel(order.status)}
                          </Badge>
                        </div>
                        {order.balance_remaining > 0 && (
                          <p className="text-xs text-destructive mt-1 font-medium">
                            Balance due: {formatCurrency(order.balance_remaining)}
                          </p>
                        )}
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {/* ── Karigar Workload (CSS bar chart) ── */}
          {!loading && karigarData.length > 0 && (
            <div>
              <h3 className="text-xl font-bold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
                <Users className="h-5 w-5 text-[#7A591D] dark:text-[#C89B4B]" />
                Karigar Workload
              </h3>
              <Card className="p-4 sm:p-6 bg-white dark:bg-stone-800 border-2 space-y-4">
                {karigarData.map((k, idx) => {
                  const name = k.karigar_name || 'Unassigned';
                  const count = k.items_count || 0;
                  const maxCount = karigarData[0]?.items_count || 1;
                  const pct = Math.round((count / maxCount) * 100);
                  const weight = (k.total_weight || 0).toFixed(1);
                  const overdueCount = (k.items || []).filter(
                    (item) => item.delivery_date && item.delivery_date.slice(0, 10) < todayStr
                  ).length;

                  return (
                    <div key={k.karigar_id || idx}>
                      <div className="flex items-center justify-between mb-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold text-sm text-stone-900 dark:text-white truncate">
                            {name}
                          </span>
                          {overdueCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] text-destructive flex-shrink-0">
                              {overdueCount} late
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 flex-shrink-0 ml-2 text-xs text-stone-500 dark:text-stone-400">
                          <span>{weight}g</span>
                          <span className="font-bold text-stone-900 dark:text-white">{count} items</span>
                        </div>
                      </div>
                      <div className="h-3 bg-stone-100 dark:bg-stone-700 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-colors duration-500 ${
                            overdueCount > 0
                              ? 'bg-destructive'
                              : idx === 0
                              ? 'bg-[#B58A3A]'
                              : 'bg-[#B58A3A]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </Card>
            </div>
          )}

          {/* ── Purity Breakdown table ── */}
          {!loading && purityRows.length > 0 && (
            <div>
              <h3 className="text-xl font-bold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-[#7A591D] dark:text-[#C89B4B]" />
                Purity Breakdown (Active Orders)
              </h3>
              <Card className="p-0 bg-white dark:bg-stone-800 border-2 overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-stone-50 dark:bg-stone-700/50 border-b border-stone-200 dark:border-stone-700">
                      <th className="text-left px-4 py-3 font-semibold text-stone-700 dark:text-stone-300">Purity</th>
                      <th className="text-right px-4 py-3 font-semibold text-stone-700 dark:text-stone-300">Weight (g)</th>
                      <th className="text-right px-4 py-3 font-semibold text-stone-700 dark:text-stone-300 hidden sm:table-cell">% of Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-700">
                    {purityRows.map((row) => {
                      const totalWeight = purityRows.reduce((s, r) => s + r.weight, 0);
                      const pct = totalWeight > 0 ? ((row.weight / totalWeight) * 100).toFixed(1) : '0.0';
                      return (
                        <tr key={row.label} className="hover:bg-stone-50 dark:hover:bg-stone-700/30 transition-colors">
                          <td className="px-4 py-3">
                            <span className="font-bold text-[#7A591D] dark:text-[#C89B4B] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-2 py-0.5 rounded text-xs">
                              {row.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-stone-900 dark:text-white">
                            {row.weight.toFixed(2)}g
                          </td>
                          <td className="px-4 py-3 text-right text-stone-500 dark:text-stone-400 hidden sm:table-cell">
                            {pct}%
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="bg-stone-50 dark:bg-stone-700/50 border-t border-stone-200 dark:border-stone-700 font-bold">
                      <td className="px-4 py-3 text-stone-900 dark:text-white">Total</td>
                      <td className="px-4 py-3 text-right text-[hsl(var(--success))]">
                        {purityRows.reduce((s, r) => s + r.weight, 0).toFixed(2)}g
                      </td>
                      <td className="px-4 py-3 text-right text-stone-500 dark:text-stone-400 hidden sm:table-cell">100%</td>
                    </tr>
                  </tbody>
                </table>
              </Card>
            </div>
          )}

          {/* ── Quick Actions ── */}
          <div>
            <h3 className="text-xl font-bold text-stone-900 dark:text-white mb-4">Quick Actions</h3>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {quickActions.map((action, idx) => (
                <Card
                  key={idx}
                  onClick={() => navigate(action.path)}
                  className={`${action.bgLight} cursor-pointer transform transition-colors duration-200 hover:shadow-xl border-2 hover:border-[hsl(var(--success)/0.3)] dark:hover:border-[hsl(var(--success)/0.3)] group`}
                >
                  <div className="p-4">
                    <div className="flex items-start justify-between mb-3">
                      <div className={`w-12 h-12 rounded-xl bg-muted flex items-center justify-center transition-colors`}>
                        <action.icon className="h-6 w-6 text-[#5C4A3F] dark:text-[#CBBBA9]" />
                      </div>
                      {action.badge && (
                        <Badge className="bg-[#F1ECE3] dark:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] text-xs">{action.badge}</Badge>
                      )}
                    </div>
                    <h4 className="font-bold text-base text-stone-900 dark:text-white mb-1">{action.title}</h4>
                    <p className="text-xs text-stone-600 dark:text-stone-400">{action.description}</p>
                  </div>
                </Card>
              ))}
            </div>
          </div>

          {/* ── Orders Due Soon ── */}
          {!loading && overdueOrders.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold text-stone-900 dark:text-white flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-destructive" />
                  Overdue Orders
                  <span className="px-2 py-0.5 rounded-full bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] text-destructive text-sm font-bold">
                    {overdueOrders.length}
                  </span>
                </h3>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate('/orders')}
                  className="border-stone-300 dark:border-stone-600"
                >
                  View All
                </Button>
              </div>
              <div className="space-y-3">
                {overdueOrders.slice(0, 5).map((order) => (
                  <Card
                    key={order.id}
                    onClick={() => navigate(`/orders/${order.id}`)}
                    className="p-4 bg-white dark:bg-stone-800 border-2 border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)] hover:border-[hsl(var(--destructive)/0.3)] hover:shadow-lg transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 bg-destructive rounded-full flex items-center justify-center flex-shrink-0">
                        <span className="text-white font-bold">
                          {order.customer_name?.charAt(0) || 'N'}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <h4 className="font-bold text-sm text-stone-900 dark:text-white truncate">
                              {order.customer_name}
                            </h4>
                            <Badge className={`${getStatusColor(order.status)} text-xs flex-shrink-0`}>
                              {getStatusLabel(order.status)}
                            </Badge>
                          </div>
                          <p className="font-bold text-[hsl(var(--success))] text-sm flex-shrink-0 ml-2">
                            {formatCurrency(order.grand_total)}
                          </p>
                        </div>
                        <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
                          <p>{order.order_number}</p>
                          <div className="flex items-center gap-1 text-destructive font-semibold">
                            <Clock className="h-3 w-3" />
                            <span>Due {formatDate(order.expected_delivery_date)}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 mt-2">
                          <div className="flex-1 h-2 bg-stone-200 dark:bg-stone-700 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[hsl(var(--success))]"
                              style={{ width: `${Math.min(order.payment_percentage || 0, 100)}%` }}
                            />
                          </div>
                          <span className="text-xs text-stone-600 dark:text-stone-400 font-medium whitespace-nowrap">
                            {(order.payment_percentage || 0).toFixed(0)}% paid
                          </span>
                        </div>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {/* ── Upcoming (non-overdue, non-today) ── */}
          {!loading && upcomingOrders.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold text-stone-900 dark:text-white">
                  Coming Up
                </h3>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate('/orders')}
                  className="border-stone-300 dark:border-stone-600"
                >
                  View All
                </Button>
              </div>
              <div className="space-y-3">
                {upcomingOrders.slice(0, 5).map((order) => (
                  <Card
                    key={order.id}
                    onClick={() => navigate(`/orders/${order.id}`)}
                    className="p-4 bg-white dark:bg-stone-800 border-2 hover:border-[hsl(var(--success)/0.3)] hover:shadow-lg transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 bg-[hsl(var(--success))] rounded-full flex items-center justify-center flex-shrink-0">
                        <span className="text-white font-bold">
                          {order.customer_name?.charAt(0) || 'N'}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <h4 className="font-bold text-sm text-stone-900 dark:text-white truncate">
                              {order.customer_name}
                            </h4>
                            <Badge className={`${getStatusColor(order.status)} text-xs flex-shrink-0`}>
                              {getStatusLabel(order.status)}
                            </Badge>
                          </div>
                          <p className="font-bold text-[hsl(var(--success))] text-sm flex-shrink-0 ml-2">
                            {formatCurrency(order.grand_total)}
                          </p>
                        </div>
                        <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
                          <p>{order.order_number}</p>
                          <div className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            <span>{formatDate(order.expected_delivery_date)}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 mt-2">
                          <div className="flex-1 h-2 bg-stone-200 dark:bg-stone-700 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[hsl(var(--success))]"
                              style={{ width: `${Math.min(order.payment_percentage || 0, 100)}%` }}
                            />
                          </div>
                          <span className="text-xs text-stone-600 dark:text-stone-400 font-medium whitespace-nowrap">
                            {(order.payment_percentage || 0).toFixed(0)}% paid
                          </span>
                        </div>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {/* ── Empty state ── */}
          {!loading && ordersDueSoon.length === 0 && (
            <Card className="p-8 bg-white dark:bg-stone-800 border-2 text-center">
              <CheckCircle2 className="h-12 w-12 text-[hsl(var(--success))] mx-auto mb-3" />
              <p className="text-lg font-semibold text-stone-900 dark:text-white mb-1">All caught up!</p>
              <p className="text-sm text-stone-500 dark:text-stone-400">No orders are overdue or due in the next 2 weeks.</p>
            </Card>
          )}

        </div>
      </PullToRefresh>
    </div>
  );
};

export default OrderDashboard;
