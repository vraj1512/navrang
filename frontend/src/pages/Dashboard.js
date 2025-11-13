import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import NotificationSystem from '../components/NotificationSystem';
import DashboardNotifications from '../components/DashboardNotifications';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card } from '../components/ui/card';
import { post } from '../utils/api';

const Dashboard = () => {
  const navigate = useNavigate();
  const { user, logout, hasRole } = useAuth();
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [passwordData, setPasswordData] = useState({
    current_password: '',
    new_password: '',
    confirm_password: ''
  });

  // Initialize dark mode from localStorage
  useEffect(() => {
    const savedMode = localStorage.getItem('darkMode') === 'true';
    setDarkMode(savedMode);
    if (savedMode) {
      document.documentElement.classList.add('dark');
    }
  }, []);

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
      bgGradient: 'from-blue-500 to-blue-600',
      requiredRoles: ['admin', 'staff', 'karigar'],
      status: 'Active'
    },
    {
      id: 2,
      title: 'Inventory Management',
      description: 'Track stock, categories & alerts',
      icon: '📦',
      path: '/module2',
      bgGradient: 'from-green-500 to-green-600',
      requiredRoles: ['admin', 'staff'],
      status: 'Coming Soon'
    },
    {
      id: 3,
      title: 'Sales & Customer',
      description: 'Customer database & orders',
      icon: '🛍️',
      path: '/module3',
      bgGradient: 'from-purple-500 to-purple-600',
      requiredRoles: ['admin', 'staff'],
      status: 'Coming Soon'
    },
    {
      id: 4,
      title: 'Reports & Analytics',
      description: 'Financial reports & insights',
      icon: '📊',
      path: '/module4',
      bgGradient: 'from-orange-500 to-orange-600',
      requiredRoles: ['admin', 'staff'],
      status: 'Coming Soon'
    },
    {
      id: 5,
      title: 'Staff Management',
      description: 'Employee records & attendance',
      icon: '👥',
      path: '/module5',
      bgGradient: 'from-red-500 to-red-600',
      requiredRoles: ['admin'],
      status: 'Coming Soon'
    },
    {
      id: 6,
      title: 'Customer Installments',
      description: 'Manage customer payments & vouchers',
      icon: '💳',
      path: '/customer-installments',
      bgGradient: 'from-indigo-500 to-indigo-600',
      requiredRoles: ['admin', 'staff'],
      status: 'Active'
    },
    {
      id: 9,
      title: 'Notification Center',
      description: 'Approve/Reject pending entries & settlements',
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
      bgGradient: 'from-gray-500 to-gray-600',
      requiredRoles: ['admin'],
      status: 'Active'
    },
    {
      id: 8,
      title: 'Data Management',
      description: '⚠️ Review & delete individual entries',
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
      bgGradient: 'from-indigo-600 to-purple-600',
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
      case 'staff': return 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-700';
      case 'karigar': return 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300 border-green-200 dark:border-green-700';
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
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-amber-100 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors">
      {/* Header */}
      <div className="bg-white dark:bg-gray-900 shadow-sm border-b border-amber-200 dark:border-gray-700 transition-colors">
        <div className="px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 bg-gradient-to-r from-amber-500 to-amber-600 dark:from-amber-600 dark:to-amber-700 rounded-lg flex items-center justify-center">
                  <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2L2 7V10C2 16 6 20.9 12 22C18 20.9 22 16 22 10V7L12 2Z"/>
                  </svg>
                </div>
                <div>
                  <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">Navrang Jewellers</h1>
                  <p className="text-sm text-gray-600 dark:text-gray-400">Business Management System</p>
                </div>
              </div>
            </div>

            <div className="flex items-center space-x-3">
              <NotificationSystem />
              <div className="text-right hidden sm:block">
                <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{user?.full_name}</p>
                <div className={`inline-flex px-2 py-1 rounded-full text-xs font-medium border ${getRoleBadgeColor(user?.role)}`}>
                  {user?.role?.toUpperCase()}
                </div>
              </div>
              {/* Dark Mode Toggle */}
              <button
                onClick={toggleDarkMode}
                className="p-2 rounded-lg bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
                aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
                title={darkMode ? "Light mode" : "Dark mode"}
              >
                {darkMode ? (
                  <svg className="w-5 h-5 text-amber-500" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 2a1 1 0 011 1v1a1 1 0 11-2 0V3a1 1 0 011-1zm4 8a4 4 0 11-8 0 4 4 0 018 0zm-.464 4.95l.707.707a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414zm2.12-10.607a1 1 0 010 1.414l-.706.707a1 1 0 11-1.414-1.414l.707-.707a1 1 0 011.414 0zM17 11a1 1 0 100-2h-1a1 1 0 100 2h1zm-7 4a1 1 0 011 1v1a1 1 0 11-2 0v-1a1 1 0 011-1zM5.05 6.464A1 1 0 106.465 5.05l-.708-.707a1 1 0 00-1.414 1.414l.707.707zm1.414 8.486l-.707.707a1 1 0 01-1.414-1.414l.707-.707a1 1 0 011.414 1.414zM4 11a1 1 0 100-2H3a1 1 0 000 2h1z" clipRule="evenodd" />
                  </svg>
                ) : (
                  <svg className="w-5 h-5 text-gray-700 dark:text-gray-200" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z" />
                  </svg>
                )}
              </button>
              <button
                onClick={() => setShowChangePassword(true)}
                className="bg-blue-100 dark:bg-blue-900 hover:bg-blue-200 dark:hover:bg-blue-800 text-blue-700 dark:text-blue-200 px-4 py-2 rounded-lg transition-colors text-sm font-medium hidden sm:block"
                title="Change Password"
              >
                🔑 Change Password
              </button>
              <button
                onClick={handleLogout}
                className="bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 px-4 py-2 rounded-lg transition-colors text-sm font-medium"
              >
                Logout
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="px-4 py-6">
        {/* Welcome Section */}
        <div className="mb-8">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-amber-200 dark:border-gray-700 p-6 transition-colors">
            <div className="flex items-center space-x-4 mb-4">
              <div className="w-16 h-16 bg-gradient-to-r from-amber-400 to-amber-500 dark:from-amber-600 dark:to-amber-700 rounded-full flex items-center justify-center">
                <span className="text-2xl">👋</span>
              </div>
              <div>
                <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                  Welcome back, {user?.full_name}!
                </h2>
                <p className="text-gray-600 dark:text-gray-400">
                  You have access to {accessibleModules.length} module{accessibleModules.length > 1 ? 's' : ''} based on your {user?.role} role.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Modules Grid */}
        <div className="mb-8">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">Available Modules</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {accessibleModules.map((module) => (
              <div
                key={module.id}
                onClick={() => handleModuleClick(module)}
                className={`
                  bg-white dark:bg-gray-800 rounded-xl border border-amber-200 dark:border-gray-700 shadow-sm overflow-hidden cursor-pointer transform transition-all duration-200 hover:scale-105 hover:shadow-lg
                  ${module.status === 'Active' ? 'hover:border-amber-300 dark:hover:border-amber-600' : 'opacity-75'}
                `}
              >
                <div className={`bg-gradient-to-r ${module.bgGradient} p-4 text-white`}>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-3xl mb-2">{module.icon}</div>
                      <h4 className="font-bold text-lg">{module.title}</h4>
                    </div>
                    <div className={`
                      px-2 py-1 rounded-full text-xs font-medium
                      ${module.status === 'Active' 
                        ? 'bg-white bg-opacity-20 text-white' 
                        : 'bg-white bg-opacity-30 text-white'
                      }
                    `}>
                      {module.status}
                    </div>
                  </div>
                </div>
                <div className="p-4">
                  <p className="text-gray-600 dark:text-gray-400 text-sm">{module.description}</p>
                  {module.status === 'Active' && (
                    <div className="mt-3 flex items-center text-amber-600 dark:text-amber-400 text-sm font-medium">
                      <span>Open Module</span>
                      <svg className="w-4 h-4 ml-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"/>
                      </svg>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Dashboard Notifications */}
        <div className="mb-8">
          <DashboardNotifications />
        </div>

        {/* Quick Stats */}
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-amber-200 dark:border-gray-700 p-6 transition-colors">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">System Overview</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="text-center p-4 bg-gradient-to-r from-blue-50 to-blue-100 dark:from-blue-900/30 dark:to-blue-800/30 rounded-lg border border-blue-200 dark:border-blue-700">
              <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">1</div>
              <div className="text-sm text-blue-700 dark:text-blue-300">Active Module</div>
            </div>
            <div className="text-center p-4 bg-gradient-to-r from-green-50 to-green-100 dark:from-green-900/30 dark:to-green-800/30 rounded-lg border border-green-200 dark:border-green-700">
              <div className="text-2xl font-bold text-green-600 dark:text-green-400">4</div>
              <div className="text-sm text-green-700 dark:text-green-300">Coming Soon</div>
            </div>
            <div className="text-center p-4 bg-gradient-to-r from-purple-50 to-purple-100 dark:from-purple-900/30 dark:to-purple-800/30 rounded-lg border border-purple-200 dark:border-purple-700">
              <div className="text-2xl font-bold text-purple-600 dark:text-purple-400">{user?.role === 'admin' ? '5' : user?.role === 'staff' ? '4' : '1'}</div>
              <div className="text-sm text-purple-700 dark:text-purple-300">Your Access</div>
            </div>
          </div>
        </div>

        {/* Change Password Modal */}
        {showChangePassword && (
          <div className="fixed inset-0 bg-black bg-opacity-50 dark:bg-opacity-70 flex items-center justify-center z-50 p-4">
            <Card className="max-w-md w-full p-6 border border-blue-200 dark:border-blue-700 shadow-xl bg-blue-50 dark:bg-gray-800">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Change Password</h3>
                <Button
                  onClick={() => {
                    setShowChangePassword(false);
                    setPasswordData({ current_password: '', new_password: '', confirm_password: '' });
                  }}
                  className="bg-gray-500 hover:bg-gray-600 dark:bg-gray-600 dark:hover:bg-gray-700 text-white text-sm px-4 py-2"
                >
                  Cancel
                </Button>
              </div>

              <form onSubmit={handleChangePassword} className="space-y-4">
                <div className="bg-white dark:bg-gray-700 p-4 rounded-lg border dark:border-gray-600">
                  <Label htmlFor="currentPassword" className="text-gray-900 dark:text-gray-100 font-medium mb-2 block">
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

                <div className="bg-white dark:bg-gray-700 p-4 rounded-lg border dark:border-gray-600">
                  <Label htmlFor="newPassword" className="text-gray-900 dark:text-gray-100 font-medium mb-2 block">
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

                <div className="bg-white dark:bg-gray-700 p-4 rounded-lg border dark:border-gray-600">
                  <Label htmlFor="confirmPassword" className="text-gray-900 dark:text-gray-100 font-medium mb-2 block">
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
                    className="flex-1 bg-blue-600 hover:bg-blue-700 text-white px-6 py-2"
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
                    className="flex-1 bg-gray-500 hover:bg-gray-600 text-white px-6 py-2"
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
};

export default Dashboard;