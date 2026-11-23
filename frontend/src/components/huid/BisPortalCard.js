import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Globe, RefreshCw, Download, Archive } from 'lucide-react';
import { get, getApiErrorMessage, post, put } from '../../utils/api';
import { toast } from 'sonner';

const DEFAULT_SETTINGS = {
  username: '', password: '', cml_no: '7817084', outlet_id: '9703', enabled: false,
};

/**
 * Admin-only BIS Portal (weight recovery) card for HUID Manager.
 * Collapsed by default; expanding loads the portal status/settings.
 * The password is write-only: an empty field keeps the stored one.
 * Backend endpoints may not be deployed yet — every call fails soft.
 */
export default function BisPortalCard() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState(null);       // raw GET /status payload
  const [statusError, setStatusError] = useState('');
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [settings, setSettings] = useState({ ...DEFAULT_SETTINGS });
  const [saving, setSaving] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveFrom, setArchiveFrom] = useState('2024-01-01');
  const [archiveProgress, setArchiveProgress] = useState('');

  async function loadStatus() {
    setLoadingStatus(true);
    setStatusError('');
    try {
      const res = await get('/huid-entries/bis-portal/status');
      const d = res.data || res;
      setStatus(d);
      const s = d.settings || d;
      setSettings(prev => ({
        ...prev,
        username: s.username || '',
        password: '', // never prefill: write-only
        cml_no: s.cml_no || DEFAULT_SETTINGS.cml_no,
        outlet_id: s.outlet_id || DEFAULT_SETTINGS.outlet_id,
        enabled: !!s.enabled,
      }));
    } catch (err) {
      // 404 while the backend rolls out, or portal simply not configured.
      setStatusError(getApiErrorMessage(err, 'BIS Portal status unavailable'));
    } finally {
      setLoadingStatus(false);
    }
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !status && !loadingStatus) loadStatus();
  }

  async function saveSettings(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        username: settings.username.trim(),
        cml_no: settings.cml_no.trim() || DEFAULT_SETTINGS.cml_no,
        outlet_id: settings.outlet_id.trim() || DEFAULT_SETTINGS.outlet_id,
        enabled: settings.enabled,
      };
      // Empty password = keep the stored one (backend keeps encrypted copy).
      if (settings.password) payload.password = settings.password;
      const res = await put('/huid-entries/bis-portal/settings', payload);
      const d = res.data || res;
      setStatus(prev => ({ ...(prev || {}), ...d, settings: undefined }));
      setSettings(prev => ({ ...prev, password: '' }));
      toast.success('BIS Portal settings saved');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save BIS Portal settings'));
    } finally {
      setSaving(false);
    }
  }

  async function recoverWeights() {
    setRecovering(true);
    try {
      // Small chunks: 200 docs can span ~70 vouchers (several minutes) and
      // die at the proxy timeout. 40 docs keeps each call well under a minute.
      let recovered = 0, attempted = 0, errors = 0;
      for (let i = 0; i < 5; i += 1) {
        const res = await post('/huid-entries/bis-portal/recover-weights', { limit: 40 }, { timeout: 110000 });
        const d = res.data || res;
        recovered += d.recovered || 0;
        attempted += d.attempted || 0;
        errors += d.errors || 0;
        if (d.skipped || !d.attempted) break;
      }
      toast.success(attempted
        ? `Recovered ${recovered} weight${recovered === 1 ? '' : 's'} of ${attempted} checked${errors ? `, ${errors} job error${errors === 1 ? '' : 's'}` : ''}`
        : 'No pending weights to recover');
      loadStatus();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Weight recovery failed'));
      loadStatus();
    } finally {
      setRecovering(false);
    }
  }

  async function syncRecent() {
    setSyncing(true);
    try {
      const res = await post('/huid-entries/bis-portal/sync-recent', {}, { timeout: 290000 });
      const d = res.data || res;
      const n = d.synced ?? d.vouchers ?? d.count;
      toast.success(n != null ? `Synced ${n} recent voucher${n === 1 ? '' : 's'}` : 'Recent voucher sync finished');
      loadStatus();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Voucher sync failed'));
    } finally {
      setSyncing(false);
    }
  }

  async function archiveHistory() {
    setArchiving(true);
    setArchiveProgress('');
    let totalArchived = 0, totalErrors = 0;
    try {
      // Walk history in 15-day windows (portal cap). Each call archives up to
      // 40 new vouchers; repeat the same window while remaining > 0. Already
      // archived jobs are skipped server-side, so re-runs are cheap.
      const start = new Date(`${archiveFrom}T00:00:00`);
      if (Number.isNaN(start.getTime())) throw new Error('Pick a valid start date');
      const today = new Date();
      for (let cursor = new Date(start); cursor <= today; cursor.setDate(cursor.getDate() + 15)) {
        const from = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
        for (let chunk = 0; chunk < 20; chunk += 1) {
          setArchiveProgress(`Archiving window from ${from}… (${totalArchived} saved so far)`);
          const res = await post('/huid-entries/bis-portal/archive-vouchers',
            { from_date: from, days: 15, max_jobs: 40 }, { timeout: 290000 });
          const d = res.data || res;
          totalArchived += d.archived || 0;
          totalErrors += (d.errors || []).length;
          if (!d.remaining) break;
        }
      }
      toast.success(`Archived ${totalArchived} voucher${totalArchived === 1 ? '' : 's'} permanently${totalErrors ? `, ${totalErrors} job error${totalErrors === 1 ? '' : 's'}` : ''}`);
      loadStatus();
    } catch (err) {
      toast.error(getApiErrorMessage(err, `Archive stopped after ${totalArchived} vouchers`));
    } finally {
      setArchiving(false);
      setArchiveProgress('');
    }
  }

  const busy = recovering || syncing || archiving;
  const inp = 'border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring focus:border-[hsl(var(--success)/0.3)] w-full bg-white';
  const lbl = 'text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block';

  return (
    <div className="bg-card rounded-card border border-stone-100 shadow-card">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 p-4 text-left"
      >
        <span className="text-sm font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
          <Globe size={15} className="text-[hsl(var(--success))]" />
          BIS Portal (weight recovery)
          {status && (
            <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
              status.enabled
                ? 'bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))]'
                : 'bg-stone-100 text-stone-500 dark:text-stone-400'
            }`}>
              {status.enabled ? 'Enabled' : 'Disabled'}
            </span>
          )}
        </span>
        {open ? <ChevronDown size={16} className="text-stone-400" /> : <ChevronRight size={16} className="text-stone-400" />}
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-4">
          {loadingStatus && <p className="text-xs text-stone-500 dark:text-stone-400">Loading portal status…</p>}
          {statusError && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              {statusError}. You can still save settings below.
            </p>
          )}
          {status?.last_sync_at && (
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Last voucher sync: {String(status.last_sync_at).slice(0, 16).replace('T', ' ')}
            </p>
          )}

          {/* Settings */}
          <form onSubmit={saveSettings} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className={lbl}>Portal username (email)</label>
                <input
                  value={settings.username}
                  onChange={e => setSettings(p => ({ ...p, username: e.target.value }))}
                  placeholder="portal login email"
                  autoComplete="off"
                  className={inp}
                />
              </div>
              <div className="col-span-2">
                <label className={lbl}>Portal password</label>
                <input
                  type="password"
                  value={settings.password}
                  onChange={e => setSettings(p => ({ ...p, password: e.target.value }))}
                  placeholder="unchanged"
                  autoComplete="new-password"
                  className={inp}
                />
                <p className="text-xs text-stone-400 mt-1">Leave empty to keep the stored password.</p>
              </div>
              <div>
                <label className={lbl}>CML no</label>
                <input
                  value={settings.cml_no}
                  onChange={e => setSettings(p => ({ ...p, cml_no: e.target.value }))}
                  className={inp}
                />
              </div>
              <div>
                <label className={lbl}>Outlet ID</label>
                <input
                  value={settings.outlet_id}
                  onChange={e => setSettings(p => ({ ...p, outlet_id: e.target.value }))}
                  className={inp}
                />
              </div>
            </div>
            <label className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={e => setSettings(p => ({ ...p, enabled: e.target.checked }))}
              />
              Enable portal weight recovery
            </label>
            <button
              type="submit"
              disabled={saving}
              className="w-full bg-[hsl(var(--success))] text-white font-semibold py-2.5 rounded-xl text-sm disabled:opacity-50 transition-colors"
            >
              {saving ? 'Saving…' : 'Save portal settings'}
            </button>
          </form>

          {/* Actions */}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={recoverWeights}
              disabled={busy}
              className="flex-1 border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 font-medium py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
            >
              <Download size={14} className={recovering ? 'animate-pulse' : ''} />
              {recovering ? 'Recovering…' : 'Recover weights'}
            </button>
            <button
              type="button"
              onClick={syncRecent}
              disabled={busy}
              className="flex-1 border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 font-medium py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
            >
              <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
              {syncing ? 'Syncing…' : 'Sync recent vouchers'}
            </button>
          </div>

          {/* One-time full-history archive: saves every voucher permanently so
              weight lookups never re-spend portal logins / AI captcha credits. */}
          <div className="space-y-2">
            <label className={lbl}>Archive vouchers from date</label>
            <div className="flex gap-2">
              <input
                type="date"
                value={archiveFrom}
                onChange={e => setArchiveFrom(e.target.value)}
                className={inp}
              />
              <button
                type="button"
                onClick={archiveHistory}
                disabled={busy}
                className="flex-1 border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 font-medium py-2.5 px-3 rounded-xl text-sm flex items-center justify-center gap-2 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Archive size={14} className={archiving ? 'animate-pulse' : ''} />
                {archiving ? 'Archiving…' : 'Archive all vouchers'}
              </button>
            </div>
            {archiveProgress && <p className="text-xs text-stone-500 dark:text-stone-400">{archiveProgress}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
