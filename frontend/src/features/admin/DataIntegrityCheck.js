import React, { useState } from 'react';
import { toast } from 'sonner';
import { ShieldCheck, RefreshCw, CheckCircle2, AlertTriangle } from 'lucide-react';
import { get, getApiErrorMessage } from '../../utils/api';

/**
 * Data integrity check — wires GET /verify/data-integrity (admin).
 * Read-only: finds orphaned entries/settlements/approvals and ledger
 * discrepancies; never mutates anything itself.
 */
export default function DataIntegrityCheck() {
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');

  const run = async () => {
    if (running) return;
    setRunning(true);
    setError('');
    try {
      const res = await get('/verify/data-integrity');
      setReport(res.data || null);
      const n = res.data?.total_issues_found ?? 0;
      if (n === 0) toast.success('Data integrity check passed — no issues found');
      else toast.warning(`Integrity check found ${n} issue(s)`);
    } catch (e) {
      const msg = getApiErrorMessage(e, 'Integrity check failed');
      setError(msg);
      toast.error(msg);
    } finally {
      setRunning(false);
    }
  };

  const rows = report ? [
    ['Orphaned entries', report.summary?.orphaned_entries ?? 0],
    ['Orphaned settlements', report.summary?.orphaned_settlements ?? 0],
    ['Orphaned approvals', report.summary?.orphaned_approvals ?? 0],
    ['Ledger discrepancies', report.summary?.ledger_discrepancies ?? 0],
  ] : [];

  return (
    <section className="rounded-card border border-[#E7DCC6] dark:border-[#3A2F26] bg-card p-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <ShieldCheck size={18} className="text-[#7A591D] dark:text-[#C89B4B] mt-0.5" />
          <div>
            <div className="text-sm font-semibold text-stone-800 dark:text-stone-100">Data integrity check</div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400">
              Scans for orphaned supplier records and ledger mismatches. Read-only.
            </div>
          </div>
        </div>
        <button
          onClick={run}
          disabled={running}
          className="rounded-lg bg-[#5C0E1B] px-4 py-2 text-xs font-semibold text-[#F7F0E2] hover:bg-[#7A1F2E] transition-colors disabled:opacity-50 flex items-center gap-1.5 min-h-[36px]"
        >
          <RefreshCw size={12} className={running ? 'animate-spin' : ''} />
          {running ? 'Checking…' : 'Run check'}
        </button>
      </div>

      {error && <div className="mt-3 text-xs font-medium text-destructive">{error}</div>}

      {report && (
        <div className="mt-3">
          <div className={`flex items-center gap-1.5 text-sm font-semibold ${report.total_issues_found === 0 ? 'text-[hsl(var(--success))]' : 'text-[hsl(var(--warning))]'}`}>
            {report.total_issues_found === 0 ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
            {report.recommendation || (report.total_issues_found === 0 ? 'Database is clean' : `${report.total_issues_found} issues found`)}
          </div>
          <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2">
            {rows.map(([label, n]) => (
              <div key={label} className="rounded-xl border border-[#F1ECE3] dark:border-[#3A2F26] bg-[#FBF8F1] dark:bg-[#241C18] px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-stone-500 dark:text-stone-400">{label}</div>
                <div className={`text-lg font-bold tabular-nums ${n > 0 ? 'text-[hsl(var(--warning))]' : 'text-stone-800 dark:text-stone-100'}`}>{n}</div>
              </div>
            ))}
          </div>
          {report.total_issues_found > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B]">Show issue details</summary>
              <pre className="mt-2 max-h-64 overflow-auto rounded-xl bg-[#241C18] p-3 text-[11px] leading-relaxed text-[#F3E6CC]">
                {JSON.stringify(report.issues, null, 2)}
              </pre>
            </details>
          )}
        </div>
      )}
    </section>
  );
}