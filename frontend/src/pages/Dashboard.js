import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import NotificationSystem from '../components/NotificationSystem';
import ActivityFeed from '../components/dashboard/ActivityFeed';
import GlobalSearch from '../components/GlobalSearch';
import BiometricSettings from '../components/BiometricSettings';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/ui/tooltip';
import { get } from '../utils/api';
import {
  Package, Users, TrendingUp, TrendingDown, LogOut,
  PlusCircle, ListChecks, Mic, Camera, HandCoins, Sparkles,
  BarChart3, Search, Moon, Sun, Settings as SettingsIcon,
  Trash2, Bell, LayoutDashboard, CheckSquare, Archive, Clock,
  CreditCard, PackageX, Fingerprint, AlertTriangle, Calendar,
  DollarSign, IndianRupee, ArrowUpRight, ArrowDownRight, Loader2
} from 'lucide-react';
import {
  LineChart, Line, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer
} from 'recharts';

/**
 * 🚀 NAVRANG JEWELLERS - MOBILE-FIRST DASHBOARD
 *
 * 99% mobile usage - optimized for touch devices
 *
 * New features:
 * - Key Metrics Cards (Revenue, Inventory, Orders, Cash Flow)
 * - Sales Trend Chart (7-day visualization)
 * - Urgent Alerts (overdue installments, pending approvals)
 * - Today's Deadlines (time-sensitive tasks)
 * - Live activity feed
 * - Global search
 * - Organized module categories
 */
const Dashboard = () => {
  const navigate = useNavigate();
  const { user, logout, hasRole, biometricEnabled } = useAuth();
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    if (saved !== null) return saved === 'true';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [versions, setVersions] = useState({ frontend: null, backend: null });

  // Dashboard metrics state
  const [metrics, setMetrics] = useState(null);
  const [salesTrend, setSalesTrend] = useState([]);
  const [urgentAlerts, setUrgentAlerts] = useState([]);
  const [todaysDeadlines, setTodaysDeadlines] = useState([]);
  const [loadingMetrics, setLoadingMetrics] = useState(true);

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

  // Fetch dashboard metrics
  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    setLoadingMetrics(true);
    try {
      // Fetch metrics
      const metricsData = await get('/analytics/dashboard-metrics');
      setMetrics(metricsData);

      // Fetch sales trend
      const trendData = await get('/analytics/sales-trend?period=week');
      setSalesTrend(trendData.data || []);

      // Fetch urgent alerts (overdue installments, pending approvals)
      const alertsData = await get('/payment-reminders?status=pending&page_size=5');
      setUrgentAlerts(alertsData.items?.filter(item => {
        const dueDate = new Date(item.due_date);
        const today = new Date();
        return dueDate <= today;
      }) || []);

      // Fetch today's deadlines (orders due soon)
      const deadlinesData = await get('/orders/dashboard/due-soon?days=1&limit=10');
      setTodaysDeadlines(deadlinesData || []);

    } catch (error) {
      console.error('Failed to fetch dashboard data:', error);
      // Set default values on error
      setMetrics({
        today_revenue: 0,
        revenue_change: 0,
        pending_orders: 0,
        inventory_balance: 0,
        cash_receivables: 0,
        cash_payables: 0
      });
    } finally {
      setLoadingMetrics(false);
    }
  };

  // Fetch version info for admins
  useEffect(() => {
    if (hasRole(['admin'])) {
      fetch('/VERSION')
        .then(res => res.text())
        .then(version => setVersions(prev => ({ ...prev, frontend: version.trim() })))
        .catch(err => console.error('Failed to fetch frontend version:', err));

      fetch(`${process.env.REACT_APP_BACKEND_URL}/api/health/version`)
        .then(res => res.json())
        .then(data => setVersions(prev => ({ ...prev, backend: data.version })))
        .catch(err => console.error('Failed to fetch backend version:', err));
    }
  }, [hasRole]);

  const handleLogout = () => {
    logout();
    toast.success('Logged out successfully');
    navigate('/login');
  };

  // Get greeting based on time of day
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return '🌅 Good Morning';
    if (hour < 17) return '☀️ Good Afternoon';
    if (hour < 20) return '🌆 Good Evening';
    return '🌙 Good Night';
  };

  // 🚀 QUICK ACTIONS - 4 Primary Actions (Mobile-optimized)
  const quickActions = [
    {
      title: 'Add Entry',
      subtitle: 'Receive jewellery',
      icon: Sparkles,
      path: '/jewellery-entry',
      gradient: 'from-purple-500 to-pink-500',
      roles: ['admin', 'staff']
    },
    {
      title: 'Settlement',
      subtitle: 'Pay suppliers',
      icon: HandCoins,
      path: '/settlement',
      gradient: 'from-emerald-500 to-teal-500',
      roles: ['admin', 'staff']
    },
    {
      title: 'Ledger',
      subtitle: 'Check balances',
      icon: BarChart3,
      path: '/ledger',
      gradient: 'from-blue-500 to-cyan-500',
      roles: ['admin', 'staff', 'karigar']
    },
    {
      title: 'New Order',
      subtitle: 'Create order',
      icon: Package,
      path: '/orders/new',
      gradient: 'from-amber-500 to-orange-500',
      roles: ['admin', 'staff']
    }
  ];

  // 📊 KEY METRICS CARDS DATA (Mobile-optimized)
  const keyMetrics = [
    {
      title: 'Revenue',
      value: metrics?.today_revenue ? `₹${(metrics.today_revenue / 1000).toFixed(1)}K` : '₹0',
      change: metrics?.revenue_change || 0,
      icon: IndianRupee,
      color: 'emerald',
      details: 'Today'
    },
    {
      title: 'Gold Stock',
      value: metrics?.inventory_balance ? `${metrics.inventory_balance.toFixed(1)}g` : '0g',
      change: metrics?.inventory_change || 0,
      icon: Package,
      color: 'amber',
      details: 'Available'
    },
    {
      title: 'Pending',
      value: String(metrics?.pending_orders || 0),
      change: metrics?.orders_change || 0,
      icon: Package,
      color: 'blue',
      details: 'Orders'
    },
    {
      title: 'Cash Flow',
      value: '₹' + ((metrics?.cash_receivables || 0) - (metrics?.cash_payables || 0)).toLocaleString('en-IN'),
      change: ((metrics?.cash_receivables || 0) - (metrics?.cash_payables || 0)) > 0 ? 5 : -2,
      icon: TrendingUp,
      color: 'purple',
      details: 'Net flow'
    }
  ];

  // 📱 ALL MODULES - Categorized (Mobile-optimized)
  const moduleCategories = [
    {
      id: 'orders',
      title: 'Orders',
      icon: Package,
      color: 'text-blue-600 dark:text-blue-400',
      modules: [
        { title: 'All Orders', icon: ListChecks, path: '/orders', roles: ['admin', 'staff'] },
        { title: 'Dashboard', icon: LayoutDashboard, path: '/orders/dashboard', roles: ['admin', 'staff'] },
        { title: 'Voice', icon: Mic, path: '/orders/voice', roles: ['admin', 'staff'], badge: 'AI' },
        { title: 'Scan', icon: Camera, path: '/orders/scan', roles: ['admin', 'staff'], badge: 'AI' },
        { title: 'Hub', icon: Package, path: '/orders/hub', roles: ['admin', 'staff'] },
        { title: 'Templates', icon: ListChecks, path: '/orders/templates', roles: ['admin', 'staff'] },
        { title: 'Track', icon: Search, path: '/track-order', roles: ['admin', 'staff'] }
      ]
    },
    {
      id: 'operations',
      title: 'Operations',
      icon: SettingsIcon,
      color: 'text-purple-600 dark:text-purple-400',
      modules: [
        { title: 'Suppliers', icon: Users, path: '/suppliers', roles: ['admin', 'staff'] },
        { title: 'Master', icon: Users, path: '/supplier-master', roles: ['admin', 'staff'] },
        { title: 'Customers', icon: Users, path: '/customers', roles: ['admin', 'staff'], badge: 'NEW' },
        { title: 'Settlement', icon: HandCoins, path: '/settlement', roles: ['admin', 'staff'] },
        { title: 'Returns', icon: PackageX, path: '/supplier-returns', roles: ['admin', 'staff'] },
        { title: 'Card', icon: Sparkles, path: '/jewellery-card', roles: ['admin', 'staff'] },
        { title: 'Inventory', icon: Archive, path: '/inventory', roles: ['admin', 'staff'] }
      ]
    },
    {
      id: 'finance',
      title: 'Finance',
      icon: CreditCard,
      color: 'text-emerald-600 dark:text-emerald-400',
      modules: [
        { title: 'Installments', icon: TrendingUp, path: '/customer-installments', roles: ['admin', 'staff'] },
        { title: 'Debits', icon: CreditCard, path: '/customer-debits', roles: ['admin', 'staff'] },
        { title: 'Reminders', icon: Clock, path: '/payment-reminders', roles: ['admin', 'staff'] }
      ]
    },
    {
      id: 'analytics',
      title: 'Analytics',
      icon: BarChart3,
      color: 'text-cyan-600 dark:text-cyan-400',
      modules: [
        { title: 'Ledger', icon: BarChart3, path: '/ledger', roles: ['admin', 'staff', 'karigar'] },
        { title: 'Master Analytics', icon: BarChart3, path: '/master-ledger-analytics', roles: ['admin', 'staff'] },
        { title: 'Reports', icon: BarChart3, path: '/reports', roles: ['admin'] }
      ]
    },
    {
      id: 'admin-tools',
      title: 'Admin',
      icon: SettingsIcon,
      color: 'text-indigo-600 dark:text-indigo-400',
      modules: [
        { title: 'Gold Rates', icon: TrendingUp, path: '/gold-rates', roles: ['admin'] },
        { title: 'Export', icon: Archive, path: '/export-center', roles: ['admin'] },
        { title: 'Notifications', icon: Bell, path: '/notifications', roles: ['admin'] },
        { title: 'Users', icon: Users, path: '/users', roles: ['admin'] }
      ]
    },
    {
      id: 'system',
      title: 'System',
      icon: SettingsIcon,
      color: 'text-slate-600 dark:text-slate-400',
      modules: [
        { title: 'Images', icon: Camera, path: '/r2-images', roles: ['admin'] },
        { title: 'Data', icon: BarChart3, path: '/data-management', roles: ['admin'], badge: '⚠️' },
        { title: 'Purge', icon: Trash2, path: '/purge', roles: ['admin'], badge: '🔥' }
      ]
    }
  ];

  // Format currency
  const formatCurrency = (value) => {
    if (!value) return '₹0';
    return '₹' + Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900">
      {/* 🎨 Header - Mobile-optimized */}
      <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-50 shadow-sm">
        <div className="w-full px-3 py-2 md:px-6 md:py-4">
          <div className="flex items-center justify-between">
            <div className="flex-1 min-w-0">
              <h1 className="text-lg md:text-3xl font-bold bg-gradient-to-r from-emerald-600 to-cyan-600 bg-clip-text text-transparent truncate">
                Navrang Jewellers
              </h1>
              <div className="flex items-center gap-1 md:gap-2 mt-0.5">
                <p className="text-xs md:text-sm text-slate-600 dark:text-gray-400 truncate">
                  {getGreeting()}, <span className="font-semibold">{user?.full_name}</span>!
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 md:gap-3 ml-2">
              <NotificationSystem />
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={toggleDarkMode}
                      className="rounded-full p-2 md:p-2 min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0"
                      aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
                    >
                      {darkMode ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{darkMode ? "Switch to light mode" : "Switch to dark mode"}</p>
                  </TooltipContent>
                </Tooltip>

                <Popover>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <PopoverTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="rounded-full p-2 md:p-2 min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0"
                          aria-label="Biometric settings"
                        >
                          <Fingerprint className="h-5 w-5" />
                        </Button>
                      </PopoverTrigger>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>Biometric settings</p>
                    </TooltipContent>
                  </Tooltip>
                  <PopoverContent className="w-80 p-0" align="end">
                    <BiometricSettings />
                  </PopoverContent>
                </Popover>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleLogout}
                      className="border-2 text-xs md:text-sm px-2 md:px-3 min-h-[40px] md:min-h-0"
                      aria-label="Logout"
                    >
                      <LogOut className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>Logout</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
          </div>
        </div>
      </div>

      <div className="w-full px-3 py-3 md:px-6 md:py-8">
        {/* 🔍 GLOBAL SEARCH */}
        <div className="mb-4 md:mb-8 animate-fadeIn">
          <GlobalSearch modules={moduleCategories} hasRole={hasRole} />
        </div>

        {/* 📊 KEY METRICS CARDS - Mobile-optimized grid */}
        <div className="mb-4 md:mb-8 animate-fadeIn" style={{ animationDelay: '0.05s' }}>
          {loadingMetrics ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-4">
              {[1, 2, 3, 4].map((i) => (
                <Card key={i} className="p-3 md:p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border border-slate-200 dark:border-gray-700">
                  <div className="flex items-center justify-center h-20 md:h-24">
                    <Loader2 className="h-6 w-6 md:h-8 md:w-8 animate-spin text-emerald-600" />
                  </div>
                </Card>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-4">
              {keyMetrics.map((metric, idx) => {
                const Icon = metric.icon;
                const isPositive = metric.change >= 0;
                return (
                  <Card
                    key={idx}
                    className="active:scale-[1.02] active:shadow-lg transition-all duration-200 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700 p-3 md:p-4"
                  >
                    <div className="flex items-start justify-between mb-2">
                      <div className={`p-1.5 md:p-2 rounded-lg bg-${metric.color}-500 bg-opacity-20`}>
                        <Icon className={`h-4 w-4 md:h-5 md:w-5 text-${metric.color}-600 dark:text-${metric.color}-400`} />
                      </div>
                      {isPositive ? (
                        <ArrowUpRight className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <ArrowDownRight className="h-3 w-3 text-red-600" />
                      )}
                    </div>
                    <p className="text-xl md:text-2xl font-bold text-slate-800 dark:text-white mb-0.5">{metric.value}</p>
                    <p className="text-xs md:text-sm text-slate-600 dark:text-gray-400 font-medium">{metric.title}</p>
                    <p className="text-[10px] md:text-xs text-slate-500 dark:text-gray-500">{metric.details}</p>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        {/* 📈 SALES TREND CHART - Mobile height optimized */}
        <div className="mb-4 md:mb-8 animate-fadeIn" style={{ animationDelay: '0.1s' }}>
          <h2 className="text-base md:text-xl font-bold text-slate-800 dark:text-white mb-2 md:mb-4 flex items-center gap-2">
            <TrendingUp className="h-4 w-4 md:h-6 md:w-6 text-emerald-600" />
            <span>Sales (7 days)</span>
          </h2>
          <Card className="p-3 md:p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border border-slate-200 dark:border-gray-700">
            {loadingMetrics ? (
              <div className="flex items-center justify-center h-48 md:h-64">
                <Loader2 className="h-6 w-6 md:h-8 md:w-8 animate-spin text-emerald-600" />
              </div>
            ) : salesTrend.length > 0 ? (
              <ResponsiveContainer width="100%" height={180}>
                <AreaChart data={salesTrend}>
                  <defs>
                    <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#059669" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#059669" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: '#64748b', fontSize: 10 }}
                    tickFormatter={(value) => new Date(value).toLocaleDateString('en-IN', { weekday: 'short' })}
                  />
                  <YAxis
                    tick={{ fill: '#64748b', fontSize: 10 }}
                    tickFormatter={(value) => '₹' + (value / 1000) + 'K'}
                  />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: 'rgba(255, 255, 255, 0.95)',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)',
                      fontSize: '12px'
                    }}
                    formatter={(value) => [formatCurrency(value), 'Sales']}
                    labelFormatter={(value) => new Date(value).toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric' })}
                  />
                  <Area
                    type="monotone"
                    dataKey="amount"
                    stroke="#059669"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#colorSales)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-48 md:h-64 text-slate-500 dark:text-gray-400 text-sm md:text-base">
                No sales data available
              </div>
            )}
          </Card>
        </div>

        {/* 🚀 QUICK ACTIONS - Mobile-first: single column */}
        <div className="mb-4 md:mb-8 animate-fadeIn" style={{ animationDelay: '0.15s' }}>
          <h2 className="text-base md:text-xl font-bold text-slate-800 dark:text-white mb-2 md:mb-4 flex items-center gap-2">
            <Sparkles className="h-4 w-4 md:h-6 md:w-6 text-emerald-600" />
            <span>Quick Actions</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 md:gap-4">
            {quickActions.filter(action => hasRole(action.roles)).map((action, idx) => {
              const Icon = action.icon;
              return (
                <Card
                  key={idx}
                  onClick={() => navigate(action.path)}
                  className={`active:scale-[0.98] active:shadow-lg transition-all duration-200 cursor-pointer bg-gradient-to-br ${action.gradient} border-0 p-4 min-h-[80px] md:min-h-0`}
                >
                  <div className="flex items-center gap-3 md:gap-4">
                    <div className="bg-white/20 backdrop-blur-sm p-2 md:p-3 rounded-xl min-h-[48px] min-w-[48px] md:min-h-0 md:min-w-0 flex items-center justify-center">
                      <Icon className="h-6 w-6 md:h-8 md:w-8 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-base md:text-xl font-bold text-white mb-0.5">{action.title}</h3>
                      <p className="text-xs md:text-sm text-white/90 truncate">{action.subtitle}</p>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>

        {/* 🚨 URGENT ALERTS - Mobile-optimized */}
        {urgentAlerts.length > 0 && (
          <div className="mb-4 md:mb-8 animate-fadeIn" style={{ animationDelay: '0.2s' }}>
            <h2 className="text-base md:text-xl font-bold text-slate-800 dark:text-white mb-2 md:mb-4 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 md:h-6 md:w-6 text-amber-600" />
              <span>Urgent ({urgentAlerts.length})</span>
            </h2>
            <Card className="p-3 md:p-4 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border border-slate-200 dark:border-gray-700">
              <div className="space-y-2 md:space-y-3">
                {urgentAlerts.slice(0, 5).map((alert) => (
                  <div
                    key={alert.id}
                    className="flex items-center gap-2 md:gap-3 p-2 md:p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg active:bg-amber-100 dark:active:bg-amber-900/30 transition-colors cursor-pointer"
                    onClick={() => navigate('/payment-reminders')}
                  >
                    <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-800 dark:text-white truncate">{alert.customer_name}</p>
                      <p className="text-xs text-slate-600 dark:text-gray-400">
                        ₹{parseFloat(alert.amount).toLocaleString('en-IN')} due {new Date(alert.due_date).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}

        {/* 📅 TODAY'S DEADLINES - Mobile-optimized */}
        {todaysDeadlines.length > 0 && (
          <div className="mb-4 md:mb-8 animate-fadeIn" style={{ animationDelay: '0.25s' }}>
            <h2 className="text-base md:text-xl font-bold text-slate-800 dark:text-white mb-2 md:mb-4 flex items-center gap-2">
              <Calendar className="h-4 w-4 md:h-6 md:w-6 text-emerald-600" />
              <span>Due Today ({todaysDeadlines.length})</span>
            </h2>
            <Card className="p-3 md:p-4 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border border-slate-200 dark:border-gray-700">
              <div className="space-y-2">
                {todaysDeadlines.slice(0, 5).map((deadline) => (
                  <div
                    key={deadline.id}
                    className="flex items-center gap-2 md:gap-3 p-2 md:p-3 bg-slate-50 dark:bg-gray-700/50 rounded-lg active:bg-slate-100 dark:active:bg-gray-700 transition-colors cursor-pointer"
                    onClick={() => navigate(`/orders/${deadline.id}`)}
                  >
                    <div className="p-1.5 md:p-2 bg-blue-100 dark:bg-blue-900/30 rounded-lg min-h-[32px] min-w-[32px] md:min-h-0 md:min-w-0 flex items-center justify-center">
                      <Package className="h-3 w-3 md:h-4 md:w-4 text-blue-600 dark:text-blue-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-800 dark:text-white truncate">{deadline.customer_name}</p>
                      <p className="text-xs text-slate-600 dark:text-gray-400">
                        #{deadline.order_number?.slice(-6)} • ₹{parseFloat(deadline.grand_total || 0).toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}

        {/* 🔥 LIVE ACTIVITY FEED */}
        <div className="mb-4 md:mb-8 animate-fadeIn" style={{ animationDelay: '0.3s' }}>
          <ActivityFeed />
        </div>

        {/* 📱 ALL MODULES - Mobile-optimized grid */}
        <div className="animate-fadeIn" style={{ animationDelay: '0.35s' }}>
          <h2 className="text-base md:text-xl font-bold text-slate-800 dark:text-white mb-3 md:mb-6 flex items-center gap-2">
            <Package className="h-4 w-4 md:h-6 md:w-6 text-emerald-600" />
            <span>All Modules</span>
          </h2>

          {/* Module Grid - Grouped by Category - Mobile: 1 col, Tablet: 2 cols */}
          {moduleCategories.map(category => {
            const CategoryIcon = category.icon;
            const visibleModules = category.modules.filter(m => hasRole(m.roles));
            if (visibleModules.length === 0) return null;

            return (
              <div key={category.id} className="mb-4 md:mb-8">
                {/* Category Header */}
                <div className="flex items-center gap-2 mb-2 md:mb-4">
                  <CategoryIcon className={`h-4 w-4 md:h-5 md:w-5 ${category.color}`} />
                  <h3 className="text-sm md:text-lg font-bold text-slate-800 dark:text-white">
                    {category.title}
                  </h3>
                  <span className="text-[10px] md:text-xs font-semibold text-slate-500 dark:text-gray-400 bg-slate-100 dark:bg-gray-700 px-1.5 md:px-2 py-0.5 rounded-full">
                    {visibleModules.length}
                  </span>
                </div>

                {/* Modules Grid - Mobile-optimized */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2 md:gap-4">
                  {visibleModules.map((module) => {
                    const ModuleIcon = module.icon;
                    return (
                      <Card
                        key={module.title}
                        onClick={() => navigate(module.path)}
                        className="active:scale-[1.02] active:shadow-lg transition-all duration-200 cursor-pointer bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700 p-3 md:p-5 min-h-[72px] md:min-h-0"
                      >
                        {/* Badge */}
                        {module.badge && (
                          <div className="absolute top-1.5 right-1.5 md:top-2 md:right-2 text-[10px] md:text-xs bg-gradient-to-r from-purple-500 to-pink-500 text-white px-1.5 md:px-2 py-0.5 rounded-full font-semibold z-10">
                            {module.badge}
                          </div>
                        )}

                        {/* Icon */}
                        <div className="mb-2 md:mb-3 flex justify-center">
                          <div className="bg-gradient-to-br from-emerald-500 to-cyan-500 p-2 md:p-3 rounded-xl md:rounded-2xl active:scale-110 transition-transform shadow-lg">
                            <ModuleIcon className="h-5 w-5 md:h-6 md:w-6 text-white" />
                          </div>
                        </div>

                        {/* Title */}
                        <p className="text-xs md:text-sm font-bold text-slate-800 dark:text-white text-center leading-tight">
                          {module.title}
                        </p>
                      </Card>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
