import React, { useState } from 'react';
import { ShieldCheck, ShieldAlert, ShieldX, RefreshCw, X } from 'lucide-react';
import { getApiErrorMessage, post } from '../../utils/api';
import { toast } from 'sonner';
import Modal from '../ui/Modal';

/**
 * F7: verify every per-piece HUID on a stock tag against the live BIS
 * registry. Read-only for stock; results are cached server-side (24h).
 */
export default function StockBisVerifyModal({ tagNumber, itemName, onClose }) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);

  async function run(force = false) {
    setRunning(true);
    try {
      const res = await post(`/huid-entries/verify-stock/${tagNumber}`, null, {
        params: force ? { force: true } : {},
        timeout: 120000,
      });
      setResult(res.data || res);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'BIS verification failed'));
    } finally {
      setRunning(false);
    }
  }

  const pieces = result?.pieces || [];
  const anyAlert = pieces.some(p => p.alert);
  const anyMismatch = pieces.some(p => (p.mismatches || []).length > 0);

  return (
    <Modal onClose={onClose} z={80} align="end-mobile" className="md:p-4">
      <div
        className="bg-card w-full md:max-w-lg max-h-[85vh] overflow-y-auto rounded-t-2xl md:rounded-2xl border border-stone-100 dark:border-stone-800 shadow-xl p-5"
        style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="font-bold text-stone-900 dark:text-stone-100">BIS check · Tag {tagNumber}</p>
            {itemName && <p className="text-xs text-stone-500 dark:text-stone-400">{itemName}</p>}
          </div>
          <button type="button" onClick={onClose} className="text-stone-400 hover:text-stone-600 p-1" aria-label="Close BIS check"><X size={18} /></button>
        </div>

        {!result && (
          <>
            <p className="text-sm text-stone-500 dark:text-stone-400 mb-4">
              Checks every recorded HUID on this tag against the BIS registry:
              real code, purity, weight and Sold/Melted status.
            </p>
            <button
              type="button"
              onClick={() => run(false)}
              disabled={running}
              className="w-full bg-[hsl(var(--success))] text-white font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <ShieldCheck size={15} className={running ? 'animate-spin' : ''} />
              {running ? 'Checking with BIS…' : 'Verify all pieces with BIS'}
            </button>
          </>
        )}

        {result && (
          <>
            {anyAlert && (
              <div className="bg-[hsl(var(--destructive)/0.1)] border border-[hsl(var(--destructive)/0.3)] rounded-xl p-3 mb-3 text-sm font-medium text-destructive flex items-start gap-2">
                <ShieldAlert size={16} className="flex-shrink-0 mt-0.5" />
                <span>BIS flagged one or more pieces as Sold/Melted/Damaged{result.stock_status === 'in_stock' ? ' while this tag is still in stock' : ''}.</span>
              </div>
            )}
            <div className="space-y-2">
              {pieces.map(p => (
                <div key={p.huid} className="rounded-xl border border-stone-100 dark:border-stone-800 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[hsl(var(--success))]">{p.huid}</span>
                    {!p.ok ? (
                      <span className="text-xs text-amber-700 dark:text-amber-400">check failed</span>
                    ) : !p.found ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-destructive"><ShieldX size={12} /> Not in BIS</span>
                    ) : p.alert ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-destructive"><ShieldAlert size={12} /> BIS: {p.bis_status}</span>
                    ) : (p.mismatches || []).length ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400"><ShieldAlert size={12} /> Mismatch</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[hsl(var(--success))]"><ShieldCheck size={12} /> BIS ✓</span>
                    )}
                  </div>
                  {p.ok && p.found && p.bis && (
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                      {p.bis.product} · {p.bis.purity_raw}
                      {p.bis.weight_grams != null ? ` · BIS ${p.bis.weight_grams}g${p.bis.weight_source === 'delivery_voucher' ? ' (voucher)' : ''}` : ''}
                      {p.piece_weight_grams != null ? ` · ours ${p.piece_weight_grams}g` : ''}
                      {p.bis.hallmark_date ? ` · ${p.bis.hallmark_date}` : ''}
                    </p>
                  )}
                  {(p.mismatches || []).map(m => (
                    <p key={m.field} className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
                      {m.field}: ours <strong>{String(m.local)}</strong> · BIS <strong>{String(m.bis)}</strong>
                    </p>
                  ))}
                  {!p.ok && p.error && <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">{p.error}</p>}
                  {p.ok && !p.found && (
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">Fresh codes can take a few days to appear in BIS.</p>
                  )}
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => run(true)}
              disabled={running}
              className="mt-4 w-full border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 font-medium py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <RefreshCw size={14} className={running ? 'animate-spin' : ''} />
              {running ? 'Rechecking…' : 'Recheck all with BIS now'}
            </button>
            {!anyAlert && !anyMismatch && pieces.every(p => p.ok && p.found) && (
              <p className="text-xs text-[hsl(var(--success))] font-medium text-center mt-2 flex items-center justify-center gap-1"><ShieldCheck size={12} /> All pieces match BIS records</p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}