import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, RefreshCw, Scissors, X } from 'lucide-react';
import { toast } from 'sonner';
import { post } from '../../utils/api';
import Modal from '../ui/Modal';
import {
  buildSafeSplitAllocationSuggestion,
  calculateSplitInvoicePreviews,
} from '../../utils/invoiceCorrectionCalculations';

const number = value => Number.isFinite(Number.parseFloat(value)) ? Number.parseFloat(value) : 0;
const fmt = value => number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const inputClass = 'h-10 w-full rounded-md border border-stone-200 bg-white px-2.5 text-xs text-stone-800 dark:bg-[#2A211B] dark:text-stone-100 outline-none focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A]';

export default function InvoiceSplitModal({ invoice, onClose, onSplit }) {
  const [selected, setSelected] = useState(() => new Set());
  const [newDiscount, setNewDiscount] = useState('0');
  const [newAdvance, setNewAdvance] = useState('0');
  const [paymentMoves, setPaymentMoves] = useState(() => (invoice.payments || []).map(() => '0'));
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const splitKey = useRef(null);
  const firmId = invoice.firm_id || 'NJ';
  const items = invoice.items || [];

  const selectedIndexes = useMemo(() => [...selected].sort((a, b) => a - b), [selected]);
  const suggestion = useMemo(
    () => buildSafeSplitAllocationSuggestion({ invoice, selectedIndexes }),
    [invoice, selectedIndexes],
  );

  useEffect(() => {
    setNewDiscount(suggestion.newDiscount.toFixed(2));
    setNewAdvance(suggestion.newAdvance.toFixed(2));
    setPaymentMoves(suggestion.paymentMoves.map(amount => amount.toFixed(2)));
  }, [suggestion]);

  const splitPreviews = useMemo(() => calculateSplitInvoicePreviews({
    invoice,
    selectedIndexes,
    newDiscount,
    newAdvance,
    paymentMoves,
  }), [invoice, selectedIndexes, newDiscount, newAdvance, paymentMoves]);
  const {
    sourceItems,
    newItems: selectedItems,
    sourcePreview,
    newPreview,
    totalsReconcile,
  } = splitPreviews;

  const autoBalance = () => {
    setNewDiscount(suggestion.newDiscount.toFixed(2));
    setNewAdvance(suggestion.newAdvance.toFixed(2));
    setPaymentMoves(suggestion.paymentMoves.map(amount => amount.toFixed(2)));
  };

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
    if (!totalsReconcile) { toast.error('This legacy invoice must be opened in Edit Invoice and saved once before splitting'); return; }
    if (sourcePreview.overpayment > 0.005) { toast.error(`Original invoice would be overpaid by ₹${fmt(sourcePreview.overpayment)}. Use Auto balance or move more money to the new invoice.`); return; }
    if (newPreview.overpayment > 0.005) { toast.error(`New invoice would be overpaid by ₹${fmt(newPreview.overpayment)}. Use Auto balance or move less money to it.`); return; }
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
    <Modal onClose={() => !saving && onClose()} dismissible={!saving} z={70} align="end" className="p-0 sm:p-4">
      <div className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-xl bg-card shadow-card-lg sm:rounded-xl" onMouseDown={event => event.stopPropagation()}>
        <header className="flex items-start justify-between border-b border-stone-200 px-4 py-3 sm:px-5">
          <div><div className="flex items-center gap-2 text-sm font-bold text-stone-900 dark:text-stone-100"><Scissors size={17} /> Split finalized invoice</div><p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">{invoice.invoice_number} keeps its number; the moved items get the next {firmId} number.</p></div>
          <button onClick={onClose} className="rounded-md p-2 text-stone-500 dark:text-stone-400 transition-transform active:scale-95" aria-label="Close"><X size={18} /></button>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          <p className="mb-2 text-[10px] font-bold uppercase text-stone-500 dark:text-stone-400">Select items to move into the new invoice</p>
          <div className="space-y-2">
            {items.map((item, index) => (
              <label key={`${item.barcode || 'manual'}-${index}`} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 ${selected.has(index) ? 'border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]' : 'border-stone-200'}`}>
                <input type="checkbox" checked={selected.has(index)} onChange={() => toggle(index)} className="h-4 w-4 accent-[#B58A3A]" />
                <span className="flex h-6 w-6 items-center justify-center rounded bg-card text-[10px] font-bold text-stone-600 dark:text-stone-300">{index + 1}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-stone-800 dark:text-stone-100">{item.description || 'Item'}{item.barcode ? ` · Tag ${item.barcode}` : ''}</span><span className="text-[10px] text-stone-500 dark:text-stone-400">{item.purity} · {item.net_weight}g · {item.huid || 'No HUID'}</span></span>
                <span className="text-xs font-bold text-stone-900 dark:text-stone-100">₹{fmt(item.total_value || (number(item.total_value_before_tax) + number(item.cgst_amount) + number(item.sgst_amount) + number(item.igst_amount)))}</span>
              </label>
            ))}
          </div>

          <div className="mt-5 grid gap-4 border-t border-stone-200 pt-4 sm:grid-cols-2">
            <section>
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-[10px] font-bold uppercase text-stone-500 dark:text-stone-400">Move money to new invoice</p>
                <button type="button" onClick={autoBalance} disabled={!selectedIndexes.length} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-2.5 text-[10px] font-bold text-[#7A591D] dark:text-[#C89B4B] disabled:opacity-40"><RefreshCw size={12} /> Auto balance</button>
              </div>
              <div className="space-y-3">
                <label><span className="mb-1 block text-[10px] text-stone-500 dark:text-stone-400">Discount from original ₹{fmt(invoice.discount_amount)}</span><input type="number" min="0" step="0.01" className={inputClass} value={newDiscount} onChange={event => setNewDiscount(event.target.value)} /></label>
                <label><span className="mb-1 block text-[10px] text-stone-500 dark:text-stone-400">Advance from original ₹{fmt(invoice.advance_amount)}</span><input type="number" min="0" step="0.01" className={inputClass} value={newAdvance} onChange={event => setNewAdvance(event.target.value)} /></label>
                {(invoice.payments || []).map((payment, index) => <label key={index}><span className="mb-1 block text-[10px] text-stone-500 dark:text-stone-400">{payment.method || payment.mode} payment from ₹{fmt(payment.amount)}{payment.reference_number ? ` · ${payment.reference_number}` : ''}</span><input type="number" min="0" step="0.01" className={inputClass} value={paymentMoves[index] || '0'} onChange={event => setPaymentMoves(current => current.map((value, currentIndex) => currentIndex === index ? event.target.value : value))} /></label>)}
                <label><span className="mb-1 block text-[10px] text-stone-500 dark:text-stone-400">New invoice notes</span><textarea rows={2} className="w-full rounded-md border border-stone-200 p-2.5 text-xs outline-none focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A]" value={notes} onChange={event => setNotes(event.target.value)} /></label>
              </div>
            </section>

            <section>
              <p className="mb-2 text-[10px] font-bold uppercase text-stone-500 dark:text-stone-400">Preview</p>
              <div className="overflow-hidden rounded-lg border border-stone-200">
                <div className="border-b border-stone-200 bg-stone-50 px-3 py-2"><div className="text-[10px] font-bold uppercase text-stone-500 dark:text-stone-400">Original invoice keeps</div><div className="mt-1 flex justify-between text-xs"><span>{sourceItems.length} item(s)</span><strong>₹{fmt(sourcePreview.grandTotal)}</strong></div><div className="mt-1 flex justify-between text-[10px] text-stone-500 dark:text-stone-400"><span>Paid + advance</span><span>₹{fmt(sourcePreview.paid + sourcePreview.advance)}</span></div><div className={`flex justify-between text-[10px] ${sourcePreview.overpayment > 0.005 ? 'font-bold text-destructive' : 'text-stone-500 dark:text-stone-400'}`}><span>{sourcePreview.overpayment > 0.005 ? 'Overpaid' : 'Due'}</span><span>₹{fmt(sourcePreview.overpayment > 0.005 ? sourcePreview.overpayment : sourcePreview.balanceDue)}</span></div></div>
                <div className="px-3 py-2"><div className="text-[10px] font-bold uppercase text-[#7A591D] dark:text-[#C89B4B]">New invoice receives</div><div className="mt-1 flex justify-between text-xs"><span>{selectedItems.length} item(s)</span><strong>₹{fmt(newPreview.grandTotal)}</strong></div><div className="mt-1 flex justify-between text-[10px] text-stone-500 dark:text-stone-400"><span>Paid + advance</span><span>₹{fmt(newPreview.paid + newPreview.advance)}</span></div><div className={`flex justify-between text-[10px] ${newPreview.overpayment > 0.005 ? 'font-bold text-destructive' : 'text-stone-500 dark:text-stone-400'}`}><span>{newPreview.overpayment > 0.005 ? 'Overpaid' : 'Due'}</span><span>₹{fmt(newPreview.overpayment > 0.005 ? newPreview.overpayment : newPreview.balanceDue)}</span></div></div>
              </div>
              <p className="mt-2 text-[10px] leading-4 text-stone-500 dark:text-stone-400">The backend preserves the original combined total, moves tracked stock links, reassigns advance ledger usage, connects both invoices, and writes a revision snapshot in one MongoDB transaction.</p>
            </section>
          </div>
        </main>

        <footer className="flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-4 py-3 sm:px-5">
          <button onClick={onClose} className="h-10 rounded-md border border-stone-300 px-4 text-xs font-semibold text-stone-700 dark:text-stone-300 transition-transform active:scale-[0.97]">Cancel</button>
          <button onClick={submit} disabled={saving || !selectedIndexes.length || selectedIndexes.length >= items.length} className="flex h-10 items-center gap-2 rounded-md bg-[#B58A3A] px-4 text-xs font-bold text-white transition-transform active:scale-[0.97] disabled:opacity-50"><Check size={15} /> {saving ? 'Splitting safely...' : 'Create split invoice'}</button>
        </footer>
      </div>
    </Modal>
  );
}
