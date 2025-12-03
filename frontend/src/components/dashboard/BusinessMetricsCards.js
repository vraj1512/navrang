import React from 'react';
import { Card } from '../ui/card';
import { useNavigate } from 'react-router-dom';

/**
 * Business Metrics Cards - LuxeLoom Inspired
 * Shows only Pending Approvals card - clickable when there are pending approvals
 */
const BusinessMetricsCards = ({ metrics, loading }) => {
  const navigate = useNavigate();

  if (loading) {
    return (
      <div className="flex justify-center animate-pulse mb-8">
        <div className="w-full max-w-md h-32 bg-muted rounded-xl"></div>
      </div>
    );
  }

  const hasPendingApprovals = metrics?.pending_approvals_count > 0;

  const card = {
    title: 'Pending Approvals',
    value: metrics?.pending_approvals_count || 0,
    subtitle: `${metrics?.total_suppliers || 0} suppliers`,
    icon: '🔔',
    bgGradient: 'from-purple-500 to-purple-600',
    bgLight: 'bg-gradient-to-br from-purple-50 to-purple-100',
    bgDark: 'dark:from-purple-900/30 dark:to-purple-800/30',
    textColor: 'text-purple-700 dark:text-purple-300'
  };

  const handleClick = () => {
    if (hasPendingApprovals) {
      navigate('/notifications');
    }
  };

  return (
    <div className="flex justify-center mb-8">
      <div className="w-full max-w-md">
        <Card
          onClick={handleClick}
          className={`${card.bgLight} ${card.bgDark} border-2 ${
            hasPendingApprovals
              ? 'border-purple-300 dark:border-purple-700 cursor-pointer hover:scale-105'
              : 'border-opacity-20'
          } transition-all duration-300 shadow-lg hover:shadow-xl relative overflow-hidden group`}
        >
          <div className="p-6">
            {/* Icon Header */}
            <div className="flex items-center justify-between mb-4">
              <div className={`w-12 h-12 rounded-full bg-gradient-to-r ${card.bgGradient} flex items-center justify-center text-2xl shadow-lg ${
                hasPendingApprovals ? 'group-hover:scale-110 transition-transform' : ''
              }`}>
                {card.icon}
              </div>
              {/* Active Indicator */}
              {hasPendingApprovals && (
                <div className="w-2 h-2 bg-purple-500 rounded-full animate-pulse"></div>
              )}
            </div>

            {/* Metric Value */}
            <div className={`text-3xl font-bold mb-1 ${card.textColor} font-heading`}>
              {card.value}
            </div>

            {/* Title & Subtitle */}
            <div className="text-sm font-medium text-muted-foreground mb-1">
              {card.title}
            </div>
            <div className="text-xs text-muted-foreground opacity-75">
              {card.subtitle}
            </div>

            {/* Action Button - Only shown when there are pending approvals */}
            {hasPendingApprovals && (
              <div className="mt-4 flex items-center text-xs font-medium text-purple-700 dark:text-purple-300 opacity-0 group-hover:opacity-100 transition-opacity">
                <span>View Pending Entries</span>
                <svg className="w-4 h-4 ml-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"/>
                </svg>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};

export default BusinessMetricsCards;
