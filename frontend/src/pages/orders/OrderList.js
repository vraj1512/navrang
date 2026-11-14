import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { get, patch, getApiBase } from '../../utils/api';
import { useSecondFirm } from '../../contexts/SecondFirmContext';
import AppLayout from '../../components/AppLayout';
import BottomNavigation from '../../components/BottomNavigation';
import OrderPipeline from '../../components/OrderPipeline'; // OrderPipeline will be created by Agent 2
import {
  Search,
  Plus,
  RefreshCw,
  Calendar,
  Filter,
  ChevronDown,
  ChevronUp,
  Package,
  IndianRupee,
  User,
  Clock,
  CheckCircle2,
  Truck,
  Phone,
  FileText,
  MessageCircle,
  AlertCircle,
  X,
} from 'lucide-react';

// ─── Constants ────────────────────────────────────────────────────────────────

const DATE_FILTERS = [
  { label: 'All Time', value: '' },
  { label: 'Today',    value: 'today' },
  { label: 'This Week', value: 'week' },
  { label: 'This Month', value: 'month' },
  { label: 'Custom',   value: 'custom' },
];

const STATUS_FILTERS = [
  { label: 'All',         value: '' },
  { label: 'Booked',      value: 'booked' },
  { label: 'In Progress', value: 'in_progress' },
  { label: 'Ready',       value: 'ready' },
  { label: 'Delivered',   value: 'delivered' },
  { label: 'On Hold',     value: 'on_hold' },
  { label: 'Cancelled',   value: 'cancelled' },
];

const STATUS_EMPTY_MSG = {
  '':           'No orders found',
  'booked':     'No booked orders',
  'in_progress':'Nothing in progress',
  'ready':      'No orders ready for pickup',
  'delivered':  'No delivered orders',
  'on_hold':    'No orders on hold',
  'cancelled':  'No cancelled orders',
};

const PAGE_SIZE = 20;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getDateRange(filter) {
  const now = new Date();
  const fmt = d => d.toISOString().split('T')[0];
  switch (filter) {
    case 'today': return { from: fmt(now), to: fmt(now) };
    case 'week': {
      const d = new Date(now);
      d.setDate(d.getDate() - 7);
      return { from: fmt(d), to: fmt(now) };
    }
    case 'month': {
      const d = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: fmt(d), to: fmt(now) };
    }
    default: return { from: '', to: '' };
  }
}

const fmtCurrency = n =>
  `₹${(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

const fmtDate = dateStr => {
  if (!dateStr) return 'N/A';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(dateStr));
};

function statusBadgeClass(status) {
  const map = {
    booked:      'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] border-border',
    in_progress: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border-[#D9C9A8] dark:border-[#4A3D2A]',
    ready:       'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] border-[hsl(var(--success)/0.3)]',
    delivered:   'bg-stone-100 text-stone-600 dark:text-stone-300 border-stone-200',
    on_hold:     'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border-[#D9C9A8] dark:border-[#4A3D2A]',
    cancelled:   'bg-[hsl(var(--destructive)/0.08)] text-destructive border-[hsl(var(--destructive)/0.3)]',
  };
  return map[status] || 'bg-stone-100 text-stone-600 dark:text-stone-300 border-stone-200';
}

function statusLabel(status) {
  const map = {
    booked:      'Booked',
    in_progress: 'In Progress',
    ready:       'Ready',
    delivered:   'Delivered',
    on_hold:     'On Hold',
    cancelled:   'Cancelled',
  };
  return map[status] || status;
}

/**
 * Returns urgency color for due date:
 *  - red if overdue
 *  - amber if today
 *  - green if future
 */
function dueDateClass(dateStr) {
  if (!dateStr) return 'text-stone-500 dark:text-stone-400';
  const due  = new Date(dateStr);
  const now  = new Date();
  const todayStr = now.toISOString().split('T')[0];
  const dueStr   = due.toISOString().split('T')[0];
  if (dueStr < todayStr) return 'text-destructive font-semibold';
  if (dueStr === todayStr) return 'text-[#7A591D] dark:text-[#C89B4B] font-semibold';
  return 'text-[hsl(var(--success))]';
}

// ─── OrderCard ────────────────────────────────────────────────────────────────

function OrderCard({ order, onRefresh }) {
  const navigate = useNavigate();
  // IE1 firm badge below needs this; without it the whole /orders page
  // crashes with "currentFirmId is not defined" as soon as one order renders.
  const { currentFirmId } = useSecondFirm();
  const [expanded, setExpanded] = useState(false);
  const [markingReady, setMarkingReady] = useState(false);

  const handleMarkReady = async (e) => {
    e.stopPropagation();
    if (!window.confirm(`Mark order ${order.order_number} as Ready for pickup?`)) return;
    try {
      setMarkingReady(true);
      await patch(`/orders/${order.id}/status?new_status=ready`);
      toast.success('Order marked as Ready');
      onRefresh();
    } catch (err) {
      toast.error(err?.sanitizedMessage || 'Failed to update status');
    } finally {
      setMarkingReady(false);
    }
  };

  const handlePrintReceipt = (e) => {
    e.stopPropagation();
    const base = getApiBase();
    window.open(`${base}/orders/${order.id}/pdf`, '_blank');
  };

  const handleWhatsApp = (e) => {
    e.stopPropagation();
    const phone = (order.customer_phone || '').replace(/\D/g, '');
    if (!phone) { toast.error('No phone number for this customer'); return; }
    const text = encodeURIComponent(
      `Hello ${order.customer_name}, your order ${order.order_number} is ready for pickup. Please visit the store at your convenience. - Navrang Jewellers`
    );
    window.open(`https://wa.me/91${phone}?text=${text}`, '_blank');
  };

  const paidAmount  = order.total_paid || 0;
  const totalAmount = order.grand_total || 0;
  const balance     = order.balance_remaining ?? (totalAmount - paidAmount);
  const advance     = order.advance_amount || 0;

  return (
    <div
      className="bg-card border border-stone-200 rounded-xl shadow-sm hover:border-[hsl(var(--success)/0.3)] hover:shadow-md transition-colors cursor-pointer overflow-hidden"
      onClick={() => setExpanded(v => !v)}
    >
      {/* ── Collapsed row ─────────────────────────────── */}
      <div className="p-3 md:p-4">
        <div className="flex items-start justify-between gap-2">
          {/* Left: avatar + name + order# */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="flex-shrink-0 w-9 h-9 bg-[hsl(var(--success)/0.08)] rounded-full flex items-center justify-center">
              <span className="text-[hsl(var(--success))] font-bold text-sm">
                {order.customer_name?.charAt(0)?.toUpperCase() || '?'}
              </span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-stone-900 dark:text-stone-100 text-sm truncate">
                  {order.customer_name || 'Unknown'}
                </span>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusBadgeClass(order.status)}`}
                >
                  {statusLabel(order.status)}
                </span>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                {order.order_number}
                {currentFirmId === 'IE1' && (
                  <span className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold ${order.firm_id === 'IE1' ? 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]' : 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]'}`}>
                    {order.firm_id === 'IE1' ? 'IE1' : 'NJ'}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Right: total + chevron */}
          <div className="flex items-center gap-2 flex-shrink-0">
            <div className="text-right">
              <p className="text-sm font-bold text-stone-900 dark:text-stone-100">{fmtCurrency(totalAmount)}</p>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                {order.total_items_count ?? (order.items?.length ?? 0)} item{(order.total_items_count ?? (order.items?.length ?? 0)) !== 1 ? 's' : ''}
              </p>
            </div>
            {expanded
              ? <ChevronUp size={16} className="text-stone-500 dark:text-stone-400" />
              : <ChevronDown size={16} className="text-stone-500 dark:text-stone-400" />
            }
          </div>
        </div>

        {/* Due date row */}
        <div className="flex items-center gap-3 mt-2 text-xs">
          <div className="flex items-center gap-1 text-stone-500 dark:text-stone-400">
            <Calendar size={12} />
            <span>Due: <span className={dueDateClass(order.expected_delivery_date)}>{fmtDate(order.expected_delivery_date)}</span></span>
          </div>
          {order.payment_percentage != null && (
            <div className="ml-auto bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] px-2 py-0.5 rounded-full text-[11px] font-semibold">
              {Math.round(order.payment_percentage)}% paid
            </div>
          )}
        </div>
      </div>

      {/* ── Expanded section ──────────────────────────── */}
      {expanded && (
        <div
          className="border-t border-stone-100 bg-stone-50"
          onClick={e => e.stopPropagation()}
        >
          {/* Items list */}
          {order.items && order.items.length > 0 && (
            <div className="px-3 md:px-4 pt-3 pb-2">
              <p className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wide mb-1.5">Items</p>
              <div className="space-y-1.5">
                {order.items.map((item, idx) => (
                  <div
                    key={item.id || idx}
                    className="flex items-center justify-between text-xs bg-card rounded-lg px-3 py-2 border border-stone-100"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Package size={12} className="text-[hsl(var(--success))] flex-shrink-0" />
                      <span className="text-stone-800 dark:text-stone-100 truncate">
                        {item.item_type || item.type || 'Item'}
                        {item.purity ? ` · ${item.purity}` : ''}
                        {item.net_weight_grams ? ` · ${item.net_weight_grams}g` : ''}
                      </span>
                    </div>
                    {item.karigar_name && (
                      <span className="text-stone-500 dark:text-stone-400 flex-shrink-0 ml-2">
                        {item.karigar_name}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Payment summary */}
          <div className="px-3 md:px-4 py-2 grid grid-cols-3 gap-2 text-center">
            <div className="bg-card rounded-lg px-2 py-1.5 border border-stone-100">
              <p className="text-[10px] text-stone-500 dark:text-stone-400 mb-0.5">Total</p>
              <p className="text-xs font-bold text-stone-900 dark:text-stone-100">{fmtCurrency(totalAmount)}</p>
            </div>
            <div className="bg-card rounded-lg px-2 py-1.5 border border-stone-100">
              <p className="text-[10px] text-[hsl(var(--success))] mb-0.5">Paid</p>
              <p className="text-xs font-bold text-[hsl(var(--success))]">{fmtCurrency(paidAmount)}</p>
            </div>
            <div className="bg-card rounded-lg px-2 py-1.5 border border-stone-100">
              <p className="text-[10px] text-[#7A591D] dark:text-[#C89B4B] mb-0.5">Balance</p>
              <p className="text-xs font-bold text-[#7A591D] dark:text-[#C89B4B]">{fmtCurrency(balance)}</p>
            </div>
          </div>

          {/* Due date with urgency */}
          <div className="px-3 md:px-4 py-2 flex items-center gap-1.5 text-xs">
            <Clock size={12} className="text-stone-500 dark:text-stone-400" />
            <span className="text-stone-500 dark:text-stone-400">Delivery date:</span>
            <span className={dueDateClass(order.expected_delivery_date)}>
              {fmtDate(order.expected_delivery_date)}
            </span>
            {order.expected_delivery_date && (() => {
              const today = new Date().toISOString().split('T')[0];
              const due   = new Date(order.expected_delivery_date).toISOString().split('T')[0];
              if (due < today) return <span className="flex items-center gap-0.5 text-destructive ml-1"><AlertCircle size={11} /> Overdue</span>;
              if (due === today) return <span className="text-[#7A591D] dark:text-[#C89B4B] ml-1">Due today</span>;
              return null;
            })()}
          </div>

          {/* Action buttons */}
          <div className="px-3 md:px-4 pb-3 flex items-center gap-2 flex-wrap">
            <button
              onClick={() => navigate(`/orders/${order.id}`)}
              className="touch-manipulation flex items-center gap-1.5 px-3 py-2 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] active:bg-green-800 text-white text-xs font-semibold rounded-lg transition-colors"
            >
              <FileText size={13} />
              View Details
            </button>

            {order.status === 'in_progress' && (
              <button
                onClick={handleMarkReady}
                disabled={markingReady}
                className="touch-manipulation flex items-center gap-1.5 px-3 py-2 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] active:bg-[#F1ECE3] dark:active:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] text-xs font-semibold rounded-lg transition-colors disabled:opacity-60"
              >
                <CheckCircle2 size={13} />
                {markingReady ? 'Updating…' : 'Mark Ready'}
              </button>
            )}

            <button
              onClick={handlePrintReceipt}
              className="touch-manipulation flex items-center gap-1.5 px-3 py-2 border border-stone-200 bg-card hover:bg-stone-50 active:bg-stone-100 text-stone-700 dark:text-stone-300 text-xs font-semibold rounded-lg transition-colors"
            >
              <FileText size={13} />
              Print Receipt
            </button>

            {order.status === 'ready' && (
              <button
                onClick={handleWhatsApp}
                className="touch-manipulation flex items-center gap-1.5 px-3 py-2 border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] hover:bg-[hsl(var(--success)/0.08)] active:bg-green-200 text-[hsl(var(--success))] text-xs font-semibold rounded-lg transition-colors"
              >
                <MessageCircle size={13} />
                WhatsApp
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── OrderList ────────────────────────────────────────────────────────────────

export default function OrderList() {
  const navigate  = useNavigate();
  const location  = useLocation();
  const { currentFirmId } = useSecondFirm();

  // Initialise status filter from URL query param if present
  const initStatus = () => {
    const params = new URLSearchParams(location.search);
    return params.get('status') || '';
  };

  const [orders,       setOrders]      = useState([]);
  const [loading,      setLoading]     = useState(true);
  const [search,       setSearch]      = useState('');
  const [showSearch,   setShowSearch]  = useState(false);
  const [statusFilter, setStatusFilter]= useState(initStatus);
  const [dateFilter,   setDateFilter]  = useState('');
  const [customFrom,   setCustomFrom]  = useState('');
  const [customTo,     setCustomTo]    = useState('');
  const [page,         setPage]        = useState(1);
  const [total,        setTotal]       = useState(0);

  const reqIdRef = useRef(0);

  const totalPages = Math.ceil(total / PAGE_SIZE);
  const hasMore    = page < totalPages;

  // ── Fetch ──────────────────────────────────────────────────────────────────

  const fetchOrders = useCallback(async (resetPage = false) => {
    const myReqId = ++reqIdRef.current;
    try {
      setLoading(true);

      const currentPage = resetPage ? 1 : page;
      const params = new URLSearchParams({
        page:      String(currentPage),
        page_size: String(PAGE_SIZE),
      });

      if (statusFilter) params.append('status', statusFilter);
      if (search.trim()) params.append('customer_name', search.trim());

      // Date range — backend param names: from_date / to_date
      const range = dateFilter === 'custom'
        ? { from: customFrom, to: customTo }
        : getDateRange(dateFilter);
      if (range.from) params.append('from_date', range.from);
      if (range.to)   params.append('to_date',   range.to);

      params.append('firm_id', currentFirmId);

      const res  = await get(`/orders?${params.toString()}`);
      if (myReqId !== reqIdRef.current) return; // stale
      const data = res.data || res;
      setOrders(data.orders || []);
      setTotal(data.total || 0);
      if (resetPage) setPage(1);
    } catch (err) {
      if (myReqId !== reqIdRef.current) return;
      toast.error('Failed to load orders');
    } finally {
      if (myReqId === reqIdRef.current) setLoading(false);
    }
  }, [page, statusFilter, dateFilter, customFrom, customTo, search, currentFirmId]);

  // Fetch when page or filter changes
  useEffect(() => {
    fetchOrders();
  }, [page, statusFilter, dateFilter, customFrom, customTo]); // eslint-disable-line

  // Debounced search — reset to page 1
  const isSearchMount = useRef(true);
  useEffect(() => {
    if (isSearchMount.current) { isSearchMount.current = false; return; }
    const t = setTimeout(() => {
      setPage(1);
      fetchOrders(true);
    }, 300);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line

  // When status filter changes, reset page
  const handleStatusFilter = (value) => {
    setStatusFilter(value);
    setPage(1);
  };

  // When date filter changes, reset page
  const handleDateFilter = (value) => {
    setDateFilter(value);
    setPage(1);
  };

  const handleRefresh = () => {
    setPage(1);
    fetchOrders(true);
  };

  // Count by status from current results (approximate badge counts)
  const counts = orders.reduce((acc, o) => {
    acc[o.status] = (acc[o.status] || 0) + 1;
    return acc;
  }, {});

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <AppLayout>
      {/* Order pipeline nav */}
      <OrderPipeline />

      {/* ── Desktop header ─────────────────────────────────────────────────── */}
      <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-stone-100 bg-card">
        <div>
          <h1 className="font-display font-bold text-stone-900 dark:text-stone-100 text-xl">Orders</h1>
          <p className="text-sm text-stone-500 dark:text-stone-400">{total} total records</p>
        </div>
        <div className="flex items-center gap-3">
          {/* Desktop search */}
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by customer name…"
              className="pl-9 pr-4 py-2 border border-stone-200 rounded-xl text-sm w-64 focus:outline-none focus:ring-2 focus:ring-ring focus:border-[hsl(var(--success)/0.3)]"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400 hover:text-stone-600 dark:hover:text-stone-300"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <button
            onClick={() => navigate('/orders/new')}
            className="flex items-center gap-2 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white px-4 py-2 rounded-xl text-sm font-semibold transition-colors"
          >
            <Plus size={16} /> New Order
          </button>
        </div>
      </div>

      {/* ── Mobile header ──────────────────────────────────────────────────── */}
      <div className="md:hidden">
        <div className="flex items-center justify-between px-4 py-3 bg-card border-b border-stone-100">
          <span className="font-bold text-stone-900 dark:text-stone-100 text-base">Orders</span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowSearch(v => !v)}
              className="touch-manipulation w-9 h-9 border border-stone-200 rounded-xl flex items-center justify-center active:bg-stone-100"
              aria-label="Toggle search"
            >
              <Search size={15} className="text-stone-600 dark:text-stone-300" />
            </button>
            <button
              onClick={handleRefresh}
              className="touch-manipulation w-9 h-9 border border-stone-200 rounded-xl flex items-center justify-center active:bg-stone-100"
              aria-label="Refresh orders"
            >
              <RefreshCw size={15} className={`text-stone-600 dark:text-stone-300 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => navigate('/orders/new')}
              className="touch-manipulation bg-[hsl(var(--success))] text-white text-sm font-semibold px-3 py-2 rounded-xl flex items-center gap-1 active:bg-[hsl(var(--success))]"
            >
              <Plus size={14} /> New
            </button>
          </div>
        </div>

        {/* Mobile search bar */}
        {showSearch && (
          <div className="px-4 py-2 bg-card border-b border-stone-100">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" />
              <input
                autoFocus
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search by customer name…"
                className="w-full pl-9 pr-9 py-2 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── Filters ────────────────────────────────────────────────────────── */}
      <div className="px-4 md:px-6 py-3 bg-card border-b border-stone-100">
        {/* Status pills */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar mb-2.5">
          {STATUS_FILTERS.map(f => {
            const cnt = f.value === '' ? total : (counts[f.value] || 0);
            return (
              <button
                key={f.value}
                onClick={() => handleStatusFilter(f.value)}
                className={`flex-shrink-0 flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${
                  statusFilter === f.value
                    ? 'bg-stone-800 text-white'
                    : 'bg-white border border-stone-200 text-stone-600 dark:text-stone-300 hover:bg-stone-50'
                }`}
              >
                {f.label}
                {f.value === '' && total > 0 && (
                  <span className="text-xs opacity-70">{total}</span>
                )}
                {f.value !== '' && cnt > 0 && (
                  <span className={`text-[11px] px-1.5 py-0 rounded-full font-bold ${
                    statusFilter === f.value ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-600 dark:text-stone-300'
                  }`}>{cnt}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* Date filter pills */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar items-center">
          <Calendar size={14} className="text-stone-500 dark:text-stone-400 flex-shrink-0" />
          {DATE_FILTERS.map(f => (
            <button
              key={f.value}
              onClick={() => handleDateFilter(f.value)}
              className={`flex-shrink-0 px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                dateFilter === f.value
                  ? 'bg-[hsl(var(--success))] text-white'
                  : 'bg-white border border-stone-200 text-stone-500 dark:text-stone-400 hover:bg-stone-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Custom date range inputs */}
        {dateFilter === 'custom' && (
          <div className="flex flex-col sm:flex-row gap-2 mt-2.5 sm:items-center">
            <input
              type="date"
              value={customFrom}
              onChange={e => setCustomFrom(e.target.value)}
              className="w-full sm:w-auto border border-stone-200 rounded-lg px-2 py-2 text-sm touch-manipulation focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <span className="text-xs text-stone-500 dark:text-stone-400 hidden sm:block">to</span>
            <input
              type="date"
              value={customTo}
              onChange={e => setCustomTo(e.target.value)}
              className="w-full sm:w-auto border border-stone-200 rounded-lg px-2 py-2 text-sm touch-manipulation focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        )}
      </div>

      {/* ── Body ───────────────────────────────────────────────────────────── */}
      <div className="px-4 md:px-6 py-3 pb-24 md:pb-8">
        {/* Loading skeleton */}
        {loading && orders.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-stone-500 dark:text-stone-400">
            <RefreshCw size={24} className="animate-spin mb-3" />
            <span className="text-sm">Loading orders…</span>
          </div>
        )}

        {/* Empty state */}
        {!loading && orders.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-stone-500 dark:text-stone-400">
            <div className="w-16 h-16 rounded-full bg-stone-100 flex items-center justify-center mb-4">
              <Package size={28} className="text-[hsl(var(--success))]" />
            </div>
            <p className="text-sm font-semibold text-stone-700 dark:text-stone-300">
              {STATUS_EMPTY_MSG[statusFilter] || 'No orders found'}
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
              {search ? 'Try a different customer name' : 'Book a new order to get started'}
            </p>
            <button
              onClick={() => navigate('/orders/new')}
              className="mt-4 flex items-center gap-2 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white px-4 py-2 rounded-xl text-sm font-semibold transition-colors"
            >
              <Plus size={15} />
              Create Order
            </button>
          </div>
        )}

        {/* Order cards */}
        {orders.length > 0 && (
          <div className="flex flex-col gap-2.5">
            {orders.map(order => (
              <OrderCard
                key={order.id}
                order={order}
                onRefresh={handleRefresh}
              />
            ))}
          </div>
        )}

        {/* Load More / Pagination */}
        {totalPages > 1 && orders.length > 0 && (
          <div className="flex items-center justify-center gap-3 mt-6">
            <button
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
              className="px-3 py-1.5 text-sm font-medium rounded-lg border border-stone-200 disabled:opacity-40 hover:bg-stone-50 transition-colors"
            >
              Previous
            </button>
            <span className="text-sm text-stone-500 dark:text-stone-400">
              Page {page} of {totalPages}
            </span>
            <button
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={!hasMore}
              className="px-3 py-1.5 text-sm font-medium rounded-lg border border-stone-200 disabled:opacity-40 hover:bg-stone-50 transition-colors"
            >
              Next
            </button>
          </div>
        )}
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
