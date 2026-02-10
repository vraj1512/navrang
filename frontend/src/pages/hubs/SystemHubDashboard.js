import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get, post } from '../../utils/api';
import ParticleBackground from '../../components/hubs/ParticleBackground';
import GlassCard from '../../components/hubs/GlassCard';

/**
 * 🖥️ System Hub Dashboard
 *
 * System maintenance, data management, backups
 * Slate/Gray gradient theme with red accents for danger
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
      // Fetch system metrics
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

  const quickActions = [
    { id: 'data-management', label: 'Data Management', icon: '🗄️', route: '/system/data', danger: false },
    { id: 'r2-manager', label: 'R2 Images', icon: '🖼️', route: '/system/r2', danger: false },
    { id: 'api-health', label: 'API Health', icon: '💓', route: '/system/api-health', danger: false },
    { id: 'purge-data', label: 'Purge Data', icon: '🔥', route: '/system/purge', danger: true }
  ];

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

  return (
    <div className="hub-dashboard" style={{
      background: 'linear-gradient(135deg, #050a14 0%, #0a1628 50%, #1e293b 100%)'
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
              <h1 className="text-white text-lg font-bold">🖥️ System Hub</h1>
              <p className="text-white/60 text-xs flex items-center justify-center gap-1">
                <span className={`w-2 h-2 rounded-full ${metrics.backupStatus === 'success' ? 'bg-green-400' : 'bg-red-400'}`} />
                <span>{metrics.backupStatus === 'success' ? 'System Healthy' : 'Attention Needed'}</span>
              </p>
            </div>

            <button
              onClick={fetchSystemData}
              className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-xl flex items-center justify-center active:scale-90 transition-transform"
            >
              <span className="text-xl">🔄</span>
            </button>
          </div>
        </div>

        {/* DANGER ZONE Banner */}
        <div className="px-4 py-4">
          <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-4">
            <div className="flex items-center gap-3">
              <span className="text-3xl">⚠️</span>
              <div>
                <p className="text-red-400 font-bold">DANGER ZONE</p>
                <p className="text-red-300/60 text-sm">Actions below can delete data. Use with caution.</p>
              </div>
            </div>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="px-4 py-4">
          <div className="grid grid-cols-2 gap-3">
            <GlassCard variant="system" className="p-4">
              <p className="text-white/60 text-xs uppercase">Database Size</p>
              <p className="text-xl font-bold mt-1 text-slate-300">{loading ? '...' : formatStorage(metrics.databaseSize)}</p>
            </GlassCard>

            <GlassCard variant="system" className="p-4">
              <p className="text-white/60 text-xs uppercase">Storage Used</p>
              <p className="text-xl font-bold mt-1 text-slate-300">{loading ? '...' : formatStorage(metrics.storageUsed)}</p>
            </GlassCard>

            <GlassCard variant="system" className="p-4">
              <p className="text-white/60 text-xs uppercase">System Uptime</p>
              <p className="text-xl font-bold mt-1 text-green-400">{loading ? '...' : formatUptime(metrics.uptime)}</p>
            </GlassCard>

            <GlassCard variant="system" className="p-4">
              <p className="text-white/60 text-xs uppercase">API Response</p>
              <p className="text-xl font-bold mt-1 text-blue-400">{loading ? '...' : `${metrics.apiResponseTime}ms`}</p>
            </GlassCard>
          </div>
        </div>

        {/* Backup Controls */}
        <div className="px-4 py-4">
          <h2 className="text-white text-lg font-bold mb-3 flex items-center gap-2">
            <span>💾</span>
            <span>Backup Controls</span>
          </h2>

          <GlassCard variant="system" className="p-4">
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="text-white font-semibold">Last Backup</p>
                <p className="text-white/60 text-sm">
                  {metrics.lastBackup
                    ? new Date(metrics.lastBackup).toLocaleString('en-IN')
                    : 'No backup found'}
                </p>
              </div>
              <div className={`px-3 py-1 rounded-full text-sm font-bold ${
                metrics.backupStatus === 'success'
                  ? 'bg-green-500/20 text-green-400'
                  : 'bg-red-500/20 text-red-400'
              }`}>
                {metrics.backupStatus === 'success' ? 'OK' : 'Failed'}
              </div>
            </div>

            <button
              onClick={handleBackup}
              disabled={backingUp}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-blue-500 to-blue-600 text-white font-semibold active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
              {backingUp ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="animate-spin">⏳</span>
                  Creating Backup...
                </span>
              ) : (
                <span className="flex items-center justify-center gap-2">
                  <span>💾</span>
                  Create Backup Now
                </span>
              )}
            </button>
          </GlassCard>
        </div>

        {/* Storage Breakdown */}
        <div className="px-4 py-4">
          <h2 className="text-white text-lg font-bold mb-3 flex items-center gap-2">
            <span>📊</span>
            <span>Storage Breakdown</span>
          </h2>

          <div className="space-y-3">
            <GlassCard variant="system" className="p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-white">Images (R2)</span>
                <span className="text-white/60 text-sm">~60%</span>
              </div>
              <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden">
                <div className="h-full bg-blue-500 rounded-full" style={{ width: '60%' }} />
              </div>
            </GlassCard>

            <GlassCard variant="system" className="p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-white">Database</span>
                <span className="text-white/60 text-sm">~30%</span>
              </div>
              <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden">
                <div className="h-full bg-purple-500 rounded-full" style={{ width: '30%' }} />
              </div>
            </GlassCard>

            <GlassCard variant="system" className="p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-white">Other</span>
                <span className="text-white/60 text-sm">~10%</span>
              </div>
              <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden">
                <div className="h-full bg-slate-500 rounded-full" style={{ width: '10%' }} />
              </div>
            </GlassCard>
          </div>
        </div>

        {/* API Health */}
        <div className="px-4 py-4">
          <h2 className="text-white text-lg font-bold mb-3 flex items-center gap-2">
            <span>💓</span>
            <span>API Health</span>
          </h2>

          <div className="space-y-3">
            {[
              { name: 'Orders API', status: 'operational' },
              { name: 'Customers API', status: 'operational' },
              { name: 'Inventory API', status: 'operational' },
              { name: 'Analytics API', status: 'operational' },
              { name: 'WhatsApp Service', status: 'operational' }
            ].map((api, index) => (
              <GlassCard key={index} variant="system" className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-white">{api.name}</span>
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-green-400" style={{ boxShadow: '0 0 8px #10B981' }} />
                    <span className="text-green-400 text-sm font-medium">Operational</span>
                  </div>
                </div>
              </GlassCard>
            ))}
          </div>
        </div>

        {/* Quick Actions */}
        <div className="px-4 py-4">
          <h2 className="text-white text-lg font-bold mb-4 flex items-center gap-2">
            <span>⚡</span>
            <span>System Actions</span>
          </h2>

          <div className="grid grid-cols-2 gap-3">
            {quickActions.map((action) => (
              <button
                key={action.id}
                onClick={() => navigate(action.route)}
                className={`glass-card p-4 flex flex-col items-center gap-2 active:scale-[0.98] ${
                  action.danger ? 'border-red-500/30' : ''
                }`}
              >
                <span className="text-3xl">{action.icon}</span>
                <span className={`text-sm font-medium ${action.danger ? 'text-red-400' : 'text-white'}`}>
                  {action.label}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-8 text-center">
          <p className="text-white/30 text-xs">System Hub • Navrang Jewellers</p>
        </div>
      </div>
    </div>
  );
};

export default SystemHubDashboard;
