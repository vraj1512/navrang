import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, BarChart3, CheckCircle2, Copy, CreditCard, ExternalLink,
  IndianRupee, Loader2, LockKeyhole, MessageCircle, QrCode, RefreshCw, RotateCcw, Share2,
  ShieldCheck, Smartphone, XCircle,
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

const percent = (value) => `${Number(value || 0).toFixed(1)}%`;


function CampaignTracker({ tracker, title = 'Cashfree campaign tracker' }) {
  if (!tracker) return null;
  const hasActivity = Number(tracker.transaction_count || 0) > 0 || Boolean(tracker.dashboard_reported);
  const risk = tracker.monthly_cap_exceeded
    || tracker.rm_credit_card_review_required
    || (hasActivity && !tracker.official_upi_minimum_met);

  let status = `₹5 lakh account review is ${money(tracker.remaining_to_account_review)} away.`;
  if (!tracker.campaign_active) {
    status = 'The published campaign period is not active. Confirm current pricing with Cashfree.';
  } else if (!hasActivity) {
    status = 'No verified Cashfree payments are recorded for this month yet.';
  } else if (tracker.monthly_cap_exceeded) {
    status = 'Monthly GTV is above the published ₹20 lakh free-MDR cap.';
  } else if (tracker.rm_credit_card_review_required) {
    status = 'RM review warning: the ₹5 lakh checkpoint is reached and card share is 60% or more. Get written Cashfree confirmation before relying on free MDR.';
  } else if (!tracker.official_upi_minimum_met) {
    status = 'Published-term warning: UPI is below the 40% monthly GTV minimum.';
  } else if (tracker.checkpoint_reached) {
    status = '₹5 lakh account checkpoint reached; the recorded mix currently meets the published 40% UPI minimum.';
  }

  return (
    <section className={`border p-4 ${risk ? 'border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)]' : 'border-[#D9CEBE] dark:border-[#3A2F26] bg-[#FFFDF8] dark:bg-[#241C18]'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 gap-2.5">
          <BarChart3 size={19} className={`mt-0.5 shrink-0 ${risk ? 'text-destructive' : 'text-[#7A5B22] dark:text-[#C89B4B]'}`} />
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#241813] dark:text-[#F1EAE0]">{title}</p>
            <p className="mt-0.5 text-[11px] leading-4 text-[#7A685C] dark:text-[#CBBBA9]">{tracker.month} · {tracker.transaction_count} verified transaction{tracker.transaction_count === 1 ? '' : 's'}</p>
          </div>
        </div>
        <a href={tracker.terms_url} target="_blank" rel="noopener noreferrer" className="flex h-9 shrink-0 items-center gap-1.5 border border-[#D9CEBE] dark:border-[#3A2F26] bg-card px-2.5 text-[11px] font-semibold text-[#5C0E1B] dark:text-[#E5B7C0]" aria-label="Open official Cashfree campaign terms">
          Terms <ExternalLink size={12} />
        </a>
      </div>

      <div className="mt-4 grid grid-cols-3 divide-x divide-[#E7D9BE] border-y border-[#E7D9BE] dark:border-[#3A2F26] bg-card py-3">
        <div className="min-w-0 px-2 first:pl-0">
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase text-[#8A7565] dark:text-stone-400"><IndianRupee size={11} />Monthly GTV</div>
          <p className="mt-1 truncate text-sm font-bold text-[#241813] dark:text-[#F1EAE0]">{money(tracker.total_gtv)}</p>
        </div>
        <div className="min-w-0 px-2">
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase text-[#8A7565] dark:text-stone-400"><Smartphone size={11} />UPI</div>
          <p className={`mt-1 text-sm font-bold ${hasActivity && !tracker.official_upi_minimum_met ? 'text-destructive' : 'text-[hsl(var(--success))]'}`}>{percent(tracker.upi_share)}</p>
        </div>
        <div className="min-w-0 px-2 pr-0">
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase text-[#8A7565] dark:text-stone-400"><CreditCard size={11} />Credit card</div>
          <p className={`mt-1 text-sm font-bold ${tracker.rm_credit_card_review_required ? 'text-destructive' : 'text-[#241813] dark:text-[#F1EAE0]'}`}>{percent(tracker.credit_card_share)}</p>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-3 text-[11px] font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]"><span>New-account review checkpoint</span><span>{money(tracker.total_gtv)} / {money(tracker.account_review_gtv)}</span></div>
          <div className="h-2 overflow-hidden bg-[#EDE5D9]"><div className="h-full bg-[#B58A3A]" style={{ width: `${Math.min(Number(tracker.account_review_progress || 0), 100)}%` }} /></div>
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-3 text-[11px] font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]"><span>Monthly free-MDR GTV cap</span><span>{money(tracker.total_gtv)} / {money(tracker.monthly_gtv_cap)}</span></div>
          <div className="h-2 overflow-hidden bg-[#EDE5D9]"><div className={`h-full ${tracker.monthly_cap_exceeded ? 'bg-destructive' : 'bg-[#5C0E1B]'}`} style={{ width: `${Math.min(Number(tracker.monthly_cap_progress || 0), 100)}%` }} /></div>
        </div>
      </div>

      <div className={`mt-4 flex gap-2 border-l-4 px-3 py-2.5 text-xs font-semibold leading-5 ${risk ? 'border-[hsl(var(--destructive)/0.3)] bg-white text-destructive' : 'border-[#B58A3A] bg-white text-[#5C4A3F] dark:text-[#CBBBA9]'}`}>
        {risk ? <AlertTriangle size={16} className="mt-0.5 shrink-0" /> : <ShieldCheck size={16} className="mt-0.5 shrink-0" />}
        <span>{status}</span>
      </div>
      <p className="mt-3 text-[11px] leading-4 text-[#7A685C] dark:text-[#CBBBA9]">Official published rule: UPI must be at least 40% of monthly GTV. Account-specific RM instruction: Cashfree reviews this new account at ₹5 lakh and 60% card share is a cancellation risk. Other non-UPI share: {percent(tracker.non_upi_share)}.</p>
      <p className="mt-2 text-[10px] leading-4 text-[#9A8778]">{tracker.source_note}</p>
    </section>
  );
}

export default function CashfreeCollectionSheet({ invoice, onClose, onUpdated, admin = false }) {
  const [requests, setRequests] = useState([]);
  const [amount, setAmount] = useState(String(Number(invoice.balance_due || 0).toFixed(2)));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [cashfreeEnabled, setCashfreeEnabled] = useState(false);
  const [postingEnabled, setPostingEnabled] = useState(false);
  const [refundsEnabled, setRefundsEnabled] = useState(false);
  const [releasePolicy, setReleasePolicy] = useState('settled');
  const [campaignTracker, setCampaignTracker] = useState(null);
  const [reportedTracker, setReportedTracker] = useState(null);
  const [whatsappEnabled, setWhatsappEnabled] = useState(false);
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
      setCampaignTracker(data.campaign_tracker || null);
      setReportedTracker(data.reported_month_tracker || null);
      setWhatsappEnabled(Boolean(data.whatsapp_enabled));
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

  async function sendWhatsApp(row) {
    setBusy(true);
    try {
      const response = await post(`/cashfree/requests/${row.id}/send-whatsapp`, {});
      const data = response.data || response;
      toast.success('Payment link sent on WhatsApp', {
        description: data?.message_preview || `Sent to ${invoice.customer_name || 'customer'}`,
      });
      await load();
    } catch (error) {
      const detail = error?.response?.data?.detail;
      if (error?.response?.status === 503) {
        toast.warning('WhatsApp sending is not switched on yet', {
          description: 'Use the Share button below to send the link manually, or ask for the AiSensy setup to be completed.',
        });
      } else {
        toast.error(detail || 'Could not send on WhatsApp');
      }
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
      {loading ? <div className="grid min-h-48 place-items-center"><Loader2 className="animate-spin text-[#5C0E1B] dark:text-[#C89B4B]" /></div> : (
        <div className="space-y-5">
          <section className="border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] p-3 text-destructive">
            <div className="flex gap-2"><AlertTriangle size={18} className="mt-0.5 shrink-0" /><div><p className="text-sm font-bold">Do not release gold from a customer screen or QR result.</p><p className="mt-1 text-xs leading-5">Release only after Cashfree is re-verified and the payment is posted to this invoice by an admin.</p></div></div>
          </section>

          {!cashfreeEnabled && <section className="flex items-center gap-2 border border-[#D9CEBE] dark:border-[#3A2F26] bg-[#FFFDF8] dark:bg-[#241C18] p-3 text-xs font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]"><LockKeyhole size={15} />Cashfree collection is disabled until the approved payment website and sandbox checks are complete.</section>}

          {admin && <CampaignTracker tracker={campaignTracker} />}
      {admin && reportedTracker && <CampaignTracker tracker={reportedTracker} title={`Cashfree tracker · ${reportedTracker.month || 'prior month'} (dashboard-reported)`} />}

          {cashfreeEnabled && !active && !pendingPost && Number(invoice.balance_due || 0) > 0.5 && (
            <section>
              <label className="block"><span className="mb-1.5 block text-xs font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]">Amount to collect</span><input type="number" min="1" max={invoice.balance_due} value={amount} onChange={(event) => setAmount(event.target.value)} className="h-12 w-full rounded-lg border border-[#D9CEBE] dark:border-[#3A2F26] px-3 font-mono text-base outline-none focus:border-[#B58A3A]" /></label>
              <button onClick={createRequest} disabled={busy} className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] text-sm font-semibold text-white disabled:opacity-50">{busy ? <Loader2 size={17} className="animate-spin" /> : <QrCode size={17} />} Create secure request</button>
            </section>
          )}

          {active && (
            <section className="text-center">
              <div className="mx-auto w-fit rounded-lg border border-[#E7D9BE] dark:border-[#3A2F26] bg-card p-3"><QRCodeSVG value={active.public_url} size={210} level="H" includeMargin /></div>
              <p className="mt-3 text-2xl font-semibold text-[#5C0E1B] dark:text-[#E5B7C0]">{money(active.requested_amount)}</p>
              <p className="mt-1 text-xs text-[#7A685C] dark:text-[#CBBBA9]">Awaiting payment on the approved Navrang Jewellers website.</p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {whatsappEnabled && <button onClick={() => sendWhatsApp(active)} disabled={busy} className="flex h-11 items-center justify-center gap-2 rounded-lg bg-[#128C7E] text-sm font-semibold text-white disabled:opacity-50"><MessageCircle size={16} />Send on WhatsApp</button>}
                <button onClick={() => share(active)} className="flex h-11 items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] text-sm font-semibold text-white"><Share2 size={16} />Share</button>
                <button onClick={() => window.open(active.public_url, '_blank', 'noopener,noreferrer')} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-[#D9CEBE] dark:border-[#3A2F26] text-sm font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]"><ExternalLink size={16} />Open</button>
                <button onClick={() => copy(active)} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-[#D9CEBE] dark:border-[#3A2F26] text-sm font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]"><Copy size={16} />Copy</button>
                <button onClick={() => verifyRequest(active)} disabled={busy} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-[#B58A3A] text-sm font-semibold text-[#7A5B22] dark:text-[#C89B4B] disabled:opacity-50"><RefreshCw size={16} />Verify</button>
              </div>
              <button onClick={() => cancelRequest(active)} disabled={busy} className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold text-destructive disabled:opacity-50"><XCircle size={16} />Cancel request</button>
            </section>
          )}

          {pendingPost && (
            <section className="border-2 border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] p-4">
              <div className="flex gap-3"><ShieldCheck className="shrink-0 text-[#7A591D] dark:text-[#C89B4B]" /><div><p className="text-sm font-bold text-[#3A2F1D]">{pendingPost.refund_alert ? 'Cashfree refund requires owner review' : 'Cashfree reports payment success'}</p><p className="mt-1 text-xs leading-5 text-[#7A591D] dark:text-[#C89B4B]">{pendingPost.review_reason || `Amount ${money(pendingPost.gateway_verified_amount || pendingPost.requested_amount)}. This is not posted to the invoice yet. Check the Cashfree Dashboard transaction and bank reference before confirming.`}</p></div></div>
              {releasePolicy === 'settled' && <p className="mt-3 border-l-4 border-[#D9C9A8] dark:border-[#4A3D2A] bg-card px-3 py-2 text-xs font-semibold leading-5 text-[#3A2F1D]">Posting requires Cashfree settlement SUCCESS and a bank settlement UTR. Gateway PAID alone is not enough.</p>}
              {!pendingPost.refund_alert && admin && postingEnabled ? (
                <button onClick={() => postPayment(pendingPost)} disabled={busy} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] text-sm font-bold text-white disabled:opacity-50"><CheckCircle2 size={17} /> {releasePolicy === 'settled' ? 'Check settlement and post' : 'Re-verify and post payment'}</button>
              ) : (
                <div className="mt-4 flex items-center gap-2 border border-[#D9C9A8] dark:border-[#4A3D2A] bg-card p-3 text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B]"><LockKeyhole size={15} className="shrink-0" />{pendingPost.refund_alert ? 'Do not release goods. Resolve this refund in Cashfree Dashboard and accounting.' : admin ? 'Invoice posting is locked until sandbox acceptance is complete.' : 'An admin must confirm and post this payment.'}</div>
              )}
              <button onClick={() => verifyRequest(pendingPost)} disabled={busy} className="mt-2 flex h-11 w-full items-center justify-center gap-2 text-xs font-semibold text-[#5C4A3F] dark:text-[#CBBBA9] disabled:opacity-50"><RefreshCw size={15} /> Recheck Cashfree status</button>
            </section>
          )}

          {latest && !active && !pendingPost && (
            <section className="border border-[#E7D9BE] dark:border-[#3A2F26] bg-[#FFFDF8] dark:bg-[#241C18] p-4">
              <div className="flex items-center justify-between gap-3"><div><p className="text-sm font-semibold text-[#241813] dark:text-[#F1EAE0]">Latest request</p><p className="mt-1 text-xs text-[#7A685C] dark:text-[#CBBBA9]">{money(latest.requested_amount)} · {statusLabel(latest.status)}</p></div><button onClick={() => verifyRequest(latest)} disabled={busy} className="grid h-11 w-11 place-items-center rounded-lg border border-[#D9CEBE] dark:border-[#3A2F26] text-[#5C0E1B]"><RefreshCw size={16} /></button></div>
              {admin && latest.status === 'PAID' && <div className={`mt-3 grid gap-2 ${refundsEnabled ? 'grid-cols-2' : 'grid-cols-1'}`}><button onClick={() => settlement(latest)} disabled={busy} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-[#D9CEBE] dark:border-[#3A2F26] text-xs font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]"><RotateCcw size={15} />Settlement</button>{refundsEnabled && <button onClick={() => refund(latest)} disabled={busy} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-[hsl(var(--destructive)/0.3)] text-xs font-semibold text-destructive"><RotateCcw size={15} />Refund</button>}</div>}
            </section>
          )}
        </div>
      )}
    </ResponsiveFormSheet>
  );
}
