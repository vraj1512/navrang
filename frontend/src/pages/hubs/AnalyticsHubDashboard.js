import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { Card } from '../../components/ui/card';
import { BarChart3, TrendingUp, TrendingDown, FileText, IndianRupee, Users, PieChart } from 'lucide-react';

/**
 * Analytics Hub Dashboard
 * Fully responsive - mobile (99%) and desktop/web
 */
const AnalyticsHubDashboard = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState({
    monthlyRevenue: 0,
    growthRate: 0,
    topCategory: '',
    customerRetention: 0,
    avgOrderValue: 0,
    profitMargin: 0
  });

  useEffect(() => {
    fetchAnalyticsData();
  }, []);

  const fetchAnalyticsData = async () => {
    setLoading(true);
    try {
      const metricsRes = await get('/analytics/dashboard-metrics').catch(() => ({ data: {} }));
      if (metricsRes.data) {
        setMetrics({
          monthlyRevenue: metricsRes.data.monthly_revenue || 0,
          growthRate: metricsRes.data.growth_rate || 0,
          topCategory: metricsRes.data.top_category || 'N/A',
          customerRetention: metricsRes.data.customer_retention || 0,
          avgOrderValue: metricsRes.data.avg_order_value || 0,
          profitMargin: metricsRes.data.profit_margin || 0
        });
      }
    } catch (error) {
      console.error('Analytics hub data error:', error);
    } finally {
      setLoading(false);
    }
  };

  const formatCurrency = (value) => {
    if (!value) return '₹0';
    return '₹' + Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  };

  const quickActions = [
    { label: 'Reports', icon: FileText, route: '/reports', color: 'bg-blue-600', desc: 'View reports' },
    { label: 'Master Ledger', icon: BarChart3, route: '/master-ledger-analytics', color: 'bg-purple-600', desc: 'Analytics' },
    { label: 'Ledger', icon: IndianRupee, route: '/ledger', color: 'bg-emerald-600', desc: 'Account ledger' },
    { label: 'Customers', icon: Users, route: '/customers', color: 'bg-amber-600', desc: 'Manage customers' }
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900">
      {/* Header */}
      <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-50">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <button
              onClick={() => navigate('/')}
              className="flex items-center gap-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
            >
              ← <span className="hidden sm:inline">Back to Dashboard</span>
            </button>

            <div className="flex-1 text-center">
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white flex items-center justify-center gap-2">
                <PieChart className="w-6 h-6 sm:w-7 sm:h-7 text-cyan-600" />
                Analytics Hub
              </h1>
              <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 mt-1">
                {metrics.growthRate >= 0 ? '+' : ''}{metrics.growthRate}% growth
              </p>
            </div>

            <button
              onClick={fetchAnalyticsData}
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors"
              title="Refresh"
            >
              🔄
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24">

        {/* KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Monthly Revenue</p>
            <p className="text-2xl sm:text-3xl font-bold text-blue-600 mt-2">{loading ? '...' : formatCurrency(metrics.monthlyRevenue)}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Growth</p>
            <p className={`text-2xl sm:text-3xl font-bold mt-2 flex items-center gap-1 sm:gap-2 justify-center ${metrics.growthRate >= 0 ? 'text-green-600' : 'text-red-600'}`}>
              {loading ? '...' : (
                <>
                  {metrics.growthRate >= 0 ? <TrendingUp className="w-5 h-5 sm:w-6 sm:h-6" /> : <TrendingDown className="w-5 h-5 sm:w-6 sm:h-6" />}
                  {metrics.growthRate >= 0 ? '+' : ''}{metrics.growthRate}%
                </>
              )}
            </p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Avg Order</p>
            <p className="text-2xl sm:text-3xl font-bold text-cyan-600 mt-2">{loading ? '...' : formatCurrency(metrics.avgOrderValue)}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Profit Margin</p>
            <p className="text-2xl sm:text-3xl font-bold text-indigo-600 mt-2">{loading ? '...' : `${metrics.profitMargin}%`}</p>
          </Card>
        </div>

        {/* Top Category Card */}
        <div className="mb-6">
          <Card className="bg-gradient-to-br from-blue-500 to-cyan-600 dark:from-blue-700 dark:to-cyan-800 p-4 sm:p-6 lg:p-8">
            <div className="flex items-center justify-between gap-4">
              <div className="flex-1">
                <p className="text-blue-100 dark:text-blue-200 text-xs sm:text-sm uppercase mb-2">Top Performing Category</p>
                <p className="text-white text-2xl sm:text-3xl lg:text-4xl font-bold">{loading ? '...' : metrics.topCategory}</p>
              </div>
              <div className="w-16 h-16 sm:w-20 sm:h-20 bg-white/20 rounded-full flex items-center justify-center flex-shrink-0">
                <TrendingUp className="w-8 h-8 sm:w-10 sm:h-10 text-white" />
              </div>
            </div>
          </Card>
        </div>

        {/* Quick Actions */}
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
            <BarChart3 className="w-5 h-5" />
            Quick Actions
          </h2>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {quickActions.map((action) => (
              <button
                key={action.label}
                onClick={() => navigate(action.route)}
                className="group flex flex-col items-center justify-center p-4 sm:p-6 bg-white dark:bg-gray-800 rounded-xl shadow-md border border-slate-200 dark:border-gray-700 hover:shadow-lg hover:border-blue-300 dark:hover:border-blue-700 active:scale-[0.98] transition-all"
              >
                <div className={`w-12 h-12 sm:w-14 sm:h-14 rounded-xl ${action.color} flex items-center justify-center mb-2 group-hover:scale-110 transition-transform`}>
                  <action.icon className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
                </div>
                <span className="text-sm sm:text-base font-medium text-gray-900 dark:text-white text-center">{action.label}</span>
                <span className="text-xs text-gray-500 dark:text-gray-400 text-center hidden sm:block">{action.desc}</span>
              </button>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
};

export default AnalyticsHubDashboard;
