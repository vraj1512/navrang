import React, { useState } from 'react';
import { toast } from 'sonner';
import { Wrench, RefreshCw, CheckCircle2, AlertTriangle } from 'lucide-react';
import { get, post, del, getApiErrorMessage } from '../../utils/api';

/**
 * Maintenance tools — wires admin-only endpoints that had no UI:
 *  - POST /customer-debits/update-overdue  (refresh overdue debit statuses)
 *  - POST /inventory/sync-rates            (revalue inventory at today's rates)
 *  - POST /system/voucher-cleanup/run      (dry-run then delete old voucher PDFs)
 *  - DELETE /sessions/cleanup-expired      (deactivate expired sessions)
 * Each action is explicit, confirmed, and reports what the backend actually did.
 */
export default function MaintenanceTools() {
  const [busy, setBusy] = useState('');
  const [results, setResults] = useState({});

  const run = async (key, label, fn, confirmMsg) => {
    if (busy) return;
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setBusy(key);
    try {
      const msg = await fn();
      setResults(r => ({ ...r, [key]: { ok: true, msg } }));
      toast.success(`${label}: ${msg}`);
    } catch (e) {
      const msg = getApiErrorMessage(e, `${label} failed`);
      setResults(r => ({ ...r, [key]: { ok: false, msg } }));
      toast.error(msg);
    } finally {
      setBusy('');
    }
  };

  const actions = [
    {
      key: 'overdue', label: 'Refresh overdue debits',
      desc: 'Marks past-due customer debits as overdue now (normally runs on the scheduler).',
      confirm: null,
      fn: async () => {
        const res = await post('/customer-debits/update-overdue', {});
        return `${res.data?.updated ?? 0} debits updated`;
      },
    },
    {
      key: 'rates', label: 'Sync inventory values',
      desc: 'Revalues gold inventory balances using the latest daily rates.',
      confirm: 'Revalue all inventory balances at today\'s gold rates?',
      fn: async () => {
        const res = await post('/inventory/sync-rates', {});
        const d = res.data || {};
        if (d.success === false) throw new Error(d.message || 'Sync failed');
        return d.message || `${d.updated_count ?? d.updated ?? 0} balances revalued`;
      },
    },
    {
      key: 'vouchers', label: 'Clean old voucher PDFs',
      desc: 'Deletes settlement voucher PDFs past the retention window. Shows what would go first.',
      confirm: null,
      fn: async () => {
        const stats = await get('/system/voucher-cleanup/stats');
        const s = stats.data || {};
        const n = s.old_vouchers ?? 0;
        if (!n) return 'Nothing to clean — all vouchers within retention';
        if (!window.confirm(`${n} voucher PDF(s) (~${s.total_size_estimate_mb ?? '?'} MB) are past the ${s.retention_hours ?? '?'}h retention window and will be permanently deleted. Continue?`)) {
          return `${n} eligible for cleanup (cancelled)`;
        }
        await post('/system/voucher-cleanup/run', {});
        return `Cleanup started for ${n} voucher PDFs — runs in background`;
      },
    },
    {
      key: 'sessions', label: 'Clean expired sessions',
      desc: 'Deactivates login sessions that are past their expiry.',
      confirm: null,
      fn: async () => {
        const res = await del('/sessions/cleanup-expired');
        const d = res.data || {};
        return `${d.expired_marked ?? 0} expired sessions deactivated, ${d.old_deleted ?? 0} old records removed`;
      },
    },
  ];

  return (
    <section>
      <h2 className="text-xs font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider mb-2">Maintenance</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {actions.map(a => {
          const result = results[a.key];
          const running = busy === a.key;
          return (
            <div key={a.key} className="bg-card border border-[#E7DCC6] dark:border-[#3A2F26] rounded-card p-4 shadow-card">
              <div className="flex items-start gap-2.5">
                <Wrench size={16} className="text-[#7A591D] dark:text-[#C89B4B] mt-0.5 flex-shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-stone-800 dark:text-stone-100">{a.label}</div>
                  <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">{a.desc}</div>
                  {result && (
                    <div className={`mt-2 flex items-start gap-1.5 text-[11px] font-medium ${result.ok ? 'text-[hsl(var(--success))]' : 'text-destructive'}`}>
                      {result.ok ? <CheckCircle2 size={12} className="mt-0.5 flex-shrink-0" /> : <AlertTriangle size={12} className="mt-0.5 flex-shrink-0" />}
                      {result.msg}
                    </div>
                  )}
                </div>
                <button
                  onClick={() => run(a.key, a.label, a.fn, a.confirm)}
                  disabled={!!busy}
                  className="rounded-lg bg-[#F1ECE3] dark:bg-[#2A231D] px-3 py-2 text-xs font-semibold text-[#5C4A3F] dark:text-[#CBBBA9] hover:bg-[#E9D9B4]/60 transition-colors disabled:opacity-50 flex items-center gap-1.5 min-h-[36px]"
                >
                  <RefreshCw size={12} className={running ? 'animate-spin' : ''} />
                  {running ? 'Running…' : 'Run'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}