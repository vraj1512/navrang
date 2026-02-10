import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { Card } from '../../components/ui/card';
import { BarChart3, TrendingUp, TrendingDown, FileText, IndianRupee, Users } from 'lucide-react';

/**
 * Analytics Hub Dashboard
 * Clean design matching Ledger/JewelleryEntry color scheme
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
  const [topItems, setTopItems] = useState([]);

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
    { label: 'Reports', icon: FileText, route: '/reports', color: 'bg-blue-600' },
    { label: 'Master Ledger', icon: BarChart3, route: '/master-ledger-analytics', color: 'bg-purple-600' },
    { label: 'Ledger', icon: IndianRupee, route: '/ledger', color: 'bg-emerald-600' },
    { label: 'Customers', icon: Users, route: '/customers', color: 'bg-amber-600' }
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900">
      {/* Header */}
      <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-50">
        <div className="px-4 py-3 flex items-center justify-between">
          <button
            onClick={() => navigate('/')}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700"
          >
            ←
          </button>

          <div className="flex-1 text-center">
            <h1 className="text-lg font-bold text-gray-900 dark:text-white">Analytics Hub</h1>
            <p className="text-xs text-gray-600 dark:text-gray-400">
              {metrics.growthRate >= 0 ? '+' : ''}{metrics.growthRate}% growth
            </p>
          </div>

          <button
            onClick={fetchAnalyticsData}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700"
          >
            🔄
          </button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="px-4 py-4">
        <div className="grid grid-cols-2 gap-3">
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Monthly Revenue</p>
            <p className="text-xl font-bold text-blue-600 mt-1">{loading ? '...' : formatCurrency(metrics.monthlyRevenue)}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Growth</p>
            <p className={`text-xl font-bold mt-1 flex items-center gap-1 ${metrics.growthRate >= 0 ? 'text-green-600' : 'text-red-600'}`}>
              {loading ? '...' : (
                <>
                  {metrics.growthRate >= 0 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                  {metrics.growthRate >= 0 ? '+' : ''}{metrics.growthRate}%
                </>
              )}
            </p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Avg Order</p>
            <p className="text-xl font-bold text-cyan-600 mt-1">{loading ? '...' : formatCurrency(metrics.avgOrderValue)}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Profit Margin</p>
            <p className="text-xl font-bold text-indigo-600 mt-1">{loading ? '...' : `${metrics.profitMargin}%`}</p>
          </Card>
        </div>
      </div>

      {/* Top Category */}
      <div className="px-4 py-4">
        <Card className="bg-gradient-to-br from-blue-500 to-cyan-600 dark:from-blue-700 dark:to-cyan-800 p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-blue-100 dark:text-blue-200 text-xs uppercase">Top Category</p>
              <p className="text-white text-2xl font-bold mt-1">{loading ? '...' : metrics.topCategory}</p>
            </div>
            <div className="w-16 h-16 bg-white/20 rounded-full flex items-center justify-center">
              <TrendingUp className="w-8 h-8 text-white" />
            </div>
          </div>
        </Card>
      </div>

      {/* Quick Actions */}
      <div className="px-4 py-4 pb-24">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-4">Quick Actions</h2>

        <div className="grid grid-cols-2 gap-3">
          {quickActions.map((action) => (
            <button
              key={action.label}
              onClick={() => navigate(action.route)}
              className="flex flex-col items-center justify-center p-4 bg-white dark:bg-gray-800 rounded-xl shadow-md border border-slate-200 dark:border-gray-700 hover:shadow-lg active:scale-[0.98] transition-all"
            >
              <div className={`w-12 h-12 rounded-xl ${action.color} flex items-center justify-center mb-2`}>
                <action.icon className="w-6 h-6 text-white" />
              </div>
              <span className="text-sm font-medium text-gray-900 dark:text-white">{action.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default AnalyticsHubDashboard;
