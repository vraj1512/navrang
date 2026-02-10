import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import NotificationSystem from '../components/NotificationSystem';
import ActivityFeed from '../components/dashboard/ActivityFeed';
import GlobalSearch from '../components/GlobalSearch';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import {
  Package, Users, HandCoins, BarChart3, Bell, LogOut,
  PlusCircle, Sparkles, Search, Moon, Sun, CreditCard,
  Archive, TrendingUp, ChevronRight, IndianRupee
} from 'lucide-react';

/**
 * Navrang Jewellers - Production Dashboard
 * Clean, simple, navigation-focused - Ready for staff use
 */
const Dashboard = () => {
  const navigate = useNavigate();
  const { user, logout, isAdmin } = useAuth();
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

  const handleLogout = () => {
    logout();
    toast.success('Logged out successfully');
    navigate('/login');
  };

  const formatCurrency = (value) => {
    if (!value) return '₹0';
    return '₹' + Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  };

  // Quick Actions - For staff adding stock
  const quickActions = [
    { title: 'Jewellery Entry', icon: Sparkles, path: '/jewellery-entry', color: 'bg-purple-600' },
    { title: 'Settlement', icon: HandCoins, path: '/settlement', color: 'bg-emerald-600' },
    { title: 'New Order', icon: PlusCircle, path: '/orders/new', color: 'bg-blue-600' },
    { title: 'Customers', icon: Users, path: '/customers', color: 'bg-amber-600' }
  ];

  // Hub Dashboards - Specialized views
  const hubDashboards = [
    { label: 'Order Hub', path: '/orders/hub-dashboard', icon: Package, description: 'Orders, deliveries, tracking' },
    { label: 'Operations Hub', path: '/operations/hub-dashboard', icon: HandCoins, description: 'Suppliers, inventory, settlements' },
    { label: 'Finance Hub', path: '/finance/hub-dashboard', icon: TrendingUp, description: 'Installments, debits, reminders' },
    { label: 'Analytics Hub', path: '/analytics/hub-dashboard', icon: BarChart3, description: 'Reports, insights, predictions' },
    { label: 'Admin Hub', path: '/admin/hub-dashboard', icon: Bell, description: 'Settings, users, approvals' }
  ];

  // All modules navigation - Simple list
  const allModules = [
    { label: 'All Orders', path: '/orders', icon: Package },
    { label: 'Suppliers', path: '/suppliers', icon: Users },
    { label: 'Customers', path: '/customers', icon: Users },
    { label: 'Jewellery Entry', path: '/jewellery-entry', icon: Sparkles },
    { label: 'Settlement', path: '/settlement', icon: HandCoins },
    { label: 'Customer Installments', path: '/customer-installments', icon: TrendingUp },
    { label: 'Payment Reminders', path: '/payment-reminders', icon: Bell },
    { label: 'Ledger', path: '/ledger', icon: BarChart3 },
    { label: 'Master Ledger Analytics', path: '/master-ledger-analytics', icon: BarChart3 },
    { label: 'Reports', path: '/reports', icon: BarChart3 }
  ];

  const adminModules = isAdmin() ? [
    { label: 'Notifications (Approvals)', path: '/notifications', icon: Bell },
    { label: 'Users', path: '/users', icon: Users },
    { label: 'Gold Rates', path: '/gold-rates', icon: IndianRupee }
  ] : [];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900">
      {/* Header */}
      <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img src="/logo96.png" alt="Navrang" className="w-8 h-8" />
              <h1 className="text-lg font-bold text-gray-900 dark:text-white">Navrang Jewellers</h1>
            </div>
            <div className="flex items-center gap-1">
              <GlobalSearch />
              <NotificationSystem />
              <button
                onClick={toggleDarkMode}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700"
              >
                {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>
              <button
                onClick={handleLogout}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700"
              >
                <LogOut className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 py-6 pb-24">
        {/* Welcome */}
        <div className="mb-6">
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
            Welcome, {user?.full_name || user?.username}
          </h2>
          <p className="text-gray-600 dark:text-gray-400">
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
          </p>
        </div>

        {/* Quick Actions - Staff priorities */}
        <div className="mb-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Quick Actions</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {quickActions.map((action) => (
              <button
                key={action.path}
                onClick={() => navigate(action.path)}
                className="flex flex-col items-center justify-center p-4 bg-white dark:bg-gray-800 rounded-xl shadow-md border border-slate-200 dark:border-gray-700 hover:shadow-lg active:scale-[0.98] transition-all"
              >
                <div className={`w-12 h-12 rounded-xl ${action.color} flex items-center justify-center mb-2`}>
                  <action.icon className="w-6 h-6 text-white" />
                </div>
                <span className="text-sm font-medium text-gray-900 dark:text-white">{action.title}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Hub Dashboards - Specialized views */}
        <div className="mb-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Hub Dashboards</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {hubDashboards.map((hub) => (
              <button
                key={hub.path}
                onClick={() => navigate(hub.path)}
                className="bg-gradient-to-br from-white to-slate-50 dark:from-gray-800 dark:to-gray-800/80 rounded-xl p-4 shadow-md border border-slate-200 dark:border-gray-700 hover:shadow-lg active:scale-[0.98] transition-all text-left"
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-gray-700 flex items-center justify-center flex-shrink-0">
                    <hub.icon className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-gray-900 dark:text-white text-sm">{hub.label}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{hub.description}</p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* All Modules - Simple card list */}
        <div className="mb-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">All Modules</h3>
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm divide-y divide-slate-200 dark:divide-gray-700">
            {allModules.map((module) => (
              <button
                key={module.path}
                onClick={() => navigate(module.path)}
                className="w-full px-4 py-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-gray-700/50 active:bg-slate-100 dark:active:bg-gray-700 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-gray-700 flex items-center justify-center">
                    <module.icon className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                  </div>
                  <span className="text-sm font-medium text-gray-900 dark:text-white text-left">{module.label}</span>
                </div>
                <ChevronRight className="w-5 h-5 text-gray-400" />
              </button>
            ))}
          </Card>
        </div>

        {/* Admin Section */}
        {adminModules.length > 0 && (
          <div className="mb-6">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Admin</h3>
            <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm divide-y divide-slate-200 dark:divide-gray-700">
              {adminModules.map((module) => (
                <button
                  key={module.path}
                  onClick={() => navigate(module.path)}
                  className="w-full px-4 py-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-gray-700/50 active:bg-slate-100 dark:active:bg-gray-700 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-gray-700 flex items-center justify-center">
                      <module.icon className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                    </div>
                    <span className="text-sm font-medium text-gray-900 dark:text-white text-left">{module.label}</span>
                  </div>
                  <ChevronRight className="w-5 h-5 text-gray-400" />
                </button>
              ))}
            </Card>
          </div>
        )}

        {/* Recent Activity */}
        <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
          <h3 className="font-semibold text-gray-900 dark:text-white mb-4">Recent Activity</h3>
          <ActivityFeed limit={5} />
        </Card>
      </main>
    </div>
  );
};

export default Dashboard;
