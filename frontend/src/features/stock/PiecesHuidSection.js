import React, { useEffect, useState } from 'react';
import { AlertTriangle, Minus, Plus, ShieldCheck, Check } from 'lucide-react';
import { MAX_PIECE_COUNT, inferPieceCount, makeHuidSlot, normalizeHuidCode, resizeHuids } from './stockBatchUtils';
import { get } from '../../utils/api';

const CENTRES = ['VAB', 'SHREEJI', 'OTHER'];
const BIS_JULY2026_CUTOFF = '2026-07-01';
const slotInput = 'w-full rounded-lg border border-[#E7D9BE] bg-white px-2 py-2 text-sm text-[#1F1612] outline-none transition focus:border-[#B58A3A] focus:ring-2 focus:ring-[#B58A3A]/15';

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
  const [fetchedCategories, setFetchedCategories] = useState([]);

  useEffect(() => {
    if (huidCategoriesProp) return;
    get('/huid-entries/categories')
      .then((res) => {
        const data = res.data || res;
        setFetchedCategories(Array.isArray(data) ? data : []);
      })
      .catch(() => setFetchedCategories([]));
  }, [huidCategoriesProp]);

  const huidCategories = huidCategoriesProp || fetchedCategories;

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
        weight_grams: slot.weight_grams || grossPerPiece || '',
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
          const displayWeight = slot.weight_grams !== '' && slot.weight_grams != null
            ? slot.weight_grams
            : (grossPerPiece || '');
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
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <label className="col-span-2 flex flex-col gap-1 sm:col-span-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">HUID code</span>
                  <input className={`${slotInput} text-center font-mono font-semibold uppercase tracking-[.18em]`} maxLength={6} placeholder="6-char" value={slot.huid || ''} onChange={(e) => setSlot(index, 'huid', e.target.value)} />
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
                      if (!slot.weight_grams && grossPerPiece) {
                        setSlot(index, 'weight_grams', grossPerPiece);
                        e.target.select();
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
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9A8674]">Category</span>
                  <input
                    type="text"
                    list="huid-slot-categories"
                    className={slotInput}
                    placeholder={category || 'RING, TOPS...'}
                    value={slot.category || ''}
                    onChange={(e) => setSlot(index, 'category', e.target.value)}
                    onFocus={(e) => {
                      if (!slot.category && category) {
                        setSlot(index, 'category', category);
                        e.target.select();
                      }
                    }}
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>

      <datalist id="huid-slot-categories">
        {huidCategories.map((cat) => <option key={cat} value={cat} />)}
        {category && !huidCategories.includes(category) && <option value={category} />}
      </datalist>
    </section>
  );
}
