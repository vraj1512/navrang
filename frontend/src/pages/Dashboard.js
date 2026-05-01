import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useViewMode, LIMITED_ROUTES } from '../contexts/PanicContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { toast } from 'sonner';
import NotificationSystem from '../components/NotificationSystem';
import ActivityFeed from '../components/dashboard/ActivityFeed';
import GlobalSearch from '../components/GlobalSearch';
import { Card } from '../components/ui/card';
import BiometricSetupModal from '../components/BiometricSetupModal';
import BiometricSettings from '../components/BiometricSettings';
import { get } from '../utils/api';
import {
  Package, Users, HandCoins, BarChart3, Bell, LogOut,
  PlusCircle, Sparkles, Moon, Sun, CreditCard,
  TrendingUp, IndianRupee, LayoutGrid, Activity,
  Camera, ArrowLeft, Mic, ScanLine, Copy, Coins, Download, Database, Image,
  Fingerprint, Trash2, ChevronDown, Wallet, Truck, Clock, CheckCircle, AlertCircle
} from 'lucide-react';

/**
 * Navrang Jewellers - Responsive Dashboard
 * Optimized for both mobile (99%) and desktop/web
 * Redirects to role-based dashboard
 */
const Dashboard = () => {
  const navigate = useNavigate();
  const { user, logout, isAdmin, isKarigar, authReady } = useAuth();
  const { restricted, deactivateViewMode } = useViewMode();
  const { currentFirmId } = useSecondFirm();

  // Layer 6: Hidden tap-5x exit gesture on shop name
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef(null);
  const [showHiddenInput, setShowHiddenInput] = useState(false);
  const [hiddenCode, setHiddenCode] = useState('');
  const hiddenInputRef = useRef(null);
  const hiddenTimeoutRef = useRef(null);

  const handleShopNameTap = () => {
    if (!restricted) return; // Only works in restricted mode
    tapCountRef.current++;
    if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
    tapTimerRef.current = setTimeout(() => { tapCountRef.current = 0; }, 3000);
    if (tapCountRef.current >= 5) {
      tapCountRef.current = 0;
      setShowHiddenInput(true);
      // Auto-hide after 10 seconds
      if (hiddenTimeoutRef.current) clearTimeout(hiddenTimeoutRef.current);
      hiddenTimeoutRef.current = setTimeout(() => {
        setShowHiddenInput(false);
        setHiddenCode('');
      }, 10000);
      setTimeout(() => hiddenInputRef.current?.focus(), 100);
    }
  };

  const handleHiddenExit = (e) => {
    e.preventDefault();
    if (!hiddenCode) return;
    const ok = deactivateViewMode(hiddenCode);
    if (ok) {
      setShowHiddenInput(false);
      setHiddenCode('');
      window.location.reload();
    } else {
      setShowHiddenInput(false);
      setHiddenCode('');
    }
  };

  // Redirect to role-based dashboard
  useEffect(() => {
    // Reset scroll to top when dashboard loads
    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });

    // Wait for auth to be fully initialized before redirecting
    // This prevents race conditions and multiple reload loops
    if (!authReady) return;

    // Ensure user exists before checking roles
    if (!user) return;

    // Redirect based on role
    if (isKarigar()) {
      navigate('/karigar-dashboard', { replace: true });
      return;
    }
    if (!isAdmin()) {
      // Staff but not admin
      navigate('/staff-dashboard', { replace: true });
      return;
    }
    // Admin stays on main dashboard
  }, [navigate, user, isAdmin, isKarigar, authReady]); // 🔧 FIX: Added authReady and user to dependencies so redirect logic re-runs when auth/user changes
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    if (saved !== null) return saved === 'true';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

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

  // Biometric state
  const [showBiometricModal, setShowBiometricModal] = useState(false);
  const [showBiometricPopover, setShowBiometricPopover] = useState(false);
  const biometricPopoverRef = useRef(null);

  // Close popover when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (biometricPopoverRef.current && !biometricPopoverRef.current.contains(event.target)) {
        setShowBiometricPopover(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Delivery tracking state
  const [deliveryStatus, setDeliveryStatus] = useState({
    pending: { settlements: [], supplier_returns: [], total: 0 },
    recently_delivered: { settlements: [], supplier_returns: [] }
  });
  const [loadingDelivery, setLoadingDelivery] = useState(false);

  // Fetch delivery status function
  const fetchDeliveryStatus = async () => {
    try {
      setLoadingDelivery(true);
      const res = await get('/delivery/status');
      setDeliveryStatus(res.data);
    } catch (error) {
      console.error('Failed to fetch delivery status:', error);
    } finally {
      setLoadingDelivery(false);
    }
  };

  // Today's Summary KPI state (admin + permitted users)
  const [todaySummary, setTodaySummary] = useState(null);
  const showSummary = isAdmin() || (user?.allowed_modules || []).includes('today_summary');

  const fetchTodaySummary = async () => {
    if (!showSummary) return;
    try {
      const [statsRes, metricsRes] = await Promise.all([
        get('/billing/today-stats', { params: { firm_id: currentFirmId } }).catch(() => ({ data: {} })),
        get('/analytics/dashboard-metrics', { params: { firm_id: currentFirmId } }).catch(() => ({ data: {} })),
      ]);
      const s = statsRes.data || statsRes || {};
      const m = metricsRes.data || metricsRes || {};
      setTodaySummary({
        todayCount: s.today_count || 0,
        todayAmount: s.today_amount || 0,
        cashPending: m.total_cash_pending || 0,
        finePending: m.total_fine_pending || 0,
        pendingEstimates: s.pending_estimates || 0,
      });
    } catch { /* silent */ }
  };

  // Fetch delivery status + today summary on mount
  useEffect(() => {
    fetchDeliveryStatus();
    fetchTodaySummary();
  }, []); // eslint-disable-line

  const handleLogout = () => {
    logout();
    toast.success('Logged out successfully');
    navigate('/login');
  };

  // Filter helper: hide limited paths in restricted view
  const isVisible = (path) => !restricted || !LIMITED_ROUTES.some(b => path === b || path.startsWith(b + '/'));

  // Quick Actions - For staff adding stock
  const quickActionsAll = [
    { title: 'New Invoice', icon: IndianRupee, path: '/pos', color: 'bg-emerald-600', desc: 'Create bill / POS' },
    { title: 'Jewellery Entry', icon: Sparkles, path: '/jewellery-entry', color: 'bg-purple-600', desc: 'Add new stock' },
    { title: 'Settlement', icon: HandCoins, path: '/settlement', color: 'bg-emerald-600', desc: 'Supplier settlements' },
    { title: 'New Order', icon: PlusCircle, path: '/orders/new', color: 'bg-blue-600', desc: 'Create order' },
    { title: 'Advance', icon: Wallet, path: '/advance-money', color: 'bg-amber-600', desc: 'Record advance payment' },
    { title: 'Parcel Delivery', icon: Truck, path: '/parcel-delivery', color: 'bg-cyan-600', desc: 'Track & manage deliveries' }
  ];
  const quickActions = quickActionsAll.filter(a => isVisible(a.path));

  // Hub Dashboards - Specialized views
  const hubDashboardsAll = [
    { label: 'Order Hub', path: '/orders/hub-dashboard', icon: Package, description: 'Orders, deliveries, tracking', color: 'from-blue-500 to-blue-600' },
    { label: 'Operations Hub', path: '/operations/hub-dashboard', icon: HandCoins, description: 'Suppliers, inventory, settlements', color: 'from-purple-500 to-purple-600' },
    { label: 'Finance Hub', path: '/finance/hub-dashboard', icon: TrendingUp, description: 'Installments, debits, reminders', color: 'from-emerald-500 to-emerald-600' },
    { label: 'Analytics Hub', path: '/analytics/hub-dashboard', icon: BarChart3, description: 'Reports, insights, predictions', color: 'from-cyan-500 to-cyan-600' },
    { label: 'Admin Hub', path: '/admin/hub-dashboard', icon: Bell, description: 'Settings, users, approvals', color: 'from-indigo-500 to-indigo-600' }
  ];
  const hubDashboards = hubDashboardsAll.filter(h => isVisible(h.path));

  // All modules navigation — categorized
  const allModulesAll = [
    // Billing & Sales
    { label: '🧾 POS / Billing', path: '/pos', icon: IndianRupee, color: 'text-emerald-600', category: 'Billing & Sales' },
    { label: 'All Invoices', path: '/invoices', icon: Package, color: 'text-blue-600', category: 'Billing & Sales' },
    { label: 'Pending Bills', path: '/gst-queue', icon: Clock, color: 'text-amber-600', category: 'Billing & Sales' },
    { label: 'Advance Money', path: '/advance-money', icon: Wallet, color: 'text-amber-600', category: 'Billing & Sales' },
    // Orders
    { label: 'All Orders', path: '/orders', icon: Package, color: 'text-blue-600', category: 'Orders' },
    { label: 'New Order', path: '/orders/new', icon: PlusCircle, color: 'text-blue-600', category: 'Orders' },
    { label: 'Voice Entry', path: '/orders/voice', icon: Mic, color: 'text-purple-700', category: 'Orders' },
    { label: 'Scan Entry', path: '/orders/scan', icon: ScanLine, color: 'text-indigo-600', category: 'Orders' },
    { label: 'Order Templates', path: '/orders/templates', icon: Copy, color: 'text-slate-600', category: 'Orders' },
    { label: 'Karigar View', path: '/orders/karigar', icon: Users, color: 'text-orange-600', category: 'Orders' },
    { label: 'Order Reports', path: '/orders/reports', icon: BarChart3, color: 'text-violet-600', category: 'Orders' },
    // Stock & Operations
    { label: 'Jewellery Entry', path: '/jewellery-entry', icon: Sparkles, color: 'text-pink-600', category: 'Operations' },
    { label: 'Settlement', path: '/settlement', icon: HandCoins, color: 'text-emerald-600', category: 'Operations' },
    { label: 'Parcel Delivery', path: '/parcel-delivery', icon: Truck, color: 'text-cyan-600', category: 'Operations' },
    { label: 'Gold Inventory', path: '/inventory', icon: Coins, color: 'text-amber-600', category: 'Operations' },
    // Customers & Suppliers
    { label: 'Customers', path: '/customers', icon: Users, color: 'text-amber-600', category: 'People' },
    { label: 'Suppliers', path: '/suppliers', icon: Users, color: 'text-purple-600', category: 'People' },
    { label: 'Customer Installments', path: '/customer-installments', icon: TrendingUp, color: 'text-green-600', category: 'People' },
    { label: 'Customer Debits', path: '/customer-debits', icon: CreditCard, color: 'text-red-600', category: 'People' },
    // Finance
    { label: 'Cash Flow', path: '/cash-flow', icon: Wallet, color: 'text-emerald-600', category: 'Finance' },
    { label: 'Ledger', path: '/ledger', icon: BarChart3, color: 'text-cyan-600', category: 'Finance' },
    { label: 'Master Ledger', path: '/master-ledger-analytics', icon: BarChart3, color: 'text-indigo-600', category: 'Finance' },
    { label: 'Payment Reminders', path: '/payment-reminders', icon: Bell, color: 'text-orange-600', category: 'Finance' },
    { label: 'Reports', path: '/reports', icon: BarChart3, color: 'text-violet-600', category: 'Finance' },
    // Others
    { label: 'Jewellery Card', path: '/jewellery-card', icon: Camera, color: 'text-pink-600', category: 'Other' },
  ];
  const allModules = allModulesAll.filter(m => isVisible(m.path));

  const adminModulesAll = isAdmin() ? [
    { label: 'Notifications (Approvals)', path: '/notifications', icon: Bell, color: 'text-red-600' },
    { label: 'Users', path: '/users', icon: Users, color: 'text-indigo-600' },
    { label: 'Gold Rates', path: '/gold-rates', icon: IndianRupee, color: 'text-amber-600' },
    { label: 'Supplier Returns', path: '/supplier-returns', icon: ArrowLeft, color: 'text-rose-600' },
    { label: 'Export Center', path: '/export-center', icon: Download, color: 'text-cyan-600' },
    { label: 'Data Management', path: '/data-management', icon: Database, color: 'text-gray-600' },
    { label: 'Trash / Recycle Bin', path: '/trash', icon: Trash2, color: 'text-red-600' },
    { label: 'Purge Module', path: '/purge', icon: Trash2, color: 'text-red-700' },
    { label: 'R2 Images', path: '/r2-images', icon: Image, color: 'text-violet-600' },
    { label: 'Updates / Changelog', path: '/updates', icon: Sparkles, color: 'text-emerald-600' }
  ] : [];
  const adminModules = adminModulesAll.filter(m => isVisible(m.path));

  // Search modules - organized by category for GlobalSearch
  // Filter by visibility so restricted view hides them from search too
  const filterMods = (mods) => mods.filter(m => isVisible(m.path));
  const searchModules = [
    {
      title: 'Quick Actions',
      modules: filterMods([
        { title: 'New Invoice / POS', path: '/pos', icon: IndianRupee },
        { title: 'Advance Money', path: '/advance-money', icon: Wallet },
        { title: 'Pending Bills', path: '/gst-queue', icon: Clock },
        { title: 'Jewellery Entry', path: '/jewellery-entry', icon: Sparkles },
        { title: 'Settlement', path: '/settlement', icon: HandCoins },
        { title: 'New Order', path: '/orders/new', icon: PlusCircle },
        { title: 'All Invoices', path: '/invoices', icon: Package },
        { title: 'Customers', path: '/customers', icon: Users },
        { title: 'Cash Flow', path: '/cash-flow', icon: Wallet },
        { title: 'Parcel Delivery', path: '/parcel-delivery', icon: Truck },
        { title: 'Trash', path: '/trash', icon: Trash2 }
      ])
    },
    {
      title: 'Hubs',
      modules: hubDashboards.map(h => ({ title: h.label, path: h.path, icon: h.icon }))
    },
    {
      title: 'Modules',
      modules: filterMods([
        { title: 'All Orders', path: '/orders', icon: Package },
        { title: 'Suppliers', path: '/suppliers', icon: Users },
        { title: 'Customers', path: '/customers', icon: Users },
        { title: 'Jewellery Entry', path: '/jewellery-entry', icon: Sparkles },
        { title: 'Settlement', path: '/settlement', icon: HandCoins },
        { title: 'Customer Installments', path: '/customer-installments', icon: TrendingUp },
        { title: 'Payment Reminders', path: '/payment-reminders', icon: Bell },
        { title: 'Ledger', path: '/ledger', icon: BarChart3 },
        { title: 'Master Ledger Analytics', path: '/master-ledger-analytics', icon: BarChart3 },
        { title: 'Reports', path: '/reports', icon: BarChart3 },
        { title: 'Jewellery Card', path: '/jewellery-card', icon: Camera },
        { title: 'Customer Debits', path: '/customer-debits', icon: CreditCard },
        { title: 'Order Hub', path: '/orders/hub', icon: Package },
        { title: 'Order Dashboard', path: '/orders/dashboard', icon: BarChart3 },
        { title: 'Voice Entry', path: '/orders/voice', icon: Mic },
        { title: 'Scan Entry', path: '/orders/scan', icon: ScanLine },
        { title: 'Order Templates', path: '/orders/templates', icon: Copy },
        { title: 'Gold Inventory', path: '/inventory', icon: Coins }
      ])
    },
    ...(isAdmin() ? [{
      title: 'Admin',
      modules: filterMods([
        { title: 'Notifications (Approvals)', path: '/notifications', icon: Bell },
        { title: 'Users', path: '/users', icon: Users },
        { title: 'Gold Rates', path: '/gold-rates', icon: IndianRupee },
        { title: 'Supplier Returns', path: '/supplier-returns', icon: ArrowLeft },
        { title: 'Export Center', path: '/export-center', icon: Download },
        { title: 'Data Management', path: '/data-management', icon: Database },
        { title: 'Purge Module', path: '/purge', icon: Trash2 },
        { title: 'R2 Images', path: '/r2-images', icon: Image }
      ])
    }] : [])
  ].filter(g => g.modules.length > 0);

  // Role checker for search
  const hasSearchRole = (roles) => !roles || roles.length === 0 || isAdmin();

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900">
      {/* Header - Mobile Optimized */}
      <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-50">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-8 py-3 sm:py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2" onClick={handleShopNameTap}>
              <img src="/logo96.png" alt="Navrang" className="w-10 h-10 sm:w-12 sm:h-12 select-none" />
              <div className="hidden sm:block">
                <h1 className="text-base sm:text-xl font-bold text-gray-900 dark:text-white select-none cursor-default">Navrang Jewellers</h1>
              </div>
            </div>
            <div className="flex items-center gap-1 sm:gap-2">
              <GlobalSearch modules={searchModules} hasRole={hasSearchRole} />
              <NotificationSystem />

              {/* Biometric/Passkey Button with Device List Popover */}
              <div className="relative" ref={biometricPopoverRef}>
                <button
                  onClick={() => {
                    if (user?.biometric_enabled) {
                      setShowBiometricPopover(!showBiometricPopover);
                    } else {
                      setShowBiometricModal(true);
                    }
                  }}
                  className={`p-1.5 sm:p-2 rounded-lg transition-colors relative ${
                    user?.biometric_enabled
                      ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-200 dark:hover:bg-emerald-900/50'
                      : 'hover:bg-emerald-100 dark:hover:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400'
                  }`}
                  title={user?.biometric_enabled ? 'View Passkeys' : 'Setup Face ID / Touch ID'}
                >
                  <Fingerprint className="w-4 h-4 sm:w-5 sm:h-5" />
                  {user?.biometric_enabled && (
                    <span className="absolute -top-1 -right-1 w-2 h-2 bg-emerald-500 rounded-full"></span>
                  )}
                </button>

                {/* Device List Popover */}
                {showBiometricPopover && user?.biometric_enabled && (
                  <div className="absolute right-0 top-full mt-2 w-72 bg-white dark:bg-gray-800 rounded-xl shadow-2xl border border-gray-200 dark:border-gray-700 z-50 animate-in fade-in slide-in-from-top-2 duration-200">
                    <BiometricSettings onClose={() => setShowBiometricPopover(false)} />
                  </div>
                )}
              </div>

              <button
                onClick={toggleDarkMode}
                className="p-1.5 sm:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors"
                title="Toggle theme"
              >
                {darkMode ? <Sun className="w-4 h-4 sm:w-5 sm:h-5" /> : <Moon className="w-4 h-4 sm:w-5 sm:h-5" />}
              </button>
              <button
                onClick={handleLogout}
                className="p-1.5 sm:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors"
                title="Logout"
              >
                <LogOut className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content - Responsive Grid Layout */}
      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24">

        {/* 1. QUICK ACTIONS — First thing visible */}
        <div className="mb-5">
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 sm:gap-3">
            {quickActions.map((action) => (
              <button
                key={action.path}
                onClick={() => navigate(action.path)}
                className="group flex flex-col items-center justify-center p-3 sm:p-4 bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 hover:shadow-md hover:border-blue-300 dark:hover:border-blue-700 active:scale-[0.97] transition-all"
              >
                <div className={`w-10 h-10 sm:w-12 sm:h-12 rounded-xl ${action.color} flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform`}>
                  <action.icon className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
                </div>
                <span className="text-xs sm:text-sm font-medium text-gray-900 dark:text-white text-center leading-tight">{action.title}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 2. WELCOME + TODAY'S KPI — Combined compact row */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">
              Welcome, {user?.full_name || user?.username}
            </h2>
            <p className="text-gray-500 dark:text-gray-400 text-xs sm:text-sm">
              {new Date().toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
            </p>
          </div>
          {showSummary && todaySummary && (
            <div className="flex gap-2 sm:gap-3">
              <div className="bg-emerald-50 dark:bg-emerald-900/30 rounded-xl px-3 py-2 text-center">
                <div className="text-[9px] font-bold tracking-wider text-emerald-600 dark:text-emerald-400 uppercase">Bills</div>
                <div className="text-lg font-bold text-emerald-700 dark:text-emerald-300">{todaySummary.todayCount}</div>
              </div>
              <div className="bg-blue-50 dark:bg-blue-900/30 rounded-xl px-3 py-2 text-center">
                <div className="text-[9px] font-bold tracking-wider text-blue-600 dark:text-blue-400 uppercase">Amount</div>
                <div className="text-lg font-bold text-blue-700 dark:text-blue-300">{`₹${(todaySummary.todayAmount || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`}</div>
              </div>
              <div className="bg-amber-50 dark:bg-amber-900/30 rounded-xl px-3 py-2 text-center">
                <div className="text-[9px] font-bold tracking-wider text-amber-600 dark:text-amber-400 uppercase">Cash Due</div>
                <div className="text-lg font-bold text-amber-700 dark:text-amber-300">{`₹${(todaySummary.cashPending || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`}</div>
              </div>
              <div className="bg-purple-50 dark:bg-purple-900/30 rounded-xl px-3 py-2 text-center">
                <div className="text-[9px] font-bold tracking-wider text-purple-600 dark:text-purple-400 uppercase">Fine Due</div>
                <div className="text-lg font-bold text-purple-700 dark:text-purple-300">{`${(todaySummary.finePending || 0).toFixed(2)}g`}</div>
              </div>
            </div>
          )}
        </div>

        {/* 3. PENDING ALERTS BAR — Only shows if there are pending items */}
        {todaySummary && (todaySummary.pendingEstimates > 0 || (deliveryStatus.pending.total > 0)) && (
          <div className="flex flex-wrap items-center gap-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl px-4 py-2.5 mb-5 text-sm">
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0" />
            {todaySummary.pendingEstimates > 0 && (
              <button onClick={() => navigate('/gst-queue')} className="text-amber-700 dark:text-amber-300 hover:underline font-medium">
                {todaySummary.pendingEstimates} pending estimates
              </button>
            )}
            {todaySummary.pendingEstimates > 0 && deliveryStatus.pending.total > 0 && <span className="text-amber-400">·</span>}
            {deliveryStatus.pending.total > 0 && (
              <button onClick={() => navigate('/parcel-delivery')} className="text-amber-700 dark:text-amber-300 hover:underline font-medium">
                {deliveryStatus.pending.total} undelivered parcels
              </button>
            )}
          </div>
        )}

        {/* 4. MAIN GRID — Left (content) + Right (activity) */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* Left Column (2/3 width on desktop) */}
          <div className="lg:col-span-2 space-y-6">

            {/* Delivery Status Section */}
            {(deliveryStatus.pending.total > 0 || deliveryStatus.recently_delivered.settlements.length > 0 || deliveryStatus.recently_delivered.supplier_returns.length > 0) && (
              <div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                  <Truck className="w-5 h-5" />
                  Delivery Status
                  {loadingDelivery && <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>}
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Pending Deliveries */}
                  {deliveryStatus.pending.total > 0 && (
                    <Card className="bg-gradient-to-br from-cyan-50 to-blue-50 dark:from-cyan-900/20 dark:to-blue-900/20 border border-cyan-200 dark:border-cyan-800 p-4">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="font-semibold text-cyan-800 dark:text-cyan-200 flex items-center gap-2">
                          <Clock className="w-4 h-4" />
                          Pending Deliveries
                        </h4>
                        <span className="bg-cyan-600 text-white text-sm px-2 py-0.5 rounded-full">
                          {deliveryStatus.pending.total}
                        </span>
                      </div>
                      <div className="space-y-2 max-h-40 overflow-y-auto">
                        {deliveryStatus.pending.settlements.slice(0, 3).map((s) => (
                          <div key={s.id} className="flex items-center justify-between text-sm bg-white/50 dark:bg-gray-800/50 rounded-lg p-2">
                            <span className="font-medium text-gray-800 dark:text-gray-200">{s.supplier_name}</span>
                            <span className="text-gray-500 dark:text-gray-400">{s.amount?.toFixed(3)}g</span>
                          </div>
                        ))}
                        {deliveryStatus.pending.supplier_returns.slice(0, 3).map((s) => (
                          <div key={s.id} className="flex items-center justify-between text-sm bg-white/50 dark:bg-gray-800/50 rounded-lg p-2">
                            <span className="font-medium text-gray-800 dark:text-gray-200">{s.supplier_name}</span>
                            <span className="text-gray-500 dark:text-gray-400">{s.fine_metal_returned?.toFixed(3)}g</span>
                          </div>
                        ))}
                      </div>
                    </Card>
                  )}

                  {/* Recently Confirmed */}
                  {(deliveryStatus.recently_delivered.settlements.length > 0 || deliveryStatus.recently_delivered.supplier_returns.length > 0) && (
                    <Card className="bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border border-green-200 dark:border-green-800 p-4">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="font-semibold text-green-800 dark:text-green-200 flex items-center gap-2">
                          <CheckCircle className="w-4 h-4" />
                          Recently Confirmed
                        </h4>
                      </div>
                      <div className="space-y-2 max-h-40 overflow-y-auto">
                        {deliveryStatus.recently_delivered.settlements.slice(0, 3).map((s) => (
                          <div key={s.id} className="flex items-center justify-between text-sm bg-white/50 dark:bg-gray-800/50 rounded-lg p-2">
                            <div>
                              <span className="font-medium text-gray-800 dark:text-gray-200">{s.supplier_name}</span>
                              <p className="text-xs text-gray-500">by {s.delivery_confirmed_by}</p>
                            </div>
                            <span className="text-green-600 dark:text-green-400 text-xs">
                              {s.delivered_at ? new Date(s.delivered_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}
                            </span>
                          </div>
                        ))}
                        {deliveryStatus.recently_delivered.supplier_returns.slice(0, 3).map((s) => (
                          <div key={s.id} className="flex items-center justify-between text-sm bg-white/50 dark:bg-gray-800/50 rounded-lg p-2">
                            <div>
                              <span className="font-medium text-gray-800 dark:text-gray-200">{s.supplier_name}</span>
                              <p className="text-xs text-gray-500">by {s.delivery_confirmed_by}</p>
                            </div>
                            <span className="text-green-600 dark:text-green-400 text-xs">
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

            {/* Hub Dashboards - Specialized views */}
            <div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <LayoutGrid className="w-5 h-5" />
                Hub Dashboards
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                {hubDashboards.map((hub) => (
                  <button
                    key={hub.path}
                    onClick={() => navigate(hub.path)}
                    className="group relative overflow-hidden bg-white dark:bg-gray-800 rounded-xl shadow-md border border-slate-200 dark:border-gray-700 hover:shadow-lg active:scale-[0.98] transition-all text-left"
                  >
                    <div className={`absolute inset-0 bg-gradient-to-br ${hub.color} opacity-0 group-hover:opacity-10 transition-opacity`} />
                    <div className="relative p-4 sm:p-5">
                      <div className="flex items-start gap-3 sm:gap-4">
                        <div className={`w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-gradient-to-br ${hub.color} flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform`}>
                          <hub.icon className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-gray-900 dark:text-white text-base sm:text-lg">{hub.label}</p>
                          <p className="text-sm text-gray-500 dark:text-gray-400 line-clamp-2">{hub.description}</p>
                        </div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* All Modules — Categorized with section headers */}
            <div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <LayoutGrid className="w-5 h-5" />
                All Modules
              </h3>
              {(() => {
                const categories = {};
                allModules.forEach(m => {
                  const cat = m.category || 'Other';
                  if (!categories[cat]) categories[cat] = [];
                  categories[cat].push(m);
                });
                return Object.entries(categories).map(([cat, mods]) => (
                  <div key={cat} className="mb-4">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mb-2 px-1">{cat}</p>
                    <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-2">
                      {mods.map((module) => (
                        <button
                          key={module.path}
                          onClick={() => navigate(module.path)}
                          className="group flex flex-col items-center justify-center p-3 bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 hover:shadow-md hover:border-blue-300 dark:hover:border-blue-700 active:scale-[0.97] transition-all"
                        >
                          <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-gray-700 flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform">
                            <module.icon className={`w-4 h-4 ${module.color}`} />
                          </div>
                          <span className="text-[11px] font-medium text-gray-900 dark:text-white text-center leading-tight">{module.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ));
              })()}
            </div>

            {/* Admin Section - Grid on desktop */}
            {adminModules.length > 0 && (
              <div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                  <Bell className="w-5 h-5" />
                  Admin
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {adminModules.map((module) => (
                    <button
                      key={module.path}
                      onClick={() => navigate(module.path)}
                      className="group flex items-center gap-3 p-4 bg-gradient-to-br from-red-50 to-pink-50 dark:from-red-900/20 dark:to-pink-900/20 rounded-xl shadow-md border border-red-200 dark:border-red-800 hover:shadow-lg active:scale-[0.98] transition-all"
                    >
                      <div className="w-10 h-10 rounded-lg bg-red-100 dark:bg-red-900/30 flex items-center justify-center group-hover:scale-110 transition-transform">
                        <module.icon className={`w-5 h-5 ${module.color}`} />
                      </div>
                      <span className="text-sm font-medium text-gray-900 dark:text-white text-left">{module.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Column - Recent Activity (1/3 width on desktop) */}
          <div className="lg:col-span-1">
            <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 relative z-0">
              <h3 className="font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <Activity className="w-5 h-5" />
                Recent Activity
              </h3>
              <ActivityFeed limit={10} />
            </Card>
          </div>
        </div>
      </main>

      {/* Layer 6: Hidden exit input — appears briefly after 5x tap on shop name */}
      {showHiddenInput && (
        <form
          onSubmit={handleHiddenExit}
          className="fixed bottom-4 right-4 z-[9999] transition-opacity"
          style={{ opacity: showHiddenInput ? 1 : 0 }}
        >
          <input
            ref={hiddenInputRef}
            type="password"
            value={hiddenCode}
            onChange={e => setHiddenCode(e.target.value)}
            autoComplete="off"
            className="w-32 bg-transparent border-b border-gray-200 text-xs text-gray-400 py-1 px-2 focus:outline-none tracking-widest"
            placeholder="..."
          />
        </form>
      )}

      {/* Biometric Setup Modal */}
      <BiometricSetupModal
        isOpen={showBiometricModal}
        onClose={() => setShowBiometricModal(false)}
        onSuccess={() => {
          toast.success('Passkey registered successfully! You can now login with Face ID / Touch ID.');
        }}
      />

    </div>
  );
};

export default Dashboard;
