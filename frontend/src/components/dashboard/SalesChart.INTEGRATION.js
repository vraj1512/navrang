/**
 * INTEGRATION EXAMPLE: How to replace the existing sales chart in Dashboard.js
 *
 * This file shows how to integrate the enhanced SalesChart component into the main Dashboard.
 */

// =====================================================
// STEP 1: Import the component at the top of Dashboard.js
// =====================================================

// Add this import line with your other imports:
import SalesChartEnhanced from '../components/dashboard/SalesChart.jsx';

// Or use the named export:
// import { SalesChartEnhanced } from '../components/dashboard';


// =====================================================
// STEP 2: Remove old state management (no longer needed)
// =====================================================

// In Dashboard.js, you can REMOVE these lines (lines 50, 82-83):
// const [salesTrend, setSalesTrend] = useState([]);
// const trendData = await get('/analytics/sales-trend?period=week');
// setSalesTrend(trendData.data || []);

// The enhanced component handles its own data fetching!


// =====================================================
// STEP 3: Replace the existing chart section (lines 444-501)
// =====================================================

// FIND THIS CODE in Dashboard.js:
/*
<div className="lg:col-span-2">
  <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white mb-3 md:mb-4 flex items-center gap-2">
    <TrendingUp className="h-5 w-5 md:h-6 md:w-6 text-emerald-600" />
    7-Day Sales Trend
  </h2>
  <Card className="p-4 md:p-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border border-slate-200 dark:border-gray-700">
    {loadingMetrics ? (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
      </div>
    ) : salesTrend.length > 0 ? (
      <ResponsiveContainer width="100%" height={250}>
        <AreaChart data={salesTrend}>
          <defs>
            <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#059669" stopOpacity={0.3}/>
              <stop offset="95%" stopColor="#059669" stopOpacity={0}/>
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis
            dataKey="date"
            tick={{ fill: '#64748b', fontSize: 12 }}
            tickFormatter={(value) => new Date(value).toLocaleDateString('en-IN', { weekday: 'short' })}
          />
          <YAxis
            tick={{ fill: '#64748b', fontSize: 12 }}
            tickFormatter={(value) => '₹' + (value / 1000) + 'K'}
          />
          <RechartsTooltip
            contentStyle={{
              backgroundColor: 'rgba(255, 255, 255, 0.95)',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)'
            }}
            formatter={(value) => [formatCurrency(value), 'Sales']}
            labelFormatter={(value) => new Date(value).toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
          />
          <Area
            type="monotone"
            dataKey="amount"
            stroke="#059669"
            strokeWidth={2}
            fillOpacity={1}
            fill="url(#colorSales)"
          />
        </AreaChart>
      </ResponsiveContainer>
    ) : (
      <div className="flex items-center justify-center h-64 text-slate-500 dark:text-gray-400">
        No sales data available for the past week
      </div>
    )}
  </Card>
</div>
*/

// REPLACE WITH THIS CODE:
/*
<div className="lg:col-span-2">
  <SalesChartEnhanced />
</div>
*/


// =====================================================
// STEP 4: Clean up unused imports (optional)
// =====================================================

// After replacing the chart, you can optionally REMOVE these imports
// if they're no longer used elsewhere in Dashboard.js:

// import {
//   LineChart, Line, AreaChart, Area, XAxis, YAxis,
//   CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer
// } from 'recharts';


// =====================================================
// ALTERNATIVE: Progressive Integration (Keep Old Chart)
// =====================================================

// If you want to keep BOTH charts (old and new) for comparison:

// 1. Import both:
// import { AreaChart, Area } from 'recharts';
// import SalesChartEnhanced from '../components/dashboard/SalesChart.jsx';

// 2. Use a toggle to switch between them:
// const [useEnhancedChart, setUseEnhancedChart] = useState(true);

// 3. Conditionally render:
// {useEnhancedChart ? (
//   <SalesChartEnhanced />
// ) : (
//   <YourOldChartComponent />
// )}


// =====================================================
// COMPLETE REPLACEMENT EXAMPLE
// =====================================================

// Here's a complete example of how the Dashboard.js file should look after replacement:

/*
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import NotificationSystem from '../components/NotificationSystem';
import ActivityFeed from '../components/dashboard/ActivityFeed';
import GlobalSearch from '../components/GlobalSearch';
import BiometricSettings from '../components/BiometricSettings';
import SalesChartEnhanced from '../components/dashboard/SalesChart.jsx'; // NEW IMPORT
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
// ... other imports ...

const Dashboard = () => {
  const navigate = useNavigate();
  const { user, logout, hasRole, biometricEnabled } = useAuth();

  // ... existing state ...

  // NOTE: salesTrend state is no longer needed - handled by SalesChartEnhanced
  // const [salesTrend, setSalesTrend] = useState([]); // REMOVE THIS

  const [metrics, setMetrics] = useState(null);
  const [urgentAlerts, setUrgentAlerts] = useState([]);
  const [todaysDeadlines, setTodaysDeadlines] = useState([]);
  const [loadingMetrics, setLoadingMetrics] = useState(true);

  // ... existing effects ...

  const fetchDashboardData = async () => {
    setLoadingMetrics(true);
    try {
      const metricsData = await get('/analytics/dashboard-metrics');
      setMetrics(metricsData);

      // NOTE: This fetch is no longer needed - handled by SalesChartEnhanced
      // const trendData = await get('/analytics/sales-trend?period=week');
      // setSalesTrend(trendData.data || []);

      const alertsData = await get('/payment-reminders?status=pending&page_size=5');
      setUrgentAlerts(alertsData.items?.filter(item => {
        const dueDate = new Date(item.due_date);
        const today = new Date();
        return dueDate <= today;
      }) || []);

      const deadlinesData = await get('/orders/dashboard/due-soon?days=1&limit=10');
      setTodaysDeadlines(deadlinesData || []);

    } catch (error) {
      console.error('Failed to fetch dashboard data:', error);
      setMetrics({
        today_revenue: 0,
        revenue_change: 0,
        pending_orders: 0,
        inventory_balance: 0,
        cash_receivables: 0,
        cash_payables: 0
      });
    } finally {
      setLoadingMetrics(false);
    }
  };

  // ... rest of your component ...

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900">
      {/* Header */}
      {/* ... */}

      {/* Global Search */}
      {/* ... */}

      {/* Key Metrics Cards */}
      {/* ... */}

      {/* SALES TREND CHART - REPLACED WITH ENHANCED VERSION */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6 mb-6 md:mb-8 animate-fadeIn" style={{ animationDelay: '0.1s' }}>
        <div className="lg:col-span-2">
          <SalesChartEnhanced /> {/* NEW: Enhanced chart */}
        </div>

        {/* Urgent Alerts */}
        <div className="lg:col-span-1">
          {/* ... existing alerts code ... */}
        </div>
      </div>

      {/* Quick Actions */}
      {/* ... */}

      {/* Today's Deadlines */}
      {/* ... */}

      {/* Activity Feed */}
      {/* ... */}

      {/* All Modules */}
      {/* ... */}
    </div>
  );
};

export default Dashboard;
*/


// =====================================================
// TESTING THE INTEGRATION
// =====================================================

// After integration:

// 1. Start the development server:
//    npm start

// 2. Navigate to the Dashboard

// 3. Verify:
//    - Chart loads without errors
//    - Period buttons work (7 Days, 30 Days, 90 Days)
//    - Chart type toggle works (Area, Bar, Line)
//    - Tooltips show on hover
//    - Comparison metrics appear
//    - Export button downloads CSV

// 4. Check browser console for any errors

// 5. Test responsive design on mobile


// =====================================================
// ROLLBACK PLAN (If needed)
// =====================================================

// If you need to revert to the old chart:

// 1. Restore the original code from git:
//    git checkout HEAD -- frontend/src/pages/Dashboard.js

// 2. Or manually revert by:
//    - Removing the SalesChartEnhanced import
//    - Restoring the salesTrend state
//    - Restoring the API fetch call
//    - Restoring the original AreaChart JSX


export default SalesChartEnhanced;
