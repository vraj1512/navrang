/**
 * DASHBOARD INTEGRATION EXAMPLE
 *
 * This file shows how to integrate the enhanced MetricCard component
 * into the existing Dashboard.js file
 *
 * FILE LOCATION: /frontend/src/pages/Dashboard.js
 */

// ============================================================================
// STEP 1: Add the import at the top of Dashboard.js
// ============================================================================

/*
Add this line with the other imports:

import MetricCard from '../components/dashboard/MetricCard';
*/

// ============================================================================
// STEP 2: Update the keyMetrics definition (around line 179-213)
// ============================================================================

/*
REPLACE the existing keyMetrics array with:

const keyMetrics = [
  {
    title: "Today's Revenue",
    value: metrics?.today_revenue ? (metrics.today_revenue / 1000).toFixed(1) : 0,
    change: metrics?.revenue_change || 0,
    icon: IndianRupee,
    color: 'emerald',
    details: 'Daily sales collection',
    prefix: '₹',
    suffix: 'K',
    trendData: salesTrend.map(item => ({
      date: item.date,
      value: item.amount / 1000
    })),
    comparison: {
      previous: metrics?.last_week_revenue ? (metrics.last_week_revenue / 1000).toFixed(1) : 0,
      period: 'week'
    }
  },
  {
    title: 'Gold Inventory',
    value: metrics?.inventory_balance || 0,
    change: metrics?.inventory_change || 0,
    icon: Package,
    color: 'amber',
    details: 'Available gold stock',
    suffix: 'g',
    trendData: salesTrend.map(item => ({
      date: item.date,
      value: metrics?.inventory_balance || 0 // Use actual inventory trend data if available
    })),
    comparison: {
      previous: metrics?.last_month_inventory || 0,
      period: 'month'
    }
  },
  {
    title: 'Pending Orders',
    value: metrics?.pending_orders || 0,
    change: metrics?.orders_change || 0,
    icon: Package,
    color: 'blue',
    details: 'Orders in progress',
    trendData: salesTrend.map(item => ({
      date: item.date,
      value: metrics?.pending_orders || 0 // Use actual orders trend data if available
    })),
    comparison: {
      previous: metrics?.last_week_orders || 0,
      period: 'week'
    }
  },
  {
    title: 'Cash Flow',
    value: ((metrics?.cash_receivables || 0) - (metrics?.cash_payables || 0)),
    change: ((metrics?.cash_receivables || 0) - (metrics?.cash_payables || 0)) > 0 ? 5 : -2,
    icon: TrendingUp,
    color: 'purple',
    details: `Receivables: ₹${(metrics?.cash_receivables || 0).toLocaleString('en-IN')}`,
    prefix: '₹',
    trendData: salesTrend.map(item => ({
      date: item.date,
      value: (item.receivables || 0) - (item.payables || 0)
    })),
    comparison: {
      previous: metrics?.last_month_cashflow || 0,
      period: 'month'
    }
  }
];
*/

// ============================================================================
// STEP 3: Replace the metrics cards rendering section (around line 413-440)
// ============================================================================

/*
REPLACE this entire section:

<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
  {keyMetrics.map((metric, idx) => {
    const Icon = metric.icon;
    const isPositive = metric.change >= 0;
    return (
      <Card
        key={idx}
        className="group relative overflow-hidden bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700 hover:border-emerald-400 dark:hover:border-emerald-600 transition-all duration-300 hover:scale-105 hover:shadow-xl p-4 md:p-6"
      >
        <div className="flex items-start justify-between mb-3">
          <div className={`p-2 md:p-3 rounded-xl bg-gradient-to-br from-${metric.color}-500 to-${metric.color}-600`}>
            <Icon className={`h-5 w-5 md:h-6 md:w-6 text-${metric.color}-600 dark:text-${metric.color}-400`} />
          </div>
          <div className={`flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-full ${
            isPositive ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300' : 'bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300'
          }`}>
            {isPositive ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
            {Math.abs(metric.change)}%
          </div>
        </div>
        <p className="text-2xl md:text-3xl font-bold text-slate-800 dark:text-white mb-1">{metric.value}</p>
        <p className="text-xs md:text-sm text-slate-600 dark:text-gray-400 font-medium">{metric.title}</p>
        <p className="text-xs text-slate-500 dark:text-gray-500 mt-1">{metric.details}</p>
      </Card>
    );
  })}
</div>

WITH this simpler version:

<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
  {keyMetrics.map((metric, idx) => (
    <MetricCard key={idx} {...metric} />
  ))}
</div>
*/

// ============================================================================
// COMPLETE EXAMPLE: Updated Dashboard Metrics Section
// ============================================================================

/*
Here's the complete updated section for Dashboard.js:

// Add import
import MetricCard from '../components/dashboard/MetricCard';

// In the Dashboard component, update keyMetrics definition
const keyMetrics = [
  {
    title: "Today's Revenue",
    value: metrics?.today_revenue ? (metrics.today_revenue / 1000).toFixed(1) : 0,
    change: metrics?.revenue_change || 0,
    icon: IndianRupee,
    color: 'emerald',
    details: 'Daily sales collection',
    prefix: '₹',
    suffix: 'K',
    trendData: salesTrend.map(item => ({
      date: item.date,
      value: item.amount / 1000
    })),
    comparison: {
      previous: metrics?.last_week_revenue ? (metrics.last_week_revenue / 1000).toFixed(1) : 0,
      period: 'week'
    }
  },
  {
    title: 'Gold Inventory',
    value: metrics?.inventory_balance || 0,
    change: metrics?.inventory_change || 0,
    icon: Package,
    color: 'amber',
    details: 'Available gold stock',
    suffix: 'g',
    trendData: salesTrend.map(item => ({
      date: item.date,
      value: metrics?.inventory_balance || 0
    })),
    comparison: {
      previous: metrics?.last_month_inventory || 0,
      period: 'month'
    }
  },
  {
    title: 'Pending Orders',
    value: metrics?.pending_orders || 0,
    change: metrics?.orders_change || 0,
    icon: Package,
    color: 'blue',
    details: 'Orders in progress',
    trendData: salesTrend.map(item => ({
      date: item.date,
      value: metrics?.pending_orders || 0
    })),
    comparison: {
      previous: metrics?.last_week_orders || 0,
      period: 'week'
    }
  },
  {
    title: 'Cash Flow',
    value: ((metrics?.cash_receivables || 0) - (metrics?.cash_payables || 0)),
    change: ((metrics?.cash_receivables || 0) - (metrics?.cash_payables || 0)) > 0 ? 5 : -2,
    icon: TrendingUp,
    color: 'purple',
    details: `Receivables: ₹${(metrics?.cash_receivables || 0).toLocaleString('en-IN')}`,
    prefix: '₹',
    trendData: salesTrend.map(item => ({
      date: item.date,
      value: (item.receivables || 0) - (item.payables || 0)
    })),
    comparison: {
      previous: metrics?.last_month_cashflow || 0,
      period: 'month'
    }
  }
];

// In the JSX return section, replace the metrics grid
return (
  // ... other code ...

  {/* KEY METRICS CARDS *\/}
  <div className="mb-6 md:mb-8 animate-fadeIn" style={{ animationDelay: '0.05s' }}>
    <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white mb-3 md:mb-4 flex items-center gap-2">
      <BarChart3 className="h-5 w-5 md:h-6 md:w-6 text-emerald-600" />
      Today's Overview
    </h2>
    {loadingMetrics ? (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        {[1, 2, 3, 4].map((i) => (
          <Card key={i} className="p-4 md:p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border border-slate-200 dark:border-gray-700">
            <div className="flex items-center justify-center h-24">
              <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
            </div>
          </Card>
        ))}
      </div>
    ) : (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        {keyMetrics.map((metric, idx) => (
          <MetricCard key={idx} {...metric} />
        ))}
      </div>
    )}
  </div>

  // ... other code ...
);
*/

// ============================================================================
// BACKEND API REQUIREMENTS
// ============================================================================

/*
To fully utilize the MetricCard features, your backend API should return:

1. Current metrics:
   - today_revenue: number
   - revenue_change: number (percentage)
   - inventory_balance: number
   - inventory_change: number (percentage)
   - pending_orders: number
   - orders_change: number (percentage)
   - cash_receivables: number
   - cash_payables: number
   - cashflow_change: number (percentage)

2. Previous period data for comparison:
   - last_week_revenue: number
   - last_month_inventory: number
   - last_week_orders: number
   - last_month_cashflow: number

3. Trend data for sparklines (7 days):
   The /analytics/sales-trend?period=week endpoint should return:
   {
     data: [
       { date: '2025-02-05', amount: 95000, receivables: 50000, payables: 20000 },
       { date: '2025-02-06', amount: 110000, receivables: 55000, payables: 22000 },
       // ... 7 days total
     ]
   }

4. For better inventory and orders trends, consider adding:
   - /analytics/inventory-trend?period=week
   - /analytics/orders-trend?period=week
   - /analytics/cashflow-trend?period=week
*/

export default {};
