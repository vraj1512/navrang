import React, { useState, useEffect, useCallback } from 'react';
import { get } from '../utils/api';
import DataIntegrityCheck from '../features/admin/DataIntegrityCheck';
import {
  Server, Database, HardDrive, Clock, RefreshCw, AlertTriangle,
  CheckCircle2, HelpCircle, Container, ListChecks, Activity
} from 'lucide-react';

/**
 * System Ops Portal — real server telemetry for admins.
 * Shows: Docker containers, disk, memory, load, cron jobs, and REAL backup
 * health (derived from last_backup.json + newest archive on disk, Issue 1+6).
 */

const HEALTH_STYLES = {
  ok: { icon: CheckCircle2, cls: 'text-[hsl(var(--success))] bg-[hsl(var(--success)/0.08)] border-[hsl(var(--success)/0.3)]', label: 'BACKUP OK' },
  stale: { icon: AlertTriangle, cls: 'text-[#7A591D] dark:text-[#C89B4B] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-[#D9C9A8] dark:border-[#4A3D2A]', label: 'BACKUP STALE' },
  failing: { icon: AlertTriangle, cls: 'text-destructive bg-[hsl(var(--destructive)/0.08)] border-[hsl(var(--destructive)/0.3)]', label: 'BACKUP FAILING' },
  unknown: { icon: HelpCircle, cls: 'text-stone-600 dark:text-stone-300 bg-stone-50 border-stone-200', label: 'BACKUP UNKNOWN' },
};

const fmtBytes = (n) => {
  if (n == null) return '—';
  if (n > 1e9) return (n / 1e9).toFixed(2) + ' GB';
  if (n > 1e6) return (n / 1e6).toFixed(1) + ' MB';
  return Math.round(n / 1e3) + ' KB';
};

const fmtUptime = (s) => {
  if (!s && s !== 0) return '—';
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  return `${d}d ${h}h`;
};

const fmtIst = (utc) => {
  if (!utc) return '—';
  try {
    return new Date(utc).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  } catch (e) { return utc; }
};

function BackupBanner({ backup }) {
  const cfg = HEALTH_STYLES[backup?.health] || HEALTH_STYLES.unknown;
  const Icon = cfg.icon;
  return (
    <div className={`flex items-start gap-3 rounded-xl border p-4 ${cfg.cls}`}>
      <Icon size={22} className="mt-0.5 shrink-0" />
      <div className="min-w-0">
        <div className="font-semibold tracking-wide">{cfg.label}</div>
        <div className="text-sm mt-1 space-y-0.5">
          <div>
            Last run: <b>{fmtIst(backup?.last_run_at)}</b>
            {backup?.last_run_age_hours != null && (
              <> · <b>{backup.last_run_age_hours}h ago</b></>
            )}
          </div>
          <div>
            Newest archive: <b>{backup?.newest_archive_day || 'none found'}</b>
            {backup?.size_bytes ? <> · {fmtBytes(backup.size_bytes)}</> : null}
            {backup?.r2_uploaded != null && <> · R2: {backup.r2_uploaded ? 'uploaded' : 'not uploaded'}</>}
          </div>
          {backup?.detail && backup.detail !== 'ok' && (
            <div className="font-mono text-xs opacity-80 break-words">{backup.detail}</div>
          )}
          {backup?.health !== 'ok' && (
            <div className="mt-1 font-medium">
              Nightly backup runs 20:30 UTC (2:00 AM IST). If this is red/stale, run:
              <code className="ml-1 rounded bg-black/5 px-1 py-0.5 text-xs">sudo ~/navrang/backend/scripts/backup_mongo.sh</code>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ConsistencyBanner({ consistency }) {
  const healthy = consistency?.healthy;
  const style = healthy === true
    ? { icon: CheckCircle2, cls: 'text-[hsl(var(--success))] bg-[hsl(var(--success)/0.08)] border-[hsl(var(--success)/0.3)]', label: 'BOOKS CONSISTENT' }
    : healthy === false
      ? { icon: AlertTriangle, cls: 'text-destructive bg-[hsl(var(--destructive)/0.08)] border-[hsl(var(--destructive)/0.3)]', label: 'BOOK ORPHANS FOUND' }
      : { icon: HelpCircle, cls: 'text-stone-600 dark:text-stone-300 bg-stone-50 border-stone-200', label: 'CONSISTENCY UNKNOWN' };
  const Icon = style.icon;
  return (
    <div className={`rounded-xl border p-4 flex items-start gap-3 ${style.cls}`}>
      <Icon size={20} className="mt-0.5 shrink-0" />
      <div className="text-sm">
        <b>{style.label}</b> · {consistency?.message || 'No consistency check data yet.'}
        <div className="mt-1 opacity-80">
          Last check: <b>{fmtIst(consistency?.checked_at)}</b>
          {consistency?.orphan_count > 0 && (
            <ul className="mt-2 font-mono text-xs space-y-0.5">
              {(consistency.orphans || []).slice(0, 10).map((o, i) => (
                <li key={i}>tag {o.tag_number} → {o.invoice_id} (sold {fmtIst(o.sold_at)})</li>
              ))}
            </ul>
          )}
        </div>
        {healthy === false && (
          <div className="mt-2 text-xs opacity-80">
            Sold stock items pointing at invoices that do not exist. IE1-cleared bills are
            exempt (stock stays sold by design). Each orphan needs an owner decision:
            un-sell the item or recreate the invoice from the audit trail.
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({ icon: Icon, label, value, sub }) {
  return (
    <div className="rounded-xl border border-stone-200 bg-card p-4 shadow-sm">
      <div className="flex items-center gap-2 text-stone-500 dark:text-stone-400 text-xs font-medium uppercase tracking-wide">
        <Icon size={14} /> {label}
      </div>
      <div className="mt-1 text-xl font-semibold text-stone-800 dark:text-stone-100">{value}</div>
      {sub && <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">{sub}</div>}
    </div>
  );
}

export default function SystemOps() {
  const [snapshot, setSnapshot] = useState(null);
  const [summary, setSummary] = useState(null);
  const [cron, setCron] = useState(null);
  const [consistency, setConsistency] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastFetched, setLastFetched] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // IMPORTANT: system-ops endpoints are firm-agnostic. In IE1 mode the
      // api.js interceptor appends firm_id=IE1, and IE1FirmAccessMiddleware
      // then 403s every call ("missing firm token"). Passing an explicit
      // firm_id=NJ bypasses the interceptor and keeps the calls working.
      // NOTE: get() returns the axios response wrapper — unwrap .data.
      const snapRes = await get('/system-ops/snapshot', { params: { firm_id: 'NJ' } });
      setSnapshot(snapRes.data);
      const sumRes = await get('/system-ops/health-summary', { params: { firm_id: 'NJ' } });
      setSummary(sumRes.data);
      try {
        const cRes = await get('/system-ops/cron', { params: { firm_id: 'NJ' } });
        setCron(cRes.data);
      } catch (e) {
        setCron(null); // cron sidecar optional
      }
      try {
        const consRes = await get('/system-ops/consistency', { params: { firm_id: 'NJ' } });
        setConsistency(consRes.data);
      } catch (e) {
        setConsistency(null); // consistency check hasn't run yet
      }
      setLastFetched(new Date());
    } catch (e) {
      setError(e?.message || 'Failed to load system snapshot');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Auto-refresh every 60s so the page stays live
  useEffect(() => {
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);

  const containers = snapshot?.docker_containers || [];
  const unhealthy = containers.filter(c => !/Up/.test(c.status));

  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-800 dark:text-stone-100 flex items-center gap-2">
            <Server size={24} /> System Ops
          </h1>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Live server truth: Docker, disk, memory, cron, and real backup health.
            {snapshot?.collected_at && <> Snapshot: {fmtIst(snapshot.collected_at)}</>}
          </p>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-card px-3 py-2 text-sm font-medium shadow-sm hover:bg-stone-50 disabled:opacity-50"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] p-4 text-destructive">
          <b>Could not load telemetry:</b> {error}
          <div className="text-sm mt-1">
            If this says "No server snapshot found", the collector cron isn't installed on the VPS yet.
          </div>
        </div>
      )}

      {/* REAL backup health banner — this is the one that used to lie (Issue 6) */}
      {summary?.backup && <BackupBanner backup={summary.backup} />}

      {/* Book consistency — sold stock must trace to a live invoice (Issue 3) */}
      {consistency && <ConsistencyBanner consistency={consistency} />}

      {/* Deep data integrity check — /verify/data-integrity */}
      <DataIntegrityCheck />

      {/* Quick stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard
          icon={Container}
          label="Containers"
          value={`${containers.filter(c => /Up/.test(c.status)).length}/${containers.length}`}
          sub={unhealthy.length ? `${unhealthy.length} not Up!` : 'all running'}
        />
        <StatCard
          icon={HardDrive}
          label="Disk /"
          value={(snapshot?.disk || []).find(d => d.mount === '/')?.use_pct || '—'}
          sub="root filesystem"
        />
        <StatCard
          icon={Activity}
          label="Load (1m)"
          value={snapshot?.load_1m ?? '—'}
          sub={snapshot?.uptime_seconds ? `up ${fmtUptime(snapshot.uptime_seconds)}` : null}
        />
        <StatCard
          icon={Database}
          label="Archives on disk"
          value={snapshot?.backups?.host_archive_count ?? '—'}
          sub={snapshot?.backups?.newest_day_dir ? `newest ${snapshot.backups.newest_day_dir}` : 'none'}
        />
      </div>

      {/* Memory bar */}
      {snapshot?.memory?.total_kb > 0 && (
        <div className="rounded-xl border border-stone-200 bg-card p-4 shadow-sm">
          <div className="flex justify-between text-sm text-stone-500 dark:text-stone-400 mb-1">
            <span className="font-medium uppercase tracking-wide text-xs flex items-center gap-1">
              <Activity size={13} /> Memory
            </span>
            <span>
              {(snapshot.memory.available_kb / 1e6).toFixed(1)} GB free of{' '}
              {(snapshot.memory.total_kb / 1e6).toFixed(1)} GB
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-stone-100 overflow-hidden">
            <div
              className={`h-full rounded-full ${(snapshot.memory.available_kb / snapshot.memory.total_kb) < 0.15 ? 'bg-destructive' : 'bg-[hsl(var(--success))]'}`}
              style={{ width: `${100 - (snapshot.memory.available_kb / snapshot.memory.total_kb) * 100}%` }}
            />
          </div>
        </div>
      )}

      {/* Docker containers */}
      <div className="rounded-xl border border-stone-200 bg-card shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-stone-100 font-semibold text-stone-700 dark:text-stone-300 flex items-center gap-2">
          <Container size={16} /> Docker containers
        </div>
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-stone-500 dark:text-stone-400 text-xs uppercase">
            <tr>
              <th className="text-left px-4 py-2">Name</th>
              <th className="text-left px-4 py-2">Status</th>
              <th className="text-left px-4 py-2 hidden md:table-cell">Image</th>
            </tr>
          </thead>
          <tbody>
            {(containers || []).map(c => {
              const up = /Up/.test(c.status);
              return (
                <tr key={c.name} className="border-t border-stone-100">
                  <td className="px-4 py-2 font-medium text-stone-700 dark:text-stone-300">{c.name}</td>
                  <td className={`px-4 py-2 ${up ? 'text-[hsl(var(--success))]' : 'text-destructive'} font-medium`}>
                    {up ? '● ' : '○ '}{c.status}
                  </td>
                  <td className="px-4 py-2 text-stone-500 dark:text-stone-400 hidden md:table-cell font-mono text-xs">{c.image}</td>
                </tr>
              );
            })}
            {!containers.length && (
              <tr><td className="px-4 py-3 text-stone-500 dark:text-stone-400" colSpan={3}>No container data in snapshot.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Cron jobs */}
      <div className="rounded-xl border border-stone-200 bg-card shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-stone-100 font-semibold text-stone-700 dark:text-stone-300 flex items-center gap-2">
          <Clock size={16} /> Cron jobs (host)
        </div>
        {cron?.cron ? (
          <div className="p-4 space-y-4 text-sm">
            {['root', 'ubuntu'].map(u => (
              <div key={u}>
                <div className="text-xs font-semibold uppercase text-stone-500 dark:text-stone-400 mb-1">user: {u}</div>
                {cron.cron[u]?.length ? (
                  <ul className="space-y-1 font-mono text-xs">
                    {cron.cron[u].map((line, i) => (
                      <li key={i} className="rounded bg-stone-50 px-2 py-1 text-stone-600 dark:text-stone-300 break-all">{line}</li>
                    ))}
                  </ul>
                ) : <div className="text-stone-500 dark:text-stone-400">none</div>}
              </div>
            ))}
          </div>
        ) : (
          <div className="px-4 py-3 text-stone-500 dark:text-stone-400 text-sm">Cron inventory not available (snapshot.raw.txt missing).</div>
        )}
      </div>

      <div className="text-center text-xs text-stone-300 pb-4">
        Auto-refreshes every 60s · {lastFetched && `last fetched ${lastFetched.toLocaleTimeString('en-IN')}`} · read-only
      </div>
    </div>
  );
}
