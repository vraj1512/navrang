import React from 'react';
import { Card } from '../ui/card';

/**
 * Business Metrics Cards - LuxeLoom Inspired
 * Colorful metric cards with trends and icons
 */
const BusinessMetricsCards = ({ metrics, loading }) => {
  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-32 bg-muted rounded-xl"></div>
        ))}
      </div>
    );
  }

  const cards = [
    {
      title: 'Total Fine Pending',
      value: `${metrics?.total_fine_pending || 0}g`,
      subtitle: '999 purity equivalent',
      icon: '⚡',
      bgGradient: 'from-emerald-500 to-emerald-600',
      bgLight: 'bg-gradient-to-br from-emerald-50 to-emerald-100',
      bgDark: 'dark:from-emerald-900/30 dark:to-emerald-800/30',
      textColor: 'text-emerald-700 dark:text-emerald-300'
    },
    {
      title: 'Total Cash Pending',
      value: `₹${(metrics?.total_cash_pending || 0).toLocaleString('en-IN')}`,
      subtitle: 'Outstanding amount',
      icon: '💰',
      bgGradient: 'from-amber-500 to-amber-600',
      bgLight: 'bg-gradient-to-br from-amber-50 to-amber-100',
      bgDark: 'dark:from-amber-900/30 dark:to-amber-800/30',
      textColor: 'text-amber-700 dark:text-amber-300'
    },
    {
      title: "Today's Entries",
      value: metrics?.today_entries_count || 0,
      subtitle: `${metrics?.month_entries_count || 0} this month`,
      icon: '📝',
      trend: metrics?.entries_change_percent || 0,
      bgGradient: 'from-blue-500 to-blue-600',
      bgLight: 'bg-gradient-to-br from-blue-50 to-blue-100',
      bgDark: 'dark:from-blue-900/30 dark:to-blue-800/30',
      textColor: 'text-blue-700 dark:text-blue-300'
    },
    {
      title: 'Pending Approvals',
      value: metrics?.pending_approvals_count || 0,
      subtitle: `${metrics?.total_suppliers || 0} suppliers`,
      icon: '🔔',
      bgGradient: 'from-purple-500 to-purple-600',
      bgLight: 'bg-gradient-to-br from-purple-50 to-purple-100',
      bgDark: 'dark:from-purple-900/30 dark:to-purple-800/30',
      textColor: 'text-purple-700 dark:text-purple-300'
    }
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
      {cards.map((card, index) => (
        <Card
          key={index}
          className={`${card.bgLight} ${card.bgDark} border-2 border-opacity-20 hover:scale-105 transition-transform duration-300 shadow-lg hover:shadow-xl`}
        >
          <div className="p-6">
            {/* Icon Header */}
            <div className="flex items-center justify-between mb-4">
              <div className={`w-12 h-12 rounded-full bg-gradient-to-r ${card.bgGradient} flex items-center justify-center text-2xl shadow-lg`}>
                {card.icon}
              </div>
              {card.trend !== undefined && (
                <div className={`text-sm font-semibold px-2 py-1 rounded-full ${
                  card.trend >= 0
                    ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                    : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                }`}>
                  {card.trend >= 0 ? '↑' : '↓'} {Math.abs(card.trend).toFixed(1)}%
                </div>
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
          </div>
        </Card>
      ))}
    </div>
  );
};

export default BusinessMetricsCards;
