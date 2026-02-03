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
  Package, Users, TrendingUp, LogOut,
  PlusCircle, ListChecks, Mic, Camera, HandCoins, Sparkles,
  BarChart3, Search, Moon, Sun, Settings as SettingsIcon,
  Trash2, Bell, LayoutDashboard, CheckSquare, Archive, Clock,
  CreditCard, PackageX, Fingerprint
} from 'lucide-react';

/**
 * 🚀 NAVRANG JEWELLERS - ULTIMATE DASHBOARD
 *
 * Super clean, action-oriented dashboard with:
 * - Global search
 * - Quick action cards
 * - Live activity feed
 * - Organized module categories
 * - Biometric setup onboarding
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

  // Fetch version info for admins
  useEffect(() => {
    if (hasRole(['admin'])) {
      // Frontend version
      fetch('/VERSION')
        .then(res => res.text())
        .then(version => setVersions(prev => ({ ...prev, frontend: version.trim() })))
        .catch(err => console.error('Failed to fetch frontend version:', err));

      // Backend version from PUBLIC endpoint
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

  // 🚀 QUICK ACTIONS - 4 Primary Actions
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
      subtitle: 'Pay/Return suppliers',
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

  // 📱 ALL MODULES - Categorized (COMPREHENSIVE LIST)
  const moduleCategories = [
    {
      id: 'orders',
      title: 'Orders',
      icon: Package,
      color: 'text-blue-600 dark:text-blue-400',
      modules: [
        { title: 'All Orders', icon: ListChecks, path: '/orders', roles: ['admin', 'staff'] },
        { title: 'Order Dashboard', icon: LayoutDashboard, path: '/orders/dashboard', roles: ['admin', 'staff'] },
        { title: 'Voice Order', icon: Mic, path: '/orders/voice', roles: ['admin', 'staff'], badge: 'AI' },
        { title: 'Scan Order', icon: Camera, path: '/orders/scan', roles: ['admin', 'staff'], badge: 'AI' },
        { title: 'Order Hub', icon: Package, path: '/orders/hub', roles: ['admin', 'staff'] },
        { title: 'Templates', icon: ListChecks, path: '/orders/templates', roles: ['admin', 'staff'] },
        { title: 'Track Order', icon: Search, path: '/track-order', roles: ['admin', 'staff'] }
      ]
    },
    {
      id: 'operations',
      title: 'Operations',
      icon: SettingsIcon,
      color: 'text-purple-600 dark:text-purple-400',
      modules: [
        { title: 'Suppliers', icon: Users, path: '/suppliers', roles: ['admin', 'staff'] },
        { title: 'Supplier Master', icon: Users, path: '/supplier-master', roles: ['admin', 'staff'] },
        { title: 'Customers', icon: Users, path: '/customers', roles: ['admin', 'staff'], badge: 'NEW' },
        { title: 'Settlement', icon: HandCoins, path: '/settlement', roles: ['admin', 'staff'] },
        { title: 'Supplier Returns', icon: PackageX, path: '/supplier-returns', roles: ['admin', 'staff'] },
        { title: 'Jewellery Card', icon: Sparkles, path: '/jewellery-card', roles: ['admin', 'staff'] },
        { title: 'Gold Inventory', icon: Archive, path: '/inventory', roles: ['admin', 'staff'] }
      ]
    },
    {
      id: 'finance',
      title: 'Finance',
      icon: CreditCard,
      color: 'text-emerald-600 dark:text-emerald-400',
      modules: [
        { title: 'Installments V2', icon: TrendingUp, path: '/customer-installments-v2', roles: ['admin', 'staff'] },
        { title: 'Installments (Old)', icon: TrendingUp, path: '/customer-installments', roles: ['admin', 'staff'] },
        { title: 'Customer Debits', icon: CreditCard, path: '/customer-debits', roles: ['admin', 'staff'] },
        { title: 'Reminders', icon: Clock, path: '/payment-reminders', roles: ['admin', 'staff'] }
      ]
    },
    {
      id: 'workflow',
      title: 'Workflow',
      icon: CheckSquare,
      color: 'text-orange-600 dark:text-orange-400',
      modules: [
        { title: 'Approvals', icon: CheckSquare, path: '/notifications', roles: ['admin'] }
      ]
    },
    {
      id: 'analytics',
      title: 'Analytics',
      icon: BarChart3,
      color: 'text-cyan-600 dark:text-cyan-400',
      modules: [
        { title: 'Ledger', icon: BarChart3, path: '/ledger', roles: ['admin', 'staff', 'karigar'] },
        { title: 'Master Ledger Analytics', icon: BarChart3, path: '/master-ledger-analytics', roles: ['admin', 'staff'] },
        { title: 'Reports', icon: BarChart3, path: '/reports', roles: ['admin'] }
      ]
    },
    {
      id: 'admin-tools',
      title: 'Admin Tools',
      icon: SettingsIcon,
      color: 'text-indigo-600 dark:text-indigo-400',
      modules: [
        { title: 'Gold Rates', icon: TrendingUp, path: '/gold-rates', roles: ['admin'], badge: 'NEW' },
        { title: 'Export Center', icon: Archive, path: '/export-center', roles: ['admin'], badge: 'NEW' },
        { title: 'Module Settings', icon: SettingsIcon, path: '/module-settings', roles: ['admin'], badge: 'NEW' },
        { title: 'AI Config', icon: Sparkles, path: '/ai-config', roles: ['admin'], badge: 'AI' },
        { title: 'API Health', icon: BarChart3, path: '/api-health', roles: ['admin'] }
      ]
    },
    {
      id: 'system',
      title: 'System',
      icon: SettingsIcon,
      color: 'text-slate-600 dark:text-slate-400',
      modules: [
        { title: 'Notifications', icon: Bell, path: '/notifications', roles: ['admin'] },
        { title: 'Users', icon: Users, path: '/users', roles: ['admin'] },
        { title: 'R2 Images', icon: Camera, path: '/r2-images', roles: ['admin'] }
      ]
    },
    {
      id: 'danger',
      title: 'Danger Zone',
      icon: Trash2,
      color: 'text-red-600 dark:text-red-400',
      modules: [
        { title: 'Data Manager', icon: BarChart3, path: '/data-management', roles: ['admin'], badge: '⚠️' },
        { title: 'Purge Data', icon: Trash2, path: '/purge', roles: ['admin'], badge: '🔥' }
      ]
    }
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900">
      {/* 🎨 Header */}
      <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-50 shadow-sm">
        <div className="max-w-[1800px] mx-auto px-4 md:px-6 py-3 md:py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-xl md:text-3xl font-bold bg-gradient-to-r from-emerald-600 to-cyan-600 bg-clip-text text-transparent">
                Navrang Jewellers
              </h1>
              <div className="flex items-center gap-2 mt-0.5">
                <p className="text-xs md:text-sm text-slate-600 dark:text-gray-400">
                  {getGreeting()}, <span className="font-semibold">{user?.full_name}</span>!
                </p>
                {/* Version Display - Admin Only */}
                {hasRole(['admin']) && versions.frontend && versions.backend && (
                  <div className="text-[10px] text-slate-500 dark:text-gray-500 font-mono px-2 py-0.5 bg-slate-100 dark:bg-gray-700 rounded flex gap-1.5">
                    <span title={`Frontend: ${versions.frontend}`} className="text-emerald-600 dark:text-emerald-400">FE:{versions.frontend.substring(0,7)}</span>
                    <span className="text-slate-400">•</span>
                    <span title={`Backend: ${versions.backend}`} className="text-cyan-600 dark:text-cyan-400">BE:{versions.backend.substring(0,7)}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 md:gap-3">
              <NotificationSystem />
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={toggleDarkMode}
                      className="rounded-full p-2"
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
                          className="rounded-full p-2"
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
                      className="border-2 text-xs md:text-sm px-2 md:px-4"
                      aria-label="Logout"
                    >
                      <LogOut className="h-4 w-4 md:mr-2" />
                      <span className="hidden md:inline">Logout</span>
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

      <div className="max-w-[1800px] mx-auto px-4 md:px-6 py-4 md:py-8">
        {/* 🔍 GLOBAL SEARCH */}
        <div className="mb-6 md:mb-8 animate-fadeIn">
          <GlobalSearch modules={moduleCategories} hasRole={hasRole} />
        </div>

        {/* 🚀 QUICK ACTIONS */}
        <div className="mb-6 md:mb-8 animate-fadeIn" style={{ animationDelay: '0.1s' }}>
          <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white mb-3 md:mb-4 flex items-center gap-2">
            <Sparkles className="h-5 w-5 md:h-6 md:w-6 text-emerald-600" />
            Quick Actions
          </h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
            {quickActions.filter(action => hasRole(action.roles)).map((action, idx) => {
              const Icon = action.icon;
              return (
                <Card
                  key={idx}
                  onClick={() => navigate(action.path)}
                  className={`group relative overflow-hidden cursor-pointer transform transition-all duration-300 hover:scale-105 hover:shadow-2xl bg-gradient-to-br ${action.gradient} border-0 p-4 md:p-8`}
                >
                  <div className="relative z-10">
                    <div className="bg-white/20 backdrop-blur-sm p-3 md:p-4 rounded-2xl w-fit mb-3 md:mb-4 group-hover:scale-110 transition-transform">
                      <Icon className="h-7 w-7 md:h-10 md:w-10 text-white" />
                    </div>
                    <h3 className="text-base md:text-2xl font-bold text-white mb-1">{action.title}</h3>
                    <p className="text-xs md:text-sm text-white/90">{action.subtitle}</p>
                  </div>
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300"></div>
                </Card>
              );
            })}
          </div>
        </div>

        {/* 🔥 LIVE ACTIVITY FEED */}
        <div className="mb-6 md:mb-8 animate-fadeIn" style={{ animationDelay: '0.2s' }}>
          <ActivityFeed />
        </div>

        {/* 📱 ALL MODULES - NEW GRID DESIGN */}
        <div className="animate-fadeIn" style={{ animationDelay: '0.3s' }}>
          <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white mb-4 md:mb-6 flex items-center gap-2">
            <Package className="h-5 w-5 md:h-6 md:w-6 text-emerald-600" />
            All Modules
          </h2>

          {/* Module Grid - Grouped by Category */}
          {moduleCategories.map(category => {
            const CategoryIcon = category.icon;
            const visibleModules = category.modules.filter(m => hasRole(m.roles));
            if (visibleModules.length === 0) return null;

            return (
              <div key={category.id} className="mb-6 md:mb-8">
                {/* Category Header */}
                <div className="flex items-center gap-2 mb-3 md:mb-4">
                  <CategoryIcon className={`h-5 w-5 ${category.color}`} />
                  <h3 className="text-base md:text-lg font-bold text-slate-800 dark:text-white">
                    {category.title}
                  </h3>
                  <span className="text-xs font-semibold text-slate-500 dark:text-gray-400 bg-slate-100 dark:bg-gray-700 px-2 py-1 rounded-full">
                    {visibleModules.length}
                  </span>
                </div>

                {/* Modules Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3 md:gap-4">
                  {visibleModules.map((module) => {
                    const ModuleIcon = module.icon;
                    return (
                      <Card
                        key={module.title}
                        onClick={() => navigate(module.path)}
                        className="group relative overflow-hidden cursor-pointer bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700 hover:border-emerald-400 dark:hover:border-emerald-600 transition-all duration-300 hover:scale-105 hover:shadow-xl p-4 md:p-5"
                      >
                        {/* Badge */}
                        {module.badge && (
                          <div className="absolute top-2 right-2 text-xs bg-gradient-to-r from-purple-500 to-pink-500 text-white px-2 py-0.5 rounded-full font-semibold z-10">
                            {module.badge}
                          </div>
                        )}

                        {/* Icon */}
                        <div className="mb-3 flex justify-center">
                          <div className="bg-gradient-to-br from-emerald-500 to-cyan-500 p-3 md:p-4 rounded-2xl group-hover:scale-110 transition-transform shadow-lg">
                            <ModuleIcon className="h-6 w-6 md:h-7 md:w-7 text-white" />
                          </div>
                        </div>

                        {/* Title */}
                        <p className="text-sm md:text-base font-bold text-slate-800 dark:text-white text-center line-clamp-2 min-h-[40px] flex items-center justify-center">
                          {module.title}
                        </p>

                        {/* Hover Effect */}
                        <div className="absolute inset-0 bg-gradient-to-br from-emerald-500/5 to-cyan-500/5 opacity-0 group-hover:opacity-100 transition-opacity" />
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
