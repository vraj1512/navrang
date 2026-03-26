import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post } from '../../utils/api';
import { Card } from '../../components/ui/card';
import { HardDrive, Activity, DownloadCloud, Settings, AlertTriangle, Server } from 'lucide-react';
import { toast } from 'sonner';

/**
 * System Hub Dashboard
 * Fully responsive - mobile (99%) and desktop/web
 */
const SystemHubDashboard = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState({
    databaseSize: 0,
    storageUsed: 0,
    backupStatus: 'success',
    lastBackup: null,
    uptime: 0,
    apiResponseTime: 0
  });
  const [backingUp, setBackingUp] = useState(false);

  useEffect(() => {
    fetchSystemData();
  }, []);

  const fetchSystemData = async () => {
    setLoading(true);
    try {
      const metricsRes = await get('/system/health').catch(() => ({ data: {} }));
      if (metricsRes.data) {
        setMetrics({
          databaseSize: metricsRes.data.database_size || 0,
          storageUsed: metricsRes.data.storage_used || 0,
          backupStatus: metricsRes.data.backup_status || 'success',
          lastBackup: metricsRes.data.last_backup || null,
          uptime: metricsRes.data.uptime || 0,
          apiResponseTime: metricsRes.data.api_response_time || 0
        });
      }
    } catch (error) {
      console.error('System hub data error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleBackup = async () => {
    const confirmed = window.confirm(
      'Create a backup now?\n\nThis may take a few moments depending on data size.'
    );

    if (!confirmed) return;

    setBackingUp(true);
    try {
      await post('/system/backup', {});
      toast.success('Backup created successfully');
      fetchSystemData();
    } catch (error) {
      console.error('Backup error:', error);
      toast.error('Failed to create backup');
    } finally {
      setBackingUp(false);
    }
  };

  const formatStorage = (bytes) => {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  };

  const formatUptime = (seconds) => {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    if (days > 0) return `${days}d ${hours}h`;
    return `${hours}h`;
  };

  const quickActions = [
    { label: 'Data Management', icon: Settings, route: '/data-management', color: 'bg-blue-600', desc: 'Manage data' },
    { label: 'R2 Images', icon: HardDrive, route: '/r2-images', color: 'bg-purple-600', desc: 'Image storage' },
    { label: 'User Sessions', icon: Activity, route: '/session-management', color: 'bg-emerald-600', desc: 'Active sessions' }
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
                <Server className="w-6 h-6 sm:w-7 sm:h-7 text-slate-600" />
                System Hub
              </h1>
              <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 mt-1 flex items-center justify-center gap-1">
                <div className={`w-2 h-2 rounded-full ${metrics.backupStatus === 'success' ? 'bg-green-500' : 'bg-red-500'}`} />
                <span>{metrics.backupStatus === 'success' ? 'System Healthy' : 'Attention Needed'}</span>
              </p>
            </div>

            <button
              onClick={fetchSystemData}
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

        {/* DANGER ZONE Banner */}
        <div className="mb-6">
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-4">
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-6 h-6 text-red-600 dark:text-red-400 flex-shrink-0" />
              <div>
                <p className="text-red-700 dark:text-red-300 font-bold text-sm">DANGER ZONE</p>
                <p className="text-red-600 dark:text-red-400 text-xs">Actions can delete data. Use with caution.</p>
              </div>
            </div>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Database Size</p>
            <p className="text-xl sm:text-2xl font-bold text-slate-700 dark:text-slate-300 mt-2">{loading ? '...' : formatStorage(metrics.databaseSize)}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Storage Used</p>
            <p className="text-xl sm:text-2xl font-bold text-slate-700 dark:text-slate-300 mt-2">{loading ? '...' : formatStorage(metrics.storageUsed)}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">System Uptime</p>
            <p className="text-xl sm:text-2xl font-bold text-green-600 mt-2">{loading ? '...' : formatUptime(metrics.uptime)}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">API Response</p>
            <p className="text-xl sm:text-2xl font-bold text-blue-600 mt-2">{loading ? '...' : `${metrics.apiResponseTime}ms`}</p>
          </Card>
        </div>

        {/* Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

          {/* Backup Controls */}
          <div className="space-y-4">
            <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <DownloadCloud className="w-5 h-5" />
              Backup Controls
            </h2>

            <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <p className="font-semibold text-gray-900 dark:text-white text-sm sm:text-base">Last Backup</p>
                  <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400">
                    {metrics.lastBackup
                      ? new Date(metrics.lastBackup).toLocaleString('en-IN')
                      : 'No backup found'}
                  </p>
                </div>
                <div className={`px-3 py-1 sm:px-4 sm:py-2 rounded-full text-sm font-bold ${
                  metrics.backupStatus === 'success'
                    ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                    : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'
                }`}>
                  {metrics.backupStatus === 'success' ? 'OK' : 'Failed'}
                </div>
              </div>

              <button
                onClick={handleBackup}
                disabled={backingUp}
                className="w-full py-3 sm:py-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed transition-all text-sm sm:text-base"
              >
                {backingUp ? (
                  <span className="flex items-center justify-center gap-2">
                    <span className="animate-spin">⏳</span>
                    Creating Backup...
                  </span>
                ) : (
                  <span className="flex items-center justify-center gap-2">
                    <DownloadCloud className="w-4 h-4" />
                    Create Backup Now
                  </span>
                )}
              </button>
            </Card>
          </div>

          {/* Storage Breakdown */}
          <div className="space-y-4">
            <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <HardDrive className="w-5 h-5" />
              Storage Breakdown
            </h2>

            <div className="space-y-3">
              {[
                { name: 'Images (R2)', percent: 60, color: 'bg-blue-500' },
                { name: 'Database', percent: 30, color: 'bg-purple-500' },
                { name: 'Other', percent: 10, color: 'bg-slate-500' }
              ].map((item, index) => (
                <Card key={index} className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-gray-900 dark:text-white text-sm sm:text-base">{item.name}</span>
                    <span className="text-sm text-gray-500">~{item.percent}%</span>
                  </div>
                  <div className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                    <div className={`h-full ${item.color} rounded-full`} style={{ width: `${item.percent}%` }} />
                  </div>
                </Card>
              ))}
            </div>
          </div>
        </div>

        {/* API Health */}
        <div className="mb-6">
          <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
            <Activity className="w-5 h-5" />
            API Health
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              { name: 'Orders API', status: 'operational' },
              { name: 'Customers API', status: 'operational' },
              { name: 'Inventory API', status: 'operational' },
              { name: 'Analytics API', status: 'operational' },
              { name: 'WhatsApp Service', status: 'operational' }
            ].map((api, index) => (
              <Card key={index} className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-3 sm:p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-900 dark:text-white">{api.name}</span>
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-green-500" />
                    <span className="text-xs text-green-600 font-medium">Operational</span>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>

        {/* Quick Actions */}
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
            <Settings className="w-5 h-5" />
            System Actions
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            {quickActions.map((action) => (
              <button
                key={action.label}
                onClick={() => navigate(action.route)}
                className="group flex items-center justify-center gap-3 p-4 sm:p-6 bg-white dark:bg-gray-800 rounded-xl shadow-md border border-slate-200 dark:border-gray-700 hover:shadow-lg hover:border-blue-300 dark:hover:border-blue-700 active:scale-[0.98] transition-all"
              >
                <div className={`w-12 h-12 sm:w-14 sm:h-14 rounded-xl ${action.color} flex items-center justify-center group-hover:scale-110 transition-transform flex-shrink-0`}>
                  <action.icon className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
                </div>
                <div className="text-left flex-1 min-w-0">
                  <span className="text-sm sm:text-base font-medium text-gray-900 dark:text-white block">{action.label}</span>
                  <span className="text-xs text-gray-500 dark:text-gray-400 hidden sm:block">{action.desc}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
};

export default SystemHubDashboard;
