import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import { Card } from '../components/ui/card';
import { get } from '../utils/api';
import {
  LogOut, Moon, Sun, LayoutGrid, Activity, Clock,
  Sparkles, CheckCircle, Package, Wrench, AlertCircle
} from 'lucide-react';

/**
 * Karigar (Artisan) Dashboard
 * Simplified dashboard for artisans with relevant modules only
 */
const KarigarDashboard = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    if (saved !== null) return saved === 'true';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  // Karigar-specific stats
  const [stats, setStats] = useState({
    todayEntries: 0,
    pendingApprovals: 0,
    completedOrders: 0,
    inProgressOrders: 0
  });

  const [recentActivity, setRecentActivity] = useState([]);
  const [loading, setLoading] = useState(true);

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

  // Fetch karigar-specific data
  useEffect(() => {
    fetchKarigarData();
  }, []);

  const fetchKarigarData = async () => {
    try {
      setLoading(true);

      // Fetch today's entries count
      try {
        const today = new Date().toISOString().split('T')[0];
        const entriesRes = await get(`/jewellery-entries?start_date=${today}&end_date=${today}&page_size=1`);
        setStats(prev => ({ ...prev, todayEntries: entriesRes.data?.total || 0 }));
      } catch (e) {
        console.log('Entries count not available');
      }

      // Fetch pending approvals
      try {
        const approvalsRes = await get('/approvals/count');
        setStats(prev => ({ ...prev, pendingApprovals: approvalsRes.data?.count || 0 }));
      } catch (e) {
        console.log('Approvals count not available');
      }

      // Fetch order stats
      try {
        const inProgressRes = await get('/orders?status=in_progress&page_size=1');
        setStats(prev => ({ ...prev, inProgressOrders: inProgressRes.data?.total || 0 }));

        const completedRes = await get('/orders?status=completed&page_size=1');
        setStats(prev => ({ ...prev, completedOrders: completedRes.data?.total || 0 }));
      } catch (e) {
        console.log('Order stats not available');
      }

      // Fetch recent activity
      try {
        const activityRes = await get('/analytics/recent-activity?limit=5');
        setRecentActivity(activityRes.data?.activity || []);
      } catch (e) {
        console.log('Activity not available');
      }

    } catch (error) {
      console.error('Error fetching karigar data:', error);
    } finally {
      setLoading(false);
    }
  };

  // Karigar modules - simplified, work-focused
  const karigarModules = [
    {
      label: 'Jewellery Entry',
      path: '/jewellery-entry',
      icon: Sparkles,
      color: 'from-purple-500 to-purple-600',
      desc: 'Add new finished jewellery'
    },
    {
      label: 'My Orders',
      path: '/orders',
      icon: Package,
      color: 'from-blue-500 to-blue-600',
      desc: 'View assigned orders'
    },
    {
      label: 'Pending Approvals',
      path: '/notifications',
      icon: Clock,
      color: 'from-amber-500 to-amber-600',
      desc: 'Check approval status'
    }
  ];

  // Format activity for display
  const formatActivity = (item) => {
    const typeConfig = {
      entry: { icon: Sparkles, color: 'text-purple-600', bg: 'bg-purple-50 dark:bg-purple-900/20' },
      settlement: { icon: CheckCircle, color: 'text-emerald-600', bg: 'bg-emerald-50 dark:bg-emerald-900/20' },
      order: { icon: Package, color: 'text-blue-600', bg: 'bg-blue-50 dark:bg-blue-900/20' },
      approval: { icon: Clock, color: 'text-amber-600', bg: 'bg-amber-50 dark:bg-amber-900/20' }
    };

    const config = typeConfig[item.type] || typeConfig.entry;
    const Icon = config.icon;

    return {
      ...item,
      Icon,
      color: config.color,
      bg: config.bg
    };
  };

  // Navigate with scroll reset
  const handleNavigate = (path) => {
    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    navigate(path);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-purple-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900">
      {/* Header */}
      <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-50">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-gradient-to-br from-purple-500 to-pink-600 flex items-center justify-center">
                <Wrench className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white">Karigar Workspace</h1>
                <p className="text-xs text-gray-500 dark:text-gray-400 hidden sm:block">
                  Welcome, {user?.full_name || user?.username}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 sm:gap-2">
              <button
                onClick={toggleDarkMode}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors"
                title="Toggle theme"
              >
                {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>
              <button
                onClick={handleLogout}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors"
                title="Logout"
              >
                <LogOut className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24">

        {/* Stats Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
          <Card className="bg-gradient-to-br from-purple-500 to-purple-600 p-4 sm:p-6 text-white">
            <p className="text-xs sm:text-sm opacity-80 uppercase font-medium">Today's Work</p>
            <p className="text-2xl sm:text-3xl font-bold mt-2">{loading ? '...' : stats.todayEntries}</p>
            <p className="text-xs opacity-70 mt-1">Entries completed</p>
          </Card>

          <Card className="bg-gradient-to-br from-amber-500 to-orange-500 p-4 sm:p-6 text-white">
            <p className="text-xs sm:text-sm opacity-80 uppercase font-medium">Pending</p>
            <p className="text-2xl sm:text-3xl font-bold mt-2">{loading ? '...' : stats.pendingApprovals}</p>
            <p className="text-xs opacity-70 mt-1">Awaiting approval</p>
          </Card>

          <Card className="bg-gradient-to-br from-blue-500 to-blue-600 p-4 sm:p-6 text-white">
            <p className="text-xs sm:text-sm opacity-80 uppercase font-medium">In Progress</p>
            <p className="text-2xl sm:text-3xl font-bold mt-2">{loading ? '...' : stats.inProgressOrders}</p>
            <p className="text-xs opacity-70 mt-1">Orders working on</p>
          </Card>

          <Card className="bg-gradient-to-br from-emerald-500 to-green-600 p-4 sm:p-6 text-white">
            <p className="text-xs sm:text-sm opacity-80 uppercase font-medium">Completed</p>
            <p className="text-2xl sm:text-3xl font-bold mt-2">{loading ? '...' : stats.completedOrders}</p>
            <p className="text-xs opacity-70 mt-1">Finished orders</p>
          </Card>
        </div>

        {/* Quick Action - Primary CTA */}
        <div className="mb-6">
          <button
            onClick={() => handleNavigate('/jewellery-entry')}
            className="w-full group relative overflow-hidden bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 rounded-2xl p-6 sm:p-8 shadow-lg transition-all active:scale-[0.98]"
          >
            <div className="relative flex items-center justify-between">
              <div className="text-left">
                <p className="text-purple-100 text-sm sm:text-base uppercase font-medium mb-1">Quick Action</p>
                <h3 className="text-white text-xl sm:text-2xl font-bold">Add Jewellery Entry</h3>
                <p className="text-purple-100 text-sm mt-1">Record finished jewellery work</p>
              </div>
              <div className="w-16 h-16 sm:w-20 sm:h-20 bg-white/20 rounded-2xl flex items-center justify-center group-hover:scale-110 transition-transform">
                <Sparkles className="w-8 h-8 sm:w-10 sm:h-10 text-white" />
              </div>
            </div>
          </button>
        </div>

        {/* Two Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* Left Column - Modules */}
          <div className="lg:col-span-2 space-y-6">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
              <LayoutGrid className="w-5 h-5" />
              Your Workspace
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
              {karigarModules.map((module) => (
                <button
                  key={module.path}
                  onClick={() => handleNavigate(module.path)}
                  className="group relative overflow-hidden bg-white dark:bg-gray-800 rounded-xl shadow-md border border-slate-200 dark:border-gray-700 hover:shadow-lg hover:border-purple-300 dark:hover:border-purple-700 active:scale-[0.98] transition-all text-left"
                >
                  <div className={`absolute inset-0 bg-gradient-to-br ${module.color} opacity-0 group-hover:opacity-10 transition-opacity`} />
                  <div className="relative p-4 sm:p-5">
                    <div className={`w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-gradient-to-br ${module.color} flex items-center justify-center mb-3 group-hover:scale-110 transition-transform`}>
                      <module.icon className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
                    </div>
                    <p className="font-semibold text-gray-900 dark:text-white">{module.label}</p>
                    <p className="text-sm text-gray-500 dark:text-gray-400 line-clamp-1">{module.desc}</p>
                  </div>
                </button>
              ))}
            </div>

            {/* Pending Approvals Alert */}
            {stats.pendingApprovals > 0 && (
              <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl p-4">
                <div className="flex items-center gap-3">
                  <AlertCircle className="w-6 h-6 text-amber-600 dark:text-amber-400 flex-shrink-0" />
                  <div className="flex-1">
                    <p className="font-semibold text-amber-900 dark:text-amber-100">
                      {stats.pendingApprovals} submission(s) pending approval
                    </p>
                    <p className="text-sm text-amber-700 dark:text-amber-300">
                      Your entries are being reviewed by admin
                    </p>
                  </div>
                  <button
                    onClick={() => handleNavigate('/notifications')}
                    className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-sm font-medium transition-colors"
                  >
                    View
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Column - Recent Activity */}
          <div className="lg:col-span-1">
            <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 relative z-0">
              <h3 className="font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <Activity className="w-5 h-5" />
                Recent Activity
              </h3>

              {recentActivity.length > 0 ? (
                <div className="space-y-2">
                  {recentActivity.slice(0, 6).map((activity) => {
                    const formatted = formatActivity(activity);
                    return (
                      <div
                        key={activity.id}
                        className={`${formatted.bg} rounded-lg p-3 border border-transparent`}
                      >
                        <div className="flex items-center gap-2">
                          <div className={`p-1.5 rounded-lg ${formatted.color} bg-white dark:bg-gray-800`}>
                            <formatted.Icon className="h-3.5 w-3.5" />
                          </div>
                          <p className="flex-1 text-sm font-medium text-gray-800 dark:text-white line-clamp-2">
                            {activity.description}
                          </p>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 ml-8">
                          {new Date(activity.date).toLocaleString('en-IN', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-8 text-gray-500 dark:text-gray-400">
                  <Clock className="h-10 w-10 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">No recent activity</p>
                </div>
              )}

              <button
                onClick={() => handleNavigate('/notifications')}
                className="mt-4 w-full py-2 text-center text-sm text-blue-600 dark:text-blue-400 hover:underline"
              >
                View All Activity →
              </button>
            </Card>
          </div>
        </div>
      </main>
    </div>
  );
};

export default KarigarDashboard;
