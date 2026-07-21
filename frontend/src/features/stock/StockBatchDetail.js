import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, CheckCircle2, CircleAlert, Loader2, PackageCheck, Pencil,
  Printer, RefreshCw, ScanLine, Tag,
} from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '../../components/AppLayout';
import { get, post } from '../../utils/api';
import { getBatchItems } from './stockBatchUtils';

const FLOW = {
  product_added: { label: 'Ready to print', className: 'bg-amber-50 text-amber-800', Icon: Tag },
  print_queued: { label: 'In print queue', className: 'bg-blue-50 text-blue-800', Icon: Printer },
  printing: { label: 'Printing', className: 'bg-blue-50 text-blue-800', Icon: Printer },
  tag_printed: { label: 'Printed — attach tag', className: 'bg-orange-50 text-orange-800', Icon: ScanLine },
  print_failed: { label: 'Print failed', className: 'bg-red-50 text-red-800', Icon: CircleAlert },
  print_unknown: { label: 'Check printer', className: 'bg-red-50 text-red-800', Icon: CircleAlert },
  attached_tallied: { label: 'Attached and scanned', className: 'bg-emerald-50 text-emerald-800', Icon: CheckCircle2 },
};

function workflow(item) {
  if (item.tag_workflow_state) return item.tag_workflow_state;
  if (item.rfid_epc && item.rfid_tid) return 'attached_tallied';
  return 'product_added';
}

export default function StockBatchDetail() {
  const { batchId } = useParams();
  const navigate = useNavigate();
  const [batch, setBatch] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [printing, setPrinting] = useState(false);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    try {
      const response = await get(`/stock/batches/${encodeURIComponent(batchId)}`);
      const data = response.data || response;
      setBatch(data);
      setItems(getBatchItems(data));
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

  const printable = useMemo(() => items.filter((item) => ['product_added', 'print_failed'].includes(workflow(item))), [items]);
  const printedCount = items.filter((item) => ['tag_printed', 'attached_tallied'].includes(workflow(item))).length;
  const attachedCount = items.filter((item) => workflow(item) === 'attached_tallied').length;

  async function bulkPrint() {
    if (!printable.length) return;
    setPrinting(true);
    try {
      const response = await post('/stock/print-queue/bulk', { tag_numbers: printable.map((item) => Number(item.tag_number)) });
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

  if (loading) {
    return <AppLayout><div className="flex min-h-[60vh] items-center justify-center bg-[#FBF8F1] text-[#7A685C]"><Loader2 className="mr-2 animate-spin" size={18} /> Loading batch…</div></AppLayout>;
  }

  return (
    <AppLayout>
      <main className="min-h-screen bg-[#FBF8F1] pb-24 text-[#1F1612]">
        <header className="border-b border-[#E7D9BE] bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 md:px-6">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => navigate('/stock')} className="rounded-xl p-2 hover:bg-[#F5EEDC]" aria-label="Back to stock"><ArrowLeft size={20} /></button>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[.15em] text-[#9C7530]">Stock batch</p>
                <h1 className="font-mono text-lg font-semibold md:text-xl">{batchId}</h1>
                <p className="text-xs text-[#7A685C]">{batch?.supplier_name || items[0]?.supplier_name || 'Supplier'} · {items.length} items</p>
              </div>
            </div>
            <button type="button" onClick={() => load()} className="rounded-xl border border-[#E7D9BE] p-2.5 text-[#5C4A3F] hover:bg-[#F5EEDC]" aria-label="Refresh batch"><RefreshCw size={17} /></button>
          </div>
        </header>

        <div className="mx-auto max-w-6xl space-y-4 px-3 py-4 md:px-6 md:py-6">
          <section className="grid grid-cols-3 overflow-hidden rounded-2xl border border-[#E7D9BE] bg-white shadow-[0_12px_30px_rgba(73,43,18,.05)]">
            <div className="p-3 md:p-5"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Saved</div><div className="mt-1 font-mono text-xl font-semibold">{items.length}</div></div>
            <div className="border-x border-[#E7D9BE] p-3 md:p-5"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Printed</div><div className="mt-1 font-mono text-xl font-semibold">{printedCount}</div></div>
            <div className="p-3 md:p-5"><div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Bulk scanned</div><div className="mt-1 font-mono text-xl font-semibold">{attachedCount}</div></div>
          </section>

          <section className="rounded-2xl border border-[#D6C08E] bg-[#F7EEDB] p-4 md:flex md:items-center md:justify-between md:gap-5">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-[#5C0E1B] p-2.5 text-[#FFF7E8]"><Printer size={19} /></div>
              <div><h2 className="font-semibold">Print all tags in list order</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-[#6E5B46]">After printing, attach tag #1 to item #1, tag #2 to item #2, and so on. Then use UTouch2 Bulk scan to verify them together.</p></div>
            </div>
            <button type="button" onClick={bulkPrint} disabled={printing || !printable.length} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#5C0E1B] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#76172A] active:scale-[.99] disabled:opacity-45 md:mt-0 md:w-auto">
              {printing ? <Loader2 size={17} className="animate-spin" /> : <Printer size={17} />}
              {printing ? 'Queueing…' : printable.length ? `Bulk print ${printable.length} tags` : 'All printable tags queued'}
            </button>
          </section>

          {items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#D6C08E] bg-white p-10 text-center text-sm text-[#7A685C]">No items were returned for this batch.</div>
          ) : (
            <section className="overflow-hidden rounded-2xl border border-[#E7D9BE] bg-white">
              <div className="hidden grid-cols-[3rem_7rem_1fr_8rem_11rem_3rem] gap-3 border-b border-[#E7D9BE] bg-[#F5EEDC] px-4 py-2 text-[10px] font-semibold uppercase tracking-wider text-[#7A685C] md:grid">
                <span>No.</span><span>Tag</span><span>Item</span><span>Weight</span><span>Tag status</span><span />
              </div>
              <div className="divide-y divide-[#EFE5D2]">
                {items.map((item, index) => {
                  const state = workflow(item);
                  const flow = FLOW[state] || FLOW.product_added;
                  const Icon = flow.Icon;
                  return (
                    <div key={item.id || item.tag_number} className="grid gap-3 p-4 md:grid-cols-[3rem_7rem_1fr_8rem_11rem_3rem] md:items-center">
                      <div className="hidden font-mono text-sm text-[#9A8674] md:block">{index + 1}</div>
                      <div className="font-mono text-sm font-semibold text-[#5C0E1B]">#{item.tag_number}</div>
                      <div><div className="font-semibold">{item.item_name}</div><div className="mt-0.5 text-xs text-[#7A685C]">{item.category} · {item.purity} · wastage {Number(item.wastage_percent || 0)}%{item.storage_location_name ? ` · ${item.storage_location_name}` : ''}</div></div>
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
            <div className="rounded-2xl bg-[#5C0E1B] p-4 text-white"><PackageCheck size={19} className="text-[#D8BB7B]" /><div className="mt-3 text-sm font-semibold">1. Items saved</div><p className="mt-1 text-xs text-[#E6D7BE]">Each product now has its own ERP tag number.</p></div>
            <div className="rounded-2xl border border-[#E7D9BE] bg-white p-4"><Printer size={19} className="text-[#9C7530]" /><div className="mt-3 text-sm font-semibold">2. Print and attach</div><p className="mt-1 text-xs text-[#7A685C]">Keep the printed order and attach every label to the matching item.</p></div>
            <div className="rounded-2xl border border-[#E7D9BE] bg-white p-4"><ScanLine size={19} className="text-[#9C7530]" /><div className="mt-3 text-sm font-semibold">3. Bulk scan on UTouch2</div><p className="mt-1 text-xs text-[#7A685C]">The gun verifies all attached tags. You can name the tray or box afterward.</p></div>
          </section>
        </div>
      </main>
    </AppLayout>
  );
}
