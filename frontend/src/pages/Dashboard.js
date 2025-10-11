import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import NotificationSystem from '../components/NotificationSystem';

const Dashboard = () => {
  const navigate = useNavigate();
  const { user, logout, hasRole } = useAuth();

  const handleLogout = () => {
    logout();
    toast.success('Logged out successfully');
    navigate('/login');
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
      title: 'Customer Sales',
      description: 'Customer CR/DR management',
      icon: '🛒',
      path: '/customers',
      bgGradient: 'from-indigo-500 to-indigo-600',
      requiredRoles: ['admin', 'staff'],
      status: 'Active'
    },
    {
      id: 8,
      title: 'Customer Installments',
      description: 'Installment plans & payment reminders',
      icon: '💳',
      path: '/customer-installments',
      bgGradient: 'from-purple-500 to-purple-600',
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
    }
  ];

  // Filter modules based on user role
  const accessibleModules = allModules.filter(module => 
    hasRole(module.requiredRoles)
  );

  const getRoleBadgeColor = (role) => {
    switch (role) {
      case 'admin': return 'bg-red-100 text-red-800 border-red-200';
      case 'staff': return 'bg-blue-100 text-blue-800 border-blue-200';
      case 'karigar': return 'bg-green-100 text-green-800 border-green-200';
      default: return 'bg-gray-100 text-gray-800 border-gray-200';
    }
  };

  const handleModuleClick = (module) => {
    if (module.status === 'Active') {
      if (module.id === 1) {
        navigate('/'); // Navigate to existing Module 1
      } else {
        navigate(module.path);
      }
    } else {
      toast.info(`${module.title} is coming soon!`);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-amber-100">
      {/* Header */}
      <div className="bg-white shadow-sm border-b border-amber-200">
        <div className="px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 bg-gradient-to-r from-amber-500 to-amber-600 rounded-lg flex items-center justify-center">
                  <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2L2 7V10C2 16 6 20.9 12 22C18 20.9 22 16 22 10V7L12 2Z"/>
                  </svg>
                </div>
                <div>
                  <h1 className="text-xl font-bold text-gray-900">Navrang Jewellers</h1>
                  <p className="text-sm text-gray-600">Business Management System</p>
                </div>
              </div>
            </div>
            
            <div className="flex items-center space-x-3">
              <NotificationSystem />
              <div className="text-right hidden sm:block">
                <p className="text-sm font-medium text-gray-900">{user?.full_name}</p>
                <div className={`inline-flex px-2 py-1 rounded-full text-xs font-medium border ${getRoleBadgeColor(user?.role)}`}>
                  {user?.role?.toUpperCase()}
                </div>
              </div>
              <button
                onClick={handleLogout}
                className="bg-gray-100 hover:bg-gray-200 text-gray-700 px-4 py-2 rounded-lg transition-colors text-sm font-medium"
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
          <div className="bg-white rounded-xl shadow-sm border border-amber-200 p-6">
            <div className="flex items-center space-x-4 mb-4">
              <div className="w-16 h-16 bg-gradient-to-r from-amber-400 to-amber-500 rounded-full flex items-center justify-center">
                <span className="text-2xl">👋</span>
              </div>
              <div>
                <h2 className="text-2xl font-bold text-gray-900">
                  Welcome back, {user?.full_name}!
                </h2>
                <p className="text-gray-600">
                  You have access to {accessibleModules.length} module{accessibleModules.length > 1 ? 's' : ''} based on your {user?.role} role.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Modules Grid */}
        <div className="mb-8">
          <h3 className="text-lg font-semibold text-gray-900 mb-4">Available Modules</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {accessibleModules.map((module) => (
              <div
                key={module.id}
                onClick={() => handleModuleClick(module)}
                className={`
                  bg-white rounded-xl border border-amber-200 shadow-sm overflow-hidden cursor-pointer transform transition-all duration-200 hover:scale-105 hover:shadow-lg
                  ${module.status === 'Active' ? 'hover:border-amber-300' : 'opacity-75'}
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
                  <p className="text-gray-600 text-sm">{module.description}</p>
                  {module.status === 'Active' && (
                    <div className="mt-3 flex items-center text-amber-600 text-sm font-medium">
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

        {/* Quick Stats */}
        <div className="bg-white rounded-xl shadow-sm border border-amber-200 p-6">
          <h3 className="text-lg font-semibold text-gray-900 mb-4">System Overview</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="text-center p-4 bg-gradient-to-r from-blue-50 to-blue-100 rounded-lg border border-blue-200">
              <div className="text-2xl font-bold text-blue-600">1</div>
              <div className="text-sm text-blue-700">Active Module</div>
            </div>
            <div className="text-center p-4 bg-gradient-to-r from-green-50 to-green-100 rounded-lg border border-green-200">
              <div className="text-2xl font-bold text-green-600">4</div>
              <div className="text-sm text-green-700">Coming Soon</div>
            </div>
            <div className="text-center p-4 bg-gradient-to-r from-purple-50 to-purple-100 rounded-lg border border-purple-200">
              <div className="text-2xl font-bold text-purple-600">{user?.role === 'admin' ? '5' : user?.role === 'staff' ? '4' : '1'}</div>
              <div className="text-sm text-purple-700">Your Access</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;