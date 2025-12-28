import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import PullToRefresh from 'react-simple-pull-to-refresh';
import NotificationSystem from '../components/NotificationSystem';
import DashboardNotifications from '../components/DashboardNotifications';
import RatesTicker from '../components/RatesTicker';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card } from '../components/ui/card';
import { get } from '../utils/api';
import {
  Settings, Search, TrendingUp, Package, Users,
  BarChart3, Zap, Shield, ArrowRight
} from 'lucide-react';

/**
 * 🎯 NAVRANG JEWELLERS - UNIFIED COMMAND CENTER
 *
 * Complete business management hub with:
 * - 25+ modules organized by category
 * - Real-time stats and metrics
 * - Quick search across all modules
 * - Role-based access control
 */
const Dashboard = () => {
  const navigate = useNavigate();
  const { user, logout, hasRole } = useAuth();
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [darkMode, setDarkMode] = useState(() => {
    const savedMode = localStorage.getItem('darkMode');
    if (savedMode !== null) return savedMode === 'true';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [passwordData, setPasswordData] = useState({
    current_password: '',
    new_password: '',
    confirm_password: ''
  });
  const [dashboardMetrics, setDashboardMetrics] = useState(null);
  const [loadingMetrics, setLoadingMetrics] = useState(true);

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  useEffect(() => {
    fetchDashboardMetrics();
  }, []);

  const fetchDashboardMetrics = async () => {
    try {
      setLoadingMetrics(true);
      const response = await get('/analytics/dashboard-metrics');
      setDashboardMetrics(response.data);
    } catch (error) {
      console.error('Error fetching dashboard metrics:', error);
    } finally {
      setLoadingMetrics(false);
    }
  };

  const toggleDarkMode = () => {
    const newMode = !darkMode;
    setDarkMode(newMode);
    localStorage.setItem('darkMode', newMode.toString());
    if (newMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  };

  const handleRefresh = async () => {
    await fetchDashboardMetrics();
    toast.success('Dashboard refreshed!');
    return new Promise((resolve) => setTimeout(resolve, 500));
  };

  const handleLogout = () => {
    logout();
    toast.success('Logged out successfully');
    navigate('/login');
  };

  // 🎯 ALL MODULES - Organized by Category
  const moduleCategories = [
    {
      id: 'orders',
      name: '📦 Order Management',
      icon: Package,
      color: 'purple',
      modules: [
        {
          title: 'Order Hub',
          description: 'Complete order lifecycle - 15 phases',
          icon: '🎯',
          path: '/orders/hub',
          gradient: 'from-purple-500 to-purple-600',
          bgLight: 'bg-purple-50 dark:bg-purple-900/20',
          roles: ['admin', 'staff']
        },
        {
          title: 'All Orders',
          description: 'Browse & manage all orders',
          icon: '📋',
          path: '/orders',
          gradient: 'from-indigo-500 to-indigo-600',
          bgLight: 'bg-indigo-50 dark:bg-indigo-900/20',
          roles: ['admin', 'staff']
        },
        {
          title: 'New Order',
          description: 'Manual order entry form',
          icon: '➕',
          path: '/orders/new',
          gradient: 'from-blue-500 to-blue-600',
          bgLight: 'bg-blue-50 dark:bg-blue-900/20',
          roles: ['admin', 'staff']
        },
        {
          title: 'Voice Order',
          description: 'AI-powered voice entry',
          icon: '🎤',
          path: '/orders/voice',
          gradient: 'from-violet-500 to-violet-600',
          bgLight: 'bg-violet-50 dark:bg-violet-900/20',
          roles: ['admin', 'staff'],
          badge: 'AI'
        },
        {
          title: 'Scan Order',
          description: 'OCR-powered form scanning',
          icon: '📷',
          path: '/orders/scan',
          gradient: 'from-cyan-500 to-cyan-600',
          bgLight: 'bg-cyan-50 dark:bg-cyan-900/20',
          roles: ['admin', 'staff'],
          badge: 'AI'
        },
        {
          title: 'Order Templates',
          description: 'Save & reuse common orders',
          icon: '📋',
          path: '/orders/templates',
          gradient: 'from-pink-500 to-pink-600',
          bgLight: 'bg-pink-50 dark:bg-pink-900/20',
          roles: ['admin', 'staff'],
          badge: 'New'
        },
        {
          title: 'Gold Rates',
          description: 'Daily rate management',
          icon: '💰',
          path: '/orders/dashboard',
          gradient: 'from-yellow-500 to-yellow-600',
          bgLight: 'bg-yellow-50 dark:bg-yellow-900/20',
          roles: ['admin', 'staff']
        }
      ]
    },
    {
      id: 'jewellery',
      name: '💎 Jewellery Operations',
      icon: Shield,
      color: 'emerald',
      modules: [
        {
          title: 'Add Entry',
          description: 'Create new jewellery entry',
          icon: '➕',
          path: '/jewellery-entry',
          gradient: 'from-emerald-500 to-emerald-600',
          bgLight: 'bg-emerald-50 dark:bg-emerald-900/20',
          roles: ['admin', 'staff']
        },
        {
          title: 'Settlements',
          description: 'Record fine/cash payment',
          icon: '💎',
          path: '/settlement',
          gradient: 'from-amber-500 to-amber-600',
          bgLight: 'bg-amber-50 dark:bg-amber-900/20',
          roles: ['admin', 'staff']
        },
        {
          title: 'View Ledger',
          description: 'Check supplier balances',
          icon: '📊',
          path: '/ledger',
          gradient: 'from-green-500 to-green-600',
          bgLight: 'bg-green-50 dark:bg-green-900/20',
          roles: ['admin', 'staff', 'karigar']
        },
        {
          title: 'Suppliers',
          description: 'Manage supplier accounts',
          icon: '🏪',
          path: '/suppliers',
          gradient: 'from-teal-500 to-teal-600',
          bgLight: 'bg-teal-50 dark:bg-teal-900/20',
          roles: ['admin', 'staff']
        },
        {
          title: 'Jewellery Card',
          description: 'Create cards & send',
          icon: '📸',
          path: '/jewellery-card',
          gradient: 'from-fuchsia-500 to-fuchsia-600',
          bgLight: 'bg-fuchsia-50 dark:bg-fuchsia-900/20',
          roles: ['admin', 'staff']
        },
        {
          title: 'Inventory',
          description: 'Gold stock management',
          icon: '📦',
          path: '/inventory',
          gradient: 'from-orange-500 to-orange-600',
          bgLight: 'bg-orange-50 dark:bg-orange-900/20',
          roles: ['admin'],
          badge: 'New'
        }
      ]
    },
    {
      id: 'customers',
      name: '👥 Customer Management',
      icon: Users,
      color: 'blue',
      modules: [
        {
          title: 'Installments',
          description: 'Customer payment plans',
          icon: '💳',
          path: '/customer-installments',
          gradient: 'from-blue-500 to-blue-600',
          bgLight: 'bg-blue-50 dark:bg-blue-900/20',
          roles: ['admin', 'staff']
        },
        {
          title: 'Track Order',
          description: 'Customer self-service portal',
          icon: '🔍',
          path: '/track-order',
          gradient: 'from-sky-500 to-sky-600',
          bgLight: 'bg-sky-50 dark:bg-sky-900/20',
          roles: ['admin', 'staff'],
          badge: 'Public'
        }
      ]
    },
    {
      id: 'marketing',
      name: '📨 Marketing & Communication',
      icon: TrendingUp,
      color: 'green',
      modules: [
        {
          title: 'Bulk WhatsApp',
          description: 'Send marketing campaigns',
          icon: '📨',
          path: '/bulk-whatsapp',
          gradient: 'from-green-500 to-emerald-600',
          bgLight: 'bg-green-50 dark:bg-green-900/20',
          roles: ['admin']
        }
      ]
    },
    {
      id: 'analytics',
      name: '📈 Analytics & Reports',
      icon: BarChart3,
      color: 'cyan',
      modules: [
        {
          title: 'Reports',
          description: 'Business analytics & insights',
          icon: '📈',
          path: '/reports',
          gradient: 'from-cyan-500 to-cyan-600',
          bgLight: 'bg-cyan-50 dark:bg-cyan-900/20',
          roles: ['admin']
        }
      ]
    },
    {
      id: 'admin',
      name: '⚙️ Administration',
      icon: Settings,
      color: 'slate',
      modules: [
        {
          title: 'Manage Users',
          description: 'Add/edit staff accounts',
          icon: '👥',
          path: '/users',
          gradient: 'from-slate-600 to-slate-700',
          bgLight: 'bg-slate-50 dark:bg-slate-900/20',
          roles: ['admin']
        },
        {
          title: 'Notifications',
          description: 'Approve pending entries',
          icon: '🔔',
          path: '/notifications',
          gradient: 'from-red-500 to-red-600',
          bgLight: 'bg-red-50 dark:bg-red-900/20',
          roles: ['admin']
        },
        {
          title: 'Data Management',
          description: 'Review & delete entries',
          icon: '🗑️',
          path: '/data-management',
          gradient: 'from-rose-600 to-rose-700',
          bgLight: 'bg-rose-50 dark:bg-rose-900/20',
          roles: ['admin']
        },
        {
          title: 'R2 Images',
          description: 'Cloud storage manager',
          icon: '🖼️',
          path: '/r2-images',
          gradient: 'from-purple-600 to-purple-700',
          bgLight: 'bg-purple-50 dark:bg-purple-900/20',
          roles: ['admin']
        },
        {
          title: 'Settings',
          description: 'System preferences',
          icon: '⚙️',
          path: '/settings',
          gradient: 'from-gray-600 to-gray-700',
          bgLight: 'bg-gray-50 dark:bg-gray-900/20',
          roles: ['admin']
        }
      ]
    }
  ];

  // Filter modules by role and search
  const getFilteredCategories = () => {
    return moduleCategories.map(category => {
      const filteredModules = category.modules.filter(module => {
        // Role check
        const hasAccess = hasRole(module.roles);

        // Search filter
        const matchesSearch = searchQuery === '' ||
          module.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
          module.description.toLowerCase().includes(searchQuery.toLowerCase());

        // Category filter
        const matchesCategory = selectedCategory === 'all' || selectedCategory === category.id;

        return hasAccess && matchesSearch && matchesCategory;
      });

      return {
        ...category,
        modules: filteredModules
      };
    }).filter(category => category.modules.length > 0);
  };

  const filteredCategories = getFilteredCategories();
  const totalModules = filteredCategories.reduce((sum, cat) => sum + cat.modules.length, 0);

  const getRoleBadgeColor = (role) => {
    switch (role) {
      case 'admin': return 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300 border-red-200 dark:border-red-700';
      case 'staff': return 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300 border-green-200 dark:border-green-700';
      case 'karigar': return 'bg-teal-100 dark:bg-teal-900/30 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-700';
      default: return 'bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-300 border-gray-200 dark:border-gray-600';
    }
  };

  const handleModuleClick = (module) => {
    navigate(module.path);
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();

    if (!passwordData.current_password || !passwordData.new_password) {
      toast.error('Please fill in all fields');
      return;
    }

    if (passwordData.new_password.length < 8) {
      toast.error('New password must be at least 8 characters long');
      return;
    }

    if (passwordData.new_password !== passwordData.confirm_password) {
      toast.error('New passwords do not match');
      return;
    }

    try {
      const response = await fetch('/api/users/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({
          current_password: passwordData.current_password,
          new_password: passwordData.new_password
        })
      });

      if (response.ok) {
        toast.success('Password changed successfully!');
        setShowChangePassword(false);
        setPasswordData({ current_password: '', new_password: '', confirm_password: '' });
      } else {
        const data = await response.json();
        toast.error(data.detail || 'Failed to change password');
      }
    } catch (error) {
      console.error('Error changing password:', error);
      toast.error('Failed to change password');
    }
  };

  // Quick Stats
  const quickStats = [
    {
      label: 'Available Modules',
      value: totalModules,
      icon: '🎯',
      color: 'emerald'
    },
    {
      label: 'Pending Approvals',
      value: dashboardMetrics?.pending_approvals || 0,
      icon: '🔔',
      color: 'red'
    },
    {
      label: 'Active Orders',
      value: dashboardMetrics?.active_orders || 0,
      icon: '📦',
      color: 'purple'
    },
    {
      label: 'Today\'s Entries',
      value: dashboardMetrics?.today_entries || 0,
      icon: '💎',
      color: 'blue'
    }
  ];

  return (
    <div className="min-h-screen bg-gray-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors">
      {/* Rates Ticker */}
      <RatesTicker />

      {/* Header */}
      <div className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 shadow-sm sticky top-0 z-40 transition-colors">
        <div className="px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <div className="flex items-center space-x-3">
                <img
                  src="/logo96.png"
                  alt="Navrang Jewellers"
                  className="w-10 h-10 rounded-lg shadow-lg object-contain"
                />
                <div>
                  <h1 className="text-xl font-bold text-gray-900 dark:text-white font-heading">
                    Navrang <span className="text-emerald-600">Jewellers</span>
                  </h1>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Command Center</p>
                </div>
              </div>
            </div>

            <div className="flex items-center space-x-3">
              <NotificationSystem />
              <div className="text-right hidden sm:block">
                <p className="text-sm font-medium text-gray-900 dark:text-white">{user?.full_name}</p>
                <div className={`inline-flex px-2 py-1 rounded-full text-xs font-medium border ${getRoleBadgeColor(user?.role)}`}>
                  {user?.role?.toUpperCase()}
                </div>
              </div>
              {user?.role === 'admin' && (
                <button
                  onClick={() => navigate('/settings')}
                  className="p-2 rounded-lg bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-900/30 dark:hover:bg-emerald-800/40 transition-colors group"
                  title="Settings"
                >
                  <Settings className="h-5 w-5 text-emerald-600 dark:text-emerald-400 group-hover:rotate-90 transition-transform duration-300" />
                </button>
              )}
              <button
                onClick={toggleDarkMode}
                className="p-2 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 transition-colors group"
                aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              >
                {darkMode ? (
                  <svg className="w-5 h-5 text-secondary group-hover:rotate-12 transition-transform" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 2a1 1 0 011 1v1a1 1 0 11-2 0V3a1 1 0 011-1zm4 8a4 4 0 11-8 0 4 4 0 018 0zm-.464 4.95l.707.707a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414zm2.12-10.607a1 1 0 010 1.414l-.706.707a1 1 0 11-1.414-1.414l.707-.707a1 1 0 011.414 0zM17 11a1 1 0 100-2h-1a1 1 0 100 2h1zm-7 4a1 1 0 011 1v1a1 1 0 11-2 0v-1a1 1 0 011-1zM5.05 6.464A1 1 0 106.465 5.05l-.708-.707a1 1 0 00-1.414 1.414l.707.707zm1.414 8.486l-.707.707a1 1 0 01-1.414-1.414l.707-.707a1 1 0 011.414 1.414zM4 11a1 1 0 100-2H3a1 1 0 000 2h1z" clipRule="evenodd" />
                  </svg>
                ) : (
                  <svg className="w-5 h-5 text-primary group-hover:rotate-12 transition-transform" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z" />
                  </svg>
                )}
              </button>
              <button
                onClick={() => setShowChangePassword(true)}
                className="bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-900 dark:text-white px-4 py-2 rounded-lg transition-colors text-sm font-medium hidden sm:block"
              >
                🔑 Password
              </button>
              <button
                onClick={handleLogout}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg transition-colors text-sm font-medium"
              >
                Logout
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <PullToRefresh onRefresh={handleRefresh} pullingContent="">
        <div className="px-4 py-6 max-w-7xl mx-auto">
          {/* Hero Section */}
          <div className="mb-6">
            <Card className="bg-gradient-to-br from-emerald-500 via-emerald-600 to-teal-600 border-0 p-6 shadow-2xl overflow-hidden relative">
              <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGRlZnM+PHBhdHRlcm4gaWQ9ImdyaWQiIHdpZHRoPSI2MCIgaGVpZ2h0PSI2MCIgcGF0dGVyblVuaXRzPSJ1c2VyU3BhY2VPblVzZSI+PHBhdGggZD0iTSAxMCAwIEwgMCAwIDAgMTAiIGZpbGw9Im5vbmUiIHN0cm9rZT0id2hpdGUiIHN0cm9rZS1vcGFjaXR5PSIwLjEiIHN0cm9rZS13aWR0aD0iMSIvPjwvcGF0dGVybj48L2RlZnM+PHJlY3Qgd2lkdGg9IjEwMCUiIGhlaWdodD0iMTAwJSIgZmlsbD0idXJsKCNncmlkKSIvPjwvc3ZnPg==')] opacity-20"></div>
              <div className="relative z-10">
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <h2 className="text-3xl font-bold text-white font-heading mb-2">
                      Welcome back, {user?.full_name}! 👋
                    </h2>
                    <p className="text-emerald-100 text-lg">
                      {user?.role === 'admin' ? 'Complete system access' : `${totalModules} modules available`}
                    </p>
                  </div>
                  <div className="hidden sm:block">
                    <div className="text-right">
                      <p className="text-emerald-100 text-sm">Your Role</p>
                      <div className="bg-white/20 backdrop-blur-sm px-4 py-2 rounded-lg mt-1">
                        <p className="text-white font-bold text-lg">{user?.role?.toUpperCase()}</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Quick Stats */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">
                  {quickStats.map((stat, idx) => (
                    <div key={idx} className="bg-white/10 backdrop-blur-sm rounded-lg p-3 border border-white/20">
                      <div className="text-2xl mb-1">{stat.icon}</div>
                      <div className="text-2xl font-bold text-white">{stat.value}</div>
                      <div className="text-xs text-emerald-100">{stat.label}</div>
                    </div>
                  ))}
                </div>
              </div>
            </Card>
          </div>

          {/* Search & Filter Bar */}
          <div className="mb-6">
            <Card className="p-4 border-2">
              <div className="flex flex-col sm:flex-row gap-4">
                {/* Search */}
                <div className="flex-1 relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-gray-400" />
                  <Input
                    type="text"
                    placeholder="Search modules..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-10 bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700"
                  />
                </div>

                {/* Category Filter */}
                <div className="flex gap-2 overflow-x-auto pb-2 sm:pb-0">
                  <button
                    onClick={() => setSelectedCategory('all')}
                    className={`px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                      selectedCategory === 'all'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
                    }`}
                  >
                    All ({totalModules})
                  </button>
                  {moduleCategories.map(category => {
                    const count = category.modules.filter(m => hasRole(m.roles)).length;
                    if (count === 0) return null;
                    return (
                      <button
                        key={category.id}
                        onClick={() => setSelectedCategory(category.id)}
                        className={`px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                          selectedCategory === category.id
                            ? 'bg-emerald-600 text-white'
                            : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
                        }`}
                      >
                        {category.name.split(' ')[0]} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>
            </Card>
          </div>

          {/* Notifications */}
          <div className="mb-6">
            <DashboardNotifications />
          </div>

          {/* Module Categories */}
          <div className="space-y-8">
            {filteredCategories.map(category => (
              <div key={category.id}>
                {/* Category Header */}
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-lg bg-gradient-to-br from-${category.color}-500 to-${category.color}-600 flex items-center justify-center shadow-lg`}>
                      <category.icon className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h3 className="text-xl font-bold text-gray-900 dark:text-white font-heading">
                        {category.name}
                      </h3>
                      <p className="text-sm text-gray-500 dark:text-gray-400">
                        {category.modules.length} {category.modules.length === 1 ? 'module' : 'modules'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Module Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {category.modules.map((module, idx) => (
                    <Card
                      key={idx}
                      onClick={() => handleModuleClick(module)}
                      className={`${module.bgLight} cursor-pointer transform transition-all duration-200 hover:scale-105 hover:shadow-xl border-2 hover:border-emerald-400 dark:hover:border-emerald-500 group overflow-hidden`}
                    >
                      <div className="p-4">
                        {/* Icon & Badge */}
                        <div className="flex items-start justify-between mb-3">
                          <div className={`w-14 h-14 rounded-xl bg-gradient-to-r ${module.gradient} flex items-center justify-center text-2xl shadow-lg group-hover:scale-110 transition-transform`}>
                            {module.icon}
                          </div>
                          {module.badge && (
                            <span className={`px-2 py-1 rounded-full text-xs font-bold ${
                              module.badge === 'AI' ? 'bg-purple-600 text-white' :
                              module.badge === 'New' ? 'bg-green-600 text-white' :
                              'bg-blue-600 text-white'
                            }`}>
                              {module.badge}
                            </span>
                          )}
                        </div>

                        {/* Content */}
                        <h4 className="font-bold text-base text-gray-900 dark:text-white mb-1">
                          {module.title}
                        </h4>
                        <p className="text-xs text-gray-600 dark:text-gray-400 mb-3">
                          {module.description}
                        </p>

                        {/* Action */}
                        <div className="flex items-center text-emerald-600 dark:text-emerald-400 text-sm font-medium group-hover:gap-2 transition-all">
                          <span>Open</span>
                          <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* No Results */}
          {filteredCategories.length === 0 && (
            <Card className="p-12 text-center">
              <div className="text-6xl mb-4">🔍</div>
              <h3 className="text-xl font-bold text-gray-800 dark:text-gray-200 mb-2">No modules found</h3>
              <p className="text-gray-600 dark:text-gray-400">
                Try adjusting your search or filter
              </p>
            </Card>
          )}

          {/* Change Password Modal */}
          {showChangePassword && (
            <div className="fixed inset-0 bg-black/50 dark:bg-black/70 flex items-center justify-center z-50 p-4 backdrop-blur-sm">
              <Card className="max-w-md w-full p-6 border-2 border-emerald-500 shadow-2xl">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white font-heading">Change Password</h3>
                  <Button
                    onClick={() => {
                      setShowChangePassword(false);
                      setPasswordData({ current_password: '', new_password: '', confirm_password: '' });
                    }}
                    className="bg-gray-200 hover:bg-gray-300 dark:bg-gray-700 dark:hover:bg-gray-600 text-sm px-4 py-2"
                  >
                    Cancel
                  </Button>
                </div>

                <form onSubmit={handleChangePassword} className="space-y-4">
                  <div>
                    <Label htmlFor="currentPassword" className="font-medium mb-2 block">
                      Current Password
                    </Label>
                    <Input
                      id="currentPassword"
                      type="password"
                      value={passwordData.current_password}
                      onChange={(e) => setPasswordData({...passwordData, current_password: e.target.value})}
                      placeholder="Enter current password"
                      className="w-full"
                      autoComplete="current-password"
                    />
                  </div>

                  <div>
                    <Label htmlFor="newPassword" className="font-medium mb-2 block">
                      New Password
                    </Label>
                    <Input
                      id="newPassword"
                      type="password"
                      value={passwordData.new_password}
                      onChange={(e) => setPasswordData({...passwordData, new_password: e.target.value})}
                      placeholder="Enter new password (min 8 characters)"
                      className="w-full"
                      autoComplete="new-password"
                    />
                  </div>

                  <div>
                    <Label htmlFor="confirmPassword" className="font-medium mb-2 block">
                      Confirm New Password
                    </Label>
                    <Input
                      id="confirmPassword"
                      type="password"
                      value={passwordData.confirm_password}
                      onChange={(e) => setPasswordData({...passwordData, confirm_password: e.target.value})}
                      placeholder="Confirm new password"
                      className="w-full"
                      autoComplete="new-password"
                    />
                  </div>

                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    Password must be at least 8 characters long.
                  </p>

                  <div className="flex gap-3 mt-6">
                    <Button
                      type="submit"
                      className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2"
                      disabled={
                        !passwordData.current_password ||
                        !passwordData.new_password ||
                        !passwordData.confirm_password ||
                        passwordData.new_password.length < 8 ||
                        passwordData.new_password !== passwordData.confirm_password
                      }
                    >
                      Change Password
                    </Button>
                    <Button
                      type="button"
                      onClick={() => {
                        setShowChangePassword(false);
                        setPasswordData({ current_password: '', new_password: '', confirm_password: '' });
                      }}
                      className="flex-1 bg-gray-200 hover:bg-gray-300 dark:bg-gray-700 dark:hover:bg-gray-600 px-6 py-2"
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              </Card>
            </div>
          )}
        </div>
      </PullToRefresh>
    </div>
  );
};

export default Dashboard;
