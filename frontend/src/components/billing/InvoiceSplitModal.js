import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Scissors, X } from 'lucide-react';
import { toast } from 'sonner';
import { post } from '../../utils/api';
import { calculateCorrectionInvoice, inferInvoiceTaxMode } from '../../utils/invoiceCorrectionCalculations';

const number = value => Number.isFinite(Number.parseFloat(value)) ? Number.parseFloat(value) : 0;
const fmt = value => number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const inputClass = 'h-10 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-amber-500';

function itemGross(item, taxMode, firmId) {
  return calculateCorrectionInvoice({ items: [item], taxMode, firmId }).gross;
}

export default function InvoiceSplitModal({ invoice, onClose, onSplit }) {
  const [selected, setSelected] = useState(() => new Set());
  const [newDiscount, setNewDiscount] = useState('0');
  const [newAdvance, setNewAdvance] = useState('0');
  const [paymentMoves, setPaymentMoves] = useState(() => (invoice.payments || []).map(() => '0'));
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const splitKey = useRef(null);
  const firmId = invoice.firm_id || 'NJ';
  const taxMode = inferInvoiceTaxMode(invoice);
  const items = invoice.items || [];

  const selectedIndexes = useMemo(() => [...selected].sort((a, b) => a - b), [selected]);
  const selectedItems = selectedIndexes.map(index => items[index]);
  const sourceItems = items.filter((_, index) => !selected.has(index));
  const selectedWeight = useMemo(() => selectedItems.reduce((sum, item) => sum + itemGross(item, taxMode, firmId), 0), [selectedItems, taxMode, firmId]);
  const totalWeight = useMemo(() => items.reduce((sum, item) => sum + itemGross(item, taxMode, firmId), 0), [items, taxMode, firmId]);
  const ratio = totalWeight > 0 ? selectedWeight / totalWeight : 0;

  useEffect(() => {
    const discount = number(invoice.discount_amount) * ratio;
    const advance = number(invoice.advance_amount) * ratio;
    setNewDiscount(discount.toFixed(2));
    setNewAdvance(advance.toFixed(2));
    setPaymentMoves((invoice.payments || []).map(payment => (number(payment.amount) * ratio).toFixed(2)));
  }, [ratio, invoice.discount_amount, invoice.advance_amount, invoice.payments]);

  const sourcePreview = useMemo(() => calculateCorrectionInvoice({
    items: sourceItems,
    firmId,
    taxMode,
    discountMode: 'fixed',
    discountValue: Math.max(0, number(invoice.discount_amount) - number(newDiscount)),
    payments: (invoice.payments || []).map((payment, index) => ({ ...payment, amount: Math.max(0, number(payment.amount) - number(paymentMoves[index])) })),
    advanceAmount: Math.max(0, number(invoice.advance_amount) - number(newAdvance)),
  }), [sourceItems, firmId, taxMode, invoice.discount_amount, invoice.payments, invoice.advance_amount, newDiscount, newAdvance, paymentMoves]);
  const newPreview = useMemo(() => calculateCorrectionInvoice({
    items: selectedItems,
    firmId,
    taxMode,
    discountMode: 'fixed',
    discountValue: number(newDiscount),
    payments: (invoice.payments || []).map((payment, index) => ({ ...payment, amount: number(paymentMoves[index]) })),
    advanceAmount: number(newAdvance),
  }), [selectedItems, firmId, taxMode, invoice.payments, newDiscount, newAdvance, paymentMoves]);

  const toggle = index => setSelected(current => {
    const next = new Set(current);
    if (next.has(index)) next.delete(index); else next.add(index);
    return next;
  });

  const submit = async () => {
    if (saving) return;
    if (!selectedIndexes.length) { toast.error('Select at least one item for the new invoice'); return; }
    if (selectedIndexes.length >= items.length) { toast.error('Keep at least one item on the original invoice'); return; }
    if (number(newDiscount) > number(invoice.discount_amount) + 0.01) { toast.error('Moved discount exceeds original discount'); return; }
    if (number(newAdvance) > number(invoice.advance_amount) + 0.01) { toast.error('Moved advance exceeds original advance'); return; }
    const invalidPayment = (invoice.payments || []).findIndex((payment, index) => number(paymentMoves[index]) > number(payment.amount) + 0.01);
    if (invalidPayment >= 0) { toast.error(`Payment ${invalidPayment + 1} allocation is too high`); return; }
    if (sourcePreview.overpayment > 0.005 || newPreview.overpayment > 0.005) { toast.error('One split invoice would be overpaid. Adjust payment or advance allocation.'); return; }
    if (!window.confirm(`Split ${invoice.invoice_number}?\n\nOriginal keeps ${sourceItems.length} item(s).\nNew invoice receives ${selectedItems.length} item(s) and the next ${firmId} invoice number.`)) return;
    if (!splitKey.current) splitKey.current = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`;
    setSaving(true);
    try {
      const response = await post(`/invoices/${invoice.id}/split`, {
        expected_updated_at: invoice.updated_at || null,
        item_indexes: selectedIndexes,
        new_invoice_discount_amount: number(newDiscount),
        new_invoice_advance_amount: number(newAdvance),
        payment_allocations: paymentMoves.map((amount, index) => ({ payment_index: index, amount: number(amount) })),
        new_invoice_notes: notes || null,
      }, { headers: { 'Idempotency-Key': splitKey.current } });
      const result = response.data || response;
      toast.success(`Created ${result.new_invoice.invoice_number}; original ${result.source_invoice.invoice_number} kept its number`);
      onSplit?.(result);
    } catch (error) {
      toast.error(error?.sanitizedMessage || error?.response?.data?.detail || 'Could not split invoice');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-xl bg-white shadow-2xl sm:rounded-xl" onMouseDown={event => event.stopPropagation()}>
        <header className="flex items-start justify-between border-b border-slate-200 px-4 py-3 sm:px-5">
          <div><div className="flex items-center gap-2 text-sm font-bold text-slate-900"><Scissors size={17} /> Split finalized invoice</div><p className="mt-0.5 text-[11px] text-slate-500">{invoice.invoice_number} keeps its number; the moved items get the next {firmId} number.</p></div>
          <button onClick={onClose} className="rounded-md p-2 text-slate-500 transition-transform active:scale-95" aria-label="Close"><X size={18} /></button>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          <p className="mb-2 text-[10px] font-bold uppercase text-slate-500">Select items to move into the new invoice</p>
          <div className="space-y-2">
            {items.map((item, index) => (
              <label key={`${item.barcode || 'manual'}-${index}`} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 ${selected.has(index) ? 'border-amber-500 bg-amber-50' : 'border-slate-200'}`}>
                <input type="checkbox" checked={selected.has(index)} onChange={() => toggle(index)} className="h-4 w-4 accent-amber-600" />
                <span className="flex h-6 w-6 items-center justify-center rounded bg-white text-[10px] font-bold text-slate-600">{index + 1}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-slate-800">{item.description || 'Item'}{item.barcode ? ` · Tag ${item.barcode}` : ''}</span><span className="text-[10px] text-slate-500">{item.purity} · {item.net_weight}g · {item.huid || 'No HUID'}</span></span>
                <span className="text-xs font-bold text-slate-900">₹{fmt(item.total_value || (number(item.total_value_before_tax) + number(item.cgst_amount) + number(item.sgst_amount) + number(item.igst_amount)))}</span>
              </label>
            ))}
          </div>

          <div className="mt-5 grid gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2">
            <section>
              <p className="mb-2 text-[10px] font-bold uppercase text-slate-500">Move money to new invoice</p>
              <div className="space-y-3">
                <label><span className="mb-1 block text-[10px] text-slate-500">Discount from original ₹{fmt(invoice.discount_amount)}</span><input type="number" className={inputClass} value={newDiscount} onChange={event => setNewDiscount(event.target.value)} /></label>
                <label><span className="mb-1 block text-[10px] text-slate-500">Advance from original ₹{fmt(invoice.advance_amount)}</span><input type="number" className={inputClass} value={newAdvance} onChange={event => setNewAdvance(event.target.value)} /></label>
                {(invoice.payments || []).map((payment, index) => <label key={index}><span className="mb-1 block text-[10px] text-slate-500">{payment.method || payment.mode} payment from ₹{fmt(payment.amount)}{payment.reference_number ? ` · ${payment.reference_number}` : ''}</span><input type="number" className={inputClass} value={paymentMoves[index] || '0'} onChange={event => setPaymentMoves(current => current.map((value, currentIndex) => currentIndex === index ? event.target.value : value))} /></label>)}
                <label><span className="mb-1 block text-[10px] text-slate-500">New invoice notes</span><textarea rows={2} className="w-full rounded-md border border-slate-200 p-2.5 text-xs outline-none focus:border-amber-500" value={notes} onChange={event => setNotes(event.target.value)} /></label>
              </div>
            </section>

            <section>
              <p className="mb-2 text-[10px] font-bold uppercase text-slate-500">Preview</p>
              <div className="overflow-hidden rounded-lg border border-slate-200">
                <div className="border-b border-slate-200 bg-slate-50 px-3 py-2"><div className="text-[10px] font-bold uppercase text-slate-500">Original invoice keeps</div><div className="mt-1 flex justify-between text-xs"><span>{sourceItems.length} item(s)</span><strong>₹{fmt(sourcePreview.grandTotal)}</strong></div><div className="mt-1 flex justify-between text-[10px] text-slate-500"><span>Paid + advance</span><span>₹{fmt(sourcePreview.paid + sourcePreview.advance)}</span></div><div className="flex justify-between text-[10px] text-slate-500"><span>Due</span><span>₹{fmt(sourcePreview.balanceDue)}</span></div></div>
                <div className="px-3 py-2"><div className="text-[10px] font-bold uppercase text-amber-700">New invoice receives</div><div className="mt-1 flex justify-between text-xs"><span>{selectedItems.length} item(s)</span><strong>₹{fmt(newPreview.grandTotal)}</strong></div><div className="mt-1 flex justify-between text-[10px] text-slate-500"><span>Paid + advance</span><span>₹{fmt(newPreview.paid + newPreview.advance)}</span></div><div className="flex justify-between text-[10px] text-slate-500"><span>Due</span><span>₹{fmt(newPreview.balanceDue)}</span></div></div>
              </div>
              <p className="mt-2 text-[10px] leading-4 text-slate-500">The backend preserves the original combined total, moves tracked stock links, reassigns advance ledger usage, connects both invoices, and writes a revision snapshot in one MongoDB transaction.</p>
            </section>
          </div>
        </main>

        <footer className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
          <button onClick={onClose} className="h-10 rounded-md border border-slate-300 px-4 text-xs font-semibold text-slate-700 transition-transform active:scale-[0.97]">Cancel</button>
          <button onClick={submit} disabled={saving || !selectedIndexes.length || selectedIndexes.length >= items.length} className="flex h-10 items-center gap-2 rounded-md bg-amber-600 px-4 text-xs font-bold text-white transition-transform active:scale-[0.97] disabled:opacity-50"><Check size={15} /> {saving ? 'Splitting safely...' : 'Create split invoice'}</button>
        </footer>
      </div>
    </div>
  );
}
