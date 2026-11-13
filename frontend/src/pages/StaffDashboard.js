import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { toast } from 'sonner';
import { Card } from '../components/ui/card';
import { get } from '../utils/api';
import GlobalSearch from '../components/GlobalSearch';
import NotificationSystem from '../components/NotificationSystem';
import AppLayout from '../components/AppLayout';
import {
  Package, Users, HandCoins, BarChart3, Bell, LogOut, IndianRupee,
  PlusCircle, Sparkles, Moon, Sun, Camera,
  LayoutGrid, Activity, ShoppingCart, Truck, FileText,
  Clock, CheckCircle, AlertCircle, ArrowLeft, CreditCard, Coins, Wallet
} from 'lucide-react';

/**
 * Staff Dashboard - Role-based dashboard for staff users
 * Shows pending approvals, quick actions, and recent activity
 */
const StaffDashboard = () => {
  const navigate = useNavigate();
  const { user, logout, hasModuleAccess } = useAuth();
  const { currentFirmId } = useSecondFirm();

  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    if (saved !== null) return saved === 'true';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  // Staff-specific stats
  const [stats, setStats] = useState({
    pendingApprovals: 0,
    todayEntries: 0,
    todayOrders: 0,
    pendingSettlements: 0
  });

  const [recentActivity, setRecentActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  // A failed request must never look like "nothing pending". Track it per widget.
  const [errors, setErrors] = useState({});
  const [retryToken, setRetryToken] = useState(0);

  // Delivery status state
  const [deliveryStatus, setDeliveryStatus] = useState({
    pending: { settlements: [], supplier_returns: [], total: 0 },
    recently_delivered: { settlements: [], supplier_returns: [] }
  });
  const [loadingDelivery, setLoadingDelivery] = useState(false);
  const requestId = useRef(0);

  // Today's KPI — shown if user has today_summary module access
  const [todaySummary, setTodaySummary] = useState(null);
  const showKPI = hasModuleAccess('today_summary');

  // Staff navigation modules - all available modules (filtered by permission below)
  const allStaffModules = [
    { label: 'POS / Billing', path: '/pos', icon: IndianRupee, color: ' ', desc: 'Create invoices', module: 'billing.create' },
    { label: 'Invoices', path: '/invoices', icon: FileText, color: ' ', desc: 'View all invoices', module: 'billing.view' },
    { label: 'Advance Money', path: '/advance-money', icon: Wallet, color: ' ', desc: 'Customer advance deposits', module: 'customer_finance' },
    // Core modules
    { label: 'My Orders', path: '/orders', icon: Package, color: ' ', desc: 'View and manage orders', module: 'orders' },
    { label: 'Karigar View', path: '/orders/karigar', icon: Users, color: ' ', desc: 'Karigar assigned work', module: 'orders' },
    { label: 'Order Reports', path: '/orders/reports', icon: BarChart3, color: ' ', desc: 'Order trends & performance', module: 'orders' },
    { label: 'Jewellery Entries', path: '/jewellery-entry', icon: Sparkles, color: ' ', desc: 'Stock entries history', module: 'jewellery' },
    { label: 'Jewellery Card', path: '/jewellery-card', icon: Camera, color: ' ', desc: 'Create & share jewellery cards', module: 'jewellery' },
    { label: 'Settlements', path: '/settlement', icon: HandCoins, color: ' ', desc: 'Supplier settlements', module: 'settlements' },
    { label: 'Customers', path: '/customers', icon: Users, color: ' ', desc: 'Customer database', module: 'customers' },
    { label: 'Parcel Delivery', path: '/parcel-delivery', icon: Truck, color: ' ', desc: 'Track & manage deliveries', module: null },
    { label: 'Ledger', path: '/ledger', icon: BarChart3, color: ' ', desc: 'Account ledger', module: 'ledger' },
    { label: 'Supplier Returns', path: '/supplier-returns', icon: ArrowLeft, color: ' ', desc: 'Return items to suppliers', module: 'settlements' },
    { label: 'Dues & Reminders', path: '/payment-reminders', icon: Bell, color: ' ', desc: 'Manage customer dues', module: ['installments', 'customers'] },
    { label: 'Customer Debits', path: '/customer-debits', icon: CreditCard, color: ' ', desc: 'Manage customer debits', module: 'customers' },
    { label: 'Gold Inventory', path: '/inventory', icon: Coins, color: ' ', desc: 'Gold stock management', module: 'inventory' },
    { label: 'Cash Flow', path: '/cash-flow', icon: Wallet, color: ' ', desc: 'Track money across accounts', module: 'cash_flow' }
  ];

  // Filter modules based on user's allowed_modules
  const canAccess = (module) => !module || (Array.isArray(module)
    ? module.some(hasModuleAccess)
    : hasModuleAccess(module));
  const staffModules = allStaffModules.filter(({ module }) => canAccess(module));
  const canManageApprovals = hasModuleAccess('approvals_manage');
  // Money figures are owner-only: staff see counts and queues, never rupee totals.
  const isOwner = user?.role === 'admin';

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  const toggleDarkMode = () => {
    const newMode = !darkMode;
    setDarkMode(newMode);
    localStorage.setItem('darkMode', newMode.toString());
  };

  const handleLogout = async () => {
    await logout();
    toast.success('Logged out successfully');
    navigate('/login', { replace: true });
  };

  // Fetch staff-specific data — refetch when firm switches (NJ <-> IE1)
  // so stats/activity reflect the active firm instead of staying stale.
  useEffect(() => {
    fetchStaffData();
  }, [currentFirmId, retryToken]);

  const fetchStaffData = async () => {
    setLoading(true);
    setErrors({});
    const currentRequest = ++requestId.current;
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date());
    const date = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const today = `${date.year}-${date.month}-${date.day}`;
    const isCurrentRequest = () => requestId.current === currentRequest;
    const markOk = (key) => setErrors(prev => (prev[key] ? { ...prev, [key]: false } : prev));
    const markFail = (key) => setErrors(prev => (prev[key] ? prev : { ...prev, [key]: true }));

    // Run all independent fetches CONCURRENTLY instead of one-after-another.
    // On the staff Android phones this was a 6-request waterfall — each await
    // blocked the next — which dominated the slow first screen. Promise.all
    // fires them together; each updates its own slice of state as it resolves.
    const tasks = [];

    if (canManageApprovals) {
      tasks.push(
        get('/approvals/count', { params: { firm_id: currentFirmId } })
          .then(r => { if (isCurrentRequest()) { setStats(prev => ({ ...prev, pendingApprovals: r.data?.count || 0 })); markOk('approvals'); } })
          .catch(() => isCurrentRequest() && markFail('approvals'))
      );
    }

    if (canAccess('jewellery')) {
      tasks.push(
        get(`/jewellery-entries?start_date=${today}&end_date=${today}&page_size=1`)
          .then(r => { if (isCurrentRequest()) { setStats(prev => ({ ...prev, todayEntries: r.data?.total || 0 })); markOk('entries'); } })
          .catch(() => isCurrentRequest() && markFail('entries'))
      );
    }

    if (canAccess('orders')) {
      tasks.push(
        get(`/orders?from_date=${today}&to_date=${today}&page_size=1`)
          .then(r => { if (isCurrentRequest()) { setStats(prev => ({ ...prev, todayOrders: r.data?.total || 0 })); markOk('orders'); } })
          .catch(() => isCurrentRequest() && markFail('orders'))
      );
    }

    tasks.push(
      get('/analytics/recent-activity', { params: { limit: 5, firm_id: currentFirmId } })
        .then(r => { if (isCurrentRequest()) { setRecentActivity(r.data?.activity || []); markOk('activity'); } })
        .catch(() => isCurrentRequest() && markFail('activity'))
    );

    if (showKPI) {
      tasks.push(
        Promise.all([
          get('/billing/today-stats', { params: { firm_id: currentFirmId } }).catch(() => ({ data: {} })),
          get('/analytics/dashboard-metrics', { params: { firm_id: currentFirmId } }).catch(() => ({ data: {} })),
        ]).then(([statsRes, metricsRes]) => {
          const s2 = statsRes.data || statsRes || {};
          const m2 = metricsRes.data || metricsRes || {};
          if (!isCurrentRequest()) return;
          setTodaySummary({
            todayCount: s2.today_count || 0,
            todayAmount: s2.today_amount || 0,
            cashPending: m2.total_cash_pending || 0,
            finePending: m2.total_fine_pending || 0,
          });
        }).catch(() => {})
      );
    }

    setLoadingDelivery(true);
    tasks.push(
      get('/delivery/status', { params: { firm_id: currentFirmId } })
        .then(r => isCurrentRequest() && setDeliveryStatus(r.data || {
          pending: { settlements: [], supplier_returns: [], total: 0 },
          recently_delivered: { settlements: [], supplier_returns: [] }
        }))
        .then(() => markOk('delivery'))
        .catch(e => { console.error('Error fetching delivery status:', e); markFail('delivery'); })
        .finally(() => isCurrentRequest() && setLoadingDelivery(false))
    );

    try {
      await Promise.all(tasks);
    } catch (error) {
      console.error('Error fetching staff data:', error);
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  };

  // Search modules for GlobalSearch
  const searchModules = [
    { title: 'Quick Actions', modules: [
      { title: 'New Invoice', path: '/pos', module: 'billing.create' },
      { title: 'Jewellery Entry', path: '/jewellery-entry', module: 'jewellery' },
      { title: 'Customers', path: '/customers', module: 'customers' },
      { title: 'Settlement', path: '/settlement', module: 'settlements' },
    ].filter(({ module }) => canAccess(module))},
    { title: 'Modules', modules: staffModules.map(m => ({ title: m.label, path: m.path })) },
  ];

  // Staff quick actions - POS first (most used daily task)
  const allQuickActions = [
    { title: 'New Invoice', icon: IndianRupee, path: '/pos', color: ' ', desc: 'Create bill / POS', module: 'billing.create' },
    { title: 'Jewellery Entry', icon: Sparkles, path: '/jewellery-entry', color: ' ', desc: 'Add new stock', module: 'jewellery' },
    { title: 'Customers', icon: Users, path: '/customers', color: ' ', desc: 'Customer lookup', module: 'customers' },
    { title: 'Settlement', icon: HandCoins, path: '/settlement', color: ' ', desc: 'Supplier payment', module: 'settlements' },
    { title: 'New Order', icon: PlusCircle, path: '/orders/new', color: ' ', desc: 'Create order', module: 'orders' },
    { title: 'Parcel Delivery', icon: Truck, path: '/parcel-delivery', color: ' ', desc: 'Track deliveries', module: null }
  ];

  // Filter quick actions by allowed_modules (null = always visible)
  const quickActions = allQuickActions.filter(({ module }) => canAccess(module));

  // Format activity item for display
  const formatActivity = (item) => {
    const typeConfig = {
      entry: { icon: Sparkles, color: 'text-[#5C4A3F] dark:text-[#CBBBA9]', bg: 'bg-[#F1ECE3] dark:bg-muted' },
      settlement: { icon: HandCoins, color: 'text-[hsl(var(--success))]', bg: 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)]' },
      order: { icon: ShoppingCart, color: 'text-[#5C4A3F] dark:text-[#CBBBA9]', bg: 'bg-[#F1ECE3] dark:bg-muted' },
      approval: { icon: CheckCircle, color: 'text-[hsl(var(--success))]', bg: 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)]' }
    };

    const config = typeConfig[item.type] || typeConfig.entry;
    const Icon = config.icon;

    return {
      ...item,
      Icon,
      color: config.color,
      bg: config.bg
    };
  };

  // Navigate with scroll reset
  const handleNavigate = (path) => {
    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    navigate(path);
  };

  return (
    <AppLayout>
    <div className="min-h-screen bg-muted">
      {/* Header — with GlobalSearch + Notifications */}
      <div className="bg-card border-b border-stone-200 dark:border-stone-700 sticky top-0 z-50">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center">
                <LayoutGrid className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="text-base sm:text-lg font-bold text-stone-900 dark:text-white">{user?.full_name || 'Staff'}</h1>
                <p className="text-[10px] sm:text-xs text-stone-500 dark:text-stone-400">
                  {new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
                </p>
              </div>
            </div>
            <div className="flex-1 mx-3 hidden sm:block max-w-md">
              <GlobalSearch modules={searchModules} />
            </div>
            <div className="flex items-center gap-1">
              <div className="sm:hidden">
                <GlobalSearch modules={searchModules} />
              </div>
              <NotificationSystem />
              <button onClick={toggleDarkMode} className="p-1.5 sm:p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors" title="Toggle theme">
                {darkMode ? <Sun className="w-4 h-4 sm:w-5 sm:h-5" /> : <Moon className="w-4 h-4 sm:w-5 sm:h-5" />}
              </button>
              <button onClick={handleLogout} className="p-1.5 sm:p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors" title="Logout">
                <LogOut className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24">

        {/* 1. PRIMARY CTA — New Invoice (POS) */}
        {canAccess('billing.create') && <button
          onClick={() => handleNavigate('/pos')}
          className="w-full mb-4 py-4 bg-[hsl(var(--success))] rounded-2xl flex items-center justify-center gap-3 active:scale-[0.98] transition-transform shadow-lg shadow-card"
        >
          <IndianRupee className="w-6 h-6 text-white" />
          <span className="text-white text-lg font-bold">New Invoice / POS</span>
        </button>}

        {/* 2. QUICK ACTIONS — Most-used buttons */}
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 mb-5">
          {quickActions.filter(a => a.path !== '/pos').map((action) => (
            <button
              key={action.path}
              onClick={() => handleNavigate(action.path)}
              className="group flex flex-col items-center justify-center p-3 bg-white dark:bg-stone-800 rounded-xl shadow-sm border border-stone-200 dark:border-stone-700 hover:shadow-md active:scale-[0.97] transition-colors"
            >
              <div className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center mb-1.5">
                <action.icon className="w-5 h-5 text-[#5C4A3F] dark:text-[#CBBBA9]" />
              </div>
              <span className="text-xs font-medium text-stone-900 dark:text-white text-center leading-tight">{action.title}</span>
            </button>
          ))}
        </div>

        {/* 3. TODAY'S KPI — If permitted */}
        {showKPI && todaySummary && (
          <div className="flex gap-2 mb-5 overflow-x-auto no-scrollbar">
            <div className="flex-1 bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] rounded-xl px-3 py-2.5 text-center min-w-0">
              <div className="text-[9px] font-bold tracking-wider text-[hsl(var(--success))] uppercase">Bills</div>
              <div className="text-lg font-bold text-[hsl(var(--success))]">{todaySummary.todayCount}</div>
            </div>
            {isOwner && <div className="flex-1 bg-[#F1ECE3] dark:bg-muted rounded-xl px-3 py-2.5 text-center min-w-0">
              <div className="text-[9px] font-bold tracking-wider text-[#5C4A3F] dark:text-[#CBBBA9] uppercase">Amount</div>
              <div className="text-lg font-bold text-[#5C4A3F] dark:text-[#A08D7B]">{`₹${(todaySummary.todayAmount || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`}</div>
            </div>}
            {isOwner && <div className="flex-1 bg-[#E9D9B4]/40 dark:bg-amber-900/30 rounded-xl px-3 py-2.5 text-center min-w-0">
              <div className="text-[9px] font-bold tracking-wider text-[#7A591D] dark:text-[#C89B4B] uppercase">Cash Due</div>
              <div className="text-lg font-bold text-[#7A591D] dark:text-[#C89B4B]">{`₹${(todaySummary.cashPending || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`}</div>
            </div>}
            {isOwner && <div className="flex-1 bg-[#F1ECE3] dark:bg-muted rounded-xl px-3 py-2.5 text-center min-w-0">
              <div className="text-[9px] font-bold tracking-wider text-[#5C4A3F] dark:text-[#CBBBA9] uppercase">Fine Due</div>
              <div className="text-lg font-bold text-[#5C4A3F] dark:text-[#A08D7B]">{`${(todaySummary.finePending || 0).toFixed(2)}g`}</div>
            </div>}
          </div>
        )}

        {/* Load failures must be visible: a broken request is not "nothing pending". */}
        {Object.values(errors).some(Boolean) && (
          <div role="alert" className="mb-4 flex items-center gap-3 rounded-xl border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] p-3 text-sm text-destructive dark:border-[hsl(var(--destructive)/0.3)] dark:bg-[hsl(var(--destructive)/0.1)]">
            <AlertCircle className="h-5 w-5 flex-shrink-0" />
            <span className="flex-1">Some numbers could not be loaded, so they show as — instead of 0.</span>
            <button
              type="button"
              onClick={() => setRetryToken(t => t + 1)}
              className="rounded-lg bg-destructive px-3 py-1.5 font-medium text-white"
            >
              Retry
            </button>
          </div>
        )}

        {/* 4. STATS CARDS — each count opens the queue it counts */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3 mb-5">
          {canManageApprovals && (
            <button type="button" onClick={() => handleNavigate('/notifications')} className="w-full text-left active:scale-[0.98] transition-transform">
              <Card className="bg-[#B58A3A] p-3 sm:p-4 text-white">
                <p className="text-[10px] sm:text-xs opacity-80 uppercase font-medium">Approvals</p>
                <p className="text-xl sm:text-2xl font-bold mt-1">{loading ? '...' : (errors.approvals ? '—' : stats.pendingApprovals)}</p>
              </Card>
            </button>
          )}
          {canAccess('jewellery') && (
            <button type="button" onClick={() => handleNavigate('/jewellery-entry')} className="w-full text-left active:scale-[0.98] transition-transform">
              <Card className="bg-primary p-3 sm:p-4 text-white">
                <p className="text-[10px] sm:text-xs opacity-80 uppercase font-medium">Today Entries</p>
                <p className="text-xl sm:text-2xl font-bold mt-1">{loading ? '...' : (errors.entries ? '—' : stats.todayEntries)}</p>
              </Card>
            </button>
          )}
          {canAccess('orders') && (
            <button type="button" onClick={() => handleNavigate('/orders')} className="w-full text-left active:scale-[0.98] transition-transform">
              <Card className="bg-primary p-3 sm:p-4 text-white">
                <p className="text-[10px] sm:text-xs opacity-80 uppercase font-medium">Today Orders</p>
                <p className="text-xl sm:text-2xl font-bold mt-1">{loading ? '...' : (errors.orders ? '—' : stats.todayOrders)}</p>
              </Card>
            </button>
          )}
          <button type="button" onClick={() => handleNavigate('/parcel-delivery')} className="w-full text-left active:scale-[0.98] transition-transform">
            <Card className="bg-[hsl(var(--success))] p-3 sm:p-4 text-white">
              <p className="text-[10px] sm:text-xs opacity-80 uppercase font-medium">Pending Deliveries</p>
              <p className="text-xl sm:text-2xl font-bold mt-1">{loadingDelivery ? '...' : (errors.delivery ? '—' : (deliveryStatus.pending?.total || 0))}</p>
            </Card>
          </button>
        </div>

        {/* 5. DELIVERY STATUS */}
        {(errors.delivery || deliveryStatus.pending.total > 0 || deliveryStatus.recently_delivered.settlements.length > 0 || deliveryStatus.recently_delivered.supplier_returns.length > 0) && (
          <div className="mb-6">
            <h3 className="text-lg font-semibold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
              <Truck className="w-5 h-5" />
              Delivery Status
              {loadingDelivery && <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-border"></div>}
            </h3>

            {errors.delivery && (
              <Card className="border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] p-4 text-sm text-destructive dark:border-[hsl(var(--destructive)/0.3)] dark:bg-[hsl(var(--destructive)/0.1)]">
                Deliveries could not be loaded. This is not the same as having none.
              </Card>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Pending Deliveries */}
              {deliveryStatus.pending.total > 0 && (
                <Card className="bg-muted border border-border p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="font-semibold text-[#5C4A3F] dark:text-[#A08D7B] flex items-center gap-2">
                      <Clock className="w-4 h-4" />
                      Pending Deliveries
                    </h4>
                    <span className="bg-[#F1ECE3] dark:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] text-sm px-2 py-0.5 rounded-full">
                      {deliveryStatus.pending.total}
                    </span>
                  </div>
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {deliveryStatus.pending.settlements.slice(0, 3).map((s) => (
                      <div key={s.id} className="flex items-center justify-between text-sm bg-white/50 dark:bg-stone-800/50 rounded-lg p-2">
                        <span className="font-medium text-stone-800 dark:text-stone-200">{s.supplier_name}</span>
                        <span className="text-stone-500 dark:text-stone-400">{s.amount?.toFixed(3)}g</span>
                      </div>
                    ))}
                    {deliveryStatus.pending.supplier_returns.slice(0, 3).map((s) => (
                      <div key={s.id} className="flex items-center justify-between text-sm bg-white/50 dark:bg-stone-800/50 rounded-lg p-2">
                        <span className="font-medium text-stone-800 dark:text-stone-200">{s.supplier_name}</span>
                        <span className="text-stone-500 dark:text-stone-400">{s.fine_metal_returned?.toFixed(3)}g</span>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              {/* Recently Confirmed */}
              {(deliveryStatus.recently_delivered.settlements.length > 0 || deliveryStatus.recently_delivered.supplier_returns.length > 0) && (
                <Card className="bg-[hsl(var(--success)/0.08)] border border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="font-semibold text-[hsl(var(--success))] flex items-center gap-2">
                      <CheckCircle className="w-4 h-4" />
                      Recently Confirmed
                    </h4>
                  </div>
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {deliveryStatus.recently_delivered.settlements.slice(0, 3).map((s) => (
                      <div key={s.id} className="flex items-center justify-between text-sm bg-white/50 dark:bg-stone-800/50 rounded-lg p-2">
                        <div>
                          <span className="font-medium text-stone-800 dark:text-stone-200">{s.supplier_name}</span>
                          <p className="text-xs text-stone-500 dark:text-stone-400">by {s.delivery_confirmed_by}</p>
                        </div>
                        <span className="text-[hsl(var(--success))] text-xs">
                          {s.delivered_at ? new Date(s.delivered_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}
                        </span>
                      </div>
                    ))}
                    {deliveryStatus.recently_delivered.supplier_returns.slice(0, 3).map((s) => (
                      <div key={s.id} className="flex items-center justify-between text-sm bg-white/50 dark:bg-stone-800/50 rounded-lg p-2">
                        <div>
                          <span className="font-medium text-stone-800 dark:text-stone-200">{s.supplier_name}</span>
                          <p className="text-xs text-stone-500 dark:text-stone-400">by {s.delivery_confirmed_by}</p>
                        </div>
                        <span className="text-[hsl(var(--success))] text-xs">
                          {s.delivered_at ? new Date(s.delivered_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </div>
          </div>
        )}

        {/* Two Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* Left Column - Modules */}
          <div className="lg:col-span-2 space-y-6">
            <h3 className="text-lg font-semibold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
              <LayoutGrid className="w-5 h-5" />
              Your Modules
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              {staffModules.map((module) => (
                <button
                  key={module.path}
                  onClick={() => handleNavigate(module.path)}
                  className="group relative overflow-hidden bg-white dark:bg-stone-800 rounded-xl shadow-md border border-stone-200 dark:border-stone-700 hover:shadow-lg hover:border-border active:scale-[0.98] transition-colors text-left"
                >
                  
                  <div className="relative p-4 sm:p-5">
                    <div className="w-12 h-12 rounded-xl bg-muted flex items-center justify-center mb-3">
                      <module.icon className="w-6 h-6 text-[#5C4A3F] dark:text-[#CBBBA9]" />
                    </div>
                    <p className="font-semibold text-stone-900 dark:text-white">{module.label}</p>
                    <p className="text-sm text-stone-500 dark:text-stone-400 line-clamp-1">{module.desc}</p>
                  </div>
                </button>
              ))}
            </div>

            {/* Pending Approvals Alert */}
            {canManageApprovals && stats.pendingApprovals > 0 && (
              <div className="bg-[#E9D9B4]/40 dark:bg-amber-900/20 border border-[#D9C9A8] dark:border-amber-800 rounded-xl p-4">
                <div className="flex items-center gap-3">
                  <AlertCircle className="w-6 h-6 text-[#7A591D] dark:text-[#C89B4B] flex-shrink-0" />
                  <div className="flex-1">
                    <p className="font-semibold text-[#7A591D] dark:text-amber-100">You have {stats.pendingApprovals} pending approval(s)</p>
                    <p className="text-sm text-[#7A591D] dark:text-[#C89B4B]">Your submissions are waiting for admin review</p>
                  </div>
                  <button
                    onClick={() => handleNavigate('/notifications')}
                    className="px-4 py-2 bg-[#B58A3A] hover:bg-amber-700 text-white rounded-lg text-sm font-medium transition-colors"
                  >
                    View
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Column - Recent Activity */}
          <div className="lg:col-span-1">
            <Card className="bg-card p-4 relative z-0">
              <h3 className="font-semibold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
                <Activity className="w-5 h-5" />
                Recent Activity
              </h3>

              {recentActivity.length > 0 ? (
                <div className="space-y-2">
                  {recentActivity.slice(0, 6).map((activity) => {
                    const formatted = formatActivity(activity);
                    return (
                      <div
                        key={activity.id}
                        className={`${formatted.bg} rounded-lg p-3 border border-transparent`}
                      >
                        <div className="flex items-center gap-2">
                          <div className={`p-1.5 rounded-lg ${formatted.color} bg-white dark:bg-stone-800`}>
                            <formatted.Icon className="h-3.5 w-3.5" />
                          </div>
                          <p className="flex-1 text-sm font-medium text-stone-800 dark:text-white line-clamp-2">
                            {activity.description}
                          </p>
                        </div>
                        <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 ml-8">
                          {activity.date && !isNaN(new Date(activity.date))
                            ? new Date(activity.date).toLocaleString('en-IN', {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit'
                              })
                            : ''}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : errors.activity ? (
                <div className="text-center py-8 text-stone-500 dark:text-stone-400">
                  <AlertCircle className="h-10 w-10 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">Activity could not be loaded</p>
                </div>
              ) : (
                <div className="text-center py-8 text-stone-500 dark:text-stone-400">
                  <Clock className="h-10 w-10 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">No recent activity</p>
                </div>
              )}

            </Card>
          </div>
        </div>
      </main>
    </div>
    </AppLayout>
  );
};

export default StaffDashboard;
