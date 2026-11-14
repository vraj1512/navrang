import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronUp, ChevronDown, ChevronRight, Lock, RefreshCw, FileText, Trash2, User, Plus,
  AlertCircle, Phone, CheckCircle, X, Printer, Share2, ArrowLeftRight } from 'lucide-react';
import { get, put, del, post, getApiFirmId, getApiFirmToken } from '../utils/api';
import { openPrintDocument } from '../utils/printDocument';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import ConvertRevealTap from '../components/billing/ConvertRevealTap';
import { useAuth } from '../contexts/AuthContext';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import BillingPipeline from '../components/billing/BillingPipeline';
import { canAdminEditFinalizedInvoice } from '../utils/invoiceCorrectionCalculations';

const fmt = n => `₹${(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const newIdempotencyKey = () => (typeof crypto !== 'undefined' && crypto.randomUUID)
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

// ── Outstanding tab helpers ───────────────────────────────────────────────────
function groupByCustomer(invoices, debits) {
  const map = {};
  invoices.forEach(inv => {
    const key = inv.customer_whatsapp || inv.customer_name || inv.id;
    if (!map[key]) map[key] = { name: inv.customer_name, phone: inv.customer_whatsapp, invoices: [], debits: [], customerId: inv.customer_id };
    map[key].invoices.push(inv);
  });
  debits.forEach(d => {
    const key = d.customer_phone || d.customer_name || d.id;
    if (!map[key]) map[key] = { name: d.customer_name, phone: d.customer_phone, invoices: [], debits: [], customerId: d.customer_id };
    map[key].debits.push(d);
  });
  return Object.values(map).map(g => ({
    ...g,
    totalInvoice: g.invoices.reduce((s, i) => s + Math.max(0, i.balance_due || 0), 0),
    totalDebit: g.debits.reduce((s, d) => s + (d.remaining_amount || 0), 0),
  })).sort((a, b) => (b.totalInvoice + b.totalDebit) - (a.totalInvoice + a.totalDebit));
}

function CollectModal({ invoice, onClose, onDone }) {
  const [amount, setAmount] = useState(String(Math.round(invoice.balance_due || 0)));
  const [mode, setMode] = useState('Cash');
  const [ref, setRef] = useState('');
  const [saving, setSaving] = useState(false);
  const paymentKey = useRef(newIdempotencyKey());
  const PAY_MODES = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Old Gold Exchange'];

  const save = async () => {
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) { toast.error('Enter a valid amount'); return; }
    if (amt > (invoice.balance_due || 0) + 1) { toast.error(`Cannot collect more than due (${fmt(invoice.balance_due)})`); return; }
    setSaving(true);
    try {
      const detail = await get(`/invoices/${invoice.id}`).then(r => r.data || r);
      await post(`/invoices/${invoice.id}/payments/manual`, {
        expected_updated_at: detail.updated_at || null,
        payment: { method: mode, reference_number: ref || null, amount: amt },
      }, { headers: { 'Idempotency-Key': paymentKey.current } });
      toast.success(`Collected ${fmt(amt)} from ${invoice.customer_name}`);
      onDone();
    } catch (e) {
      toast.error(e?.sanitizedMessage || 'Failed to record payment');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/40 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-card rounded-t-2xl md:rounded-card w-full max-w-sm p-5 shadow-card-lg" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="font-bold text-stone-900 dark:text-stone-100">Collect Payment</div>
            <div className="text-xs text-stone-500 dark:text-stone-400">{invoice.invoice_number} · {invoice.customer_name}</div>
          </div>
          <button onClick={onClose}><X size={18} className="text-stone-500 dark:text-stone-400" /></button>
        </div>
        <div className="text-center mb-4 py-3 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-xl">
          <div className="text-xs text-[#7A591D] dark:text-[#C89B4B] font-medium">Outstanding</div>
          <div className="text-2xl font-bold text-[#7A591D] dark:text-[#C89B4B]">{fmt(invoice.balance_due)}</div>
        </div>
        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Amount Collecting (₹)</label>
            <input type="number" value={amount} onChange={e => setAmount(e.target.value)}
              className="w-full border-2 border-stone-200 rounded-xl px-3 py-2.5 text-sm font-semibold focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
          </div>
          <div>
            <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Payment Mode</label>
            <select value={mode} onChange={e => setMode(e.target.value)}
              className="w-full border-2 border-stone-200 rounded-xl px-3 py-2.5 text-sm bg-card focus:outline-none focus:border-[hsl(var(--success)/0.3)]">
              {PAY_MODES.map(m => <option key={m}>{m}</option>)}
            </select>
          </div>
          {mode !== 'Cash' && (
            <div>
              <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Reference / UTR</label>
              <input value={ref} onChange={e => setRef(e.target.value)} placeholder="Transaction ID"
                className="w-full border-2 border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
            </div>
          )}
          <button onClick={save} disabled={saving}
            className="w-full bg-[hsl(var(--success))] text-white py-3 rounded-xl font-semibold text-sm disabled:opacity-50 flex items-center justify-center gap-2">
            <CheckCircle size={16} /> {saving ? 'Saving...' : `Collect ${fmt(parseFloat(amount) || 0)}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function GSTQueue() {
  const navigate = useNavigate();
  const { currentFirmId, ie1Aware } = useSecondFirm();
  const { user, hasModuleAccess } = useAuth();
  const canEditFinalized = canAdminEditFinalizedInvoice(user, hasModuleAccess('billing.edit_finalized'));
  const [tab, setTab] = useState('estimates'); // 'estimates' | 'outstanding'
  const [queue, setQueue] = useState([]);
  const [expandedId, setExpandedId] = useState(null);
  const [outstanding, setOutstanding] = useState([]);
  const [debits, setDebits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [collectInv, setCollectInv] = useState(null); // invoice being collected
  const [removingId, setRemovingId] = useState(null);
  const reqIdRef = useRef(0);
  const finalizeKeysRef = useRef({});

  const fetchQueue = useCallback(async () => {
    const myReqId = ++reqIdRef.current;
    setLoading(true);
    try {
      const res = await get(`/invoices/queue?firm_id=${currentFirmId}`);
      const data = res.data || res;
      if (myReqId !== reqIdRef.current) return;
      setQueue(Array.isArray(data) ? data : []);
    } catch {
      if (myReqId !== reqIdRef.current) return;
      toast.error('Failed to load pending estimates');
    } finally {
      if (myReqId === reqIdRef.current) setLoading(false);
    }
  }, [currentFirmId]);

  const fetchOutstanding = useCallback(async () => {
    const myReqId = ++reqIdRef.current;
    setLoading(true);
    try {
      const [invRes, debitRes] = await Promise.allSettled([
        get(`/invoices?status=Finalized&has_balance=true&limit=200&firm_id=${currentFirmId}`),
        get('/customer-debits?status=active&limit=200'),
      ]);
      const invs = invRes.status === 'fulfilled' ? (invRes.value.data || invRes.value).invoices || [] : [];
      const dbs = debitRes.status === 'fulfilled' ? (debitRes.value.data || debitRes.value).debits || [] : [];
      if (myReqId !== reqIdRef.current) return;
      setOutstanding(invs);
      setDebits(dbs);
    } catch {
      if (myReqId !== reqIdRef.current) return;
      toast.error('Failed to load outstanding');
    } finally {
      if (myReqId === reqIdRef.current) setLoading(false);
    }
  }, [currentFirmId]);

  useEffect(() => {
    if (tab === 'estimates') fetchQueue();
    else fetchOutstanding();
  }, [tab, fetchQueue, fetchOutstanding]);

  const moveUp = async (idx) => {
    if (idx <= 0) return;
    const arr = [...queue];
    [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
    setQueue(arr);
    try { await put('/invoices/queue/reorder', arr.map(q => q.id)); }
    catch { toast.error('Failed to save order'); fetchQueue(); }
  };

  const moveDown = async (idx) => {
    if (idx >= queue.length - 1) return;
    const arr = [...queue];
    [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
    setQueue(arr);
    try { await put('/invoices/queue/reorder', arr.map(q => q.id)); }
    catch { toast.error('Failed to save order'); fetchQueue(); }
  };

  const finalize = async (item) => {
    if (!window.confirm(`Finalize "${item.customer_name}"? This assigns a permanent invoice number.`)) return;
    setBusy(item.id);
    try {
      if (!finalizeKeysRef.current[item.id]) finalizeKeysRef.current[item.id] = newIdempotencyKey();
      const res = await put(`/invoices/${item.id}/finalize`, {}, {
        headers: { 'Idempotency-Key': finalizeKeysRef.current[item.id] },
      });
      const data = res.data || res;
      delete finalizeKeysRef.current[item.id];
      toast.success(`Finalized! ${data.invoice_number || ''}`);
      fetchQueue();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Failed to finalize');
    } finally { setBusy(null); }
  };

  // Move an estimate between firm series (NJ ↔ IE1). → NJ adds 3% GST, → IE1 strips it.
  // Backend reissues the quotation number under the target firm + recomputes totals.
  const convertFirm = async (item) => {
    const target = item.firm_id === 'IE1' ? 'NJ' : 'IE1';
    const taxMsg = target === 'NJ' ? '3% GST will be ADDED' : 'GST will be REMOVED (tax-free)';
    if (!window.confirm(
      `Move this estimate to ${target}?\n\n` +
      `• ${taxMsg}\n` +
      `• A new ${target} quotation number is issued\n` +
      `• Bill design switches to ${target}\n\n` +
      `Check the bill in POS before finalizing.`
    )) return;
    setBusy(item.id);
    try {
      await put(`/invoices/${item.id}/convert-firm`, {});
      toast.success(`Moved to ${target} — review tax in POS`);
      fetchQueue();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Move failed');
    } finally { setBusy(null); }
  };

  const remove = async (item) => {
    if (removingId === item.id) return;
    if (!window.confirm(`Delete estimate for "${item.customer_name}"? Cannot undo.`)) return;
    setRemovingId(item.id);
    try { await del(`/invoices/${item.id}`); toast.success('Deleted'); fetchQueue(); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Failed to delete'); }
    finally { setRemovingId(null); }
  };

  const whatsapp = (phone, name, amount) => {
    if (!phone) { toast.error('No WhatsApp number for this customer'); return; }
    const msg = `Namaskar ${name},\n\nNavrang Jewellers thi yaad dilavaie che ke tamaro ₹${Math.round(amount).toLocaleString('en-IN')} baki chhe.\n\nMaherbani kari jaldi aavi ne payment karo.\n\nNavrang Jewellers\n+91-9429420243`;
    window.open(`https://wa.me/91${phone.replace(/\D/g, '')}?text=${encodeURIComponent(msg)}`, '_blank');
  };

  const totalValue = queue.reduce((s, q) => s + (q.grand_total || 0), 0);
  const totalGST = queue.reduce((s, q) => {
    const tax = q.tax_details || {};
    return s + (tax.cgst_amount || 0) + (tax.sgst_amount || 0);
  }, 0);

  const grouped = groupByCustomer(outstanding, debits);
  const totalOutstanding = grouped.reduce((s, g) => s + g.totalInvoice + g.totalDebit, 0);

  return (
    <AppLayout>
      <BillingPipeline active="gst" />

      {/* Tabs */}
      <div className="flex border-b border-stone-200 bg-card">
        <button onClick={() => setTab('estimates')}
          className={`flex-1 py-3 text-sm font-semibold transition-colors ${tab === 'estimates' ? 'border-b-2 border-[hsl(var(--success)/0.3)] text-[hsl(var(--success))]' : 'text-stone-500 dark:text-stone-400 hover:text-stone-700 dark:hover:text-stone-300'}`}>
          <ConvertRevealTap>Quotations</ConvertRevealTap> {queue.length > 0 && <span className="ml-1 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] text-xs px-1.5 py-0.5 rounded-full">{queue.length}</span>}
        </button>
        <button onClick={() => setTab('outstanding')}
          className={`flex-1 py-3 text-sm font-semibold transition-colors flex items-center justify-center gap-1.5 ${tab === 'outstanding' ? 'border-b-2 border-[hsl(var(--destructive)/0.3)] text-destructive' : 'text-stone-500 dark:text-stone-400 hover:text-stone-700 dark:hover:text-stone-300'}`}>
          <AlertCircle size={14} /> Udhaar / Outstanding
          {grouped.length > 0 && <span className="bg-[hsl(var(--destructive)/0.08)] text-destructive text-xs px-1.5 py-0.5 rounded-full">{grouped.length}</span>}
        </button>
      </div>

      {/* ═══ ESTIMATES TAB ═══ */}
      {tab === 'estimates' && (
        <>
          <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-stone-100 bg-card">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] flex items-center justify-center text-[#7A591D] dark:text-[#C89B4B] text-sm font-bold">{queue.length}</div>
              <div>
                <h1 className="font-display font-bold text-stone-900 dark:text-stone-100 text-xl">Quotations</h1>
                <p className="text-sm text-stone-500 dark:text-stone-400">Create, share, edit, and finalize saved customer quotes</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              {user?.role === 'admin' && (
                <button
                  onClick={async () => {
                    const n = prompt(`Reset quotation counter for ${currentFirmId}?\nNext quotation number will start from this number (e.g. 1):`, '1');
                    if (!n || isNaN(parseInt(n))) return;
                    try {
                      const res = await post(`/invoices/reset-quotation-counter?new_start=${parseInt(n)}&firm_id=${currentFirmId}`, {});
                      toast.success(res.data?.message || 'Quotation counter reset');
                    } catch (e) {
                      toast.error(e?.response?.data?.detail || 'Failed to reset counter');
                    }
                  }}
                  className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-stone-200 text-stone-600 dark:text-stone-300 hover:bg-stone-50 font-semibold"
                  title="Reset quotation number series"
                >
                  <RefreshCw size={13} /> Reset QUO#
                </button>
              )}
              <button onClick={fetchQueue} className="p-2 rounded-lg border border-stone-200 hover:bg-stone-50">
                <RefreshCw size={16} className={`text-stone-600 dark:text-stone-300 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button onClick={() => navigate('/pos?mode=quotation')} className="flex items-center gap-2 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white px-4 py-2 rounded-xl text-sm font-semibold">
                <Plus size={16} /> New Quotation
              </button>
            </div>
          </div>
          <div className="md:hidden flex items-center justify-between px-4 py-3 bg-card border-b border-stone-100">
            <span className="font-bold text-stone-900 dark:text-stone-100 text-base">Quotations</span>
            <div className="flex gap-2"><button onClick={() => navigate('/pos?mode=quotation')} className="px-3 rounded-xl bg-[hsl(var(--success))] text-white text-xs font-semibold">New</button><button onClick={fetchQueue} className="w-9 h-9 border border-stone-200 rounded-xl flex items-center justify-center"><RefreshCw size={15} className={`text-stone-600 dark:text-stone-300 ${loading ? 'animate-spin' : ''}`} /></button></div>
          </div>
          {queue.length > 0 && (
            <div className="bg-[#B58A3A] px-4 md:px-6 py-2.5">
              <div className="flex items-center justify-between text-white">
                <span className="text-sm font-semibold">{queue.length} pending</span>
                <span className="text-sm font-medium">{fmt(totalValue)} value · {fmt(totalGST)} GST</span>
              </div>
            </div>
          )}
          <div className="px-4 md:px-6 py-4 pb-24 md:pb-8">
            {loading && queue.length === 0 && (
              <div className="flex flex-col items-center justify-center py-20 text-stone-500 dark:text-stone-400">
                <RefreshCw size={24} className="animate-spin mb-3" />
                <span className="text-sm">Loading queue...</span>
              </div>
            )}
            {!loading && queue.length === 0 && (
              <div className="flex flex-col items-center justify-center py-20 text-stone-500 dark:text-stone-400">
                <FileText size={32} className="mb-3 opacity-50" />
                <span className="text-sm font-medium">No quotations yet</span>
                <span className="text-xs mt-1">Create a quotation to save a customer price before finalizing.</span>
              </div>
            )}
            <div className="flex flex-col gap-3">
              {queue.map((item, idx) => {
                const isExpanded = expandedId === item.id;
                const fid = getApiFirmId();
                const ftok = getApiFirmToken();
                const firmQ = fid === 'IE1' ? `?firm_id=IE1&firm_token=${ftok}` : '?';
                const quotationUrl = `${process.env.REACT_APP_BACKEND_URL}/api/invoices/${item.id}/html${firmQ}&format=quotation`;
                const printQ = fid === 'IE1' ? `?firm_id=IE1&firm_token=${ftok}` : '';
                const invoiceUrl = `${process.env.REACT_APP_BACKEND_URL}/api/invoices/${item.id}/html${printQ}`;

                const shareQuotation = () => {
                  const phone = item.customer_whatsapp || item.customer_phone || '';
                  const tax = item.tax_details || {};
                  const gst = (tax.cgst_amount || 0) + (tax.sgst_amount || 0);
                  const lines = [
                    `*GST Quotation — Navrang Jewellers*`,
                    `Customer: ${item.customer_name || ''}`,
                    `Items: ${(item.items || []).length}`,
                    `Amount: ₹${(item.grand_total || 0).toLocaleString('en-IN')}`,
                    gst > 0 ? `GST (3%): ₹${gst.toLocaleString('en-IN')}` : '',
                    ``,
                    `📄 View Quotation: ${quotationUrl}`,
                    ``,
                    `Opp. COCO Bank, Choksi Bazar, Junagadh`,
                    `📞 +91 94294 20243`,
                  ].filter(Boolean).join('\n');
                  const waUrl = phone
                    ? `https://wa.me/91${phone.replace(/\D/g, '')}?text=${encodeURIComponent(lines)}`
                    : `https://wa.me/?text=${encodeURIComponent(lines)}`;
                  window.open(waUrl, '_blank');
                };

                return (
                  <div key={item.id} className="bg-card rounded-card border border-stone-100 shadow-card overflow-hidden">
                    {/* Clickable header row */}
                    <div
                      className="p-4 cursor-pointer select-none"
                      onClick={() => setExpandedId(isExpanded ? null : item.id)}
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex flex-col items-center gap-0.5 flex-shrink-0 pt-1" onClick={e => e.stopPropagation()}>
                          <button onClick={() => moveUp(idx)} disabled={idx === 0} className="text-stone-500 dark:text-stone-400 hover:text-stone-700 dark:hover:text-stone-300 disabled:opacity-30 p-0.5"><ChevronUp size={16} /></button>
                          <span className="text-xs font-bold text-stone-500 dark:text-stone-400 w-6 text-center">#{idx + 1}</span>
                          <button onClick={() => moveDown(idx)} disabled={idx === queue.length - 1} className="text-stone-500 dark:text-stone-400 hover:text-stone-700 dark:hover:text-stone-300 disabled:opacity-30 p-0.5"><ChevronDown size={16} /></button>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]">Estimate</span>
                            {item.quotation_number && (
                              <span className="text-[10px] font-bold font-mono text-[#7A591D] dark:text-[#C89B4B] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] px-1.5 py-0.5 rounded">{item.quotation_number}</span>
                            )}
                            <span className="font-bold text-stone-900 dark:text-stone-100 text-sm truncate">{item.customer_name || 'No name'}</span>
                          </div>
                          <div className="text-xs text-stone-500 dark:text-stone-400">
                            {(item.items || []).length} item{(item.items || []).length !== 1 ? 's' : ''}
                            {' · '}{new Date(item.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                            {item.customer_whatsapp && ` · ${item.customer_whatsapp}`}
                          </div>
                          {item.notes && <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 truncate">{item.notes}</div>}
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <div className="text-right">
                            <div className="font-bold text-[hsl(var(--success))] text-base">{fmt(item.grand_total)}</div>
                            {(item.tax_details?.cgst_amount || 0) + (item.tax_details?.sgst_amount || 0) > 0 && (
                              <div className="text-[10px] text-stone-500 dark:text-stone-400">GST: {fmt((item.tax_details?.cgst_amount || 0) + (item.tax_details?.sgst_amount || 0))}</div>
                            )}
                          </div>
                          <ChevronRight size={16} className={`text-stone-500 dark:text-stone-400 transition-transform flex-shrink-0 ${isExpanded ? 'rotate-90' : ''}`} />
                        </div>
                      </div>
                    </div>

                    {/* Expanded item details */}
                    {isExpanded && (
                      <div className="border-t border-stone-100 px-4 pb-3">
                        <div className="py-3 space-y-2">
                          {(item.items || []).map((it, i) => (
                            <div key={i} className="flex items-start justify-between gap-3 text-xs bg-stone-50 rounded-xl px-3 py-2">
                              <div className="flex-1 min-w-0">
                                <div className="font-semibold text-stone-800 dark:text-stone-100 truncate">{it.description || `Item ${i + 1}`}</div>
                                <div className="text-stone-500 dark:text-stone-400 mt-0.5">
                                  {it.purity && <span className="font-medium text-[#7A591D] dark:text-[#C89B4B] mr-2">{it.purity}</span>}
                                  {it.gross_weight && <span>GW: {it.gross_weight}g</span>}
                                  {it.net_weight && <span className="ml-2">NW: {it.net_weight}g</span>}
                                  {it.huid && <span className="ml-2 text-[#5C4A3F] dark:text-[#CBBBA9]">HUID: {it.huid}</span>}
                                </div>
                              </div>
                              <div className="text-right flex-shrink-0">
                                <div className="font-bold text-stone-800 dark:text-stone-100">₹{((it.total_value || 0) - (it.cgst_amount || 0) - (it.sgst_amount || 0)).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
                                {(it.cgst_amount || 0) + (it.sgst_amount || 0) > 0 && (
                                  <div className="text-[10px] text-stone-500 dark:text-stone-400">+GST ₹{((it.cgst_amount || 0) + (it.sgst_amount || 0)).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
                                )}
                              </div>
                            </div>
                          ))}
                          {/* Totals summary */}
                          <div className="flex justify-between text-xs font-semibold text-stone-700 dark:text-stone-300 pt-1 px-1">
                            <span>Total</span>
                            <span className="text-[hsl(var(--success))]">{fmt(item.grand_total)}</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Action buttons */}
                    <div className="flex flex-wrap items-center gap-2 px-4 pb-4 border-t border-stone-100 pt-3">
                      <button onClick={(e) => { e.stopPropagation(); finalize(item); }} disabled={busy === item.id}
                        className="flex items-center gap-1.5 bg-[hsl(var(--success))] text-white px-3 py-1.5 rounded-lg text-xs font-semibold shadow-sm disabled:opacity-50">
                        <Lock size={11} /> {busy === item.id ? 'Finalizing...' : 'Finalize'}
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); navigate(`/pos?mode=quotation&resume=${item.id}`); }}
                        className="flex items-center gap-1.5 bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] px-2.5 py-1.5 rounded-lg text-xs font-semibold">
                        <Plus size={11} /> Continue
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); window.open(quotationUrl, '_blank'); }}
                        className="flex items-center gap-1.5 bg-stone-800 text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold">
                        <Printer size={11} /> Print Quotation
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); shareQuotation(); }}
                        className="flex items-center gap-1.5 bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] px-2.5 py-1.5 rounded-lg text-xs font-semibold">
                        <Share2 size={11} /> Share
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); openPrintDocument(invoiceUrl); }}
                        className="flex items-center gap-1.5 bg-stone-100 text-stone-600 dark:text-stone-300 px-2.5 py-1.5 rounded-lg text-xs font-semibold">
                        <Printer size={11} /> Print Invoice
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); remove(item); }} disabled={removingId === item.id}
                        className="flex items-center gap-1.5 bg-[hsl(var(--destructive)/0.08)] text-destructive px-2.5 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50">
                        <Trash2 size={11} /> {removingId === item.id ? 'Deleting...' : 'Delete'}
                      </button>
                      {/* IE1→NJ always shows; NJ→IE1 only after the hidden triple-click reveal */}
                      {user?.role === 'admin' && item.firm_id === 'IE1' && (
                        <button onClick={(e) => { e.stopPropagation(); convertFirm(item); }} disabled={busy === item.id}
                          className="flex items-center gap-1.5 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] px-2.5 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50">
                          <ArrowLeftRight size={11} /> Move to NJ
                        </button>
                      )}
                      {user?.role === 'admin' && item.firm_id !== 'IE1' && ie1Aware && (
                        <button onClick={(e) => { e.stopPropagation(); convertFirm(item); }} disabled={busy === item.id}
                          className="flex items-center gap-1.5 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] px-2.5 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50">
                          <ArrowLeftRight size={11} /> Move to IE1
                        </button>
                      )}
                      {item.customer_id && (
                        <button onClick={(e) => { e.stopPropagation(); navigate(`/customer/${item.customer_id}`); }}
                          className="flex items-center gap-1.5 bg-stone-100 text-stone-600 dark:text-stone-300 px-2.5 py-1.5 rounded-lg text-xs font-semibold">
                          <User size={11} /> Customer
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {queue.length > 0 && (
              <div className="mt-4 text-xs text-stone-500 dark:text-stone-400 text-center">
                Reorder estimates before finalizing to control invoice number series.<br />
                Finalize assigns a permanent NJ/1/INV/XXXX number.
              </div>
            )}
          </div>
        </>
      )}

      {/* ═══ OUTSTANDING TAB ═══ */}
      {tab === 'outstanding' && (
        <>
          <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-stone-100 bg-card">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[hsl(var(--destructive)/0.08)] flex items-center justify-center text-destructive text-sm font-bold">{grouped.length}</div>
              <div>
                <h1 className="font-display font-bold text-stone-900 dark:text-stone-100 text-xl">Udhaar / Outstanding</h1>
                <p className="text-sm text-stone-500 dark:text-stone-400">Finalized invoices with pending balance + customer debits</p>
              </div>
            </div>
            <button onClick={fetchOutstanding} className="p-2 rounded-lg border border-stone-200 hover:bg-stone-50">
              <RefreshCw size={16} className={`text-stone-600 dark:text-stone-300 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {grouped.length > 0 && (
            <div className="bg-destructive px-4 md:px-6 py-2.5">
              <div className="flex items-center justify-between text-white">
                <span className="text-sm font-semibold">{grouped.length} customers owe money</span>
                <span className="text-sm font-bold">{fmt(totalOutstanding)} total due</span>
              </div>
            </div>
          )}

          <div className="px-4 md:px-6 py-4 pb-24 md:pb-8">
            {loading && (
              <div className="flex flex-col items-center justify-center py-20 text-stone-500 dark:text-stone-400">
                <RefreshCw size={24} className="animate-spin mb-3" />
                <span className="text-sm">Loading outstanding...</span>
              </div>
            )}
            {!loading && grouped.length === 0 && (
              <div className="flex flex-col items-center justify-center py-20 text-stone-500 dark:text-stone-400">
                <CheckCircle size={32} className="mb-3 text-[hsl(var(--success))]" />
                <span className="text-sm font-medium text-[hsl(var(--success))]">All clear! No outstanding balances</span>
                <span className="text-xs mt-1 text-stone-500 dark:text-stone-400">All customers are fully paid up</span>
              </div>
            )}
            <div className="flex flex-col gap-3">
              {grouped.map((group, gi) => (
                <div key={gi} className="bg-card rounded-card border border-[hsl(var(--destructive)/0.3)] shadow-card overflow-hidden">
                  {/* Customer header */}
                  <div className="flex items-center justify-between px-4 py-3 bg-[hsl(var(--destructive)/0.08)] border-b border-[hsl(var(--destructive)/0.3)]">
                    <div>
                      <div className="font-bold text-stone-900 dark:text-stone-100 text-sm">{group.name || 'Unknown Customer'}</div>
                      {group.phone && <div className="text-xs text-stone-500 dark:text-stone-400 flex items-center gap-1 mt-0.5"><Phone size={10} />{group.phone}</div>}
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-bold text-destructive">{fmt(group.totalInvoice + group.totalDebit)}</div>
                      <div className="text-[10px] text-stone-500 dark:text-stone-400">total outstanding</div>
                    </div>
                  </div>

                  {/* Invoice rows */}
                  {group.invoices.map((inv, ii) => (
                    <div key={ii} className="flex items-center justify-between px-4 py-2.5 border-b border-stone-50">
                      <div>
                        <div className="text-xs font-semibold text-stone-800 dark:text-stone-100">{inv.invoice_number}</div>
                        <div className="text-[10px] text-stone-500 dark:text-stone-400">
                          {new Date(inv.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' })}
                          {' · '}Bill: {fmt(inv.grand_total)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="text-right">
                          <div className="text-sm font-bold text-[#7A591D] dark:text-[#C89B4B]">{fmt(inv.balance_due)} due</div>
                          <div className="text-[10px] text-stone-500 dark:text-stone-400">invoice balance</div>
                        </div>
                        {canEditFinalized && (
                          <button onClick={() => setCollectInv(inv)}
                            className="flex items-center gap-1 bg-[hsl(var(--success))] text-white px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap">
                            <CheckCircle size={11} /> Collect
                          </button>
                        )}
                      </div>
                    </div>
                  ))}

                  {/* Debit rows */}
                  {group.debits.map((d, di) => (
                    <div key={di} className="flex items-center justify-between px-4 py-2.5 border-b border-stone-50 bg-[#E9D9B4]/40">
                      <div>
                        <div className="text-xs font-semibold text-stone-800 dark:text-stone-100">Udhar · {d.description || 'Credit'}</div>
                        <div className="text-[10px] text-stone-500 dark:text-stone-400">
                          {new Date(d.created_at || d.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' })}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-bold text-[#7A591D] dark:text-[#C89B4B]">{fmt(d.remaining_amount)} due</div>
                        <div className="text-[10px] text-stone-500 dark:text-stone-400">udhar balance</div>
                      </div>
                    </div>
                  ))}

                  {/* Actions */}
                  <div className="flex gap-2 px-4 py-2.5">
                    {group.phone && (
                      <button onClick={() => whatsapp(group.phone, group.name, group.totalInvoice + group.totalDebit)}
                        className="flex items-center gap-1.5 bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] px-3 py-1.5 rounded-lg text-xs font-semibold border border-[hsl(var(--success)/0.3)]">
                        <Phone size={11} /> WhatsApp Reminder
                      </button>
                    )}
                    {group.customerId && (
                      <button onClick={() => navigate(`/customer/${group.customerId}`)}
                        className="flex items-center gap-1.5 bg-stone-100 text-stone-600 dark:text-stone-300 px-2.5 py-1.5 rounded-lg text-xs font-semibold">
                        <User size={11} /> View Profile
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Collect payment modal */}
      {collectInv && (
        <CollectModal
          invoice={collectInv}
          onClose={() => setCollectInv(null)}
          onDone={() => { setCollectInv(null); fetchOutstanding(); }}
        />
      )}

      <BottomNavigation />
    </AppLayout>
  );
}
