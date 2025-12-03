import React from 'react';
import { Card } from '../ui/card';

/**
 * Business Metrics Cards - LuxeLoom Inspired
 * Shows only Pending Approvals card
 */
const BusinessMetricsCards = ({ metrics, loading }) => {
  if (loading) {
    return (
      <div className="flex justify-center animate-pulse mb-8">
        <div className="w-full max-w-md h-32 bg-muted rounded-xl"></div>
      </div>
    );
  }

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

  return (
    <div className="flex justify-center mb-8">
      <div className="w-full max-w-md">
        <Card
          className={`${card.bgLight} ${card.bgDark} border-2 border-opacity-20 hover:scale-105 transition-transform duration-300 shadow-lg hover:shadow-xl`}
        >
          <div className="p-6">
            {/* Icon Header */}
            <div className="flex items-center justify-between mb-4">
              <div className={`w-12 h-12 rounded-full bg-gradient-to-r ${card.bgGradient} flex items-center justify-center text-2xl shadow-lg`}>
                {card.icon}
              </div>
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
          </div>
        </Card>
      </div>
    </div>
  );
};

export default BusinessMetricsCards;
