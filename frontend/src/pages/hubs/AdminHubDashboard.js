import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { Card } from '../../components/ui/card';
import { Users, Bell, Settings, Award, Shield } from 'lucide-react';

/**
 * Admin Hub Dashboard
 * Fully responsive - mobile (99%) and desktop/web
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

      const usersRes = await get('/users?page_size=10').catch(() => ({ data: { items: [] } }));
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
    { label: 'Users', icon: Users, route: '/users', color: 'bg-indigo-600', desc: 'Manage users' },
    { label: 'Gold Rates', icon: Award, route: '/gold-rates', color: 'bg-amber-600', desc: 'Set rates' },
    { label: 'Notifications', icon: Bell, route: '/notifications', color: 'bg-blue-600', desc: 'Approvals' },
    { label: 'Settings', icon: Settings, route: '/settings', color: 'bg-slate-600', desc: 'App settings' }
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
                <Shield className="w-6 h-6 sm:w-7 sm:h-7 text-indigo-600" />
                Admin Hub
              </h1>
              <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 mt-1">
                {metrics.activeUsers} active users
              </p>
            </div>

            <button
              onClick={fetchAdminData}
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
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Active Users</p>
            <p className="text-2xl sm:text-3xl font-bold text-indigo-600 mt-2">{loading ? '...' : metrics.activeUsers}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Pending Approvals</p>
            <p className="text-2xl sm:text-3xl font-bold text-amber-600 mt-2">{loading ? '...' : metrics.pendingApprovals}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">System Health</p>
            <p className={`text-2xl sm:text-3xl font-bold mt-2 ${
              metrics.systemHealth >= 90 ? 'text-green-600' :
              metrics.systemHealth >= 70 ? 'text-amber-600' :
              'text-red-600'
            }`}>{loading ? '...' : `${metrics.systemHealth}%`}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Notifications</p>
            <p className="text-2xl sm:text-3xl font-bold text-blue-600 mt-2">{loading ? '...' : metrics.pendingApprovals}</p>
          </Card>
        </div>

        {/* Gold Rate Card */}
        <div className="mb-6">
          <Card className="bg-gradient-to-br from-amber-500 to-yellow-500 dark:from-amber-700 dark:to-yellow-700 p-4 sm:p-6">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 sm:gap-4">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-white/20 flex items-center justify-center flex-shrink-0">
                  <Award className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
                </div>
                <div>
                  <p className="text-amber-100 dark:text-amber-200 text-xs sm:text-sm uppercase">Today's Gold Rate</p>
                  <p className="text-white text-2xl sm:text-3xl font-bold">₹{loading ? '...' : metrics.goldRate}/g</p>
                </div>
              </div>
              <div className={`px-3 py-1 sm:px-4 sm:py-2 rounded-full ${goldRateChange >= 0 ? 'bg-green-500/30' : 'bg-red-500/30'} flex-shrink-0`}>
                <span className={`text-sm sm:text-base font-bold ${goldRateChange >= 0 ? 'text-green-100' : 'text-red-100'}`}>
                  {goldRateChange >= 0 ? '+' : ''}{goldRateChange}%
                </span>
              </div>
            </div>
          </Card>
        </div>

        {/* System Status */}
        <div className="mb-6">
          <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white mb-4">System Status</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { name: 'All Systems', status: metrics.systemHealth >= 90 ? 'operational' : 'warning' },
              { name: 'Database', status: 'operational' },
              { name: 'API Services', status: 'operational' },
              { name: 'WhatsApp Service', status: 'operational' }
            ].map((sys, index) => (
              <Card key={index} className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-3 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm text-gray-900 dark:text-white truncate">{sys.name}</span>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <div className={`w-2 h-2 rounded-full ${sys.status === 'operational' ? 'bg-green-500' : 'bg-amber-500'}`} />
                    <span className={`text-xs font-medium ${sys.status === 'operational' ? 'text-green-600' : 'text-amber-600'}`}>
                      {sys.status === 'operational' ? 'Online' : 'Warning'}
                    </span>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>

        {/* Recent Users */}
        <div className="mb-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Users className="w-5 h-5" />
              Recent Users
            </h2>
            <button
              onClick={() => navigate('/users')}
              className="text-sm text-indigo-600 dark:text-indigo-400 font-medium hover:underline"
            >
              View All →
            </button>
          </div>

          {loading ? (
            <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 sm:p-8 text-center text-gray-600 dark:text-gray-400">
              Loading...
            </Card>
          ) : recentUsers.length === 0 ? (
            <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 sm:p-8 text-center text-gray-600 dark:text-gray-400">
              <p className="text-3xl sm:text-4xl mb-2">👥</p>
              <p className="text-sm sm:text-base">No users found</p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {recentUsers.map((user) => (
                <Card
                  key={user.id}
                  className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 hover:shadow-lg transition-all cursor-pointer group"
                  onClick={() => navigate(`/users/${user.id}`)}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                      <span className="text-indigo-700 dark:text-indigo-400 font-bold text-sm sm:text-base">{user.username?.charAt(0) || '?'}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-gray-900 dark:text-white text-sm sm:text-base truncate">{user.username || 'Unknown'}</p>
                      <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 truncate">{user.role || 'User'}</p>
                    </div>
                    <div className={`w-2 h-2 rounded-full flex-shrink-0 ${user.is_active ? 'bg-green-500' : 'bg-gray-400'}`} />
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>

        {/* Quick Actions */}
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
            <Settings className="w-5 h-5" />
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

export default AdminHubDashboard;
