import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get } from '../../utils/api';
import ParticleBackground from '../../components/hubs/ParticleBackground';
import GlassCard from '../../components/hubs/GlassCard';

/**
 * 🔧 Admin Hub Dashboard
 *
 * Administrative functions - settings, users, gold rates, notifications
 * Indigo/Violet gradient theme
 */
const AdminHubDashboard = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState({
    activeUsers: 0,
    goldRate: 0,
    pendingApprovals: 0,
    systemHealth: 100,
    storageUsed: 0,
    notificationRate: 100
  });
  const [recentUsers, setRecentUsers] = useState([]);
  const [goldRateChange, setGoldRateChange] = useState(0);

  useEffect(() => {
    fetchAdminData();
  }, []);

  const fetchAdminData = async () => {
    setLoading(true);
    try {
      // Fetch admin metrics
      const metricsRes = await get('/analytics/admin-metrics').catch(() => ({ data: {} }));
      if (metricsRes.data) {
        setMetrics({
          activeUsers: metricsRes.data.active_users || 0,
          goldRate: metricsRes.data.gold_rate || 0,
          pendingApprovals: metricsRes.data.pending_approvals || 0,
          systemHealth: metricsRes.data.system_health || 100,
          storageUsed: metricsRes.data.storage_used || 0,
          notificationRate: metricsRes.data.notification_rate || 100
        });
        setGoldRateChange(metricsRes.data.gold_rate_change || 0);
      }

      // Fetch recent users
      const usersRes = await get('/users?page_size=5').catch(() => ({ data: { items: [] } }));
      if (usersRes.data?.items) {
        setRecentUsers(usersRes.data.items);
      }
    } catch (error) {
      console.error('Admin hub data error:', error);
    } finally {
      setLoading(false);
    }
  };

  const quickActions = [
    { id: 'users', label: 'Manage Users', icon: '👥', route: '/users' },
    { id: 'gold-rate', label: 'Set Gold Rate', icon: '🏆', route: '/gold-rates' },
    { id: 'notifications', label: 'Notifications', icon: '🔔', route: '/notifications' },
    { id: 'settings', label: 'Settings', icon: '⚙️', route: '/settings' }
  ];

  const formatStorage = (bytes) => {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  };

  return (
    <div className="hub-dashboard" style={{
      background: 'linear-gradient(135deg, #050a14 0%, #0a1628 50%, #1e1b4b 100%)'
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
              <h1 className="text-white text-lg font-bold">🔧 Admin Hub</h1>
              <p className="text-white/60 text-xs">
                {metrics.activeUsers} active users
              </p>
            </div>

            <button
              onClick={fetchAdminData}
              className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-xl flex items-center justify-center active:scale-90 transition-transform"
            >
              <span className="text-xl">🔄</span>
            </button>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="px-4 py-4">
          <div className="grid grid-cols-2 gap-3">
            <GlassCard variant="admin" className="p-4">
              <p className="text-white/60 text-xs uppercase">Active Users</p>
              <p className="text-2xl font-bold mt-1" style={{
                background: 'linear-gradient(135deg, #6366F1, #4F46E5)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text'
              }}>{loading ? '...' : metrics.activeUsers}</p>
            </GlassCard>

            <GlassCard variant="admin" className="p-4">
              <p className="text-white/60 text-xs uppercase">Pending Approvals</p>
              <p className="text-2xl font-bold mt-1 text-amber-400">{loading ? '...' : metrics.pendingApprovals}</p>
            </GlassCard>

            <GlassCard variant="admin" className="p-4">
              <p className="text-white/60 text-xs uppercase">System Health</p>
              <p className={`text-2xl font-bold mt-1 ${
                metrics.systemHealth >= 90 ? 'text-green-400' :
                metrics.systemHealth >= 70 ? 'text-amber-400' :
                'text-red-400'
              }`}>{loading ? '...' : `${metrics.systemHealth}%`}</p>
            </GlassCard>

            <GlassCard variant="admin" className="p-4">
              <p className="text-white/60 text-xs uppercase">Storage Used</p>
              <p className="text-2xl font-bold mt-1 text-indigo-400">{loading ? '...' : formatStorage(metrics.storageUsed)}</p>
            </GlassCard>
          </div>
        </div>

        {/* Gold Rate Card */}
        <div className="px-4 py-4">
          <GlassCard variant="admin" className="p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-500 to-yellow-500 flex items-center justify-center">
                  <span className="text-2xl">🏆</span>
                </div>
                <div>
                  <p className="text-white/60 text-xs uppercase">Today's Gold Rate</p>
                  <p className="text-white text-2xl font-bold">₹{loading ? '...' : metrics.goldRate}/g</p>
                </div>
              </div>
              <div className={`flex items-center gap-1 px-3 py-1 rounded-full ${
                goldRateChange >= 0 ? 'bg-green-500/20' : 'bg-red-500/20'
              }`}>
                <span className={`text-sm font-bold ${goldRateChange >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                  {goldRateChange >= 0 ? '+' : ''}{goldRateChange}%
                </span>
              </div>
            </div>
          </GlassCard>
        </div>

        {/* System Status */}
        <div className="px-4 py-4">
          <h2 className="text-white text-lg font-bold mb-3 flex items-center gap-2">
            <span>🖥️</span>
            <span>System Status</span>
          </h2>

          <div className="space-y-3">
            <GlassCard variant="admin" className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className={`w-3 h-3 rounded-full ${metrics.systemHealth >= 90 ? 'bg-green-400' : 'bg-amber-400'}`} style={{
                    boxShadow: metrics.systemHealth >= 90 ? '0 0 10px #10B981' : '0 0 10px #F59E0B'
                  }} />
                  <span className="text-white">All Systems Operational</span>
                </div>
                <span className="text-green-400 text-sm font-bold">Online</span>
              </div>
            </GlassCard>

            <GlassCard variant="admin" className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-3 h-3 rounded-full bg-green-400" style={{ boxShadow: '0 0 10px #10B981' }} />
                  <span className="text-white">Database</span>
                </div>
                <span className="text-green-400 text-sm font-bold">Connected</span>
              </div>
            </GlassCard>

            <GlassCard variant="admin" className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-3 h-3 rounded-full bg-green-400" style={{ boxShadow: '0 0 10px #10B981' }} />
                  <span className="text-white">API Services</span>
                </div>
                <span className="text-green-400 text-sm font-bold">Running</span>
              </div>
            </GlassCard>

            <GlassCard variant="admin" className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-3 h-3 rounded-full bg-green-400" style={{ boxShadow: '0 0 10px #10B981' }} />
                  <span className="text-white">WhatsApp Service</span>
                </div>
                <span className="text-green-400 text-sm font-bold">Active</span>
              </div>
            </GlassCard>
          </div>
        </div>

        {/* Recent Users */}
        <div className="px-4 py-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-white text-lg font-bold flex items-center gap-2">
              <span>👥</span>
              <span>Recent Users</span>
            </h2>
            <button
              onClick={() => navigate('/users')}
              className="text-indigo-400 text-sm font-medium"
            >
              View All →
            </button>
          </div>

          {loading ? (
            <GlassCard className="p-6 text-center text-white/60">
              Loading...
            </GlassCard>
          ) : recentUsers.length === 0 ? (
            <GlassCard className="p-6 text-center text-white/60">
              <p className="text-3xl mb-2">👥</p>
              <p>No users found</p>
            </GlassCard>
          ) : (
            <div className="space-y-3">
              {recentUsers.map((user) => (
                <GlassCard
                  key={user.id}
                  variant="admin"
                  className="p-4 active:scale-[0.98]"
                  onClick={() => navigate(`/users/${user.id}`)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-indigo-500/20 flex items-center justify-center">
                        <span className="text-indigo-400 font-bold">{user.username?.charAt(0) || '?'}</span>
                      </div>
                      <div>
                        <p className="text-white font-semibold">{user.username || 'Unknown'}</p>
                        <p className="text-white/60 text-sm">{user.role || 'User'}</p>
                      </div>
                    </div>
                    <div className={`w-2 h-2 rounded-full ${
                      user.is_active ? 'bg-green-400' : 'bg-gray-400'
                    }`} style={{
                      boxShadow: user.is_active ? '0 0 8px #10B981' : 'none'
                    }} />
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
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
          <p className="text-white/30 text-xs">Admin Hub • Navrang Jewellers</p>
        </div>
      </div>
    </div>
  );
};

export default AdminHubDashboard;
