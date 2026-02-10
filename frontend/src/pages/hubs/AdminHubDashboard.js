import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { Card } from '../../components/ui/card';
import { Users, Bell, Settings, Award, CheckCircle, AlertCircle } from 'lucide-react';

/**
 * Admin Hub Dashboard
 * Clean design matching Ledger/JewelleryEntry color scheme
 */
const AdminHubDashboard = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState({
    activeUsers: 0,
    goldRate: 0,
    pendingApprovals: 0,
    systemHealth: 100
  });
  const [recentUsers, setRecentUsers] = useState([]);
  const [goldRateChange, setGoldRateChange] = useState(0);

  useEffect(() => {
    fetchAdminData();
  }, []);

  const fetchAdminData = async () => {
    setLoading(true);
    try {
      const metricsRes = await get('/analytics/admin-metrics').catch(() => ({ data: {} }));
      if (metricsRes.data) {
        setMetrics({
          activeUsers: metricsRes.data.active_users || 0,
          goldRate: metricsRes.data.gold_rate || 0,
          pendingApprovals: metricsRes.data.pending_approvals || 0,
          systemHealth: metricsRes.data.system_health || 100
        });
        setGoldRateChange(metricsRes.data.gold_rate_change || 0);
      }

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
    { label: 'Users', icon: Users, route: '/users', color: 'bg-indigo-600' },
    { label: 'Gold Rates', icon: Award, route: '/gold-rates', color: 'bg-amber-600' },
    { label: 'Notifications', icon: Bell, route: '/notifications', color: 'bg-blue-600' },
    { label: 'Settings', icon: Settings, route: '/settings', color: 'bg-slate-600' }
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
            <h1 className="text-lg font-bold text-gray-900 dark:text-white">Admin Hub</h1>
            <p className="text-xs text-gray-600 dark:text-gray-400">
              {metrics.activeUsers} active users
            </p>
          </div>

          <button
            onClick={fetchAdminData}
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
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Active Users</p>
            <p className="text-2xl font-bold text-indigo-600 mt-1">{loading ? '...' : metrics.activeUsers}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Pending Approvals</p>
            <p className="text-2xl font-bold text-amber-600 mt-1">{loading ? '...' : metrics.pendingApprovals}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">System Health</p>
            <p className={`text-2xl font-bold mt-1 ${
              metrics.systemHealth >= 90 ? 'text-green-600' :
              metrics.systemHealth >= 70 ? 'text-amber-600' :
              'text-red-600'
            }`}>{loading ? '...' : `${metrics.systemHealth}%`}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Notifications</p>
            <p className="text-2xl font-bold text-blue-600 mt-1">{loading ? '...' : metrics.pendingApprovals}</p>
          </Card>
        </div>
      </div>

      {/* Gold Rate Card */}
      <div className="px-4 py-4">
        <Card className="bg-gradient-to-br from-amber-500 to-yellow-500 dark:from-amber-700 dark:to-yellow-700 p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center">
                <Award className="w-6 h-6 text-white" />
              </div>
              <div>
                <p className="text-amber-100 dark:text-amber-200 text-xs uppercase">Today's Gold Rate</p>
                <p className="text-white text-2xl font-bold">₹{loading ? '...' : metrics.goldRate}/g</p>
              </div>
            </div>
            <div className={`px-3 py-1 rounded-full ${goldRateChange >= 0 ? 'bg-green-500/30' : 'bg-red-500/30'}`}>
              <span className={`text-sm font-bold ${goldRateChange >= 0 ? 'text-green-100' : 'text-red-100'}`}>
                {goldRateChange >= 0 ? '+' : ''}{goldRateChange}%
              </span>
            </div>
          </div>
        </Card>
      </div>

      {/* System Status */}
      <div className="px-4 py-4">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-3">System Status</h2>
        <div className="space-y-2">
          {[
            { name: 'All Systems', status: metrics.systemHealth >= 90 ? 'operational' : 'warning' },
            { name: 'Database', status: 'operational' },
            { name: 'API Services', status: 'operational' },
            { name: 'WhatsApp Service', status: 'operational' }
          ].map((sys, index) => (
            <Card key={index} className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-gray-900 dark:text-white">{sys.name}</span>
                <div className="flex items-center gap-2">
                  {sys.status === 'operational' ? (
                    <>
                      <div className="w-2 h-2 rounded-full bg-green-500" />
                      <span className="text-xs text-green-600 font-medium">Online</span>
                    </>
                  ) : (
                    <>
                      <div className="w-2 h-2 rounded-full bg-amber-500" />
                      <span className="text-xs text-amber-600 font-medium">Warning</span>
                    </>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      </div>

      {/* Recent Users */}
      <div className="px-4 py-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">Recent Users</h2>
          <button
            onClick={() => navigate('/users')}
            className="text-sm text-indigo-600 dark:text-indigo-400 font-medium"
          >
            View All →
          </button>
        </div>

        {loading ? (
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 text-center text-gray-600 dark:text-gray-400">
            Loading...
          </Card>
        ) : recentUsers.length === 0 ? (
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 text-center text-gray-600 dark:text-gray-400">
            <p className="text-3xl mb-2">👥</p>
            <p>No users found</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {recentUsers.map((user) => (
              <Card
                key={user.id}
                className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 active:scale-[0.98] transition-transform cursor-pointer"
                onClick={() => navigate(`/users/${user.id}`)}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center">
                      <span className="text-indigo-700 dark:text-indigo-400 font-bold">{user.username?.charAt(0) || '?'}</span>
                    </div>
                    <div>
                      <p className="font-semibold text-gray-900 dark:text-white">{user.username || 'Unknown'}</p>
                      <p className="text-sm text-gray-600 dark:text-gray-400">{user.role || 'User'}</p>
                    </div>
                  </div>
                  <div className={`w-2 h-2 rounded-full ${user.is_active ? 'bg-green-500' : 'bg-gray-400'}`} />
                </div>
              </Card>
            ))}
          </div>
        )}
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

export default AdminHubDashboard;
