import React, { useCallback, useEffect, useMemo, useRef, useState, memo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArchiveRestore, ArrowLeft, Check, ChevronRight, Gem, Loader2, Plus, Printer, RotateCcw, ShieldCheck, Tag, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '../../components/AppLayout';
import ConfirmDialog from '../../components/ConfirmDialog';
import { useAuth } from '../../contexts/AuthContext';
import useAutoDraft from '../../hooks/useAutoDraft';
import { del, get, getApiErrorMessage, post, put } from '../../utils/api';
import { getImageKey } from '../../utils/imageUtils';
import StockImageField from './StockImageField';
import PiecesHuidSection from './PiecesHuidSection';
import HallmarkStatusSection from './HallmarkStatusSection';
import {
  PURITY_PRESETS, applyPurityPreset, applySupplierWastage, buildStockPayload, computeNetWeight,
  getStockRowIssues, getTagPrintDecision, huidManagerEntryIds, huidPurityForStockTouch, inferPhysicalPieceCount, isCopperCoreRow, isSilverRow, loadCatalogSuggestions, makeBatchId, makeBlankStockRow,
  makeHuidSlot, normalizeRestoredBatchRows, prepareImportedHuidSlots, removeBatchDraftRow, saveCatalogEntry, supplierTagFieldsFromUrls, supplierTagUrlsFromItem, supplierWastageFor, syncHuidSlots,
  purityPatchFromBisTouch,
} from './stockBatchUtils';
import { ADDON_TYPES, COMMON_ADDONS, HALLMARK_RATE_PER_PIECE, MORE_ADDON_TYPES, makeAddon, recalcAddon } from './posAddons';
import useHuidCategories from './useHuidCategories';

// ── shared field class mirrors OpenDesign .field token ──────────────────────
const F = 'w-full rounded-xl border border-[#E7D9BE] bg-[#FFFDF8] px-3 text-sm text-[#1F1612] outline-none transition focus:border-[#B58A3A] focus:ring-2 focus:ring-[#B58A3A]/15 aria-invalid:border-[#9B2C3D] aria-invalid:ring-2 aria-invalid:ring-[#9B2C3D]/15 disabled:cursor-not-allowed disabled:bg-[#FBF8F1] disabled:opacity-80';
const Fh = F + ' h-11';
const selectF = Fh + ' appearance-none bg-[image:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'14\' height=\'14\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%239A8674\' stroke-width=\'2.4\'%3E%3Cpolyline points=\'6 9 12 15 18 9\'/%3E%3C/svg%3E")] bg-no-repeat bg-[right_0.8rem_center] pr-9';

const fmt = (n, d = 3) => (Number.isFinite(+n) ? (+n).toFixed(d) : (0).toFixed(d));
function rowFromMunim(p) {
  const rawHuids = (p.huids || []).filter((h) => h.huid);
  const effectivePieceCount = inferPhysicalPieceCount({ ...p, huids: rawHuids });
  const huidSlots = prepareImportedHuidSlots(rawHuids, effectivePieceCount, {
    grossWeightGrams: p.gross_weight_grams,
    category: p.category,
  });
  return makeBlankStockRow({
    item_name: p.item_name || '',
    category: p.category || '',
    subcategory: p.subcategory || '',
    metal: p.metal || 'Gold',
    purity: p.purity || PURITY_PRESETS[0].purity,
    touch: p.touch || PURITY_PRESETS[0].touch,
    supplier_purity: p.supplier_purity || PURITY_PRESETS[0].supplierPurity,
    wastage_percent: p.wastage_percent ?? '',
    wastage_auto_filled: false,
    gross_weight_grams: p.gross_weight_grams ?? '',
    less_weight_grams: p.less_weight_grams ?? '',
    packaging_weight_grams: p.packaging_weight_grams ?? '',
    melting_ghat_grams: p.melting_ghat_grams ?? '',
    making_code: p.making_code || '',
    making_charges: p.making_charges ?? '',
    making_charge_type: p.making_charge_type || 'Fixed',
    making_charge_rate: p.making_charge_rate ?? p.making_charges ?? '',
    size: p.size || '',
    addons: (p.addons || []).map((a) => ({
      addon_type: a.addon_type || 'Other',
      label: a.label || a.addon_type || 'Stone',
      quantity: Number(a.quantity) || 1,
      weight: Number(a.weight) || 0,
      rate: Number(a.rate) || 0,
      amount: Number(a.amount) || 0,
    })),
    piece_count: effectivePieceCount,
    piece_count_auto: false,
    huids: huidSlots.length ? huidSlots : [makeHuidSlot()],
    hallmark_state: rawHuids.length ? 'huid_done' : (p.hallmark_state || 'stamped_no_huid'),
    has_bis_hallmark: !!p.has_bis_hallmark,
    status: 'in_stock',
    location: p.location || 'showroom',
    notes: p.notes || '',
    print_selected: true,
  });
}

function Lbl({ children, required, optional }) {
  return (
    <span className="text-[.72rem] font-semibold uppercase tracking-[.06em] text-[#9A8674]">
      {children}{required && <span className="ml-0.5 text-[#9B2C3D]">*</span>}
      {optional && <span className="ml-1 font-normal normal-case tracking-normal text-[#B09B89]">optional</span>}
    </span>
  );
}
function Field({ label, required, optional, hint, children, className }) {
  return (
    <label className={'flex flex-col gap-1.5 ' + (className || '')}>
      <Lbl required={required} optional={optional}>{label}</Lbl>
      {children}
      {hint && <span className="text-[.72rem] text-[#9A8674] leading-snug">{hint}</span>}
    </label>
  );
}
function SectionHead({ n, title, sub, badge }) {
  return (
    <div className="flex items-start gap-3">
      {n != null && <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#5C0E1B]/8 font-mono text-[.72rem] font-semibold text-[#5C0E1B]">{n}</span>}
      <div className="flex-1">
        <div className="flex items-center flex-wrap gap-2">
          <h3 className="text-[1.05rem] font-semibold text-[#1F1612] leading-none">{title}</h3>
          {badge}
        </div>
        {sub && <p className="mt-1 text-[.8rem] text-[#9A8674] leading-snug">{sub}</p>}
      </div>
    </div>
  );
}

function statusTone(s) {
  if (s === 'created') return 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]';
  if (s === 'failed') return 'border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] text-destructive';
  if (s === 'saving') return 'border-border bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]';
  return 'border-[#E7D9BE] bg-white text-[#5C4A3F]';
}

// ── Item sidebar card ──────────────────────────────────────────────────────
const ItemCard = memo(function ItemCard({ row, index, active, onSelect }) {
  const net = computeNetWeight(row);
  const isCreated = row.create_status === 'created';
  const isFailed = row.create_status === 'failed';
  return (
    <button
      type="button"
      onClick={() => onSelect(index)}
      aria-label={`Edit item ${index + 1}: ${row.item_name || 'New item'}`}
      className={`group relative w-full rounded-card border p-3.5 text-left transition-colors ${active ? 'border-[#5C0E1B] bg-[#FFFDF8] shadow-[0_1px_3px_rgba(31,22,18,.05),0_18px_40px_-24px_rgba(74,10,21,.22)] ring-1 ring-[#5C0E1B]/20' : statusTone(row.create_status) + ' hover:border-[#B58A3A] hover:bg-[#FFFDF8]'}`}
    >
      {active && <span className="absolute left-0 top-3.5 h-8 w-1 rounded-r-full bg-[#5C0E1B]" />}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-mono text-[.72rem] font-semibold text-[#9A8674]">{index + 1}.</span>
          <span className="truncate text-[.98rem] font-semibold text-[#1F1612]">{row.item_name || 'New item'}</span>
        </div>
        {isCreated
          ? <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[hsl(var(--success))] text-white"><Check size={13} strokeWidth={2.6} /></span>
          : isFailed
            ? <span className="h-2 w-2 shrink-0 rounded-full bg-[#9B2C3D] mt-1" />
            : <span className="shrink-0 rounded-full bg-[#B58A3A]/12 px-1.5 py-0.5 text-[.6rem] font-semibold uppercase tracking-wide text-[#B58A3A]">Draft</span>}
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 text-[.76rem] text-[#9A8674]">
        <span className="truncate">{row.category || 'No category'}</span>
        <span className="text-[#E7D9BE]">·</span>
        <span className="font-mono text-[#1F1612]/80">{fmt(row.gross_weight_grams || 0, 2)}g</span>
      </div>
      <div className="mt-2 flex items-center gap-2 text-[.68rem] text-[#9A8674]">
        <span className="rounded-md bg-[#5C0E1B]/6 px-1.5 py-0.5 font-mono text-[#5C0E1B]">{row.purity}</span>
        <span className="font-mono">net {fmt(net, 2)}g</span>
        <span className="ml-auto inline-flex items-center gap-1 font-mono text-[#B58A3A]">
          <ShieldCheck size={11} strokeWidth={2} />{row.piece_count || 1}
        </span>
      </div>
      {row.create_error ? <p className="mt-1.5 text-[10px] text-[#9B2C3D] truncate">{row.create_error}</p> : null}
    </button>
  );
});

// ── Extra charges (addon rows) ──────────────────────────────────────────────
function ExtraCharges({ row, onAddAddon, onUpdateAddon, onRemoveAddon }) {
  const [more, setMore] = useState(false);
  const addons = row.addons || [];
  const total = addons.reduce((sum, a) => sum + (parseFloat(a.amount) || 0), 0);
  return (
    <section>
      <SectionHead n="4" title="Extra charges" sub="Diamonds, stones, hallmark & special labour." />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {COMMON_ADDONS.map((name) => (
          <button key={name} type="button" onClick={() => onAddAddon(name)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#E7D9BE] bg-[#FFFDF8] px-3 py-2 text-[.8rem] font-semibold text-[#5C0E1B] transition hover:border-[#B58A3A] hover:bg-[#B58A3A]/8 active:scale-95">
            <Plus size={13} strokeWidth={2.4} />{name}
          </button>
        ))}
        <div className="relative">
          <button type="button" onClick={() => setMore((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#E7D9BE] bg-[#FFFDF8] px-3 py-2 text-[.8rem] font-semibold text-[#1F1612]/70 transition hover:border-[#B58A3A] active:scale-95">
            More <ChevronRight size={13} strokeWidth={2.4} className={more ? 'rotate-90' : ''} />
          </button>
          {more && (
            <div className="absolute z-20 mt-1.5 w-44 overflow-hidden rounded-xl border border-[#E7D9BE] bg-[#FFFDF8] shadow-[0_24px_60px_-28px_rgba(74,10,21,.35)]">
              {MORE_ADDON_TYPES.map((t) => (
                <button key={t.type} type="button" onClick={() => { onAddAddon(t.type); setMore(false); }}
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-[#1F1612] transition hover:bg-[#B58A3A]/10">
                  <Plus size={13} strokeWidth={2.2} className="text-[#B58A3A]" />{t.type}
                </button>
              ))}
            </div>
          )}
        </div>
        {total > 0 && <span className="ml-auto font-mono text-sm font-semibold text-[#5C0E1B]">₹{total.toLocaleString('en-IN')}</span>}
      </div>
      {addons.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {addons.map((addon, i) => {
            const meta = ADDON_TYPES.find((t) => t.type === addon.addon_type) || ADDON_TYPES[ADDON_TYPES.length - 1];
            return (
              <div key={i} className="flex flex-wrap items-end gap-2 rounded-xl border border-[#E7D9BE] bg-[#FFFDF8]/70 p-2.5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#B58A3A]/12 text-[#B58A3A]"><Gem size={16} /></span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-[.62rem] uppercase tracking-wide text-[#9A8674]">Charge</span>
                  <input className={Fh + ' font-medium'} value={addon.label ?? addon.addon_type} onChange={(e) => onUpdateAddon(i, 'label', e.target.value)} />
                </div>
                {meta.hasQty && <div className="flex flex-col gap-1"><span className="text-[.62rem] uppercase text-[#9A8674]">Qty</span><input type="number" min="1" disabled={addon.addon_type === 'Hallmark'} className={F + ' h-10 w-14 px-2 font-mono disabled:bg-stone-100 disabled:text-stone-500 dark:disabled:text-stone-400'} value={addon.quantity} onChange={(e) => onUpdateAddon(i, 'quantity', e.target.value)} /></div>}
                {meta.hasWeight && <div className="flex flex-col gap-1"><span className="text-[.62rem] uppercase text-[#9A8674]">Wt(g)</span><input type="number" step="0.001" className={F + ' h-10 w-16 px-2 font-mono'} value={addon.weight} onChange={(e) => onUpdateAddon(i, 'weight', e.target.value)} /></div>}
                {(meta.hasQty || meta.hasWeight) && <div className="flex flex-col gap-1"><span className="text-[.62rem] uppercase text-[#9A8674]">Rate</span><input type="number" disabled={addon.addon_type === 'Hallmark'} className={F + ' h-10 w-20 px-2 font-mono disabled:bg-stone-100 disabled:text-stone-500 dark:disabled:text-stone-400'} value={addon.rate} onChange={(e) => onUpdateAddon(i, 'rate', e.target.value)} /></div>}
                <div className="flex flex-col gap-1"><span className="text-[.62rem] uppercase text-[#9A8674]">Amount ₹</span><input type="number" disabled={addon.addon_type === 'Hallmark'} className={F + ' h-10 w-24 px-2 font-mono font-semibold disabled:bg-stone-100 disabled:text-stone-500 dark:disabled:text-stone-400'} value={addon.amount} onChange={(e) => onUpdateAddon(i, 'amount', parseFloat(e.target.value) || 0)} /></div>
                <button type="button" aria-label="Remove" onClick={() => onRemoveAddon(i)} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-[#9A8674] transition hover:bg-[#9B2C3D]/10 hover:text-[#9B2C3D]"><X size={16} strokeWidth={2.2} /></button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

// ── Item editor (right panel) ──────────────────────────────────────────────
function ItemEditor({ row, index, rowCount, supplier, isAdmin, onPurityChange, onCategoryBlur, onUpdateRow, onUpdatePieces, onBisVerified, onAddAddon, onUpdateAddon, onRemoveAddon, onRequestRemove, onAttemptReview, reviewAttempted, canReview, imagesRequired, issues, huidCategories, huidCategoriesLoading, huidCategoriesError, huidManagerEntryIdsInUse }) {
  const net = computeNetWeight(row);
  const issueFields = new Set((issues || []).map((issue) => issue.field));
  const missing = (issues || []).map((issue) => issue.label);
  const nameInvalid = reviewAttempted && issueFields.has('item_name');
  const catInvalid = reviewAttempted && issueFields.has('category');
  const grossInvalid = reviewAttempted && issueFields.has('gross_weight_grams');
  const photoInvalid = reviewAttempted && issueFields.has('image_urls');

  return (
    <article className="overflow-hidden rounded-3xl border border-[#E7D9BE] bg-[#FFFDF8] shadow-[0_1px_3px_rgba(31,22,18,.05),0_18px_40px_-24px_rgba(74,10,21,.22)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE5D2] bg-[#FFFDF8] px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#5C0E1B] font-mono text-sm font-semibold text-white">{(row.item_name || 'I')[0].toUpperCase()}</span>
          <div>
            <p className="text-[1.05rem] font-semibold leading-none text-[#1F1612]">{row.item_name || 'New item'}</p>
            <p className="mt-1 text-[.72rem] text-[#9A8674]">Item {index + 1} of {rowCount} · one stock tag for this item</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {row.create_status === 'created' && <span className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--success)/0.08)] px-2.5 py-1 text-[.7rem] font-semibold text-[hsl(var(--success))]"><Check size={12} strokeWidth={3} />Saved</span>}
          {onRequestRemove && row.create_status !== 'created' && (
            <button
              type="button"
              onClick={onRequestRemove}
              className="grid h-9 w-9 place-items-center rounded-lg text-[#9B2C3D] transition hover:bg-[#9B2C3D]/10"
              aria-label={`Delete item ${index + 1}`}
              title="Delete this item from the batch"
            >
              <Trash2 size={17} />
            </button>
          )}
        </div>
      </div>

      <div className="space-y-6 p-5">
        {row.create_error && <div className="rounded-xl border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] px-3 py-2.5 text-sm text-destructive">{row.create_error}</div>}

        {/* 1 · What is this item */}
        <section>
          <SectionHead n="1" title="What is this item?" />
          <Field label="Metal" required>
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#E7D9BE] bg-[#FBF8F1] p-1">
              <button type="button" onClick={() => onUpdateRow('metal', 'Gold')}
                className={`rounded-lg py-2 text-sm font-semibold transition ${!isSilverRow(row) ? 'bg-[#B58A3A] text-white shadow-sm' : 'text-[#9A8674] hover:text-[#1F1612]'}`}>
                Gold
              </button>
              <button type="button" onClick={() => onUpdateRow('metal', 'Silver')}
                className={`rounded-lg py-2 text-sm font-semibold transition ${isSilverRow(row) ? 'bg-[#9A8674] text-white shadow-sm' : 'text-[#9A8674] hover:text-[#1F1612]'}`}>
                Silver
              </button>
            </div>
          </Field>
          <div className="mt-3 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Item name" required>
              <input list="batch-item-names" className={Fh} aria-invalid={nameInvalid || undefined} placeholder="Ladies Ring" value={row.item_name} onChange={(e) => onUpdateRow('item_name', e.target.value)} />
            </Field>
            <Field label="Category" required>
              <input list="batch-categories" className={Fh} aria-invalid={catInvalid || undefined} placeholder="Ring" value={row.category} onChange={(e) => onUpdateRow('category', e.target.value)} onBlur={() => onCategoryBlur(row)} />
            </Field>
            <Field label="Subcategory">
              <input className={Fh} value={row.subcategory} onChange={(e) => onUpdateRow('subcategory', e.target.value)} placeholder="Ladies Ring" />
            </Field>
            {isSilverRow(row) ? (
              <>
                <Field label="Selling purity %" required hint="e.g. 90 = 90% of chorsa rate">
                  <div className="relative">
                    <input type="number" min="1" max="100" step="0.01" className={Fh + ' pr-7'} value={row.purity} onChange={(e) => onUpdateRow('purity', e.target.value)} placeholder="90" />
                    <span className="absolute bottom-3 right-3 text-sm text-[#9A8674]">%</span>
                  </div>
                </Field>
                <Field label="Touch %" required hint="e.g. 70, 71, 80, 82">
                  <div className="relative">
                    <input type="number" min="1" max="100" step="1" className={Fh + ' pr-7'} value={row.touch} onChange={(e) => onUpdateRow('touch', e.target.value)} placeholder="70" />
                    <span className="absolute bottom-3 right-3 text-sm text-[#9A8674]">%</span>
                  </div>
                </Field>
                <Field label="Melting %" required hint="Purchase price basis (e.g. 60, 65, 70)">
                  <div className="relative">
                    <input type="number" min="1" max="100" step="1" className={Fh + ' pr-7'} value={row.melting} onChange={(e) => onUpdateRow('melting', e.target.value)} placeholder="60" />
                    <span className="absolute bottom-3 right-3 text-sm text-[#9A8674]">%</span>
                  </div>
                </Field>
              </>
            ) : (
              <Field label="Supplier purity" optional hint="92 → 916 · 84 → 833 · 75 → 750">
                <select className={selectF} value={row.supplier_purity} onChange={(e) => onPurityChange(e.target.value)}>
                  {PURITY_PRESETS.map((p) => <option key={p.supplierPurity} value={p.supplierPurity}>{p.label}</option>)}
                </select>
              </Field>
            )}
            <Field label="Wastage %" optional hint={supplier ? 'From this supplier' : 'Auto-fills after choosing a supplier'}>
              <div className="relative">
                <input type="number" min="0" step="0.1" className={Fh + ' pr-7'} value={row.wastage_percent} onChange={(e) => onUpdateRow('wastage_percent', e.target.value)} placeholder="4" />
                <span className="absolute bottom-3 right-3 text-sm text-[#9A8674]">%</span>
              </div>
            </Field>
            <Field label="Size">
              <input className={Fh} value={row.size} onChange={(e) => onUpdateRow('size', e.target.value)} placeholder="12 / S / M / L" />
            </Field>
          </div>
        </section>

        {!isSilverRow(row) && !isCopperCoreRow(row) && (
          <>
            {/* 2 · Pieces & HUID */}
            <PiecesHuidSection
              pieceCount={row.piece_count}
              huids={row.huids}
              category={row.category}
              itemName={row.item_name}
              autoApplied={row.piece_count_auto !== false}
              grossWeightGrams={row.gross_weight_grams}
              purity={huidPurityForStockTouch(row.touch)}
              huidCategories={huidCategories}
              categoriesLoading={huidCategoriesLoading}
              categoriesError={huidCategoriesError}
              enableHuidManagerImport
              huidManagerEntryIdsInUse={huidManagerEntryIdsInUse}
              onBisVerified={onBisVerified}
              onChange={onUpdatePieces}
            />

            {/* 2b · Hallmark status */}
            <HallmarkStatusSection
              hallmarkState={row.hallmark_state || 'stamped_no_huid'}
              hasBisHallmark={!!row.has_bis_hallmark}
              huids={row.huids}
              onChange={onUpdatePieces}
            />
          </>
        )}
        {!isSilverRow(row) && isCopperCoreRow(row) && (
          <div className="rounded-xl border border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-4 py-3 text-sm text-[#7A591D] dark:text-[#C89B4B]">
            Copper Core Pipe bangles do not use HUID in this stock workflow. Copper weight is excluded from gold net weight.
          </div>
        )}

        {/* 3 · Weight & making */}
        <section>
          <SectionHead n="3" title={isSilverRow(row) ? 'Weight' : 'Weight & making'} />
          <div className="mt-3 grid grid-cols-2 gap-3.5 sm:grid-cols-5">
            <Field label="Gross (g)" required>
              <input type="number" min="0" step="0.001" className={Fh + ' font-mono'} aria-invalid={grossInvalid || undefined} placeholder="0.000" value={row.gross_weight_grams} onChange={(e) => onUpdateRow('gross_weight_grams', e.target.value)} />
            </Field>
            <Field label="Less (g)">
              <input type="number" min="0" step="0.001" className={Fh + ' font-mono'} placeholder="0.000" value={row.less_weight_grams} onChange={(e) => onUpdateRow('less_weight_grams', e.target.value)} />
            </Field>
            <Field label="Packaging (g)">
              <input type="number" min="0" step="0.001" className={Fh + ' font-mono'} placeholder="0.000" value={row.packaging_weight_grams} onChange={(e) => onUpdateRow('packaging_weight_grams', e.target.value)} />
            </Field>
            <Field label="Melting ghat (g)">
              <input type="number" min="0" step="0.001" className={Fh + ' font-mono'} placeholder="0.000" value={row.melting_ghat_grams} onChange={(e) => onUpdateRow('melting_ghat_grams', e.target.value)} />
            </Field>
            <div className="flex flex-col justify-between rounded-xl bg-[#5C0E1B] p-3 text-white shadow-[0_1px_2px_rgba(31,22,18,.04),0_8px_24px_-12px_rgba(31,22,18,.14)]">
              <span className="text-[.62rem] font-semibold uppercase tracking-widest text-[#D8BB7B]">Net weight</span>
              <span className="font-mono text-2xl font-semibold leading-none">{fmt(net)}<span className="ml-1 text-xs font-normal text-white/60">g</span></span>
            </div>
          </div>
          <label className="mt-3 flex cursor-pointer items-center gap-2 text-[.8rem] text-[#5C4A3F]">
            <input
              type="checkbox"
              checked={!!row.use_og_weight}
              onChange={(e) => onUpdateRow('use_og_weight', e.target.checked)}
              className="h-4 w-4 accent-[#5C0E1B]"
            />
            <span className="font-medium">Save OG weight</span>
            <span className="text-[#9A8674]">(actual metal weight without bed — for your hisab, not used on tags or bills)</span>
          </label>
          {row.use_og_weight && (
            <div className="mt-2 max-w-xs">
              <Field label="OG Net weight (g)" hint="True weight without bed/stones, e.g. 16.410">
                <input type="number" min="0" step="0.001" className={Fh + ' font-mono'} placeholder="0.000" value={row.og_net_weight_grams} onChange={(e) => onUpdateRow('og_net_weight_grams', e.target.value)} />
              </Field>
            </div>
          )}
          {!isSilverRow(row) && (
            <div className="mt-3.5 grid grid-cols-2 gap-3.5 sm:max-w-2xl">
              <Field label="Making code" optional>
                <input className={Fh + ' font-mono'} placeholder="AJ9.5" value={row.making_code} onChange={(e) => onUpdateRow('making_code', e.target.value)} />
              </Field>
              <Field label={row.making_charge_type === '/g' ? 'Making charge (Rs./g)' : row.making_charge_type === '%' ? 'Making charge (% of metal)' : 'Making charge (Rs. total)'} hint={row.making_charge_type === '/g' ? 'POS charges this rate on the rounded making weight.' : undefined}>
                <div className="flex h-11 items-center gap-2 rounded-xl border border-[#E7D9BE] bg-[#FFFDF8] px-3">
                  <span className="font-mono text-[#9A8674]">₹</span>
                  <input type="number" min="0" step="0.01" className="w-full bg-transparent text-sm font-mono outline-none" placeholder="0" value={row.making_charge_rate || row.making_charges} onChange={(e) => { onUpdateRow('making_charges', e.target.value); onUpdateRow('making_charge_rate', e.target.value); }} />
                </div>
              </Field>
              {isAdmin && <Field label="Making method"><select className={selectF} value={row.making_charge_type} onChange={(e) => onUpdateRow('making_charge_type', e.target.value)}><option value="/g">Per gram</option><option value="Fixed">Fixed total</option><option value="%">% of metal value</option></select></Field>}
            </div>
          )}
        </section>

        {/* 4 · Extra charges */}
        {!isSilverRow(row) && <ExtraCharges row={row} onAddAddon={onAddAddon} onUpdateAddon={onUpdateAddon} onRemoveAddon={onRemoveAddon} />}

        {/* 5 · Photos */}
        <section>
          <SectionHead n="5" title="Photos" sub={imagesRequired ? 'Jewellery photo is required. Supplier tag photos are optional.' : 'Photos are optional.'} />
          <div className="mt-3 grid gap-5 md:grid-cols-2">
            <StockImageField
              label="Jewellery photo"
              required={imagesRequired}
              invalid={photoInvalid}
              multiple
              deleteOnRemove={row.create_status !== 'created'}
              value={row.image_urls}
              rotations={row.image_rotations || []}
              onChange={(v) => onUpdateRow('image_urls', v)}
              onRotationsChange={(v) => onUpdateRow('image_rotations', v)}
            />
            <StockImageField
              label="Supplier tag photo"
              showOptional
              multiple
              max={2}
              deleteOnRemove={row.create_status !== 'created'}
              value={supplierTagUrlsFromItem(row)}
              rotations={row.supplier_tag_image_rotations || []}
              onChange={(urls) => onUpdateRow(supplierTagFieldsFromUrls(urls))}
              onRotationsChange={(v) => onUpdateRow('supplier_tag_image_rotations', v)}
            />
          </div>
        </section>

        {/* Footer */}
        <div className="flex flex-col gap-3 border-t border-[#EFE5D2] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className={'flex items-center gap-1.5 text-[.8rem] ' + (missing.length ? 'text-[#9B2C3D]' : 'text-[hsl(var(--success))]')} aria-live="polite">
            {missing.length
              ? <><AlertTriangle size={14} strokeWidth={2.2} />Complete: {missing.join(', ')}</>
              : <><Check size={14} strokeWidth={2.2} />This item is ready to review</>}
          </p>
          <button type="button" onClick={onAttemptReview}
            className={'inline-flex h-12 items-center justify-center gap-2 rounded-xl px-6 text-sm font-semibold transition active:scale-[.99] ' + (canReview ? 'bg-[#5C0E1B] text-white shadow-[0_1px_2px_rgba(31,22,18,.04),0_8px_24px_-12px_rgba(31,22,18,.14)] hover:bg-[#76172A]' : 'bg-[#5C0E1B]/25 text-white/80 hover:bg-[#5C0E1B]/35')}>
            Review {rowCount} item{rowCount !== 1 ? 's' : ''} <ChevronRight size={17} />
          </button>
        </div>
      </div>
    </article>
  );
}

// ── Main export ────────────────────────────────────────────────────────────
export default function StockBatchEntry() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const imagesRequired = !isAdmin;

  const routeMunimRef = useMemo(() => new URLSearchParams(location.search).get('munim_ref'), [location.search]);
  const initialMunimPrefill = location.state?.munimPrefill || null;
  const [munimRef] = useState(() => location.state?.munimRef || routeMunimRef || null);
  const isMunimImport = Boolean(munimRef);

  const [munimPrefill, setMunimPrefill] = useState(initialMunimPrefill);
  const [suppliers, setSuppliers] = useState([]);
  const [supplierId, setSupplierId] = useState('');
  const [batchFields, setBatchFields] = useState(() => ({
    batch_id: makeBatchId(), supplier_batch: '', po_number: '',
    declared_gross_weight_grams: '', expected_item_count: '', discrepancy_reason: '',
  }));
  const [rows, setRows] = useState(() => [initialMunimPrefill ? rowFromMunim(initialMunimPrefill) : makeBlankStockRow()]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [reviewAttempted, setReviewAttempted] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removeCandidateIndex, setRemoveCandidateIndex] = useState(null);
  const [saveProgress, setSaveProgress] = useState({ completed: 0, total: 0 });
  const [itemNameSuggestions] = useState(() => loadCatalogSuggestions('item_name'));
  const [categorySuggestions] = useState(() => loadCatalogSuggestions('category'));
  const { categories: huidCategories, loading: huidCategoriesLoading, error: huidCategoriesError, rememberCategories } = useHuidCategories();

  const supplier = useMemo(() => suppliers.find((s) => String(s.id) === String(supplierId)), [suppliers, supplierId]);
  const activeRow = rows[activeIndex] || rows[0];
  const totalGross = useMemo(() => rows.reduce((sum, r) => sum + (Number(r.gross_weight_grams) || 0), 0), [rows]);
  const totalNet = useMemo(() => rows.reduce((sum, r) => sum + computeNetWeight(r), 0), [rows]);
  const printDecisions = useMemo(() => rows.map(getTagPrintDecision), [rows]);
  const huidManagerEntryIdsInUse = useMemo(
    () => rows.flatMap((row) => huidManagerEntryIds(row.huids)),
    [rows],
  );
  const selectedPrintCount = printDecisions.filter((decision) => decision.selected).length;
  const declaredGross = String(batchFields.declared_gross_weight_grams ?? '').trim() === ''
    ? null
    : Number(batchFields.declared_gross_weight_grams);
  const grossDifference = declaredGross === null ? null : Number((totalGross - declaredGross).toFixed(3));
  const expectedItemCount = Number(batchFields.expected_item_count) || null;
  const reconciliationMismatch = (
    (grossDifference !== null && Math.abs(grossDifference) >= 0.0005)
    || (expectedItemCount !== null && expectedItemCount !== rows.length)
  );
  const reconciliationIssue = reconciliationMismatch && !String(batchFields.discrepancy_reason || '').trim()
    ? 'Enter a discrepancy reason before saving this batch'
    : '';
  const rowIssues = useMemo(() => rows.map((row) => getStockRowIssues(row, { imagesRequired })), [rows, imagesRequired]);
  const invalidRows = useMemo(() => rowIssues
    .map((issues, i) => ({ i, issues, err: issues[0]?.message || '' }))
    .filter((entry) => entry.err), [rowIssues]);
  const allValid = invalidRows.length === 0 && !reconciliationIssue;
  const draftPageKey = useMemo(
    () => `stock_batch_${munimRef ? `import_${encodeURIComponent(munimRef)}` : 'new'}`,
    [munimRef],
  );

  const restoreDraft = useCallback((draft) => {
    if (draft.munimPrefill) setMunimPrefill(draft.munimPrefill);
    if (draft.supplierId !== undefined) setSupplierId(draft.supplierId);
    if (draft.batchFields) setBatchFields(draft.batchFields);
    if (draft.rows?.length) {
      const restoredRows = normalizeRestoredBatchRows(draft.rows);
      if (!restoredRows.length) return;
      setRows(restoredRows);
      setActiveIndex(Math.max(0, Math.min(Number(draft.activeIndex) || 0, restoredRows.length - 1)));
    }
  }, []);

  const { clearDraft, restoreStatus, restoreAvailableDraft, discardAvailableDraft } = useAutoDraft(
    draftPageKey,
    user?.id,
    { munimPrefill, supplierId, batchFields, rows, activeIndex },
    restoreDraft,
    {
      enabled: Boolean(user?.id),
      ttlHours: 24 * 7,
      intervalMs: 5000,
      restoreMode: 'manual',
      saveOnChange: true,
      changeDelayMs: 350,
    },
  );

  useEffect(() => {
    if (!munimRef || munimPrefill || !['empty', 'expired', 'error', 'discarded'].includes(restoreStatus)) return undefined;
    let active = true;
    get(`/stock-import/${encodeURIComponent(munimRef)}`)
      .then((res) => {
        if (!active) return;
        const data = res.data || res;
        if (!data?.prefill) return;
        setMunimPrefill(data.prefill);
        setRows([rowFromMunim(data.prefill)]);
        setActiveIndex(0);
      })
      .catch(() => toast.error('Could not reload this old stock product'));
    return () => { active = false; };
  }, [munimRef, munimPrefill, restoreStatus]);

  useEffect(() => {
    get('/suppliers?page=1&page_size=100')
      .then((res) => {
        const data = res.data || res;
        const list = data.items || (Array.isArray(data) ? data : []);
        setSuppliers(list);
        const wanted = (munimPrefill?.munim_supplier || '').trim().toLowerCase();
        if (wanted) {
          const match = list.find((s) => String(s.name || '').trim().toLowerCase() === wanted);
          if (match) setSupplierId((current) => current || String(match.id));
        }
      })
      .catch(() => {});
  }, [munimPrefill]);

  useEffect(() => {
    if (!['empty', 'expired', 'error', 'discarded'].includes(restoreStatus)) return undefined;
    let active = true;
    get('/stock/batch/next')
      .then((res) => {
        const data = res.data || res;
        if (active && data?.batch_id) setBatchFields((p) => ({ ...p, batch_id: data.batch_id }));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [restoreStatus]);

  useEffect(() => {
    if (!reviewOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [reviewOpen]);

  const updateRow = useCallback((key, value) => {
    const patch = (key && typeof key === 'object' && !Array.isArray(key)) ? key : { [key]: value };
    if (typeof patch.item_name === 'string') patch.item_name = patch.item_name.toUpperCase();
    if (typeof patch.category === 'string') patch.category = patch.category.toUpperCase();
    setRows((prev) => prev.map((r, i) => {
      if (i !== activeIndex) return r;
      if (Object.prototype.hasOwnProperty.call(patch, 'metal')) {
        const next = makeBlankStockRow({ metal: patch.metal });
        // Preserve common descriptive/weight fields the user already typed.
        next.item_name = r.item_name;
        next.category = r.category;
        next.subcategory = r.subcategory;
        next.size = r.size;
        next.gross_weight_grams = r.gross_weight_grams;
        next.less_weight_grams = r.less_weight_grams;
        next.packaging_weight_grams = r.packaging_weight_grams;
        next.melting_ghat_grams = r.melting_ghat_grams;
        next.use_og_weight = r.use_og_weight || Number(r.og_net_weight_grams) > 0;
        next.og_net_weight_grams = r.og_net_weight_grams;
        next.image_urls = r.image_urls;
        next.image_rotations = r.image_rotations;
        next.supplier_tag_image_url = r.supplier_tag_image_url;
        next.supplier_tag_image_urls = r.supplier_tag_image_urls;
        next.supplier_tag_image_rotations = r.supplier_tag_image_rotations;
        next.notes = r.notes;
        next.piece_count = inferPhysicalPieceCount(next);
        return next;
      }
      const next = {
        ...r,
        ...patch,
        ...(Object.prototype.hasOwnProperty.call(patch, 'wastage_percent') ? { wastage_auto_filled: false } : {}),
      };
      const keys = Object.keys(patch);
      if (keys.includes('item_name') || keys.includes('category')) {
        next.piece_count = inferPhysicalPieceCount(next);
      }
      if (keys.some((field) => ['item_name', 'category', 'gross_weight_grams'].includes(field)) && !isSilverRow(next)) {
        next.huids = syncHuidSlots(next.huids, next.piece_count, {
          grossWeightGrams: next.gross_weight_grams,
          category: next.category,
        });
      }
      const pieceCount = Math.max(1, Number(next.piece_count) || 1);
      next.addons = (next.addons || []).map((addon) => addon.addon_type === 'Hallmark'
        ? { ...addon, quantity: pieceCount, rate: HALLMARK_RATE_PER_PIECE, amount: pieceCount * HALLMARK_RATE_PER_PIECE }
        : addon);
      return next;
    }));
    if (patch.item_name) saveCatalogEntry('item_name', patch.item_name);
    if (patch.category) saveCatalogEntry('category', patch.category);
  }, [activeIndex]);

  const updatePieces = useCallback((patch) => {
    setRows((prev) => prev.map((r, i) => {
      if (i !== activeIndex) return r;
      const next = { ...r, ...patch };
      const pieceCount = Math.max(1, Number(next.piece_count) || 1);
      next.addons = (next.addons || []).map((addon) => addon.addon_type === 'Hallmark'
        ? { ...addon, quantity: pieceCount, rate: HALLMARK_RATE_PER_PIECE, amount: pieceCount * HALLMARK_RATE_PER_PIECE }
        : addon);
      return next;
    }));
  }, [activeIndex]);

  const changePurity = useCallback((sp) => {
    setRows((prev) => prev.map((r, i) => i === activeIndex ? applyPurityPreset(r, sp, supplier) : r));
  }, [activeIndex, supplier]);

  // BIS live check auto-fill: adopt the certificate purity on the active row
  // when it maps to a canonical POS preset and differs from the current one.
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const applyBisPurity = useCallback((_slotIndex, bis) => {
    if (!bis?.touch) return;
    const patch = purityPatchFromBisTouch(rowsRef.current[activeIndex] || {}, bis.touch);
    if (!patch) return;
    setRows((prev) => prev.map((r, i) => (i === activeIndex ? { ...r, ...patch } : r)));
    toast.info(`Purity set to ${patch.purity} (${patch.touch}) from the BIS certificate`);
  }, [activeIndex]);

  const applyCategoryDefaults = useCallback(async (row) => {
    const metal = row?.metal || 'Gold';
    const category = String(row?.category || '').trim();
    if (!category) return;
    try {
      const res = await get('/stock/category-defaults', { params: { metal, category } });
      const def = res?.data?.default || res?.default || null;
      if (!def) return;
      setRows((prev) => prev.map((r, i) => {
        if (i !== activeIndex) return r;
        const next = { ...r };
        if (def.melting_ghat_grams != null && !String(next.melting_ghat_grams || '').trim()) {
          next.melting_ghat_grams = def.melting_ghat_grams;
        }
        if (def.wastage_percent != null && !String(next.wastage_percent || '').trim()) {
          next.wastage_percent = def.wastage_percent;
          next.wastage_auto_filled = false;
        }
        if (isSilverRow(next) && def.purity != null && def.purity !== '') {
          next.purity = def.purity;
          next.touch = def.purity;
        }
        return next;
      }));
    } catch { /* no default or network issue — keep current values */ }
  }, [activeIndex]);

  const changeSupplier = useCallback((id) => {
    const s = suppliers.find((x) => String(x.id) === String(id));
    setSupplierId(id);
    setRows((prev) => prev.map((row) => applySupplierWastage(row, s)));
  }, [suppliers]);

  const addAddon = useCallback((type) => {
    setRows((prev) => prev.map((r, i) => {
      if (i !== activeIndex) return r;
      if (type === 'Hallmark' && (r.addons || []).some((addon) => addon.addon_type === 'Hallmark')) return r;
      const addons = [...(r.addons || []), makeAddon(type, r.piece_count)];
      return {
        ...r,
        addons,
        ...(isCopperCoreRow({ addons }) ? { huids: [], huid: '', hallmark_state: 'stamped_no_huid', has_bis_hallmark: false } : {}),
      };
    }));
  }, [activeIndex]);

  const updateAddon = useCallback((idx, field, value) => {
    setRows((prev) => prev.map((r, i) => {
      if (i !== activeIndex) return r;
      const addons = r.addons.map((a, ai) => ai === idx ? recalcAddon(a, field, value) : a);
      const copperCore = isCopperCoreRow({ addons });
      return {
        ...r,
        addons,
        ...(copperCore ? { huids: [], huid: '', hallmark_state: 'stamped_no_huid', has_bis_hallmark: false } : {}),
      };
    }));
  }, [activeIndex]);

  const removeAddon = useCallback((idx) => {
    setRows((prev) => prev.map((r, i) => i === activeIndex ? { ...r, addons: r.addons.filter((_, ai) => ai !== idx) } : r));
  }, [activeIndex]);

  const addItem = useCallback(() => {
    const base = makeBlankStockRow({ metal: activeRow?.metal || 'Gold' });
    const newRow = isSilverRow(base) ? base : applySupplierWastage(base, supplier, '92');
    setRows((prev) => [...prev, newRow]);
    setActiveIndex(rows.length);
  }, [rows.length, supplier, activeRow]);

  const requestRemoveItem = useCallback(() => {
    if (activeRow?.create_status === 'created') {
      toast.error('This item is already saved. Delete it from Stock Items instead.');
      return;
    }
    setRemoveCandidateIndex(activeIndex);
  }, [activeIndex, activeRow]);

  const confirmRemoveItem = useCallback(() => {
    const result = removeBatchDraftRow(rows, activeIndex, removeCandidateIndex);
    if (!result.removed) {
      toast.error('This item cannot be removed from the draft');
      return;
    }

    const removedImages = [
      ...(Array.isArray(result.removed.image_urls) ? result.removed.image_urls : []),
      ...supplierTagUrlsFromItem(result.removed),
    ].filter(Boolean);
    removedImages.forEach((url) => {
      const imageKey = getImageKey(url);
      if (!imageKey) return;
      del(`/upload/${encodeURIComponent(imageKey)}`).catch(() => {
        toast.error('Item removed, but one uploaded photo could not be cleaned up');
      });
    });

    const clearedOnlyItem = result.rows.length === 0;
    const clearedMetal = result.removed?.metal || 'Gold';
    const nextRows = clearedOnlyItem
      ? [isSilverRow({ metal: clearedMetal }) ? makeBlankStockRow({ metal: clearedMetal }) : applySupplierWastage(makeBlankStockRow({ metal: clearedMetal }), supplier, '92')]
      : result.rows;
    setRows(nextRows);
    setActiveIndex(clearedOnlyItem ? 0 : result.activeIndex);
    setReviewAttempted(false);
    setRemoveCandidateIndex(null);
    toast.success(clearedOnlyItem ? 'Item cleared' : 'Item removed from batch');
  }, [rows, activeIndex, removeCandidateIndex, supplier]);

  const setPrintSelection = useCallback((index, selected) => {
    setRows((prev) => prev.map((row, rowIndex) => rowIndex === index ? { ...row, print_selected: selected } : row));
  }, []);

  const selectRecommended = useCallback(() => {
    setRows((prev) => prev.map((row) => ({ ...row, print_selected: getTagPrintDecision({ ...row, print_selected: null }).recommended })));
  }, []);

  const selectAllForPrint = useCallback(() => {
    setRows((prev) => prev.map((row) => ({ ...row, print_selected: true })));
  }, []);

  const clearPrintSelection = useCallback(() => {
    setRows((prev) => prev.map((row) => ({ ...row, print_selected: false })));
  }, []);

  const attemptReview = useCallback(() => {
    setReviewAttempted(true);
    if (allValid) {
      setReviewOpen(true);
      return;
    }
    const firstInvalid = invalidRows[0];
    if (firstInvalid) {
      setActiveIndex(firstInvalid.i);
      toast.error(firstInvalid.err);
    } else if (reconciliationIssue) {
      toast.error(reconciliationIssue);
    }
  }, [allValid, invalidRows, reconciliationIssue]);

  const save = useCallback(async (queueSelected) => {
    if (!allValid) { toast.error('Fix required fields before saving'); return; }
    setSaving(true);
    const pendingCount = rows.filter((row) => row.create_status !== 'created').length;
    setSaveProgress({ completed: 0, total: pendingCount });
    let failed = 0;
    let lastTag = null;
    const createdTags = new Map(
      rows.map((row, index) => [index, row.create_status === 'created' ? row.created_tag_number : null]),
    );
    let completed = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row.create_status === 'created') continue;
      setRows((prev) => prev.map((r, idx) => idx === i ? { ...r, create_status: 'saving', create_error: '' } : r));
      try {
        const payload = buildStockPayload(row, batchFields, supplier);
        const res = await post('/stock', payload, {
          headers: { 'Idempotency-Key': row.idempotency_key },
        });
        const created = res.data || res;
        rememberCategories(payload.huids.map((slot) => slot.category));
        lastTag = created.tag_number;
        createdTags.set(i, created.tag_number);
        setRows((prev) => prev.map((r, idx) => idx === i ? { ...r, create_status: 'created', created_tag_number: created.tag_number, create_error: '' } : r));
        saveCatalogEntry('item_name', row.item_name);
        saveCatalogEntry('category', row.category);
      } catch (err) {
        failed++;
        const message = getApiErrorMessage(err, 'Save failed');
        setRows((prev) => prev.map((r, idx) => idx === i ? { ...r, create_status: 'failed', create_error: message } : r));
      } finally {
        completed++;
        setSaveProgress({ completed, total: pendingCount });
      }
    }

    let queuedCount = 0;
    let printQueueFailures = [];
    if (queueSelected) {
      const selectedTags = rows
        .map((row, index) => getTagPrintDecision(row).selected ? Number(createdTags.get(index)) : null)
        .filter((tagNumber) => Number.isFinite(tagNumber) && tagNumber > 0);
      if (selectedTags.length) {
        try {
          const response = await post('/stock/print-queue/bulk', { tag_numbers: selectedTags });
          const result = response.data || response;
          queuedCount = (result.queued || []).length;
          printQueueFailures = result.failed || [];
        } catch (error) {
          printQueueFailures = selectedTags.map((tagNumber) => ({
            tag_number: tagNumber,
            detail: getApiErrorMessage(error, 'Could not queue print job'),
          }));
        }
      }
    }

    if (!isMunimImport) {
      try {
        await put(`/stock/batches/${encodeURIComponent(batchFields.batch_id)}`, {
          declared_gross_weight_grams: declaredGross,
          expected_item_count: expectedItemCount,
          discrepancy_reason: String(batchFields.discrepancy_reason || '').trim() || null,
        });
      } catch (error) {
        toast.error(getApiErrorMessage(error, 'Stock saved, but batch reconciliation could not be recorded'));
      }
    }
    setSaving(false);
    if (queuedCount) toast.success(`${queuedCount} selected tag${queuedCount === 1 ? '' : 's'} queued in item order`);
    if (printQueueFailures.length) toast.error(`${printQueueFailures.length} selected tag${printQueueFailures.length === 1 ? '' : 's'} could not be queued`);
    if (failed) {
      toast.error(`${failed} item${failed !== 1 ? 's' : ''} failed — red rows show the error`);
      return;
    }
    clearDraft({ suspend: true });
    if (munimRef && lastTag) {
      try {
        await post(`/stock-import/${encodeURIComponent(munimRef)}/imported`, { tag_number: Number(lastTag) });
      } catch {
        toast.message('Saved, but could not update the import list — it may show again.');
      }
      toast.success(`Imported as tag #${lastTag}`);
      setReviewOpen(false);
      setTimeout(() => navigate('/stock/import'), 900);
      return;
    }
    toast.success(`${rows.length} item${rows.length !== 1 ? 's' : ''} saved${queueSelected ? ` · ${queuedCount} queued` : ' without printing'}`);
    setReviewOpen(false);
    setTimeout(() => navigate(`/stock/batches/${encodeURIComponent(batchFields.batch_id)}`), 900);
  }, [allValid, rows, batchFields, supplier, navigate, munimRef, clearDraft, rememberCategories, isMunimImport, declaredGross, expectedItemCount]);

  return (
    <>
    <AppLayout hideBottomNavigation>
      <div className="min-h-screen bg-[#FBF8F1]">
        {/* Maroon header */}
        <header className="sticky top-0 z-30 border-b border-[#E7D9BE] bg-[#5C0E1B] text-white">
          <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-3 px-4 py-3.5 md:px-6">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => navigate(isMunimImport ? '/stock/import' : '/stock')} className="grid h-10 w-10 shrink-0 place-items-center rounded-full transition hover:bg-white/10" aria-label={isMunimImport ? 'Back to old stock import' : 'Back to stock'}>
                <ArrowLeft size={20} />
              </button>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#D8BB7B]">{isMunimImport ? 'Old stock import' : 'Add stock'}</p>
                <h1 className="text-lg font-semibold leading-tight sm:text-xl">{isMunimImport ? 'Review selected product' : 'Add one item or a full batch'}</h1>
              </div>
            </div>
            <div className="hidden rounded-xl border border-white/15 px-3 py-2 text-right md:block">
              <div className="text-[10px] uppercase tracking-wider text-[#D8BB7B]">{isMunimImport ? 'Old code' : 'Batch'}</div>
              <div className="font-mono text-xs">{isMunimImport ? (munimPrefill?.munim_barcode || munimRef) : batchFields.batch_id}</div>
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-[1600px] px-4 py-5 pb-28 md:px-6 md:py-6 md:pb-6">
          {isMunimImport && (
            <section className="mb-4 flex items-start gap-3 rounded-card border border-[#D9C394] bg-[#F7EEDB] p-4 text-[#5C4A3F]">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#5C0E1B] text-white"><ArchiveRestore size={19} /></span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-[#1F1612]">{munimPrefill?.item_name || 'Selected old stock product'}</p>
                <p className="mt-0.5 text-sm leading-snug">Review the prefilled details. Only fields marked with * must be completed before importing.</p>
              </div>
            </section>
          )}

          {/* Batch fields */}
          <section className="mb-5 grid gap-3 overflow-hidden rounded-card border border-[#E7D9BE] bg-card p-4 shadow-[0_12px_30px_rgba(73,43,18,.06)] md:grid-cols-3 md:gap-4">
            <Field label="Supplier">
              <select
                className={selectF}
                value={supplierId}
                onChange={(e) => changeSupplier(e.target.value)}
              >
                <option value="">Choose supplier</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Supplier batch / bill number">
              <input className={Fh} placeholder="JUL-24-RINGS" value={batchFields.supplier_batch} onChange={(e) => setBatchFields((p) => ({ ...p, supplier_batch: e.target.value }))} />
            </Field>
            <Field label="Purchase order">
              <input className={Fh} placeholder="Optional" value={batchFields.po_number} onChange={(e) => setBatchFields((p) => ({ ...p, po_number: e.target.value }))} />
            </Field>
            {!isMunimImport && <Field label="Supplier declared gross (g)" optional hint="Example: total written on the 140g supplier lot">
              <input type="number" min="0" step="0.001" className={Fh + ' font-mono'} placeholder="140.000" value={batchFields.declared_gross_weight_grams} onChange={(e) => setBatchFields((p) => ({ ...p, declared_gross_weight_grams: e.target.value }))} />
            </Field>}
            {!isMunimImport && <Field label="Expected item count" optional>
              <input type="number" min="1" max="500" step="1" className={Fh + ' font-mono'} placeholder="80" value={batchFields.expected_item_count} onChange={(e) => setBatchFields((p) => ({ ...p, expected_item_count: e.target.value }))} />
            </Field>}
            {!isMunimImport && <Field label="Discrepancy reason" optional hint="Required only when entered weight or count does not match">
              <input className={Fh} placeholder="Explain supplier or scale difference" value={batchFields.discrepancy_reason} onChange={(e) => setBatchFields((p) => ({ ...p, discrepancy_reason: e.target.value }))} />
            </Field>}
          </section>

          {/* Summary strip */}
          <div className="mb-5 grid grid-cols-2 overflow-hidden rounded-card border border-[#E7D9BE] bg-card md:grid-cols-5 shadow-card">
            <div className="p-3 md:p-4"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Items</div><div className="font-mono text-xl font-semibold">{rows.length}</div></div>
            <div className="border-l border-[#E7D9BE] p-3 md:p-4"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Gross</div><div className="font-mono text-xl font-semibold">{fmt(totalGross, 3)}g</div></div>
            <div className="border-t border-[#E7D9BE] p-3 md:border-l md:border-t-0 md:p-4"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Difference</div><div className={`font-mono text-xl font-semibold ${grossDifference !== null && Math.abs(grossDifference) >= 0.0005 ? 'text-[#9B2C3D]' : 'text-[hsl(var(--success))]'}`}>{grossDifference === null ? '—' : `${grossDifference >= 0 ? '+' : ''}${fmt(grossDifference, 3)}g`}</div></div>
            <div className="border-l border-t border-[#E7D9BE] p-3 md:border-t-0 md:p-4"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Selected tags</div><div className="font-mono text-xl font-semibold text-[#5C0E1B]">{selectedPrintCount}</div></div>
            <div className="col-span-2 border-t border-[#E7D9BE] p-3 md:col-span-1 md:border-l md:border-t-0 md:p-4"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Net</div><div className="font-mono text-xl font-semibold">{fmt(totalNet, 3)}g</div></div>
          </div>

          {/* Validation banner */}
          {reviewAttempted && !allValid && (
            <div className="mb-5 flex flex-col gap-2 rounded-card border border-[#9B2C3D]/30 bg-[#9B2C3D]/6 px-4 py-3.5 text-sm sm:flex-row sm:items-center sm:justify-between" role="alert">
              <div className="flex items-start gap-2.5">
                <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[#9B2C3D]" />
                <p><span className="font-semibold text-[#9B2C3D]">{isMunimImport ? 'Product needs attention. ' : 'Batch needs attention. '}</span>
                  {invalidRows[0]?.err || reconciliationIssue}{invalidRows.length > 1 ? ` · ${invalidRows.length - 1} more item${invalidRows.length > 2 ? 's' : ''}` : ''}
                </p>
              </div>
              {invalidRows.length > 0 && invalidRows[0].i !== activeIndex && (
                <button type="button" onClick={() => setActiveIndex(invalidRows[0].i)} className="shrink-0 text-sm font-semibold text-[#5C0E1B] underline decoration-[#B58A3A] underline-offset-4">Open next draft</button>
              )}
            </div>
          )}

          {/* Two-column layout */}
          <div className="grid gap-5 lg:grid-cols-[18rem_1fr]">
            {/* Item list sidebar */}
            <aside className="lg:sticky lg:top-[72px] lg:self-start">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9A8674]">{isMunimImport ? 'Selected product' : 'Items in batch'}</span>
                <span className="font-mono text-[.72rem] text-[#9A8674]">{rows.length}</span>
              </div>
              <div className="flex flex-col gap-2 lg:max-h-[62vh] lg:overflow-y-auto lg:flex-col overflow-x-hidden">
                {rows.map((r, i) => (
                  <ItemCard key={r.client_id} row={r} index={i} active={activeIndex === i} onSelect={setActiveIndex} />
                ))}
                {!munimRef && <button type="button" onClick={addItem}
                  className="min-w-[12rem] rounded-card border-2 border-dashed border-[#B58A3A]/50 bg-card px-4 py-3 text-sm font-semibold text-[#5C0E1B] transition hover:border-[#B58A3A] hover:bg-[#B58A3A]/8 active:scale-[.99] lg:min-w-0 lg:py-3.5 shadow-card">
                  <Plus size={15} className="mr-1.5 inline-block" />Add another item
                </button>}
              </div>
            </aside>

            {/* Active item editor */}
            {activeRow && (
              <ItemEditor
                row={activeRow}
                index={activeIndex}
                rowCount={rows.length}
                supplier={supplier}
                isAdmin={isAdmin}
                onPurityChange={changePurity}
                onCategoryBlur={applyCategoryDefaults}
                onUpdateRow={updateRow}
                onUpdatePieces={updatePieces}
                onBisVerified={applyBisPurity}
                onAddAddon={addAddon}
                onUpdateAddon={updateAddon}
                onRemoveAddon={removeAddon}
                onRequestRemove={isMunimImport ? null : requestRemoveItem}
                onAttemptReview={attemptReview}
                reviewAttempted={reviewAttempted}
                canReview={allValid}
                imagesRequired={imagesRequired}
                issues={rowIssues[activeIndex] || []}
                huidCategories={huidCategories}
                huidCategoriesLoading={huidCategoriesLoading}
                huidCategoriesError={huidCategoriesError}
                huidManagerEntryIdsInUse={huidManagerEntryIdsInUse}
              />
            )}
          </div>
        </div>
      </div>

      {/* Review overlay removed — moved outside AppLayout below */}

      <datalist id="batch-item-names">{itemNameSuggestions.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="batch-categories">{categorySuggestions.map((v) => <option key={v} value={v} />)}</datalist>
    </AppLayout>

    {/* Review overlay — outside AppLayout so iOS overflow-auto stacking can't trap it */}
    {reviewOpen && (
      <div className="fixed inset-0 z-[80] grid place-items-end bg-[#1F1612]/50 backdrop-blur-sm sm:place-items-center" onClick={() => !saving && setReviewOpen(false)}>
        <div className="flex max-h-[100dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-[#E7D9BE] bg-[#FFFDF8] shadow-[0_24px_80px_-24px_rgba(31,22,18,.45)] sm:max-h-[90dvh] sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between border-b border-[#EFE5D2] bg-[#5C0E1B] px-6 py-4 text-white">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#D8BB7B]">Before saving</p>
              <h2 className="text-xl font-semibold">{isMunimImport ? 'Confirm imported product' : `${rows.length} item${rows.length !== 1 ? 's' : ''}${supplier?.name ? ` from ${supplier.name}` : ''}`}</h2>
            </div>
            <button type="button" disabled={saving} onClick={() => setReviewOpen(false)} className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/10 disabled:opacity-40"><X size={18} /></button>
          </div>
          <div className="min-h-0 flex-1 divide-y divide-[#EFE5D2] overflow-y-auto">
            {!isMunimImport && (
              <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 bg-[#FFFDF8] px-5 py-3">
                <span className="mr-auto text-xs font-semibold text-[#5C4A3F]">{selectedPrintCount} of {rows.length} selected</span>
                <button type="button" disabled={saving} onClick={selectRecommended} className="rounded-lg border border-[#E7D9BE] px-3 py-2 text-xs font-semibold hover:bg-[#F5EEDC]">Recommended</button>
                <button type="button" disabled={saving} onClick={selectAllForPrint} className="rounded-lg border border-[#E7D9BE] px-3 py-2 text-xs font-semibold hover:bg-[#F5EEDC]">Select all</button>
                <button type="button" disabled={saving} onClick={clearPrintSelection} className="rounded-lg border border-[#E7D9BE] px-3 py-2 text-xs font-semibold hover:bg-[#F5EEDC]">Clear</button>
              </div>
            )}
            {rows.map((r, i) => {
              const net = computeNetWeight(r);
              const printDecision = printDecisions[i];
              return (
                <div key={r.client_id} className="grid items-center gap-2 px-5 py-3.5 md:grid-cols-[2.5rem_1fr_auto]">
                  {isMunimImport ? <span className="hidden h-9 w-9 place-items-center rounded-lg bg-[#F5EEDC] font-mono text-sm font-semibold text-[#7A5A24] md:grid">{i + 1}</span> : (
                    <label className="grid h-9 w-9 place-items-center" title="Print this physical tag">
                      <input type="checkbox" className="h-5 w-5 accent-[#5C0E1B]" checked={printDecision.selected} disabled={saving || r.create_status === 'created'} onChange={(event) => setPrintSelection(i, event.target.checked)} />
                    </label>
                  )}
                  <div>
                    <p className="font-semibold text-[#1F1612]">{r.item_name} <span className="font-normal text-[#9A8674]">· {r.category}</span></p>
                    <p className="text-[.78rem] text-[#7A685C]">{r.purity} · wastage {r.wastage_percent}% · gross {fmt(r.gross_weight_grams, 3)}g · net {fmt(net, 3)}g</p>
                    {!isMunimImport && <p className={`mt-1 text-[.7rem] font-semibold ${printDecision.selected ? 'text-[#7A5A24]' : printDecision.intent === 'print_later' ? 'text-[#5C4A3F] dark:text-[#CBBBA9]' : 'text-[#7A685C]'}`}>{printDecision.selected ? `Print · ${printDecision.label}` : printDecision.intent === 'print_later' ? `Print later · ${printDecision.label}` : 'No physical tag required'}</p>}
                  </div>
                  <span className={`text-xs font-semibold ${r.create_status === 'created' ? 'text-[hsl(var(--success))]' : r.create_error ? 'text-[#9B2C3D]' : 'text-[#7A5A24]'}`}>
                    {r.create_status === 'created' ? `Tag #${r.created_tag_number}` : r.create_error || 'Ready'}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="flex flex-col gap-3 border-t border-[#E7D9BE] bg-[#FFFDF8] p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-xs text-[#9A8674]">Batch total</div>
              <div className="font-mono text-lg font-semibold">{fmt(totalGross, 3)}g gross</div>
            </div>
            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" onClick={() => setReviewOpen(false)} disabled={saving} className="flex items-center gap-2 rounded-xl border border-[#E7D9BE] px-4 py-3 text-sm font-semibold hover:bg-[#F5EEDC] disabled:opacity-50">
                <RotateCcw size={15} />Edit
              </button>
              {!isMunimImport && <button type="button" onClick={() => save(false)} disabled={saving} className="flex items-center justify-center gap-2 rounded-xl border border-[#5C0E1B] px-5 py-3 text-sm font-semibold text-[#5C0E1B] hover:bg-[#5C0E1B]/5 disabled:opacity-60">
                {saving ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
                Save stock only
              </button>}
              <button type="button" onClick={() => save(true)} disabled={saving || (!isMunimImport && selectedPrintCount === 0)} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#5C0E1B] px-5 py-3 text-sm font-semibold text-white hover:bg-[#76172A] disabled:opacity-60 sm:flex-none">
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Tag size={16} />}
                {saving ? `Saving ${saveProgress.completed}/${saveProgress.total}...` : (isMunimImport ? 'Import and print tag' : `Save and print ${selectedPrintCount}`)}
              </button>
            </div>
          </div>
          <div className="flex items-start gap-2 border-t border-[#E7D9BE] bg-[#F7EEDB] px-5 py-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] text-xs text-[#6E5428]">
            <Printer size={14} className="mt-0.5 shrink-0" />Stock saves first. Only the checked tags are sent to the printer, in this exact order.
          </div>
        </div>
      </div>
    )}

    {restoreStatus === 'available' && (
      <div className="fixed inset-0 z-[85] grid place-items-end bg-[#1F1612]/55 p-0 backdrop-blur-sm sm:place-items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="batch-draft-title">
        <div className="w-full max-w-lg rounded-t-3xl border border-[#E7D9BE] bg-[#FFFDF8] p-6 shadow-[0_24px_80px_-24px_rgba(31,22,18,.45)] sm:rounded-card">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#F5EEDC] text-[#5C0E1B]"><ArchiveRestore size={21} /></span>
          <h2 id="batch-draft-title" className="mt-4 text-xl font-semibold text-[#1F1612]">Unsaved batch draft found</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#7A685C]">Choose whether to continue the saved batch or start clean. Nothing will overwrite the saved draft until you decide.</p>
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button type="button" onClick={discardAvailableDraft} className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#9B2C3D]/35 px-4 py-3 text-sm font-semibold text-[#9B2C3D] transition hover:bg-[#9B2C3D]/8">
              <Trash2 size={16} />Start without draft
            </button>
            <button type="button" onClick={restoreAvailableDraft} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#5C0E1B] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#76172A]">
              <ArchiveRestore size={16} />Restore draft
            </button>
          </div>
        </div>
      </div>
    )}

    <ConfirmDialog
      open={removeCandidateIndex !== null}
      onOpenChange={(open) => { if (!open) setRemoveCandidateIndex(null); }}
      title={rows.length === 1 ? 'Clear this item?' : 'Delete this item from the batch?'}
      description={rows.length === 1
        ? 'The item details and unsaved uploaded photos will be removed. A new blank item will remain so you can continue this batch.'
        : 'The item details and unsaved uploaded photos will be removed from this batch. This cannot be undone.'}
      onConfirm={confirmRemoveItem}
      confirmText={rows.length === 1 ? 'Clear item' : 'Delete item'}
      confirmVariant="destructive"
    />

    <div className="fixed bottom-0 left-0 right-0 z-[55] border-t border-[#E7D9BE] bg-[#FFFDF8]/95 px-4 pt-3 backdrop-blur-md md:hidden" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}>
      <button
        type="button"
        onClick={attemptReview}
        className={'flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-semibold transition active:scale-[.98] '
          + (allValid
            ? 'bg-[#5C0E1B] text-white shadow-[0_2px_12px_rgba(92,14,27,.30)]'
            : 'bg-[#5C0E1B]/20 text-[#5C0E1B]')}
      >
        {allValid
          ? <><Tag size={16} />{isMunimImport ? 'Review product & import' : `Review ${rows.length} item${rows.length !== 1 ? 's' : ''} & save`}</>
          : <><AlertTriangle size={15} />{invalidRows[0]?.err || 'Required details are missing'}</>}
      </button>
    </div>
    </>
  );
}
