import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { compressImageFile } from '../../utils/imageCompress';
import { get, put, del, postFormData, getApiFirmId, getApiFirmToken } from '../../utils/api';
import { openPrintDocument } from '../../utils/printDocument';
import apiClient from '../../utils/api';
import { toast } from 'sonner';
import { Printer, Award, Link2, ChevronDown, Trash2, Lock, Share2, Clock, CircleCheck, XCircle, FileText, User, Plus, Pencil, Camera, Check, X, PlayCircle, Receipt as ReceiptIcon, Download, RotateCcw, Images, ArrowLeftRight, QrCode, FilePenLine, Scissors, FileX, Wallet, CalendarClock, Package, ExternalLink, Star, HandCoins } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSecondFirm } from '../../contexts/SecondFirmContext';
import ImagePickerModal from './ImagePickerModal';
import JewelleryCardsModal from './JewelleryCardsModal';
import InvoiceItemPhoto from './InvoiceItemPhoto';
import CashfreeCollectionSheet from './CashfreeCollectionSheet';
import SplitCollectionModal from './SplitCollectionModal';
import TakeMoneyModal from './TakeMoneyModal';
import InvoiceSplitModal from './InvoiceSplitModal';
import Modal from '../ui/Modal';
import {
  canAdminEditFinalizedInvoice,
  finalizedInvoiceEditPath,
  getInvoiceSplitBlockReason,
} from '../../utils/invoiceCorrectionCalculations';

const STATUS = {
  Draft: { bg: 'bg-stone-100', text: 'text-stone-600 dark:text-stone-300', icon: Clock },
  Estimate: { bg: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]', text: 'text-[#7A591D] dark:text-[#C89B4B]', icon: Clock },
  Finalized: { bg: 'bg-[hsl(var(--success)/0.08)]', text: 'text-[hsl(var(--success))]', icon: CircleCheck },
  Cancelled: { bg: 'bg-[hsl(var(--destructive)/0.08)]', text: 'text-destructive', icon: XCircle },
};
const fmt = n => (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const CASHFREE_UI_ENABLED = process.env.REACT_APP_CASHFREE_ENABLED === 'true';

export default function InvoiceCard({ invoice, onRefresh, onUpdateInvoice }) {
  // Local patch — updates this card in place without a list re-fetch
  const patchLocal = (patch) => onUpdateInvoice?.(invoice.id, patch);
  const navigate = useNavigate();
  const { user, hasModuleAccess } = useAuth();
  const canEditFinalized = canAdminEditFinalizedInvoice(user, hasModuleAccess('billing.edit_finalized'));
  const canDeleteFinalized = hasModuleAccess('billing.delete_finalized');
  const canManageEstimates = hasModuleAccess('billing.manage_estimates');
  const canFinalize = hasModuleAccess('billing.finalize');
  const { ie1Aware, currentFirmId } = useSecondFirm();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState(null);
  const [linkedStock, setLinkedStock] = useState(null);
  const [showEinvoice, setShowEinvoice] = useState(false);
  const [sellerConfig, setSellerConfig] = useState(null);
  const [irnDraft, setIrnDraft] = useState({ irn: '', ack_no: '', ack_date: '', signed_qr: '' });
  const [einvoiceSaving, setEinvoiceSaving] = useState(false);
  const fileInputRefs = useRef({});
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerItemIdx, setPickerItemIdx] = useState(null);
  const [previewItemIdx, setPreviewItemIdx] = useState(null);
  const [showCashfree, setShowCashfree] = useState(false);
  const [showSplitCollect, setShowSplitCollect] = useState(false);
  const [showTakeMoney, setShowTakeMoney] = useState(false);
  const [showDueDate, setShowDueDate] = useState(false);
  const [dueDateDraft, setDueDateDraft] = useState('');
  const [dueDateBusy, setDueDateBusy] = useState(false);
  const [showSplit, setShowSplit] = useState(false);
  const [showCards, setShowCards] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const [reviewBusy, setReviewBusy] = useState('');
  const [reviewLog, setReviewLog] = useState([]);

  const loadReviewLog = () => {
    get(`/invoices/${invoice.id}/review-request`)
      .then(r => setReviewLog((r.data || r)?.requests || []))
      .catch(() => setReviewLog([]));
  };
  // Invoice delete: when the bill was made from stock items the admin chooses
  // whether those pieces go back to stock or stay sold.
  const [deleteChoice, setDeleteChoice] = useState(null);

  useEffect(() => {
    if (open && !detail) {
      get(`/invoices/${invoice.id}`).then(r => setDetail(r.data || r)).catch(err => { console.error('Failed to fetch invoice detail:', err); });
    }
    if (open) loadReviewLog();
  }, [open, invoice.id, detail]);
  useEffect(() => {
    if (open && linkedStock === null && invoice.invoice_number) {
      get(`/stock/by-invoice?invoice_number=${encodeURIComponent(invoice.invoice_number)}`)
        .then(r => setLinkedStock(r.data || r || []))
        .catch(() => setLinkedStock([]));
    }
  }, [open, invoice.invoice_number, linkedStock]);
  const s = STATUS[invoice.status] || STATUS.Draft;
  const SI = s.icon;
  const splitBlockReason = getInvoiceSplitBlockReason(invoice);

  const finalize = async () => {
    if (!window.confirm('Finalize? Assigns permanent invoice number.')) return;
    setBusy(true);
    try {
      const idempKey = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString();
      await apiClient.put(`/invoices/${invoice.id}/finalize`, {}, { headers: { 'Idempotency-Key': idempKey } });
      toast.success('Finalized!'); onRefresh?.();
      // One-tap online collection: right after an NJ invoice is finalized with a
      // balance, offer to mint a Cashfree payment link (customer pays on
      // navrangjewellers.co.in; link shareable to WhatsApp). Skipped silently for
      // IE1, walk-ins without a saved customer+phone, or zero-balance invoices.
      if (CASHFREE_UI_ENABLED && (invoice.firm_id || 'NJ') === 'NJ' && invoice.customer_id && Number(invoice.balance_due || 0) > 0.5) {
        const phone = String(invoice.customer_whatsapp || invoice.customer_phone || '').replace(/\D/g, '');
        if (phone.length === 10 || phone.length === 12) {
          setTimeout(() => {
            if (window.confirm(`Create a secure payment link for ₹${Number(invoice.balance_due).toLocaleString('en-IN')} so ${invoice.customer_name || 'the customer'} can pay online (WhatsApp · UPI · card)?`)) {
              apiClient.post(`/cashfree/invoices/${invoice.id}/requests`, { amount: Number(invoice.balance_due), expires_in_hours: 168 })
                .then(() => { toast.success('Payment link created — share it from the Cashfree panel'); setShowCashfree(true); })
                .catch((err) => toast.error(err?.response?.data?.detail || 'Could not create payment link'));
            }
          }, 400);
        }
      }
    }
    catch (e) { toast.error(e?.response?.data?.detail || 'Failed'); } finally { setBusy(false); }
  };
  // Move a draft/estimate between firm series (NJ ↔ IE1). Target = opposite firm.
  // → NJ adds 3% GST, → IE1 strips GST. Backend recomputes totals; review in POS.
  const convertFirm = async () => {
    const target = invoice.firm_id === 'IE1' ? 'NJ' : 'IE1';
    const taxMsg = target === 'NJ' ? '3% GST will be ADDED' : 'GST will be REMOVED (tax-free)';
    if (!window.confirm(
      `Move this ${(invoice.status || '').toLowerCase()} to ${target}?\n\n` +
      `• ${taxMsg}\n` +
      `• Bill design switches to ${target}\n\n` +
      `Check the bill in POS before finalizing.`
    )) return;
    setBusy(true);
    try {
      await put(`/invoices/${invoice.id}/convert-firm`, {});
      toast.success(`Moved to ${target} — review tax in POS`);
      onRefresh?.();
    }
    catch (e) { toast.error(e?.response?.data?.detail || 'Move failed'); } finally { setBusy(false); }
  };
  const convert = async () => {
    setBusy(true);
    try {
      const idempKey = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString();
      const r = await apiClient.put(`/invoices/${invoice.id}/finalize`, {}, { headers: { 'Idempotency-Key': idempKey } });
      toast.success(`Converted! ${(r.data||r).invoice_number}`); onRefresh?.();
    }
    catch (e) { toast.error(e?.response?.data?.detail || 'Failed'); } finally { setBusy(false); }
  };
  // Payment due date: lightweight promise-date for reminders. Never touches money.
  const saveDueDate = async (clear = false) => {
    if (dueDateBusy) return;
    const value = clear ? null : (dueDateDraft || null);
    setDueDateBusy(true);
    try {
      // Fresh copy of the invoice for a conflict-free expected_updated_at.
      const r = await get(`/invoices/${invoice.id}`);
      const fresh = r.data || r;
      const idempKey = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
      await apiClient.patch(`/invoices/${invoice.id}/payment-due-date`, {
        expected_updated_at: fresh.updated_at,
        payment_due_date: value,
      }, { headers: { 'Idempotency-Key': idempKey } });
      toast.success(value ? `Due date set: ${new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : 'Due date removed');
      setShowDueDate(false);
      setDetail(null);
      onRefresh?.();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not save due date');
    } finally {
      setDueDateBusy(false);
    }
  };
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      // Need the line items to know whether real stock is attached. The list
      // card may only carry a summary, so fetch the invoice when unsure.
      let full = invoice;
      if (!Array.isArray(invoice.items)) {
        try {
          const r = await get(`/invoices/${invoice.id}`);
          full = r.data || r;
        } catch { /* fall back to the card's own copy */ }
      }
      const stockItems = (full.items || []).filter((it) => !it.is_unstock && (it.barcode || it.item_id));
      if (stockItems.length > 0) {
        setDeleteChoice({ items: stockItems });
        return;
      }
      if (!window.confirm('Delete? Cannot undo.')) return;
      await del(`/invoices/${invoice.id}`);
      toast.success('Deleted');
      onRefresh?.();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Failed');
    } finally {
      setBusy(false);
    }
  };
  // restoreStock = true  -> products go back to stock
  // restoreStock = false -> products stay sold
  const confirmDelete = async (restoreStock) => {
    setDeleteChoice(null);
    setBusy(true);
    try {
      await del(`/invoices/${invoice.id}?restore_stock=${restoreStock ? 'true' : 'false'}`);
      toast.success(restoreStock
        ? 'Invoice deleted \u00b7 products back in stock'
        : 'Invoice deleted \u00b7 products stay sold');
      onRefresh?.();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Failed');
    } finally {
      setBusy(false);
    }
  };
  // IE1 cleanup: permanently clear a finalized bill WITHOUT restoring anything.
  // Stock stays SOLD, advance money stays deducted — the sale really happened.
  const clearIe1 = async () => {
    if (busy) return;
    const label = invoice.invoice_number || invoice.id;
    const advUsed = invoice.advance_amount || 0;
    const advLine = advUsed > 0
      ? `• The ₹${fmt(advUsed)} advance used on this bill stays deducted — that money becomes 0 and will NOT come back\n`
      : `• No advance money was used on this bill\n`;
    if (!window.confirm(
      `PERMANENTLY CLEAR BILL ${label}?\n\n` +
      `Customer: ${invoice.customer_name || '-'} · ₹${fmt(invoice.grand_total)}\n\n` +
      `• The bill document is deleted forever\n` +
      advLine +
      `• Stock items stay SOLD\n` +
      `• This cannot be undone`
    )) return;
    if (!window.confirm('Final confirmation — clear this bill forever?')) return;
    setBusy(true);
    try {
      const r = await apiClient.post(`/invoices/${invoice.id}/ie1-clear`);
      toast.success((r.data || r).message || `Bill ${label} cleared permanently`);
      onRefresh?.();
    }
    catch (e) { toast.error(e?.response?.data?.detail || 'Clear failed'); }
    finally { setBusy(false); }
  };
  const sendReviewRequest = async (language) => {
    if (reviewBusy) return;
    setReviewBusy(language);
    try {
      const r = await apiClient.post(`/invoices/${invoice.id}/review-request`, { language });
      const d = r.data || r;
      toast.success(`Review request sent — ${d.campaign}`);
      setShowReview(false);
      loadReviewLog();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not send review request');
    } finally {
      setReviewBusy('');
    }
  };

  const uploadItemImage = async (idx, file) => {
    if (!file) return;
    const toastId = toast.loading('Compressing image...');
    try {
      // Compress first: phone cameras (S25 Ultra) shoot >10MB originals.
      const compressed = await compressImageFile(file);
      if (compressed.size > 10 * 1024 * 1024) throw new Error('Photo is still over 10 MB after compression. Please retake at a lower resolution.');
      toast.loading('Uploading invoice photo...', { id: toastId });
      const fd = new FormData();
      fd.append('file', new File([compressed], file.name, { type: compressed.type || file.type }));
      const res = await postFormData('/upload', fd);
      const url = res.url || res.filename;
      if (!url) throw new Error('No URL returned');
      const newItems = detail.items.map((it, i) => i === idx ? { ...it, item_image: url } : it);
      await apiClient.patch(`/invoices/${invoice.id}/items/${idx}/image`, { image_url: url });
      setDetail(prev => ({ ...prev, items: newItems }));
      toast.success('Invoice photo saved', { id: toastId });
    } catch (e) {
      toast.error(e?.sanitizedMessage || e?.response?.data?.detail || e?.message || 'Failed to upload photo', { id: toastId });
    }
  };

  // Gallery picker selection — mirrors uploadItemImage() but skips the upload step.
  const selectGalleryImage = async (url) => {
    if (pickerItemIdx === null || !detail?.items) return;
    const newItems = detail.items.map((it, i) => i === pickerItemIdx ? { ...it, item_image: url } : it);
    try {
      await apiClient.patch(`/invoices/${invoice.id}/items/${pickerItemIdx}/image`, { image_url: url });
      setDetail(prev => ({ ...prev, items: newItems }));
      toast.success('Photo attached from gallery');
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Failed to attach photo');
    }
  };

  const share = () => {
    // Strip firm prefix from customer-facing message — "IE1/0001" → "0001", "NJ/1/INV/0042" → "0042"
    const customerInvoiceRef = invoice.invoice_number
      ? invoice.invoice_number.replace(/^[A-Z0-9]+\/\d+\/[A-Z]+\//, '').replace(/^[A-Z0-9]+\//, '')
      : 'Draft';
    const t = `Invoice: ${customerInvoiceRef}\nCustomer: ${invoice.customer_name}\nAmount: ₹${fmt(invoice.grand_total)}\n\nNavrang Jewellers\nOpp. COCO Bank, Choksi Bazar, Junagadh\n+91-9429420243`;
    navigator.share ? navigator.share({ title: `Invoice ${invoice.invoice_number}`, text: t }) : window.open(`https://wa.me/?text=${encodeURIComponent(t)}`, '_blank');
  };

  const openSplit = async () => {
    try {
      let full = detail;
      if (!full) {
        const response = await get(`/invoices/${invoice.id}`);
        full = response.data || response;
        setDetail(full);
      }
      const blockReason = getInvoiceSplitBlockReason(full);
      if (blockReason) {
        toast.error(blockReason);
        return;
      }
      setShowSplit(true);
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Could not load the full invoice');
    }
  };

  return (
    <div data-inv-id={invoice.id} className={`bg-card rounded-card shadow-card overflow-hidden border ${(invoice.balance_due || 0) > 0.5 && invoice.payment_due_date && new Date(invoice.payment_due_date) < new Date() ? 'border-[hsl(var(--destructive)/0.3)] ring-1 ring-red-200 dark:ring-red-900/40' : 'border-stone-100 dark:border-[#3A2F26]'}`}>
      <div className="p-3.5 cursor-pointer" onClick={() => setOpen(!open)}>
        <div className="flex justify-between items-start">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-0.5">
              <span className="text-sm font-bold text-stone-900 dark:text-stone-100 truncate">{invoice.invoice_number || 'DRAFT'}</span>
              {currentFirmId === 'IE1' && (
                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${invoice.firm_id === 'IE1' ? 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]' : 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]'}`}>
                  {invoice.firm_id === 'IE1' ? 'IE1' : 'NJ'}
                </span>
              )}
              <span className={`text-[9px] font-semibold px-2 py-0.5 rounded-full flex items-center gap-1 ${s.bg} ${s.text}`}><SI size={9} />{invoice.status}</span>
              {invoice.customer_gstin && (
                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${invoice.irn ? 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]' : 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]'}`} title={invoice.irn ? `IRN: ${invoice.irn}` : `GSTIN: ${invoice.customer_gstin}`}>
                  {invoice.irn ? '✓ E-INV' : 'B2B'}
                </span>
              )}
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
              {invoice.customer_gstin && invoice.customer_business_name
                ? <><span className="font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]">{invoice.customer_business_name}</span>{invoice.customer_name && invoice.customer_name !== invoice.customer_business_name && <span className="text-stone-500 dark:text-stone-400"> · {invoice.customer_name}</span>}</>
                : invoice.customer_name}
            </p>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-[10px] text-stone-500 dark:text-stone-400">{new Date(invoice.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})} · {invoice.items_count || 0} item{(invoice.items_count || 0)!==1?'s':''}</span>
              {invoice.connected_bills?.length > 0 && <span className="text-[9px] px-1.5 py-0.5 bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded flex items-center gap-0.5 font-semibold"><Link2 size={8}/>{invoice.connected_bills.length} linked</span>}
            </div>
          </div>
          <div className="text-right ml-3">
            <span className={`text-base font-bold ${invoice.status==='Finalized'?'text-[hsl(var(--success))]':'text-stone-800 dark:text-stone-100'}`}>₹{fmt(invoice.grand_total)}</span>
            {invoice.advance_amount > 0 && <p className="text-[10px] text-[#7A591D] dark:text-[#C89B4B] font-medium">Adv: ₹{fmt(invoice.advance_amount)}</p>}
            {(invoice.balance_due || 0) > 0.5 && (() => {
              const overdue = invoice.payment_due_date && new Date(invoice.payment_due_date) < new Date();
              return (
                <p className={`text-[10px] font-bold ${overdue ? 'text-destructive' : 'text-[#7A591D] dark:text-[#C89B4B]'}`}>
                  {overdue ? '⚠️ ' : ''}Due: ₹{fmt(invoice.balance_due)}
                  {invoice.payment_due_date && <span className="ml-1 font-normal opacity-80">({new Date(invoice.payment_due_date).toLocaleDateString('en-IN',{day:'numeric',month:'short'})})</span>}
                </p>
              );
            })()}
            <ChevronDown size={14} className={`text-stone-500 dark:text-stone-400 ml-auto mt-1 transition-transform ${open?'rotate-180':''}`}/>
          </div>
        </div>
      </div>
      {open && (
        <div className="px-3.5 pb-3 border-t border-stone-100 pt-2.5">
          <div className="flex flex-wrap gap-1.5">
            {invoice.status==='Finalized' && <>
              <Btn icon={Printer} label="Print" onClick={()=>{
                const fid=getApiFirmId(),ftok=getApiFirmToken(),q=fid==='IE1'?`?firm_id=IE1&firm_token=${ftok}`:'';
                const base=`${process.env.REACT_APP_BACKEND_URL}/api/invoices/${invoice.id}`;
                // print.pdf is the same sheet rendered for iOS home-screen
                // apps, where window.print() does nothing.
                openPrintDocument(`${base}/html${q}`, {
                  pdfUrl: `${base}/print.pdf${q}`,
                  filename: `${(invoice.invoice_number || 'invoice').replace(/\//g, '-')}.pdf`,
                  title: `Invoice ${invoice.invoice_number || ''}`,
                });
              }}/>
              <Btn icon={Share2} label="Share" onClick={share} color="green"/>
              <Btn icon={Award} label="Cert" onClick={()=>{const fid=getApiFirmId(),ftok=getApiFirmToken(),q=fid==='IE1'?`?firm_id=IE1&firm_token=${ftok}`:'';openPrintDocument(`${process.env.REACT_APP_BACKEND_URL}/api/invoices/${invoice.id}/certificate/0${q}`);}}/>
              {canEditFinalized && <Btn icon={FilePenLine} label="Edit Invoice" onClick={() => navigate(finalizedInvoiceEditPath(invoice.id))} color="blue"/>}
              {canEditFinalized && !splitBlockReason && (invoice.items_count || detail?.items?.length || 0) > 1 && <Btn icon={Scissors} label="Split" onClick={openSplit} color="amber"/>}
              {CASHFREE_UI_ENABLED && (invoice.firm_id || 'NJ') === 'NJ' && ((canFinalize && (invoice.balance_due || 0) > 0.5) || invoice.cashfree_review_required || (invoice.payments || []).some((p) => p.source === 'cashfree')) && <Btn icon={QrCode} label={invoice.cashfree_review_required ? 'CF Review' : 'Collect Online'} onClick={() => setShowCashfree(true)} color="amber"/>}
              {canEditFinalized && (invoice.balance_due || 0) > 0.5 && <Btn icon={HandCoins} label="Take Money" onClick={() => setShowTakeMoney(true)} color="emerald"/>}
              {canEditFinalized && (invoice.balance_due || 0) > 0.5 && <Btn icon={CalendarClock} label={invoice.payment_due_date ? `Due ${new Date(invoice.payment_due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : 'Date'} onClick={() => { setDueDateDraft(invoice.payment_due_date ? String(invoice.payment_due_date).slice(0, 10) : ''); setShowDueDate(true); }} color="slate"/>}
              {/* Split pay: record cash/UPI parts, then a secure link for the rest */}
              {CASHFREE_UI_ENABLED && (invoice.firm_id || 'NJ') === 'NJ' && canEditFinalized && (invoice.balance_due || 0) > 0.5 && <Btn icon={Wallet} label="Split Pay" onClick={() => setShowSplitCollect(true)} color="blue"/>}
              {invoice.customer_gstin && user?.role === 'admin' && (
                <Btn icon={ReceiptIcon}
                  label={invoice.irn ? `IRN ${invoice.irn.substring(0,6)}…` : 'E-Invoice'}
                  color={invoice.e_invoice_status === 'Generated' ? 'green' : invoice.e_invoice_status === 'Cancelled' ? 'red' : 'blue'}
                  onClick={() => {
                    setShowEinvoice(true);
                    if (!sellerConfig) {
                      get('/einvoice/seller-config')
                        .then((res) => setSellerConfig(res.data || res))
                        .catch(() => { /* seller strip is informational */ });
                    }
                    setIrnDraft({
                      irn: invoice.irn || '',
                      ack_no: invoice.ack_no || '',
                      ack_date: invoice.ack_date || '',
                      signed_qr: invoice.e_invoice_signed_qr || '',
                    });
                  }} />
              )}
              {user?.role === 'admin' && (
                <Btn icon={Pencil} label="Edit #" onClick={() => {
                  const n = prompt('New invoice number:', invoice.invoice_number || '');
                  if (n && n.trim() && n.trim() !== invoice.invoice_number) {
                    if (invoice.status === 'Finalized' && !window.confirm(
                      `WARNING: Changing a finalized invoice number permanently orphans "${invoice.invoice_number}" — that number can never be reused and creates a permanent gap in the series.\n\nOnly do this to fix a wrong number. Continue?`
                    )) return;
                    put(`/invoices/${invoice.id}`, { invoice_number: n.trim() })
                      .then(() => { toast.success('Invoice number updated'); patchLocal({ invoice_number: n.trim() }); })
                      .catch(e => toast.error(e?.response?.data?.detail || 'Failed'));
                  }
                }} />
              )}
              {user?.role === 'admin' && (
                <Btn icon={Link2} label="Swap #" color="blue" onClick={async () => {
                  const raw = prompt('Invoice number to swap with (e.g. 5 or 0012 or NJ/1/INV/0012):');
                  if (!raw) return;
                  const trimmed = raw.trim();
                  const candidates = /^\d+$/.test(trimmed)
                    ? [`NJ/1/INV/${trimmed.padStart(4,'0')}`, `NJ/1/INV/${trimmed.padStart(6,'0')}`]
                    : [trimmed];
                  try {
                    const searchRes = await get(`/invoices/search?q=${encodeURIComponent(candidates[0])}`);
                    const results = searchRes.data || searchRes || [];
                    const target = results.find(inv => candidates.includes(inv.invoice_number));
                    if (!target) { toast.error(`Invoice ${trimmed} not found`); return; }
                    if (!window.confirm(`Swap ${invoice.invoice_number} ↔ ${target.invoice_number}?`)) return;
                    const { post } = await import('../../utils/api');
                    const oldNumber = invoice.invoice_number;
                    const targetNumber = target.invoice_number;
                    await post(`/invoices/swap-numbers?invoice_id_a=${invoice.id}&invoice_id_b=${target.id}`, {});
                    toast.success(`Swapped: ${oldNumber} ↔ ${targetNumber}`);
                    // Update both cards in place — no list re-fetch, sort/page unchanged
                    patchLocal({ invoice_number: targetNumber });
                    onUpdateInvoice?.(target.id, { invoice_number: oldNumber });
                  } catch(e) {
                    toast.error(e?.response?.data?.detail || 'Swap failed');
                  }
                }} />
              )}
              {user?.role === 'admin' && (
                <Btn icon={RotateCcw} label="→ Estimate" color="amber" loading={busy} onClick={async () => {
                  const num = invoice.invoice_number || invoice.id?.slice(0, 8);
                  if (!window.confirm(
                    `Convert "${num}" back to Estimate?\n\n` +
                    `• Invoice number ${num} will be permanently released (gap in sequence)\n` +
                    `• Stock items will be restored to available\n` +
                    `• Advance deductions will be reversed\n\n` +
                    `The invoice will appear in the pending quotation queue. Continue?`
                  )) return;
                  setBusy(true);
                  try {
                    await put(`/invoices/${invoice.id}/finalized-to-estimate`, {});
                    toast.success(`${num} moved to Estimate queue`);
                    onRefresh?.();
                  } catch (e) {
                    toast.error(e?.response?.data?.detail || 'Conversion failed');
                  } finally {
                    setBusy(false);
                  }
                }} />
              )}
              {/* IE1 finalized: admin gets BOTH actions.
                  Delete = regular cancel (soft-delete, advances restored, stock
                  choice). Clear = permanent wipe, nothing restored. */}
              {canDeleteFinalized && ((invoice.firm_id || 'NJ') !== 'IE1' || user?.role === 'admin') && <Btn icon={Trash2} label="Delete" onClick={remove} color="red"/>}
              {user?.role === 'admin' && (invoice.firm_id || 'NJ') === 'IE1' && invoice.status === 'Finalized' && (
                <Btn icon={FileX} label="Clear" onClick={clearIe1} color="red" loading={busy}/>
              )}
              {invoice.customer_id && <Btn icon={User} label="Customer" onClick={()=>navigate(`/customer/${invoice.customer_id}`)}/>}
              <Btn icon={Plus} label="New" onClick={()=>navigate('/pos')}/>
            </>}
            {invoice.status==='Draft' && <>
              <Btn icon={PlayCircle} label="Continue" color="blue" onClick={()=>navigate(`/pos?resume=${invoice.id}`)}/>
              {canFinalize && <Btn icon={Lock} label="Finalize" onClick={finalize} color="emerald" loading={busy}/>}
              {/* IE1→NJ: always visible (you're already viewing IE1). NJ→IE1: hidden
                  behind the triple-click reveal so only owner/admin who know the gesture see it. */}
              {user?.role === 'admin' && invoice.firm_id === 'IE1' && (
                <Btn icon={ArrowLeftRight} label="Move to NJ" color="amber" loading={busy} onClick={convertFirm}/>
              )}
              {user?.role === 'admin' && invoice.firm_id !== 'IE1' && ie1Aware && (
                <Btn icon={ArrowLeftRight} label="Move to IE1" color="amber" loading={busy} onClick={convertFirm}/>
              )}
              {canManageEstimates && <Btn icon={Pencil} label="Date" onClick={() => {
                const newDate = prompt('Enter new date (YYYY-MM-DD):', (invoice.created_at || '').slice(0, 10));
                if (newDate && /^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
                  const newIso = newDate + 'T00:00:00+05:30';
                  put(`/invoices/${invoice.id}`, { created_at: newIso })
                    .then(() => { toast.success('Date updated'); patchLocal({ created_at: newIso }); })
                    .catch(() => toast.error('Failed to update'));
                }
              }} />}
              {canManageEstimates && <Btn icon={Trash2} label="Delete" onClick={remove} color="red"/>}
              {invoice.customer_id && <Btn icon={User} label="Customer" onClick={()=>navigate(`/customer/${invoice.customer_id}`)}/>}
              <Btn icon={Plus} label="New" onClick={()=>navigate('/pos')}/>
            </>}
            {invoice.status==='Finalizing' && <>
              {canManageEstimates && <Btn icon={Trash2} label="Delete" onClick={remove} color="red" loading={busy}/>}
              {user?.role === 'admin' && (
                <Btn icon={PlayCircle} label="Reset to Draft" color="blue" loading={busy} onClick={async () => {
                  if (!window.confirm('Reset this stuck invoice back to Draft so it can be finalized again?')) return;
                  setBusy(true);
                  try { await put(`/invoices/${invoice.id}`, { status: 'Draft' }); toast.success('Reset to Draft'); onRefresh?.(); }
                  catch (e) { toast.error(e?.response?.data?.detail || 'Failed to reset'); }
                  finally { setBusy(false); }
                }}/>
              )}
            </>}
            {invoice.status==='Estimate' && <>
              <Btn icon={PlayCircle} label="Continue" color="blue" onClick={()=>navigate(`/pos?resume=${invoice.id}`)}/>
              <Btn icon={FileText} label="→ Invoice" onClick={convert} color="emerald" loading={busy}/>
              {canManageEstimates && <Btn icon={Pencil} label="Date" onClick={() => {
                const newDate = prompt('Enter new date (YYYY-MM-DD):', (invoice.created_at || '').slice(0, 10));
                if (newDate && /^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
                  const newIso = newDate + 'T00:00:00+05:30';
                  put(`/invoices/${invoice.id}`, { created_at: newIso })
                    .then(() => { toast.success('Date updated'); patchLocal({ created_at: newIso }); })
                    .catch(() => toast.error('Failed to update'));
                }
              }} />}
              {canManageEstimates && <Btn icon={Trash2} label="Delete" onClick={remove} color="red"/>}
              {invoice.customer_id && <Btn icon={User} label="Customer" onClick={()=>navigate(`/customer/${invoice.customer_id}`)}/>}
              <Btn icon={Plus} label="New" onClick={()=>navigate('/pos')}/>
            </>}
          </div>
          {(invoice.discount_amount>0||invoice.advance_amount>0) && <div className="flex gap-3 mt-2 text-[10px]">
            {invoice.discount_amount>0 && <span className="text-destructive">Disc: -₹{fmt(invoice.discount_amount)}</span>}
            {invoice.advance_amount>0 && <span className="text-[#7A591D] dark:text-[#C89B4B]">Adv: -₹{fmt(invoice.advance_amount)}</span>}
          </div>}
          {detail?.items?.length > 0 && (
            <div className="mt-2 pt-2 border-t border-stone-100">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wide text-stone-500 dark:text-stone-400">Items</span>
                <div className="flex gap-1.5">
                  {invoice.status === 'Finalized' && (
                    <button
                      type="button"
                      onClick={() => setShowReview(true)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold ${
                        reviewLog.length
                          ? 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)]'
                          : 'border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D]'
                      }`}
                    >
                      <Star size={11} />
                      {reviewLog.length ? `Review sent ×${reviewLog.length}` : 'Ask for review'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowCards(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2 py-1 text-[10px] font-bold text-stone-700 dark:text-stone-300 hover:bg-stone-50"
                  >
                    <Share2 size={11} /> Card
                  </button>
                </div>
              </div>
              {detail.items.map((item, idx) => {
                const canEditHuid = user?.role === 'admin' && invoice.status === 'Finalized';
                const showHuidWarn = canEditHuid && !item.huid && !item.huid_exempt && (parseFloat(item.net_weight) || 0) > 2 && !/copper|jadtar/i.test(`${item.description || ''} ${item.sub_description || ''}`);
                const updateItemField = async (field, value) => {
                  const newItems = detail.items.map((it, i) => i === idx ? { ...it, [field]: value } : it);
                  try {
                    await put(`/invoices/${invoice.id}`, { items: newItems });
                    setDetail(prev => ({ ...prev, items: newItems }));
                    toast.success(field === 'huid_exempt' ? (value ? 'Marked exempt' : 'Exemption removed') : 'HUID saved');
                    onRefresh?.();
                  } catch (e) { toast.error(e?.response?.data?.detail || 'Failed to update'); }
                };
                const editHuid = () => {
                  const n = prompt('Enter HUID:', item.huid || '');
                  if (n !== null) updateItemField('huid', n.trim().toUpperCase());
                };
                return (
                  <div key={idx} className={`flex items-start gap-2 py-1.5 text-[10px] ${showHuidWarn ? 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] -mx-1 px-1 rounded' : ''}`}>
                    <label className="cursor-pointer flex-shrink-0 mt-0.5" title="Add/change photo">
                      <InvoiceItemPhoto
                        item={item}
                        alt={item.description || "Invoice item"}
                        className="w-9 h-9 rounded-lg object-cover border border-stone-200 cursor-zoom-in"
                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setPreviewItemIdx(idx); }}
                        fallback={<div className="w-9 h-9 rounded-lg bg-stone-100 flex items-center justify-center border border-dashed border-stone-300 hover:bg-stone-200 transition-colors"><Camera size={12} className="text-stone-500 dark:text-stone-400"/></div>}
                      />
                      <input type="file" accept="image/*" className="hidden"
                        ref={el => fileInputRefs.current[idx] = el}
                        onChange={e => { uploadItemImage(idx, e.target.files?.[0]); e.target.value = ''; }} />
                    </label>
                    <button
                      type="button"
                      onClick={() => { setPickerItemIdx(idx); setPickerOpen(true); }}
                      className="p-1 text-[#7A591D] dark:text-[#C89B4B] hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D] rounded flex-shrink-0 mt-0.5"
                      title="Browse gallery"
                    >
                      <Images size={12} />
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-stone-700 dark:text-stone-300 font-medium">{item.description}</span>
                        <span className="text-stone-500 dark:text-stone-400">{item.purity} · {item.net_weight}g</span>
                        {item.huid && <span className="text-stone-500 dark:text-stone-400 font-mono px-1.5 py-0.5 bg-stone-100 rounded">{item.huid}</span>}
                        {item.huid_exempt && <span className="text-[hsl(var(--success))] font-semibold px-1.5 py-0.5 bg-[hsl(var(--success)/0.08)] border border-[hsl(var(--success)/0.3)] rounded text-[9px]">BIS EXEMPT</span>}
                        {showHuidWarn && <span className="text-[#7A591D] dark:text-[#C89B4B] font-semibold text-[9px]">⚠ HUID missing</span>}
                      </div>
                      {canEditHuid && (
                        <div className="flex items-center gap-1.5 mt-1">
                          <button onClick={editHuid} className="text-[9px] font-semibold px-2 py-0.5 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded border border-border">
                            {item.huid ? 'Edit HUID' : 'Add HUID'}
                          </button>
                          <button onClick={() => updateItemField('huid_exempt', !item.huid_exempt)}
                            className={`text-[9px] font-semibold px-2 py-0.5 rounded border ${
                              item.huid_exempt
                                ? 'bg-[hsl(var(--success)/0.08)] hover:bg-green-200 text-[hsl(var(--success))] border-[hsl(var(--success)/0.3)]'
                                : 'bg-stone-50 hover:bg-stone-100 text-stone-700 dark:text-stone-300 border-stone-200'
                            }`}
                            title="Mark this item as BIS-exempt (silver, jadtar, copper alloy, etc.) so the missing-HUID check skips it"
                          >
                            {item.huid_exempt ? '✓ Exempt' : 'Mark Exempt'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {linkedStock?.length > 0 && (
            <div className="mt-2 pt-2 border-t border-stone-100">
              <div className="flex items-center gap-1.5 mb-1.5 text-[10px] font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]"><Package size={11} />Linked stock</div>
              {linkedStock.map(stock => {
                const image = stock.thumbnail_url || stock.image_urls?.[0];
                const imageSrc = image && (image.startsWith('http') ? image : `${process.env.REACT_APP_BACKEND_URL}${image}`);
                return <button key={stock.tag_number} type="button" onClick={() => navigate(`/stock/${stock.tag_number}/edit`)} className="w-full flex items-center gap-2 rounded-lg p-1.5 text-left hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] transition-colors">
                  {imageSrc ? <img src={imageSrc} alt="" className="w-10 h-10 rounded-md object-cover border border-stone-200" /> : <span className="w-10 h-10 rounded-md bg-stone-100 text-stone-500 dark:text-stone-400 flex items-center justify-center"><Package size={15} /></span>}
                  <span className="flex-1 min-w-0"><span className="block truncate text-[11px] font-semibold text-stone-700 dark:text-stone-300">{stock.item_name || stock.category || 'Stock item'}</span><span className="block text-[10px] text-stone-500 dark:text-stone-400">Tag #{stock.tag_number} · {stock.purity} · GW {stock.gross_weight_grams}g · NW {stock.net_weight_grams}g</span>{stock.weight_link_reason && <span className="block truncate text-[9px] text-[#7A591D] dark:text-[#C89B4B]">{stock.weight_link_reason}</span>}</span>
                  <ExternalLink size={13} className="text-[#5C4A3F] dark:text-[#CBBBA9] flex-shrink-0" />
                </button>;
              })}
            </div>
          )}
          {invoice.connected_bills?.length > 0 && (
            <div className="mt-2 pt-2 border-t border-stone-100">
              <div className="flex items-center gap-1.5 flex-wrap">
                <Link2 size={10} className="text-[#5C4A3F] dark:text-[#CBBBA9]" />
                <span className="text-[10px] font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]">Linked:</span>
                {invoice.connected_bills.map((billId, idx) => (
                  <span key={idx} className="text-[10px] px-1.5 py-0.5 bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded font-mono">{billId.slice(0, 8)}</span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {showEinvoice && (
        <Modal onClose={() => setShowEinvoice(false)} z={60} align="end-mobile" backdropClass="bg-black/40 backdrop-blur-sm" className="p-3">
          <div className="bg-card rounded-card w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-card-lg" onClick={e => e.stopPropagation()}>
            <div className="sticky top-0 z-10 bg-card border-b border-stone-100 px-5 py-3 flex items-center justify-between">
              <div>
                <div className="font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2"><ReceiptIcon size={16} className="text-[#5C4A3F] dark:text-[#CBBBA9]" /> E-Invoice (NIC IRP)</div>
                <div className="text-xs text-stone-500 dark:text-stone-400">{invoice.invoice_number} · GSTIN: {invoice.customer_gstin}</div>
              </div>
              <button onClick={() => setShowEinvoice(false)}><X size={18} className="text-stone-500 dark:text-stone-400" /></button>
            </div>

            <div className="p-5 space-y-4">
              {/* Status badge */}
              <div className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 ${
                invoice.e_invoice_status === 'Generated' ? 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] border border-[hsl(var(--success)/0.3)]' :
                invoice.e_invoice_status === 'Cancelled' ? 'bg-[hsl(var(--destructive)/0.08)] text-destructive border border-[hsl(var(--destructive)/0.3)]' :
                invoice.e_invoice_status === 'Pending' ? 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border border-[#D9C9A8] dark:border-[#4A3D2A]' :
                'bg-stone-50 text-stone-600 dark:text-stone-300 border border-stone-200'
              }`}>
                Status: {invoice.e_invoice_status || 'Not Generated'}
                {invoice.ack_no && <span className="ml-auto opacity-70">Ack: {invoice.ack_no}</span>}
              </div>

              {/* Seller registration used in the JSON (from backend config) */}
              {sellerConfig?.gstin && (
                <div className="rounded-xl bg-[#FBF8F1] dark:bg-[#241C18] border border-[#E7DCC6] dark:border-[#3A2F26] px-3 py-2 text-[11px] text-stone-600 dark:text-stone-300">
                  <span className="font-semibold text-[#7A591D] dark:text-[#C89B4B]">Seller in JSON:</span>{' '}
                  {sellerConfig.legal_name || sellerConfig.trade_name} · GSTIN <span className="font-mono">{sellerConfig.gstin}</span>
                  {sellerConfig.location ? ` · ${sellerConfig.location}, ${sellerConfig.state_name || ''} ${sellerConfig.pincode || ''}` : ''}
                </div>
              )}

              {/* Step 1 — Download JSON */}
              <div className="border border-stone-200 rounded-xl p-3">
                <div className="text-xs font-bold text-stone-700 dark:text-stone-300 mb-2">STEP 1 · Download IRP-format JSON</div>
                <p className="text-[11px] text-stone-500 dark:text-stone-400 mb-2">A Schema 1.1 JSON file will be generated with all buyer/seller/item details for upload to einvoice1.gst.gov.in</p>
                <a
                  href={`${process.env.REACT_APP_BACKEND_URL}/api/einvoice/invoices/${invoice.id}/json?download=true`}
                  className="inline-flex items-center gap-1.5 bg-[#F1ECE3] dark:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] text-xs font-semibold px-3 py-1.5 rounded-lg hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D]"
                >
                  <Download size={12} /> Download JSON
                </a>
              </div>

              {/* Step 2 — Upload to IRP */}
              <div className="border border-stone-200 rounded-xl p-3 bg-stone-50/50">
                <div className="text-xs font-bold text-stone-700 dark:text-stone-300 mb-2">STEP 2 · Upload to IRP</div>
                <ol className="text-[11px] text-stone-600 dark:text-stone-300 space-y-1 list-decimal pl-4">
                  <li>Login at <a href="https://einvoice1.gst.gov.in" target="_blank" rel="noreferrer" className="text-[#5C4A3F] dark:text-[#CBBBA9] underline">einvoice1.gst.gov.in</a></li>
                  <li>Go to <strong>E-Invoice → Bulk Upload</strong></li>
                  <li>Upload the JSON file you just downloaded</li>
                  <li>IRP will return: <strong>IRN</strong>, <strong>Ack No</strong>, <strong>Ack Date</strong> and <strong>Signed QR</strong></li>
                  <li>Paste those values below ↓</li>
                </ol>
              </div>

              {/* Step 3 — Paste IRN response */}
              <div className="border border-stone-200 rounded-xl p-3">
                <div className="text-xs font-bold text-stone-700 dark:text-stone-300 mb-3">STEP 3 · Paste IRP response</div>
                <div className="space-y-2">
                  <div>
                    <label className="text-[10px] font-medium text-stone-500 dark:text-stone-400 uppercase">IRN (64 chars)</label>
                    <input value={irnDraft.irn} onChange={e => setIrnDraft({ ...irnDraft, irn: e.target.value.trim() })}
                      placeholder="64-character hash from IRP" maxLength={64}
                      className="w-full border border-stone-200 rounded-lg px-2 py-1.5 text-[11px] font-mono focus:outline-none focus:border-border" />
                    <div className="text-[9px] text-stone-500 dark:text-stone-400 mt-0.5">{irnDraft.irn.length}/64</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] font-medium text-stone-500 dark:text-stone-400 uppercase">Ack No</label>
                      <input value={irnDraft.ack_no} onChange={e => setIrnDraft({ ...irnDraft, ack_no: e.target.value.trim() })}
                        placeholder="Acknowledgement number"
                        className="w-full border border-stone-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none focus:border-border" />
                    </div>
                    <div>
                      <label className="text-[10px] font-medium text-stone-500 dark:text-stone-400 uppercase">Ack Date</label>
                      <input value={irnDraft.ack_date} onChange={e => setIrnDraft({ ...irnDraft, ack_date: e.target.value.trim() })}
                        placeholder="DD/MM/YYYY HH:MM:SS"
                        className="w-full border border-stone-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none focus:border-border" />
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-medium text-stone-500 dark:text-stone-400 uppercase">Signed QR (optional)</label>
                    <textarea value={irnDraft.signed_qr} onChange={e => setIrnDraft({ ...irnDraft, signed_qr: e.target.value.trim() })}
                      placeholder="Base64-encoded signed QR data from IRP" rows={3}
                      className="w-full border border-stone-200 rounded-lg px-2 py-1.5 text-[10px] font-mono focus:outline-none focus:border-border" />
                  </div>
                </div>

                <button
                  onClick={async () => {
                    if (irnDraft.irn.length !== 64) { toast.error('IRN must be exactly 64 characters'); return; }
                    if (!irnDraft.ack_no || !irnDraft.ack_date) { toast.error('Ack No and Ack Date are required'); return; }
                    setEinvoiceSaving(true);
                    try {
                      const { post } = await import('../../utils/api');
                      await post(`/einvoice/invoices/${invoice.id}/submit`, irnDraft);
                      toast.success('E-Invoice IRN saved · invoice now compliant');
                      setShowEinvoice(false);
                      onRefresh?.();
                    } catch (e) {
                      toast.error(e?.sanitizedMessage || e?.response?.data?.detail || 'Failed to save IRN');
                    } finally { setEinvoiceSaving(false); }
                  }}
                  disabled={einvoiceSaving}
                  className="w-full mt-3 bg-[hsl(var(--success))] text-white py-2 rounded-lg font-semibold text-xs disabled:opacity-50 flex items-center justify-center gap-1"
                >
                  <Check size={12} /> {einvoiceSaving ? 'Saving...' : 'Save IRN to Invoice'}
                </button>
              </div>

              {invoice.irn && (
                <div className="text-[10px] text-stone-500 dark:text-stone-400 border-t border-stone-100 pt-3">
                  <div>Saved IRN: <span className="font-mono break-all">{invoice.irn}</span></div>
                  {invoice.e_invoice_generated_at && <div>Generated: {new Date(invoice.e_invoice_generated_at).toLocaleString('en-IN')}</div>}
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}
      {previewItemIdx !== null && detail?.items?.[previewItemIdx]?.item_image && (
        <Modal onClose={() => setPreviewItemIdx(null)} z={60} backdropClass="bg-black/70" className="p-4">
          <div className="w-full max-w-lg overflow-hidden rounded-card bg-card shadow-card-lg" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3">
              <div>
                <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">{detail.items[previewItemIdx].description || 'Invoice item image'}</h3>
                <p className="text-[11px] text-stone-500 dark:text-stone-400">Preview and replace product photo</p>
              </div>
              <button type="button" onClick={() => setPreviewItemIdx(null)} className="grid h-8 w-8 place-items-center rounded-lg text-stone-500 dark:text-stone-400 hover:bg-stone-100" title="Close preview" aria-label="Close preview"><X size={17} /></button>
            </div>
            <div className="flex min-h-[280px] items-center justify-center bg-stone-100 p-4">
              <InvoiceItemPhoto item={detail.items[previewItemIdx]} alt={detail.items[previewItemIdx].description || 'Invoice item'} className="max-h-[58vh] max-w-full rounded-lg object-contain shadow-sm" />
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-100 px-4 py-3">
              <button type="button" onClick={() => { setPickerItemIdx(previewItemIdx); setPickerOpen(true); setPreviewItemIdx(null); }} className="inline-flex items-center gap-1.5 rounded-lg border border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-3 py-2 text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B] hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D]"><Images size={14} /> Choose from gallery</button>
              <button type="button" onClick={() => { fileInputRefs.current[previewItemIdx]?.click(); setPreviewItemIdx(null); }} className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-2 text-xs font-semibold text-white hover:bg-stone-700"><Camera size={14} /> Replace image</button>
            </div>
          </div>
        </Modal>
      )}
      <ImagePickerModal
        isOpen={pickerOpen}
        onClose={() => { setPickerOpen(false); setPickerItemIdx(null); }}
        onSelect={async (url) => {
          setPickerOpen(false);
          await selectGalleryImage(url);
          setPickerItemIdx(null);
        }}
        firmId={invoice?.firm_id ?? 'NJ'}
      />
      {showCashfree && (
        <CashfreeCollectionSheet
          invoice={detail || invoice}
          onClose={() => setShowCashfree(false)}
          onUpdated={() => { setDetail(null); onRefresh?.(); }}
          admin={user?.role === 'admin'}
        />
      )}
      {showSplitCollect && (
        <SplitCollectionModal
          invoice={detail || invoice}
          onClose={() => setShowSplitCollect(false)}
          onUpdated={() => { setDetail(null); onRefresh?.(); }}
          onOpenCashfree={() => setShowCashfree(true)}
        />
      )}
      {showTakeMoney && (
        <TakeMoneyModal
          invoice={detail || invoice}
          onClose={() => { setShowTakeMoney(false); setDetail(null); onRefresh?.(); }}
          onDone={() => { /* keep card mounted so the receipt photo survives a list refresh */ }}
        />
      )}
      {showDueDate && (
        <Modal onClose={() => setShowDueDate(false)} z={60} backdropClass="bg-black/50" className="p-4">
          <div className="w-full max-w-xs rounded-card bg-card p-5 shadow-card-lg" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3">
              <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">Payment due date</h3>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">{invoice.invoice_number} · reminder date for the pending amount</p>
            </div>
            <input
              type="date"
              value={dueDateDraft}
              onChange={(e) => setDueDateDraft(e.target.value)}
              className="h-11 w-full rounded-lg border border-stone-200 px-3 text-sm outline-none focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A]"
            />
            <div className="mt-4 flex gap-2">
              {invoice.payment_due_date && (
                <button onClick={() => saveDueDate(true)} disabled={dueDateBusy} className="h-10 flex-1 rounded-lg border border-[hsl(var(--destructive)/0.3)] text-xs font-semibold text-destructive disabled:opacity-50">Remove</button>
              )}
              <button onClick={() => setShowDueDate(false)} disabled={dueDateBusy} className="h-10 flex-1 rounded-lg border border-stone-200 text-xs font-semibold text-stone-600 dark:text-stone-300">Cancel</button>
              <button onClick={() => saveDueDate(false)} disabled={dueDateBusy || !dueDateDraft} className="h-10 flex-1 rounded-lg bg-stone-900 text-xs font-semibold text-white disabled:opacity-50">Save</button>
            </div>
          </div>
        </Modal>
      )}
      {showReview && (
        <Modal onClose={() => setShowReview(false)} dismissible={!reviewBusy} z={66} backdropClass="bg-black/55" className="p-4">
          <div className="w-full max-w-xs rounded-card bg-card p-5 shadow-card-lg" onClick={e => e.stopPropagation()}>
            <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">Ask for a Google review</h3>
            <p className="mt-1 text-[11px] leading-snug text-stone-500 dark:text-stone-400">
              Sends to {invoice.customer_name || 'this customer'} on WhatsApp. Pick the language.
            </p>
            <div className="mt-3 rounded-xl bg-stone-50 p-2.5 text-[11px]">
              <div className="font-semibold text-stone-700 dark:text-stone-300">Already asked</div>
              {reviewLog.length === 0 ? (
                <div className="mt-1 text-stone-500 dark:text-stone-400">Nothing sent yet for this bill.</div>
              ) : (
                <ul className="mt-1 space-y-1">
                  {reviewLog.map(r => (
                    <li key={`${r.language}-${r.sent_at}`} className="flex items-start justify-between gap-2">
                      <span className="font-semibold capitalize text-stone-700 dark:text-stone-300">{r.language}</span>
                      <span className="text-right text-stone-500 dark:text-stone-400">
                        {String(r.sent_at || '').slice(0, 16).replace('T', ' ')} · {r.sent_by || '—'}
                        {r.delivery_status && r.delivery_status !== 'delivered' && (
                          <span className="mt-0.5 block text-[10px] font-semibold text-destructive">
                            {r.delivery_status}{r.delivery_reason ? ` — ${r.delivery_reason}` : ''}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="mt-4 space-y-2">
              <button
                onClick={() => sendReviewRequest('english')}
                disabled={!!reviewBusy}
                className="h-11 w-full rounded-xl bg-stone-900 text-xs font-semibold text-white disabled:opacity-50"
              >
                {reviewBusy === 'english' ? 'Sending…' : 'English campaign'}
              </button>
              <button
                onClick={() => sendReviewRequest('gujarati')}
                disabled={!!reviewBusy}
                className="h-11 w-full rounded-xl border border-stone-200 text-xs font-semibold text-stone-800 dark:text-stone-100 disabled:opacity-50"
              >
                {reviewBusy === 'gujarati' ? 'Sending…' : 'Gujarati campaign'}
              </button>
            </div>
            <button
              onClick={() => setShowReview(false)}
              disabled={!!reviewBusy}
              className="mt-3 h-9 w-full rounded-lg text-[11px] font-medium text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-100 disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </Modal>
      )}
      {showCards && (
        <JewelleryCardsModal
          invoiceId={invoice.id}
          onClose={() => setShowCards(false)}
          onSent={() => onRefresh?.()}
        />
      )}
      {showSplit && detail && (
        <InvoiceSplitModal
          invoice={detail}
          onClose={() => setShowSplit(false)}
          onSplit={() => {
            setShowSplit(false);
            setDetail(null);
            onRefresh?.();
          }}
        />
      )}
      {deleteChoice && (
        <Modal onClose={() => setDeleteChoice(null)} z={70} backdropClass="bg-black/50" className="p-4">
          <div className="w-full max-w-sm rounded-card bg-card p-5 shadow-card-lg" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-start gap-2">
              <Trash2 size={18} className="mt-0.5 shrink-0 text-destructive" />
              <div>
                <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  Delete {invoice.invoice_number || 'this bill'}?
                </h3>
                <p className="mt-1 text-[11px] leading-snug text-stone-500 dark:text-stone-400">
                  This bill was made from stock items. Choose what happens to the pieces.
                </p>
              </div>
            </div>

            <ul className="my-3 max-h-40 overflow-y-auto rounded-xl bg-stone-50 p-2.5 text-[11px] text-stone-600 dark:text-stone-300">
              {deleteChoice.items.map((it, i) => (
                <li key={`${it.barcode || it.item_id || i}`} className="flex justify-between gap-2 py-0.5">
                  <span className="truncate">{it.description || it.item_name || 'Item'}</span>
                  <span className="shrink-0 font-mono text-stone-500 dark:text-stone-400">tag {it.barcode || it.item_id}</span>
                </li>
              ))}
            </ul>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => confirmDelete(true)}
                disabled={busy}
                className="w-full rounded-xl bg-[hsl(var(--success))] px-3 py-3 text-left text-xs font-semibold text-white disabled:opacity-50"
              >
                Delete bill + put pieces back in stock
                <span className="mt-0.5 block text-[10px] font-normal text-white/80">
                  They become available to sell again.
                </span>
              </button>
              <button
                type="button"
                onClick={() => confirmDelete(false)}
                disabled={busy}
                className="w-full rounded-xl bg-destructive px-3 py-3 text-left text-xs font-semibold text-white disabled:opacity-50"
              >
                Delete bill + keep pieces sold
                <span className="mt-0.5 block text-[10px] font-normal text-white/80">
                  Use when the sale really happened and the goods did not come back.
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDeleteChoice(null)}
                disabled={busy}
                className="w-full rounded-xl border border-stone-200 px-3 py-2.5 text-xs font-semibold text-stone-600 dark:text-stone-300 disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Btn({icon:I,label,onClick,color='slate',loading}){
  const c={slate:'bg-stone-100 text-stone-600 dark:text-stone-300',green:'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]',emerald:'bg-[hsl(var(--success))] text-white shadow-sm',red:'bg-[hsl(var(--destructive)/0.08)] text-destructive',blue:'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]',amber:'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border border-[#D9C9A8] dark:border-[#4A3D2A]'};
  return <button onClick={e=>{e.stopPropagation();onClick?.()}} disabled={loading} className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-semibold transition-colors ${c[color]||c.slate} ${loading?'opacity-50':''}`}><I size={11}/>{label}</button>;
}
