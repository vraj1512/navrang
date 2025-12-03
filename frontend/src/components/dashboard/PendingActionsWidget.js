import React from 'react';
import { Card } from '../ui/card';
import { useNavigate } from 'react-router-dom';

/**
 * Pending Actions Widget - LuxeLoom Inspired
 * Shows pending tasks and alerts that need attention
 */
const PendingActionsWidget = ({ metrics, loading }) => {
  const navigate = useNavigate();

  if (loading) {
    return (
      <Card className="p-6 mb-8">
        <div className="h-64 animate-pulse bg-muted rounded-lg"></div>
      </Card>
    );
  }

  const actions = [
    {
      title: 'Pending Approvals',
      count: metrics?.pending_approvals_count || 0,
      description: 'Entries awaiting approval',
      icon: '🔔',
      color: 'from-red-500 to-red-600',
      bgLight: 'bg-red-50 dark:bg-red-900/20',
      textColor: 'text-red-700 dark:text-red-300',
      path: '/notifications',
      urgent: metrics?.pending_approvals_count > 0
    },
    {
      title: 'Overdue Installments',
      count: metrics?.overdue_installments || 0,
      description: 'Customer payments overdue',
      icon: '⏰',
      color: 'from-orange-500 to-orange-600',
      bgLight: 'bg-orange-50 dark:bg-orange-900/20',
      textColor: 'text-orange-700 dark:text-orange-300',
      path: '/customer-installments',
      urgent: metrics?.overdue_installments > 0
    },
    {
      title: 'Active Suppliers',
      count: metrics?.total_suppliers || 0,
      description: 'Suppliers in system',
      icon: '👥',
      color: 'from-blue-500 to-blue-600',
      bgLight: 'bg-blue-50 dark:bg-blue-900/20',
      textColor: 'text-blue-700 dark:text-blue-300',
      path: '/suppliers',
      urgent: false
    },
    {
      title: "Today's Entries",
      count: metrics?.today_entries_count || 0,
      description: 'Entries added today',
      icon: '📝',
      color: 'from-green-500 to-green-600',
      bgLight: 'bg-green-50 dark:bg-green-900/20',
      textColor: 'text-green-700 dark:text-green-300',
      path: '/suppliers',
      urgent: false
    }
  ];

  return (
    <Card className="p-6 mb-8 bg-gradient-to-br from-white to-gray-50 dark:from-gray-800 dark:to-gray-900 border-2">
      {/* Header */}
      <div className="mb-6">
        <h3 className="text-2xl font-bold text-foreground font-heading flex items-center gap-2">
          ⚡ Pending Actions
        </h3>
        <p className="text-sm text-muted-foreground mt-1">
          Tasks and alerts requiring attention
        </p>
      </div>

      {/* Actions Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {actions.map((action, index) => (
          <button
            key={index}
            onClick={() => navigate(action.path)}
            className={`${action.bgLight} rounded-xl p-5 text-left hover:scale-105 transition-transform duration-200 border-2 ${
              action.urgent ? 'border-red-300 dark:border-red-700 shadow-lg' : 'border-transparent'
            } relative overflow-hidden group`}
          >
            {/* Urgent Indicator */}
            {action.urgent && (
              <div className="absolute top-2 right-2">
                <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse"></div>
              </div>
            )}

            {/* Icon */}
            <div className={`w-14 h-14 rounded-full bg-gradient-to-r ${action.color} flex items-center justify-center text-3xl mb-4 shadow-lg group-hover:scale-110 transition-transform`}>
              {action.icon}
            </div>

            {/* Count */}
            <div className={`text-4xl font-bold mb-2 ${action.textColor} font-heading`}>
              {action.count}
            </div>

            {/* Title & Description */}
            <div className="text-sm font-semibold text-foreground mb-1">
              {action.title}
            </div>
            <div className="text-xs text-muted-foreground">
              {action.description}
            </div>

            {/* Arrow Indicator */}
            <div className={`mt-3 flex items-center text-xs font-medium ${action.textColor} opacity-0 group-hover:opacity-100 transition-opacity`}>
              <span>View Details</span>
              <svg className="w-4 h-4 ml-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"/>
              </svg>
            </div>
          </button>
        ))}
      </div>

      {/* Summary Stats */}
      <div className="mt-6 pt-6 border-t border-border">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
          <div>
            <div className="text-2xl font-bold text-foreground">{metrics?.month_entries_count || 0}</div>
            <div className="text-xs text-muted-foreground">This Month</div>
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">{metrics?.total_customers || 0}</div>
            <div className="text-xs text-muted-foreground">Customers</div>
          </div>
          <div>
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {(metrics?.total_fine_pending || 0).toFixed(1)}g
            </div>
            <div className="text-xs text-muted-foreground">Fine Pending</div>
          </div>
          <div>
            <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">
              ₹{((metrics?.total_cash_pending || 0) / 1000).toFixed(1)}k
            </div>
            <div className="text-xs text-muted-foreground">Cash Pending</div>
          </div>
        </div>
      </div>
    </Card>
  );
};

export default PendingActionsWidget;
