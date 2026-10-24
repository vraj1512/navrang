import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useViewMode, LIMITED_ROUTES } from '../contexts/PanicContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { toast } from 'sonner';
import NotificationSystem from '../components/NotificationSystem';
import ActivityFeed from '../components/dashboard/ActivityFeed';
import ApprovalsWidget from '../components/dashboard/ApprovalsWidget';
import GlobalSearch from '../components/GlobalSearch';
import BiometricSetupModal from '../components/BiometricSetupModal';
import BiometricSettings from '../components/BiometricSettings';
import AISearch from '../components/AISearch';
import { get } from '../utils/api';
import {
  Package, Users, HandCoins, BarChart3, Bell, LogOut,
  PlusCircle, Sparkles, Moon, Sun, CreditCard,
  TrendingUp, IndianRupee, LayoutGrid, Activity,
  Camera, ArrowLeft, Mic, ScanLine, Copy, Coins, Download, Database, Image,
  Fingerprint, Trash2, ChevronRight, Wallet, Truck, Clock, CheckCircle, AlertCircle, MessageCircle
} from 'lucide-react';
import AppLayout from '../components/AppLayout';

/**
 * Navrang Jewellers — Admin Dashboard v2 (redesigned)
 * Editorial × Glass: Space Grotesk UI + Cormorant Garamond display numerals.
 * Drop-in replacement — every section preserved, fully restyled.
 * Previous version saved as Dashboard_OLD.js.
 */

const TONE_CLASSES = {
  emerald: {
    bg: 'bg-emerald-50 dark:bg-emerald-500/10',
    border: 'border-emerald-200 dark:border-emerald-500/30',
    text: 'text-emerald-600 dark:text-emerald-400',
  },
  blue: {
    bg: 'bg-blue-50 dark:bg-blue-500/10',
    border: 'border-blue-200 dark:border-blue-500/30',
    text: 'text-blue-600 dark:text-blue-400',
  },
  amber: {
    bg: 'bg-amber-50 dark:bg-amber-500/10',
    border: 'border-amber-200 dark:border-amber-500/30',
    text: 'text-amber-600 dark:text-amber-400',
  },
  purple: {
    bg: 'bg-purple-50 dark:bg-purple-500/10',
    border: 'border-purple-200 dark:border-purple-500/30',
    text: 'text-purple-600 dark:text-purple-400',
  },
};

const Dashboard = () => {
  const navigate = useNavigate();
  const { user, logout, isAdmin, isKarigar, authReady } = useAuth();
  const { restricted, deactivateViewMode } = useViewMode();
  const { currentFirmId } = useSecondFirm();

  // Hidden tap-5x exit gesture (Panic Mode)
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef(null);
  const [showHiddenInput, setShowHiddenInput] = useState(false);
  const [hiddenCode, setHiddenCode] = useState('');
  const hiddenInputRef = useRef(null);
  const hiddenTimeoutRef = useRef(null);

  const handleShopNameTap = () => {
    if (!restricted) return;
    tapCountRef.current++;
    if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
    tapTimerRef.current = setTimeout(() => { tapCountRef.current = 0; }, 3000);
    if (tapCountRef.current >= 5) {
      tapCountRef.current = 0;
      setShowHiddenInput(true);
      if (hiddenTimeoutRef.current) clearTimeout(hiddenTimeoutRef.current);
      hiddenTimeoutRef.current = setTimeout(() => { setShowHiddenInput(false); setHiddenCode(''); }, 10000);
      setTimeout(() => hiddenInputRef.current?.focus(), 100);
    }
  };

  const handleHiddenExit = (e) => {
    e.preventDefault();
    if (!hiddenCode) return;
    const ok = deactivateViewMode(hiddenCode);
    if (ok) { setShowHiddenInput(false); setHiddenCode(''); window.location.reload(); }
    else { setShowHiddenInput(false); setHiddenCode(''); }
  };

  // ── Greeting + weather ──────────────────────────────────────────────────────
  const [weather, setWeather] = useState(null); // { temp, icon, label }
  const [greeting, setGreeting] = useState('');
  const [greetingIcon, setGreetingIcon] = useState('');

  useEffect(() => {
    const hour = new Date().getHours();
    if (hour >= 5  && hour < 12) { setGreeting('Good morning');   setGreetingIcon('🌅'); }
    else if (hour >= 12 && hour < 17) { setGreeting('Good afternoon'); setGreetingIcon('☀️'); }
    else if (hour >= 17 && hour < 21) { setGreeting('Good evening');   setGreetingIcon('🌆'); }
    else                               { setGreeting('Good night');     setGreetingIcon('🌙'); }
  }, []);

  useEffect(() => {
    // Junagadh, Gujarat default — browser geolocation overrides if available
    let lat = 21.5222, lon = 70.4579;
    const fetchWeather = async (la, lo) => {
      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&current=temperature_2m,weather_code&timezone=Asia%2FKolkata&forecast_days=1`;
        const r = await fetch(url);
        const d = await r.json();
        const temp = Math.round(d.current.temperature_2m);
        const code = d.current.weather_code;
        let icon, label;
        if (code === 0)                                 { icon = '☀️';  label = 'Clear sky'; }
        else if (code <= 3)                             { icon = '⛅';  label = 'Partly cloudy'; }
        else if (code <= 48)                            { icon = '🌫️'; label = 'Foggy'; }
        else if (code <= 67)                            { icon = '🌧️'; label = 'Rainy'; }
        else if (code <= 77)                            { icon = '❄️';  label = 'Snow'; }
        else if (code <= 82)                            { icon = '🌦️'; label = 'Showers'; }
        else if (code <= 99)                            { icon = '⛈️';  label = 'Thunderstorm'; }
        else                                            { icon = '🌡️'; label = 'Cloudy'; }
        setWeather({ temp, icon, label });
      } catch { /* silently skip if offline */ }
    };
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        pos => fetchWeather(pos.coords.latitude, pos.coords.longitude),
        ()  => fetchWeather(lat, lon),
        { timeout: 5000 }
      );
    } else {
      fetchWeather(lat, lon);
    }
  }, []);
  // ─────────────────────────────────────────────────────────────────────────

  // Role-based redirect
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    if (!authReady || !user) return;
    if (isKarigar()) { navigate('/karigar-dashboard', { replace: true }); return; }
    if (!isAdmin())  { navigate('/staff-dashboard',  { replace: true }); return; }
  }, [navigate, user, isAdmin, isKarigar, authReady]); // eslint-disable-line

  // Dark mode
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    if (saved !== null) return saved === 'true';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  useEffect(() => {
    if (darkMode) document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
  }, [darkMode]);
  const toggleDarkMode = () => {
    const m = !darkMode;
    setDarkMode(m);
    localStorage.setItem('darkMode', m.toString());
  };

  // Biometric popover
  const [showBiometricModal, setShowBiometricModal] = useState(false);
  const [showBiometricPopover, setShowBiometricPopover] = useState(false);
  const biometricPopoverRef = useRef(null);
  useEffect(() => {
    const handler = (e) => {
      if (biometricPopoverRef.current && !biometricPopoverRef.current.contains(e.target))
        setShowBiometricPopover(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Delivery status
  const [deliveryStatus, setDeliveryStatus] = useState({
    pending: { settlements: [], supplier_returns: [], total: 0 },
    recently_delivered: { settlements: [], supplier_returns: [] },
  });
  const fetchDeliveryStatus = async () => {
    try {
      const res = await get('/delivery/status');
      setDeliveryStatus(res.data);
    } catch { /* silent */ }
  };

  // Today's KPI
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
        todayCount:       s.today_count        || 0,
        todayAmount:      s.today_amount       || 0,
        cashPending:      m.total_cash_pending || 0,
        finePending:      m.total_fine_pending || 0,
        pendingEstimates: s.pending_estimates  || 0,
      });
    } catch { /* silent */ }
  };

  useEffect(() => { fetchDeliveryStatus(); fetchTodaySummary(); }, []); // eslint-disable-line

  const handleLogout = async () => {
    await logout();
    toast.success('Logged out successfully');
    navigate('/login', { replace: true });
  };

  const isVisible = (path) =>
    !restricted || !LIMITED_ROUTES.some(b => path === b || path.startsWith(b + '/'));

  // ─── DATA ────────────────────────────────────────────────────────────────────

  const quickActionsAll = [
    { title: 'New Invoice',     icon: IndianRupee, path: '/pos',             color: 'bg-emerald-600', desc: 'Create bill / POS' },
    { title: 'Jewellery Entry', icon: Sparkles,    path: '/jewellery-entry', color: 'bg-purple-600',  desc: 'Add new stock' },
    { title: 'Settlement',      icon: HandCoins,   path: '/settlement',      color: 'bg-teal-600',    desc: 'Supplier settlements' },
    { title: 'New Order',       icon: PlusCircle,  path: '/orders/new',      color: 'bg-blue-600',    desc: 'Create order' },
    { title: 'Advance',         icon: Wallet,      path: '/advance-money',   color: 'bg-amber-600',   desc: 'Record advance' },
    { title: 'Parcel Delivery', icon: Truck,       path: '/parcel-delivery', color: 'bg-cyan-600',    desc: 'Track deliveries' },
  ];
  const quickActions = quickActionsAll.filter(a => isVisible(a.path));

  // Hubs reduced from 6 → 3 + AdminControlPanel. Finance Hub deleted (data lived elsewhere).
  // AdminHub + SystemHub merged into /admin Control Panel.
  const hubDashboardsAll = [
    { label: 'Order Hub',      path: '/orders/hub-dashboard',     icon: Package,    description: 'Orders, deliveries, tracking',      color: 'from-blue-500 to-blue-600',       tone: 'text-blue-600 dark:text-blue-400',       bgTone: 'bg-blue-50 dark:bg-blue-900/20' },
    { label: 'Operations Hub', path: '/operations/hub-dashboard', icon: HandCoins,  description: 'Suppliers, inventory, settlements',  color: 'from-purple-500 to-purple-600',   tone: 'text-purple-600 dark:text-purple-400',   bgTone: 'bg-purple-50 dark:bg-purple-900/20' },
    { label: 'Analytics Hub',  path: '/analytics/hub-dashboard',  icon: BarChart3,  description: 'Reports, insights, predictions',     color: 'from-cyan-500 to-cyan-600',       tone: 'text-cyan-600 dark:text-cyan-400',       bgTone: 'bg-cyan-50 dark:bg-cyan-900/20' },
    { label: 'Command Center', path: '/command-center',           icon: LayoutGrid, description: 'Live KPIs, activity, watchlist', color: 'from-emerald-500 to-emerald-600', tone: 'text-emerald-600 dark:text-emerald-400', bgTone: 'bg-emerald-50 dark:bg-emerald-900/20', adminOnly: true },
    { label: 'Admin Control', path: '/admin',                    icon: ShieldCheck, description: 'Users, system, backup, tools',       color: 'from-indigo-500 to-indigo-600',   tone: 'text-indigo-600 dark:text-indigo-400',   bgTone: 'bg-indigo-50 dark:bg-indigo-900/20', adminOnly: true },
  ];
  const hubDashboards = hubDashboardsAll.filter(h => isVisible(h.path) && (!h.adminOnly || isAdmin()));

  // Modules — sorted A→Z within each category, categories in logical order
  const allModulesAll = [
    // Billing & Sales — most used, top
    { label: 'POS / Billing',         path: '/pos',                     icon: IndianRupee, color: 'text-emerald-600', category: 'Billing & Sales' },
    { label: 'All Invoices',          path: '/invoices',                icon: Package,     color: 'text-blue-600',    category: 'Billing & Sales' },
    { label: 'Pending Bills',         path: '/gst-queue',               icon: Clock,       color: 'text-amber-600',   category: 'Billing & Sales' },
    { label: 'Advance Money',         path: '/advance-money',           icon: Wallet,      color: 'text-amber-600',   category: 'Billing & Sales' },
    // Orders
    { label: 'All Orders',            path: '/orders',                  icon: Package,     color: 'text-blue-600',    category: 'Orders' },
    { label: 'New Order',             path: '/orders/new',              icon: PlusCircle,  color: 'text-blue-600',    category: 'Orders' },
    { label: 'Order Templates',       path: '/orders/templates',        icon: Copy,        color: 'text-slate-600',   category: 'Orders' },
    { label: 'Order Reports',         path: '/orders/reports',          icon: BarChart3,   color: 'text-violet-600',  category: 'Orders' },
    { label: 'Karigar View',          path: '/orders/karigar',          icon: Users,       color: 'text-orange-600',  category: 'Orders' },
    { label: 'Voice Entry',           path: '/orders/voice',            icon: Mic,         color: 'text-purple-700',  category: 'Orders' },
    { label: 'Scan Entry',            path: '/orders/scan',             icon: ScanLine,    color: 'text-indigo-600',  category: 'Orders' },
    // Operations
    { label: 'Jewellery Entry',       path: '/jewellery-entry',         icon: Sparkles,    color: 'text-pink-600',    category: 'Operations' },
    { label: 'Settlement',            path: '/settlement',              icon: HandCoins,   color: 'text-emerald-600', category: 'Operations' },
    { label: 'Gold Inventory',        path: '/inventory',               icon: Coins,       color: 'text-amber-600',   category: 'Operations' },
    { label: 'Parcel Delivery',       path: '/parcel-delivery',         icon: Truck,       color: 'text-cyan-600',    category: 'Operations' },
    // People
    { label: 'Customers',             path: '/customers',               icon: Users,       color: 'text-amber-600',   category: 'People' },
    { label: 'Customer Installments', path: '/customer-installments',   icon: TrendingUp,  color: 'text-green-600',   category: 'People' },
    { label: 'Customer Debits',       path: '/customer-debits',         icon: CreditCard,  color: 'text-red-600',     category: 'People' },
    { label: 'Suppliers',             path: '/suppliers',               icon: Users,       color: 'text-purple-600',  category: 'People' },
    // Finance
    { label: 'Cash Flow',             path: '/cash-flow',               icon: Wallet,      color: 'text-emerald-600', category: 'Finance' },
    { label: 'Ledger',                path: '/ledger',                  icon: BarChart3,   color: 'text-cyan-600',    category: 'Finance' },
    { label: 'Master Ledger',         path: '/master-ledger-analytics', icon: BarChart3,   color: 'text-indigo-600',  category: 'Finance' },
    { label: 'Payment Reminders',     path: '/payment-reminders',       icon: Bell,        color: 'text-orange-600',  category: 'Finance' },
    { label: 'WhatsApp',               path: '/whatsapp',                icon: MessageCircle, color: 'text-emerald-700', category: 'Finance' },
    { label: 'Reports',               path: '/reports',                 icon: BarChart3,   color: 'text-violet-600',  category: 'Finance' },
    // Other
    { label: 'Jewellery Card',        path: '/jewellery-card',          icon: Camera,      color: 'text-pink-600',    category: 'Other' },
  ];
  const allModules = allModulesAll.filter(m => isVisible(m.path));

  const adminModulesAll = isAdmin() ? [
    { label: 'Admin Control',             path: '/admin',            icon: ShieldCheck, color: 'text-emerald-600' },
    { label: 'Command Center',            path: '/command-center',   icon: LayoutGrid,  color: 'text-green-600' },
    { label: 'System Ops',                path: '/system-ops',       icon: ServerCog,   color: 'text-slate-600' },
    { label: 'Users',                     path: '/users',            icon: Users,       color: 'text-indigo-600' },
    { label: 'Notifications (Approvals)', path: '/notifications',    icon: Bell,        color: 'text-red-600' },
    { label: 'Gold Rates',                path: '/gold-rates',       icon: IndianRupee, color: 'text-amber-600' },
    { label: 'Supplier Returns',          path: '/supplier-returns', icon: ArrowLeft,   color: 'text-rose-600' },
    { label: 'Export Center',             path: '/export-center',    icon: Download,    color: 'text-cyan-600' },
    { label: 'Data Management',           path: '/data-management',  icon: Database,    color: 'text-gray-600' },
    { label: 'Image Storage',             path: '/r2-images',        icon: Image,       color: 'text-violet-600' },
    { label: 'Supplier Gallery',          path: '/supplier-gallery', icon: Image,       color: 'text-teal-600' },
    { label: 'Supplier Purge',            path: '/supplier-purge',   icon: Trash2,      color: 'text-red-700' },
    { label: 'Purge (Zero-Balance)',      path: '/purge',            icon: Trash2,      color: 'text-red-600' },
    { label: 'Trash / Recycle Bin',       path: '/trash',            icon: Trash2,      color: 'text-red-500' },
    { label: 'AI Safety',                 path: '/ai-safety',        icon: ShieldCheck, color: 'text-purple-600' },
    { label: 'API Credits',               path: '/api-credits',      icon: Zap,         color: 'text-yellow-600' },
    { label: 'Updates / Changelog',       path: '/updates',          icon: Sparkles,    color: 'text-emerald-600' },
  ] : [];
  const adminModules = adminModulesAll.filter(m => isVisible(m.path));

  // GlobalSearch groups
  const filterMods = (mods) => mods.filter(m => isVisible(m.path));
  const searchModules = [
    { title: 'Quick Actions', modules: filterMods([
      { title: 'New Invoice / POS', path: '/pos',             icon: IndianRupee },
      { title: 'Advance Money',     path: '/advance-money',   icon: Wallet },
      { title: 'Pending Bills',     path: '/gst-queue',       icon: Clock },
      { title: 'Jewellery Entry',   path: '/jewellery-entry', icon: Sparkles },
      { title: 'Settlement',        path: '/settlement',      icon: HandCoins },
      { title: 'New Order',         path: '/orders/new',      icon: PlusCircle },
      { title: 'All Invoices',      path: '/invoices',        icon: Package },
      { title: 'Customers',         path: '/customers',       icon: Users },
      { title: 'Cash Flow',         path: '/cash-flow',       icon: Wallet },
      { title: 'Parcel Delivery',   path: '/parcel-delivery', icon: Truck },
      { title: 'Trash',             path: '/trash',           icon: Trash2 },
    ])},
    { title: 'Hubs',    modules: hubDashboards.map(h => ({ title: h.label, path: h.path, icon: h.icon })) },
    { title: 'Modules', modules: allModules.map(m => ({ title: m.label, path: m.path, icon: m.icon })) },
    ...(isAdmin() ? [{ title: 'Admin', modules: adminModules.map(m => ({ title: m.label, path: m.path, icon: m.icon })) }] : []),
  ].filter(g => g.modules.length > 0);
  const hasSearchRole = (roles) => !roles || roles.length === 0 || isAdmin();

  // Group modules by category (preserves insertion order = logical sort)
  const CATEGORY_ORDER = ['Billing & Sales', 'Orders', 'Operations', 'People', 'Finance', 'Other'];
  const moduleCategories = {};
  CATEGORY_ORDER.forEach(cat => { moduleCategories[cat] = []; });
  allModules.forEach(m => {
    const cat = m.category || 'Other';
    if (!moduleCategories[cat]) moduleCategories[cat] = [];
    moduleCategories[cat].push(m);
  });
  // Remove empty categories
  Object.keys(moduleCategories).forEach(k => { if (!moduleCategories[k].length) delete moduleCategories[k]; });

  // ─── SUB-COMPONENTS ──────────────────────────────────────────────────────────

  const SectionHeader = ({ icon: Icon, title, subtitle, danger }) => (
    <div className="flex items-center gap-2 pt-1 mb-1">
      <Icon className={`w-4 h-4 flex-shrink-0 ${danger ? 'text-red-500' : 'text-gray-700 dark:text-gray-300'}`} />
      <h3 className={`text-[14px] font-bold tracking-tight whitespace-nowrap ${danger ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-white'}`}>{title}</h3>
      {subtitle && <span className="text-[11px] text-gray-400 dark:text-gray-500 whitespace-nowrap hidden sm:inline">{subtitle}</span>}
      <div className="flex-1 border-b border-dashed border-slate-200 dark:border-white/10 ml-1 min-w-0" />
    </div>
  );

  // ─── RENDER ──────────────────────────────────────────────────────────────────

  return (
    <div
      className="min-h-screen bg-[#FAFBFC] dark:bg-[#0F172A] text-gray-900 dark:text-white"
      style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}
    >

      {/* ── HEADER ── sticky, glassmorphism ─────────────────────────────── */}
      <header className="bg-white/90 dark:bg-[#0F172A]/90 backdrop-blur-xl border-b border-slate-200 dark:border-white/10 sticky top-0 z-50">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 py-2.5 sm:py-3">
          <div className="flex items-center gap-2 sm:gap-3">

            {/* Brand */}
            <div className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer select-none" onClick={handleShopNameTap}>
              <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-emerald-600 text-white grid place-items-center font-extrabold text-[11px] sm:text-sm flex-shrink-0">NJ</div>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white leading-tight truncate">Navrang Jewellers</h1>
                <p className="text-[10px] sm:text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 truncate">
                  Admin · {new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                </p>
              </div>
            </div>

            {/* Command Center shortcut */}
            {isAdmin() && (
              <button
                onClick={() => navigate('/command-center')}
                className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 transition-colors text-xs font-semibold flex-shrink-0"
                title="Live KPIs, activity, orders"
              >
                <LayoutGrid size={13} />
                Command Center
              </button>
            )}

            {/* Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
              {/* Search — hidden on very small screens, shown on sm+ */}
              <div className="hidden sm:block">
                <GlobalSearch modules={searchModules} hasRole={hasSearchRole} />
              </div>
              {/* AI Search — admin only */}
              {isAdmin() && (
                <AISearch firmId={currentFirmId} />
              )}
              <NotificationSystem />

              {/* Biometric */}
              <div className="relative" ref={biometricPopoverRef}>
                <button
                  onClick={() => {
                    if (user?.biometric_enabled) setShowBiometricPopover(!showBiometricPopover);
                    else setShowBiometricModal(true);
                  }}
                  className={`p-2 rounded-lg transition-colors relative ${
                    user?.biometric_enabled
                      ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400'
                      : 'hover:bg-slate-100 dark:hover:bg-white/5 text-emerald-600 dark:text-emerald-400'
                  }`}
                  title={user?.biometric_enabled ? 'View Passkeys' : 'Setup Biometric'}
                >
                  <Fingerprint className="w-4 h-4 sm:w-5 sm:h-5" />
                  {user?.biometric_enabled && (
                    <span className="absolute top-1 right-1 w-1.5 h-1.5 bg-emerald-500 rounded-full" />
                  )}
                </button>
                {showBiometricPopover && user?.biometric_enabled && (
                  <div className="absolute right-0 top-full mt-2 w-72 bg-white dark:bg-gray-800 rounded-xl shadow-2xl border border-gray-200 dark:border-gray-700 z-50">
                    <BiometricSettings onClose={() => setShowBiometricPopover(false)} />
                  </div>
                )}
              </div>

              <button onClick={toggleDarkMode} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/5 transition-colors" title="Toggle theme">
                {darkMode ? <Sun className="w-4 h-4 sm:w-5 sm:h-5" /> : <Moon className="w-4 h-4 sm:w-5 sm:h-5" />}
              </button>
              <button onClick={handleLogout} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/5 transition-colors text-gray-500 dark:text-gray-400" title="Logout">
                <LogOut className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            </div>
          </div>

          {/* Mobile search row */}
          <div className="sm:hidden mt-2">
            <GlobalSearch modules={searchModules} hasRole={hasSearchRole} />
          </div>
        </div>
      </header>

      {/* ── MAIN ────────────────────────────────────────────────────────── */}
      <main className="max-w-[1600px] mx-auto px-3 sm:px-6 py-4 sm:py-5 pb-24">

        {/* 1 — QUICK ACTIONS: 3-col on mobile, 6-col on desktop */}
        <div className="mb-4 sm:mb-5">
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 sm:gap-3">
            {quickActions.map((a) => (
              <button
                key={a.path}
                onClick={() => navigate(a.path)}
                className="group flex flex-col items-center justify-center p-3 sm:p-3.5 bg-white dark:bg-white/[0.03] rounded-xl border border-slate-200 dark:border-white/10 hover:shadow-md hover:border-emerald-300 dark:hover:border-emerald-700 m-lift touch-manipulation"
              >
                <div className={`w-10 h-10 rounded-xl ${a.color} flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform`}>
                  <a.icon className="w-5 h-5 text-white" />
                </div>
                <span className="text-[11px] sm:text-[12px] font-semibold text-gray-900 dark:text-white text-center leading-tight">{a.title}</span>
                <span className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5 hidden sm:block">{a.desc}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 2 — WELCOME + KPI STRIP */}
        <div className="bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 rounded-2xl px-4 sm:px-5 py-4 mb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
          <div>
            <h2
              className="text-[22px] sm:text-[28px] font-semibold leading-tight tracking-tight text-gray-900 dark:text-white"
              style={{ fontFamily: "'Cormorant Garamond', Georgia, serif" }}
            >
              {greeting}{greeting ? ',' : 'Welcome,'} {user?.full_name?.split(' ')[0] || user?.username} {greetingIcon}
            </h2>
            <p className="text-[11px] sm:text-[12px] text-gray-500 dark:text-gray-400 mt-1 flex items-center gap-2">
              <span>{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
              {weather && (
                <span className="flex items-center gap-1">
                  <span className="text-gray-300 dark:text-gray-600">·</span>
                  <span>{weather.icon} {weather.temp}°C</span>
                  <span className="hidden sm:inline text-gray-400">— {weather.label}</span>
                </span>
              )}
            </p>
          </div>
          {showSummary && todaySummary && (
            <div className="flex gap-2 flex-wrap m-stagger">
              {[
                { l: 'Bills',    v: todaySummary.todayCount,                              tone: 'emerald' },
                { l: 'Amount',   v: `₹${(todaySummary.todayAmount / 100000).toFixed(2)}L`, tone: 'blue' },
                { l: 'Cash Due', v: `₹${(todaySummary.cashPending / 1000).toFixed(0)}K`,  tone: 'amber' },
                { l: 'Fine Due', v: `${(todaySummary.finePending || 0).toFixed(2)}g`,     tone: 'purple' },
              ].map((k) => {
                const tone = TONE_CLASSES[k.tone] || TONE_CLASSES.emerald;
                return (
                <div
                  key={k.l}
                  className={`px-3 sm:px-3.5 py-2 min-w-[76px] sm:min-w-[88px] rounded-xl ${tone.bg} border ${tone.border}`}
                >
                  <div className={`text-[8px] sm:text-[9px] font-bold tracking-[0.14em] uppercase ${tone.text}`}>{k.l}</div>
                  <div
                    className="text-[20px] sm:text-[22px] font-semibold leading-tight tabular-nums text-gray-900 dark:text-white mt-0.5"
                    style={{ fontFamily: "'Cormorant Garamond', Georgia, serif" }}
                  >{k.v}</div>
                </div>
              );
              })}
            </div>
          )}
        </div>

        {/* 3 — PENDING ALERTS BAR */}
        {todaySummary && (todaySummary.pendingEstimates > 0 || deliveryStatus.pending.total > 0) && (
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-xl px-3 sm:px-4 py-2.5 mb-4 sm:mb-5 text-[12px] sm:text-[12.5px]">
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0" />
            {todaySummary.pendingEstimates > 0 && (
              <button onClick={() => navigate('/gst-queue')} className="text-amber-700 dark:text-amber-300 hover:underline font-semibold touch-manipulation">
                {todaySummary.pendingEstimates} pending estimates
              </button>
            )}
            {todaySummary.pendingEstimates > 0 && deliveryStatus.pending.total > 0 && <span className="text-amber-400">·</span>}
            {deliveryStatus.pending.total > 0 && (
              <button onClick={() => navigate('/parcel-delivery')} className="text-amber-700 dark:text-amber-300 hover:underline font-semibold touch-manipulation">
                {deliveryStatus.pending.total} undelivered parcels
              </button>
            )}
            <div className="flex-1" />
            <span className="text-[10px] sm:text-[11px] text-amber-600/70 dark:text-amber-400/70">Review now →</span>
          </div>
        )}

        {/* MAIN GRID: single column on mobile, 2-col on lg+ */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] xl:grid-cols-[1fr_320px] gap-4 sm:gap-6">

          {/* ── LEFT COLUMN ──────────────────────────────────────────────── */}
          <div className="space-y-5 sm:space-y-6">

            {/* DELIVERY STATUS */}
            {(deliveryStatus.pending.total > 0 ||
              deliveryStatus.recently_delivered.settlements.length > 0 ||
              deliveryStatus.recently_delivered.supplier_returns.length > 0) && (
              <div className="space-y-3">
                <SectionHeader
                  icon={Truck}
                  title="Delivery Status"
                  subtitle={`${deliveryStatus.pending.total} pending`}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {deliveryStatus.pending.total > 0 && (
                    <div className="bg-gradient-to-br from-cyan-50 to-blue-50 dark:from-cyan-500/10 dark:to-blue-500/10 border border-cyan-200 dark:border-cyan-500/30 rounded-xl p-3.5">
                      <div className="flex items-center justify-between mb-2.5">
                        <h4 className="font-bold text-cyan-800 dark:text-cyan-200 flex items-center gap-1.5 text-[12px]">
                          <Clock className="w-3.5 h-3.5" /> Pending
                        </h4>
                        <span className="bg-cyan-600 text-white text-[10px] px-2 py-0.5 rounded-full font-bold">{deliveryStatus.pending.total}</span>
                      </div>
                      <div className="space-y-1.5 max-h-36 overflow-y-auto">
                        {[...deliveryStatus.pending.settlements, ...deliveryStatus.pending.supplier_returns].slice(0, 4).map((s) => (
                          <div key={s.id} className="flex items-center justify-between text-[11.5px] bg-white/60 dark:bg-white/5 rounded-lg px-2.5 py-1.5">
                            <span className="font-medium text-gray-800 dark:text-gray-200 truncate pr-2">{s.supplier_name}</span>
                            <span className="text-gray-500 dark:text-gray-400 tabular-nums flex-shrink-0">{(s.amount || s.fine_metal_returned || 0).toFixed(3)}g</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {(deliveryStatus.recently_delivered.settlements.length > 0 || deliveryStatus.recently_delivered.supplier_returns.length > 0) && (
                    <div className="bg-gradient-to-br from-green-50 to-emerald-50 dark:from-emerald-500/10 dark:to-green-500/10 border border-emerald-200 dark:border-emerald-500/30 rounded-xl p-3.5">
                      <div className="flex items-center justify-between mb-2.5">
                        <h4 className="font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5 text-[12px]">
                          <CheckCircle className="w-3.5 h-3.5" /> Confirmed
                        </h4>
                        <span className="text-[9px] text-emerald-600/70 dark:text-emerald-400/70">last 24h</span>
                      </div>
                      <div className="space-y-1.5 max-h-36 overflow-y-auto">
                        {[...deliveryStatus.recently_delivered.settlements, ...deliveryStatus.recently_delivered.supplier_returns].slice(0, 4).map((s) => (
                          <div key={s.id} className="flex items-center justify-between text-[11.5px] bg-white/60 dark:bg-white/5 rounded-lg px-2.5 py-1.5">
                            <div className="min-w-0">
                              <div className="font-medium text-gray-800 dark:text-gray-200 truncate">{s.supplier_name}</div>
                              <div className="text-[9px] text-gray-500 mt-0.5">by {s.delivery_confirmed_by}</div>
                            </div>
                            <span className="text-emerald-600 dark:text-emerald-400 text-[10px] font-semibold flex-shrink-0 ml-2">
                              {s.delivered_at ? new Date(s.delivered_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* APPROVALS WIDGET — shown to admins only */}
            {isAdmin() && <ApprovalsWidget />}

            {/* HUB DASHBOARDS — collapsed by default to reduce dashboard clutter */}
            {hubDashboards.length > 0 && (
              <details className="group">
                <summary className="cursor-pointer list-none">
                  <div className="flex items-center justify-between bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-white/[0.06] transition-colors">
                    <div className="flex items-center gap-2">
                      <LayoutGrid className="w-4 h-4 text-slate-500" />
                      <span className="text-sm font-bold text-gray-900 dark:text-white">Dashboards</span>
                      <span className="text-[10px] text-gray-500 dark:text-gray-400">· {hubDashboards.length} specialized views</span>
                    </div>
                    <span className="text-slate-400 group-open:rotate-180 transition-transform text-sm">▾</span>
                  </div>
                </summary>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-2.5 mt-2">
                  {hubDashboards.map((hub) => (
                    <button
                      key={hub.path}
                      onClick={() => navigate(hub.path)}
                      className="group/h relative overflow-hidden bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 rounded-xl p-3 sm:p-3.5 hover:shadow-md m-lift text-left flex flex-col gap-2 touch-manipulation min-h-[80px]"
                    >
                      <div className={`absolute -top-5 -right-5 w-14 h-14 rounded-full bg-gradient-to-br ${hub.color} opacity-[0.08] dark:opacity-[0.15]`} />
                      <div className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg ${hub.bgTone} ${hub.tone} grid place-items-center group-hover/h:scale-110 transition-transform relative z-10`}>
                        <hub.icon className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                      </div>
                      <div className="relative z-10">
                        <p className="text-[12px] sm:text-[13px] font-bold text-gray-900 dark:text-white leading-tight">{hub.label}</p>
                        <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5 leading-snug line-clamp-2 hidden sm:block">{hub.description}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </details>
            )}

            {/* ALL MODULES — categorized directory */}
            <div className="space-y-3">
              <SectionHeader
                icon={LayoutGrid}
                title="All Modules"
                subtitle={`${allModules.length} modules`}
              />
              <div className="bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden">
                {Object.entries(moduleCategories).map(([cat, mods], i, arr) => (
                  <div
                    key={cat}
                    className={`px-3 sm:px-4 py-3 sm:py-3.5 ${i < arr.length - 1 ? 'border-b border-slate-100 dark:border-white/[0.06]' : ''}`}
                  >
                    <div className="text-[9px] font-bold tracking-[0.2em] uppercase text-gray-400 dark:text-gray-500 mb-2 flex items-center justify-between">
                      <span>{cat}</span>
                      <span>{mods.length}</span>
                    </div>
                    {/* 2-col on mobile, 3-col on sm, 4-col on lg */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1">
                      {mods.map((m) => (
                        <button
                          key={m.path}
                          onClick={() => navigate(m.path)}
                          className="group flex items-center gap-2 px-2 py-1.5 rounded-lg border border-transparent hover:bg-slate-50 dark:hover:bg-white/5 hover:border-slate-200 dark:hover:border-white/10 text-[11.5px] sm:text-[12px] font-medium text-gray-900 dark:text-white text-left transition-colors touch-manipulation active:scale-[0.97]"
                        >
                          <span className="w-5 h-5 sm:w-6 sm:h-6 rounded-md bg-slate-100 dark:bg-white/5 grid place-items-center flex-shrink-0">
                            <m.icon className={`w-3 h-3 sm:w-3.5 sm:h-3.5 ${m.color}`} />
                          </span>
                          <span className="flex-1 truncate">{m.label}</span>
                          <ChevronRight className="w-3 h-3 text-gray-300 dark:text-gray-600 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* ADMIN — danger-tinted section */}
            {adminModules.length > 0 && (
              <div className="space-y-3">
                <SectionHeader icon={Bell} title="Admin" subtitle="Restricted to admin role" danger />
                <div className="bg-gradient-to-br from-red-50 to-pink-50 dark:from-red-500/10 dark:to-pink-500/10 border border-red-200 dark:border-red-500/30 rounded-2xl p-2.5 sm:p-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {adminModules.map((m) => (
                      <button
                        key={m.path}
                        onClick={() => navigate(m.path)}
                        className="group flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-white/70 dark:bg-white/5 border border-white/80 dark:border-white/5 hover:bg-white dark:hover:bg-white/10 transition-colors text-left touch-manipulation active:scale-[0.97]"
                      >
                        <span className="w-7 h-7 rounded-md bg-red-100/60 dark:bg-red-500/10 grid place-items-center flex-shrink-0">
                          <m.icon className={`w-3.5 h-3.5 ${m.color}`} />
                        </span>
                        <span className="flex-1 text-[12px] sm:text-[12.5px] font-medium text-gray-900 dark:text-white truncate">{m.label}</span>
                        <ChevronRight className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ── RIGHT COLUMN — Activity Feed ─────────────────────────────── */}
          {/* On mobile: shown at bottom. On lg: sticky sidebar. */}
          <div>
            <div className="bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 rounded-2xl p-3.5 sm:p-4 lg:sticky lg:top-[72px]">
              <div className="flex items-center gap-2 mb-3">
                <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h3 className="font-bold text-[13px] text-gray-900 dark:text-white">Recent Activity</h3>
                <span className="ml-auto inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 px-2 py-0.5 rounded-full">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> Live
                </span>
              </div>
              <ActivityFeed limit={10} />
            </div>
          </div>
        </div>
      </main>

      {/* ── HIDDEN PANIC-EXIT INPUT ─────────────────────────────────────── */}
      {showHiddenInput && (
        <form onSubmit={handleHiddenExit} className="fixed bottom-4 right-4 z-[9999]">
          <input
            ref={hiddenInputRef}
            type="password"
            value={hiddenCode}
            onChange={(e) => setHiddenCode(e.target.value)}
            autoComplete="off"
            className="w-32 bg-transparent border-b border-gray-200 text-xs text-gray-400 py-1 px-2 focus:outline-none tracking-widest"
            placeholder="..."
          />
        </form>
      )}

      <BiometricSetupModal
        isOpen={showBiometricModal}
        onClose={() => setShowBiometricModal(false)}
        onSuccess={() => toast.success('Passkey registered successfully!')}
      />
    </div>
  );
};

export default Dashboard;
