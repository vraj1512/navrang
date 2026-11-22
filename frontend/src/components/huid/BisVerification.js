import React, { useEffect, useState } from 'react';
import { ShieldCheck, ShieldAlert, ShieldX, RefreshCw, X, Image as ImageIcon } from 'lucide-react';
import { get, getApiErrorMessage, post } from '../../utils/api';
import { toast } from 'sonner';
import Modal from '../ui/Modal';

/* ── Compact per-row badge (F4/F5/F8) ─────────────────────────────────────── */
export function BisBadge({ verification, onClick, busy = false }) {
  if (busy) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400">
        <RefreshCw size={12} className="animate-spin" /> BIS…
      </span>
    );
  }
  if (!verification) {
    return (
      <button
        type="button"
        onClick={onClick}
        title="Verify this HUID against the BIS registry"
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400 hover:bg-stone-200 transition-colors"
      >
        <ShieldCheck size={12} /> Verify BIS
      </button>
    );
  }
  if (!verification.found) {
    return (
      <button
        type="button"
        onClick={onClick}
        title="BIS has no record of this HUID. Click for details / recheck."
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-[hsl(var(--destructive)/0.12)] text-destructive"
      >
        <ShieldX size={12} /> Not in BIS
      </button>
    );
  }
  if (verification.alert) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-[hsl(var(--destructive)/0.15)] text-destructive"
      >
        <ShieldAlert size={12} /> BIS: {verification.bis_status}
      </button>
    );
  }
  if ((verification.mismatches || []).length > 0) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
      >
        <ShieldAlert size={12} /> Mismatch ({verification.mismatches.length})
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title={`Verified against BIS${verification.checked_at ? ` on ${String(verification.checked_at).slice(0, 10)}` : ''}`}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-[hsl(var(--success)/0.12)] text-[hsl(var(--success))]"
    >
      <ShieldCheck size={12} /> BIS ✓
    </button>
  );
}

/* ── Detail modal: BIS record, mismatches, article images (F9) ────────────── */
const FIELD_LABELS = {
  purity: 'Purity', weight_grams: 'Weight (g)', issue_date: 'Issue date', centre: 'Centre',
};

function normalizeCode(value) {
  return String(value || '').trim().toUpperCase();
}

function BisImage({ huid, kind, label }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let objectUrl = null;
    let alive = true;
    (async () => {
      try {
        const res = await get(`/huid-entries/image/${huid}`, { params: { kind }, responseType: 'blob' });
        if (!alive) return;
        objectUrl = URL.createObjectURL(res.data);
        setUrl(objectUrl);
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [huid, kind]);
  if (failed) return null;
  return (
    <div className="flex-1 min-w-[120px]">
      <p className="text-xs text-stone-500 dark:text-stone-400 mb-1">{label}</p>
      {url
        ? <img src={url} alt={`${label} ${huid}`} className="rounded-xl border border-stone-200 w-full object-cover max-h-48" />
        : <div className="rounded-xl border border-stone-200 bg-stone-50 dark:bg-stone-800 h-32 flex items-center justify-center text-stone-400"><ImageIcon size={20} /></div>}
    </div>
  );
}

export function BisDetailModal({
  huid, initial, onClose, onVerified,
  verifyPath, checkPath, checkPiece,
}) {
  const [detail, setDetail] = useState(initial || null);
  const [loading, setLoading] = useState(!initial?.bis && initial?.found !== false);
  const [rechecking, setRechecking] = useState(false);

  // Stock-entry pages pass checkPath (stock.create gated) because staff there
  // may not carry the HUID module that /verify/{huid} requires.
  const verifyUrl = verifyPath || `/huid-entries/verify/${huid}`;
  async function fetchDetail(force) {
    const config = { params: force ? { force: true } : {} };
    if (checkPath) {
      const res = await post(checkPath, { pieces: [{ huid, ...(checkPiece || {}) }] }, config);
      const data = res.data || res;
      return (data.results || {})[normalizeCode(huid)];
    }
    const res = await post(verifyUrl, null, config);
    return res.data || res;
  }

  useEffect(() => {
    // A full record (stored copy) was already provided: show it, no BIS call.
    if (initial?.bis || initial?.found === false) return;
    let alive = true;
    (async () => {
      try {
        const d = await fetchDetail(false);
        if (!alive) return;
        if (d && d.ok === false) throw new Error(d.error || 'BIS verification failed');
        setDetail(d);
        onVerified?.(huid, d);
      } catch (err) {
        if (alive) toast.error(getApiErrorMessage(err, 'BIS verification failed'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
    // verify once per huid; force-recheck goes through recheck()
  }, [huid]);

  async function recheck() {
    setRechecking(true);
    try {
      const d = await fetchDetail(true);
      if (d && d.ok === false) throw new Error(d.error || 'BIS recheck failed');
      setDetail(d);
      onVerified?.(huid, d);
      toast.success('Rechecked with BIS');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'BIS recheck failed'));
    } finally {
      setRechecking(false);
    }
  }

  const bis = detail?.bis;
  const recoveryStatus = detail?.weight_recovery?.status;
  const weightValue = bis == null ? null : (
    bis.weight_grams != null
      ? (bis.weight_source === 'delivery_voucher'
        ? <>{bis.weight_grams} g <span className="text-xs font-normal text-stone-400">· from delivery voucher</span></>
        : `${bis.weight_grams} g`)
      : recoveryStatus === 'not_on_voucher'
        ? 'Not on BIS or voucher'
        : recoveryStatus === 'unavailable'
          ? 'Not recorded by BIS (portal not connected)'
          : 'Not recorded by BIS'
  );
  // Positive confirmation only where a local weight is actually known
  // (stock pages pass checkPiece.weight_grams; HUID Manager does not).
  const localWeight = Number(checkPiece?.weight_grams);
  const weightMatches = !!bis && bis.weight_grams != null
    && Number.isFinite(localWeight) && localWeight > 0
    && !(detail?.mismatches || []).some(m => m.field === 'weight_grams');
  const rows = bis ? [
    ['Product', bis.product], ['Material', bis.material],
    ['Purity', bis.purity_raw], ['Weight', weightValue],
    ['Hallmark date', bis.hallmark_date], ['BIS status', bis.bis_status],
    ['Jeweller', `${bis.jeweller_name} (${bis.jeweller_regno})`],
    ['Outlet', bis.outlet_name], ['AHC', `${bis.ahc_name} (${bis.ahc_regno})`],
    ['Job no', bis.job_no],
  ].filter(([, v]) => v && String(v).trim() && String(v) !== '()') : [];

  return (
    <Modal onClose={onClose} z={80} align="end-mobile" className="md:p-4">
      <div
        className="bg-card w-full md:max-w-lg max-h-[85vh] overflow-y-auto rounded-t-2xl md:rounded-2xl border border-stone-100 dark:border-stone-800 shadow-xl p-5"
        style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold text-lg text-[hsl(var(--success))]">{huid}</span>
            {detail && <BisBadge verification={detail} onClick={() => {}} />}
          </div>
          <button type="button" onClick={onClose} className="text-stone-400 hover:text-stone-600 p-1" aria-label="Close BIS details"><X size={18} /></button>
        </div>

        {loading && <p className="text-sm text-stone-500 py-6 text-center">Checking with BIS…</p>}

        {!loading && detail && !detail.found && (
          <div className="bg-[hsl(var(--destructive)/0.08)] rounded-xl p-4 text-sm text-destructive">
            BIS has no record of this HUID. Double-check the code on the piece. Freshly
            hallmarked items can take a few days to appear in BIS.
          </div>
        )}

        {!loading && detail?.found && (
          <>
            {detail.alert && (
              <div className="bg-[hsl(var(--destructive)/0.1)] border border-[hsl(var(--destructive)/0.3)] rounded-xl p-3 mb-3 text-sm font-medium text-destructive flex items-start gap-2">
                <ShieldAlert size={16} className="flex-shrink-0 mt-0.5" />
                <span>BIS says this piece is "{detail.bis_status}". It should not be sitting in stock.</span>
              </div>
            )}
            {(detail.mismatches || []).length > 0 && (
              <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl p-3 mb-3">
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 mb-1.5">Does not match our records</p>
                {detail.mismatches.map(m => (
                  <p key={m.field} className="text-xs text-amber-800 dark:text-amber-300">
                    {FIELD_LABELS[m.field] || m.field}: ours <strong>{String(m.local)}</strong> · BIS <strong>{String(m.bis)}</strong>
                  </p>
                ))}
              </div>
            )}
            <div className="divide-y divide-stone-100 dark:divide-stone-800">
              {rows.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 py-1.5 text-sm">
                  <span className="text-stone-500 dark:text-stone-400 flex-shrink-0">{label}</span>
                  <span className="text-stone-800 dark:text-stone-100 text-right font-medium">{value}</span>
                </div>
              ))}
            </div>
            {weightMatches && (
              <p className="text-xs text-[hsl(var(--success))] font-medium mt-2 flex items-center gap-1">
                <ShieldCheck size={12} className="flex-shrink-0" /> Weight matches
              </p>
            )}
            {detail.has_images && (
              <div className="flex gap-3 mt-3">
                <BisImage huid={huid} kind="huid" label="HUID mark" />
                <BisImage huid={huid} kind="article" label="Article" />
                <BisImage huid={huid} kind="article2" label="Article 2" />
              </div>
            )}
            <p className="text-xs text-stone-400 mt-3">
              Checked {detail.checked_at ? String(detail.checked_at).slice(0, 16).replace('T', ' ') : ''}{detail.cached ? ' (cached)' : ' (live)'}
            </p>
          </>
        )}

        <button
          type="button"
          onClick={recheck}
          disabled={rechecking || loading}
          className="mt-4 w-full border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 font-medium py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
        >
          <RefreshCw size={14} className={rechecking ? 'animate-spin' : ''} />
          {rechecking ? 'Rechecking…' : 'Recheck with BIS now'}
        </button>
      </div>
    </Modal>
  );
}

/* ── Inline verify result for the Add form (F3) ───────────────────────────── */
export function BisFormResult({ result }) {
  if (!result) return null;
  if (result.error) {
    return (
      <p className="text-xs text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1">
        <ShieldAlert size={12} className="flex-shrink-0" /> {result.error}
      </p>
    );
  }
  if (!result.found) {
    return (
      <p className="text-xs text-destructive font-medium mt-1 flex items-center gap-1">
        <ShieldX size={12} className="flex-shrink-0" /> BIS has no record of {result.huid}. Check the code.
      </p>
    );
  }
  const b = result.bis || {};
  return (
    <p className="text-xs text-[hsl(var(--success))] font-medium mt-1 flex items-center gap-1 flex-wrap">
      <ShieldCheck size={12} className="flex-shrink-0" />
      <span>
        BIS verified · {b.product}{b.weight_grams != null ? ` · ${b.weight_grams}g` : ''} · {b.purity_raw}
        {result.alert ? <span className="text-destructive"> · BIS: {result.bis_status}</span> : null}
      </span>
    </p>
  );
}