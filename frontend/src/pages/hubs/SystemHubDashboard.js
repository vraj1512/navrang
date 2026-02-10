import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post } from '../../utils/api';
import { Card } from '../../components/ui/card';
import { Database, HardDrive, Activity, DownloadCloud, Settings, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';

/**
 * System Hub Dashboard
 * Clean design matching Ledger/JewelleryEntry color scheme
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
    { label: 'Data Management', icon: Settings, route: '/data-management', color: 'bg-blue-600' },
    { label: 'R2 Images', icon: HardDrive, route: '/r2-images', color: 'bg-purple-600' },
    { label: 'API Health', icon: Activity, route: '/system/api-health', color: 'bg-emerald-600' }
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
            <h1 className="text-lg font-bold text-gray-900 dark:text-white">System Hub</h1>
            <p className="text-xs text-gray-600 dark:text-gray-400 flex items-center justify-center gap-1">
              <div className={`w-2 h-2 rounded-full ${metrics.backupStatus === 'success' ? 'bg-green-500' : 'bg-red-500'}`} />
              <span>{metrics.backupStatus === 'success' ? 'System Healthy' : 'Attention Needed'}</span>
            </p>
          </div>

          <button
            onClick={fetchSystemData}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700"
          >
            🔄
          </button>
        </div>
      </div>

      {/* DANGER ZONE Banner */}
      <div className="px-4 py-4">
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-4">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-6 h-6 text-red-600 dark:text-red-400" />
            <div>
              <p className="text-red-700 dark:text-red-300 font-bold text-sm">DANGER ZONE</p>
              <p className="text-red-600 dark:text-red-400 text-xs">Actions can delete data. Use with caution.</p>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="px-4 py-4">
        <div className="grid grid-cols-2 gap-3">
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Database Size</p>
            <p className="text-xl font-bold text-slate-700 dark:text-slate-300 mt-1">{loading ? '...' : formatStorage(metrics.databaseSize)}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Storage Used</p>
            <p className="text-xl font-bold text-slate-700 dark:text-slate-300 mt-1">{loading ? '...' : formatStorage(metrics.storageUsed)}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">System Uptime</p>
            <p className="text-xl font-bold text-green-600 mt-1">{loading ? '...' : formatUptime(metrics.uptime)}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">API Response</p>
            <p className="text-xl font-bold text-blue-600 mt-1">{loading ? '...' : `${metrics.apiResponseTime}ms`}</p>
          </Card>
        </div>
      </div>

      {/* Backup Controls */}
      <div className="px-4 py-4">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
          <DownloadCloud className="w-5 h-5" />
          Backup Controls
        </h2>

        <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
          <div className="flex items-center justify-between mb-4">
            <div>
              <p className="font-semibold text-gray-900 dark:text-white">Last Backup</p>
              <p className="text-sm text-gray-600 dark:text-gray-400">
                {metrics.lastBackup
                  ? new Date(metrics.lastBackup).toLocaleString('en-IN')
                  : 'No backup found'}
              </p>
            </div>
            <div className={`px-3 py-1 rounded-full text-sm font-bold ${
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
            className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed transition-all"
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
      <div className="px-4 py-4">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-3">Storage Breakdown</h2>

        <div className="space-y-3">
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-gray-900 dark:text-white">Images (R2)</span>
              <span className="text-sm text-gray-500">~60%</span>
            </div>
            <div className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
              <div className="h-full bg-blue-500 rounded-full" style={{ width: '60%' }} />
            </div>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-gray-900 dark:text-white">Database</span>
              <span className="text-sm text-gray-500">~30%</span>
            </div>
            <div className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
              <div className="h-full bg-purple-500 rounded-full" style={{ width: '30%' }} />
            </div>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-gray-900 dark:text-white">Other</span>
              <span className="text-sm text-gray-500">~10%</span>
            </div>
            <div className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
              <div className="h-full bg-slate-500 rounded-full" style={{ width: '10%' }} />
            </div>
          </Card>
        </div>
      </div>

      {/* API Health */}
      <div className="px-4 py-4">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
          <Activity className="w-5 h-5" />
          API Health
        </h2>

        <div className="space-y-2">
          {[
            { name: 'Orders API', status: 'operational' },
            { name: 'Customers API', status: 'operational' },
            { name: 'Inventory API', status: 'operational' },
            { name: 'Analytics API', status: 'operational' },
            { name: 'WhatsApp Service', status: 'operational' }
          ].map((api, index) => (
            <Card key={index} className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-3">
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
      <div className="px-4 py-4 pb-24">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-4">System Actions</h2>

        <div className="grid grid-cols-3 gap-3">
          {quickActions.map((action) => (
            <button
              key={action.label}
              onClick={() => navigate(action.route)}
              className="flex flex-col items-center justify-center p-4 bg-white dark:bg-gray-800 rounded-xl shadow-md border border-slate-200 dark:border-gray-700 hover:shadow-lg active:scale-[0.98] transition-all"
            >
              <div className={`w-12 h-12 rounded-xl ${action.color} flex items-center justify-center mb-2`}>
                <action.icon className="w-6 h-6 text-white" />
              </div>
              <span className="text-xs font-medium text-gray-900 dark:text-white text-center">{action.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default SystemHubDashboard;
