import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post } from '../utils/api';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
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
  const [loading, setLoading] = useState(true);
  const [backingUp, setBackingUp] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await get('/system/health').catch(() => ({ data: {} }));
        if (!cancelled) setMetrics(r.data || {});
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
    blue:    'bg-blue-50 border-blue-200 text-blue-700',
    violet:  'bg-violet-50 border-violet-200 text-violet-700',
    slate:   'bg-slate-50 border-slate-200 text-slate-700',
    amber:   'bg-amber-50 border-amber-200 text-amber-700',
    red:     'bg-red-50 border-red-200 text-red-700',
    emerald: 'bg-emerald-50 border-emerald-200 text-emerald-700',
  };

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center gap-2 px-4 py-3 bg-white border-b border-slate-100 sticky top-0 z-30">
        <button onClick={() => navigate('/')} className="w-10 h-10 -ml-2 flex items-center justify-center rounded-lg active:bg-slate-100">
          <ArrowLeft size={18} className="text-slate-600" />
        </button>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <ShieldCheck size={16} className="text-emerald-600" />
            <span className="font-bold text-slate-900 text-base">Admin</span>
          </div>
          <p className="text-[11px] text-slate-500">System tools & controls</p>
        </div>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-white">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck size={20} className="text-emerald-600" />
            <h1 className="font-bold text-slate-900 text-xl">Admin Control Panel</h1>
          </div>
          <p className="text-sm text-slate-500">System tools, user management, and backup controls</p>
        </div>
      </div>

      <div className="px-4 md:px-6 py-4 pb-24 md:pb-8 space-y-5">

        {/* SYSTEM HEALTH */}
        <section>
          <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">System Health</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="flex items-center gap-2 mb-1">
                <Database size={14} className="text-slate-400" />
                <span className="text-[10px] font-semibold text-slate-500 uppercase">DB Size</span>
              </div>
              <div className="text-lg font-bold text-slate-900">{loading ? '…' : fmtBytes(metrics?.database_size)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="flex items-center gap-2 mb-1">
                <HardDrive size={14} className="text-slate-400" />
                <span className="text-[10px] font-semibold text-slate-500 uppercase">Storage</span>
              </div>
              <div className="text-lg font-bold text-slate-900">{loading ? '…' : fmtBytes(metrics?.storage_used)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="flex items-center gap-2 mb-1">
                <Server size={14} className="text-slate-400" />
                <span className="text-[10px] font-semibold text-slate-500 uppercase">Uptime</span>
              </div>
              <div className="text-lg font-bold text-slate-900">{loading ? '…' : fmtUptime(metrics?.uptime)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="flex items-center gap-2 mb-1">
                <Activity size={14} className="text-slate-400" />
                <span className="text-[10px] font-semibold text-slate-500 uppercase">API</span>
              </div>
              <div className="text-lg font-bold text-slate-900">{loading ? '…' : (metrics?.api_response_time ? `${metrics.api_response_time}ms` : '—')}</div>
            </div>
          </div>
        </section>

        {/* BACKUP CONTROLS */}
        <section className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
            <div>
              <div className="flex items-center gap-2">
                <DownloadCloud size={16} className="text-emerald-600" />
                <h2 className="text-sm font-bold text-slate-900">Backup</h2>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {metrics?.last_backup ? `Last: ${new Date(metrics.last_backup).toLocaleString('en-IN')}` : 'No backup recorded'}
              </p>
            </div>
            <button
              onClick={handleBackup}
              disabled={backingUp}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold disabled:opacity-50 min-h-[44px] flex items-center gap-2"
            >
              <DownloadCloud size={14} />
              {backingUp ? 'Creating…' : 'Backup Now'}
            </button>
          </div>
        </section>

        {/* ADMIN TOOLS GRID */}
        <section>
          <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Admin Tools</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {tools.map(t => (
              <button
                key={t.path}
                onClick={() => navigate(t.path)}
                className={`flex items-start gap-3 p-3 rounded-xl border-2 transition-all hover:shadow-sm active:scale-[0.99] text-left min-h-[64px] ${colorMap[t.color]}`}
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

      </div>
    </AppLayout>
  );
}
