import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Minus, Plus, ShieldCheck } from 'lucide-react';
import { MAX_PIECE_COUNT, inferPieceCount, makeHuidSlot, normalizeHuidCode, resizeHuids } from './stockBatchUtils';
import { get } from '../../utils/api';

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
  huidCategoriesProp,
  onChange,
}) {
  const [fetchedCategories, setFetchedCategories] = useState(null);

  useEffect(() => {
    if (huidCategoriesProp != null) return;
    get('/huid-entries/categories')
      .then((res) => {
        const data = res.data ?? res;
        setFetchedCategories(Array.isArray(data) ? data : []);
      })
      .catch(() => setFetchedCategories([]));
  }, [huidCategoriesProp]);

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
            <strong>BIS July 2026 rule:</strong> One or more pieces have a HUID issued on or after 1 July 2026. These pieces will only be billable via the <strong>NJ firm</strong> and will NOT flow into the HUID Manager.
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
        {slots.map((slot, index) => (
          <HuidSlot
            key={index}
            slot={slot}
            index={index}
            count={count}
            grossPerPiece={grossPerPiece}
            huidCategories={huidCategories}
            itemCategory={category}
            onSetSlot={setSlot}
          />
        ))}
      </div>
    </section>
  );
}

/* ── Per-piece HUID slot with HUIDManager-style category autocomplete ──────── */
function HuidSlot({ slot, index, count, grossPerPiece, huidCategories, itemCategory, onSetSlot }) {
  const filled = normalizeHuidCode(slot.huid).length === 6;
  const postJuly = filled && isPostJuly2026(slot.issue_date);

  /* category autocomplete state — mirrors HUIDManager exactly */
  const [catSuggestions, setCatSuggestions] = useState([]);
  const [showCatDrop, setShowCatDrop] = useState(false);
  const [catHighlight, setCatHighlight] = useState(-1);
  const catRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(e) {
      if (catRef.current && !catRef.current.contains(e.target)) setShowCatDrop(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  function handleCatInput(val) {
    onSetSlot(index, 'category', val);
    if (val.trim()) {
      setCatSuggestions(huidCategories.filter((c) => c.toLowerCase().includes(val.toLowerCase())));
    } else {
      setCatSuggestions(huidCategories);
    }
    setShowCatDrop(true);
    setCatHighlight(-1);
  }

  function selectCat(cat) {
    onSetSlot(index, 'category', cat);
    setShowCatDrop(false);
    setCatSuggestions([]);
  }

  function handleCatKeyDown(e) {
    if (!showCatDrop) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setCatHighlight((h) => Math.min(h + 1, catSuggestions.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setCatHighlight((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' && catHighlight >= 0) { e.preventDefault(); selectCat(catSuggestions[catHighlight]); }
    else if (e.key === 'Escape') { setShowCatDrop(false); }
  }

  return (
    <div className={`rounded-xl border p-3 transition ${postJuly ? 'border-[#9B2C3D]/40 bg-red-50/40' : filled ? 'border-[#B58A3A]/60 bg-[#F7EEDB]/60' : 'border-[#E7D9BE] bg-white'}`}>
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

      {/* Row 1: HUID, weight, issued, centre */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">HUID code</span>
          <input
            className={`${slotInput} text-center font-mono font-semibold uppercase tracking-[.18em]`}
            maxLength={6}
            placeholder="6-char"
            value={slot.huid || ''}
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
            onChange={(e) => onSetSlot(index, 'weight_grams', e.target.value)}
            onFocus={(e) => {
              if ((slot.weight_grams === '' || slot.weight_grams == null) && grossPerPiece) {
                onSetSlot(index, 'weight_grams', grossPerPiece);
                requestAnimationFrame(() => e.target.select());
              }
            }}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">Issued</span>
          <input type="date" className={`${slotInput} font-mono text-[12px]`} value={slot.issue_date || ''} onChange={(e) => onSetSlot(index, 'issue_date', e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">Centre</span>
          <select className={slotInput} value={slot.centre || ''} onChange={(e) => onSetSlot(index, 'centre', e.target.value)}>
            <option value="">—</option>
            {CENTRES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </div>

      {/* Row 2: Category — HUIDManager pattern */}
      <div ref={catRef} className="relative mt-2">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">Category</span>
        <input
          type="text"
          autoComplete="off"
          className={`${slotInput} mt-1`}
          placeholder={itemCategory || 'RING, CHAIN, TOPS…'}
          value={slot.category || ''}
          onChange={(e) => handleCatInput(e.target.value)}
          onKeyDown={handleCatKeyDown}
          onFocus={() => {
            const suggestions = slot.category?.trim()
              ? huidCategories.filter((c) => c.toLowerCase().includes(slot.category.toLowerCase()))
              : huidCategories;
            setCatSuggestions(suggestions);
            setShowCatDrop(suggestions.length > 0);
          }}
        />
        {showCatDrop && catSuggestions.length > 0 && (
          <ul className="absolute left-0 right-0 z-30 mt-1 max-h-40 list-none overflow-y-auto rounded-xl border border-[#E7D9BE] bg-white p-1 shadow-[0_8px_24px_-8px_rgba(31,22,18,.18)]" style={{ margin: 0 }}>
            {catSuggestions.map((cat, i) => (
              <li
                key={cat}
                onMouseDown={() => selectCat(cat)}
                onTouchStart={(e) => { e.preventDefault(); selectCat(cat); }}
                className={`cursor-pointer rounded-lg px-3 py-2 text-sm ${i === catHighlight ? 'bg-[#5C0E1B] text-white' : 'text-[#1F1612] hover:bg-[#F5EEDC]'}`}
              >
                {cat}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
