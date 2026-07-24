import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Check, ChevronRight, CircleAlert, Copy, Gem, Image as ImageIcon,
  Loader2, PackagePlus, Plus, Printer, RotateCcw, Trash2, Weight,
} from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '../../components/AppLayout';
import { useAuth } from '../../contexts/AuthContext';
import { get, post } from '../../utils/api';
import StockImageField from './StockImageField';
import PiecesHuidSection from './PiecesHuidSection';
import HallmarkStatusSection from './HallmarkStatusSection';
import {
  PURITY_PRESETS, applyPurityPreset, buildStockPayload, computeNetWeight,
  duplicateStockRow, inferPieceCount, loadCatalogSuggestions, makeBatchId, makeBlankStockRow,
  resizeHuids, saveCatalogEntry, supplierWastageFor, validateStockRow,
} from './stockBatchUtils';
import { ADDON_TYPES, COMMON_ADDONS, makeAddon, recalcAddon } from './posAddons';

const inputClass = 'mt-1 w-full rounded-xl border border-[#E7D9BE] bg-white px-3 py-2.5 text-sm text-[#1F1612] outline-none transition focus:border-[#B58A3A] focus:ring-2 focus:ring-[#B58A3A]/15 disabled:bg-[#F4EFE5] disabled:text-[#9A8674]';

function Field({ label, required, hint, children }) {
  return (
    <label className="block text-xs font-semibold text-[#5C4A3F]">
      {label} {required && <span className="text-[#9B2C3D]">*</span>}
      {children}
      {hint && <span className="mt-1 block text-[10px] font-normal text-[#9A8674]">{hint}</span>}
    </label>
  );
}

function statusTone(status) {
  if (status === 'created') return 'border-emerald-200 bg-emerald-50 text-emerald-800';
  if (status === 'failed') return 'border-red-200 bg-red-50 text-red-800';
  if (status === 'saving') return 'border-blue-200 bg-blue-50 text-blue-800';
  return 'border-[#E7D9BE] bg-white text-[#5C4A3F]';
}

export default function StockBatchEntry() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const imagesRequired = !isAdmin;
  const [batchFields, setBatchFields] = useState(() => ({ batch_id: makeBatchId(), supplier_batch: '', po_number: '' }));
  const [suppliers, setSuppliers] = useState([]);
  const [supplierId, setSupplierId] = useState('');
  const [rows, setRows] = useState(() => [makeBlankStockRow()]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [copyCount, setCopyCount] = useState(1);
  const [step, setStep] = useState('entry');
  const [saving, setSaving] = useState(false);
  const [reviewAttempted, setReviewAttempted] = useState(false);
  const [itemNameSuggestions, setItemNameSuggestions] = useState([]);
  const [categorySuggestions, setCategorySuggestions] = useState([]);

  useEffect(() => {
    setItemNameSuggestions(loadCatalogSuggestions('item_name'));
    setCategorySuggestions(loadCatalogSuggestions('category'));
  }, []);

  useEffect(() => {
    let active = true;
    get('/stock/batch/next')
      .then((response) => {
        const data = response.data || response;
        if (active && data?.batch_id) {
          setBatchFields((current) => ({ ...current, batch_id: data.batch_id }));
        }
      })
      .catch(() => { /* keep the local fallback batch id */ });
    return () => { active = false; };
  }, []);

  const supplier = useMemo(
    () => suppliers.find((entry) => String(entry.id) === String(supplierId)),
    [suppliers, supplierId],
  );
  const activeRow = rows[activeIndex] || rows[0];
  const totalGross = rows.reduce((sum, row) => sum + (Number(row.gross_weight_grams) || 0), 0);
  const totalNet = rows.reduce((sum, row) => sum + computeNetWeight(row), 0);

  useEffect(() => {
    get('/suppliers?page=1&page_size=100')
      .then((response) => {
        const data = response.data || response;
        setSuppliers(data.items || data.suppliers || (Array.isArray(data) ? data : []));
      })
      .catch(() => toast.error('Could not load suppliers'));
  }, []);

  function updateRow(index, key, value) {
    setRows((current) => current.map((row, rowIndex) => {
      if (rowIndex !== index) return row;
      const next = { ...row, [key]: value, create_error: '' };
      if ((key === 'category' || key === 'item_name') && row.piece_count_auto !== false) {
        const inferred = inferPieceCount(
          key === 'category' ? value : next.category,
          key === 'item_name' ? value : next.item_name,
        );
        if (inferred !== (Number(row.piece_count) || 1)) {
          next.piece_count = inferred;
          next.huids = resizeHuids(row.huids, inferred);
        }
      }
      return next;
    }));
  }

  function updatePieces(index, patch) {
    setRows((current) => current.map((row, rowIndex) => (
      rowIndex === index ? { ...row, ...patch, create_error: '' } : row
    )));
  }

  function addAddon(index, type) {
    setRows((current) => current.map((row, rowIndex) => (
      rowIndex === index ? { ...row, addons: [...(row.addons || []), makeAddon(type)], create_error: '' } : row
    )));
  }

  function updateAddon(index, addonIndex, field, value) {
    setRows((current) => current.map((row, rowIndex) => (
      rowIndex === index
        ? {
            ...row,
            addons: (row.addons || []).map((addon, j) => (j === addonIndex ? recalcAddon(addon, field, value) : addon)),
            create_error: '',
          }
        : row
    )));
  }

  function removeAddon(index, addonIndex) {
    setRows((current) => current.map((row, rowIndex) => (
      rowIndex === index
        ? { ...row, addons: (row.addons || []).filter((_, j) => j !== addonIndex) }
        : row
    )));
  }

  function chooseSupplier(id) {
    const nextSupplier = suppliers.find((entry) => String(entry.id) === String(id));
    setSupplierId(id);
    setRows((current) => current.map((row) => ({
      ...row,
      wastage_percent: supplierWastageFor(nextSupplier, row.supplier_purity),
    })));
  }

  function choosePurity(index, value) {
    setRows((current) => current.map((row, rowIndex) => (
      rowIndex === index ? applyPurityPreset(row, value, supplier) : row
    )));
  }

  function addBlank() {
    const next = makeBlankStockRow({
      wastage_percent: supplierWastageFor(supplier, '92'),
    });
    setRows((current) => [...current, next]);
    setActiveIndex(rows.length);
    setStep('entry');
  }

  function addCopies() {
    const amount = Math.max(1, Math.min(25, Number(copyCount) || 1));
    const copies = Array.from({ length: amount }, () => duplicateStockRow(activeRow));
    setRows((current) => [...current, ...copies]);
    setActiveIndex(rows.length);
    toast.success(`${amount} ${amount === 1 ? 'copy' : 'copies'} added. Enter each weight and photo.`);
  }

  function removeRow(index) {
    if (rows.length === 1 || rows[index].create_status === 'created') return;
    setRows((current) => current.filter((_, rowIndex) => rowIndex !== index));
    setActiveIndex((current) => Math.max(0, Math.min(current, rows.length - 2)));
  }

  function validateBatch() {
    if (!supplier) {
      toast.error('Choose the supplier first');
      return false;
    }
    const invalidIndex = rows.findIndex((row) => validateStockRow(row, { imagesRequired }));
    if (invalidIndex !== -1) {
      setActiveIndex(invalidIndex);
      setStep('entry');
      toast.error(`Item ${invalidIndex + 1}: ${validateStockRow(rows[invalidIndex], { imagesRequired })}`);
      return false;
    }
    return true;
  }

  function attemptReview() {
    setReviewAttempted(true);
    if (!supplier || rows.some((row) => validateStockRow(row, { imagesRequired }))) return;
    setStep('review');
  }

  async function createBatch() {
    if (!validateBatch()) return;
    setSaving(true);
    let failed = 0;
    let lastCreatedTag = null;

    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      if (row.create_status === 'created') continue;
      setRows((current) => current.map((item, rowIndex) => (
        rowIndex === index ? { ...item, create_status: 'saving', create_error: '' } : item
      )));
      try {
        const response = await post('/stock', buildStockPayload(row, batchFields, supplier), {
          headers: { 'Idempotency-Key': row.idempotency_key },
        });
        const created = response.data || response;
        lastCreatedTag = created.tag_number;
        setRows((current) => current.map((item, rowIndex) => (
          rowIndex === index
            ? { ...item, create_status: 'created', created_tag_number: created.tag_number, create_error: '' }
            : item
        )));
      } catch (error) {
        failed += 1;
        const message = error?.response?.data?.detail || error?.sanitizedMessage || 'Could not save this item';
        setRows((current) => current.map((item, rowIndex) => (
          rowIndex === index ? { ...item, create_status: 'failed', create_error: message } : item
        )));
      }
    }

    setSaving(false);
    if (failed) {
      toast.error(`${failed} item${failed === 1 ? '' : 's'} could not be saved. Saved items are safe; retry only the red rows.`);
      return;
    }
    rows.forEach((row) => {
      if (row.item_name) saveCatalogEntry('item_name', row.item_name);
      if (row.category) saveCatalogEntry('category', row.category);
    });
    toast.success(`${rows.length} items saved in one batch`);
    navigate(`/stock/batches/${encodeURIComponent(batchFields.batch_id)}`, {
      state: { fallbackTag: lastCreatedTag },
    });
  }

  const rowError = activeRow ? validateStockRow(activeRow, { imagesRequired }) : '';
  const invalidRows = rows
    .map((row, index) => ({ index, error: validateStockRow(row, { imagesRequired }) }))
    .filter((entry) => entry.error);
  const nextInvalid = invalidRows.find((entry) => entry.index !== activeIndex) || invalidRows[0];
  const canReview = !!supplier && invalidRows.length === 0;
  const showBatchAlert = reviewAttempted && !canReview;

  return (
    <AppLayout>
      <main className="min-h-screen bg-[#FBF8F1] pb-28 text-[#1F1612] md:pb-10">
        <header className="border-b border-[#E7D9BE] bg-[#5C0E1B] text-[#FFF7E8]">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-4 md:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button type="button" onClick={() => navigate('/stock')} className="rounded-xl p-2 transition hover:bg-white/10" aria-label="Back to stock">
                <ArrowLeft size={20} />
              </button>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#D8BB7B]">Add stock</p>
                <h1 className="truncate text-xl font-semibold tracking-tight">Add one item or a whole batch together</h1>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="hidden rounded-xl border border-white/15 px-3 py-2 text-right md:block">
                <div className="text-[10px] uppercase tracking-wider text-[#D8BB7B]">Batch</div>
                <div className="font-mono text-xs">{batchFields.batch_id}</div>
              </div>
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-7xl px-3 py-4 md:px-6 md:py-6">
          <section className="mb-4 grid gap-3 rounded-2xl border border-[#E7D9BE] bg-white p-4 shadow-[0_12px_30px_rgba(73,43,18,.06)] md:grid-cols-3">
            <Field label="Supplier" required>
              <select value={supplierId} onChange={(event) => chooseSupplier(event.target.value)} className={inputClass} aria-invalid={reviewAttempted && !supplierId}>
                <option value="">Choose supplier</option>
                {suppliers.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
              </select>
            </Field>
            <Field label="Supplier batch / bill number">
              <input value={batchFields.supplier_batch} onChange={(event) => setBatchFields((current) => ({ ...current, supplier_batch: event.target.value }))} className={inputClass} placeholder="Example: JUL-21-RINGS" />
            </Field>
            <Field label="Purchase order number">
              <input value={batchFields.po_number} onChange={(event) => setBatchFields((current) => ({ ...current, po_number: event.target.value }))} className={inputClass} placeholder="Optional" />
            </Field>
          </section>

          <div className="mb-4 grid grid-cols-3 overflow-hidden rounded-2xl border border-[#E7D9BE] bg-white">
            <div className="p-3 md:p-4"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Items</div><div className="font-mono text-xl font-semibold">{rows.length}</div></div>
            <div className="border-x border-[#E7D9BE] p-3 md:p-4"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Gross</div><div className="font-mono text-xl font-semibold">{totalGross.toFixed(3)}g</div></div>
            <div className="p-3 md:p-4"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Net</div><div className="font-mono text-xl font-semibold">{totalNet.toFixed(3)}g</div></div>
          </div>

          <div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
            <aside className="rounded-2xl border border-[#E7D9BE] bg-[#F5EEDC] p-3 lg:sticky lg:top-4 lg:self-start">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">Items in this batch</h2>
                  <p className="text-[11px] text-[#7A685C]">One tag will be made for each row</p>
                </div>
                <button type="button" onClick={addBlank} className="rounded-xl bg-[#5C0E1B] p-2 text-white transition hover:bg-[#76172A] active:scale-[.98]" aria-label="Add another item"><Plus size={17} /></button>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1 lg:max-h-[62vh] lg:flex-col lg:overflow-y-auto">
                {rows.map((row, index) => (
                  <button
                    key={row.client_id}
                    type="button"
                    onClick={() => { setActiveIndex(index); setStep('entry'); }}
                    className={`min-w-[13rem] rounded-xl border p-3 text-left transition lg:min-w-0 ${activeIndex === index ? 'border-[#B58A3A] bg-white shadow-sm' : statusTone(row.create_status)}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold">{index + 1}. {row.item_name || 'New item'}</span>
                      {row.create_status === 'created' ? <Check size={15} className="text-emerald-700" /> : row.create_status === 'failed' ? <CircleAlert size={15} className="text-red-700" /> : null}
                    </div>
                    <div className="mt-1 font-mono text-[10px] opacity-70">
                      {row.created_tag_number ? `Tag #${row.created_tag_number}` : `${row.category || 'Category'} · ${Number(row.gross_weight_grams || 0).toFixed(3)}g`}
                    </div>
                  </button>
                ))}
              </div>
              <button type="button" onClick={addBlank} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#B58A3A] bg-white px-3 py-2.5 text-xs font-semibold text-[#7A5A24] hover:bg-[#FFF9EA]">
                <Plus size={15} /> Add a different item
              </button>
            </aside>

            <section className="min-w-0">
              {showBatchAlert && (
                <div className="mb-4 flex flex-col gap-2 rounded-2xl border border-[#9B2C3D]/30 bg-[#9B2C3D]/6 px-4 py-3.5 text-sm text-[#1F1612] sm:flex-row sm:items-center sm:justify-between" role="alert">
                  <div className="flex items-start gap-2.5">
                    <CircleAlert size={16} className="mt-0.5 shrink-0 text-[#9B2C3D]" />
                    <p>
                      <span className="font-semibold text-[#9B2C3D]">Batch needs attention. </span>
                      {!supplier ? 'Choose a supplier first.' : `${invalidRows.length} item${invalidRows.length > 1 ? 's are' : ' is'} incomplete — select each draft and complete the marked fields.`}
                    </p>
                  </div>
                  {nextInvalid && nextInvalid.index !== activeIndex && (
                    <button type="button" onClick={() => { setActiveIndex(nextInvalid.index); setStep('entry'); }} className="shrink-0 text-left text-sm font-semibold text-[#5C0E1B] underline decoration-[#B58A3A] underline-offset-4 hover:text-[#76172A]">
                      Open next draft
                    </button>
                  )}
                </div>
              )}
              {step === 'review' ? (
                <BatchReview rows={rows} supplier={supplier} imagesRequired={imagesRequired} onBack={() => setStep('entry')} onSave={createBatch} saving={saving} />
              ) : activeRow ? (
                <article className="overflow-hidden rounded-2xl border border-[#E7D9BE] bg-white shadow-[0_18px_40px_rgba(73,43,18,.07)]">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE5D2] bg-[#FFFDF8] px-4 py-3 md:px-5">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[.14em] text-[#9C7530]">Item {activeIndex + 1} of {rows.length}</p>
                      <h2 className="text-lg font-semibold">{activeRow.item_name || 'Enter jewellery details'}</h2>
                    </div>
                    <div className="flex items-center gap-2">
                      <select value={copyCount} onChange={(event) => setCopyCount(event.target.value)} className="rounded-lg border border-[#E7D9BE] bg-white px-2 py-2 text-xs" aria-label="Number of copies">
                        {[1, 2, 5, 10, 20, 25].map((count) => <option key={count} value={count}>{count} {count === 1 ? 'copy' : 'copies'}</option>)}
                      </select>
                      <button type="button" onClick={addCopies} disabled={activeRow.create_status === 'created'} className="flex items-center gap-1.5 rounded-lg border border-[#B58A3A] px-3 py-2 text-xs font-semibold text-[#7A5A24] hover:bg-[#F7EEDB] disabled:opacity-40">
                        <Copy size={14} /> Copy details
                      </button>
                      <button type="button" onClick={() => removeRow(activeIndex)} disabled={rows.length === 1 || activeRow.create_status === 'created'} className="rounded-lg p-2 text-[#9B2C3D] hover:bg-red-50 disabled:opacity-30" aria-label="Remove item"><Trash2 size={16} /></button>
                    </div>
                  </div>

                  <div className="space-y-6 p-4 md:p-5">
                    {activeRow.create_error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{activeRow.create_error}</div>}
                    <div>
                      <div className="mb-3 flex items-center gap-2"><Gem size={16} className="text-[#9C7530]" /><h3 className="text-sm font-semibold">What is this item?</h3></div>
                      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                        <Field label="Item name" required><input list="batch-item-names" className={inputClass} value={activeRow.item_name} onChange={(event) => updateRow(activeIndex, 'item_name', event.target.value)} placeholder="Ladies Ring" aria-invalid={reviewAttempted && !activeRow.item_name.trim()} /></Field>
                        <Field label="Category" required><input list="batch-categories" className={inputClass} value={activeRow.category} onChange={(event) => updateRow(activeIndex, 'category', event.target.value)} placeholder="Ring" aria-invalid={reviewAttempted && !activeRow.category.trim()} /></Field>
                        <Field label="Subcategory"><input className={inputClass} value={activeRow.subcategory} onChange={(event) => updateRow(activeIndex, 'subcategory', event.target.value)} placeholder="Ladies Ring" /></Field>
                        <Field label="Supplier purity" required hint="92 becomes 916; 84 becomes 833">
                          <select className={inputClass} value={activeRow.supplier_purity} onChange={(event) => choosePurity(activeIndex, event.target.value)}>
                            {PURITY_PRESETS.map((option) => <option key={option.supplierPurity} value={option.supplierPurity}>{option.label}</option>)}
                          </select>
                        </Field>
                        <Field label="Wastage received from supplier" required hint={supplier ? 'Filled from this supplier; you can correct it.' : 'Choose supplier to fill automatically.'}>
                          <div className="relative"><input type="number" min="0" step="0.1" className={`${inputClass} pr-8`} value={activeRow.wastage_percent} onChange={(event) => updateRow(activeIndex, 'wastage_percent', event.target.value)} placeholder="4" /><span className="absolute bottom-2.5 right-3 text-sm text-[#9A8674]">%</span></div>
                        </Field>
                        <Field label="Size"><input className={inputClass} value={activeRow.size} onChange={(event) => updateRow(activeIndex, 'size', event.target.value)} placeholder="12 / S / M / L" /></Field>
                      </div>
                    </div>

                    <div className="border-t border-[#EFE5D2] pt-5">
                      <PiecesHuidSection
                        pieceCount={activeRow.piece_count}
                        huids={activeRow.huids}
                        category={activeRow.category}
                        itemName={activeRow.item_name}
                        autoApplied={activeRow.piece_count_auto !== false}
                        onChange={(patch) => updatePieces(activeIndex, patch)}
                      />
                    </div>

                    <div className="border-t border-[#EFE5D2] pt-5">
                      <HallmarkStatusSection
                        hallmarkState={activeRow.hallmark_state || 'not_hallmarked'}
                        huids={activeRow.huids}
                        onChange={(value) => updateRow(activeIndex, 'hallmark_state', value)}
                      />
                    </div>

                    <div className="border-t border-[#EFE5D2] pt-5">
                      <div className="mb-3 flex items-center gap-2"><Weight size={16} className="text-[#9C7530]" /><h3 className="text-sm font-semibold">Weight and making</h3></div>
                      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                        <Field label="Gross weight" required><input type="number" min="0" step="0.001" className={inputClass} value={activeRow.gross_weight_grams} onChange={(event) => updateRow(activeIndex, 'gross_weight_grams', event.target.value)} aria-invalid={reviewAttempted && !(Number(activeRow.gross_weight_grams) > 0)} /></Field>
                        <Field label="Less weight"><input type="number" min="0" step="0.001" className={inputClass} value={activeRow.less_weight_grams} onChange={(event) => updateRow(activeIndex, 'less_weight_grams', event.target.value)} /></Field>
                        <Field label="Packaging weight"><input type="number" min="0" step="0.001" className={inputClass} value={activeRow.packaging_weight_grams} onChange={(event) => updateRow(activeIndex, 'packaging_weight_grams', event.target.value)} /></Field>
                        <div className="rounded-xl bg-[#5C0E1B] p-3 text-[#FFF7E8]"><div className="text-[10px] uppercase tracking-wider text-[#D8BB7B]">Net weight</div><div className="mt-2 font-mono text-xl font-semibold">{computeNetWeight(activeRow).toFixed(3)}g</div></div>
                        <Field label="Making code" required><input className={inputClass} value={activeRow.making_code} onChange={(event) => updateRow(activeIndex, 'making_code', event.target.value)} placeholder="AJ9.5" aria-invalid={reviewAttempted && !activeRow.making_code.trim()} /></Field>
                        <Field label="Making charge"><input type="number" min="0" step="0.01" className={inputClass} value={activeRow.making_charges} onChange={(event) => updateRow(activeIndex, 'making_charges', event.target.value)} /></Field>
                        <div className="col-span-2 rounded-xl border border-dashed border-[#D6C08E] bg-[#FFF9EA] p-3 text-xs leading-5 text-[#6E5428]">Tray or box name is added later with the UTouch gun. Example: scan 23 rings together, enter <b>Display Tray 1</b>, then all 23 items show that location.</div>
                      </div>
                    </div>

                    <div className="border-t border-[#EFE5D2] pt-5">
                      <div className="mb-3 flex items-center gap-2"><h3 className="text-sm font-semibold">Extra charges (₹)</h3><span className="text-[10px] text-[#9A8674]">Add only what applies</span></div>
                      <div className="space-y-2">
                        {(activeRow.addons || []).map((addon, addonIndex) => {
                          const meta = ADDON_TYPES.find((type) => type.type === addon.addon_type) || ADDON_TYPES[ADDON_TYPES.length - 1];
                          return (
                            <div key={addonIndex} className="flex flex-wrap items-center gap-2 rounded-lg bg-[#F5EEDC] p-2">
                              <input value={addon.label ?? addon.addon_type} onChange={(event) => updateAddon(activeIndex, addonIndex, 'label', event.target.value)} className={`rounded border px-2 py-1 text-[11px] font-bold ${meta.color}`} style={{ width: `${Math.max(7, (addon.label ?? addon.addon_type).length + 1)}ch` }} title="Rename (prints on tag)" />
                              {meta.hasQty && <input value={addon.quantity} onChange={(event) => updateAddon(activeIndex, addonIndex, 'quantity', event.target.value)} type="number" min="1" className="w-12 rounded border border-[#E7D9BE] px-1 py-1 text-center text-[11px]" placeholder="qty" />}
                              {meta.hasWeight && <input value={addon.weight} onChange={(event) => updateAddon(activeIndex, addonIndex, 'weight', event.target.value)} type="number" step="0.001" className="w-16 rounded border border-[#E7D9BE] px-1 py-1 text-[11px]" placeholder="wt(g)" />}
                              {(meta.hasWeight || meta.hasQty) && <input value={addon.rate} onChange={(event) => updateAddon(activeIndex, addonIndex, 'rate', event.target.value)} type="number" className="w-16 rounded border border-[#E7D9BE] px-1 py-1 text-[11px]" placeholder="rate" />}
                              <span className="ml-auto text-[11px] text-[#9A8674]">₹</span>
                              <input value={addon.amount} onChange={(event) => updateAddon(activeIndex, addonIndex, 'amount', parseFloat(event.target.value) || 0)} type="number" className="w-20 rounded border border-[#E7D9BE] px-1 py-1 text-[11px] font-semibold" />
                              <button type="button" aria-label="Remove charge" onClick={() => removeAddon(activeIndex, addonIndex)} className="text-[#9B2C3D]"><Trash2 size={13} /></button>
                            </div>
                          );
                        })}
                        <div className="flex flex-wrap gap-1.5">
                          {COMMON_ADDONS.map((name) => (
                            <button key={name} type="button" onClick={() => addAddon(activeIndex, name)} className="min-h-[32px] rounded-md border border-[#E7D9BE] px-3 py-1.5 text-[11px] font-semibold text-[#5C4A3F] transition-all hover:border-[#B58A3A] hover:bg-[#FFF9EA] hover:text-[#7A5A24]">+ {name}</button>
                          ))}
                          <details className="inline-block">
                            <summary className="inline-flex min-h-[32px] cursor-pointer list-none items-center rounded-md border border-dashed border-[#D6C08E] px-3 py-1.5 text-[11px] font-semibold text-[#9A8674] transition-all hover:border-[#B58A3A] hover:bg-[#FFF9EA] hover:text-[#7A5A24]">More charges ▾</summary>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {ADDON_TYPES.filter((type) => !COMMON_ADDONS.includes(type.type)).map((type) => (
                                <button key={type.type} type="button" onClick={() => addAddon(activeIndex, type.type)} className="min-h-[32px] rounded-md border border-[#E7D9BE] px-3 py-1.5 text-[11px] font-semibold text-[#5C4A3F] transition-all hover:border-[#B58A3A] hover:bg-[#FFF9EA] hover:text-[#7A5A24]">+ {type.type}</button>
                              ))}
                            </div>
                          </details>
                        </div>
                      </div>
                    </div>

                    <div className="border-t border-[#EFE5D2] pt-5">
                      <div className="mb-3 flex items-center gap-2"><ImageIcon size={16} className="text-[#9C7530]" /><h3 className="text-sm font-semibold">Photos {isAdmin ? <span className="font-normal text-[#9A8674]">(optional for admin)</span> : null}</h3></div>
                      <div className="grid gap-5 md:grid-cols-2">
                        <StockImageField label="Jewellery photo" required={imagesRequired} multiple value={activeRow.image_urls} onChange={(value) => updateRow(activeIndex, 'image_urls', value)} />
                        <StockImageField label="Supplier tag photo" required={imagesRequired} value={activeRow.supplier_tag_image_url} onChange={(value) => updateRow(activeIndex, 'supplier_tag_image_url', value)} />
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 border-t border-[#EFE5D2] pt-5 sm:flex-row sm:items-center sm:justify-between">
                      <div className={`text-xs ${reviewAttempted && rowError ? 'text-[#9B2C3D]' : !rowError ? 'text-emerald-700' : 'text-[#9A8674]'}`}>
                        {reviewAttempted && rowError ? rowError : !rowError ? 'This item is ready' : 'Fill in required fields'}
                      </div>
                      <button type="button" onClick={attemptReview} className="flex items-center justify-center gap-2 rounded-xl bg-[#5C0E1B] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#76172A] active:scale-[.99]">
                        Review {rows.length} items <ChevronRight size={17} />
                      </button>
                    </div>
                  </div>
                </article>
              ) : null}
            </section>
          </div>
        </div>
      </main>
      <datalist id="batch-item-names">
        {itemNameSuggestions.map((n) => <option key={n} value={n} />)}
      </datalist>
      <datalist id="batch-categories">
        {categorySuggestions.map((c) => <option key={c} value={c} />)}
      </datalist>
    </AppLayout>
  );
}

function BatchReview({ rows, supplier, imagesRequired, onBack, onSave, saving }) {
  const totalGross = rows.reduce((sum, row) => sum + Number(row.gross_weight_grams || 0), 0);
  return (
    <article className="overflow-hidden rounded-2xl border border-[#E7D9BE] bg-white shadow-[0_18px_40px_rgba(73,43,18,.07)]">
      <div className="border-b border-[#E7D9BE] bg-[#5C0E1B] p-5 text-white">
        <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#D8BB7B]">Check before saving</p>
        <h2 className="mt-1 text-xl font-semibold">{rows.length} items from {supplier?.name}</h2>
        <p className="mt-1 text-xs text-[#E6D7BE]">The ERP will safely create one tag number at a time. Printing starts only when you press Bulk print on the next screen.</p>
      </div>
      <div className="divide-y divide-[#EFE5D2]">
        {rows.map((row, index) => {
          const error = validateStockRow(row, { imagesRequired });
          return (
            <div key={row.client_id} className="grid gap-2 p-4 md:grid-cols-[3rem_1fr_auto] md:items-center">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#F5EEDC] font-mono text-sm font-semibold text-[#7A5A24]">{index + 1}</div>
              <div>
                <div className="font-semibold">{row.item_name} <span className="font-normal text-[#9A8674]">· {row.category}</span></div>
                <div className="mt-1 text-xs text-[#7A685C]">{row.supplier_purity} purity → {row.touch} · wastage {row.wastage_percent}% · gross {Number(row.gross_weight_grams).toFixed(3)}g · net {computeNetWeight(row).toFixed(3)}g</div>
              </div>
              <div className={`text-xs font-semibold ${error ? 'text-red-700' : row.create_status === 'created' ? 'text-emerald-700' : 'text-[#7A5A24]'}`}>
                {error || (row.create_status === 'created' ? `Saved as #${row.created_tag_number}` : 'Ready')}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex flex-col gap-3 border-t border-[#E7D9BE] bg-[#FFFDF8] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div><div className="text-xs text-[#9A8674]">Batch total</div><div className="font-mono text-lg font-semibold">{totalGross.toFixed(3)}g gross</div></div>
        <div className="flex gap-2">
          <button type="button" onClick={onBack} disabled={saving} className="flex items-center gap-2 rounded-xl border border-[#E7D9BE] px-4 py-3 text-sm font-semibold hover:bg-[#F5EEDC] disabled:opacity-50"><RotateCcw size={16} /> Edit</button>
          <button type="button" onClick={onSave} disabled={saving} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#5C0E1B] px-5 py-3 text-sm font-semibold text-white hover:bg-[#76172A] disabled:opacity-60 sm:flex-none">
            {saving ? <Loader2 size={17} className="animate-spin" /> : <PackagePlus size={17} />} {saving ? 'Saving safely…' : 'Save all items'}
          </button>
        </div>
      </div>
      <div className="flex items-start gap-2 border-t border-[#E7D9BE] bg-[#F7EEDB] px-4 py-3 text-xs text-[#6E5428]"><Printer size={15} className="mt-0.5 shrink-0" /> After saving, review the tag numbers and press Bulk print. Nothing prints from this button.</div>
    </article>
  );
}
