import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { useSecondFirm } from '../../contexts/SecondFirmContext';
import { toast } from 'sonner';
import {
import AppLayout from '../../components/AppLayout';
  BarChart3,
  Download,
  RefreshCw,
  AlertCircle,
  Package,
  IndianRupee,
  CheckCircle2,
  Clock,
} from 'lucide-react';

// ─── Date range helpers ────────────────────────────────────────────────────────

const TODAY = new Date();
const toISO = (d) => d.toISOString().split('T')[0];

const RANGES = {
  this_month: () => {
    const start = new Date(TODAY.getFullYear(), TODAY.getMonth(), 1);
    return { from_date: toISO(start), to_date: toISO(TODAY), label: 'This Month' };
  },
  last_month: () => {
    const start = new Date(TODAY.getFullYear(), TODAY.getMonth() - 1, 1);
    const end = new Date(TODAY.getFullYear(), TODAY.getMonth(), 0);
    return { from_date: toISO(start), to_date: toISO(end), label: 'Last Month' };
  },
  this_quarter: () => {
    const q = Math.floor(TODAY.getMonth() / 3);
    const start = new Date(TODAY.getFullYear(), q * 3, 1);
    return { from_date: toISO(start), to_date: toISO(TODAY), label: 'This Quarter' };
  },
  all_time: () => ({ from_date: null, to_date: null, label: 'All Time' }),
};

// ─── Formatting helpers ────────────────────────────────────────────────────────

const fmtINR = (v) =>
  '₹' + Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });

const fmtNum = (v) => Number(v || 0).toLocaleString('en-IN');

// ─── Sub-components ───────────────────────────────────────────────────────────

const KpiCard = ({ icon: Icon, label, value, color, loading }) => (
  <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-4 sm:p-5 flex items-center gap-4">
    <div className={`w-12 h-12 rounded-xl ${color} flex items-center justify-center flex-shrink-0`}>
      <Icon className="w-6 h-6 text-white" />
    </div>
    <div className="min-w-0">
      <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 uppercase font-medium truncate">{label}</p>
      {loading ? (
        <div className="mt-1 h-7 w-24 bg-gray-200 dark:bg-gray-700 animate-pulse rounded" />
      ) : (
        <p className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white mt-0.5">{value}</p>
      )}
    </div>
  </div>
);

const KpiSkeleton = () => (
  <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-4 sm:p-5 flex items-center gap-4">
    <div className="w-12 h-12 bg-gray-200 dark:bg-gray-700 animate-pulse rounded-xl flex-shrink-0" />
    <div className="flex-1">
      <div className="h-3 bg-gray-200 dark:bg-gray-700 animate-pulse rounded w-24 mb-2" />
      <div className="h-7 bg-gray-200 dark:bg-gray-700 animate-pulse rounded w-16" />
    </div>
  </div>
);

const SectionTitle = ({ children }) => (
  <h2 className="text-base sm:text-lg font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
    <BarChart3 className="w-4 h-4 text-blue-500 flex-shrink-0" />
    {children}
  </h2>
);

// ─── Horizontal bar chart (pure CSS) ─────────────────────────────────────────

const BAR_COLORS = {
  booked: 'bg-blue-500',
  in_progress: 'bg-amber-500',
  ready: 'bg-orange-500',
  delivered: 'bg-emerald-500',
  on_hold: 'bg-purple-400',
  cancelled: 'bg-red-400',
};

const BAR_LABEL_COLORS = {
  booked: 'text-blue-700 dark:text-blue-400',
  in_progress: 'text-amber-700 dark:text-amber-400',
  ready: 'text-orange-700 dark:text-orange-400',
  delivered: 'text-emerald-700 dark:text-emerald-400',
  on_hold: 'text-purple-700 dark:text-purple-400',
  cancelled: 'text-red-700 dark:text-red-400',
};

const StatusBarChart = ({ data, total }) => {
  if (!data || data.length === 0) {
    return <p className="text-sm text-gray-400 dark:text-gray-500 py-4 text-center">No data available</p>;
  }
  return (
    <AppLayout>
      <div className="space-y-3">
            {data.map(({ key, label, count }) => {
              const pct = total > 0 ? Math.round((count / total) * 100) : 0;
              return (
                <div key={key} className="flex items-center gap-3">
                  <span className={`w-24 sm:w-28 text-xs sm:text-sm font-medium shrink-0 ${BAR_LABEL_COLORS[key] || 'text-gray-600 dark:text-gray-400'}`}>
                    {label}
                  </span>
                  <div className="flex-1 bg-gray-100 dark:bg-gray-700 rounded-full h-4 overflow-hidden">
                    <div
                      className={`${BAR_COLORS[key] || 'bg-gray-400'} h-4 rounded-full transition-all duration-500`}
                      style={{ width: `${Math.max(pct, pct > 0 ? 2 : 0)}%` }}
                    />
                  </div>
                  <span className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 w-20 text-right shrink-0">
                    {fmtNum(count)} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
    </AppLayout>
  );
};

const ItemTypeBarChart = ({ data }) => {
  if (!data || data.length === 0) {
    return <p className="text-sm text-gray-400 dark:text-gray-500 py-4 text-center">No data available</p>;
  }
  const max = Math.max(...data.map((d) => d.count), 1);
  const ITEM_COLORS = [
    'bg-indigo-500', 'bg-pink-500', 'bg-teal-500', 'bg-yellow-500', 'bg-cyan-500',
  ];
  return (
    <div className="space-y-3">
      {data.map(({ type, count }, idx) => {
        const pct = Math.round((count / max) * 100);
        return (
          <div key={type} className="flex items-center gap-3">
            <span className="w-24 sm:w-28 text-xs sm:text-sm font-medium text-gray-700 dark:text-gray-300 truncate shrink-0 capitalize">
              {type}
            </span>
            <div className="flex-1 bg-gray-100 dark:bg-gray-700 rounded-full h-4 overflow-hidden">
              <div
                className={`${ITEM_COLORS[idx % ITEM_COLORS.length]} h-4 rounded-full transition-all duration-500`}
                style={{ width: `${Math.max(pct, pct > 0 ? 2 : 0)}%` }}
              />
            </div>
            <span className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 w-16 text-right shrink-0">
              {fmtNum(count)}
            </span>
          </div>
        );
      })}
    </div>
  );
};

// ─── Main component ───────────────────────────────────────────────────────────

const OrderReports = () => {
  const navigate = useNavigate();
  const { currentFirmId } = useSecondFirm();
  const [rangeKey, setRangeKey] = useState('this_month');
  const [loading, setLoading] = useState(true);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [karigarLoading, setKarigarLoading] = useState(true);

  // KPI state (from analytics endpoint)
  const [orderMetrics, setOrderMetrics] = useState({
    total: 0,
    today: 0,
    pending: 0,
    in_progress: 0,
    completed_today: 0,
  });

  // Summary state (from dashboard/summary)
  const [summary, setSummary] = useState(null);

  // All orders (for aggregations)
  const [allOrders, setAllOrders] = useState([]);

  // Karigar state
  const [karigarData, setKarigarData] = useState([]);
  const [karigarAvailable, setKarigarAvailable] = useState(true);

  // Overdue orders
  const [overdueOrders, setOverdueOrders] = useState([]);

  // ─── Derived stats ─────────────────────────────────────────────────────────

  const range = RANGES[rangeKey]();

  // Filter allOrders by date range for per-page aggregations
  const filteredOrders = allOrders.filter((o) => {
    const orderDate = (o.order_date || o.created_at || '').split('T')[0];
    if (range.from_date && orderDate < range.from_date) return false;
    if (range.to_date && orderDate > range.to_date) return false;
    return true;
  });

  // Total value from filtered orders
  const totalValue = filteredOrders.reduce((sum, o) => sum + (o.grand_total || 0), 0);

  // Delivered count
  const deliveredCount = filteredOrders.filter((o) => o.status === 'delivered').length;

  // Pending value (not delivered)
  const pendingValue = filteredOrders
    .filter((o) => o.status !== 'delivered' && o.status !== 'cancelled')
    .reduce((sum, o) => sum + (o.balance_remaining || 0), 0);

  // By-status bars
  const statusBars = [
    { key: 'booked', label: 'Booked', count: filteredOrders.filter((o) => o.status === 'booked').length },
    { key: 'in_progress', label: 'In Progress', count: filteredOrders.filter((o) => o.status === 'in_progress').length },
    { key: 'ready', label: 'Ready', count: filteredOrders.filter((o) => o.status === 'ready').length },
    { key: 'delivered', label: 'Delivered', count: filteredOrders.filter((o) => o.status === 'delivered').length },
  ];
  const statusTotal = statusBars.reduce((s, b) => s + b.count, 0);

  // By-purity aggregation
  const purityMap = {};
  filteredOrders.forEach((o) => {
    (o.items || []).forEach((item) => {
      const p = item.purity || 'Unknown';
      if (!purityMap[p]) purityMap[p] = { orders: 0, weight: 0 };
      purityMap[p].orders += 1;
      purityMap[p].weight += parseFloat(item.estimated_weight_grams || 0);
    });
  });
  const purityRows = Object.entries(purityMap)
    .sort((a, b) => b[1].orders - a[1].orders)
    .map(([purity, v]) => ({ purity, orders: v.orders, weight: v.weight }));

  // By item type — top 5
  const typeMap = {};
  filteredOrders.forEach((o) => {
    (o.items || []).forEach((item) => {
      const t = item.item_type || item.item_type_custom || 'Other';
      typeMap[t] = (typeMap[t] || 0) + 1;
    });
  });
  const topTypes = Object.entries(typeMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([type, count]) => ({ type, count }));

  // ─── Overdue orders (filtered by today for all-time concept; date filter applied) ──

  const today = toISO(TODAY);
  const overdueFiltered = filteredOrders.filter((o) => {
    const due = (o.expected_delivery_date || '').split('T')[0];
    return (
      due &&
      due < today &&
      o.status !== 'delivered' &&
      o.status !== 'cancelled'
    );
  });

  // ─── Fetch functions ───────────────────────────────────────────────────────

  const fetchOrderMetrics = useCallback(async () => {
    try {
      const res = await get(`/analytics/order-metrics?firm_id=${currentFirmId}`);
      if (res && res.data) {
        setOrderMetrics(res.data);
      }
    } catch (err) {
      console.error('order-metrics error:', err);
      // Non-fatal — show zeros
    } finally {
      setLoading(false);
    }
  }, [currentFirmId]);

  const fetchAllOrders = useCallback(async () => {
    setOrdersLoading(true);
    try {
      // Fetch up to 500 orders — sufficient for a small jewellery shop
      const params = new URLSearchParams({ page: 1, page_size: 500 });
      if (range.from_date) params.set('from_date', range.from_date);
      if (range.to_date) params.set('to_date', range.to_date);
      params.set('firm_id', currentFirmId);
      const res = await get(`/orders?${params.toString()}`);
      if (res && res.data) {
        const orders = res.data.orders || res.data.items || [];
        setAllOrders(orders);
        // Overdue from server response (already filtered)
        setOverdueOrders(
          orders.filter((o) => {
            const due = (o.expected_delivery_date || '').split('T')[0];
            return (
              due && due < today && o.status !== 'delivered' && o.status !== 'cancelled'
            );
          })
        );
      }
    } catch (err) {
      toast.error('Could not load orders. Showing available data.');
      console.error('orders fetch error:', err);
    } finally {
      setOrdersLoading(false);
    }
  }, [rangeKey]);

  const fetchSummary = useCallback(async () => {
    try {
      const res = await get(`/orders/dashboard/summary?firm_id=${currentFirmId}`);
      if (res && res.data) setSummary(res.data);
    } catch (err) {
      console.error('dashboard/summary error:', err);
    }
  }, [currentFirmId]);

  const fetchKarigar = useCallback(async () => {
    setKarigarLoading(true);
    try {
      const res = await get(`/orders/dashboard/by-karigar?firm_id=${currentFirmId}`);
      if (res && res.data) {
        const list = Array.isArray(res.data) ? res.data : [];
        setKarigarData(list);
        setKarigarAvailable(true);
      }
    } catch (err) {
      setKarigarAvailable(false);
      console.error('by-karigar error:', err);
    } finally {
      setKarigarLoading(false);
    }
  }, [currentFirmId]);

  useEffect(() => {
    fetchOrderMetrics();
    fetchSummary();
    fetchKarigar();
  }, [fetchOrderMetrics, fetchSummary, fetchKarigar]);

  useEffect(() => {
    fetchAllOrders();
  }, [fetchAllOrders]);

  // ─── CSV Export ────────────────────────────────────────────────────────────

  const exportCSV = () => {
    const headers = [
      'Order Number',
      'Customer',
      'Status',
      'Grand Total (₹)',
      'Balance Remaining (₹)',
      'Due Date',
      'Karigar',
      'Purity',
    ];

    const rows = filteredOrders.map((o) => {
      const karigar =
        (o.items || [])
          .map((i) => i.assigned_karigar_name)
          .filter(Boolean)
          .join(' / ') || '';
      const purity =
        [...new Set((o.items || []).map((i) => i.purity).filter(Boolean))].join(' / ') || '';
      return [
        o.order_number || '',
        `"${(o.customer_name || '').replace(/"/g, '""')}"`,
        o.status || '',
        (o.grand_total || 0).toFixed(2),
        (o.balance_remaining || 0).toFixed(2),
        o.expected_delivery_date ? o.expected_delivery_date.split('T')[0] : '',
        `"${karigar.replace(/"/g, '""')}"`,
        purity,
      ];
    });

    const csv = [headers, ...rows].map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `order-reports-${range.label.replace(/\s+/g, '-').toLowerCase()}-${toISO(TODAY)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success('CSV exported successfully');
  };

  // ─── Karigar avg days helper ───────────────────────────────────────────────
  // by-karigar only returns active (not completed) items; avg_days not available from backend
  // We show "—" for avg days since the endpoint only covers in-progress items

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900">

      {/* ── Header ── */}
      <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-40">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between gap-3">
            <button
              onClick={() => navigate(-1)}
              className="flex items-center gap-1.5 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors text-sm"
            >
              ← <span className="hidden sm:inline">Back</span>
            </button>

            <h1 className="flex items-center gap-2 text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex-1 justify-center">
              <BarChart3 className="w-5 h-5 sm:w-6 sm:h-6 text-blue-600" />
              Order Reports
            </h1>

            <div className="flex items-center gap-2">
              <button
                onClick={() => { fetchOrderMetrics(); fetchAllOrders(); fetchSummary(); fetchKarigar(); }}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors"
                title="Refresh"
                aria-label="Refresh reports"
              >
                <RefreshCw className="w-4 h-4 text-gray-600 dark:text-gray-400" />
              </button>
              <button
                onClick={exportCSV}
                className="flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-medium rounded-lg transition-colors"
                aria-label="Export to CSV"
              >
                <Download className="w-4 h-4" />
                <span className="hidden sm:inline">Export CSV</span>
                <span className="sm:hidden">CSV</span>
              </button>
            </div>
          </div>

          {/* ── Date Range Pills ── */}
          <div className="flex gap-2 mt-3 overflow-x-auto pb-1 no-scrollbar">
            {Object.entries(RANGES).map(([key, fn]) => (
              <button
                key={key}
                onClick={() => setRangeKey(key)}
                className={`px-3 py-1.5 rounded-full text-xs sm:text-sm font-medium whitespace-nowrap transition-colors ${
                  rangeKey === key
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-300 border border-slate-200 dark:border-gray-600 hover:bg-slate-50 dark:hover:bg-gray-600'
                }`}
              >
                {fn().label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Main content ── */}
      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 space-y-6">

        {/* ── KPI Cards ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {loading || ordersLoading ? (
            <>
              <KpiSkeleton />
              <KpiSkeleton />
              <KpiSkeleton />
              <KpiSkeleton />
            </>
          ) : (
            <>
              <KpiCard
                icon={Package}
                label="Total Orders"
                value={fmtNum(filteredOrders.length)}
                color="bg-blue-500"
                loading={false}
              />
              <KpiCard
                icon={IndianRupee}
                label="Total Value"
                value={fmtINR(totalValue)}
                color="bg-emerald-500"
                loading={false}
              />
              <KpiCard
                icon={CheckCircle2}
                label="Delivered"
                value={fmtNum(deliveredCount)}
                color="bg-purple-500"
                loading={false}
              />
              <KpiCard
                icon={Clock}
                label="Pending Value"
                value={fmtINR(pendingValue)}
                color="bg-amber-500"
                loading={false}
              />
            </>
          )}
        </div>

        {/* ── Two-column grid (charts side-by-side on desktop) ── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

          {/* By Status */}
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-4 sm:p-6">
            <SectionTitle>Orders by Status</SectionTitle>
            {ordersLoading ? (
              <div className="space-y-3">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-24 h-4 bg-gray-200 dark:bg-gray-700 animate-pulse rounded" />
                    <div className="flex-1 h-4 bg-gray-200 dark:bg-gray-700 animate-pulse rounded-full" />
                    <div className="w-16 h-4 bg-gray-200 dark:bg-gray-700 animate-pulse rounded" />
                  </div>
                ))}
              </div>
            ) : (
              <StatusBarChart data={statusBars} total={statusTotal} />
            )}
            {summary && !ordersLoading && (
              <div className="mt-4 pt-4 border-t border-slate-100 dark:border-gray-700 grid grid-cols-3 gap-2 text-center">
                <div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Overdue</p>
                  <p className="text-lg font-bold text-red-600">{summary.overdue}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Due This Week</p>
                  <p className="text-lg font-bold text-amber-600">{summary.due_this_week}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Active</p>
                  <p className="text-lg font-bold text-blue-600">{summary.active_orders_count}</p>
                </div>
              </div>
            )}
          </div>

          {/* Top 5 Item Types */}
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-4 sm:p-6">
            <SectionTitle>Top Item Types</SectionTitle>
            {ordersLoading ? (
              <div className="space-y-3">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-24 h-4 bg-gray-200 dark:bg-gray-700 animate-pulse rounded" />
                    <div className="flex-1 h-4 bg-gray-200 dark:bg-gray-700 animate-pulse rounded-full" />
                    <div className="w-12 h-4 bg-gray-200 dark:bg-gray-700 animate-pulse rounded" />
                  </div>
                ))}
              </div>
            ) : (
              <ItemTypeBarChart data={topTypes} />
            )}
          </div>
        </div>

        {/* ── By Purity Table ── */}
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-4 sm:p-6">
          <SectionTitle>Orders by Purity</SectionTitle>
          {ordersLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-10 bg-gray-100 dark:bg-gray-700 animate-pulse rounded" />
              ))}
            </div>
          ) : purityRows.length === 0 ? (
            <p className="text-sm text-gray-400 dark:text-gray-500 py-4 text-center">No data for this period</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-gray-700">
                    <th className="text-left py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Purity</th>
                    <th className="text-right py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Items</th>
                    <th className="text-right py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Est. Weight</th>
                  </tr>
                </thead>
                <tbody>
                  {purityRows.map(({ purity, orders: cnt, weight }) => (
                    <tr
                      key={purity}
                      className="border-b border-slate-100 dark:border-gray-700/50 hover:bg-slate-50 dark:hover:bg-gray-700/30 transition-colors"
                    >
                      <td className="py-2.5 px-3 font-medium text-gray-900 dark:text-white">{purity}</td>
                      <td className="py-2.5 px-3 text-right text-gray-700 dark:text-gray-300">{fmtNum(cnt)}</td>
                      <td className="py-2.5 px-3 text-right text-gray-700 dark:text-gray-300">
                        {weight > 0 ? `${weight.toFixed(2)} g` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ── Karigar Performance ── */}
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-4 sm:p-6">
          <SectionTitle>Karigar Performance (Active Orders)</SectionTitle>
          {karigarLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-10 bg-gray-100 dark:bg-gray-700 animate-pulse rounded" />
              ))}
            </div>
          ) : !karigarAvailable ? (
            <div className="flex items-center gap-2 py-4 text-gray-400 dark:text-gray-500">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <p className="text-sm">Karigar data unavailable. Check back later.</p>
            </div>
          ) : karigarData.length === 0 ? (
            <p className="text-sm text-gray-400 dark:text-gray-500 py-4 text-center">No active karigar assignments</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-gray-700">
                    <th className="text-left py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Karigar</th>
                    <th className="text-right py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Assigned Items</th>
                    <th className="text-right py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Est. Weight (g)</th>
                  </tr>
                </thead>
                <tbody>
                  {karigarData.map((k) => (
                    <tr
                      key={k.karigar_id || k.karigar_name || 'unassigned'}
                      className="border-b border-slate-100 dark:border-gray-700/50 hover:bg-slate-50 dark:hover:bg-gray-700/30 transition-colors"
                    >
                      <td className="py-2.5 px-3 font-medium text-gray-900 dark:text-white">
                        {k.karigar_name || <span className="text-gray-400 italic">Unassigned</span>}
                      </td>
                      <td className="py-2.5 px-3 text-right text-gray-700 dark:text-gray-300">{fmtNum(k.items_count)}</td>
                      <td className="py-2.5 px-3 text-right text-gray-700 dark:text-gray-300">
                        {k.total_weight > 0 ? k.total_weight.toFixed(2) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-2 px-3">
                Showing active (booked / in-progress) orders only. Completed orders are excluded.
              </p>
            </div>
          )}
        </div>

        {/* ── Overdue Orders ── */}
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-4 sm:p-6">
          <div className="flex items-center justify-between mb-3">
            <SectionTitle>Overdue Orders</SectionTitle>
            {overdueFiltered.length > 0 && (
              <span className="text-xs font-medium bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-400 px-2.5 py-1 rounded-full">
                {overdueFiltered.length} overdue
              </span>
            )}
          </div>

          {ordersLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 bg-gray-100 dark:bg-gray-700 animate-pulse rounded" />
              ))}
            </div>
          ) : overdueFiltered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 gap-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-400" />
              <p className="text-sm text-gray-500 dark:text-gray-400 font-medium">No overdue orders</p>
              <p className="text-xs text-gray-400 dark:text-gray-500">All orders are on schedule for this period.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-gray-700">
                    <th className="text-left py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Order ID</th>
                    <th className="text-left py-2 px-3 font-semibold text-gray-700 dark:text-gray-300 hidden sm:table-cell">Customer</th>
                    <th className="text-center py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Due Date</th>
                    <th className="text-center py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Overdue By</th>
                    <th className="text-left py-2 px-3 font-semibold text-gray-700 dark:text-gray-300 hidden md:table-cell">Item</th>
                    <th className="text-right py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {overdueFiltered.map((o) => {
                    const dueDate = (o.expected_delivery_date || '').split('T')[0];
                    const daysOverdue = dueDate
                      ? Math.floor((TODAY - new Date(dueDate)) / (1000 * 60 * 60 * 24))
                      : 0;
                    const firstItem = (o.items || [])[0];
                    const itemLabel = firstItem
                      ? firstItem.description || firstItem.item_type || 'Item'
                      : '—';
                    return (
                      <tr
                        key={o.id}
                        className="border-b border-slate-100 dark:border-gray-700/50 hover:bg-red-50 dark:hover:bg-red-900/10 transition-colors"
                      >
                        <td className="py-2.5 px-3 font-medium text-gray-900 dark:text-white whitespace-nowrap">
                          {o.order_number}
                        </td>
                        <td className="py-2.5 px-3 text-gray-700 dark:text-gray-300 hidden sm:table-cell truncate max-w-[140px]">
                          {o.customer_name}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="font-semibold text-red-600 dark:text-red-400 whitespace-nowrap">{dueDate}</span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-400 whitespace-nowrap">
                            {daysOverdue}d
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-gray-600 dark:text-gray-400 hidden md:table-cell truncate max-w-[140px] capitalize">
                          {itemLabel}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            onClick={() => navigate(`/orders/${o.id}`)}
                            className="text-blue-600 dark:text-blue-400 hover:underline text-xs font-medium whitespace-nowrap"
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

      </main>
    </div>
  );
};

export default OrderReports;