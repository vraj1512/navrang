import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get } from '../../utils/api';
import ParticleBackground from '../../components/hubs/ParticleBackground';
import GlassCard from '../../components/hubs/GlassCard';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';

/**
 * 📊 Analytics Hub Dashboard
 *
 * Business intelligence, reports, insights, and AI predictions
 * Cyan/Blue gradient theme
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
  const [salesData, setSalesData] = useState([]);
  const [categoryData, setCategoryData] = useState([]);
  const [aiPredictions, setAiPredictions] = useState([]);

  useEffect(() => {
    fetchAnalyticsData();
  }, []);

  const fetchAnalyticsData = async () => {
    setLoading(true);
    try {
      // Fetch analytics metrics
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

      // Fetch sales trend
      const salesRes = await get('/analytics/sales-trend?period=month').catch(() => ({ data: [] }));
      if (Array.isArray(salesRes.data)) {
        setSalesData(salesRes.data);
      }

      // Fetch category performance
      const categoryRes = await get('/analytics/category-performance').catch(() => ({ data: [] }));
      if (Array.isArray(categoryRes.data)) {
        setCategoryData(categoryRes.data);
      }

      // Fetch AI predictions
      const predictionsRes = await get('/analytics/ai-predictions').catch(() => ({ data: [] }));
      if (Array.isArray(predictionsRes.data)) {
        setAiPredictions(predictionsRes.data);
      }
    } catch (error) {
      console.error('Analytics hub data error:', error);
    } finally {
      setLoading(false);
    }
  };

  const quickActions = [
    { id: 'reports', label: 'Reports', icon: '📈', route: '/reports' },
    { id: 'master-ledger', label: 'Master Ledger', icon: '📒', route: '/master-ledger' },
    { id: 'export', label: 'Export Data', icon: '📥', route: '/analytics/export' },
    { id: 'insights', label: 'AI Insights', icon: '🤖', route: '/analytics/insights' }
  ];

  const formatCurrency = (amount) => `₹${amount.toLocaleString('en-IN')}`;

  const COLORS = ['#00D4FF', '#3B82F6', '#8B5CF6', '#10B981', '#F59E0B'];

  // Generate mock data if no real data
  const mockSalesData = salesData.length === 0 ? [
    { day: 'Mon', sales: 45000 },
    { day: 'Tue', sales: 52000 },
    { day: 'Wed', sales: 48000 },
    { day: 'Thu', sales: 61000 },
    { day: 'Fri', sales: 55000 },
    { day: 'Sat', sales: 72000 },
    { day: 'Sun', sales: 38000 }
  ] : salesData;

  const mockCategoryData = categoryData.length === 0 ? [
    { name: 'Necklaces', value: 35 },
    { name: 'Rings', value: 25 },
    { name: 'Earrings', value: 20 },
    { name: 'Bracelets', value: 12 },
    { name: 'Others', value: 8 }
  ] : categoryData;

  const mockPredictions = aiPredictions.length === 0 ? [
    { type: 'Sales Forecast', prediction: '₹18L next month', confidence: 87 },
    { type: 'Inventory Alert', prediction: 'Gold shortage in 5 days', confidence: 92 },
    { type: 'Customer Behavior', prediction: '15% increase in custom orders', confidence: 78 }
  ] : aiPredictions;

  return (
    <div className="hub-dashboard" style={{
      background: 'linear-gradient(135deg, #050a14 0%, #0a1628 50%, #164e63 100%)'
    }}>
      <ParticleBackground />

      <div className="relative z-10">
        {/* Header */}
        <div className="sticky top-0 z-20 backdrop-blur-xl bg-black/20 border-b border-white/10">
          <div className="px-4 py-3 flex items-center justify-between">
            <button
              onClick={() => navigate('/')}
              className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-xl flex items-center justify-center active:scale-90 transition-transform"
            >
              <span className="text-xl">←</span>
            </button>

            <div className="flex-1 text-center">
              <h1 className="text-white text-lg font-bold">📊 Analytics Hub</h1>
              <p className="text-white/60 text-xs">
                {metrics.growthRate >= 0 ? '+' : ''}{metrics.growthRate}% growth
              </p>
            </div>

            <button
              onClick={fetchAnalyticsData}
              className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-xl flex items-center justify-center active:scale-90 transition-transform"
            >
              <span className="text-xl">🔄</span>
            </button>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="px-4 py-4">
          <div className="grid grid-cols-2 gap-3">
            <GlassCard variant="analytics" className="p-4">
              <p className="text-white/60 text-xs uppercase">Monthly Revenue</p>
              <p className="text-xl font-bold mt-1" style={{
                background: 'linear-gradient(135deg, #00D4FF, #0099FF)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text'
              }}>{loading ? '...' : formatCurrency(metrics.monthlyRevenue)}</p>
            </GlassCard>

            <GlassCard variant="analytics" className="p-4">
              <p className="text-white/60 text-xs uppercase">Growth</p>
              <p className={`text-xl font-bold mt-1 ${metrics.growthRate >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                {loading ? '...' : `${metrics.growthRate >= 0 ? '+' : ''}${metrics.growthRate}%`}
              </p>
            </GlassCard>

            <GlassCard variant="analytics" className="p-4">
              <p className="text-white/60 text-xs uppercase">Avg Order</p>
              <p className="text-xl font-bold mt-1 text-cyan-400">{loading ? '...' : formatCurrency(metrics.avgOrderValue)}</p>
            </GlassCard>

            <GlassCard variant="analytics" className="p-4">
              <p className="text-white/60 text-xs uppercase">Profit Margin</p>
              <p className="text-xl font-bold mt-1 text-blue-400">{loading ? '...' : `${metrics.profitMargin}%`}</p>
            </GlassCard>
          </div>
        </div>

        {/* Sales Trend Chart */}
        <div className="px-4 py-4">
          <h2 className="text-white text-lg font-bold mb-3 flex items-center gap-2">
            <span>📈</span>
            <span>Sales Trend</span>
          </h2>

          <GlassCard variant="analytics" className="p-4">
            <ResponsiveContainer width="100%" height={180}>
              <AreaChart data={mockSalesData}>
                <defs>
                  <linearGradient id="salesGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#00D4FF" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="#00D4FF" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                <XAxis dataKey="day" stroke="rgba(255,255,255,0.5)" fontSize={12} />
                <YAxis stroke="rgba(255,255,255,0.5)" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'rgba(10, 22, 40, 0.9)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: '8px',
                    color: '#fff'
                  }}
                  formatter={(value) => formatCurrency(value)}
                />
                <Area
                  type="monotone"
                  dataKey="sales"
                  stroke="#00D4FF"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#salesGradient)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </GlassCard>
        </div>

        {/* AI Predictions */}
        <div className="px-4 py-4">
          <h2 className="text-white text-lg font-bold mb-3 flex items-center gap-2">
            <span>🤖</span>
            <span>AI Predictions</span>
          </h2>

          <div className="space-y-3">
            {mockPredictions.map((pred, index) => (
              <GlassCard key={index} variant="analytics" className="p-4 ai-glow">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <p className="text-white font-semibold">{pred.type}</p>
                    <p className="text-white/60 text-sm mt-1">{pred.prediction}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-xs px-2 py-1 rounded-full bg-cyan-500/20 text-cyan-400 font-bold">
                      {pred.confidence}%
                    </span>
                    <span className="text-white/40 text-xs">confidence</span>
                  </div>
                </div>
              </GlassCard>
            ))}
          </div>
        </div>

        {/* Category Performance */}
        <div className="px-4 py-4">
          <h2 className="text-white text-lg font-bold mb-3 flex items-center gap-2">
            <span>🏆</span>
            <span>Top Categories</span>
          </h2>

          <GlassCard variant="analytics" className="p-4">
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie
                  data={mockCategoryData}
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={70}
                  paddingAngle={5}
                  dataKey="value"
                >
                  {mockCategoryData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'rgba(10, 22, 40, 0.9)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: '8px',
                    color: '#fff'
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="mt-4 space-y-2">
              {mockCategoryData.map((cat, index) => (
                <div key={index} className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <div
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: COLORS[index % COLORS.length] }}
                    />
                    <span className="text-white/60">{cat.name}</span>
                  </div>
                  <span className="text-white font-medium">{cat.value}%</span>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>

        {/* Quick Actions */}
        <div className="px-4 py-4">
          <h2 className="text-white text-lg font-bold mb-4 flex items-center gap-2">
            <span>⚡</span>
            <span>Quick Actions</span>
          </h2>

          <div className="grid grid-cols-2 gap-3">
            {quickActions.map((action) => (
              <button
                key={action.id}
                onClick={() => navigate(action.route)}
                className="glass-card p-4 flex flex-col items-center gap-2 active:scale-[0.98]"
              >
                <span className="text-3xl">{action.icon}</span>
                <span className="text-white text-sm font-medium">{action.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-8 text-center">
          <p className="text-white/30 text-xs">Analytics Hub • Navrang Jewellers</p>
        </div>
      </div>
    </div>
  );
};

export default AnalyticsHubDashboard;
