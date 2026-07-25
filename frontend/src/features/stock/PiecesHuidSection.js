import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, Minus, Plus, ShieldCheck, X } from 'lucide-react';
import { MAX_PIECE_COUNT, inferPieceCount, makeHuidSlot, normalizeHuidCode, resizeHuids } from './stockBatchUtils';
import { get } from '../../utils/api';

const CENTRES = ['VAB', 'SHREEJI', 'OTHER'];
const BIS_JULY2026_CUTOFF = '2026-07-01';
const slotInput = 'w-full rounded-lg border border-[#E7D9BE] bg-white px-2 py-2.5 text-sm text-[#1F1612] outline-none transition focus:border-[#B58A3A] focus:ring-2 focus:ring-[#B58A3A]/15';

function isPostJuly2026(issueDate) {
  return Boolean(issueDate && issueDate >= BIS_JULY2026_CUTOFF);
}

/* ── Chip category picker ──────────────────────────────────────────────────
   Shows existing HUID-manager categories as tappable chips.
   Falls back to a plain text input if you type something not in the list.
   Works on iOS Safari (no datalist needed).
*/
function CategoryPicker({ value, onChange, suggestions, placeholder }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    function handleOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, []);

  const filtered = suggestions.filter((s) =>
    !query || s.toLowerCase().includes(query.toLowerCase())
  );

  function pick(cat) {
    onChange(cat);
    setQuery('');
    setOpen(false);
  }

  function handleInputChange(e) {
    setQuery(e.target.value);
    onChange(e.target.value);
    if (!open) setOpen(true);
  }

  function handleClear() {
    onChange('');
    setQuery('');
  }

  return (
    <div ref={ref} className="relative">
      <div className="flex items-center gap-1 rounded-lg border border-[#E7D9BE] bg-white transition focus-within:border-[#B58A3A] focus-within:ring-2 focus-within:ring-[#B58A3A]/15">
        <input
          type="text"
          className="min-w-0 flex-1 rounded-lg bg-transparent px-2 py-2.5 text-sm text-[#1F1612] outline-none"
          placeholder={placeholder || 'RING…'}
          value={value || query}
          onChange={handleInputChange}
          onFocus={() => setOpen(true)}
        />
        {value
          ? <button type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); handleClear(); }} className="grid h-8 w-7 shrink-0 place-items-center text-[#9A8674] hover:text-[#5C0E1B]"><X size={13} /></button>
          : <button type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); setOpen((v) => !v); }} className="grid h-8 w-7 shrink-0 place-items-center text-[#9A8674]"><ChevronDown size={13} className={open ? 'rotate-180' : ''} /></button>}
      </div>

      {open && filtered.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-[50] mt-1 max-h-40 overflow-y-auto rounded-xl border border-[#E7D9BE] bg-white shadow-[0_8px_24px_-8px_rgba(31,22,18,.18)]">
          {filtered.map((cat) => (
            <button
              key={cat}
              type="button"
              onMouseDown={(e) => { e.preventDefault(); pick(cat); }}
              onTouchStart={(e) => { e.preventDefault(); pick(cat); }}
              className={'flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm transition hover:bg-[#F5EEDC] '
                + (value === cat ? 'font-semibold text-[#5C0E1B] bg-[#F5EEDC]' : 'text-[#1F1612]')}
            >
              {value === cat && <Check size={13} className="shrink-0 text-[#5C0E1B]" />}
              {cat}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function PiecesHuidSection({
  pieceCount,
  huids,
  category,
  itemName,
  autoApplied,
  grossWeightGrams,
  huidCategoriesProp,
  onChange,
}) {
  const [fetchedCategories, setFetchedCategories] = useState(null);

  useEffect(() => {
    // Only fetch internally if parent hasn't provided the prop (null/undefined)
    if (huidCategoriesProp != null) return;
    get('/huid-entries/categories')
      .then((res) => {
        const data = res.data ?? res;
        setFetchedCategories(Array.isArray(data) ? data : []);
      })
      .catch(() => setFetchedCategories([]));
  }, [huidCategoriesProp]);

  // huidCategoriesProp can be [] (loaded but empty) or null (not provided by parent)
  const huidCategories = huidCategoriesProp != null ? huidCategoriesProp : (fetchedCategories ?? []);

  const count = Math.max(1, Number(pieceCount) || 1);
  const slots = huids && huids.length ? huids : [makeHuidSlot()];
  const autoQty = inferPieceCount(category, itemName);
  const showAutoHint = autoApplied && autoQty > 1 && count === autoQty;
  const taggedCount = slots.filter((slot) => normalizeHuidCode(slot.huid).length === 6).length;
  const hasPostJuly = slots.some((slot) => normalizeHuidCode(slot.huid).length === 6 && isPostJuly2026(slot.issue_date));

  const grossNum = Number(grossWeightGrams) || 0;
  const grossPerPiece = count > 0 && grossNum > 0 ? Number((grossNum / count).toFixed(3)) : 0;

  function setCount(next) {
    const target = Math.max(1, Math.min(MAX_PIECE_COUNT, next));
    const resized = resizeHuids(slots, target).map((slot, i) => {
      if (i < slots.length) return slot;
      return {
        ...slot,
        category: slot.category || category || '',
        weight_grams: slot.weight_grams !== '' && slot.weight_grams != null ? slot.weight_grams : (grossPerPiece || ''),
      };
    });
    onChange({ piece_count: target, huids: resized, piece_count_auto: false });
  }

  function setSlot(index, field, value) {
    const nextValue = field === 'huid' ? normalizeHuidCode(value) : value;
    const nextSlots = slots.map((slot, i) => (i === index ? { ...slot, [field]: nextValue } : slot));
    onChange({ huids: nextSlots });
  }

  return (
    <section className="relative overflow-hidden rounded-2xl border-2 border-[#B58A3A]/45 bg-gradient-to-br from-[#F7EEDB] via-[#FFFDF8] to-[#FFFDF8] p-4 shadow-[0_1px_2px_rgba(31,22,18,.04)] sm:p-5">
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
          <span className="font-semibold text-emerald-600">{taggedCount}</span>/{count} tagged
        </span>
      </div>

      {hasPostJuly && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#9B2C3D]/30 bg-[#9B2C3D]/6 px-3 py-2.5 text-[11px] text-[#9B2C3D]">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          <span>
            <strong>BIS July 2026 rule:</strong> One or more pieces have a HUID issued on or after 1 July 2026. BIS now registers the item image on their portal. These pieces will only be billable via the <strong>NJ firm</strong> and will NOT flow into the HUID Manager.
          </span>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9A8674]">Quantity (pieces)</span>
          <div className="flex items-center gap-1 rounded-xl border border-[#E7D9BE] bg-white p-1">
            <button type="button" aria-label="Fewer pieces" onClick={() => setCount(count - 1)} className="grid h-11 w-11 place-items-center rounded-lg text-[#5C0E1B] transition hover:bg-[#5C0E1B]/8 active:scale-90">
              <Minus size={18} />
            </button>
            <span className="w-12 text-center font-mono text-2xl font-semibold tabular-nums text-[#1F1612]">{count}</span>
            <button type="button" aria-label="More pieces" onClick={() => setCount(count + 1)} className="grid h-11 w-11 place-items-center rounded-lg bg-[#5C0E1B] text-white transition hover:bg-[#76172A] active:scale-90">
              <Plus size={18} />
            </button>
          </div>
        </div>
        {showAutoHint && (
          <p className="max-w-[16rem] text-[11px] leading-snug text-[#9A8674]">
            <span className="font-semibold text-[#B58A3A]">Auto-set from category</span> ({autoQty} for {String(category || '').toLowerCase()}) — you can change it.
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-2.5">
        {slots.map((slot, index) => {
          const filled = normalizeHuidCode(slot.huid).length === 6;
          const postJuly = filled && isPostJuly2026(slot.issue_date);
          return (
            <div key={index} className={`rounded-xl border p-3 transition ${postJuly ? 'border-[#9B2C3D]/40 bg-red-50/40' : filled ? 'border-[#B58A3A]/60 bg-[#F7EEDB]/60' : 'border-[#E7D9BE] bg-white'}`}>
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#5C0E1B]">
                  <ShieldCheck size={13} className={postJuly ? 'text-[#9B2C3D]' : 'text-[#B58A3A]'} /> Piece {index + 1} of {count}
                </span>
                <div className="flex items-center gap-1.5">
                  {postJuly && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#9B2C3D]/10 px-2 py-0.5 text-[10px] font-semibold text-[#9B2C3D]">
                      <AlertTriangle size={10} /> NJ only
                    </span>
                  )}
                  {filled
                    ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700"><Check size={10} /> Tagged</span>
                    : <span className="rounded-full bg-[#9A8674]/15 px-2 py-0.5 text-[10px] font-medium text-[#9A8674]">Awaiting HUID</span>}
                </div>
              </div>

              {/* HUID + Weight row */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">HUID code</span>
                  <input
                    className={`${slotInput} text-center font-mono font-semibold uppercase tracking-[.18em]`}
                    maxLength={6}
                    placeholder="6-char"
                    value={slot.huid || ''}
                    onChange={(e) => setSlot(index, 'huid', e.target.value)}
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
                    onChange={(e) => setSlot(index, 'weight_grams', e.target.value)}
                    onFocus={(e) => {
                      if ((slot.weight_grams === '' || slot.weight_grams == null) && grossPerPiece) {
                        setSlot(index, 'weight_grams', grossPerPiece);
                        requestAnimationFrame(() => e.target.select());
                      }
                    }}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">Issued</span>
                  <input type="date" className={`${slotInput} font-mono text-[12px]`} value={slot.issue_date || ''} onChange={(e) => setSlot(index, 'issue_date', e.target.value)} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">Centre</span>
                  <select className={slotInput} value={slot.centre || ''} onChange={(e) => setSlot(index, 'centre', e.target.value)}>
                    <option value="">—</option>
                    {CENTRES.map((centre) => <option key={centre} value={centre}>{centre}</option>)}
                  </select>
                </label>
              </div>

              {/* Category row — custom picker works on iOS */}
              <div className="mt-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">Category</span>
                  <CategoryPicker
                    value={slot.category || ''}
                    onChange={(v) => setSlot(index, 'category', v)}
                    suggestions={huidCategories.length > 0 ? huidCategories : (category ? [category] : [])}
                    placeholder={category || 'RING, TOPS…'}
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
