import React, { useId, useMemo, useState } from 'react';
import { AlertTriangle, Check, Database, Minus, Plus, ShieldCheck, X } from 'lucide-react';
import HuidManagerPicker from './HuidManagerPicker';
import { grossWeightPerPiece, MAX_PIECE_COUNT, inferPieceCount, makeHuidSlot, normalizeHuidCode, slotFromHuidManagerEntry, syncHuidSlots } from './stockBatchUtils';

const CENTRES = ['VAB', 'SHREEJI', 'OTHER'];
const BIS_JULY2026_CUTOFF = '2026-07-01';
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
    <section className="relative overflow-hidden rounded-2xl border-2 border-[#B58A3A]/45 bg-[#F7EEDB] p-4 shadow-[0_1px_2px_rgba(31,22,18,.04)] sm:p-5">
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
        <span className="hidden shrink-0 rounded-lg bg-white px-2.5 py-1.5 text-center font-mono text-[11px] text-[#9A8674] ring-1 ring-[#E7D9BE] sm:block">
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
          <div className="flex items-center gap-1 rounded-xl border border-[#E7D9BE] bg-white p-1">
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
    </section>
  );
}

function HuidSlot({ slot, index, count, grossPerPiece, huidCategories, categoriesLoading, categoriesError, itemCategory, enableHuidManagerImport, onOpenManager, onClearManager, onSetSlot }) {
  const categoryListId = useId();
  const filled = normalizeHuidCode(slot.huid).length === 6;
  const importedFromManager = Boolean(slot._huid_manager_entry_id);
  const postJuly = filled && isPostJuly2026(slot.issue_date);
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
          <button type="button" onClick={onOpenManager} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#B58A3A]/40 bg-white px-3 text-xs font-semibold text-[#5C0E1B] transition hover:border-[#B58A3A] hover:bg-[#F7EEDB]">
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
    </div>
  );
}
