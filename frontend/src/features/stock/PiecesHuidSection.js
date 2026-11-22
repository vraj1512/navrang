import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Database, Info, Minus, Plus, ShieldCheck, ShieldX, X } from 'lucide-react';
import { toast } from 'sonner';
import { get, getApiErrorMessage, post } from '../../utils/api';
import { BisBadge, BisDetailModal } from '../../components/huid/BisVerification';
import HuidManagerPicker from './HuidManagerPicker';
import { grossWeightPerPiece, MAX_PIECE_COUNT, inferPieceCount, makeHuidSlot, normalizeHuidCode, slotFromHuidManagerEntry, syncHuidSlots } from './stockBatchUtils';

const CENTRES = ['VAB', 'SHREEJI', 'OTHER'];
const BIS_JULY2026_CUTOFF = '2026-07-01';
const BIS_DEBOUNCE_MS = 400;
const BIS_FIELD_LABELS = { purity: 'Purity', weight_grams: 'Weight (g)', issue_date: 'Issue date', centre: 'Centre' };
const slotInput = 'w-full rounded-lg border border-[#E7D9BE] bg-white px-2 py-2.5 text-sm text-[#1F1612] outline-none transition focus:border-[#B58A3A] focus:ring-2 focus:ring-[#B58A3A]/15';

function isPostJuly2026(issueDate) {
  return Boolean(issueDate && issueDate >= BIS_JULY2026_CUTOFF);
}

export default function PiecesHuidSection({
  pieceCount,
  huids,
  category,
  itemName,
  autoApplied,
  grossWeightGrams,
  purity = '',
  huidCategories = [],
  categoriesLoading = false,
  categoriesError = '',
  enableHuidManagerImport = false,
  huidManagerEntryIdsInUse = [],
  onChange,
  onBisVerified,
}) {
  const count = Math.max(1, Number(pieceCount) || 1);
  const slots = huids && huids.length ? huids : [makeHuidSlot()];
  const autoQty = inferPieceCount(category, itemName);
  const fixedQty = autoQty > 1;
  const showAutoHint = fixedQty && count === autoQty;
  const taggedCount = slots.filter((slot) => normalizeHuidCode(slot.huid).length === 6).length;
  const hasPostJuly = slots.some((slot) => normalizeHuidCode(slot.huid).length === 6 && isPostJuly2026(slot.issue_date));
  const [pickerIndex, setPickerIndex] = useState(null);

  const grossPerPiece = grossWeightPerPiece(grossWeightGrams, count);

  /* ── Live BIS auto-check (per slot) ─────────────────────────────────────
   * A 6-char HUID triggers one debounced check; the result is auto-applied
   * and a compact `_bis` summary rides on the slot so badges survive draft
   * autosave/restore. cleanHuidsForPayload strips it before save. */
  const [bisBusy, setBisBusy] = useState({}); // index -> code currently in flight
  const [detailIndex, setDetailIndex] = useState(null); // slot whose BIS details modal is open
  const [detailInitial, setDetailInitial] = useState(null);
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onBisVerifiedRef = useRef(onBisVerified);
  onBisVerifiedRef.current = onBisVerified;
  const purityRef = useRef(purity);
  purityRef.current = purity;
  const bisTimersRef = useRef({});
  const bisScheduledRef = useRef({});
  const bisFetchedRef = useRef({}); // index -> last code attempted (loop guard)
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      Object.values(bisTimersRef.current).forEach(clearTimeout);
    };
  }, []);

  async function checkSlotWithBis(index, code, force = false) {
    const slot = slotsRef.current[index];
    if (!slot || normalizeHuidCode(slot.huid) !== code) return;
    setBisBusy((prev) => ({ ...prev, [index]: code }));
    try {
      const res = await post('/huid-entries/stock-entry/check', {
        pieces: [{
          huid: code,
          weight_grams: Number(slot.weight_grams) || undefined,
          purity: purityRef.current || undefined,
          issue_date: slot.issue_date || undefined,
          centre: slot.centre || undefined,
        }],
      }, force ? { params: { force: true } } : {});
      if (!aliveRef.current) return;
      // Ignore stale responses when the code changed while in flight.
      const current = slotsRef.current[index];
      if (!current || normalizeHuidCode(current.huid) !== code) return;
      const data = res.data || res;
      const result = (data.results || {})[code];
      if (!result || result.ok === false) {
        toast.error(result?.error || 'BIS verification failed');
        return;
      }
      applyBisResult(index, code, result);
    } catch (err) {
      if (aliveRef.current) toast.error(getApiErrorMessage(err, 'BIS verification failed'));
    } finally {
      if (aliveRef.current) {
        setBisBusy((prev) => (prev[index] === code ? { ...prev, [index]: undefined } : prev));
      }
    }
  }

  // Shared apply path for the auto-check and the details modal's recheck.
  function applyBisResult(index, code, result) {
    const bis = result.found ? (result.bis || {}) : null;
    const bisState = {
      huid: code,
      found: Boolean(result.found),
      alert: Boolean(result.alert),
      bis_status: result.bis_status || '',
      mismatches: result.mismatches || [],
      checked_at: result.checked_at || null,
      has_images: Boolean(result.has_images),
      summary: bis ? {
        product: bis.product || '',
        purity_raw: bis.purity_raw || '',
        weight_grams: bis.weight_grams ?? null,
        hallmark_date: bis.hallmark_date || null,
        touch: bis.touch || null,
      } : null,
    };
    const nextSlots = slotsRef.current.map((existing, i) => {
      if (i !== index) return existing;
      const next = { ...existing, _bis: bisState };
      // Autofill only with values BIS actually carries (HUIDManager pattern).
      if (bis) {
        if (bis.weight_grams != null) {
          next.weight_grams = String(bis.weight_grams);
          next._weight_auto = false;
        }
        if (bis.hallmark_date) next.issue_date = bis.hallmark_date;
        if (bis.centre && bis.centre !== 'OTHER') next.centre = bis.centre;
        if (bis.product && (!String(existing.category || '').trim() || existing._category_auto)) {
          next.category = bis.product.toUpperCase();
          next._category_auto = false;
        }
      }
      return next;
    });
    slotsRef.current = nextSlots;
    onChangeRef.current({ huids: nextSlots });
    if (bis) onBisVerifiedRef.current?.(index, result.bis);
  }

  // Info icon: open the full BIS record. Prefers the server-stored copy
  // (read-only, no BIS call); the modal itself can check/recheck on demand.
  async function openBisDetails(index) {
    const slot = slotsRef.current[index];
    const code = normalizeHuidCode(slot?.huid);
    if (!slot || code.length !== 6) return;
    // Read the stored copy first, then mount the modal with it: mounting with
    // a null initial would make the modal run a live BIS check immediately.
    let stored = null;
    try {
      const res = await get('/huid-entries/stock-entry/verifications', { params: { huids: code } });
      stored = ((res.data || res).verifications || {})[code] || null;
    } catch {
      // No stored copy (or read failed): the modal will run a live check.
    }
    if (!aliveRef.current) return;
    if (normalizeHuidCode(slotsRef.current[index]?.huid) !== code) return;
    setDetailInitial(stored);
    setDetailIndex(index);
  }

  // Debounced auto-fetch. Runs after every render but only schedules when a
  // slot's eligible code is new: autofill writes and restored drafts (slot
  // already carries `_bis` for that code) never re-trigger a fetch.
  useEffect(() => {
    slots.forEach((slot, index) => {
      const code = normalizeHuidCode(slot.huid);
      const eligible = code.length === 6 && !slot._huid_manager_entry_id;
      const done = bisFetchedRef.current[index] === code || (slot._bis && slot._bis.huid === code);
      if (!eligible || done) {
        if (bisScheduledRef.current[index] !== undefined && bisScheduledRef.current[index] !== code) {
          clearTimeout(bisTimersRef.current[index]);
          delete bisScheduledRef.current[index];
        }
        return;
      }
      if (bisScheduledRef.current[index] === code) return;
      clearTimeout(bisTimersRef.current[index]);
      bisScheduledRef.current[index] = code;
      bisTimersRef.current[index] = setTimeout(() => {
        delete bisScheduledRef.current[index];
        bisFetchedRef.current[index] = code;
        checkSlotWithBis(index, code, false);
      }, BIS_DEBOUNCE_MS);
    });
    // Intentionally re-evaluated on every render; refs guard duplicate fetches.
  });

  function setCount(next) {
    const target = fixedQty ? autoQty : Math.max(1, Math.min(MAX_PIECE_COUNT, next));
    const resized = syncHuidSlots(slots, target, { grossWeightGrams, category });
    onChange({ piece_count: target, huids: resized, piece_count_auto: false });
  }

  function setSlot(index, field, value) {
    let nextValue = field === 'huid' ? normalizeHuidCode(value) : value;
    if (field === 'weight_grams' && value === '') nextValue = grossPerPiece || '';
    const nextSlots = slots.map((slot, i) => {
      if (i !== index) return slot;
      return {
        ...slot,
        [field]: nextValue,
        ...(field === 'weight_grams' ? { _weight_auto: value === '' } : {}),
        ...(field === 'category' ? { _category_auto: value === '' } : {}),
      };
    });
    onChange({ huids: nextSlots });
  }

  function importManagerEntry(entry) {
    const nextSlots = slots.map((slot, index) => (
      index === pickerIndex ? slotFromHuidManagerEntry(entry) : slot
    ));
    onChange({ huids: nextSlots });
    setPickerIndex(null);
  }

  function clearManagerEntry(index) {
    const nextSlots = slots.map((slot, slotIndex) => (
      slotIndex === index ? makeHuidSlot() : slot
    ));
    onChange({ huids: nextSlots });
  }

  const selectedPickerSlot = pickerIndex === null ? null : slots[pickerIndex];
  const excludedManagerIds = huidManagerEntryIdsInUse.filter((entryId) => (
    String(entryId) !== String(selectedPickerSlot?._huid_manager_entry_id || '')
  ));

  return (
    <section className="relative overflow-hidden rounded-card border-2 border-[#B58A3A]/45 bg-[#F7EEDB] p-4 shadow-[0_1px_2px_rgba(31,22,18,.04)] sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldCheck size={17} className="text-[#B58A3A]" />
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-[#1F1612]">Pieces &amp; HUID</h3>
              <span className="rounded-full bg-[#5C0E1B] px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest text-[#D8BB7B]">New</span>
            </div>
            <p className="mt-1 text-[11px] leading-snug text-[#9A8674]">Each piece gets its own hallmark HUID. When sold in the second series, these move to the HUID Manager.</p>
          </div>
        </div>
        <span className="hidden shrink-0 rounded-lg bg-card px-2.5 py-1.5 text-center font-mono text-[11px] text-[#9A8674] ring-1 ring-[#E7D9BE] sm:block">
          <span className="font-semibold text-[hsl(var(--success))]">{taggedCount}</span>/{count} tagged
        </span>
      </div>

      {hasPostJuly && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#9B2C3D]/30 bg-[#9B2C3D]/6 px-3 py-2.5 text-[11px] text-[#9B2C3D]">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          <span>
            <strong>BIS July 2026 rule:</strong> One or more pieces have a HUID issued on or after 1 July 2026. They will NOT flow into HUID Manager. An IE1 sale stays blocked until an admin reviews the tag and HUID details and approves that exact bill.
          </span>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9A8674]">Quantity (pieces)</span>
          <div className="flex items-center gap-1 rounded-xl border border-[#E7D9BE] bg-card p-1">
            <button type="button" aria-label="Fewer pieces" disabled={fixedQty} onClick={() => setCount(count - 1)} className="grid h-11 w-11 place-items-center rounded-lg text-[#5C0E1B] transition hover:bg-[#5C0E1B]/8 active:scale-90 disabled:cursor-not-allowed disabled:opacity-35">
              <Minus size={18} />
            </button>
            <span className="w-12 text-center font-mono text-2xl font-semibold tabular-nums text-[#1F1612]">{count}</span>
            <button type="button" aria-label="More pieces" disabled={fixedQty} onClick={() => setCount(count + 1)} className="grid h-11 w-11 place-items-center rounded-lg bg-[#5C0E1B] text-white transition hover:bg-[#76172A] active:scale-90 disabled:cursor-not-allowed disabled:opacity-35">
              <Plus size={18} />
            </button>
          </div>
        </div>
        {showAutoHint && (
          <p className="max-w-[16rem] text-[11px] leading-snug text-[#9A8674]">
            <span className="font-semibold text-[#B58A3A]">{fixedQty ? 'Fixed from category' : 'Auto-set from category'}</span> ({autoQty} for {String(category || '').toLowerCase()}){fixedQty ? ' — hallmark is counted for every piece.' : ' — you can change it.'}
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-2.5">
        {slots.map((slot, index) => (
          <HuidSlot
            key={index}
            slot={slot}
            index={index}
            count={count}
            grossPerPiece={grossPerPiece}
            huidCategories={huidCategories}
            categoriesLoading={categoriesLoading}
            categoriesError={categoriesError}
            itemCategory={category}
            enableHuidManagerImport={enableHuidManagerImport}
            bisBusy={bisBusy[index] === normalizeHuidCode(slot.huid)}
            onVerifyBis={() => {
              const code = normalizeHuidCode(slot.huid);
              bisFetchedRef.current[index] = code;
              checkSlotWithBis(index, code, true);
            }}
            onShowBisDetails={() => openBisDetails(index)}
            onOpenManager={() => setPickerIndex(index)}
            onClearManager={() => clearManagerEntry(index)}
            onSetSlot={setSlot}
          />
        ))}
      </div>

      <HuidManagerPicker
        open={pickerIndex !== null}
        initialPurity={purity}
        initialCategory={selectedPickerSlot?.category || category}
        initialWeight={selectedPickerSlot?.weight_grams || grossPerPiece}
        categories={huidCategories}
        excludedEntryIds={excludedManagerIds}
        lockPurity={['916', '833', '750'].includes(String(purity))}
        onClose={() => setPickerIndex(null)}
        onSelect={importManagerEntry}
      />

      {detailIndex !== null && slots[detailIndex] && (
        <BisDetailModal
          huid={normalizeHuidCode(slots[detailIndex].huid)}
          initial={detailInitial}
          checkPath="/huid-entries/stock-entry/check"
          checkPiece={{
            weight_grams: Number(slots[detailIndex].weight_grams) || undefined,
            purity: purity || undefined,
            issue_date: slots[detailIndex].issue_date || undefined,
            centre: slots[detailIndex].centre || undefined,
          }}
          onClose={() => { setDetailIndex(null); setDetailInitial(null); }}
          onVerified={(huid, d) => {
            const idx = detailIndex;
            if (idx == null || !d || d.ok === false) return;
            if (normalizeHuidCode(slotsRef.current[idx]?.huid) !== normalizeHuidCode(huid)) return;
            applyBisResult(idx, normalizeHuidCode(huid), d);
          }}
        />
      )}
    </section>
  );
}

function HuidSlot({ slot, index, count, grossPerPiece, huidCategories, categoriesLoading, categoriesError, itemCategory, enableHuidManagerImport, bisBusy, onVerifyBis, onShowBisDetails, onOpenManager, onClearManager, onSetSlot }) {
  const categoryListId = useId();
  const code = normalizeHuidCode(slot.huid);
  const filled = code.length === 6;
  const importedFromManager = Boolean(slot._huid_manager_entry_id);
  const postJuly = filled && isPostJuly2026(slot.issue_date);
  const bis = slot._bis && slot._bis.huid === code ? slot._bis : null;
  const bisSummary = bis?.summary || {};
  const categoryOptions = useMemo(() => {
    const values = [slot.category, itemCategory, ...huidCategories]
      .map((value) => String(value || '').trim())
      .filter(Boolean);
    return [...new Set(values)];
  }, [slot.category, itemCategory, huidCategories]);

  return (
    <div className={`rounded-xl border p-3 transition ${postJuly ? 'border-[#9B2C3D]/40 bg-[hsl(var(--destructive)/0.1)]' : filled ? 'border-[#B58A3A]/60 bg-[#F7EEDB]/60' : 'border-[#E7D9BE] bg-white'}`}>
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#5C0E1B]">
          <ShieldCheck size={13} className={postJuly ? 'text-[#9B2C3D]' : 'text-[#B58A3A]'} /> Piece {index + 1} of {count}
        </span>
        <div className="flex items-center gap-1.5">
          {importedFromManager && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F1ECE3] dark:bg-[#2A231D] px-2 py-0.5 text-[10px] font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]">
              <Database size={10} /> HUID Manager
            </span>
          )}
          {filled && !importedFromManager && (
            <BisBadge verification={bis} busy={bisBusy} onClick={onVerifyBis} />
          )}
          {filled && (
            <button
              type="button"
              onClick={onShowBisDetails}
              title="View full BIS certificate details"
              aria-label={`View BIS details for ${code}`}
              className="inline-flex items-center gap-1 rounded-full bg-[#B58A3A]/12 px-2 py-0.5 text-[10px] font-semibold text-[#8A6524] transition hover:bg-[#B58A3A]/25"
            >
              <Info size={11} /> Details
            </button>
          )}
          {postJuly && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#9B2C3D]/10 px-2 py-0.5 text-[10px] font-semibold text-[#9B2C3D]">
              <AlertTriangle size={10} /> NJ only
            </span>
          )}
          {filled
            ? <span className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--success)/0.08)] px-2 py-0.5 text-[10px] font-semibold text-[hsl(var(--success))]"><Check size={10} /> Tagged</span>
            : <span className="rounded-full bg-[#9A8674]/15 px-2 py-0.5 text-[10px] font-medium text-[#9A8674]">Awaiting HUID</span>}
        </div>
      </div>

      {enableHuidManagerImport && (
        <div className="mb-2.5 flex flex-wrap gap-2">
          <button type="button" onClick={onOpenManager} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#B58A3A]/40 bg-card px-3 text-xs font-semibold text-[#5C0E1B] transition hover:border-[#B58A3A] hover:bg-[#F7EEDB]">
            <Database size={14} /> {importedFromManager ? 'Change HUID Manager import' : 'Find in HUID Manager'}
          </button>
          {importedFromManager && (
            <button type="button" onClick={onClearManager} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-[#9B2C3D] hover:bg-[hsl(var(--destructive)/0.08)]">
              <X size={14} /> Clear import
            </button>
          )}
        </div>
      )}

      {/* Row 1: HUID, weight, issued, centre */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">HUID code</span>
          <input
            className={`${slotInput} text-center font-mono font-semibold uppercase tracking-[.18em]`}
            maxLength={6}
            placeholder="6-char"
            value={slot.huid || ''}
            disabled={importedFromManager}
            onChange={(e) => onSetSlot(index, 'huid', e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">Gross wt (g)</span>
          <input
            className={`${slotInput} text-center font-mono`}
            inputMode="decimal"
            type="number"
            step="0.001"
            placeholder={grossPerPiece ? String(grossPerPiece) : '0.000'}
            value={slot.weight_grams ?? ''}
            disabled={importedFromManager}
            onChange={(e) => onSetSlot(index, 'weight_grams', e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">Issued</span>
          <input type="date" disabled={importedFromManager} className={`${slotInput} font-mono text-[12px]`} value={slot.issue_date || ''} onChange={(e) => onSetSlot(index, 'issue_date', e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">Centre</span>
          <select disabled={importedFromManager} className={slotInput} value={slot.centre || ''} onChange={(e) => onSetSlot(index, 'centre', e.target.value)}>
            <option value="">—</option>
            {CENTRES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </div>

      <label className="mt-2 flex flex-col gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">Category</span>
        <input
          className={slotInput}
          list={categoryListId}
          value={slot.category || ''}
          placeholder={categoriesLoading ? 'Loading saved categories...' : 'Choose saved or type a new category'}
          autoComplete="off"
          disabled={importedFromManager}
          onChange={(e) => onSetSlot(index, 'category', e.target.value)}
        />
        <datalist id={categoryListId}>
          {categoryOptions.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
        </datalist>
        {categoriesError && categoryOptions.length === 0 && <span className="text-[10px] text-[#9B2C3D]">{categoriesError}</span>}
      </label>

      {/* BIS result: warn-only, never blocks editing or saving. */}
      {bis && !bis.found && (
        <p className="mt-2 flex items-start gap-1.5 text-[11px] font-medium text-[#9B2C3D]">
          <ShieldX size={12} className="mt-0.5 shrink-0" />
          <span>BIS has no record of {code}. Fresh codes can take a few days to appear in BIS.</span>
        </p>
      )}
      {bis && bis.found && (
        <p className="mt-2 flex items-start gap-1.5 text-[11px] font-medium text-[hsl(var(--success))]">
          <ShieldCheck size={12} className="mt-0.5 shrink-0" />
          <span>
            BIS verified
            {bisSummary.product ? ` · ${bisSummary.product}` : ''}
            {bisSummary.purity_raw ? ` · ${bisSummary.purity_raw}` : ''}
            {bisSummary.weight_grams != null ? ` · BIS ${bisSummary.weight_grams}g` : ''}
            {bisSummary.hallmark_date ? ` · ${bisSummary.hallmark_date}` : ''}
          </span>
        </p>
      )}
      {bis && bis.found && bis.alert && (
        <p className="mt-1 flex items-start gap-1.5 text-[11px] font-semibold text-[#9B2C3D]">
          <AlertTriangle size={12} className="mt-0.5 shrink-0" />
          <span>BIS says this piece is &ldquo;{bis.bis_status}&rdquo;. Double-check it before adding it to stock.</span>
        </p>
      )}
      {bis && bis.found && (bis.mismatches || []).map((m) => (
        <p key={m.field} className="mt-1 flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-400">
          <AlertTriangle size={12} className="mt-0.5 shrink-0" />
          <span>{BIS_FIELD_LABELS[m.field] || m.field}: ours <strong>{String(m.local)}</strong> · BIS <strong>{String(m.bis)}</strong></span>
        </p>
      ))}
    </div>
  );
}
