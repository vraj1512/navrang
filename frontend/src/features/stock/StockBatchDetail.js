import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, CheckCircle2, CircleAlert, CircleOff, Loader2, PackageCheck, Pencil,
  Printer, RefreshCw, RotateCcw, ScanLine, Send, Tag, Tags,
} from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '../../components/AppLayout';
import { get, post } from '../../utils/api';
import { getBatchItems, isStoredTagPrintRecommended } from './stockBatchUtils';

const FLOW = {
  product_added: { label: 'Ready to print', className: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]', Icon: Tag },
  print_queued: { label: 'In print queue', className: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]', Icon: Printer },
  printing: { label: 'Printing', className: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]', Icon: Printer },
  tag_printed: { label: 'Printed — attach tag', className: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]', Icon: ScanLine },
  print_failed: { label: 'Print failed', className: 'bg-[hsl(var(--destructive)/0.08)] text-destructive', Icon: CircleAlert },
  print_unknown: { label: 'Check printer', className: 'bg-[hsl(var(--destructive)/0.08)] text-destructive', Icon: CircleAlert },
  attached_tallied: { label: 'Attached and scanned', className: 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]', Icon: CheckCircle2 },
  no_tag: { label: 'No physical tag', className: 'bg-stone-100 text-stone-700 dark:text-stone-300', Icon: Tags },
  allow_no_tag_sale: { label: 'Selling without tag (admin)', className: 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]', Icon: Tags },
};

function workflow(item) {
  if (item.tag_print_intent === 'no_tag' && item.tag_workflow_required !== true) return 'no_tag';
  if (item.tag_workflow_state) return item.tag_workflow_state;
  if (item.rfid_epc && item.rfid_tid) return 'attached_tallied';
  return 'product_added';
}

function canQueue(item) {
  return item.hallmark_dispatch_excluded !== true && ['product_added', 'print_failed', 'no_tag'].includes(workflow(item));
}

const FILTERS = [
  ['all', 'All'], ['recommended', 'Recommended'], ['no_tag', 'No tag'],
  ['queued', 'Queued'], ['printed', 'Printed'], ['failed', 'Failed'], ['attached', 'Attached'],
  ['excluded', 'Already completed'],
];

export default function StockBatchDetail() {
  const { batchId } = useParams();
  const navigate = useNavigate();
  const [batch, setBatch] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [printing, setPrinting] = useState(false);
  const [filter, setFilter] = useState('all');
  const [selectedTags, setSelectedTags] = useState(() => new Set());
  const [hallmarkSelection, setHallmarkSelection] = useState(() => new Set());
  const [hallmarkUpdating, setHallmarkUpdating] = useState(false);
  const selectionInitialized = useRef(false);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    try {
      const response = await get(`/stock/batches/${encodeURIComponent(batchId)}`);
      const data = response.data || response;
      setBatch(data);
      const nextItems = getBatchItems(data);
      setItems(nextItems);
      setSelectedTags((previous) => {
        const queueable = new Set(nextItems.filter(canQueue).map((item) => Number(item.tag_number)));
        if (!selectionInitialized.current) {
          selectionInitialized.current = true;
          return new Set(nextItems
            .filter((item) => canQueue(item) && isStoredTagPrintRecommended(item))
            .map((item) => Number(item.tag_number)));
        }
        return new Set([...previous].filter((tagNumber) => queueable.has(tagNumber)));
      });
      setHallmarkSelection((previous) => {
        const available = new Set(nextItems.map((item) => Number(item.tag_number)));
        return new Set([...previous].filter((tagNumber) => available.has(tagNumber)));
      });
    } catch (error) {
      if (!quiet) toast.error(error?.response?.data?.detail || 'Could not load this stock batch');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [batchId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!items.some((item) => ['print_queued', 'printing'].includes(workflow(item)))) return undefined;
    const timer = window.setInterval(() => load({ quiet: true }), 2500);
    return () => window.clearInterval(timer);
  }, [items, load]);

  const printable = useMemo(() => items.filter(canQueue), [items]);
  const selectedPrintable = useMemo(() => printable.filter((item) => selectedTags.has(Number(item.tag_number))), [printable, selectedTags]);
  const filteredItems = useMemo(() => items.filter((item) => {
    const state = workflow(item);
    if (filter === 'excluded') return item.hallmark_dispatch_excluded === true;
    if (item.hallmark_dispatch_excluded === true) return false;
    if (filter === 'recommended') return isStoredTagPrintRecommended(item);
    if (filter === 'no_tag') return state === 'no_tag';
    if (filter === 'queued') return ['print_queued', 'printing'].includes(state);
    if (filter === 'printed') return state === 'tag_printed';
    if (filter === 'failed') return ['print_failed', 'print_unknown'].includes(state);
    if (filter === 'attached') return state === 'attached_tallied';
    return true;
  }), [filter, items]);
  const activeItems = items.filter((item) => item.hallmark_dispatch_excluded !== true);
  const printedCount = activeItems.filter((item) => ['tag_printed', 'attached_tallied'].includes(workflow(item))).length;
  const attachedCount = activeItems.filter((item) => workflow(item) === 'attached_tallied').length;
  const noTagCount = activeItems.filter((item) => workflow(item) === 'no_tag').length;
  const batchMeta = batch?.batch || null;

  async function bulkPrint() {
    if (!selectedPrintable.length) return;
    setPrinting(true);
    try {
      const response = await post('/stock/print-queue/bulk', { tag_numbers: selectedPrintable.map((item) => Number(item.tag_number)) });
      const result = response.data || response;
      const failed = result.failed || [];
      const queuedCount = (result.queued || []).length;
      if (queuedCount) toast.success(`${queuedCount} tags queued in the exact order shown`);
      if (failed.length) toast.error(`${failed.length} tag${failed.length === 1 ? '' : 's'} could not be queued. The other print jobs are safe.`);
      await load({ quiet: true });
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not queue the batch for printing');
    } finally {
      setPrinting(false);
    }
  }

  function toggleTag(tagNumber, checked) {
    setSelectedTags((previous) => {
      const next = new Set(previous);
      if (checked) next.add(Number(tagNumber)); else next.delete(Number(tagNumber));
      return next;
    });
  }

  function selectRecommended() {
    setSelectedTags(new Set(items
      .filter((item) => canQueue(item) && isStoredTagPrintRecommended(item))
      .map((item) => Number(item.tag_number))));
  }

  function selectVisible() {
    setSelectedTags((previous) => new Set([
      ...previous,
      ...filteredItems.filter(canQueue).map((item) => Number(item.tag_number)),
    ]));
  }

  function toggleHallmarkSelection(tagNumber, checked) {
    setHallmarkSelection((previous) => {
      const next = new Set(previous);
      if (checked) next.add(Number(tagNumber)); else next.delete(Number(tagNumber));
      return next;
    });
  }

  async function updateHallmarkExclusion({ wholeBatch = false, excluded = true } = {}) {
    const tagNumbers = [...hallmarkSelection];
    if (!wholeBatch && !tagNumbers.length) return toast.error('Select at least one product');
    if (wholeBatch) {
      const action = excluded ? 'mark every product in this batch as already completed' : 'restore every excluded product in this batch';
      if (!window.confirm(`Are you sure you want to ${action}?`)) return;
    }
    setHallmarkUpdating(true);
    try {
      const response = await post(`/hallmark-dispatches/batches/${encodeURIComponent(batchId)}/exclusion`, {
        tag_numbers: wholeBatch ? [] : tagNumbers,
        whole_batch: wholeBatch,
        excluded,
      });
      const result = response.data || response;
      toast.success(excluded
        ? `${result.updated_count} product${result.updated_count === 1 ? '' : 's'} marked already completed`
        : `${result.updated_count} product${result.updated_count === 1 ? '' : 's'} restored to hallmark dispatch`);
      setHallmarkSelection(new Set());
      if (wholeBatch && excluded) setFilter('excluded');
      await load({ quiet: true });
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not update hallmark dispatch eligibility');
    } finally {
      setHallmarkUpdating(false);
    }
  }

  if (loading) {
    return <AppLayout><div className="flex min-h-[60vh] items-center justify-center bg-[#FBF8F1] text-[#7A685C]"><Loader2 className="mr-2 animate-spin" size={18} /> Loading batch…</div></AppLayout>;
  }

  return (
    <AppLayout>
      <main className="min-h-screen bg-[#FBF8F1] pb-24 text-[#1F1612]">
        <header className="border-b border-[#E7D9BE] bg-card">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 md:px-6">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => navigate('/stock')} className="rounded-xl p-2 hover:bg-[#F5EEDC]" aria-label="Back to stock"><ArrowLeft size={20} /></button>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[.15em] text-[#7A591D]">Stock batch</p>
                <h1 className="font-mono text-lg font-semibold md:text-xl">{batchId}</h1>
                <p className="text-xs text-[#7A685C]">{batch?.supplier_name || items[0]?.supplier_name || 'Supplier'} · {items.length} items</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => navigate(`/stock/hallmark-dispatches?batch=${encodeURIComponent(batchId)}`)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#5C0E1B] px-3 text-xs font-semibold text-white hover:bg-[#76172A]"><Send size={16} /> Hallmark dispatch</button>
              <button type="button" onClick={() => load()} className="rounded-lg border border-[#E7D9BE] p-2.5 text-[#5C4A3F] hover:bg-[#F5EEDC]" aria-label="Refresh batch"><RefreshCw size={17} /></button>
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-6xl space-y-4 px-3 py-4 md:px-6 md:py-6">
          <section className="grid grid-cols-2 overflow-hidden rounded-card border border-[#E7D9BE] bg-card shadow-[0_12px_30px_rgba(73,43,18,.05)] md:grid-cols-4">
            <div className="p-3 md:p-5"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Saved</div><div className="mt-1 font-mono text-xl font-semibold">{items.length}</div></div>
            <div className="border-l border-[#E7D9BE] p-3 md:p-5"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Printed</div><div className="mt-1 font-mono text-xl font-semibold">{printedCount}</div></div>
            <div className="border-t border-[#E7D9BE] p-3 md:border-l md:border-t-0 md:p-5"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">No tag</div><div className="mt-1 font-mono text-xl font-semibold">{noTagCount}</div></div>
            <div className="border-l border-t border-[#E7D9BE] p-3 md:border-t-0 md:p-5"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Bulk scanned</div><div className="mt-1 font-mono text-xl font-semibold">{attachedCount}</div></div>
          </section>

          {batchMeta && (
            <section className="flex flex-wrap gap-x-6 gap-y-2 border-y border-[#E7D9BE] bg-card px-4 py-3 text-xs text-[#6E5B46]">
              <span>Declared <b className="font-mono text-[#1F1612]">{batchMeta.declared_gross_weight_grams == null ? '—' : `${Number(batchMeta.declared_gross_weight_grams).toFixed(3)}g`}</b></span>
              <span>Entered <b className="font-mono text-[#1F1612]">{Number(batchMeta.entered_gross_weight_grams || 0).toFixed(3)}g</b></span>
              <span>Difference <b className="font-mono text-[#1F1612]">{batchMeta.gross_difference_grams == null ? '—' : `${Number(batchMeta.gross_difference_grams) >= 0 ? '+' : ''}${Number(batchMeta.gross_difference_grams).toFixed(3)}g`}</b></span>
              {batchMeta.discrepancy_reason && <span>Reason <b className="text-[#1F1612]">{batchMeta.discrepancy_reason}</b></span>}
            </section>
          )}

          <section className="border-y border-[#D9C9AD] bg-card px-4 py-4 md:flex md:items-center md:justify-between md:gap-5">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-[#2D211B] p-2.5 text-white">{filter === 'excluded' ? <RotateCcw size={18} /> : <CircleOff size={18} />}</div>
              <div><h2 className="text-sm font-semibold">Hallmark dispatch eligibility</h2><p className="mt-1 text-xs leading-5 text-[#6E5B46]">{filter === 'excluded' ? 'These products were completed before dispatch tracking. Select products to restore them.' : 'Select products below that were already completed before this module.'}</p></div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 md:mt-0 md:justify-end">
              <button type="button" onClick={() => setHallmarkSelection(new Set(filteredItems.map((item) => Number(item.tag_number))))} disabled={hallmarkUpdating || !filteredItems.length} className="rounded-lg border border-[#B99E68] bg-card px-3 py-2 text-xs font-semibold text-[#5C4A3F] disabled:opacity-40">Select visible</button>
              {filter === 'excluded' ? <>
                <button type="button" onClick={() => updateHallmarkExclusion({ excluded: false })} disabled={hallmarkUpdating || !hallmarkSelection.size} className="inline-flex items-center gap-2 rounded-lg bg-[hsl(var(--success))] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"><RotateCcw size={14} /> Restore selected</button>
                <button type="button" onClick={() => updateHallmarkExclusion({ wholeBatch: true, excluded: false })} disabled={hallmarkUpdating || !items.some((item) => item.hallmark_dispatch_excluded)} className="rounded-lg border border-[hsl(var(--success)/0.3)] bg-card px-3 py-2 text-xs font-semibold text-[hsl(var(--success))] disabled:opacity-40">Restore all</button>
              </> : <>
                <button type="button" onClick={() => updateHallmarkExclusion({ excluded: true })} disabled={hallmarkUpdating || !hallmarkSelection.size} className="inline-flex items-center gap-2 rounded-lg bg-[#5C0E1B] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"><CircleOff size={14} /> Mark selected completed</button>
                <button type="button" onClick={() => updateHallmarkExclusion({ wholeBatch: true, excluded: true })} disabled={hallmarkUpdating || !items.some((item) => !item.hallmark_dispatch_excluded)} className="rounded-lg border border-[#5C0E1B] bg-card px-3 py-2 text-xs font-semibold text-[#5C0E1B] disabled:opacity-40">Mark whole batch</button>
              </>}
            </div>
          </section>

          <section className="rounded-card border border-[#D6C08E] bg-[#F7EEDB] p-4 md:flex md:items-center md:justify-between md:gap-5">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-[#5C0E1B] p-2.5 text-[#FFF7E8]"><Printer size={19} /></div>
              <div><h2 className="font-semibold">Print selected tags in list order</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-[#6E5B46]">Selection never changes the saved order. Heavy no-HUID items can stay untagged or be manually selected here.</p></div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 md:mt-0 md:justify-end">
              <button type="button" onClick={selectRecommended} disabled={printing} className="rounded-lg border border-[#B99E68] bg-card px-3 py-2 text-xs font-semibold text-[#5C4A3F] hover:bg-[#FFFDF8]">Recommended</button>
              <button type="button" onClick={selectVisible} disabled={printing || !filteredItems.some(canQueue)} className="rounded-lg border border-[#B99E68] bg-card px-3 py-2 text-xs font-semibold text-[#5C4A3F] hover:bg-[#FFFDF8]">Select visible</button>
              <button type="button" onClick={() => setSelectedTags(new Set())} disabled={printing || selectedTags.size === 0} className="rounded-lg border border-[#B99E68] bg-card px-3 py-2 text-xs font-semibold text-[#5C4A3F] hover:bg-[#FFFDF8]">Clear</button>
              <button type="button" onClick={bulkPrint} disabled={printing || !selectedPrintable.length} className="flex items-center justify-center gap-2 rounded-xl bg-[#5C0E1B] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#76172A] active:scale-[.99] disabled:opacity-45">
                {printing ? <Loader2 size={17} className="animate-spin" /> : <Printer size={17} />}
                {printing ? 'Queueing…' : selectedPrintable.length ? `Print selected ${selectedPrintable.length}` : 'Select tags'}
              </button>
            </div>
          </section>

          <section className="flex gap-2 overflow-x-auto border-b border-[#E7D9BE] pb-3">
            {FILTERS.map(([value, label]) => {
              const count = items.filter((item) => {
                const state = workflow(item);
                if (value === 'excluded') return item.hallmark_dispatch_excluded === true;
                if (item.hallmark_dispatch_excluded === true) return false;
                if (value === 'recommended') return isStoredTagPrintRecommended(item);
                if (value === 'no_tag') return state === 'no_tag';
                if (value === 'queued') return ['print_queued', 'printing'].includes(state);
                if (value === 'printed') return state === 'tag_printed';
                if (value === 'failed') return ['print_failed', 'print_unknown'].includes(state);
                if (value === 'attached') return state === 'attached_tallied';
                return true;
              }).length;
              return <button key={value} type="button" onClick={() => { setFilter(value); setHallmarkSelection(new Set()); }} className={`shrink-0 rounded-lg border px-3 py-2 text-xs font-semibold ${filter === value ? 'border-[#5C0E1B] bg-[#5C0E1B] text-white' : 'border-[#E7D9BE] bg-white text-[#5C4A3F] hover:border-[#B58A3A]'}`}>{label} <span className="ml-1 font-mono opacity-70">{count}</span></button>;
            })}
          </section>

          {filteredItems.length === 0 ? (
            <div className="rounded-card border border-dashed border-[#D6C08E] bg-card p-10 text-center text-sm text-[#7A685C] shadow-card">{filter === 'excluded' ? 'No products are marked already completed.' : 'No products match this filter.'}</div>
          ) : (
            <section className="overflow-hidden rounded-card border border-[#E7D9BE] bg-card shadow-card">
              <div className="hidden grid-cols-[3rem_4rem_7rem_1fr_8rem_11rem_3rem] gap-3 border-b border-[#E7D9BE] bg-[#F5EEDC] px-4 py-2 text-[10px] font-semibold uppercase tracking-wider text-[#7A685C] md:grid">
                <span>Print</span><span>Choose</span><span>Tag</span><span>Item</span><span>Weight</span><span>Tag status</span><span />
              </div>
              <div className="divide-y divide-[#EFE5D2]">
                {filteredItems.map((item) => {
                  const state = workflow(item);
                  const flow = FLOW[state] || FLOW.product_added;
                  const Icon = flow.Icon;
                  const queueable = canQueue(item);
                  const selected = selectedTags.has(Number(item.tag_number));
                  const selectedForHallmark = hallmarkSelection.has(Number(item.tag_number));
                  const recommendation = isStoredTagPrintRecommended(item);
                  return (
                    <div key={item.id || item.tag_number} className="grid gap-3 p-4 md:grid-cols-[3rem_4rem_7rem_1fr_8rem_11rem_3rem] md:items-center">
                      <label className="flex items-center gap-2 text-xs text-[#7A685C] md:justify-center" title={queueable ? 'Select this tag for printing' : flow.label}>
                        <input type="checkbox" className="h-5 w-5 accent-[#5C0E1B]" checked={selected} disabled={!queueable || printing} onChange={(event) => toggleTag(item.tag_number, event.target.checked)} />
                        <span className="md:hidden">Print</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs font-medium text-[#5C4A3F] md:justify-center" title={filter === 'excluded' ? 'Select to restore' : 'Select as already completed'}>
                        <input type="checkbox" className="h-5 w-5 accent-[#5C0E1B]" checked={selectedForHallmark} disabled={hallmarkUpdating} onChange={(event) => toggleHallmarkSelection(item.tag_number, event.target.checked)} />
                        <span className="md:hidden">{filter === 'excluded' ? 'Restore' : 'Hallmark done'}</span>
                      </label>
                      <div className="font-mono text-sm font-semibold text-[#5C0E1B]">#{item.tag_number}</div>
                      <div><div className="font-semibold">{item.item_name}</div><div className="mt-0.5 text-xs text-[#7A685C]">{item.category} · {item.purity} · wastage {Number(item.wastage_percent || 0)}%{item.storage_location_name ? ` · ${item.storage_location_name}` : ''}</div><div className="mt-1 text-[10px] font-semibold uppercase text-[#7A591D]">{item.hallmark_dispatch_excluded ? 'Hallmark already completed' : recommendation ? (item.tag_print_reason === 'has_huid' ? 'Has HUID' : 'Under 2g') : item.tag_print_reason === 'manual' ? 'Manually selected' : 'Not recommended'}</div></div>
                      <div className="font-mono text-xs"><div>{Number(item.gross_weight_grams || 0).toFixed(3)}g G</div><div className="text-[#9A8674]">{Number(item.net_weight_grams || 0).toFixed(3)}g N</div></div>
                      <div><span className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${flow.className}`}><Icon size={13} /> {flow.label}</span></div>
                      <button type="button" onClick={() => navigate(`/stock/${item.tag_number}/edit`)} className="rounded-lg p-2 text-[#7A685C] hover:bg-[#F5EEDC]" aria-label={`Open tag ${item.tag_number}`}><Pencil size={15} /></button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="grid gap-3 md:grid-cols-3">
            <div className="rounded-card bg-[#5C0E1B] p-4 text-white"><PackageCheck size={19} className="text-[#D8BB7B]" /><div className="mt-3 text-sm font-semibold">1. Items saved</div><p className="mt-1 text-xs text-[#E6D7BE]">Each product now has its own ERP tag number.</p></div>
            <div className="rounded-card border border-[#E7D9BE] bg-card p-4 shadow-card"><Printer size={19} className="text-[#7A591D]" /><div className="mt-3 text-sm font-semibold">2. Print and attach</div><p className="mt-1 text-xs text-[#7A685C]">Keep the printed order and attach every label to the matching item.</p></div>
            <div className="rounded-card border border-[#E7D9BE] bg-card p-4 shadow-card"><ScanLine size={19} className="text-[#7A591D]" /><div className="mt-3 text-sm font-semibold">3. Bulk scan on UTouch2</div><p className="mt-1 text-xs text-[#7A685C]">The gun verifies all attached tags. You can name the tray or box afterward.</p></div>
          </section>
        </div>
      </main>
    </AppLayout>
  );
}
