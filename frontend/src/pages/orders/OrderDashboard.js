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
import AppLayout from '../../components/AppLayout';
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
      booked: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
      in_progress: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300',
      ready: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
      delivered: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
      on_hold: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300',
      cancelled: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
    };
    return colors[status] || 'bg-gray-100 text-gray-700';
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
      gradient: 'from-blue-500 to-blue-600',
      bgLight: 'bg-blue-50 dark:bg-blue-900/20'
    },
    {
      title: 'Voice Order',
      description: 'AI-powered',
      icon: Mic,
      path: '/orders/voice',
      gradient: 'from-purple-500 to-purple-600',
      bgLight: 'bg-purple-50 dark:bg-purple-900/20',
      badge: 'AI'
    },
    {
      title: 'Scan Order',
      description: 'OCR scan',
      icon: Camera,
      path: '/orders/scan',
      gradient: 'from-cyan-500 to-cyan-600',
      bgLight: 'bg-cyan-50 dark:bg-cyan-900/20',
      badge: 'AI'
    },
    {
      title: 'All Orders',
      description: 'View list',
      icon: ShoppingBag,
      path: '/orders',
      gradient: 'from-emerald-500 to-emerald-600',
      bgLight: 'bg-emerald-50 dark:bg-emerald-900/20'
    }
  ];

  // ── Skeleton ───────────────────────────────────────────────────────────────
  const Skeleton = ({ className = '' }) => (
    <div className={`animate-pulse bg-gray-200 dark:bg-gray-700 rounded-lg ${className}`} />
  );

  return (
    <AppLayout>
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">

      {/* ── Header ── */}
      <div className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 shadow-sm sticky top-0 z-40">
        <div className="px-4 py-4">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/')}
              className="hover:bg-gray-100 dark:hover:bg-gray-700"
              title="Back to Dashboard"
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-emerald-600 rounded-lg flex items-center justify-center flex-shrink-0">
                <Gem className="h-6 w-6 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-gray-900 dark:text-white">Order Analytics</h1>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {loading ? 'Loading...' : `${summary?.total_orders || 0} total orders`}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <PullToRefresh onRefresh={handleRefresh} pullingContent="">
        <div className="px-4 py-6 max-w-7xl mx-auto space-y-6">

          {/* ── Today's snapshot strip ── */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              {
                label: 'Booked Today',
                value: loading ? null : (summary?.booked ?? 0),
                icon: ShoppingBag,
                color: 'text-blue-600',
                bg: 'bg-blue-50 dark:bg-blue-900/20'
              },
              {
                label: 'In Progress',
                value: loading ? null : (summary?.in_progress ?? 0),
                icon: Clock,
                color: 'text-orange-600',
                bg: 'bg-orange-50 dark:bg-orange-900/20'
              },
              {
                label: 'Ready',
                value: loading ? null : (summary?.ready ?? 0),
                icon: CheckCircle2,
                color: 'text-emerald-600',
                bg: 'bg-emerald-50 dark:bg-emerald-900/20'
              },
              {
                label: 'Delivered',
                value: loading ? null : (summary?.delivered ?? 0),
                icon: CalendarCheck,
                color: 'text-purple-600',
                bg: 'bg-purple-50 dark:bg-purple-900/20'
              }
            ].map((snap) => (
              <Card
                key={snap.label}
                className="p-4 bg-white dark:bg-gray-800 border-2 flex items-center gap-3"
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
                  <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{snap.label}</p>
                </div>
              </Card>
            ))}
          </div>

          {/* ── Urgency alerts ── */}
          {!loading && (summary?.overdue > 0 || dueToday.length > 0) && (
            <div className="flex flex-wrap items-center gap-3 px-4 py-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-xl">
              <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0" />
              <div className="flex flex-wrap gap-4">
                {summary?.overdue > 0 && (
                  <button
                    onClick={() => navigate('/orders?status=in_progress')}
                    className="text-sm font-semibold text-amber-800 dark:text-amber-300 hover:underline"
                  >
                    {summary.overdue} order{summary.overdue !== 1 ? 's' : ''} overdue
                  </button>
                )}
                {dueToday.length > 0 && (
                  <span className="text-sm font-semibold text-orange-700 dark:text-orange-400">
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
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
                <Input
                  type="text"
                  placeholder="Search Order ID, Customer, or Mobile..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && handleSearchOrder()}
                  className="pl-10 bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700"
                />
              </div>
              <Button
                onClick={handleSearchOrder}
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                Search
              </Button>
            </div>
          </Card>

          {/* ── Metrics Grid ── */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="p-4 bg-white dark:bg-gray-800 border-2">
              <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/30 rounded-lg flex items-center justify-center mb-3">
                <ShoppingBag className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              </div>
              {loading ? <Skeleton className="h-8 w-16 mb-1" /> : (
                <p className="text-2xl font-bold text-gray-900 dark:text-white">{summary?.total_orders || 0}</p>
              )}
              <p className="text-sm text-gray-500 dark:text-gray-400">Total Orders</p>
            </Card>

            <Card className="p-4 bg-gradient-to-br from-emerald-500 to-emerald-600 border-0">
              <div className="w-10 h-10 bg-white/20 backdrop-blur-sm rounded-lg flex items-center justify-center mb-3">
                <Gem className="h-5 w-5 text-white" />
              </div>
              {loading ? <Skeleton className="h-8 w-20 mb-1 bg-white/30" /> : (
                <p className="text-2xl font-bold text-white">{(summary?.inventory_weight || 0).toFixed(1)}g</p>
              )}
              <p className="text-sm text-emerald-100">Gold in Production</p>
            </Card>

            <Card className="p-4 bg-white dark:bg-gray-800 border-2">
              <div className="w-10 h-10 bg-orange-100 dark:bg-orange-900/30 rounded-lg flex items-center justify-center mb-3">
                <Package className="h-5 w-5 text-orange-600 dark:text-orange-400" />
              </div>
              {loading ? <Skeleton className="h-8 w-16 mb-1" /> : (
                <p className="text-2xl font-bold text-gray-900 dark:text-white">{summary?.in_progress || 0}</p>
              )}
              <p className="text-sm text-gray-500 dark:text-gray-400">In Production</p>
            </Card>

            <Card className="p-4 bg-white dark:bg-gray-800 border-2">
              <div className="w-10 h-10 bg-red-100 dark:bg-red-900/30 rounded-lg flex items-center justify-center mb-3">
                <AlertTriangle className="h-5 w-5 text-red-600 dark:text-red-400" />
              </div>
              {loading ? <Skeleton className="h-8 w-16 mb-1" /> : (
                <p className="text-2xl font-bold text-red-600 dark:text-red-400">{summary?.overdue || 0}</p>
              )}
              <p className="text-sm text-gray-500 dark:text-gray-400">Overdue Orders</p>
            </Card>
          </div>

          {/* ── Due Today highlighted section ── */}
          {!loading && dueToday.length > 0 && (
            <div>
              <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <CalendarCheck className="h-5 w-5 text-emerald-600" />
                Due Today
                <span className="ml-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 text-sm font-bold">
                  {dueToday.length}
                </span>
              </h3>
              <div className="space-y-3">
                {dueToday.map((order) => (
                  <Card
                    key={order.id}
                    onClick={() => navigate(`/orders/${order.id}`)}
                    className="p-4 bg-emerald-50 dark:bg-emerald-900/10 border-2 border-emerald-200 dark:border-emerald-800 hover:border-emerald-400 hover:shadow-lg transition-all cursor-pointer"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-10 h-10 bg-emerald-500 rounded-full flex items-center justify-center flex-shrink-0">
                        <span className="text-white font-bold text-sm">
                          {order.customer_name?.charAt(0) || 'N'}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-1">
                          <h4 className="font-bold text-sm text-gray-900 dark:text-white truncate">
                            {order.customer_name}
                          </h4>
                          <p className="font-bold text-emerald-600 dark:text-emerald-400 text-sm flex-shrink-0 ml-2">
                            {formatCurrency(order.grand_total)}
                          </p>
                        </div>
                        <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                          <span>{order.order_number}</span>
                          <Badge className={getStatusColor(order.status)}>
                            {getStatusLabel(order.status)}
                          </Badge>
                        </div>
                        {order.balance_remaining > 0 && (
                          <p className="text-xs text-red-600 dark:text-red-400 mt-1 font-medium">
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
              <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <Users className="h-5 w-5 text-orange-600" />
                Karigar Workload
              </h3>
              <Card className="p-4 sm:p-6 bg-white dark:bg-gray-800 border-2 space-y-4">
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
                          <span className="font-semibold text-sm text-gray-900 dark:text-white truncate">
                            {name}
                          </span>
                          {overdueCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 flex-shrink-0">
                              {overdueCount} late
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 flex-shrink-0 ml-2 text-xs text-gray-500 dark:text-gray-400">
                          <span>{weight}g</span>
                          <span className="font-bold text-gray-900 dark:text-white">{count} items</span>
                        </div>
                      </div>
                      <div className="h-3 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            overdueCount > 0
                              ? 'bg-red-500'
                              : idx === 0
                              ? 'bg-orange-500'
                              : 'bg-orange-400'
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
              <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-amber-600" />
                Purity Breakdown (Active Orders)
              </h3>
              <Card className="p-0 bg-white dark:bg-gray-800 border-2 overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 dark:bg-gray-700/50 border-b border-gray-200 dark:border-gray-700">
                      <th className="text-left px-4 py-3 font-semibold text-gray-700 dark:text-gray-300">Purity</th>
                      <th className="text-right px-4 py-3 font-semibold text-gray-700 dark:text-gray-300">Weight (g)</th>
                      <th className="text-right px-4 py-3 font-semibold text-gray-700 dark:text-gray-300 hidden sm:table-cell">% of Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                    {purityRows.map((row) => {
                      const totalWeight = purityRows.reduce((s, r) => s + r.weight, 0);
                      const pct = totalWeight > 0 ? ((row.weight / totalWeight) * 100).toFixed(1) : '0.0';
                      return (
                        <tr key={row.label} className="hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
                          <td className="px-4 py-3">
                            <span className="font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 px-2 py-0.5 rounded text-xs">
                              {row.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-gray-900 dark:text-white">
                            {row.weight.toFixed(2)}g
                          </td>
                          <td className="px-4 py-3 text-right text-gray-500 dark:text-gray-400 hidden sm:table-cell">
                            {pct}%
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="bg-gray-50 dark:bg-gray-700/50 border-t border-gray-200 dark:border-gray-700 font-bold">
                      <td className="px-4 py-3 text-gray-900 dark:text-white">Total</td>
                      <td className="px-4 py-3 text-right text-emerald-600 dark:text-emerald-400">
                        {purityRows.reduce((s, r) => s + r.weight, 0).toFixed(2)}g
                      </td>
                      <td className="px-4 py-3 text-right text-gray-500 dark:text-gray-400 hidden sm:table-cell">100%</td>
                    </tr>
                  </tbody>
                </table>
              </Card>
            </div>
          )}

          {/* ── Quick Actions ── */}
          <div>
            <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-4">Quick Actions</h3>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {quickActions.map((action, idx) => (
                <Card
                  key={idx}
                  onClick={() => navigate(action.path)}
                  className={`${action.bgLight} cursor-pointer transform transition-all duration-200 hover:scale-105 hover:shadow-xl border-2 hover:border-emerald-400 dark:hover:border-emerald-500 group`}
                >
                  <div className="p-4">
                    <div className="flex items-start justify-between mb-3">
                      <div className={`w-12 h-12 rounded-xl bg-gradient-to-r ${action.gradient} flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform`}>
                        <action.icon className="h-6 w-6 text-white" />
                      </div>
                      {action.badge && (
                        <Badge className="bg-purple-600 text-white text-xs">{action.badge}</Badge>
                      )}
                    </div>
                    <h4 className="font-bold text-base text-gray-900 dark:text-white mb-1">{action.title}</h4>
                    <p className="text-xs text-gray-600 dark:text-gray-400">{action.description}</p>
                  </div>
                </Card>
              ))}
            </div>
          </div>

          {/* ── Orders Due Soon ── */}
          {!loading && overdueOrders.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-red-500" />
                  Overdue Orders
                  <span className="px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 text-sm font-bold">
                    {overdueOrders.length}
                  </span>
                </h3>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate('/orders')}
                  className="border-gray-300 dark:border-gray-600"
                >
                  View All
                </Button>
              </div>
              <div className="space-y-3">
                {overdueOrders.slice(0, 5).map((order) => (
                  <Card
                    key={order.id}
                    onClick={() => navigate(`/orders/${order.id}`)}
                    className="p-4 bg-white dark:bg-gray-800 border-2 border-red-200 dark:border-red-900 hover:border-red-400 hover:shadow-lg transition-all cursor-pointer"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 bg-gradient-to-br from-red-400 to-red-600 rounded-full flex items-center justify-center flex-shrink-0">
                        <span className="text-white font-bold">
                          {order.customer_name?.charAt(0) || 'N'}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <h4 className="font-bold text-sm text-gray-900 dark:text-white truncate">
                              {order.customer_name}
                            </h4>
                            <Badge className={`${getStatusColor(order.status)} text-xs flex-shrink-0`}>
                              {getStatusLabel(order.status)}
                            </Badge>
                          </div>
                          <p className="font-bold text-emerald-600 dark:text-emerald-400 text-sm flex-shrink-0 ml-2">
                            {formatCurrency(order.grand_total)}
                          </p>
                        </div>
                        <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                          <p>{order.order_number}</p>
                          <div className="flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold">
                            <Clock className="h-3 w-3" />
                            <span>Due {formatDate(order.expected_delivery_date)}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 mt-2">
                          <div className="flex-1 h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-emerald-500"
                              style={{ width: `${Math.min(order.payment_percentage || 0, 100)}%` }}
                            />
                          </div>
                          <span className="text-xs text-gray-600 dark:text-gray-400 font-medium whitespace-nowrap">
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
                <h3 className="text-xl font-bold text-gray-900 dark:text-white">
                  Coming Up
                </h3>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate('/orders')}
                  className="border-gray-300 dark:border-gray-600"
                >
                  View All
                </Button>
              </div>
              <div className="space-y-3">
                {upcomingOrders.slice(0, 5).map((order) => (
                  <Card
                    key={order.id}
                    onClick={() => navigate(`/orders/${order.id}`)}
                    className="p-4 bg-white dark:bg-gray-800 border-2 hover:border-emerald-400 hover:shadow-lg transition-all cursor-pointer"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 bg-gradient-to-br from-emerald-400 to-emerald-600 rounded-full flex items-center justify-center flex-shrink-0">
                        <span className="text-white font-bold">
                          {order.customer_name?.charAt(0) || 'N'}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <h4 className="font-bold text-sm text-gray-900 dark:text-white truncate">
                              {order.customer_name}
                            </h4>
                            <Badge className={`${getStatusColor(order.status)} text-xs flex-shrink-0`}>
                              {getStatusLabel(order.status)}
                            </Badge>
                          </div>
                          <p className="font-bold text-emerald-600 dark:text-emerald-400 text-sm flex-shrink-0 ml-2">
                            {formatCurrency(order.grand_total)}
                          </p>
                        </div>
                        <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                          <p>{order.order_number}</p>
                          <div className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            <span>{formatDate(order.expected_delivery_date)}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 mt-2">
                          <div className="flex-1 h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-emerald-500"
                              style={{ width: `${Math.min(order.payment_percentage || 0, 100)}%` }}
                            />
                          </div>
                          <span className="text-xs text-gray-600 dark:text-gray-400 font-medium whitespace-nowrap">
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
            <Card className="p-8 bg-white dark:bg-gray-800 border-2 text-center">
              <CheckCircle2 className="h-12 w-12 text-emerald-500 mx-auto mb-3" />
              <p className="text-lg font-semibold text-gray-900 dark:text-white mb-1">All caught up!</p>
              <p className="text-sm text-gray-500 dark:text-gray-400">No orders are overdue or due in the next 2 weeks.</p>
            </Card>
          )}

        </div>
      </PullToRefresh>
    </div>
  </AppLayout>
  );
};

export default OrderDashboard;