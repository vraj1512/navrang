import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import Header from '../components/Header';
import { Card } from '../components/ui/card';

const Module1Dashboard = () => {
  const navigate = useNavigate();
  const { user, isAdmin, isStaff } = useAuth();

  const moduleFeatures = [
    {
      id: 1,
      title: 'Supplier Management',
      description: 'Add, edit & manage suppliers',
      icon: '👥',
      path: '/supplier-master',
      bgGradient: 'from-blue-500 to-blue-600',
      requiredRoles: ['admin', 'staff', 'karigar'],
    },
    {
      id: 2,
      title: 'Jewellery Entry',
      description: 'Record new jewellery entries',
      icon: '💎',
      path: '/jewellery-entry',
      bgGradient: 'from-purple-500 to-purple-600',
      requiredRoles: ['admin', 'staff', 'karigar'],
    },
    {
      id: 3,
      title: 'Settlement Form',
      description: 'Create payment settlements',
      icon: '💰',
      path: '/settlement',
      bgGradient: 'from-green-500 to-green-600',
      requiredRoles: ['admin', 'staff'],
    },
    {
      id: 4,
      title: 'Ledger View',
      description: 'View balances & entries',
      icon: '📊',
      path: '/ledger',
      bgGradient: 'from-indigo-500 to-indigo-600',
      requiredRoles: ['admin', 'staff'],
    },
    {
      id: 5,
      title: 'Purge Module',
      description: 'Archive settled accounts',
      icon: '🗂️',
      path: '/purge',
      bgGradient: 'from-red-500 to-red-600',
      requiredRoles: ['admin'],
    }
  ];

  const hasAccess = (requiredRoles) => {
    if (!user) return false;
    return requiredRoles.includes(user.role);
  };

  const handleModuleClick = (modulePath) => {
    navigate(modulePath);
  };

  const availableModules = moduleFeatures.filter(module => hasAccess(module.requiredRoles));

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors">
      <Header
        title="Supplier & Jewellery Management"
        subtitle="Complete jewellery business management system"
      />

      <div className="container mx-auto px-4 py-6">
        {/* Welcome Section */}
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 mb-4">
            Welcome to Module 1
          </h1>
          <p className="text-lg text-gray-600 dark:text-gray-400 max-w-2xl mx-auto">
            Manage your suppliers, record jewellery entries, create settlements, and track all your business transactions in one place.
          </p>
        </div>

        {/* Module Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {availableModules.map((module) => (
            <Card
              key={module.id}
              className="relative overflow-hidden border border-amber-200 dark:border-gray-700 hover:border-amber-300 dark:hover:border-amber-600 transition-all duration-200 hover:shadow-lg cursor-pointer group bg-white dark:bg-gray-800"
              onClick={() => handleModuleClick(module.path)}
            >
              <div className={`bg-gradient-to-r ${module.bgGradient} p-6 text-white`}>
                <div className="text-4xl mb-3">{module.icon}</div>
                <h3 className="text-xl font-semibold mb-2">{module.title}</h3>
                <p className="text-white/90 text-sm">{module.description}</p>
              </div>

              <div className="p-4 bg-white dark:bg-gray-800">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <span className="px-2 py-1 bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300 text-xs rounded-full font-medium">
                      Active
                    </span>
                  </div>
                  <svg
                    className="w-5 h-5 text-gray-400 dark:text-gray-500 group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"/>
                  </svg>
                </div>
              </div>
            </Card>
          ))}
        </div>

        {/* Quick Stats */}
        <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
          <Card className="p-6 border border-amber-200 dark:border-gray-700 text-center bg-white dark:bg-gray-800">
            <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 mb-2">Active</div>
            <div className="text-gray-600 dark:text-gray-400">All systems operational</div>
          </Card>
          <Card className="p-6 border border-amber-200 dark:border-gray-700 text-center bg-white dark:bg-gray-800">
            <div className="text-2xl font-bold text-blue-600 dark:text-blue-400 mb-2">{user?.role.toUpperCase()}</div>
            <div className="text-gray-600 dark:text-gray-400">Your access level</div>
          </Card>
          <Card className="p-6 border border-amber-200 dark:border-gray-700 text-center bg-white dark:bg-gray-800">
            <div className="text-2xl font-bold text-green-600 dark:text-green-400 mb-2">{availableModules.length}</div>
            <div className="text-gray-600 dark:text-gray-400">Available features</div>
          </Card>
        </div>

        {/* Role-based messaging */}
        {user?.role === 'karigar' && (
          <div className="mt-8 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-700 rounded-lg p-4">
            <h4 className="font-medium text-blue-900 dark:text-blue-300 mb-2">Karigar Access</h4>
            <p className="text-blue-800 dark:text-blue-300 text-sm">
              You have access to Supplier Management and Jewellery Entry features.
              Contact admin for additional permissions.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default Module1Dashboard;