import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import { Card } from '../components/ui/card';
import { get } from '../utils/api';
import AppLayout from '../components/AppLayout';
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

  const handleLogout = async () => {
    await logout();
    toast.success('Logged out successfully');
    navigate('/login', { replace: true });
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
      }

      // Fetch pending approvals
      try {
        const approvalsRes = await get('/approvals/count');
        setStats(prev => ({ ...prev, pendingApprovals: approvalsRes.data?.count || 0 }));
      } catch (e) {
      }

      // Fetch order stats
      try {
        const inProgressRes = await get('/orders?status=in_progress&page_size=1');
        setStats(prev => ({ ...prev, inProgressOrders: inProgressRes.data?.total || 0 }));

        const completedRes = await get('/orders?status=completed&page_size=1');
        setStats(prev => ({ ...prev, completedOrders: completedRes.data?.total || 0 }));
      } catch (e) {
      }

      // Fetch recent activity
      try {
        const activityRes = await get('/analytics/recent-activity?limit=5');
        setRecentActivity(activityRes.data?.activity || []);
      } catch (e) {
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
      color: ' ',
      desc: 'Add new finished jewellery'
    },
    {
      label: 'My Orders',
      path: '/orders',
      icon: Package,
      color: ' ',
      desc: 'View assigned orders'
    },
    {
      label: 'Pending Approvals',
      path: '/notifications',
      icon: Clock,
      color: ' ',
      desc: 'Check approval status'
    }
  ];

  // Format activity for display
  const formatActivity = (item) => {
    const typeConfig = {
      entry: { icon: Sparkles, color: 'text-[#5C4A3F] dark:text-[#CBBBA9]', bg: 'bg-[#F1ECE3] dark:bg-muted' },
      settlement: { icon: CheckCircle, color: 'text-[hsl(var(--success))]', bg: 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)]' },
      order: { icon: Package, color: 'text-[#5C4A3F] dark:text-[#CBBBA9]', bg: 'bg-[#F1ECE3] dark:bg-muted' },
      approval: { icon: Clock, color: 'text-[#7A591D] dark:text-[#C89B4B]', bg: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]' }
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
    <AppLayout>
    <div className="min-h-screen bg-muted">
      {/* Header */}
      <div className="bg-card border-b border-stone-200 dark:border-stone-700 sticky top-0 z-50">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-primary flex items-center justify-center">
                <Wrench className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
              </div>
              <div>
                <h1 className="font-display text-lg sm:text-xl font-bold text-stone-900 dark:text-white">Karigar Workspace</h1>
                <p className="text-xs text-stone-500 dark:text-stone-400 hidden sm:block">
                  Welcome, {user?.full_name || user?.username}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 sm:gap-2">
              <button
                onClick={toggleDarkMode}
                className="p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors"
                title="Toggle theme"
              >
                {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>
              <button
                onClick={handleLogout}
                className="p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors"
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
          <Card className="bg-primary p-3 sm:p-6 text-white">
            <p className="text-[10px] sm:text-sm opacity-80 uppercase font-medium">Today's Work</p>
            <p className="text-xl sm:text-3xl font-bold mt-2">{loading ? '...' : stats.todayEntries}</p>
            <p className="text-[10px] sm:text-xs opacity-70 mt-1">Entries completed</p>
          </Card>

          <Card className="bg-[#B58A3A] p-3 sm:p-6 text-white">
            <p className="text-[10px] sm:text-sm opacity-80 uppercase font-medium">Pending</p>
            <p className="text-xl sm:text-3xl font-bold mt-2">{loading ? '...' : stats.pendingApprovals}</p>
            <p className="text-[10px] sm:text-xs opacity-70 mt-1">Awaiting approval</p>
          </Card>

          <Card className="bg-primary p-3 sm:p-6 text-white">
            <p className="text-[10px] sm:text-sm opacity-80 uppercase font-medium">In Progress</p>
            <p className="text-xl sm:text-3xl font-bold mt-2">{loading ? '...' : stats.inProgressOrders}</p>
            <p className="text-[10px] sm:text-xs opacity-70 mt-1">Orders working on</p>
          </Card>

          <Card className="bg-[hsl(var(--success))] p-3 sm:p-6 text-white">
            <p className="text-[10px] sm:text-sm opacity-80 uppercase font-medium">Completed</p>
            <p className="text-xl sm:text-3xl font-bold mt-2">{loading ? '...' : stats.completedOrders}</p>
            <p className="text-[10px] sm:text-xs opacity-70 mt-1">Finished orders</p>
          </Card>
        </div>

        {/* Quick Action - Primary CTA */}
        <div className="mb-6">
          <button
            onClick={() => handleNavigate('/jewellery-entry')}
            className="w-full group relative overflow-hidden bg-primary rounded-card p-6 sm:p-8 shadow-lg transition-colors active:scale-[0.98]"
          >
            <div className="relative flex items-center justify-between gap-3">
              <div className="text-left min-w-0">
                <p className="text-purple-100 text-xs sm:text-base uppercase font-medium mb-1">Quick Action</p>
                <h3 className="text-white text-lg sm:text-2xl font-bold">Add Jewellery Entry</h3>
                <p className="text-purple-100 text-xs sm:text-sm mt-1">Record finished jewellery work</p>
              </div>
              <div className="w-14 h-14 sm:w-20 sm:h-20 bg-white/20 rounded-card flex items-center justify-center transition-transform flex-shrink-0 shadow-card">
                <Sparkles className="w-7 h-7 sm:w-10 sm:h-10 text-white" />
              </div>
            </div>
          </button>
        </div>

        {/* Two Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* Left Column - Modules */}
          <div className="lg:col-span-2 space-y-6">
            <h3 className="text-lg font-semibold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
              <LayoutGrid className="w-5 h-5" />
              Your Workspace
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
              {karigarModules.map((module) => (
                <button
                  key={module.path}
                  onClick={() => handleNavigate(module.path)}
                  className="group relative overflow-hidden bg-white dark:bg-stone-800 rounded-xl shadow-md border border-stone-200 dark:border-stone-700 hover:shadow-lg hover:border-border active:scale-[0.98] transition-colors text-left"
                >
                  
                  <div className="relative p-4 sm:p-5">
                    <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-muted flex items-center justify-center mb-3">
                      <module.icon className="w-6 h-6 sm:w-7 sm:h-7 text-[#5C4A3F] dark:text-[#CBBBA9]" />
                    </div>
                    <p className="font-semibold text-stone-900 dark:text-white">{module.label}</p>
                    <p className="text-sm text-stone-500 dark:text-stone-400 line-clamp-1">{module.desc}</p>
                  </div>
                </button>
              ))}
            </div>

            {/* Pending Approvals Alert */}
            {stats.pendingApprovals > 0 && (
              <div className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-xl p-4">
                <div className="flex items-center gap-3">
                  <AlertCircle className="w-6 h-6 text-[#7A591D] dark:text-[#C89B4B] flex-shrink-0" />
                  <div className="flex-1">
                    <p className="font-semibold text-[#7A591D] dark:text-[#E9D9B4]">
                      {stats.pendingApprovals} submission(s) pending approval
                    </p>
                    <p className="text-sm text-[#7A591D] dark:text-[#C89B4B]">
                      Your entries are being reviewed by admin
                    </p>
                  </div>
                  <button
                    onClick={() => handleNavigate('/notifications')}
                    className="px-4 py-2 bg-[#B58A3A] hover:bg-[#9C7530] text-white rounded-lg text-sm font-medium transition-colors"
                  >
                    View
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Column - Recent Activity */}
          <div className="lg:col-span-1">
            <Card className="bg-card p-4 relative z-0">
              <h3 className="font-semibold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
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
                          <div className={`p-1.5 rounded-lg ${formatted.color} bg-white dark:bg-stone-800`}>
                            <formatted.Icon className="h-3.5 w-3.5" />
                          </div>
                          <p className="flex-1 text-sm font-medium text-stone-800 dark:text-white line-clamp-2">
                            {activity.description}
                          </p>
                        </div>
                        <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 ml-8">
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
                <div className="text-center py-8 text-stone-500 dark:text-stone-400">
                  <Clock className="h-10 w-10 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">No recent activity</p>
                </div>
              )}

              <button
                onClick={() => handleNavigate('/notifications')}
                className="mt-4 w-full py-2 text-center text-sm text-[#5C4A3F] dark:text-[#CBBBA9] hover:underline"
              >
                View All Activity →
              </button>
            </Card>
          </div>
        </div>
      </main>
    </div>
    </AppLayout>
  );
};

export default KarigarDashboard;
