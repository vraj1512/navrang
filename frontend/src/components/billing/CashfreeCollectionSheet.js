import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Copy, ExternalLink, Loader2, LockKeyhole,
  QrCode, RefreshCw, RotateCcw, Share2, ShieldCheck, XCircle,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';

import ResponsiveFormSheet from '../ResponsiveFormSheet';
import { get, post } from '../../utils/api';


const money = (value) => Number(value || 0).toLocaleString('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2,
});

const statusLabel = (status) => ({
  ACTIVE: 'Awaiting customer payment',
  VERIFIED_PENDING_POST: 'Cashfree verified - owner posting pending',
  PAID: 'Posted to invoice',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
  PARTIALLY_REFUNDED: 'Partially refunded',
  REFUNDED: 'Refunded',
  REVIEW_REQUIRED: 'Owner review required',
}[status] || status || 'Unknown');

export default function CashfreeCollectionSheet({ invoice, onClose, onUpdated, admin = false }) {
  const [requests, setRequests] = useState([]);
  const [amount, setAmount] = useState(String(Number(invoice.balance_due || 0).toFixed(2)));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [cashfreeEnabled, setCashfreeEnabled] = useState(false);
  const [postingEnabled, setPostingEnabled] = useState(false);
  const [refundsEnabled, setRefundsEnabled] = useState(false);
  const [releasePolicy, setReleasePolicy] = useState('settled');
  const latest = requests[0] || null;
  const active = useMemo(() => requests.find((row) => row.status === 'ACTIVE') || null, [requests]);
  const pendingPost = useMemo(
    () => requests.find((row) => ['VERIFIED_PENDING_POST', 'REVIEW_REQUIRED'].includes(row.status)) || null,
    [requests],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await get(`/cashfree/invoices/${invoice.id}/requests`);
      const data = response.data || response;
      setRequests(data.requests || []);
      setCashfreeEnabled(Boolean(data.cashfree_enabled));
      setPostingEnabled(Boolean(data.payment_posting_enabled));
      setRefundsEnabled(Boolean(data.refunds_enabled));
      setReleasePolicy(data.release_policy || 'settled');
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Could not load online payment requests');
    } finally {
      setLoading(false);
    }
  }, [invoice.id]);

  useEffect(() => { load(); }, [load]);

  async function createRequest() {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) { toast.error('Enter a valid amount'); return; }
    if (value > Number(invoice.balance_due || 0) + 0.01) { toast.error('Amount cannot exceed the invoice balance'); return; }
    setBusy(true);
    try {
      const response = await post(`/cashfree/invoices/${invoice.id}/requests`, {
        amount: value,
        expires_in_hours: 168,
      });
      const created = response.data || response;
      setRequests((current) => [
        created,
        ...current.map((row) => row.status === 'ACTIVE' ? { ...row, status: 'CANCELLED' } : row),
      ]);
      toast.success('Secure payment request created');
    } catch (error) {
      toast.error(error?.response?.data?.detail || error?.sanitizedMessage || 'Could not create payment request');
    } finally {
      setBusy(false);
    }
  }

  async function verifyRequest(row) {
    setBusy(true);
    try {
      const response = await post(`/cashfree/requests/${row.id}/verify`, {});
      const result = response.data || response;
      if (result.posted) {
        toast.success('Cashfree payment is already posted to the invoice');
      } else if (result.gateway_verified) {
        toast.warning('Cashfree verified the payment. Admin posting is still required.');
      } else {
        toast.info(`Cashfree status: ${result.status || 'pending'}`);
      }
      await load();
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not verify payment');
    } finally {
      setBusy(false);
    }
  }

  async function postPayment(row) {
    const confirmation = window.prompt(
      `Type the full invoice number ${invoice.invoice_number} after checking this payment in Cashfree Dashboard.`,
    );
    if (confirmation === null) return;
    setBusy(true);
    try {
      await post(`/cashfree/requests/${row.id}/post-payment`, {
        confirm_invoice_number: confirmation.trim(),
      });
      toast.success('Cashfree payment posted to the invoice');
      await load();
      onUpdated?.();
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not post Cashfree payment');
    } finally {
      setBusy(false);
    }
  }

  async function cancelRequest(row) {
    setBusy(true);
    try {
      await post(`/cashfree/requests/${row.id}/cancel`, {});
      toast.success('Payment request cancelled');
      await load();
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not cancel payment request');
    } finally {
      setBusy(false);
    }
  }

  async function refund(row) {
    const raw = window.prompt('Refund amount:', String(row.applied_amount || row.requested_amount || 0));
    if (raw === null) return;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) { toast.error('Enter a valid refund amount'); return; }
    const note = window.prompt('Refund reason:', 'Customer refund');
    if (!note) return;
    setBusy(true);
    try {
      await post(`/cashfree/requests/${row.id}/refunds`, { amount: value, note, speed: 'STANDARD' });
      toast.success('Refund submitted to Cashfree');
      await load();
      onUpdated?.();
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not create refund');
    } finally {
      setBusy(false);
    }
  }

  async function settlement(row) {
    setBusy(true);
    try {
      const response = await get(`/cashfree/requests/${row.id}/settlement`);
      const data = (response.data || response).settlement;
      toast.info(data ? 'Settlement details refreshed' : 'Settlement is not available yet');
      await load();
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not load settlement');
    } finally {
      setBusy(false);
    }
  }

  async function share(row) {
    const text = `Navrang Jewellers\nInvoice ${invoice.invoice_number}\nPay ${money(row.requested_amount)} securely: ${row.public_url}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `Invoice ${invoice.invoice_number}`, text, url: row.public_url });
      } catch (error) {
        if (error?.name !== 'AbortError') toast.error('Could not share payment link');
      }
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    }
  }

  async function copy(row) {
    try {
      await navigator.clipboard.writeText(row.public_url);
      toast.success('Payment link copied');
    } catch {
      toast.error('Could not copy payment link');
    }
  }

  return (
    <ResponsiveFormSheet
      title="Collect with Cashfree"
      subtitle={`${invoice.invoice_number} · Balance ${money(invoice.balance_due)}`}
      onClose={onClose}
      maxWidth="sm:max-w-xl"
    >
      {loading ? <div className="grid min-h-48 place-items-center"><Loader2 className="animate-spin text-[#5C0E1B]" /></div> : (
        <div className="space-y-5">
          <section className="border border-red-200 bg-red-50 p-3 text-red-800">
            <div className="flex gap-2"><AlertTriangle size={18} className="mt-0.5 shrink-0" /><div><p className="text-sm font-bold">Do not release gold from a customer screen or QR result.</p><p className="mt-1 text-xs leading-5">Release only after Cashfree is re-verified and the payment is posted to this invoice by an admin.</p></div></div>
          </section>

          {!cashfreeEnabled && <section className="flex items-center gap-2 border border-[#D9CEBE] bg-[#FFFDF8] p-3 text-xs font-semibold text-[#5C4A3F]"><LockKeyhole size={15} />Cashfree collection is disabled until the approved payment website and sandbox checks are complete.</section>}

          {cashfreeEnabled && !active && !pendingPost && Number(invoice.balance_due || 0) > 0.5 && (
            <section>
              <label className="block"><span className="mb-1.5 block text-xs font-semibold text-[#5C4A3F]">Amount to collect</span><input type="number" min="1" max={invoice.balance_due} value={amount} onChange={(event) => setAmount(event.target.value)} className="h-12 w-full rounded-lg border border-[#D9CEBE] px-3 font-mono text-base outline-none focus:border-[#B58A3A]" /></label>
              <button onClick={createRequest} disabled={busy} className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] text-sm font-semibold text-white disabled:opacity-50">{busy ? <Loader2 size={17} className="animate-spin" /> : <QrCode size={17} />} Create secure request</button>
            </section>
          )}

          {active && (
            <section className="text-center">
              <div className="mx-auto w-fit rounded-lg border border-[#E7D9BE] bg-white p-3"><QRCodeSVG value={active.public_url} size={210} level="H" includeMargin /></div>
              <p className="mt-3 text-2xl font-semibold text-[#5C0E1B]">{money(active.requested_amount)}</p>
              <p className="mt-1 text-xs text-[#7A685C]">Awaiting payment on the approved Navrang Jewellers website.</p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button onClick={() => share(active)} className="flex h-11 items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] text-sm font-semibold text-white"><Share2 size={16} />Share</button>
                <button onClick={() => window.open(active.public_url, '_blank', 'noopener,noreferrer')} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-[#D9CEBE] text-sm font-semibold text-[#5C4A3F]"><ExternalLink size={16} />Open</button>
                <button onClick={() => copy(active)} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-[#D9CEBE] text-sm font-semibold text-[#5C4A3F]"><Copy size={16} />Copy</button>
                <button onClick={() => verifyRequest(active)} disabled={busy} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-[#B58A3A] text-sm font-semibold text-[#7A5B22] disabled:opacity-50"><RefreshCw size={16} />Verify</button>
              </div>
              <button onClick={() => cancelRequest(active)} disabled={busy} className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold text-red-600 disabled:opacity-50"><XCircle size={16} />Cancel request</button>
            </section>
          )}

          {pendingPost && (
            <section className="border-2 border-amber-400 bg-amber-50 p-4">
              <div className="flex gap-3"><ShieldCheck className="shrink-0 text-amber-700" /><div><p className="text-sm font-bold text-amber-950">{pendingPost.refund_alert ? 'Cashfree refund requires owner review' : 'Cashfree reports payment success'}</p><p className="mt-1 text-xs leading-5 text-amber-900">{pendingPost.review_reason || `Amount ${money(pendingPost.gateway_verified_amount || pendingPost.requested_amount)}. This is not posted to the invoice yet. Check the Cashfree Dashboard transaction and bank reference before confirming.`}</p></div></div>
              {releasePolicy === 'settled' && <p className="mt-3 border-l-4 border-amber-500 bg-white px-3 py-2 text-xs font-semibold leading-5 text-amber-950">Posting requires Cashfree settlement SUCCESS and a bank settlement UTR. Gateway PAID alone is not enough.</p>}
              {!pendingPost.refund_alert && admin && postingEnabled ? (
                <button onClick={() => postPayment(pendingPost)} disabled={busy} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] text-sm font-bold text-white disabled:opacity-50"><CheckCircle2 size={17} /> {releasePolicy === 'settled' ? 'Check settlement and post' : 'Re-verify and post payment'}</button>
              ) : (
                <div className="mt-4 flex items-center gap-2 border border-amber-300 bg-white p-3 text-xs font-semibold text-amber-900"><LockKeyhole size={15} className="shrink-0" />{pendingPost.refund_alert ? 'Do not release goods. Resolve this refund in Cashfree Dashboard and accounting.' : admin ? 'Invoice posting is locked until sandbox acceptance is complete.' : 'An admin must confirm and post this payment.'}</div>
              )}
              <button onClick={() => verifyRequest(pendingPost)} disabled={busy} className="mt-2 flex h-11 w-full items-center justify-center gap-2 text-xs font-semibold text-[#5C4A3F] disabled:opacity-50"><RefreshCw size={15} /> Recheck Cashfree status</button>
            </section>
          )}

          {latest && !active && !pendingPost && (
            <section className="border border-[#E7D9BE] bg-[#FFFDF8] p-4">
              <div className="flex items-center justify-between gap-3"><div><p className="text-sm font-semibold text-[#241813]">Latest request</p><p className="mt-1 text-xs text-[#7A685C]">{money(latest.requested_amount)} · {statusLabel(latest.status)}</p></div><button onClick={() => verifyRequest(latest)} disabled={busy} className="grid h-11 w-11 place-items-center rounded-lg border border-[#D9CEBE] text-[#5C0E1B]"><RefreshCw size={16} /></button></div>
              {admin && latest.status === 'PAID' && <div className={`mt-3 grid gap-2 ${refundsEnabled ? 'grid-cols-2' : 'grid-cols-1'}`}><button onClick={() => settlement(latest)} disabled={busy} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-[#D9CEBE] text-xs font-semibold text-[#5C4A3F]"><RotateCcw size={15} />Settlement</button>{refundsEnabled && <button onClick={() => refund(latest)} disabled={busy} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-red-200 text-xs font-semibold text-red-600"><RotateCcw size={15} />Refund</button>}</div>}
            </section>
          )}
        </div>
      )}
    </ResponsiveFormSheet>
  );
}
