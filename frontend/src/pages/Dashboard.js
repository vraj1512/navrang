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
import { post, get } from '../utils/api';
import { Settings } from 'lucide-react';

// 🎨 Phase 2: Dashboard Analytics Components
import {
  BusinessMetricsCards,
  QuickActions
} from '../components/dashboard';

const Dashboard = () => {
  const navigate = useNavigate();
  const { user, logout, hasRole } = useAuth();
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [darkMode, setDarkMode] = useState(() => {
    // Check if user has a saved preference
    const savedMode = localStorage.getItem('darkMode');
    if (savedMode !== null) {
      return savedMode === 'true';
    }
    // Otherwise, match system preference
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [passwordData, setPasswordData] = useState({
    current_password: '',
    new_password: '',
    confirm_password: ''
  });

  // 🎨 Phase 2: Analytics State
  const [dashboardMetrics, setDashboardMetrics] = useState(null);
  const [loadingMetrics, setLoadingMetrics] = useState(true);

  // Initialize dark mode and listen for system theme changes
  useEffect(() => {
    // Apply dark mode class on mount
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }

    // Listen for system theme changes (only if user hasn't set manual preference)
    const savedMode = localStorage.getItem('darkMode');
    if (savedMode === null) {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const handleChange = (e) => {
        setDarkMode(e.matches);
        if (e.matches) {
          document.documentElement.classList.add('dark');
        } else {
          document.documentElement.classList.remove('dark');
        }
      };
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    }
  }, []);

  // 🎨 Phase 2: Fetch Dashboard Metrics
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
      if (error.response?.status !== 401) {
        toast.error('Failed to load dashboard metrics');
      }
    } finally {
      setLoadingMetrics(false);
    }
  };

  // Toggle dark mode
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

  // Pull to refresh handler
  const handleRefresh = async () => {
    await loadMetrics();
    toast.success('Dashboard refreshed!');
    return new Promise((resolve) => setTimeout(resolve, 500));
  };

  const handleLogout = () => {
    logout();
    toast.success('Logged out successfully');
    navigate('/login');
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
      await post('/users/change-password', {
        current_password: passwordData.current_password,
        new_password: passwordData.new_password
      });
      toast.success('Password changed successfully!');
      setShowChangePassword(false);
      setPasswordData({
        current_password: '',
        new_password: '',
        confirm_password: ''
      });
    } catch (error) {
      console.error('Error changing password:', error);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/login');
      } else {
        toast.error(error.response?.data?.detail || 'Failed to change password');
      }
    }
  };

  // Define all modules with their access requirements
  const allModules = [
    {
      id: 1,
      title: 'Supplier Management',
      description: 'Manage suppliers & jewellery entries',
      icon: '💎',
      path: '/suppliers',
      bgGradient: 'from-emerald-500 to-emerald-600',
      requiredRoles: ['admin', 'staff', 'karigar'],
      status: 'Active'
    },
    {
      id: 6,
      title: 'Customer Installments',
      description: 'Manage customer payments & vouchers',
      icon: '💳',
      path: '/customer-installments',
      bgGradient: 'from-teal-500 to-teal-600',
      requiredRoles: ['admin', 'staff'],
      status: 'Active'
    },
    {
      id: 11,
      title: 'Jewellery Card',
      description: 'Create cards & send to centers',
      icon: '📸',
      path: '/jewellery-card',
      bgGradient: 'from-purple-600 to-pink-600',
      requiredRoles: ['admin', 'staff'],
      status: 'Active'
    },
    {
      id: 9,
      title: 'Notification Center',
      description: 'Approve/Reject pending entries',
      icon: '🔔',
      path: '/notifications',
      bgGradient: 'from-red-500 to-red-600',
      requiredRoles: ['admin'],
      status: 'Active'
    },
    {
      id: 7,
      title: 'User Management',
      description: 'Manage users & roles',
      icon: '⚙️',
      path: '/users',
      bgGradient: 'from-green-700 to-green-800',
      requiredRoles: ['admin'],
      status: 'Active'
    },
    {
      id: 8,
      title: 'Data Management',
      description: '⚠️ Review & delete entries',
      icon: '🗑️',
      path: '/data-management',
      bgGradient: 'from-red-600 to-red-700',
      requiredRoles: ['admin'],
      status: 'Active'
    },
    {
      id: 10,
      title: 'R2 Image Manager',
      description: 'Manage cloud storage images',
      icon: '🖼️',
      path: '/r2-images',
      bgGradient: 'from-cyan-600 to-cyan-700',
      requiredRoles: ['admin'],
      status: 'Active'
    }
  ];

  // Filter modules based on user role
  const accessibleModules = allModules.filter(module =>
    hasRole(module.requiredRoles)
  );

  const getRoleBadgeColor = (role) => {
    switch (role) {
      case 'admin': return 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300 border-red-200 dark:border-red-700';
      case 'staff': return 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300 border-green-200 dark:border-green-700';
      case 'karigar': return 'bg-teal-100 dark:bg-teal-900/30 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-700';
      default: return 'bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-300 border-gray-200 dark:border-gray-600';
    }
  };

  const handleModuleClick = (module) => {
    if (module.status === 'Active') {
      navigate(module.path);
    } else {
      toast.info(`${module.title} is coming soon!`);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors">
      {/* 💰 BSC-STYLE RATES TICKER - Top of page */}
      <RatesTicker />

      {/* 🎨 MODERN EMERALD GREEN THEME - Professional Dashboard */}
      <div className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 shadow-sm sticky top-0 z-40 transition-colors">
        <div className="px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <div className="flex items-center space-x-3">
                <img
                  src="/logo96.png"
                  alt="Navrang Jewellers Logo"
                  className="w-10 h-10 rounded-lg shadow-lg object-contain"
                />
                <div>
                  <h1 className="text-xl font-bold text-gray-900 dark:text-white font-heading">
                    Navrang <span className="text-emerald-600">Jewellers</span>
                  </h1>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Business Management System</p>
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
              {/* Settings Button - Admin Only */}
              {user?.role === 'admin' && (
                <button
                  onClick={() => navigate('/settings')}
                  className="p-2 rounded-lg bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-900/30 dark:hover:bg-emerald-800/40 transition-colors group"
                  title="Settings"
                >
                  <Settings className="h-5 w-5 text-emerald-600 dark:text-emerald-400 group-hover:rotate-90 transition-transform duration-300" />
                </button>
              )}
              {/* Dark Mode Toggle */}
              <button
                onClick={toggleDarkMode}
                className="p-2 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 transition-colors group"
                aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
                title={darkMode ? "Light mode" : "Dark mode"}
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
                title="Change Password"
              >
                🔑 Change Password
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

      {/* Main Content with Pull-to-Refresh */}
      <PullToRefresh onRefresh={handleRefresh} pullingContent="">
        <div className="px-4 py-6 max-w-7xl mx-auto">
        {/* 🎨 MODERN WELCOME SECTION */}
        <div className="mb-4 sm:mb-6">
          <Card className="bg-gradient-to-br from-emerald-500 to-emerald-600 border-0 p-3 sm:p-5 shadow-lg">
            <div className="flex items-center space-x-3">
              <div className="w-12 h-12 sm:w-14 sm:h-14 bg-white/20 backdrop-blur-sm rounded-lg flex items-center justify-center shadow-lg flex-shrink-0">
                <span className="text-xl sm:text-2xl">👋</span>
              </div>
              <div>
                <h2 className="text-lg sm:text-xl md:text-2xl font-bold text-white font-heading">
                  Welcome back, {user?.full_name}!
                </h2>
                <p className="text-emerald-100 text-xs sm:text-sm">
                  {user?.role === 'admin' ? 'Full system access' : `${accessibleModules.length} modules available`}
                </p>
              </div>
            </div>
          </Card>
        </div>

        {/* 🎨 Phase 2: Quick Actions */}
        <QuickActions userRole={user?.role} />

        {/* 🔔 Notification Center with Test Notification Button */}
        <div className="mb-6">
          <DashboardNotifications />
        </div>

        {/* 🎨 Phase 2: Pending Approval Card */}
        <BusinessMetricsCards metrics={dashboardMetrics} loading={loadingMetrics} />

        {/* Modules Grid */}
        <div className="mb-8">
          <h3 className="text-2xl font-bold text-foreground mb-4 font-heading">All Modules</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {accessibleModules.map((module) => (
              <Card
                key={module.id}
                onClick={() => handleModuleClick(module)}
                className="overflow-hidden cursor-pointer transform transition-all duration-200 hover:scale-105 hover:shadow-xl border-2 hover:border-primary"
              >
                <div className={`bg-gradient-to-r ${module.bgGradient} p-4 text-white`}>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-4xl mb-2">{module.icon}</div>
                      <h4 className="font-bold text-lg">{module.title}</h4>
                    </div>
                    <div className="px-2 py-1 rounded-full text-xs font-medium bg-white bg-opacity-20">
                      {module.status}
                    </div>
                  </div>
                </div>
                <div className="p-4 bg-card">
                  <p className="text-muted-foreground text-sm mb-3">{module.description}</p>
                  {module.status === 'Active' && (
                    <div className="flex items-center text-primary text-sm font-medium">
                      <span>Open Module</span>
                      <svg className="w-4 h-4 ml-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"/>
                      </svg>
                    </div>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </div>

        {/* Change Password Modal */}
        {showChangePassword && (
          <div className="fixed inset-0 bg-black/50 dark:bg-black/70 flex items-center justify-center z-50 p-4 backdrop-blur-sm">
            <Card className="max-w-md w-full p-6 border-2 border-primary shadow-2xl">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-lg font-semibold text-foreground font-heading">Change Password</h3>
                <Button
                  onClick={() => {
                    setShowChangePassword(false);
                    setPasswordData({ current_password: '', new_password: '', confirm_password: '' });
                  }}
                  className="bg-muted hover:bg-muted/80 text-sm px-4 py-2"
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

                <p className="text-sm text-muted-foreground">
                  Password must be at least 8 characters long.
                </p>

                <div className="flex gap-3 mt-6">
                  <Button
                    type="submit"
                    className="flex-1 bg-primary hover:bg-primary/90 text-primary-foreground px-6 py-2"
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
                    className="flex-1 bg-muted hover:bg-muted/80 px-6 py-2"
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
