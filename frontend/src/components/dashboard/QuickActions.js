import React from 'react';
import { Card } from '../ui/card';
import { useNavigate } from 'react-router-dom';

/**
 * Quick Actions Component - LuxeLoom Inspired
 * Quick access buttons for common tasks
 */
const QuickActions = ({ userRole }) => {
  const navigate = useNavigate();

  const actions = [
    {
      title: 'Add Entry',
      description: 'Create new jewellery entry',
      icon: '➕',
      color: 'from-emerald-500 to-emerald-600',
      bgLight: 'bg-emerald-50 dark:bg-emerald-900/20',
      path: '/jewellery-entry',
      roles: ['admin', 'staff']
    },
    {
      title: 'Settlements',
      description: 'Record fine/cash payment',
      icon: '💎',
      color: 'from-amber-500 to-amber-600',
      bgLight: 'bg-amber-50 dark:bg-amber-900/20',
      path: '/settlement',
      roles: ['admin', 'staff']
    },
    {
      title: 'View Ledger',
      description: 'Check supplier balances',
      icon: '📊',
      color: 'from-blue-500 to-blue-600',
      bgLight: 'bg-blue-50 dark:bg-blue-900/20',
      path: '/ledger',
      roles: ['admin', 'staff', 'karigar']
    },
    {
      title: 'Manage Users',
      description: 'Add/edit staff accounts',
      icon: '👥',
      color: 'from-purple-500 to-purple-600',
      bgLight: 'bg-purple-50 dark:bg-purple-900/20',
      path: '/users',
      roles: ['admin']
    },
    {
      title: 'Installments',
      description: 'Customer payment plans',
      icon: '💳',
      color: 'from-indigo-500 to-indigo-600',
      bgLight: 'bg-indigo-50 dark:bg-indigo-900/20',
      path: '/customer-installments',
      roles: ['admin', 'staff']
    },
    {
      title: 'Notifications',
      description: 'Approve pending entries',
      icon: '🔔',
      color: 'from-red-500 to-red-600',
      bgLight: 'bg-red-50 dark:bg-red-900/20',
      path: '/notifications',
      roles: ['admin']
    },
    {
      title: 'Reports',
      description: 'Business analytics & insights',
      icon: '📈',
      color: 'from-pink-500 to-rose-600',
      bgLight: 'bg-pink-50 dark:bg-pink-900/20',
      path: '/reports',
      roles: ['admin']
    }
  ];

  // Filter actions based on user role
  const availableActions = actions.filter(action =>
    action.roles.includes(userRole)
  );

  return (
    <Card className="p-6 mb-8 bg-gradient-to-br from-white to-slate-50 dark:from-gray-800 dark:to-gray-900 border-2">
      {/* Header */}
      <div className="mb-6">
        <h3 className="text-2xl font-bold text-foreground font-heading flex items-center gap-2">
          🚀 Quick Actions
        </h3>
        <p className="text-sm text-muted-foreground mt-1">
          Fast access to frequently used modules
        </p>
      </div>

      {/* Actions Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {availableActions.map((action, index) => (
          <button
            key={index}
            onClick={() => navigate(action.path)}
            className={`${action.bgLight} rounded-xl p-4 text-center hover:scale-105 transition-all duration-200 border-2 border-transparent hover:border-primary group`}
          >
            {/* Icon */}
            <div className={`w-16 h-16 rounded-full bg-gradient-to-r ${action.color} flex items-center justify-center text-3xl mb-3 shadow-lg group-hover:scale-110 transition-transform mx-auto`}>
              {action.icon}
            </div>

            {/* Title */}
            <div className="text-sm font-semibold text-foreground mb-1">
              {action.title}
            </div>

            {/* Description */}
            <div className="text-xs text-muted-foreground">
              {action.description}
            </div>
          </button>
        ))}
      </div>
    </Card>
  );
};

export default QuickActions;
