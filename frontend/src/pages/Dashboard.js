import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import NotificationSystem from '../components/NotificationSystem';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { get } from '../utils/api';
import {
  Package, Users, TrendingUp, LogOut,
  PlusCircle, ListChecks, Mic, Camera, DollarSign, Sparkles,
  BarChart3, Search, Moon, Sun, Settings as SettingsIcon,
  Trash2, Bell, LayoutDashboard, CheckSquare, Archive, Clock,
  CreditCard, PackageX, ChevronDown, ChevronUp
} from 'lucide-react';

/**
 * 🚀 NAVRANG JEWELLERS - ULTIMATE DASHBOARD
 *
 * Super clean, action-oriented dashboard with:
 * - Global search
 * - Quick action cards
 * - Live activity feed
 * - Organized module categories
 */
const Dashboard = () => {
  const navigate = useNavigate();
  const { user, logout, hasRole } = useAuth();
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    if (saved !== null) return saved === 'true';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedCategories, setExpandedCategories] = useState({
    orders: true,
    operations: false,
    finance: false,
    workflow: false,
    analytics: false,
    system: false,
    danger: false
  });

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  // Keyboard shortcut for search (Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        document.getElementById('global-search')?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const toggleDarkMode = () => {
    const newMode = !darkMode;
    setDarkMode(newMode);
    localStorage.setItem('darkMode', newMode.toString());
  };

  const handleLogout = () => {
    logout();
    toast.success('Logged out successfully');
    navigate('/login');
  };

  const toggleCategory = (category) => {
    setExpandedCategories(prev => ({
      ...prev,
      [category]: !prev[category]
    }));
  };

  const expandAll = () => {
    const allExpanded = Object.values(expandedCategories).every(v => v);
    const newState = {};
    Object.keys(expandedCategories).forEach(key => {
      newState[key] = !allExpanded;
    });
    setExpandedCategories(newState);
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
      icon: DollarSign,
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

  // 📱 ALL MODULES - Categorized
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
        { title: 'Settlement', icon: DollarSign, path: '/settlement', roles: ['admin', 'staff'] },
        { title: 'Supplier Returns', icon: PackageX, path: '/supplier-returns', roles: ['admin', 'staff'], badge: 'NEW' },
        { title: 'Jewellery Card', icon: Sparkles, path: '/jewellery-card', roles: ['admin', 'staff'] },
        { title: 'Gold Inventory', icon: Archive, path: '/inventory', roles: ['admin', 'staff'], badge: 'NEW' }
      ]
    },
    {
      id: 'finance',
      title: 'Finance',
      icon: CreditCard,
      color: 'text-emerald-600 dark:text-emerald-400',
      modules: [
        { title: 'Installments', icon: TrendingUp, path: '/customer-installments', roles: ['admin', 'staff'] },
        { title: 'Customer Debits', icon: CreditCard, path: '/customer-debits', roles: ['admin', 'staff'], badge: 'NEW' },
        { title: 'Reminders', icon: Clock, path: '/payment-reminders', roles: ['admin', 'staff'], badge: 'NEW' }
      ]
    },
    {
      id: 'workflow',
      title: 'Workflow',
      icon: CheckSquare,
      color: 'text-orange-600 dark:text-orange-400',
      modules: [
        { title: 'Approvals', icon: CheckSquare, path: '/approvals', roles: ['admin'], badge: 'NEW' }
      ]
    },
    {
      id: 'analytics',
      title: 'Analytics',
      icon: BarChart3,
      color: 'text-cyan-600 dark:text-cyan-400',
      modules: [
        { title: 'Reports', icon: BarChart3, path: '/reports', roles: ['admin'] }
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
        { title: 'R2 Images', icon: Camera, path: '/r2-images', roles: ['admin'] },
        { title: 'Settings', icon: SettingsIcon, path: '/settings', roles: ['admin'] }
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
              <p className="text-xs md:text-sm text-slate-600 dark:text-gray-400 mt-0.5">
                Welcome, <span className="font-semibold">{user?.full_name}</span>
              </p>
            </div>

            <div className="flex items-center gap-2 md:gap-3">
              <NotificationSystem />
              <Button
                variant="ghost"
                size="sm"
                onClick={toggleDarkMode}
                className="rounded-full p-2"
              >
                {darkMode ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleLogout}
                className="border-2 text-xs md:text-sm px-2 md:px-4"
              >
                <LogOut className="h-4 w-4 md:mr-2" />
                <span className="hidden md:inline">Logout</span>
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-[1800px] mx-auto px-4 md:px-6 py-4 md:py-8">
        {/* 🔍 GLOBAL SEARCH */}
        <div className="mb-6 md:mb-8">
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
            <input
              id="global-search"
              type="text"
              placeholder="Search orders, suppliers, customers... (Ctrl+K)"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-12 pr-4 py-4 bg-white dark:bg-gray-800 border-2 border-slate-200 dark:border-gray-700 rounded-2xl text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all text-base md:text-lg shadow-lg"
            />
            <div className="absolute right-4 top-1/2 -translate-y-1/2">
              <kbd className="hidden md:inline-block px-2 py-1 text-xs font-semibold text-slate-500 dark:text-gray-400 bg-slate-100 dark:bg-gray-700 border border-slate-300 dark:border-gray-600 rounded">
                Ctrl+K
              </kbd>
            </div>
          </div>
        </div>

        {/* 🚀 QUICK ACTIONS */}
        <div className="mb-6 md:mb-8">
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

        {/* 🔥 LIVE ACTIVITY FEED - Will be added in Phase 2 */}
        <div className="mb-6 md:mb-8">
          <Card className="p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
                🔥 Live Activity
              </h2>
              <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">Auto-refresh</span>
            </div>
            <div className="text-center py-12 text-slate-500 dark:text-gray-400">
              <div className="text-5xl mb-3">⏳</div>
              <p className="text-sm">Activity feed coming in Phase 2...</p>
            </div>
          </Card>
        </div>

        {/* 📱 ALL MODULES */}
        <div>
          <div className="flex items-center justify-between mb-3 md:mb-4">
            <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <Package className="h-5 w-5 md:h-6 md:w-6 text-emerald-600" />
              All Modules
            </h2>
            <Button
              variant="ghost"
              size="sm"
              onClick={expandAll}
              className="text-xs md:text-sm px-3"
            >
              {Object.values(expandedCategories).every(v => v) ? 'Collapse All' : 'Expand All'}
            </Button>
          </div>

          <div className="space-y-3 md:space-y-4">
            {moduleCategories.map(category => {
              const CategoryIcon = category.icon;
              const visibleModules = category.modules.filter(m => hasRole(m.roles));
              if (visibleModules.length === 0) return null;

              return (
                <Card key={category.id} className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700 overflow-hidden">
                  {/* Category Header */}
                  <button
                    onClick={() => toggleCategory(category.id)}
                    className="w-full px-4 md:px-6 py-3 md:py-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-gray-700/50 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <CategoryIcon className={`h-5 w-5 md:h-6 md:w-6 ${category.color}`} />
                      <span className="font-bold text-slate-800 dark:text-white text-sm md:text-base">
                        {category.title}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-gray-400">
                        ({visibleModules.length})
                      </span>
                    </div>
                    {expandedCategories[category.id] ? (
                      <ChevronUp className="h-5 w-5 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-5 w-5 text-slate-400" />
                    )}
                  </button>

                  {/* Modules Grid */}
                  {expandedCategories[category.id] && (
                    <div className="px-4 md:px-6 pb-4 md:pb-6 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 md:gap-3 border-t border-slate-200 dark:border-gray-700 pt-4">
                      {visibleModules.map((module, idx) => {
                        const ModuleIcon = module.icon;
                        return (
                          <button
                            key={idx}
                            onClick={() => navigate(module.path)}
                            className="group p-3 md:p-4 rounded-xl bg-slate-50 dark:bg-gray-700/50 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 border-2 border-transparent hover:border-emerald-400 dark:hover:border-emerald-600 transition-all text-left"
                          >
                            <div className="flex items-start gap-2 md:gap-3">
                              <div className="bg-gradient-to-br from-emerald-500 to-cyan-500 p-1.5 md:p-2 rounded-lg group-hover:scale-110 transition-transform">
                                <ModuleIcon className="h-4 w-4 md:h-5 md:w-5 text-white" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-xs md:text-sm font-semibold text-slate-800 dark:text-white truncate">
                                  {module.title}
                                </p>
                                {module.badge && (
                                  <span className="inline-block mt-1 text-[10px] md:text-xs bg-gradient-to-r from-purple-500 to-pink-500 text-white px-1.5 md:px-2 py-0.5 rounded-full">
                                    {module.badge}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
