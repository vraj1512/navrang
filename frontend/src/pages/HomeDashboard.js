import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get } from '../utils/api';
import ParticleBackground from '../components/hubs/ParticleBackground';
import AIStatusIndicator from '../components/hubs/AIStatusIndicator';
import HubButton from '../components/hubs/HubButton';

/**
 * 🏠 Home Dashboard - Central Hub
 *
 * 2026 Futuristic AI Design
 * Mobile-first hub-based architecture
 */
const HomeDashboard = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState({
    todayRevenue: 0,
    goldInventory: 0,
    pendingOrders: 0,
    cashFlow: 0,
    aiInsights: 0,
    systemHealth: 100
  });
  const [healthScore, setHealthScore] = useState(85);
  const [pendingCounts, setPendingCounts] = useState({
    orders: 0,
    operations: 0,
    finance: 0,
    analytics: 0,
    admin: 0,
    system: 0
  });
  const [recentActivity, setRecentActivity] = useState([]);
  const [pullRefreshing, setPullRefreshing] = useState(false);

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    setLoading(true);
    try {
      // Fetch all data in parallel for better performance
      const [
        metricsRes,
        healthRes,
        pendingRes,
        activityRes
      ] = await Promise.allSettled([
        get('/analytics/dashboard-metrics').catch(() => ({ data: {} })),
        get('/analytics/health-score').catch(() => ({ data: { score: 85 } })),
        get('/analytics/pending-counts').catch(() => ({ data: {} })),
        get('/analytics/recent-activity?limit=5').catch(() => ({ data: [] }))
      ]);

      // Process metrics
      if (metricsRes.status === 'fulfilled' && metricsRes.value.data) {
        const data = metricsRes.value.data;
        setMetrics({
          todayRevenue: data.today_revenue || 0,
          goldInventory: data.gold_inventory || 0,
          pendingOrders: data.pending_orders || 0,
          cashFlow: data.cash_flow || 0,
          aiInsights: data.ai_insights || 0,
          systemHealth: data.system_health || 100
        });
      }

      // Process health score
      if (healthRes.status === 'fulfilled' && healthRes.value.data) {
        setHealthScore(healthRes.value.data.score || 85);
      }

      // Process pending counts
      if (pendingRes.status === 'fulfilled' && pendingRes.value.data) {
        const data = pendingRes.value.data;
        setPendingCounts({
          orders: data.orders || 0,
          operations: data.operations || 0,
          finance: data.finance || 0,
          analytics: 0,
          admin: data.admin || 0,
          system: 0
        });
      }

      // Process recent activity
      if (activityRes.status === 'fulfilled' && Array.isArray(activityRes.value.data)) {
        setRecentActivity(activityRes.value.data);
      }
    } catch (error) {
      console.error('Dashboard data fetch error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    setPullRefreshing(true);
    await fetchDashboardData();
    setTimeout(() => setPullRefreshing(false), 500);
    toast.success('Dashboard refreshed');
  };

  const formatCurrency = (amount) => {
    return `₹${amount.toLocaleString('en-IN')}`;
  };

  const formatWeight = (grams) => {
    return `${grams.toFixed(2)}g`;
  };

  const quickActions = [
    { id: 'new-invoice', label: 'New Invoice', icon: '🧾', route: '/pos' },
    { id: 'new-order', label: 'New Order', icon: '📦', route: '/orders/new' },
    { id: 'advance', label: 'Advance', icon: '💰', route: '/advance-money' },
    { id: 'customers', label: 'Customers', icon: '👥', route: '/customers' },
    { id: 'voice-entry', label: 'Voice Entry', icon: '🎤', route: '/orders/voice' },
    { id: 'scan-entry', label: 'Scan Entry', icon: '📸', route: '/orders/scan' },
  ];

  // ── Module Categories ──
  const moduleCategories = [
    {
      title: '🧾 Billing & Sales',
      description: 'Create invoices, manage quotes',
      modules: [
        { label: 'POS / New Invoice', icon: '🧾', route: '/pos', color: '#059669' },
        { label: 'GST Queue', icon: '📋', route: '/gst-queue', color: '#D97706' },
        { label: 'Advance Money', icon: '💰', route: '/advance-money', color: '#F59E0B' },
      ]
    },
    {
      title: '📦 Orders & Production',
      description: 'Order lifecycle management',
      modules: [
        { label: 'New Order', icon: '📦', route: '/orders/new', color: '#3B82F6' },
        { label: 'All Orders', icon: '📋', route: '/orders', color: '#6366F1' },
        { label: 'Voice Entry', icon: '🎤', route: '/orders/voice', color: '#8B5CF6' },
        { label: 'Scan Entry', icon: '📸', route: '/orders/scan', color: '#EC4899' },
        { label: 'Approvals', icon: '✅', route: '/approvals', color: '#10B981' },
      ]
    },
    {
      title: '👥 Customers & Suppliers',
      description: 'Manage relationships',
      modules: [
        { label: 'Customers', icon: '👥', route: '/customers', color: '#059669' },
        { label: 'Suppliers', icon: '🏭', route: '/suppliers', color: '#D97706' },
        { label: 'Installments', icon: '📅', route: '/installments', color: '#3B82F6' },
        { label: 'Debits', icon: '📒', route: '/debits', color: '#EF4444' },
      ]
    },
    {
      title: '💰 Finance & Accounts',
      description: 'Money tracking & ledger',
      modules: [
        { label: 'Cash Flow', icon: '💵', route: '/cash-flow', color: '#10B981' },
        { label: 'Ledger', icon: '📖', route: '/ledger', color: '#6366F1' },
        { label: 'Master Ledger', icon: '📊', route: '/master-ledger', color: '#8B5CF6' },
        { label: 'Gold Rates', icon: '📈', route: '/gold-rates', color: '#F59E0B' },
      ]
    },
    {
      title: '⚙️ Operations',
      description: 'Settlements, delivery, stock',
      modules: [
        { label: 'Settlements', icon: '🤝', route: '/settlements', color: '#059669' },
        { label: 'Jewellery Entry', icon: '💎', route: '/jewellery-entry', color: '#D97706' },
        { label: 'Parcel Delivery', icon: '📬', route: '/parcel-delivery', color: '#3B82F6' },
      ]
    },
    {
      title: '🔧 Admin & System',
      description: 'Users, data, settings',
      modules: [
        { label: 'Users', icon: '👤', route: '/users', color: '#6366F1' },
        { label: 'Sessions', icon: '🔐', route: '/sessions', color: '#8B5CF6' },
        { label: 'Trash', icon: '🗑️', route: '/trash', color: '#EF4444' },
        { label: 'Purge Data', icon: '⚠️', route: '/purge', color: '#DC2626' },
      ]
    },
  ];

  return (
    <div
      className="hub-dashboard min-h-screen"
      style={{
        background: 'linear-gradient(135deg, #050a14 0%, #0a1628 50%, #1a1f36 100%)'
      }}
    >
      {/* Particle Background */}
      <ParticleBackground />

      <div className="relative z-10">
        {/* ═══════════════════════════════════════════════════════════
            AI Status Bar (Top)
            ═══════════════════════════════════════════════════════════ */}
        <div className="sticky top-0 z-20 backdrop-blur-xl bg-black/20 border-b border-white/10">
          <div className="px-4 py-3 flex items-center justify-between">
            <AIStatusIndicator score={healthScore} />

            {/* Refresh Button */}
            <button
              onClick={handleRefresh}
              disabled={pullRefreshing}
              className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-xl flex items-center justify-center active:scale-90 transition-transform"
            >
              <span
                className="text-xl"
                style={{ animation: pullRefreshing ? 'spin 1s linear infinite' : 'none' }}
              >
                🔄
              </span>
            </button>
          </div>
        </div>

        {/* ═══════════════════════════════════════════════════════════
            KPI Grid (2x3 mobile-first)
            ═══════════════════════════════════════════════════════════ */}
        <div className="px-4 py-4">
          <div className="grid grid-cols-2 gap-3">
            {/* Today's Revenue */}
            <div className="kpi-card active:scale-[0.98]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-2xl">💰</span>
                <span className="text-xs text-white/40">Today</span>
              </div>
              <div className="kpi-value" style={{
                background: 'linear-gradient(135deg, #FFD700, #FFA500)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text'
              }}>
                {loading ? '...' : formatCurrency(metrics.todayRevenue)}
              </div>
              <div className="kpi-label">Revenue</div>
            </div>

            {/* Gold Inventory */}
            <div className="kpi-card active:scale-[0.98]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-2xl">🏆</span>
                <span className="text-xs text-white/40">Total</span>
              </div>
              <div className="kpi-value" style={{
                background: 'linear-gradient(135deg, #FFD700, #FFA500)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text'
              }}>
                {loading ? '...' : formatWeight(metrics.goldInventory)}
              </div>
              <div className="kpi-label">Gold Inventory</div>
            </div>

            {/* Pending Orders */}
            <div className="kpi-card active:scale-[0.98]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-2xl">📦</span>
                {pendingCounts.orders > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-red-500/20 text-red-400 text-xs font-bold">
                    {pendingCounts.orders}
                  </span>
                )}
              </div>
              <div className="kpi-value" style={{
                background: 'linear-gradient(135deg, #3B82F6, #1D4ED8)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text'
              }}>
                {loading ? '...' : metrics.pendingOrders}
              </div>
              <div className="kpi-label">Pending Orders</div>
            </div>

            {/* Cash Flow */}
            <div className="kpi-card active:scale-[0.98]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-2xl">💵</span>
                <span className={`text-xs ${metrics.cashFlow >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                  {metrics.cashFlow >= 0 ? '↑' : '↓'}
                </span>
              </div>
              <div className="kpi-value" style={{
                background: metrics.cashFlow >= 0
                  ? 'linear-gradient(135deg, #10B981, #059669)'
                  : 'linear-gradient(135deg, #EF4444, #DC2626)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text'
              }}>
                {loading ? '...' : formatCurrency(Math.abs(metrics.cashFlow))}
              </div>
              <div className="kpi-label">Cash Flow</div>
            </div>

            {/* AI Insights */}
            <div className="kpi-card active:scale-[0.98]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-2xl">🤖</span>
                <span className="text-xs text-white/40">New</span>
              </div>
              <div className="kpi-value" style={{
                background: 'linear-gradient(135deg, #00D4FF, #0099FF)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text'
              }}>
                {loading ? '...' : metrics.aiInsights}
              </div>
              <div className="kpi-label">AI Insights</div>
            </div>

            {/* System Health */}
            <div className="kpi-card active:scale-[0.98]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-2xl">❤️</span>
                <span className={`text-xs ${
                  metrics.systemHealth >= 90 ? 'text-green-400' :
                  metrics.systemHealth >= 70 ? 'text-amber-400' :
                  'text-red-400'
                }`}>
                  {metrics.systemHealth >= 90 ? 'Good' : 'Check'}
                </span>
              </div>
              <div className="kpi-value" style={{
                background: metrics.systemHealth >= 90
                  ? 'linear-gradient(135deg, #10B981, #059669)'
                  : metrics.systemHealth >= 70
                  ? 'linear-gradient(135deg, #F59E0B, #D97706)'
                  : 'linear-gradient(135deg, #EF4444, #DC2626)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text'
              }}>
                {loading ? '...' : `${metrics.systemHealth}%`}
              </div>
              <div className="kpi-label">System Health</div>
            </div>
          </div>
        </div>

        {/* ═══════════════════════════════════════════════════════════
            Business Health Pulse
            ═══════════════════════════════════════════════════════════ */}
        <div className="px-4 py-4">
          <div className="glass-card flex items-center justify-between px-6 py-4">
            <div className="flex-1">
              <p className="text-white/60 text-xs uppercase tracking-wider mb-1">
                Business Health
              </p>
              <p className="text-white text-2xl font-bold">
                {healthScore >= 80 ? 'Excellent' : healthScore >= 60 ? 'Good' : 'Needs Attention'}
              </p>
              <p className="text-white/40 text-sm mt-1">
                All systems operational
              </p>
            </div>

            {/* Animated Pulse Ring */}
            <div className="health-pulse" style={{ color: healthScore >= 80 ? '#10B981' : healthScore >= 60 ? '#F59E0B' : '#EF4444' }}>
              <div className="text-3xl">❤️</div>
            </div>
          </div>
        </div>

        {/* ═══════════════════════════════════════════════════════════
            Primary Action — POS
            ═══════════════════════════════════════════════════════════ */}
        <div className="px-4 pt-4">
          <button
            onClick={() => navigate('/pos')}
            className="w-full py-4 rounded-2xl flex items-center justify-center gap-3 active:scale-[0.97] transition-transform"
            style={{
              background: 'linear-gradient(135deg, #10B981 0%, #059669 100%)',
              boxShadow: '0 4px 20px rgba(16, 185, 129, 0.3)'
            }}
          >
            <span className="text-2xl">🧾</span>
            <span className="text-white text-lg font-bold">New Invoice / POS</span>
          </button>
        </div>

        {/* ═══════════════════════════════════════════════════════════
            All Modules — Categorized
            ═══════════════════════════════════════════════════════════ */}
        {moduleCategories.map((cat, ci) => (
          <div key={ci} className="px-4 py-3">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-white text-sm font-bold">{cat.title}</h3>
                <p className="text-white/30 text-xs">{cat.description}</p>
              </div>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {cat.modules.map((mod, mi) => (
                <button
                  key={mi}
                  onClick={() => navigate(mod.route)}
                  className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-xl bg-white/5 backdrop-blur-xl border border-white/10 active:scale-90 transition-transform hover:bg-white/10"
                >
                  <span className="text-xl">{mod.icon}</span>
                  <span className="text-white text-[10px] font-medium text-center leading-tight">{mod.label}</span>
                </button>
              ))}
            </div>
          </div>
        ))}

        {/* ═══════════════════════════════════════════════════════════
            Quick Actions (Horizontal Scroll)
            ═══════════════════════════════════════════════════════════ */}
        <div className="px-4 py-4">
          <h2 className="text-white text-lg font-bold mb-4 flex items-center gap-2">
            <span>⚡</span>
            <span>Quick Actions</span>
          </h2>

          <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4 scrollbar-hide">
            {quickActions.map((action) => (
              <button
                key={action.id}
                onClick={() => navigate(action.route)}
                className="flex-shrink-0 w-20 h-20 rounded-2xl bg-white/5 backdrop-blur-xl border border-white/10 flex flex-col items-center justify-center gap-2 active:scale-90 transition-transform"
              >
                <span className="text-2xl">{action.icon}</span>
                <span className="text-white text-xs font-medium whitespace-nowrap">
                  {action.label}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* ═══════════════════════════════════════════════════════════
            Recent Activity Timeline
            ═══════════════════════════════════════════════════════════ */}
        <div className="px-4 py-4">
          <h2 className="text-white text-lg font-bold mb-4 flex items-center gap-2">
            <span>🔔</span>
            <span>Recent Activity</span>
          </h2>

          {loading ? (
            <div className="glass-card p-6 text-center text-white/60">
              Loading activity...
            </div>
          ) : recentActivity.length === 0 ? (
            <div className="glass-card p-6 text-center text-white/60">
              <p className="text-3xl mb-2">🎉</p>
              <p>No recent activity</p>
            </div>
          ) : (
            <div className="glass-card p-4">
              <div className="activity-timeline">
                {recentActivity.slice(0, 5).map((activity, index) => (
                  <div key={index} className="activity-item pb-4 last:pb-0">
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <p className="text-white text-sm font-medium">
                          {activity.description || activity.type}
                        </p>
                        <p className="text-white/40 text-xs mt-1">
                          {new Date(activity.timestamp || Date.now()).toLocaleString('en-IN', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </p>
                      </div>
                      {activity.hub && (
                        <span className="text-xs px-2 py-1 rounded-full bg-white/10 text-white/60">
                          {activity.hub}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* View All Activity Button */}
              {recentActivity.length > 0 && (
                <button
                  onClick={() => navigate('/analytics/activity')}
                  className="w-full mt-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-white/60 hover:text-white text-sm font-medium transition-colors"
                >
                  View All Activity →
                </button>
              )}
            </div>
          )}
        </div>

        {/* ═══════════════════════════════════════════════════════════
          Footer
          ═══════════════════════════════════════════════════════════ */}
        <div className="px-4 py-8 text-center">
          <p className="text-white/30 text-xs">
            Navrang Jewellers ERP • 2026 Edition
          </p>
        </div>
      </div>
    </div>
  );
};

export default HomeDashboard;
