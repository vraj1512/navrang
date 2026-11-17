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
  Clock, CheckCircle, AlertCircle, ArrowLeft, ArrowRight, CreditCard, Coins, Wallet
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
      entry: { icon: Sparkles, color: 'text-muted-foreground' },
      settlement: { icon: HandCoins, color: 'text-[var(--nj-paid)]' },
      order: { icon: ShoppingCart, color: 'text-muted-foreground' },
      approval: { icon: CheckCircle, color: 'text-[var(--nj-paid)]' }
    };

    const config = typeConfig[item.type] || typeConfig.entry;
    const Icon = config.icon;

    return {
      ...item,
      Icon,
      color: config.color
    };
  };

  // Navigate with scroll reset
  const handleNavigate = (path) => {
    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    navigate(path);
  };

  // A monogram is quieter than a generic grid glyph and tells staff whose
  // screen this is at a glance.
  const initials = String(user?.full_name || 'Staff')
    .trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map((word) => word[0]).join('').toUpperCase();

  return (
    <AppLayout>
    <div className="min-h-screen bg-background">
      {/* Header — name, search, notifications, theme, logout */}
      <div
        className="sticky top-0 z-50 border-b border-border bg-card"
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingLeft: 'env(safe-area-inset-left)',
          paddingRight: 'env(safe-area-inset-right)',
        }}
      >
        <div className="mx-auto max-w-[1440px] px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 flex-none items-center justify-center rounded-card bg-primary text-sm font-semibold tracking-wide text-primary-foreground">
                {initials || 'S'}
              </div>
              <div className="min-w-0">
                <h1 className="truncate font-display text-base font-semibold text-foreground sm:text-lg">
                  {user?.full_name || 'Staff'}
                </h1>
                <p className="truncate text-xs text-muted-foreground">
                  {new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
                </p>
              </div>
            </div>
            <div className="hidden max-w-md flex-1 sm:block">
              <GlobalSearch modules={searchModules} />
            </div>
            <div className="flex items-center gap-1">
              <div className="sm:hidden">
                <GlobalSearch modules={searchModules} />
              </div>
              <NotificationSystem />
              <button
                onClick={toggleDarkMode}
                className="rounded-card p-2.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                aria-label="Toggle theme"
              >
                {darkMode ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
              </button>
              <button
                onClick={handleLogout}
                className="rounded-card p-2.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                aria-label="Log out"
              >
                <LogOut className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">

        {/* 1. PRIMARY CTA — New Invoice (POS) */}
        {canAccess('billing.create') && (
          <button
            onClick={() => handleNavigate('/pos')}
            className="mb-4 flex w-full items-center justify-between gap-3 rounded-card bg-primary px-5 py-4 text-left text-primary-foreground shadow-card transition-transform active:scale-[0.99]"
          >
            <span className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-card bg-white/10">
                <IndianRupee className="h-5 w-5" />
              </span>
              <span>
                <span className="block text-base font-semibold">New invoice</span>
                <span className="block text-xs text-primary-foreground/70">Create a bill or POS sale</span>
              </span>
            </span>
            <ArrowRight className="h-5 w-5 opacity-60" />
          </button>
        )}

        {/* 2. QUICK ACTIONS — most-used destinations */}
        <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {quickActions.filter(a => a.path !== '/pos').map((action) => (
            <button
              key={action.path}
              onClick={() => handleNavigate(action.path)}
              className="group flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-card border border-border bg-card p-3 transition-colors hover:border-[var(--nj-gold)] active:scale-[0.98]"
            >
              <action.icon className="h-5 w-5 text-muted-foreground transition-colors group-hover:text-[var(--nj-gold-ink)]" />
              <span className="text-center text-xs font-medium leading-tight text-foreground">{action.title}</span>
            </button>
          ))}
        </div>

        {/* 3. TODAY'S KPI — If permitted */}
        {showKPI && todaySummary && (
          <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="min-w-0 rounded-card border border-border bg-card px-3 py-2.5">
              <div className="text-[11px] font-medium text-muted-foreground">Bills</div>
              <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground">{todaySummary.todayCount}</div>
            </div>
            {isOwner && <div className="min-w-0 rounded-card border border-border bg-card px-3 py-2.5">
              <div className="text-[11px] font-medium text-muted-foreground">Amount</div>
              <div className="mt-0.5 truncate font-mono text-lg font-semibold tabular-nums text-foreground">{`₹${(todaySummary.todayAmount || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`}</div>
            </div>}
            {isOwner && <div className="min-w-0 rounded-card border border-border bg-card px-3 py-2.5">
              <div className="text-[11px] font-medium text-muted-foreground">Cash due</div>
              <div className="mt-0.5 truncate font-mono text-lg font-semibold tabular-nums text-[var(--nj-owed)]">{`₹${(todaySummary.cashPending || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`}</div>
            </div>}
            {isOwner && <div className="min-w-0 rounded-card border border-border bg-card px-3 py-2.5">
              <div className="text-[11px] font-medium text-muted-foreground">Fine due</div>
              <div className="mt-0.5 truncate font-mono text-lg font-semibold tabular-nums text-foreground">{`${(todaySummary.finePending || 0).toFixed(2)}g`}</div>
            </div>}
          </div>
        )}

        {/* Load failures must be visible: a broken request is not "nothing pending". */}
        {Object.values(errors).some(Boolean) && (
          <div role="alert" className="mb-4 flex items-center gap-3 rounded-card border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] p-3 text-sm text-destructive">
            <AlertCircle className="h-5 w-5 flex-shrink-0" />
            <span className="flex-1">Some numbers could not be loaded, so they show as — instead of 0.</span>
            <button
              type="button"
              onClick={() => setRetryToken(t => t + 1)}
              className="rounded-card bg-destructive px-3 py-1.5 font-medium text-white"
            >
              Retry
            </button>
          </div>
        )}

        {/* 4. QUEUE COUNTS — each card opens the queue it counts */}
        <div className="mb-5 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          {canManageApprovals && (
            <button
              type="button"
              onClick={() => handleNavigate('/notifications')}
              className="w-full rounded-card border border-border bg-card p-4 text-left transition-colors hover:border-[var(--nj-gold)] active:scale-[0.99]"
            >
              <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Approvals</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">{loading ? '…' : (errors.approvals ? '—' : stats.pendingApprovals)}</p>
              <p className="mt-1 text-xs text-muted-foreground">Waiting for review</p>
            </button>
          )}
          {canAccess('jewellery') && (
            <button
              type="button"
              onClick={() => handleNavigate('/jewellery-entry')}
              className="w-full rounded-card border border-border bg-card p-4 text-left transition-colors hover:border-[var(--nj-gold)] active:scale-[0.99]"
            >
              <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Entries today</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">{loading ? '…' : (errors.entries ? '—' : stats.todayEntries)}</p>
              <p className="mt-1 text-xs text-muted-foreground">Jewellery entered</p>
            </button>
          )}
          {canAccess('orders') && (
            <button
              type="button"
              onClick={() => handleNavigate('/orders')}
              className="w-full rounded-card border border-border bg-card p-4 text-left transition-colors hover:border-[var(--nj-gold)] active:scale-[0.99]"
            >
              <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Orders today</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">{loading ? '…' : (errors.orders ? '—' : stats.todayOrders)}</p>
              <p className="mt-1 text-xs text-muted-foreground">New work booked</p>
            </button>
          )}
          <button
            type="button"
            onClick={() => handleNavigate('/parcel-delivery')}
            className="w-full rounded-card border border-border bg-card p-4 text-left transition-colors hover:border-[var(--nj-gold)] active:scale-[0.99]"
          >
            <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Deliveries</p>
            <p className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${(deliveryStatus.pending?.total || 0) > 0 ? 'text-[var(--nj-owed)]' : 'text-foreground'}`}>
              {loadingDelivery ? '…' : (errors.delivery ? '—' : (deliveryStatus.pending?.total || 0))}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Waiting to be handed over</p>
          </button>
        </div>

        {/* 5. DELIVERY STATUS */}
        {(errors.delivery || deliveryStatus.pending.total > 0 || deliveryStatus.recently_delivered.settlements.length > 0 || deliveryStatus.recently_delivered.supplier_returns.length > 0) && (
          <div className="mb-6">
            <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              <Truck className="h-4 w-4" />
              Delivery status
              {loadingDelivery && <span className="h-3.5 w-3.5 animate-spin rounded-full border-b-2 border-muted-foreground" />}
            </h2>

            {errors.delivery && (
              <Card className="mb-3 rounded-card border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] p-4 text-sm text-destructive shadow-none">
                Deliveries could not be loaded. This is not the same as having none.
              </Card>
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {/* Pending Deliveries */}
              {deliveryStatus.pending.total > 0 && (
                <Card className="rounded-card border border-border bg-card p-4 shadow-none">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <Clock className="h-4 w-4 text-muted-foreground" />
                      Pending
                    </h3>
                    <span className="rounded-full bg-secondary px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-foreground">
                      {deliveryStatus.pending.total}
                    </span>
                  </div>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto">
                    {deliveryStatus.pending.settlements.slice(0, 3).map((s) => (
                      <div key={s.id} className="flex items-center justify-between rounded-card bg-secondary px-3 py-2 text-sm">
                        <span className="font-medium text-foreground">{s.supplier_name}</span>
                        <span className="font-mono tabular-nums text-muted-foreground">{s.amount?.toFixed(3)}g</span>
                      </div>
                    ))}
                    {deliveryStatus.pending.supplier_returns.slice(0, 3).map((s) => (
                      <div key={s.id} className="flex items-center justify-between rounded-card bg-secondary px-3 py-2 text-sm">
                        <span className="font-medium text-foreground">{s.supplier_name}</span>
                        <span className="font-mono tabular-nums text-muted-foreground">{s.fine_metal_returned?.toFixed(3)}g</span>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              {/* Recently Confirmed */}
              {(deliveryStatus.recently_delivered.settlements.length > 0 || deliveryStatus.recently_delivered.supplier_returns.length > 0) && (
                <Card className="rounded-card border border-border bg-card p-4 shadow-none">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <CheckCircle className="h-4 w-4 text-[var(--nj-paid)]" />
                      Recently confirmed
                    </h3>
                  </div>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto">
                    {deliveryStatus.recently_delivered.settlements.slice(0, 3).map((s) => (
                      <div key={s.id} className="flex items-center justify-between rounded-card bg-secondary px-3 py-2 text-sm">
                        <div>
                          <span className="font-medium text-foreground">{s.supplier_name}</span>
                          <p className="text-xs text-muted-foreground">by {s.delivery_confirmed_by}</p>
                        </div>
                        <span className="font-mono text-xs tabular-nums text-[var(--nj-paid)]">
                          {s.delivered_at ? new Date(s.delivered_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}
                        </span>
                      </div>
                    ))}
                    {deliveryStatus.recently_delivered.supplier_returns.slice(0, 3).map((s) => (
                      <div key={s.id} className="flex items-center justify-between rounded-card bg-secondary px-3 py-2 text-sm">
                        <div>
                          <span className="font-medium text-foreground">{s.supplier_name}</span>
                          <p className="text-xs text-muted-foreground">by {s.delivery_confirmed_by}</p>
                        </div>
                        <span className="font-mono text-xs tabular-nums text-[var(--nj-paid)]">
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
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">

          {/* Left Column - Modules */}
          <div className="lg:col-span-2">
            <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              <LayoutGrid className="h-4 w-4" />
              Modules
            </h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-4">
              {staffModules.map((module) => (
                <button
                  key={module.path}
                  onClick={() => handleNavigate(module.path)}
                  className="group flex min-h-[84px] flex-col justify-between rounded-card border border-border bg-card p-3 text-left transition-colors hover:border-[var(--nj-gold)] active:scale-[0.99]"
                >
                  <module.icon className="h-5 w-5 text-muted-foreground transition-colors group-hover:text-[var(--nj-gold-ink)]" />
                  <span>
                    <span className="block text-sm font-medium leading-tight text-foreground">{module.label}</span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">{module.desc}</span>
                  </span>
                </button>
              ))}
            </div>

            {/* Pending Approvals Alert */}
            {canManageApprovals && stats.pendingApprovals > 0 && (
              <div className="mt-4 rounded-card border border-[var(--nj-gold-soft)] bg-[#F5EAD6] p-4">
                <div className="flex items-center gap-3">
                  <AlertCircle className="h-5 w-5 flex-shrink-0 text-[var(--nj-gold-ink)]" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground">
                      {stats.pendingApprovals} pending {stats.pendingApprovals === 1 ? 'approval' : 'approvals'}
                    </p>
                    <p className="text-xs text-muted-foreground">Your submissions are waiting for admin review</p>
                  </div>
                  <button
                    onClick={() => handleNavigate('/notifications')}
                    className="rounded-card bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-[var(--nj-wine-soft)]"
                  >
                    View
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Column - Recent Activity */}
          <div className="lg:col-span-1">
            <Card className="rounded-card border border-border bg-card p-4 shadow-none">
              <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                <Activity className="h-4 w-4" />
                Recent activity
              </h2>

              {recentActivity.length > 0 ? (
                <div className="-my-1">
                  {recentActivity.slice(0, 6).map((activity) => {
                    const formatted = formatActivity(activity);
                    return (
                      <div key={activity.id} className="flex items-start gap-2.5 border-b border-border py-2.5 last:border-0">
                        <formatted.Icon className={`mt-0.5 h-4 w-4 flex-none ${formatted.color}`} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium leading-snug text-foreground line-clamp-2">
                            {activity.description}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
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
                      </div>
                    );
                  })}
                </div>
              ) : errors.activity ? (
                <div className="py-8 text-center text-muted-foreground">
                  <AlertCircle className="mx-auto mb-2 h-8 w-8 opacity-40" />
                  <p className="text-sm">Activity could not be loaded</p>
                </div>
              ) : (
                <div className="py-8 text-center text-muted-foreground">
                  <Clock className="mx-auto mb-2 h-8 w-8 opacity-40" />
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
