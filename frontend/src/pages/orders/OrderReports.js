import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { useSecondFirm } from '../../contexts/SecondFirmContext';
import SalesAnalytics from '../../features/orders/SalesAnalytics';
import { toast } from 'sonner';
import {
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
  <div className="bg-white dark:bg-stone-800 rounded-xl shadow-sm border border-stone-200 dark:border-stone-700 p-4 sm:p-5 flex items-center gap-4">
    <div className={`w-12 h-12 rounded-xl ${color} flex items-center justify-center flex-shrink-0`}>
      <Icon className="w-6 h-6 text-white" />
    </div>
    <div className="min-w-0">
      <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 uppercase font-medium truncate">{label}</p>
      {loading ? (
        <div className="mt-1 h-7 w-24 bg-stone-200 dark:bg-stone-700 animate-pulse rounded" />
      ) : (
        <p className="text-xl sm:text-2xl font-bold text-stone-900 dark:text-white mt-0.5">{value}</p>
      )}
    </div>
  </div>
);

const KpiSkeleton = () => (
  <div className="bg-white dark:bg-stone-800 rounded-xl shadow-sm border border-stone-200 dark:border-stone-700 p-4 sm:p-5 flex items-center gap-4">
    <div className="w-12 h-12 bg-stone-200 dark:bg-stone-700 animate-pulse rounded-xl flex-shrink-0" />
    <div className="flex-1">
      <div className="h-3 bg-stone-200 dark:bg-stone-700 animate-pulse rounded w-24 mb-2" />
      <div className="h-7 bg-stone-200 dark:bg-stone-700 animate-pulse rounded w-16" />
    </div>
  </div>
);

const SectionTitle = ({ children }) => (
  <h2 className="text-base sm:text-lg font-semibold text-stone-900 dark:text-white mb-3 flex items-center gap-2">
    <BarChart3 className="w-4 h-4 text-[#5C4A3F] dark:text-[#CBBBA9] flex-shrink-0" />
    {children}
  </h2>
);

// ─── Horizontal bar chart (pure CSS) ─────────────────────────────────────────

const BAR_COLORS = {
  booked: 'bg-[#F1ECE3] dark:bg-[#2A231D]',
  in_progress: 'bg-[#B58A3A]',
  ready: 'bg-[#B58A3A]',
  delivered: 'bg-[hsl(var(--success))]',
  on_hold: 'bg-purple-400',
  cancelled: 'bg-red-400',
};

const BAR_LABEL_COLORS = {
  booked: 'text-[#5C4A3F] dark:text-[#CBBBA9]',
  in_progress: 'text-[#7A591D] dark:text-[#C89B4B]',
  ready: 'text-[#7A591D] dark:text-[#C89B4B]',
  delivered: 'text-[hsl(var(--success))] dark:text-[hsl(var(--success))]',
  on_hold: 'text-[#5C4A3F] dark:text-[#CBBBA9]',
  cancelled: 'text-destructive dark:text-destructive',
};

const StatusBarChart = ({ data, total }) => {
  if (!data || data.length === 0) {
    return <p className="text-sm text-stone-500 dark:text-stone-400 py-4 text-center">No data available</p>;
  }
  return (
    <div className="space-y-3">
      {data.map(({ key, label, count }) => {
        const pct = total > 0 ? Math.round((count / total) * 100) : 0;
        return (
          <div key={key} className="flex items-center gap-3">
            <span className={`w-24 sm:w-28 text-xs sm:text-sm font-medium shrink-0 ${BAR_LABEL_COLORS[key] || 'text-stone-600 dark:text-stone-400'}`}>
              {label}
            </span>
            <div className="flex-1 bg-stone-100 dark:bg-stone-700 rounded-full h-4 overflow-hidden">
              <div
                className={`${BAR_COLORS[key] || 'bg-stone-400'} h-4 rounded-full transition-colors duration-500`}
                style={{ width: `${Math.max(pct, pct > 0 ? 2 : 0)}%` }}
              />
            </div>
            <span className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 w-20 text-right shrink-0">
              {fmtNum(count)} ({pct}%)
            </span>
          </div>
        );
      })}
    </div>
  );
};

const ItemTypeBarChart = ({ data }) => {
  if (!data || data.length === 0) {
    return <p className="text-sm text-stone-500 dark:text-stone-400 py-4 text-center">No data available</p>;
  }
  const max = Math.max(...data.map((d) => d.count), 1);
  const ITEM_COLORS = [
    'bg-[#F1ECE3] dark:bg-[#2A231D]', 'bg-destructive', 'bg-[hsl(var(--success))]', 'bg-[#B58A3A]', 'bg-[#F1ECE3] dark:bg-[#2A231D]',
  ];
  return (
    <div className="space-y-3">
      {data.map(({ type, count }, idx) => {
        const pct = Math.round((count / max) * 100);
        return (
          <div key={type} className="flex items-center gap-3">
            <span className="w-24 sm:w-28 text-xs sm:text-sm font-medium text-stone-700 dark:text-stone-300 truncate shrink-0 capitalize">
              {type}
            </span>
            <div className="flex-1 bg-stone-100 dark:bg-stone-700 rounded-full h-4 overflow-hidden">
              <div
                className={`${ITEM_COLORS[idx % ITEM_COLORS.length]} h-4 rounded-full transition-colors duration-500`}
                style={{ width: `${Math.max(pct, pct > 0 ? 2 : 0)}%` }}
              />
            </div>
            <span className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 w-16 text-right shrink-0">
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
      // Backend caps page_size at 100 (Query le=100) — asking for 500 in one
      // shot returns 422 and the reports show empty. Page through up to 500.
      const collected = [];
      let page = 1;
      let totalPages = 1;
      do {
        const params = new URLSearchParams({ page, page_size: 100 });
        if (range.from_date) params.set('from_date', range.from_date);
        if (range.to_date) params.set('to_date', range.to_date);
        params.set('firm_id', currentFirmId);
        const res = await get(`/orders?${params.toString()}`);
        if (!res || !res.data) break;
        const batch = res.data.orders || res.data.items || [];
        collected.push(...batch);
        totalPages = Math.min(res.data.total_pages || 1, 5);
        if (batch.length === 0) break;
        page += 1;
      } while (page <= totalPages);
      const orders = collected;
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
    <div className="min-h-screen bg-muted">

      {/* ── Header ── */}
      <div className="bg-card border-b border-stone-200 dark:border-stone-700 sticky top-0 z-40">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between gap-3">
            <button
              onClick={() => navigate(-1)}
              className="flex items-center gap-1.5 text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors text-sm"
            >
              ← <span className="hidden sm:inline">Back</span>
            </button>

            <h1 className="font-display flex items-center gap-2 text-lg sm:text-xl font-bold text-stone-900 dark:text-white flex-1 justify-center">
              <BarChart3 className="w-5 h-5 sm:w-6 sm:h-6 text-[#5C4A3F] dark:text-[#CBBBA9]" />
              Order Reports
            </h1>

            <div className="flex items-center gap-2">
              <button
                onClick={() => { fetchOrderMetrics(); fetchAllOrders(); fetchSummary(); fetchKarigar(); }}
                className="p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors"
                title="Refresh"
                aria-label="Refresh reports"
              >
                <RefreshCw className="w-4 h-4 text-stone-600 dark:text-stone-400" />
              </button>
              <button
                onClick={exportCSV}
                className="flex items-center gap-1.5 px-3 py-2 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] text-xs sm:text-sm font-medium rounded-lg transition-colors"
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
                    ? 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C0E1B] dark:text-[#E8D9C4] shadow-sm'
                    : 'bg-white dark:bg-stone-700 text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-600 hover:bg-stone-50 dark:hover:bg-stone-600'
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
                color="bg-[#F1ECE3] dark:bg-[#2A231D]"
                loading={false}
              />
              <KpiCard
                icon={IndianRupee}
                label="Total Value"
                value={fmtINR(totalValue)}
                color="bg-[hsl(var(--success))]"
                loading={false}
              />
              <KpiCard
                icon={CheckCircle2}
                label="Delivered"
                value={fmtNum(deliveredCount)}
                color="bg-[#F1ECE3] dark:bg-[#2A231D]"
                loading={false}
              />
              <KpiCard
                icon={Clock}
                label="Pending Value"
                value={fmtINR(pendingValue)}
                color="bg-[#B58A3A]"
                loading={false}
              />
            </>
          )}
        </div>

        {/* ── Two-column grid (charts side-by-side on desktop) ── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

          {/* By Status */}
          <div className="bg-white dark:bg-stone-800 rounded-xl shadow-sm border border-stone-200 dark:border-stone-700 p-4 sm:p-6">
            <SectionTitle>Orders by Status</SectionTitle>
            {ordersLoading ? (
              <div className="space-y-3">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-24 h-4 bg-stone-200 dark:bg-stone-700 animate-pulse rounded" />
                    <div className="flex-1 h-4 bg-stone-200 dark:bg-stone-700 animate-pulse rounded-full" />
                    <div className="w-16 h-4 bg-stone-200 dark:bg-stone-700 animate-pulse rounded" />
                  </div>
                ))}
              </div>
            ) : (
              <StatusBarChart data={statusBars} total={statusTotal} />
            )}
            {summary && !ordersLoading && (
              <div className="mt-4 pt-4 border-t border-stone-100 dark:border-stone-700 grid grid-cols-3 gap-2 text-center">
                <div>
                  <p className="text-xs text-stone-500 dark:text-stone-400">Overdue</p>
                  <p className="text-lg font-bold text-destructive">{summary.overdue}</p>
                </div>
                <div>
                  <p className="text-xs text-stone-500 dark:text-stone-400">Due This Week</p>
                  <p className="text-lg font-bold text-[#7A591D] dark:text-[#C89B4B]">{summary.due_this_week}</p>
                </div>
                <div>
                  <p className="text-xs text-stone-500 dark:text-stone-400">Active</p>
                  <p className="text-lg font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{summary.active_orders_count}</p>
                </div>
              </div>
            )}
          </div>

          {/* Top 5 Item Types */}
          <div className="bg-white dark:bg-stone-800 rounded-xl shadow-sm border border-stone-200 dark:border-stone-700 p-4 sm:p-6">
            <SectionTitle>Top Item Types</SectionTitle>
            {ordersLoading ? (
              <div className="space-y-3">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-24 h-4 bg-stone-200 dark:bg-stone-700 animate-pulse rounded" />
                    <div className="flex-1 h-4 bg-stone-200 dark:bg-stone-700 animate-pulse rounded-full" />
                    <div className="w-12 h-4 bg-stone-200 dark:bg-stone-700 animate-pulse rounded" />
                  </div>
                ))}
              </div>
            ) : (
              <ItemTypeBarChart data={topTypes} />
            )}
          </div>
        </div>

        {/* ── By Purity Table ── */}
        <div className="bg-white dark:bg-stone-800 rounded-xl shadow-sm border border-stone-200 dark:border-stone-700 p-4 sm:p-6">
          <SectionTitle>Orders by Purity</SectionTitle>
          {ordersLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-10 bg-stone-100 dark:bg-stone-700 animate-pulse rounded" />
              ))}
            </div>
          ) : purityRows.length === 0 ? (
            <p className="text-sm text-stone-500 dark:text-stone-400 py-4 text-center">No data for this period</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-stone-700">
                    <th className="text-left py-2 px-3 font-semibold text-stone-700 dark:text-stone-300">Purity</th>
                    <th className="text-right py-2 px-3 font-semibold text-stone-700 dark:text-stone-300">Items</th>
                    <th className="text-right py-2 px-3 font-semibold text-stone-700 dark:text-stone-300">Est. Weight</th>
                  </tr>
                </thead>
                <tbody>
                  {purityRows.map(({ purity, orders: cnt, weight }) => (
                    <tr
                      key={purity}
                      className="border-b border-stone-100 dark:border-stone-700/50 hover:bg-stone-50 dark:hover:bg-stone-700/30 transition-colors"
                    >
                      <td className="py-2.5 px-3 font-medium text-stone-900 dark:text-white">{purity}</td>
                      <td className="py-2.5 px-3 text-right text-stone-700 dark:text-stone-300">{fmtNum(cnt)}</td>
                      <td className="py-2.5 px-3 text-right text-stone-700 dark:text-stone-300">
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
        <div className="bg-white dark:bg-stone-800 rounded-xl shadow-sm border border-stone-200 dark:border-stone-700 p-4 sm:p-6">
          <SectionTitle>Karigar Performance (Active Orders)</SectionTitle>
          {karigarLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-10 bg-stone-100 dark:bg-stone-700 animate-pulse rounded" />
              ))}
            </div>
          ) : !karigarAvailable ? (
            <div className="flex items-center gap-2 py-4 text-stone-500 dark:text-stone-400">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <p className="text-sm">Karigar data unavailable. Check back later.</p>
            </div>
          ) : karigarData.length === 0 ? (
            <p className="text-sm text-stone-500 dark:text-stone-400 py-4 text-center">No active karigar assignments</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-stone-700">
                    <th className="text-left py-2 px-3 font-semibold text-stone-700 dark:text-stone-300">Karigar</th>
                    <th className="text-right py-2 px-3 font-semibold text-stone-700 dark:text-stone-300">Assigned Items</th>
                    <th className="text-right py-2 px-3 font-semibold text-stone-700 dark:text-stone-300">Est. Weight (g)</th>
                  </tr>
                </thead>
                <tbody>
                  {karigarData.map((k) => (
                    <tr
                      key={k.karigar_id || k.karigar_name || 'unassigned'}
                      className="border-b border-stone-100 dark:border-stone-700/50 hover:bg-stone-50 dark:hover:bg-stone-700/30 transition-colors"
                    >
                      <td className="py-2.5 px-3 font-medium text-stone-900 dark:text-white">
                        {k.karigar_name || <span className="text-stone-500 dark:text-stone-400 italic">Unassigned</span>}
                      </td>
                      <td className="py-2.5 px-3 text-right text-stone-700 dark:text-stone-300">{fmtNum(k.items_count)}</td>
                      <td className="py-2.5 px-3 text-right text-stone-700 dark:text-stone-300">
                        {k.total_weight > 0 ? k.total_weight.toFixed(2) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-2 px-3">
                Showing active (booked / in-progress) orders only. Completed orders are excluded.
              </p>
            </div>
          )}
        </div>

        {/* ── Server-side sales analytics + pending collections ── */}
        <SalesAnalytics firmId={currentFirmId} fromDate={range.from_date} toDate={range.to_date} rangeLabel={range.label} />

        {/* ── Overdue Orders ── */}
        <div className="bg-white dark:bg-stone-800 rounded-xl shadow-sm border border-stone-200 dark:border-stone-700 p-4 sm:p-6">
          <div className="flex items-center justify-between mb-3">
            <SectionTitle>Overdue Orders</SectionTitle>
            {overdueFiltered.length > 0 && (
              <span className="text-xs font-medium bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] text-destructive px-2.5 py-1 rounded-full">
                {overdueFiltered.length} overdue
              </span>
            )}
          </div>

          {ordersLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 bg-stone-100 dark:bg-stone-700 animate-pulse rounded" />
              ))}
            </div>
          ) : overdueFiltered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 gap-2">
              <CheckCircle2 className="w-10 h-10 text-[hsl(var(--success))]" />
              <p className="text-sm text-stone-500 dark:text-stone-400 font-medium">No overdue orders</p>
              <p className="text-xs text-stone-500 dark:text-stone-400">All orders are on schedule for this period.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-stone-700">
                    <th className="text-left py-2 px-3 font-semibold text-stone-700 dark:text-stone-300">Order ID</th>
                    <th className="text-left py-2 px-3 font-semibold text-stone-700 dark:text-stone-300 hidden sm:table-cell">Customer</th>
                    <th className="text-center py-2 px-3 font-semibold text-stone-700 dark:text-stone-300">Due Date</th>
                    <th className="text-center py-2 px-3 font-semibold text-stone-700 dark:text-stone-300">Overdue By</th>
                    <th className="text-left py-2 px-3 font-semibold text-stone-700 dark:text-stone-300 hidden md:table-cell">Item</th>
                    <th className="text-right py-2 px-3 font-semibold text-stone-700 dark:text-stone-300">Action</th>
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
                        className="border-b border-stone-100 dark:border-stone-700/50 hover:bg-[hsl(var(--destructive)/0.08)] dark:hover:bg-[hsl(var(--destructive)/0.1)] transition-colors"
                      >
                        <td className="py-2.5 px-3 font-medium text-stone-900 dark:text-white whitespace-nowrap">
                          {o.order_number}
                        </td>
                        <td className="py-2.5 px-3 text-stone-700 dark:text-stone-300 hidden sm:table-cell truncate max-w-[140px]">
                          {o.customer_name}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="font-semibold text-destructive whitespace-nowrap">{dueDate}</span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] text-destructive whitespace-nowrap">
                            {daysOverdue}d
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-stone-600 dark:text-stone-400 hidden md:table-cell truncate max-w-[140px] capitalize">
                          {itemLabel}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            onClick={() => navigate(`/orders/${o.id}`)}
                            className="text-[#5C4A3F] dark:text-[#CBBBA9] hover:underline text-xs font-medium whitespace-nowrap"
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
