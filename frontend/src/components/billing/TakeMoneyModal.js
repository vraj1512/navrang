import React, { useRef, useState } from 'react';
import { CheckCircle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import ResponsiveFormSheet from '../ResponsiveFormSheet';
import InvoiceVoucherModal from './InvoiceVoucherModal';
import { get, post } from '../../utils/api';
import { generateInvoiceVoucherImage } from '../../utils/invoiceVoucherGenerator';

const fmt = n => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const newIdempotencyKey = () => (typeof crypto !== 'undefined' && crypto.randomUUID)
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

// Take money on a finalized invoice with a due balance. Records one manual
// payment with the same safety contract as Split Pay (fresh updated_at +
// Idempotency-Key), then — like the installment plan flow — draws a receipt
// photo: this bill, this much jama, this much left (or fully paid).
export default function TakeMoneyModal({ invoice, onClose, onDone }) {
  // Snapshot the bill: onDone() may refresh the parent list and drop the
  // invoice object while the receipt photo is still on screen.
  const [bill] = useState(invoice);
  const [amount, setAmount] = useState(String(Math.round(bill.balance_due || 0)));
  const [mode, setMode] = useState('Cash');
  const [ref, setRef] = useState('');
  const [saving, setSaving] = useState(false);
  const [voucher, setVoucher] = useState(null); // { image, data }
  const paymentKey = useRef(newIdempotencyKey());
  const PAY_MODES = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Old Gold Exchange'];

  const save = async () => {
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) { toast.error('Enter a valid amount'); return; }
    if (amt > (bill.balance_due || 0) + 1) { toast.error(`Cannot collect more than due (${fmt(bill.balance_due)})`); return; }
    setSaving(true);
    try {
      const detail = await get(`/invoices/${bill.id}`).then(r => r.data || r);
      const res = await post(`/invoices/${bill.id}/payments/manual`, {
        expected_updated_at: detail.updated_at || null,
        payment: { method: mode, reference_number: ref || null, amount: amt },
      }, { headers: { 'Idempotency-Key': paymentKey.current } });
      // Server truth: the response IS the updated invoice (balance_due, payments).
      const updated = res.data || res;
      toast.success(`Collected ${fmt(amt)} from ${bill.customer_name || 'customer'}`);
      onDone?.();

      // Receipt photo — separate try/catch so a canvas hiccup can never make a
      // recorded payment look failed (same pattern as CustomerInstallments).
      try {
        const remaining = Number(updated.balance_due ?? Math.max(0, (bill.balance_due || 0) - amt));
        const paidTotal = (updated.payments || []).reduce((s, p) => s + (Number(p.amount) || 0) - (Number(p.refunded_amount) || 0), 0)
          || Number(updated.paid_amount ?? 0);
        const voucherData = {
          customerName: updated.customer_name || bill.customer_name || 'Customer',
          customerPhone: updated.customer_phone || updated.customer_whatsapp || bill.customer_phone || bill.customer_whatsapp || '',
          invoiceNumber: updated.invoice_number || bill.invoice_number || 'Invoice',
          billTotal: Number(updated.grand_total ?? bill.grand_total ?? 0),
          amountReceived: amt,
          paidTotal,
          remainingBalance: remaining,
          date: new Date().toLocaleDateString('en-IN'),
          receiptNo: `NJ${Date.now()}`,
          paymentMethod: mode,
          reference: ref || '',
        };
        const image = await generateInvoiceVoucherImage(voucherData);
        setVoucher({ image, data: voucherData });
      } catch (voucherError) {
        console.error('Voucher generation error:', voucherError);
      }
    } catch (e) {
      toast.error(e?.response?.data?.detail || e?.sanitizedMessage || 'Failed to record payment');
    } finally {
      setSaving(false);
    }
  };

  const closeAll = () => { setVoucher(null); onClose?.(); };

  return (
    <>
      {!voucher && (
        <ResponsiveFormSheet
          title="Take money"
          subtitle={`${bill.invoice_number || 'Invoice'} · ${bill.customer_name || 'Customer'}`}
          onClose={onClose}
          maxWidth="sm:max-w-sm"
        >
          <div className="space-y-3">
            <div className="text-center py-3 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-xl">
              <div className="text-xs text-[#7A591D] dark:text-[#C89B4B] font-medium">Outstanding</div>
              <div className="font-display text-2xl font-bold text-[#7A591D] dark:text-[#C89B4B]">{fmt(bill.balance_due)}</div>
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Amount taking (₹)</label>
              <input type="number" value={amount} onChange={e => setAmount(e.target.value)} data-testid="take-money-amount"
                className="w-full border-2 border-stone-200 dark:border-[#3A2F26] dark:bg-[#241C18] dark:text-stone-100 rounded-xl px-3 py-2.5 text-sm font-semibold focus:outline-none focus:border-[#B58A3A]" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Payment mode</label>
              <select value={mode} onChange={e => setMode(e.target.value)}
                className="w-full border-2 border-stone-200 dark:border-[#3A2F26] rounded-xl px-3 py-2.5 text-sm bg-card focus:outline-none focus:border-[#B58A3A]">
                {PAY_MODES.map(m => <option key={m}>{m}</option>)}
              </select>
            </div>
            {mode !== 'Cash' && (
              <div>
                <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Reference / UTR</label>
                <input value={ref} onChange={e => setRef(e.target.value)} placeholder="Transaction ID"
                  className="w-full border-2 border-stone-200 dark:border-[#3A2F26] dark:bg-[#241C18] dark:text-stone-100 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#B58A3A]" />
              </div>
            )}
            <button onClick={save} disabled={saving} data-testid="take-money-submit"
              className="w-full bg-[#5C0E1B] text-white py-3 rounded-xl font-semibold text-sm disabled:opacity-50 flex items-center justify-center gap-2">
              {saving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle size={16} />}
              {saving ? 'Saving...' : `Take ${fmt(parseFloat(amount) || 0)} & make receipt`}
            </button>
          </div>
        </ResponsiveFormSheet>
      )}
      {voucher && (
        <InvoiceVoucherModal image={voucher.image} data={voucher.data} onClose={closeAll} />
      )}
    </>
  );
}