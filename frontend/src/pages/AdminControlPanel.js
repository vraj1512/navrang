import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post } from '../utils/api';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import MaintenanceTools from '../features/admin/MaintenanceTools';
import {
  ShieldCheck, HardDrive, Activity, DownloadCloud, Users as UsersIcon,
  Trash2, Database, ImageIcon, FileDown, Coins, Bell, ArrowLeft, Server, Settings, Zap
} from 'lucide-react';

/**
 * AdminControlPanel — unified admin page replacing AdminHubDashboard + SystemHubDashboard
 * + scattered admin links from the main Dashboard.
 *
 * Mobile-first: all sections stack vertically on phones, expand to grid on tablets.
 * Reachable at /admin (admin role only — guarded in App.js).
 */
export default function AdminControlPanel() {
  const navigate = useNavigate();
  const [metrics, setMetrics] = useState(null);
  const [adminMetrics, setAdminMetrics] = useState(null);
  const [serverInfo, setServerInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [backingUp, setBackingUp] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [r, am, si] = await Promise.all([
          get('/system/health').catch(() => ({ data: {} })),
          get('/analytics/admin-metrics').catch(() => null),
          get('/server-info').catch(() => null),
        ]);
        if (!cancelled) {
          setMetrics(r.data || {});
          if (am?.data) setAdminMetrics(am.data);
          if (si?.data) setServerInfo(si.data);
        }
      } catch {} finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const handleBackup = async () => {
    if (!window.confirm('Create a backup now? This may take a few moments depending on data size.')) return;
    setBackingUp(true);
    try {
      const resp = await post('/system/backup', {});
      const d = resp.data || {};
      const label = d.size_mb != null ? ` (${d.size_mb} MB)` : '';
      toast.success(`Backup saved${label} — ${d.filename || ''}`);
      // refresh metrics
      const r = await get('/system/health').catch(() => ({ data: {} }));
      setMetrics(r.data || {});
    } catch (err) {
      const detail = err?.response?.data?.detail || 'Failed to create backup';
      toast.error(detail);
    } finally {
      setBackingUp(false);
    }
  };

  const fmtBytes = (b) => {
    if (!b) return '—';
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  };

  const fmtUptime = (s) => {
    if (!s) return '—';
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600);
    return d > 0 ? `${d}d ${h}h` : `${h}h`;
  };

  const tools = [
    { label: 'Users',             desc: 'Manage staff & permissions', icon: UsersIcon, path: '/users',           color: 'blue' },
    { label: 'Gold Rates',        desc: 'Daily rate configuration',   icon: Coins,     path: '/gold-rates',      color: 'amber' },
    { label: 'Notifications',     desc: 'Approvals & alerts',         icon: Bell,      path: '/notifications',   color: 'blue' },
    { label: 'System Ops',        desc: 'Server health & backups',    icon: Activity,  path: '/system-ops',      color: 'emerald' },
    { label: 'Export Center',     desc: 'CSV / PDF reports',          icon: FileDown,  path: '/export-center',   color: 'emerald' },
    { label: 'Data Management',   desc: 'Bulk operations',            icon: Database,  path: '/data-management', color: 'amber' },
    { label: 'Stock Settings',    desc: 'Print mode & tag counter',   icon: Settings,  path: '/stock-system-settings', color: 'violet' },
    { label: 'R2 Images',         desc: 'Asset manager',              icon: ImageIcon, path: '/r2-images',       color: 'slate' },
    { label: 'Supplier Gallery',  desc: 'Purged supplier images',     icon: ImageIcon, path: '/supplier-gallery', color: 'slate' },
    { label: 'Supplier Purge',    desc: 'Hard reset a supplier',      icon: Trash2,    path: '/supplier-purge',  color: 'red' },
    { label: 'Purge (Zero-Balance)', desc: 'Settled supplier cleanup', icon: Trash2,    path: '/purge',           color: 'red' },
    { label: 'Trash',             desc: 'Soft-deleted records',       icon: Trash2,    path: '/trash',           color: 'slate' },
    { label: 'AI Safety',         desc: 'AI guardrails & audit',      icon: ShieldCheck, path: '/ai-safety',   color: 'blue' },
    { label: 'API Credits',       desc: 'Usage & billing',            icon: Zap,       path: '/api-credits',     color: 'amber' },
  ];

  const colorMap = {
    blue:    'bg-[#F1ECE3] dark:bg-[#2A231D] border-border text-[#5C4A3F] dark:text-[#CBBBA9]',
    violet:  'bg-[#F1ECE3] dark:bg-[#2A231D] border-border text-[#5C4A3F] dark:text-[#CBBBA9]',
    slate:   'bg-stone-50 border-stone-200 text-stone-700 dark:text-stone-300',
    amber:   'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-[#D9C9A8] dark:border-[#4A3D2A] text-[#7A591D] dark:text-[#C89B4B]',
    red:     'bg-[hsl(var(--destructive)/0.08)] border-[hsl(var(--destructive)/0.3)] text-destructive',
    emerald: 'bg-[hsl(var(--success)/0.08)] border-[hsl(var(--success)/0.3)] text-[hsl(var(--success))]',
  };

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center gap-2 px-4 py-3 bg-card border-b border-stone-100 sticky top-0 z-30">
        <button onClick={() => navigate('/')} className="w-10 h-10 -ml-2 flex items-center justify-center rounded-lg active:bg-stone-100">
          <ArrowLeft size={18} className="text-stone-600 dark:text-stone-300" />
        </button>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <ShieldCheck size={16} className="text-[hsl(var(--success))]" />
            <span className="font-bold text-stone-900 dark:text-stone-100 text-base">Admin</span>
          </div>
          <p className="text-[11px] text-stone-500 dark:text-stone-400">System tools & controls</p>
        </div>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-stone-100 bg-card">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck size={20} className="text-[hsl(var(--success))]" />
            <h1 className="font-display font-bold text-stone-900 dark:text-stone-100 text-xl">Admin Control Panel</h1>
          </div>
          <p className="text-sm text-stone-500 dark:text-stone-400">System tools, user management, and backup controls</p>
        </div>
      </div>

      <div className="px-4 md:px-6 py-4 pb-24 md:pb-8 space-y-5">

        {/* SYSTEM HEALTH */}
        <section>
          <h2 className="text-xs font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider mb-2">System Health</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-card border border-stone-200 rounded-xl p-3">
              <div className="flex items-center gap-2 mb-1">
                <Database size={14} className="text-stone-500 dark:text-stone-400" />
                <span className="text-[10px] font-semibold text-stone-500 dark:text-stone-400 uppercase">DB Size</span>
              </div>
              <div className="text-lg font-bold text-stone-900 dark:text-stone-100">{loading ? '…' : fmtBytes(metrics?.database_size)}</div>
            </div>
            <div className="bg-card border border-stone-200 rounded-xl p-3">
              <div className="flex items-center gap-2 mb-1">
                <HardDrive size={14} className="text-stone-500 dark:text-stone-400" />
                <span className="text-[10px] font-semibold text-stone-500 dark:text-stone-400 uppercase">Storage</span>
              </div>
              <div className="text-lg font-bold text-stone-900 dark:text-stone-100">{loading ? '…' : fmtBytes(metrics?.storage_used)}</div>
            </div>
            <div className="bg-card border border-stone-200 rounded-xl p-3">
              <div className="flex items-center gap-2 mb-1">
                <Server size={14} className="text-stone-500 dark:text-stone-400" />
                <span className="text-[10px] font-semibold text-stone-500 dark:text-stone-400 uppercase">Uptime</span>
              </div>
              <div className="text-lg font-bold text-stone-900 dark:text-stone-100">{loading ? '…' : fmtUptime(metrics?.uptime)}</div>
            </div>
            <div className="bg-card border border-stone-200 rounded-xl p-3">
              <div className="flex items-center gap-2 mb-1">
                <Activity size={14} className="text-stone-500 dark:text-stone-400" />
                <span className="text-[10px] font-semibold text-stone-500 dark:text-stone-400 uppercase">API</span>
              </div>
              <div className="text-lg font-bold text-stone-900 dark:text-stone-100">{loading ? '…' : (metrics?.api_response_time ? `${metrics.api_response_time}ms` : '—')}</div>
            </div>
          </div>
        </section>

        {/* STORE PULSE — admin-metrics endpoint */}
        {adminMetrics && (
          <section>
            <h2 className="text-xs font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider mb-2">Store Pulse</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-card border border-[#E7DCC6] dark:border-[#3A2F26] rounded-card p-3 shadow-card">
                <div className="text-[10px] font-semibold text-stone-500 dark:text-stone-400 uppercase">Active staff</div>
                <div className="text-lg font-bold text-stone-900 dark:text-stone-100">{adminMetrics.active_users ?? '—'}</div>
              </div>
              <div className="bg-card border border-[#E7DCC6] dark:border-[#3A2F26] rounded-card p-3 shadow-card">
                <div className="text-[10px] font-semibold text-stone-500 dark:text-stone-400 uppercase">Gold 22K today</div>
                <div className="text-lg font-bold text-[#7A591D] dark:text-[#C89B4B]">
                  ₹{Number(adminMetrics.gold_rate || 0).toLocaleString('en-IN')}
                  {adminMetrics.gold_rate_change ? (
                    <span className={`ml-1 text-[11px] font-semibold ${adminMetrics.gold_rate_change > 0 ? 'text-[hsl(var(--success))]' : 'text-destructive'}`}>
                      {adminMetrics.gold_rate_change > 0 ? '▲' : '▼'}{Math.abs(adminMetrics.gold_rate_change)}%
                    </span>
                  ) : null}
                </div>
              </div>
              <button onClick={() => navigate('/approvals')} className="bg-card border border-[#E7DCC6] dark:border-[#3A2F26] rounded-card p-3 shadow-card text-left hover:border-[#B58A3A]/60 transition-colors">
                <div className="text-[10px] font-semibold text-stone-500 dark:text-stone-400 uppercase">Pending approvals</div>
                <div className={`text-lg font-bold ${adminMetrics.pending_approvals > 0 ? 'text-[hsl(var(--warning))]' : 'text-stone-900 dark:text-stone-100'}`}>{adminMetrics.pending_approvals ?? 0}</div>
              </button>
              <div className="bg-card border border-[#E7DCC6] dark:border-[#3A2F26] rounded-card p-3 shadow-card">
                <div className="text-[10px] font-semibold text-stone-500 dark:text-stone-400 uppercase">Environment</div>
                <div className="text-lg font-bold text-stone-900 dark:text-stone-100 capitalize">{serverInfo?.environment || '—'}</div>
                {serverInfo?.version && <div className="text-[10px] text-stone-400 dark:text-stone-500 font-mono">API v{serverInfo.version}</div>}
              </div>
            </div>
          </section>
        )}

        {/* BACKUP CONTROLS */}
        <section className="bg-card border border-stone-200 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
            <div>
              <div className="flex items-center gap-2">
                <DownloadCloud size={16} className="text-[hsl(var(--success))]" />
                <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">Backup</h2>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                {metrics?.last_backup ? `Last: ${new Date(metrics.last_backup).toLocaleString('en-IN')}` : 'No backup recorded'}
              </p>
            </div>
            <button
              onClick={handleBackup}
              disabled={backingUp}
              className="px-4 py-2 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white rounded-xl text-sm font-semibold disabled:opacity-50 min-h-[44px] flex items-center gap-2"
            >
              <DownloadCloud size={14} />
              {backingUp ? 'Creating…' : 'Backup Now'}
            </button>
          </div>
        </section>

        {/* ADMIN TOOLS GRID */}
        <section>
          <h2 className="text-xs font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider mb-2">Admin Tools</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {tools.map(t => (
              <button
                key={t.path}
                onClick={() => navigate(t.path)}
                className={`flex items-start gap-3 p-3 rounded-xl border-2 transition-colors hover:shadow-sm active:scale-[0.99] text-left min-h-[64px] ${colorMap[t.color]}`}
              >
                <t.icon size={20} className="flex-shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-sm">{t.label}</div>
                  <div className="text-[11px] opacity-70 mt-0.5">{t.desc}</div>
                </div>
              </button>
            ))}
          </div>
        </section>

        <MaintenanceTools />

      </div>
    </AppLayout>
  );
}
