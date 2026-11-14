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
import BusinessPulse from '../features/dashboard/BusinessPulse';
import { get } from '../utils/api';
import AppLayout from '../components/AppLayout';
import {
  Package, Users, HandCoins, BarChart3, Bell, LogOut,
  PlusCircle, Sparkles, Moon, Sun, CreditCard,
  TrendingUp, IndianRupee, LayoutGrid, Activity,
  Camera, ArrowLeft, Mic, ScanLine, Copy, Coins, Download, Database, Image,
  Fingerprint, Trash2, ChevronRight, ChevronDown, Wallet, Truck, Clock, CheckCircle,
  AlertCircle, MessageCircle, ShieldCheck, ServerCog, Zap,
  CloudSun, CloudFog, CloudRain, Snowflake, CloudDrizzle, CloudLightning, Thermometer,
} from 'lucide-react';

/**
 * Navrang Jewellers — Admin Dashboard
 * Warm paper world per DESIGN.md: white cards on cream, wine primary,
 * gold as the one accent, ink-tone module directory. Every section and
 * behaviour of the previous version is preserved.
 */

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

  // ── Weather chip (quiet utility, not a greeting) ────────────────────────────
  const [weather, setWeather] = useState(null); // { temp, Icon, label }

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
        let Icon, label;
        if (code === 0)      { Icon = CloudSun;        label = 'Clear sky'; }
        else if (code <= 3)  { Icon = CloudSun;        label = 'Partly cloudy'; }
        else if (code <= 48) { Icon = CloudFog;        label = 'Foggy'; }
        else if (code <= 67) { Icon = CloudRain;       label = 'Rainy'; }
        else if (code <= 77) { Icon = Snowflake;       label = 'Snow'; }
        else if (code <= 82) { Icon = CloudDrizzle;    label = 'Showers'; }
        else if (code <= 99) { Icon = CloudLightning;  label = 'Thunderstorm'; }
        else                 { Icon = Thermometer;     label = 'Cloudy'; }
        setWeather({ temp, Icon, label });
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
    // App.js listens and syncs the PWA/browser theme-color meta.
    window.dispatchEvent(new Event('navrang:theme-changed'));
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

  // One accent world: the primary action is wine, everything else is ink on sunk paper.
  const quickActionsAll = [
    { title: 'New Invoice',     icon: IndianRupee, path: '/pos',             hero: true, desc: 'Create bill / POS' },
    { title: 'Jewellery Entry', icon: Sparkles,    path: '/jewellery-entry', desc: 'Add new stock' },
    { title: 'Settlement',      icon: HandCoins,   path: '/settlement',      desc: 'Supplier settlements' },
    { title: 'New Order',       icon: PlusCircle,  path: '/orders/new',      desc: 'Create order' },
    { title: 'Advance',         icon: Wallet,      path: '/advance-money',   desc: 'Record advance' },
    { title: 'Parcel Delivery', icon: Truck,       path: '/parcel-delivery', desc: 'Track deliveries' },
  ];
  const quickActions = quickActionsAll.filter(a => isVisible(a.path));

  const hubDashboardsAll = [
    { label: 'Order Hub',      path: '/orders/hub-dashboard',     icon: Package,     description: 'Orders, deliveries, tracking' },
    { label: 'Operations Hub', path: '/operations/hub-dashboard', icon: HandCoins,   description: 'Suppliers, inventory, settlements' },
    { label: 'Analytics Hub',  path: '/analytics/hub-dashboard',  icon: BarChart3,   description: 'Reports, insights, predictions' },
    { label: 'Command Center', path: '/command-center',           icon: LayoutGrid,  description: 'Live KPIs, activity, watchlist', adminOnly: true },
    { label: 'Admin Control',  path: '/admin',                    icon: ShieldCheck, description: 'Users, system, backup, tools', adminOnly: true },
  ];
  const hubDashboards = hubDashboardsAll.filter(h => isVisible(h.path) && (!h.adminOnly || isAdmin()));

  // Modules — sorted A→Z within each category, categories in logical order.
  // Categorized with icons + ink tone, not hue (DESIGN.md rule).
  const allModulesAll = [
    // Billing & Sales — most used, top
    { label: 'POS / Billing',         path: '/pos',                     icon: IndianRupee, category: 'Billing & Sales' },
    { label: 'All Invoices',          path: '/invoices',                icon: Package,     category: 'Billing & Sales' },
    { label: 'Pending Bills',         path: '/gst-queue',               icon: Clock,       category: 'Billing & Sales' },
    { label: 'Advance Money',         path: '/advance-money',           icon: Wallet,      category: 'Billing & Sales' },
    // Orders
    { label: 'All Orders',            path: '/orders',                  icon: Package,     category: 'Orders' },
    { label: 'New Order',             path: '/orders/new',              icon: PlusCircle,  category: 'Orders' },
    { label: 'Order Templates',       path: '/orders/templates',        icon: Copy,        category: 'Orders' },
    { label: 'Order Reports',         path: '/orders/reports',          icon: BarChart3,   category: 'Orders' },
    { label: 'Karigar View',          path: '/orders/karigar',          icon: Users,       category: 'Orders' },
    { label: 'Voice Entry',           path: '/orders/voice',            icon: Mic,         category: 'Orders' },
    { label: 'Scan Entry',            path: '/orders/scan',             icon: ScanLine,    category: 'Orders' },
    // Operations
    { label: 'Jewellery Entry',       path: '/jewellery-entry',         icon: Sparkles,    category: 'Operations' },
    { label: 'Settlement',            path: '/settlement',              icon: HandCoins,   category: 'Operations' },
    { label: 'Gold Inventory',        path: '/inventory',               icon: Coins,       category: 'Operations' },
    { label: 'Parcel Delivery',       path: '/parcel-delivery',         icon: Truck,       category: 'Operations' },
    // People
    { label: 'Customers',             path: '/customers',               icon: Users,       category: 'People' },
    { label: 'Customer Installments', path: '/customer-installments',   icon: TrendingUp,  category: 'People' },
    { label: 'Customer Debits',       path: '/customer-debits',         icon: CreditCard,  category: 'People' },
    { label: 'Suppliers',             path: '/suppliers',               icon: Users,       category: 'People' },
    // Finance
    { label: 'Cash Flow',             path: '/cash-flow',               icon: Wallet,      category: 'Finance' },
    { label: 'Ledger',                path: '/ledger',                  icon: BarChart3,   category: 'Finance' },
    { label: 'Master Ledger',         path: '/master-ledger-analytics', icon: BarChart3,   category: 'Finance' },
    { label: 'Payment Reminders',     path: '/payment-reminders',       icon: Bell,        category: 'Finance' },
    { label: 'WhatsApp',              path: '/whatsapp',                icon: MessageCircle, category: 'Finance' },
    { label: 'Reports',               path: '/reports',                 icon: BarChart3,   category: 'Finance' },
    // Other
    { label: 'Jewellery Card',        path: '/jewellery-card',          icon: Camera,      category: 'Other' },
  ];
  const allModules = allModulesAll.filter(m => isVisible(m.path));

  const adminModulesAll = isAdmin() ? [
    { label: 'Admin Control',             path: '/admin',            icon: ShieldCheck },
    { label: 'Command Center',            path: '/command-center',   icon: LayoutGrid },
    { label: 'System Ops',                path: '/system-ops',       icon: ServerCog },
    { label: 'Users',                     path: '/users',            icon: Users },
    { label: 'Notifications (Approvals)', path: '/notifications',    icon: Bell },
    { label: 'Gold Rates',                path: '/gold-rates',       icon: IndianRupee },
    { label: 'Supplier Returns',          path: '/supplier-returns', icon: ArrowLeft },
    { label: 'Export Center',             path: '/export-center',    icon: Download },
    { label: 'Data Management',           path: '/data-management',  icon: Database },
    { label: 'Image Storage',             path: '/r2-images',        icon: Image },
    { label: 'Supplier Gallery',          path: '/supplier-gallery', icon: Image },
    { label: 'Supplier Purge',            path: '/supplier-purge',   icon: Trash2, danger: true },
    { label: 'Purge (Zero-Balance)',      path: '/purge',            icon: Trash2, danger: true },
    { label: 'Trash / Recycle Bin',       path: '/trash',            icon: Trash2, danger: true },
    { label: 'AI Safety',                 path: '/ai-safety',        icon: ShieldCheck },
    { label: 'API Credits',               path: '/api-credits',      icon: Zap },
    { label: 'Updates / Changelog',       path: '/updates',          icon: Sparkles },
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
      <Icon className={`w-4 h-4 flex-shrink-0 ${danger ? 'text-destructive' : 'text-muted-foreground'}`} />
      <h3 className={`text-[14px] font-semibold tracking-tight whitespace-nowrap ${danger ? 'text-destructive' : 'text-foreground'}`}>{title}</h3>
      {subtitle && <span className="text-[11px] text-muted-foreground whitespace-nowrap hidden sm:inline">{subtitle}</span>}
      <div className="flex-1 border-b border-border ml-1 min-w-0" />
    </div>
  );

  // ─── RENDER ──────────────────────────────────────────────────────────────────

  return (
    <AppLayout>
    <div className="min-h-screen bg-background text-foreground">

      {/* ── HEADER ── sticky, quiet paper surface ───────────────────────── */}
      <header className="bg-card border-b border-border sticky top-0 z-50">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 py-2.5 sm:py-3">
          <div className="flex items-center gap-2 sm:gap-3">

            {/* Brand */}
            <div className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer select-none" onClick={handleShopNameTap}>
              <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-[#5C0E1B] text-[#EBDCB6] border border-[#B58A3A] grid place-items-center font-bold text-[11px] sm:text-sm flex-shrink-0">NJ</div>
              <div className="min-w-0">
                <h1 className="font-display text-sm sm:text-base font-semibold text-foreground leading-tight truncate">Navrang Jewellers</h1>
                <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-0.5 truncate">
                  Admin · {new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                </p>
              </div>
            </div>

            {/* Command Center shortcut */}
            {isAdmin() && (
              <button
                onClick={() => navigate('/command-center')}
                className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-card text-foreground border border-border hover:bg-muted transition-colors text-xs font-medium flex-shrink-0"
                title="Live KPIs, activity, orders"
              >
                <LayoutGrid size={13} className="text-[#7A591D] dark:text-[#C89B4B]" />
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
                  className={`p-2 rounded-lg transition-colors relative ${ user?.biometric_enabled ? 'bg-[#F1ECE3] text-[#7A591D] dark:bg-[#2A231D] dark:text-[#C89B4B]' : 'hover:bg-muted hover:text-foreground' }`}
                  title={user?.biometric_enabled ? 'View Passkeys' : 'Setup Biometric'}
                >
                  <Fingerprint className="w-4 h-4 sm:w-5 sm:h-5" />
                  {user?.biometric_enabled && (
                    <span className="absolute top-1 right-1 w-1.5 h-1.5 bg-[#B58A3A] rounded-full" />
                  )}
                </button>
                {showBiometricPopover && user?.biometric_enabled && (
                  <div className="absolute right-0 top-full mt-2 w-72 bg-card rounded-xl shadow-card-lg border border-border z-50">
                    <BiometricSettings onClose={() => setShowBiometricPopover(false)} />
                  </div>
                )}
              </div>

              <button onClick={toggleDarkMode} className="p-2 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors" title="Toggle theme">
                {darkMode ? <Sun className="w-4 h-4 sm:w-5 sm:h-5" /> : <Moon className="w-4 h-4 sm:w-5 sm:h-5" />}
              </button>
              <button onClick={handleLogout} className="p-2 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors" title="Logout">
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
                className="flex flex-col items-center justify-center p-3 sm:p-3.5 bg-card rounded-card border border-border hover:border-foreground/15 hover:shadow-card-hover m-lift touch-manipulation"
              >
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-1.5 ${ a.hero ? 'bg-[#5C0E1B] text-[#EBDCB6] dark:bg-[#7A1F2E] dark:text-[#F7EFDD]' : 'bg-muted dark:text-[#CBBBA9]' }`}>
                  <a.icon className="w-5 h-5" />
                </div>
                <span className="text-[11px] sm:text-[12px] font-medium text-foreground text-center leading-tight">{a.title}</span>
                <span className="text-[10px] text-muted-foreground mt-0.5 hidden sm:block">{a.desc}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 2 — TODAY + KPI STRIP */}
        <div className="bg-card border border-border rounded-card-lg px-4 sm:px-5 py-4 mb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
          <div>
            <h2 className="font-display text-[22px] sm:text-[26px] font-semibold leading-tight tracking-tight text-foreground">
              Today
            </h2>
            <p className="text-[11px] sm:text-[12px] text-muted-foreground mt-1 flex items-center gap-2">
              <span>{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
              {weather && (
                <span className="flex items-center gap-1">
                  <span className="text-border">·</span>
                  <weather.Icon className="w-3.5 h-3.5" />
                  <span className="tabular-nums">{weather.temp}°C</span>
                  <span className="hidden sm:inline">— {weather.label}</span>
                </span>
              )}
            </p>
          </div>
          {showSummary && todaySummary && (
            <div className="flex gap-2 flex-wrap m-stagger">
              {[
                { l: 'Bills',    v: todaySummary.todayCount,                              value: 'text-foreground' },
                { l: 'Amount',   v: `₹${(todaySummary.todayAmount / 100000).toFixed(2)}L`, value: 'text-[#7A591D] dark:text-[#C89B4B]' },
                { l: 'Cash Due', v: `₹${(todaySummary.cashPending / 1000).toFixed(0)}K`,  value: 'text-destructive' },
                { l: 'Fine Due', v: `${(todaySummary.finePending || 0).toFixed(2)}g`,     value: 'text-destructive' },
              ].map((k) => (
                <div
                  key={k.l}
                  className="px-3 sm:px-3.5 py-2 min-w-[76px] sm:min-w-[88px] rounded-xl bg-muted border border-border"
                >
                  <div className="text-[8px] sm:text-[9px] font-medium tracking-[0.1em] uppercase text-muted-foreground">{k.l}</div>
                  <div className={`text-[20px] sm:text-[22px] font-semibold leading-tight tabular-nums mt-0.5 ${k.value}`}>{k.v}</div>
                </div>
              ))}
            </div>
          )}
          {showSummary && <BusinessPulse firmId={currentFirmId} />}
        </div>

        {/* 3 — PENDING ALERTS BAR */}
        {todaySummary && (todaySummary.pendingEstimates > 0 || deliveryStatus.pending.total > 0) && (
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 bg-[hsl(var(--warning)/0.08)] border border-[hsl(var(--warning)/0.25)] rounded-xl px-3 sm:px-4 py-2.5 mb-4 sm:mb-5 text-[12px] sm:text-[12.5px]">
            <AlertCircle className="w-4 h-4 text-[hsl(var(--warning))] flex-shrink-0" />
            {todaySummary.pendingEstimates > 0 && (
              <button onClick={() => navigate('/gst-queue')} className="text-[hsl(var(--warning))] hover:underline font-medium touch-manipulation">
                {todaySummary.pendingEstimates} pending estimates
              </button>
            )}
            {todaySummary.pendingEstimates > 0 && deliveryStatus.pending.total > 0 && <span className="text-[hsl(var(--warning)/0.5)]">·</span>}
            {deliveryStatus.pending.total > 0 && (
              <button onClick={() => navigate('/parcel-delivery')} className="text-[hsl(var(--warning))] hover:underline font-medium touch-manipulation">
                {deliveryStatus.pending.total} undelivered parcels
              </button>
            )}
            <div className="flex-1" />
            <span className="text-[10px] sm:text-[11px] text-[hsl(var(--warning)/0.8)]">Review now →</span>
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
                    <div className="bg-card border border-border rounded-card p-3.5">
                      <div className="flex items-center justify-between mb-2.5">
                        <h4 className="font-semibold text-foreground flex items-center gap-1.5 text-[12px]">
                          <Clock className="w-3.5 h-3.5 text-[hsl(var(--warning))]" /> Pending
                        </h4>
                        <span className="bg-[hsl(var(--warning)/0.12)] text-[hsl(var(--warning))] text-[10px] px-2 py-0.5 rounded-full font-medium tabular-nums">{deliveryStatus.pending.total}</span>
                      </div>
                      <div className="space-y-1.5 max-h-36 overflow-y-auto">
                        {[...deliveryStatus.pending.settlements, ...deliveryStatus.pending.supplier_returns].slice(0, 4).map((s) => (
                          <div key={s.id} className="flex items-center justify-between text-[11.5px] bg-muted rounded-lg px-2.5 py-1.5">
                            <span className="font-medium text-foreground truncate pr-2">{s.supplier_name}</span>
                            <span className="text-muted-foreground tabular-nums font-mono flex-shrink-0">{(s.amount || s.fine_metal_returned || 0).toFixed(3)}g</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {(deliveryStatus.recently_delivered.settlements.length > 0 || deliveryStatus.recently_delivered.supplier_returns.length > 0) && (
                    <div className="bg-card border border-border rounded-card p-3.5">
                      <div className="flex items-center justify-between mb-2.5">
                        <h4 className="font-semibold text-foreground flex items-center gap-1.5 text-[12px]">
                          <CheckCircle className="w-3.5 h-3.5 text-[hsl(var(--success))]" /> Confirmed
                        </h4>
                        <span className="text-[9px] text-muted-foreground">last 24h</span>
                      </div>
                      <div className="space-y-1.5 max-h-36 overflow-y-auto">
                        {[...deliveryStatus.recently_delivered.settlements, ...deliveryStatus.recently_delivered.supplier_returns].slice(0, 4).map((s) => (
                          <div key={s.id} className="flex items-center justify-between text-[11.5px] bg-muted rounded-lg px-2.5 py-1.5">
                            <div className="min-w-0">
                              <div className="font-medium text-foreground truncate">{s.supplier_name}</div>
                              <div className="text-[9px] text-muted-foreground mt-0.5">by {s.delivery_confirmed_by}</div>
                            </div>
                            <span className="text-[hsl(var(--success))] text-[10px] font-medium flex-shrink-0 ml-2">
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
                  <div className="flex items-center justify-between bg-card border border-border rounded-card px-3 py-2.5 hover:bg-muted transition-colors">
                    <div className="flex items-center gap-2">
                      <LayoutGrid className="w-4 h-4 text-muted-foreground" />
                      <span className="text-sm font-semibold text-foreground">Dashboards</span>
                      <span className="text-[10px] text-muted-foreground">· {hubDashboards.length} specialized views</span>
                    </div>
                    <ChevronDown className="w-4 h-4 text-muted-foreground group-open:rotate-180 transition-transform" />
                  </div>
                </summary>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-2.5 mt-2">
                  {hubDashboards.map((hub) => (
                    <button
                      key={hub.path}
                      onClick={() => navigate(hub.path)}
                      className="bg-card border border-border rounded-card p-3 sm:p-3.5 hover:border-foreground/15 hover:shadow-card-hover m-lift text-left flex flex-col gap-2 touch-manipulation min-h-[80px]"
                    >
                      <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#F1ECE3] text-[#7A591D] dark:bg-[#2A231D] dark:text-[#C89B4B] grid place-items-center">
                        <hub.icon className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                      </div>
                      <div>
                        <p className="text-[12px] sm:text-[13px] font-semibold text-foreground leading-tight">{hub.label}</p>
                        <p className="text-[10px] text-muted-foreground mt-0.5 leading-snug line-clamp-2 hidden sm:block">{hub.description}</p>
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
              <div className="bg-card border border-border rounded-card-lg overflow-hidden">
                {Object.entries(moduleCategories).map(([cat, mods], i, arr) => (
                  <div
                    key={cat}
                    className={`px-3 sm:px-4 py-3 sm:py-3.5 ${i < arr.length - 1 ? 'border-b border-border' : ''}`}
                  >
                    <div className="text-[9px] font-medium tracking-[0.1em] uppercase text-muted-foreground mb-2 flex items-center justify-between">
                      <span>{cat}</span>
                      <span className="tabular-nums">{mods.length}</span>
                    </div>
                    {/* 2-col on mobile, 3-col on sm, 4-col on lg */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1">
                      {mods.map((m) => (
                        <button
                          key={m.path}
                          onClick={() => navigate(m.path)}
                          className="group flex items-center gap-2 px-2 py-1.5 rounded-lg border border-transparent hover:bg-muted hover:border-border text-[11.5px] sm:text-[12px] font-medium text-foreground text-left transition-colors touch-manipulation active:scale-[0.97]"
                        >
                          <span className="w-5 h-5 sm:w-6 sm:h-6 rounded-md bg-muted grid place-items-center flex-shrink-0">
                            <m.icon className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#5C4A3F] dark:text-[#CBBBA9]" />
                          </span>
                          <span className="flex-1 truncate">{m.label}</span>
                          <ChevronRight className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* ADMIN — restricted section */}
            {adminModules.length > 0 && (
              <div className="space-y-3">
                <SectionHeader icon={ShieldCheck} title="Admin" subtitle="Restricted to admin role" danger />
                <div className="bg-card border border-[hsl(var(--destructive)/0.2)] rounded-card-lg p-2.5 sm:p-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {adminModules.map((m) => (
                      <button
                        key={m.path}
                        onClick={() => navigate(m.path)}
                        className="group flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-muted border border-transparent hover:border-border transition-colors text-left touch-manipulation active:scale-[0.97]"
                      >
                        <span className="w-7 h-7 rounded-md bg-card grid place-items-center flex-shrink-0">
                          <m.icon className={`w-3.5 h-3.5 ${m.danger ? 'text-destructive' : 'text-[#5C4A3F] dark:text-[#CBBBA9]'}`} />
                        </span>
                        <span className="flex-1 text-[12px] sm:text-[12.5px] font-medium text-foreground truncate">{m.label}</span>
                        <ChevronRight className="w-3.5 h-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0" />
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
            <div className="bg-card border border-border rounded-card-lg p-3.5 sm:p-4 lg:sticky lg:top-[72px]">
              <div className="flex items-center gap-2 mb-3">
                <Activity className="w-4 h-4 text-[#7A591D] dark:text-[#C89B4B]" />
                <h3 className="font-semibold text-[13px] text-foreground">Recent Activity</h3>
                <span className="ml-auto inline-flex items-center gap-1 text-[9px] font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#B58A3A]" /> Live
                </span>
              </div>
              <ActivityFeed limit={6} />
            </div>
          </div>
        </div>
      </main>

      {/* ── HIDDEN PANIC-EXIT INPUT ─────────────────────────────────────── */}
      {showHiddenInput && (
        <form onSubmit={handleHiddenExit} className="fixed bottom-4 right-4 z-[95]">
          <input
            ref={hiddenInputRef}
            type="password"
            value={hiddenCode}
            onChange={(e) => setHiddenCode(e.target.value)}
            autoComplete="off"
            className="w-32 bg-transparent border-b border-border text-xs text-muted-foreground py-1 px-2 focus:outline-none tracking-widest"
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
    </AppLayout>
  );
};

export default Dashboard;