import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, Banknote, CheckCircle2, Copy, CreditCard, Landmark,
  Layers, Loader2, MessageCircle, RefreshCw, Share2, Smartphone, X,
} from 'lucide-react';
import { toast } from 'sonner';

import ResponsiveFormSheet from '../ResponsiveFormSheet';
import { get, post } from '../../utils/api';

const money = (value) => Number(value || 0).toLocaleString('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2,
});

const METHODS = [
  { value: 'Cash', icon: Banknote, refRequired: false, refLabel: 'Receipt no. / note (optional)' },
  { value: 'UPI', icon: Smartphone, refRequired: true, refLabel: 'UPI reference / UTR (required)' },
  { value: 'Card', icon: CreditCard, refRequired: true, refLabel: 'Card txn reference (required)' },
  { value: 'Bank Transfer', icon: Landmark, refRequired: true, refLabel: 'Bank reference / UTR (required)' },
  { value: 'Cheque', icon: Layers, refRequired: true, refLabel: 'Cheque number (required)' },
];

const paise = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
};
const fromPaise = (value) => value / 100;
const newKey = () => (
  (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : `key-${Date.now()}-${Math.random().toString(36).slice(2)}`
);

// One-stop split collection: record the cash/UPI/Card part the customer paid in
// person, then mint one secure Cashfree link for the remainder. Safety model:
//  - The link amount is taken from the SERVER's balance_due after the manual
//    payments are recorded — never from local arithmetic.
//  - Every manual payment carries an Idempotency-Key that is preserved across
//    retries (even if the row amount is edited), so an ambiguous timeout can
//    never record the same money twice: a retried key with changed details is
//    rejected by the server's replay guard.
//  - Rows already recorded are locked; starting over requires an explicit
//    confirmation that lists what is already on the invoice.
//  - Server-enforced backstops: manual amounts cannot exceed the invoice
//    total, an active Cashfree request blocks manual edits until resolved,
//    and a verified gateway payment larger than the balance is refused at
//    posting time. This UI only guides the safe order of operations.
export default function SplitCollectionModal({ invoice, onClose, onUpdated, onOpenCashfree }) {
  const [detail, setDetail] = useState(null);
  const [rows, setRows] = useState([{ method: 'Cash', amount: '', reference: '', key: null, status: 'draft' }]);
  const [requests, setRequests] = useState([]);
  const [whatsappEnabled, setWhatsappEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // { payments, link, linkFailed?, fullyPaid? }

  const started = rows.some((row) => row.status === 'done' || row.status === 'failed' || row.status === 'pending');
  const duePaise = paise(detail ? detail.balance_due : invoice.balance_due);
  const recordedPaise = useMemo(
    () => rows.filter((row) => row.status === 'done').reduce((sum, row) => sum + paise(row.amount), 0),
    [rows],
  );
  const unrecordedPaise = useMemo(
    () => rows.filter((row) => row.status !== 'done').reduce((sum, row) => sum + paise(row.amount), 0),
    [rows],
  );
  const remainingPaise = Math.max(0, duePaise - unrecordedPaise);
  const blockingRequest = useMemo(
    () => requests.find((row) => ['ACTIVE', 'VERIFIED_PENDING_POST', 'REVIEW_REQUIRED'].includes(row.status)) || null,
    [requests],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [detailRes, requestRes] = await Promise.all([
        get(`/invoices/${invoice.id}`),
        get(`/cashfree/invoices/${invoice.id}/requests`),
      ]);
      setDetail(detailRes.data || detailRes);
      const requestData = requestRes.data || requestRes;
      setRequests(requestData.requests || []);
      setWhatsappEnabled(Boolean(requestData.whatsapp_enabled));
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Could not load this invoice');
    } finally {
      setLoading(false);
    }
  }, [invoice.id]);

  useEffect(() => { load(); }, [load]);

  function updateRow(index, patch) {
    setRows((current) => current.map((row, i) => {
      if (i !== index || row.status === 'done') return row;
      // Keep the row's idempotency key once minted: a retried key with changed
      // details is rejected by the server instead of silently double-recording.
      return { ...row, ...patch, key: row.key || null, status: row.status === 'draft' ? 'draft' : row.status };
    }));
  }
  function addRow() {
    if (started) return;
    setRows((current) => [...current, { method: 'Cash', amount: '', reference: '', key: null, status: 'draft' }]);
  }
  function removeRow(index) {
    if (started) return;
    setRows((current) => (current.length > 1 ? current.filter((_, i) => i !== index) : current));
  }
  async function startOver() {
    const recorded = rows.filter((row) => row.status === 'done');
    const listing = recorded.map((row) => `${row.method} ${money(row.amount)}`).join(', ');
    const confirmed = window.confirm(
      `These payments are ALREADY recorded on the invoice: ${listing}.\n\n`
      + `If you start over, plan only NEW payments that do not include them. `
      + `You can check recorded payments in the invoice history.\n\nStart over?`,
    );
    if (!confirmed) return;
    setResult(null);
    setRows([{ method: 'Cash', amount: '', reference: '', key: null, status: 'draft' }]);
    await load();
  }

  function validate() {
    if (!detail) return 'Invoice is still loading';
    if (blockingRequest) return 'Resolve the existing online payment request first (open the Cashfree panel)';
    if (!rows.length) return 'Add at least one payment row or use the Cashfree panel directly';
    const seen = new Set();
    for (const [index, row] of rows.entries()) {
      if (row.status === 'done') continue;
      const value = paise(row.amount);
      if (!value || value <= 0) return `Row ${index + 1}: enter an amount`;
      if (value > 9999999999) return `Row ${index + 1}: amount is too large`;
      const spec = METHODS.find((m) => m.value === row.method);
      if (spec?.refRequired && String(row.reference || '').trim().length < 4) {
        return `Row ${index + 1}: ${row.method} needs a reference number`;
      }
      const fingerprint = `${row.method}|${value}|${String(row.reference || '').trim()}`;
      if (seen.has(fingerprint)) return `Row ${index + 1}: duplicate payment line`;
      seen.add(fingerprint);
    }
    if (unrecordedPaise > duePaise) {
      return `Part payments (${money(fromPaise(unrecordedPaise))}) cannot exceed the remaining balance ${money(fromPaise(duePaise))}`;
    }
    const leftover = duePaise - unrecordedPaise;
    if (leftover > 0 && leftover < 100) {
      return `The leftover ${money(fromPaise(leftover))} is below ₹1 and cannot become a payment link. Collect the remainder in cash or adjust the amounts.`;
    }
    if (leftover > 50) {
      const phone = String(detail.customer_whatsapp || detail.customer_phone || '').replace(/\D/g, '');
      if (!detail.customer_id || (phone.length !== 10 && phone.length !== 12)) {
        return 'Creating a link for the remainder needs a saved customer with a valid 10-digit phone. Collect the rest in cash instead.';
      }
    }
    return null;
  }

  async function submit() {
    const problem = validate();
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    try {
      // Mint keys for rows that do not have one yet, in exactly one place.
      // Existing keys are kept so a retry after an ambiguous failure replays
      // safely instead of double-recording (the server rejects key reuse with
      // changed details).
      const workRows = rows.map((row) => (row.key ? row : { ...row, key: newKey() }));
      setRows(workRows);

      const fresh = await get(`/invoices/${invoice.id}`);
      let current = fresh.data || fresh;

      for (let i = 0; i < workRows.length; i += 1) {
        const row = workRows[i];
        if (row.status === 'done') continue;
        setRows((currentRows) => currentRows.map((r, idx) => (idx === i ? { ...r, status: 'pending' } : r)));
        try {
          const response = await post(
            `/invoices/${invoice.id}/payments/manual`,
            {
              expected_updated_at: current.updated_at,
              payment: {
                method: row.method,
                amount: paise(row.amount) / 100,
                reference_number: String(row.reference || '').trim() || null,
              },
            },
            { headers: { 'Idempotency-Key': row.key } },
          );
          current = response.data || response;
          setRows((currentRows) => currentRows.map((r, idx) => (idx === i ? { ...r, status: 'done' } : r)));
          setDetail(current);
        } catch (error) {
          setRows((currentRows) => currentRows.map((r, idx) => (idx === i ? { ...r, status: 'failed' } : r)));
          const detailMsg = error?.response?.data?.detail || error?.sanitizedMessage || 'Payment failed safely; nothing was recorded';
          toast.error(`Row ${i + 1} (${row.method} ${money(paise(row.amount) / 100)}): ${detailMsg}`);
          toast.info('Fix the failed row and press Resume. Payments already recorded are safe and will not be duplicated.');
          return;
        }
      }

      // All manual rows recorded. The SERVER's balance is the link amount.
      const leftoverPaise = paise(current.balance_due);
      if (leftoverPaise <= 50) {
        setResult({ payments: workRows, link: null, fullyPaid: true });
        onUpdated?.();
        toast.success('Invoice fully paid');
        return;
      }
      try {
        const linkRes = await post(`/cashfree/invoices/${invoice.id}/requests`, {
          amount: Number(current.balance_due),
          expires_in_hours: 168,
        });
        const link = linkRes.data || linkRes;
        setResult({ payments: workRows, link });
        onUpdated?.();
        toast.success(`Payment link created for ${money(link.requested_amount)}`);
      } catch (error) {
        const detailMsg = error?.response?.data?.detail || 'Could not create the payment link';
        toast.error(`Payments are recorded, but the link failed: ${detailMsg}`);
        toast.info('Open the Cashfree panel to create the link — the invoice balance is already correct.');
        setResult({ payments: workRows, link: null, linkFailed: true });
        onUpdated?.();
      }
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Something went wrong. Review the invoice history before retrying.');
    } finally {
      setBusy(false);
    }
  }

  async function sendWhatsapp() {
    if (!result?.link?.id) return;
    setBusy(true);
    try {
      await post(`/cashfree/requests/${result.link.id}/send-whatsapp`, {});
      toast.success('Sent on WhatsApp');
    } catch (error) {
      if (error?.response?.status === 503) toast.warning('WhatsApp is not switched on yet — use Share or Copy instead');
      else toast.error(error?.response?.data?.detail || 'Could not send on WhatsApp');
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!result?.link?.public_url) return;
    try {
      await navigator.clipboard.writeText(result.link.public_url);
      toast.success('Payment link copied');
    } catch {
      toast.error('Could not copy payment link');
    }
  }

  async function shareLink() {
    const link = result?.link;
    if (!link?.public_url) return;
    const text = `Navrang Jewellers\nInvoice ${invoice.invoice_number}\nPay ${money(link.requested_amount)} securely: ${link.public_url}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `Invoice ${invoice.invoice_number}`, text, url: link.public_url });
      } catch (error) {
        if (error?.name !== 'AbortError') toast.error('Could not share payment link');
      }
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    }
  }

  const resumeAvailable = rows.some((row) => row.status === 'done') && !result;

  const statusChip = (status) => ({
    done: <span className="rounded bg-[hsl(var(--success)/0.08)] px-1.5 py-0.5 text-[10px] font-bold text-[hsl(var(--success))]">recorded</span>,
    failed: <span className="rounded bg-[hsl(var(--destructive)/0.08)] px-1.5 py-0.5 text-[10px] font-bold text-destructive">failed</span>,
    pending: <span className="rounded bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-1.5 py-0.5 text-[10px] font-bold text-[#7A591D] dark:text-[#C89B4B]">saving…</span>,
  }[status] || null);

  return (
    <ResponsiveFormSheet
      title="Split collection"
      subtitle={`${invoice.invoice_number} · Balance ${money(fromPaise(duePaise))}`}
      onClose={onClose}
      maxWidth="sm:max-w-xl"
    >
      {loading ? <div className="grid min-h-48 place-items-center"><Loader2 className="animate-spin text-[#5C0E1B] dark:text-[#C89B4B]" /></div> : (
        <div className="space-y-5">
          {blockingRequest && !result && (
            <section className="flex items-center gap-2 border border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] p-3 text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B]">
              <AlertTriangle size={15} className="shrink-0" />
              <span>An online payment request is already {blockingRequest.status === 'ACTIVE' ? 'awaiting customer payment' : 'awaiting owner confirmation'} for this invoice. Resolve it in the Cashfree panel first.</span>
              <button onClick={() => { onClose?.(); onOpenCashfree?.(); }} className="ml-auto shrink-0 rounded-lg border border-[#D9C9A8] dark:border-[#4A3D2A] px-3 py-1.5 text-[#3A2F1D]">Open Cashfree panel</button>
            </section>
          )}

          {result ? (
            <section className="space-y-4">
              <div className="flex gap-2 border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] p-3">
                <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-[hsl(var(--success))]" />
                <div>
                  <p className="text-sm font-bold text-[hsl(var(--success))]">Recorded safely</p>
                  <ul className="mt-1 space-y-0.5 text-xs text-[hsl(var(--success))]">
                    {result.payments.map((row, i) => (
                      <li key={i}>{row.method} · {money(paise(row.amount) / 100)}{row.reference ? ` · ${row.reference}` : ''} ✓</li>
                    ))}
                  </ul>
                </div>
              </div>
              {result.link ? (
                <div className="space-y-3 border border-[#E7D9BE] dark:border-[#3A2F26] bg-[#FFFDF8] dark:bg-[#241C18] p-4">
                  <p className="text-sm font-bold text-[#241813] dark:text-[#F1EAE0]">Payment link for the rest: {money(result.link.requested_amount)}</p>
                  <p className="break-all rounded-lg bg-card p-2 font-mono text-[11px] text-[#5C4A3F] dark:text-[#CBBBA9]">{result.link.public_url}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {whatsappEnabled && (
                      <button onClick={sendWhatsapp} disabled={busy} className="flex h-11 items-center justify-center gap-2 rounded-lg bg-[#128C7E] text-sm font-semibold text-white disabled:opacity-50">
                        <MessageCircle size={16} />WhatsApp
                      </button>
                    )}
                    <button onClick={shareLink} className="flex h-11 items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] text-sm font-semibold text-white"><Share2 size={16} />Share</button>
                    <button onClick={copyLink} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-[#D9CEBE] dark:border-[#3A2F26] text-sm font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]"><Copy size={16} />Copy link</button>
                    <button onClick={() => { onClose?.(); onOpenCashfree?.(); }} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-[#B58A3A] text-sm font-semibold text-[#7A5B22] dark:text-[#C89B4B]"><Layers size={16} />Cashfree panel</button>
                  </div>
                  <p className="text-[11px] leading-4 text-[#7A685C] dark:text-[#CBBBA9]">The invoice balance reduces only when the customer actually pays and an admin posts the verified payment. Nothing is marked paid in advance.</p>
                </div>
              ) : result.linkFailed ? (
                <div className="border border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] p-3 text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B]">
                  Part payments are recorded and the invoice balance is correct. Open the Cashfree panel to create the link for the remainder.
                </div>
              ) : (
                <div className="border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] p-3 text-sm font-semibold text-[hsl(var(--success))]">Invoice fully paid. No online link needed.</div>
              )}
              <button onClick={onClose} className="h-11 w-full rounded-lg bg-[#5C0E1B] text-sm font-semibold text-white">Done</button>
            </section>
          ) : (
            <>
              <div className="space-y-3">
                {rows.map((row, index) => {
                  const spec = METHODS.find((m) => m.value === row.method) || METHODS[0];
                  const Icon = spec.icon;
                  const locked = row.status === 'done';
                  return (
                    <div key={index} className={`rounded-xl border p-3 ${locked ? 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.1)]' : 'border-[#E7D9BE] dark:border-[#3A2F26] bg-white'}`}>
                      <div className="flex items-center gap-2">
                        <select
                          value={row.method}
                          disabled={locked || busy}
                          onChange={(event) => updateRow(index, { method: event.target.value })}
                          className="h-11 flex-1 rounded-lg border border-[#D9CEBE] dark:border-[#3A2F26] px-2 text-sm font-semibold text-[#241813] dark:text-[#F1EAE0] outline-none focus:border-[#B58A3A] disabled:opacity-60"
                        >
                          {METHODS.map((m) => <option key={m.value} value={m.value}>{m.value}</option>)}
                        </select>
                        <input
                          type="number"
                          min="1"
                          step="0.01"
                          placeholder="Amount"
                          disabled={locked || busy}
                          value={row.amount}
                          onChange={(event) => updateRow(index, { amount: event.target.value })}
                          className="h-11 flex-1 rounded-lg border border-[#D9CEBE] dark:border-[#3A2F26] px-3 text-right font-mono text-base outline-none focus:border-[#B58A3A] disabled:opacity-60"
                        />
                        {!started && rows.length > 1 && (
                          <button onClick={() => removeRow(index)} className="grid h-11 w-11 place-items-center rounded-lg border border-[#D9CEBE] dark:border-[#3A2F26] text-[#5C4A3F] dark:text-[#CBBBA9]" title="Remove row"><X size={15} /></button>
                        )}
                        {statusChip(row.status)}
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <Icon size={14} className="text-[#8A7565] dark:text-stone-400" />
                        <input
                          value={row.reference || ''}
                          disabled={locked || busy}
                          onChange={(event) => updateRow(index, { reference: event.target.value })}
                          placeholder={spec.refLabel}
                          className="h-9 flex-1 rounded-lg border border-[#EDE5D9] bg-[#FFFDF8] dark:bg-[#241C18] px-2 text-xs outline-none focus:border-[#B58A3A] disabled:opacity-60"
                        />
                      </div>
                    </div>
                  );
                })}
                {!started && (
                  <button onClick={addRow} disabled={busy} className="text-xs font-semibold text-[#7A5B22] dark:text-[#C89B4B] underline underline-offset-2">+ Add another part payment</button>
                )}
              </div>

              <section className="rounded-xl border border-[#E7D9BE] dark:border-[#3A2F26] bg-[#FFFDF8] dark:bg-[#241C18] p-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]">Recorded now</span>
                  <span className="font-mono font-bold text-[hsl(var(--success))]">{money(fromPaise(recordedPaise))}</span>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-sm">
                  <span className="font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]">Payment link for the rest</span>
                  <span className={`font-mono font-bold ${remainingPaise > 0 ? 'text-[#5C0E1B] dark:text-[#E5B7C0]' : 'text-[hsl(var(--success))]'}`}>
                    {remainingPaise > 0 ? money(fromPaise(remainingPaise)) : 'Fully paid'}
                  </span>
                </div>
              </section>

              {resumeAvailable && (
                <div className="flex items-center gap-2 border border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] p-3 text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B]">
                  <AlertTriangle size={15} className="shrink-0" />
                  <span>Recorded rows are locked and will not be duplicated. Fix the failed row and resume.</span>
                </div>
              )}

              <button
                onClick={submit}
                disabled={busy || Boolean(blockingRequest)}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] text-sm font-bold text-white disabled:opacity-50"
              >
                {busy ? <Loader2 size={17} className="animate-spin" /> : <CheckCircle2 size={17} />}
                {resumeAvailable ? 'Resume recording' : remainingPaise > 0 ? 'Record parts & create link for the rest' : 'Record payments'}
              </button>
              {started && (
                <button onClick={startOver} disabled={busy} className="flex h-9 w-full items-center justify-center gap-1.5 text-xs font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]">
                  <RefreshCw size={13} /> Start over (recorded payments stay on the invoice)
                </button>
              )}
              {remainingPaise > 0 && !started && (
                <p className="text-[11px] leading-4 text-[#7A685C] dark:text-[#CBBBA9]">Order of operations is enforced: cash/UPI are recorded first, then one secure link is created for exactly the remaining balance. The customer&apos;s payment reduces the invoice only after it is verified with Cashfree and posted by an admin — a screen, a QR scan, or this link can never mark it paid on its own.</p>
              )}
            </>
          )}
        </div>
      )}
    </ResponsiveFormSheet>
  );
}
