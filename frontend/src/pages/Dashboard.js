import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import NotificationSystem from '../components/NotificationSystem';
import RatesTicker from '../components/RatesTicker';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { get } from '../utils/api';
import {
  Package, Users, TrendingUp, LogOut,
  PlusCircle, ListChecks, Mic, Camera, DollarSign, Sparkles,
  BarChart3, MessageSquare, Search, Moon, Sun, Settings as SettingsIcon,
  Trash2, Bell, LayoutDashboard, CheckSquare, Archive, Clock, CreditCard
} from 'lucide-react';

/**
 * 🚀 NAVRANG JEWELLERS - FUTURISTIC COMMAND CENTER
 *
 * Ultra-modern dashboard with:
 * - Zero scrolling - everything visible at once
 * - Smart quick-action grid
 * - Real-time metrics
 * - Futuristic glassmorphism design
 */
const Dashboard = () => {
  const navigate = useNavigate();
  const { user, logout, hasRole } = useAuth();
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    if (saved !== null) return saved === 'true';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [metrics, setMetrics] = useState(null);
  const [showAllModules, setShowAllModules] = useState(false);

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  useEffect(() => {
    fetchMetrics();
  }, []);

  const fetchMetrics = async () => {
    try {
      const response = await get('/analytics/dashboard-metrics');
      setMetrics(response.data);
    } catch (error) {
      console.error('Error fetching metrics:', error);
    }
  };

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

  // 🎯 PRIMARY ACTIONS - Most frequently used
  const primaryActions = [
    {
      title: 'New Order',
      subtitle: 'Create order',
      icon: PlusCircle,
      path: '/orders/new',
      gradient: 'from-blue-500 to-cyan-500',
      roles: ['admin', 'staff']
    },
    {
      title: 'Add Entry',
      subtitle: 'Jewellery entry',
      icon: Sparkles,
      path: '/jewellery-entry',
      gradient: 'from-purple-500 to-pink-500',
      roles: ['admin', 'staff']
    },
    {
      title: 'View Ledger',
      subtitle: 'Check balances',
      icon: BarChart3,
      path: '/ledger',
      gradient: 'from-emerald-500 to-teal-500',
      roles: ['admin', 'staff', 'karigar']
    },
    {
      title: 'Gold Rates',
      subtitle: 'Daily rates',
      icon: DollarSign,
      path: '/gold-rates',
      gradient: 'from-yellow-500 to-orange-500',
      roles: ['admin', 'staff']
    }
  ];

  // ⚡ QUICK ACCESS - All Modules
  const quickAccess = [
    // Order Management
    { title: 'All Orders', icon: ListChecks, path: '/orders', roles: ['admin', 'staff'], category: 'orders' },
    { title: 'Order Dashboard', icon: LayoutDashboard, path: '/orders/dashboard', roles: ['admin', 'staff'], category: 'orders' },
    { title: 'Voice Order', icon: Mic, path: '/orders/voice', roles: ['admin', 'staff'], badge: 'AI', category: 'orders' },
    { title: 'Scan Order', icon: Camera, path: '/orders/scan', roles: ['admin', 'staff'], badge: 'AI', category: 'orders' },
    { title: 'Order Hub', icon: Package, path: '/orders/hub', roles: ['admin', 'staff'], category: 'orders' },
    { title: 'Templates', icon: ListChecks, path: '/orders/templates', roles: ['admin', 'staff'], category: 'orders' },
    { title: 'Track Order', icon: Search, path: '/track-order', roles: ['admin', 'staff'], category: 'orders' },

    // Supplier & Jewellery Operations
    { title: 'Suppliers', icon: Users, path: '/suppliers', roles: ['admin', 'staff'], category: 'operations' },
    { title: 'Supplier Master', icon: Users, path: '/supplier-master', roles: ['admin', 'staff'], category: 'operations' },
    { title: 'Settlement', icon: DollarSign, path: '/settlement', roles: ['admin', 'staff'], category: 'operations' },
    { title: 'Jewellery Card', icon: Sparkles, path: '/jewellery-card', roles: ['admin', 'staff'], category: 'operations' },
    { title: 'Gold Inventory', icon: Archive, path: '/inventory', roles: ['admin', 'staff'], badge: 'NEW', category: 'operations' },

    // Customer & Finance
    { title: 'Installments', icon: TrendingUp, path: '/customer-installments', roles: ['admin', 'staff'], category: 'finance' },
    { title: 'Customer Debits', icon: CreditCard, path: '/customer-debits', roles: ['admin', 'staff'], badge: 'NEW', category: 'finance' },
    { title: 'Reminders', icon: Clock, path: '/payment-reminders', roles: ['admin', 'staff'], badge: 'NEW', category: 'finance' },

    // Approvals & Workflow
    { title: 'Approvals', icon: CheckSquare, path: '/approvals', roles: ['admin'], badge: 'NEW', category: 'workflow' },

    // Marketing
    { title: 'WhatsApp', icon: MessageSquare, path: '/bulk-whatsapp', roles: ['admin'], category: 'marketing' },
    { title: 'WA Connection', icon: MessageSquare, path: '/whatsapp-connection', roles: ['admin'], badge: 'NEW', category: 'marketing' },

    // Analytics & Reports
    { title: 'Reports', icon: BarChart3, path: '/reports', roles: ['admin'], category: 'analytics' },

    // System & Admin
    { title: 'Notifications', icon: Bell, path: '/notifications', roles: ['admin'], category: 'system' },
    { title: 'Users', icon: Users, path: '/users', roles: ['admin'], category: 'system' },
    { title: 'R2 Images', icon: Camera, path: '/r2-images', roles: ['admin'], category: 'system' },
    { title: 'Settings', icon: SettingsIcon, path: '/settings', roles: ['admin'], category: 'system' },

    // Danger Zone
    { title: 'Data Manager', icon: BarChart3, path: '/data-management', roles: ['admin'], badge: '⚠️', category: 'danger' },
    { title: 'Purge Data', icon: Trash2, path: '/purge', roles: ['admin'], badge: '🔥', category: 'danger' }
  ];

  // 📊 STATS
  const stats = [
    {
      label: 'Orders Today',
      value: metrics?.orders_today || '0',
      icon: Package,
      color: 'from-blue-500 to-cyan-500'
    },
    {
      label: 'Pending Orders',
      value: metrics?.pending_orders || '0',
      icon: TrendingUp,
      color: 'from-orange-500 to-red-500'
    },
    {
      label: 'Total Customers',
      value: metrics?.total_customers || '0',
      icon: Users,
      color: 'from-purple-500 to-pink-500'
    }
  ];

  return (
    <>
      <RatesTicker />

      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900">
        {/* 🎨 Header */}
        <div className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-10">
          <div className="max-w-[1600px] mx-auto px-3 md:px-6 py-2 md:py-4">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-lg md:text-2xl font-bold bg-gradient-to-r from-emerald-600 to-cyan-600 bg-clip-text text-transparent">
                  Navrang Jewellers
                </h1>
                <p className="text-xs md:text-sm text-slate-600 dark:text-gray-400">
                  Welcome, <span className="font-semibold">{user?.full_name}</span>
                </p>
              </div>

              <div className="flex items-center gap-1 md:gap-3">
                {/* Notification Bell - Before dark mode toggle */}
                <NotificationSystem />

                <Button
                  variant="ghost"
                  size="sm"
                  onClick={toggleDarkMode}
                  className="rounded-full p-2"
                >
                  {darkMode ? <Sun className="h-4 w-4 md:h-5 md:w-5" /> : <Moon className="h-4 w-4 md:h-5 md:w-5" />}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleLogout}
                  className="border-2 text-xs md:text-sm px-2 md:px-3"
                >
                  <LogOut className="h-3 w-3 md:h-4 md:w-4 md:mr-2" />
                  <span className="hidden md:inline">Logout</span>
                </Button>
              </div>
            </div>
          </div>
        </div>

        <div className="max-w-[1600px] mx-auto px-3 md:px-6 py-3 md:py-6">
          {/* 📊 Stats Row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            {stats.map((stat, idx) => {
              const Icon = stat.icon;
              return (
                <Card
                  key={idx}
                  className={`p-3 md:p-4 bg-gradient-to-br ${stat.color} border-0 text-white transform transition-all hover:scale-105`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs md:text-sm text-white/80 mb-1">{stat.label}</p>
                      <p className="text-2xl md:text-3xl font-bold">{stat.value}</p>
                    </div>
                    <div className="bg-white/20 backdrop-blur-sm p-2 md:p-3 rounded-xl">
                      <Icon className="h-6 w-6 md:h-8 md:w-8" />
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* 🎯 PRIMARY ACTIONS - Large Cards */}
          <div className="mb-4 md:mb-6">
            <h2 className="text-base md:text-lg font-bold text-slate-800 dark:text-white mb-2 md:mb-3 flex items-center gap-2">
              <Sparkles className="h-4 w-4 md:h-5 md:w-5 text-emerald-600" />
              Quick Actions
            </h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 md:gap-4">
              {primaryActions.filter(action => hasRole(action.roles)).map((action, idx) => {
                const Icon = action.icon;
                return (
                  <Card
                    key={idx}
                    onClick={() => navigate(action.path)}
                    className={`group relative overflow-hidden cursor-pointer transform transition-all duration-300 hover:scale-105 hover:shadow-2xl bg-gradient-to-br ${action.gradient} border-0 p-3 md:p-6`}
                  >
                    <div className="relative z-10">
                      <div className="bg-white/20 backdrop-blur-sm p-2 md:p-3 rounded-xl w-fit mb-2 md:mb-3">
                        <Icon className="h-6 w-6 md:h-8 md:w-8 text-white" />
                      </div>
                      <h3 className="text-sm md:text-xl font-bold text-white mb-0.5 md:mb-1">{action.title}</h3>
                      <p className="text-xs md:text-sm text-white/80">{action.subtitle}</p>
                    </div>
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300"></div>
                  </Card>
                );
              })}
            </div>
          </div>

          {/* ⚡ ALL MODULES - Compact Grid */}
          <div>
            <div className="flex items-center justify-between mb-2 md:mb-3">
              <h2 className="text-base md:text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2">
                <Package className="h-4 w-4 md:h-5 md:w-5 text-emerald-600" />
                All Modules
              </h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowAllModules(!showAllModules)}
                className="text-xs md:text-sm px-2 md:px-3"
              >
                {showAllModules ? 'Show Less' : 'Show All'}
              </Button>
            </div>

            <div className={`grid grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2 md:gap-3 ${!showAllModules ? 'max-h-[180px] md:max-h-[200px] overflow-hidden' : ''}`}>
              {quickAccess.filter(module => hasRole(module.roles)).map((module, idx) => {
                const Icon = module.icon;
                return (
                  <Card
                    key={idx}
                    onClick={() => navigate(module.path)}
                    className="group relative p-2 md:p-4 cursor-pointer transform transition-all hover:scale-105 hover:shadow-lg bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700 hover:border-emerald-400"
                  >
                    <div className="text-center">
                      <div className="bg-gradient-to-br from-emerald-500 to-cyan-500 p-1.5 md:p-2 rounded-lg w-fit mx-auto mb-1 md:mb-2 group-hover:scale-110 transition-transform">
                        <Icon className="h-4 w-4 md:h-5 md:w-5 text-white" />
                      </div>
                      <p className="text-xs md:text-sm font-semibold text-slate-800 dark:text-white mb-1">
                        {module.title}
                      </p>
                      {module.badge && (
                        <span className="text-[10px] md:text-xs bg-gradient-to-r from-purple-500 to-pink-500 text-white px-1.5 md:px-2 py-0.5 rounded-full">
                          {module.badge}
                        </span>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default Dashboard;
