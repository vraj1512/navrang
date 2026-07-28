import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import imageCompression from 'browser-image-compression';
import { get, put, del, postFormData, getApiFirmId, getApiFirmToken } from '../../utils/api';
import apiClient from '../../utils/api';
import { toast } from 'sonner';
import { Printer, Award, Link2, ChevronDown, Trash2, Lock, Share2, Clock, CircleCheck, XCircle, FileText, User, Plus, Pencil, CreditCard, Camera, Check, X, PlayCircle, Wallet, Receipt as ReceiptIcon, Download, Percent, RotateCcw, Images, ArrowLeftRight, QrCode } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSecondFirm } from '../../contexts/SecondFirmContext';
import ImagePickerModal from './ImagePickerModal';
import CashfreeCollectionSheet from './CashfreeCollectionSheet';
import { makingBillableWeight } from '../../utils/makingWeight';

const STATUS = {
  Draft: { bg: 'bg-slate-100', text: 'text-slate-600', icon: Clock },
  Estimate: { bg: 'bg-amber-100', text: 'text-amber-700', icon: Clock },
  Finalized: { bg: 'bg-emerald-50', text: 'text-emerald-700', icon: CircleCheck },
  Cancelled: { bg: 'bg-red-50', text: 'text-red-600', icon: XCircle },
};
const fmt = n => (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const CASHFREE_UI_ENABLED = process.env.REACT_APP_CASHFREE_ENABLED === 'true';

export default function InvoiceCard({ invoice, onRefresh, onUpdateInvoice }) {
  // Local patch — updates this card in place without a list re-fetch
  const patchLocal = (patch) => onUpdateInvoice?.(invoice.id, patch);
  const navigate = useNavigate();
  const { user, hasModuleAccess } = useAuth();
  const canEditFinalized = hasModuleAccess('billing.edit_finalized');
  const canDeleteFinalized = hasModuleAccess('billing.delete_finalized');
  const canManageEstimates = hasModuleAccess('billing.manage_estimates');
  const canFinalize = hasModuleAccess('billing.finalize');
  const { ie1Aware } = useSecondFirm();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState(null);
  const [editPay, setEditPay] = useState(false);
  const [draftPays, setDraftPays] = useState([]);
  const [editItems, setEditItems] = useState(false);
  const [draftItems, setDraftItems] = useState([]);
  const [editAdvance, setEditAdvance] = useState(false);
  const [advDraft, setAdvDraft] = useState({ amount: '', method: 'Cash', reference: '' });
  const [showEinvoice, setShowEinvoice] = useState(false);
  const [irnDraft, setIrnDraft] = useState({ irn: '', ack_no: '', ack_date: '', signed_qr: '' });
  const [einvoiceSaving, setEinvoiceSaving] = useState(false);
  const [editDiscount, setEditDiscount] = useState(false);
  const [discountDraft, setDiscountDraft] = useState({ extra: '' });
  const fileInputRefs = useRef({});
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerItemIdx, setPickerItemIdx] = useState(null);
  const [showCashfree, setShowCashfree] = useState(false);
  const PAY_MODES = ['Cash', 'UPI', 'Card', 'Net Banking', 'Wallet', 'Bank Transfer', 'Cheque', 'Old Gold Exchange'];
  const PURITIES = ['24K', '23K', '22K', '20K', '18K', '16K', '14K', '9K', 'Silver 92.5%', 'Silver 99.9%', 'Platinum'];

  const calcItemTotal = (item) => {
    const gross = parseFloat(item.gross_weight) || 0;
    const less = parseFloat(item.less_weight) || 0;
    const net = Math.max(0, gross - less);
    const rate = parseFloat(item.metal_rate) || 0;
    const goldValue = net * rate;
    const mcVal = parseFloat(item.making_charge_rate) || 0;
    let making = 0;
    if (item.making_charge_type === '/g') making = makingBillableWeight(net) * mcVal;
    else if (item.making_charge_type === '%') making = goldValue * mcVal / 100;
    else making = mcVal;
    const addons = parseFloat(item.addons_total) || 0;
    return { ...item, net_weight: parseFloat(net.toFixed(3)), gold_value: goldValue, making_charge_amount: making, total_price: goldValue + making + addons };
  };

  const openEditItems = () => {
    const items = (detail?.items || []).map(it => ({
      ...it,
      gross_weight: it.gross_weight || '',
      less_weight: it.less_weight || it.stone_weight || '',
      metal_rate: it.metal_rate || '',
      making_charge_type: it.making_charge_type || 'Fixed',
      making_charge_rate: it.making_charge_rate ?? '',
      addons_total: it.addons_total || 0,
    }));
    setDraftItems(items);
    setEditItems(true);
  };

  const saveItems = async () => {
    if (busy) return;
    const computed = draftItems.map(calcItemTotal);
    const newSubtotal = computed.reduce((sum, it) => sum + (it.total_price || 0), 0);
    const disc = detail?.discount_amount || invoice.discount_amount || 0;
    const adv = detail?.advance_amount || invoice.advance_amount || 0;
    const taxDetails = detail?.tax_details || {};
    const cgst = parseFloat(taxDetails.cgst_amount) || 0;
    const sgst = parseFloat(taxDetails.sgst_amount) || 0;
    const igst = parseFloat(taxDetails.igst_amount) || 0;
    const newGrandTotal = Math.max(0, newSubtotal - disc + cgst + sgst + igst);
    const newBalanceDue = Math.max(0, newGrandTotal - adv);
    setBusy(true);
    try {
      await put(`/invoices/${invoice.id}`, {
        items: computed,
        subtotal: newSubtotal,
        grand_total: newGrandTotal,
        balance_due: newBalanceDue,
      });
      toast.success('Invoice updated');
      setEditItems(false);
      setDetail(null);
      onRefresh?.();
    } catch (e) { toast.error(e?.response?.data?.detail || 'Failed to save'); }
    finally { setBusy(false); }
  };

  const updateDraftItem = (idx, field, value) => {
    setDraftItems(prev => prev.map((it, i) => i === idx ? { ...it, [field]: value } : it));
  };

  useEffect(() => {
    if (open && !detail) {
      get(`/invoices/${invoice.id}`).then(r => setDetail(r.data || r)).catch(err => { console.error('Failed to fetch invoice detail:', err); });
    }
  }, [open, invoice.id, detail]);
  const s = STATUS[invoice.status] || STATUS.Draft;
  const SI = s.icon;

  const finalize = async () => {
    if (!window.confirm('Finalize? Assigns permanent invoice number.')) return;
    setBusy(true);
    try {
      const idempKey = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString();
      await apiClient.put(`/invoices/${invoice.id}/finalize`, {}, { headers: { 'Idempotency-Key': idempKey } });
      toast.success('Finalized!'); onRefresh?.();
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
  const remove = async () => {
    if (busy) return;
    if (!window.confirm('Delete? Cannot undo.')) return;
    setBusy(true);
    try { await del(`/invoices/${invoice.id}`); toast.success('Deleted'); onRefresh?.(); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Failed'); }
    finally { setBusy(false); }
  };
  const openEditPay = () => {
    const pays = (detail?.payments || []).map(p => ({
      ...p,
      method: p.method || p.mode || 'Cash',
      reference_number: p.reference_number || p.reference || '',
      amount: p.amount || 0,
    }));
    setDraftPays(pays.length ? pays : [{ method: 'Cash', reference_number: '', amount: invoice.grand_total || 0 }]);
    setEditPay(true);
  };
  const savePays = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await put(`/invoices/${invoice.id}`, { payments: draftPays });
      toast.success('Payments updated');
      setEditPay(false);
      setDetail(null);
      onRefresh?.();
    } catch (e) { toast.error(e?.response?.data?.detail || 'Failed to update payments'); }
    finally { setBusy(false); }
  };
  const uploadItemImage = async (idx, file) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { toast.error('Image too large (max 10MB)'); return; }
    const toastId = toast.loading('Compressing image...');
    try {
      const compressed = await imageCompression(file, {
        maxSizeMB: 1, maxWidthOrHeight: 1920, useWebWorker: true, quality: 0.85, preserveExif: false,
      });
      toast.loading('Uploading invoice photo...', { id: toastId });
      const fd = new FormData();
      fd.append('file', new File([compressed], file.name, { type: file.type }));
      const res = await postFormData('/upload', fd);
      const url = res.url || res.filename;
      if (!url) throw new Error('No URL returned');
      const newItems = detail.items.map((it, i) => i === idx ? { ...it, item_image: url } : it);
      await put(`/invoices/${invoice.id}`, { items: newItems });
      setDetail(prev => ({ ...prev, items: newItems }));
      toast.success('Invoice photo saved', { id: toastId });
    } catch (e) {
      toast.error(e?.sanitizedMessage || e?.response?.data?.detail || 'Failed to upload photo', { id: toastId });
    }
  };

  // Gallery picker selection — mirrors uploadItemImage() but skips the upload step.
  const selectGalleryImage = async (url) => {
    if (pickerItemIdx === null || !detail?.items) return;
    const newItems = detail.items.map((it, i) => i === pickerItemIdx ? { ...it, item_image: url } : it);
    try {
      await put(`/invoices/${invoice.id}`, { items: newItems });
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

  return (
    <div className={`bg-white rounded-xl shadow-sm overflow-hidden border ${(invoice.balance_due || 0) > 0.5 && invoice.payment_due_date && new Date(invoice.payment_due_date) < new Date() ? 'border-red-300 ring-1 ring-red-200' : 'border-slate-100'}`}>
      <div className="p-3.5 cursor-pointer" onClick={() => setOpen(!open)}>
        <div className="flex justify-between items-start">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-0.5">
              <span className="text-sm font-bold text-slate-900 truncate">{invoice.invoice_number || 'DRAFT'}</span>
              <span className={`text-[9px] font-semibold px-2 py-0.5 rounded-full flex items-center gap-1 ${s.bg} ${s.text}`}><SI size={9} />{invoice.status}</span>
              {invoice.customer_gstin && (
                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${invoice.irn ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'}`} title={invoice.irn ? `IRN: ${invoice.irn}` : `GSTIN: ${invoice.customer_gstin}`}>
                  {invoice.irn ? '✓ E-INV' : 'B2B'}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 truncate">
              {invoice.customer_gstin && invoice.customer_business_name
                ? <><span className="font-semibold text-blue-700">{invoice.customer_business_name}</span>{invoice.customer_name && invoice.customer_name !== invoice.customer_business_name && <span className="text-slate-400"> · {invoice.customer_name}</span>}</>
                : invoice.customer_name}
            </p>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-[10px] text-slate-400">{new Date(invoice.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})} · {invoice.items_count || 0} item{(invoice.items_count || 0)!==1?'s':''}</span>
              {invoice.connected_bills?.length > 0 && <span className="text-[9px] px-1.5 py-0.5 bg-blue-50 text-blue-600 rounded flex items-center gap-0.5 font-semibold"><Link2 size={8}/>{invoice.connected_bills.length} linked</span>}
            </div>
          </div>
          <div className="text-right ml-3">
            <span className={`text-base font-bold ${invoice.status==='Finalized'?'text-emerald-600':'text-slate-800'}`}>₹{fmt(invoice.grand_total)}</span>
            {invoice.advance_amount > 0 && <p className="text-[10px] text-amber-600 font-medium">Adv: ₹{fmt(invoice.advance_amount)}</p>}
            {(invoice.balance_due || 0) > 0.5 && (() => {
              const overdue = invoice.payment_due_date && new Date(invoice.payment_due_date) < new Date();
              return (
                <p className={`text-[10px] font-bold ${overdue ? 'text-red-600' : 'text-amber-600'}`}>
                  {overdue ? '⚠️ ' : ''}Due: ₹{fmt(invoice.balance_due)}
                  {invoice.payment_due_date && <span className="ml-1 font-normal opacity-80">({new Date(invoice.payment_due_date).toLocaleDateString('en-IN',{day:'numeric',month:'short'})})</span>}
                </p>
              );
            })()}
            <ChevronDown size={14} className={`text-slate-400 ml-auto mt-1 transition-transform ${open?'rotate-180':''}`}/>
          </div>
        </div>
      </div>
      {open && (
        <div className="px-3.5 pb-3 border-t border-slate-100 pt-2.5">
          <div className="flex flex-wrap gap-1.5">
            {invoice.status==='Finalized' && <>
              <Btn icon={Printer} label="Print" onClick={()=>{const fid=getApiFirmId(),ftok=getApiFirmToken(),q=fid==='IE1'?`?firm_id=IE1&firm_token=${ftok}`:'';window.open(`${process.env.REACT_APP_BACKEND_URL}/api/invoices/${invoice.id}/html${q}`,'_blank');}}/>
              <Btn icon={Share2} label="Share" onClick={share} color="green"/>
              <Btn icon={Award} label="Cert" onClick={()=>{const fid=getApiFirmId(),ftok=getApiFirmToken(),q=fid==='IE1'?`?firm_id=IE1&firm_token=${ftok}`:'';window.open(`${process.env.REACT_APP_BACKEND_URL}/api/invoices/${invoice.id}/certificate/0${q}`,'_blank');}}/>
              {canEditFinalized && <Btn icon={CreditCard} label="Edit Pay" onClick={openEditPay} color="blue"/>}
              {CASHFREE_UI_ENABLED && (invoice.firm_id || 'NJ') === 'NJ' && ((canFinalize && (invoice.balance_due || 0) > 0.5) || invoice.cashfree_review_required || (invoice.payments || []).some((p) => p.source === 'cashfree')) && <Btn icon={QrCode} label={invoice.cashfree_review_required ? 'CF Review' : 'Cashfree'} onClick={() => setShowCashfree(true)} color="amber"/>}
              {invoice.customer_gstin && user?.role === 'admin' && (
                <Btn icon={ReceiptIcon}
                  label={invoice.irn ? `IRN ${invoice.irn.substring(0,6)}…` : 'E-Invoice'}
                  color={invoice.e_invoice_status === 'Generated' ? 'green' : invoice.e_invoice_status === 'Cancelled' ? 'red' : 'blue'}
                  onClick={() => {
                    setShowEinvoice(true);
                    setIrnDraft({
                      irn: invoice.irn || '',
                      ack_no: invoice.ack_no || '',
                      ack_date: invoice.ack_date || '',
                      signed_qr: invoice.e_invoice_signed_qr || '',
                    });
                  }} />
              )}
              {canEditFinalized && (
                <Btn icon={Wallet} label="Edit Advance" color="amber" onClick={() => {
                  setEditAdvance(true);
                  setAdvDraft({
                    amount: String(detail?.advance_amount || invoice.advance_amount || 0),
                    method: detail?.advance_payment_method || invoice.advance_payment_method || 'Cash',
                    reference: detail?.advance_reference || invoice.advance_reference || '',
                  });
                }}/>
              )}
              {canEditFinalized && (invoice.balance_due || 0) > 0.5 && (
                <Btn icon={Percent} label="Discount" color="red" onClick={() => {
                  setEditDiscount(true);
                  setDiscountDraft({ extra: '' });
                }}/>
              )}
              {canEditFinalized && <Btn icon={Pencil} label="Edit Items" onClick={openEditItems} color="blue"/>}
              {canEditFinalized && <Btn icon={Pencil} label="Date" onClick={() => {
                const newDate = prompt('Enter new date (YYYY-MM-DD):', (invoice.created_at || '').slice(0, 10));
                if (newDate && /^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
                  const newIso = newDate + 'T00:00:00+05:30';
                  put(`/invoices/${invoice.id}`, { created_at: newIso })
                    .then(() => { toast.success('Date updated'); patchLocal({ created_at: newIso }); })
                    .catch(() => toast.error('Failed to update'));
                }
              }} />}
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
              {canDeleteFinalized && <Btn icon={Trash2} label="Delete" onClick={remove} color="red"/>}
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
            {invoice.discount_amount>0 && <span className="text-red-500">Disc: -₹{fmt(invoice.discount_amount)}</span>}
            {invoice.advance_amount>0 && <span className="text-amber-600">Adv: -₹{fmt(invoice.advance_amount)}</span>}
          </div>}
          {editDiscount && (() => {
            const balanceDue = parseFloat(invoice.balance_due) || 0;
            const currentDiscount = parseFloat(invoice.discount_amount) || 0;
            const grandTotal = parseFloat(invoice.grand_total) || 0;
            const extra = parseFloat(discountDraft.extra) || 0;
            const newDiscount = currentDiscount + extra;
            const newGrandTotal = Math.max(0, grandTotal - extra);
            const newBalance = Math.max(0, balanceDue - extra);
            const saveDiscount = async (extraAmt) => {
              const e = parseFloat(extraAmt) || 0;
              if (e <= 0) { toast.error('Enter discount amount > 0'); return; }
              if (e > balanceDue + 0.5) {
                if (!window.confirm(`Discount ₹${e} is more than balance due ₹${balanceDue.toFixed(2)}. The customer will overpay. Continue?`)) return;
              }
              try {
                await put(`/invoices/${invoice.id}`, {
                  discount_amount: currentDiscount + e,
                  grand_total: Math.max(0, grandTotal - e),
                });
                toast.success(`Added ₹${e} discount — invoice ${(balanceDue - e <= 0.5) ? 'fully paid ✓' : 'updated'}`);
                setEditDiscount(false);
                setDetail(null);
                onRefresh?.();
              } catch (err) { toast.error(err?.sanitizedMessage || 'Failed to save'); }
            };
            return (
              <div className="mt-2 pt-2 border-t border-red-200 bg-red-50/40 -mx-3.5 px-3.5 py-2.5">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-bold text-red-700 uppercase tracking-wider">Add Discount — write off remaining balance</span>
                  <button onClick={() => setEditDiscount(false)} className="flex items-center gap-1 text-[10px] font-semibold px-2 py-1 bg-slate-100 text-slate-600 rounded-lg"><X size={10}/> Cancel</button>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[10px] mb-2">
                  <div className="bg-white rounded p-1.5 border border-slate-200"><div className="text-slate-400 uppercase text-[9px]">Current Discount</div><div className="font-bold text-slate-700">₹{fmt(currentDiscount)}</div></div>
                  <div className="bg-white rounded p-1.5 border border-slate-200"><div className="text-slate-400 uppercase text-[9px]">Grand Total</div><div className="font-bold text-slate-700">₹{fmt(grandTotal)}</div></div>
                  <div className="bg-amber-50 rounded p-1.5 border border-amber-200"><div className="text-amber-600 uppercase text-[9px]">Balance Due</div><div className="font-bold text-amber-700">₹{fmt(balanceDue)}</div></div>
                </div>
                <button
                  onClick={() => saveDiscount(balanceDue)}
                  className="w-full mb-2 flex items-center justify-center gap-1.5 bg-emerald-600 text-white text-[11px] font-bold px-3 py-2 rounded-lg hover:bg-emerald-700"
                >
                  <Check size={12}/> Write off entire balance (₹{fmt(balanceDue)}) — mark as fully paid
                </button>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-slate-500">Or custom:</span>
                  <input type="number" value={discountDraft.extra} onChange={e => setDiscountDraft({ extra: e.target.value })}
                    placeholder="₹ amount" autoFocus
                    className="flex-1 border border-red-300 rounded-lg px-2 py-1.5 text-[11px] font-semibold focus:outline-none focus:border-red-500 bg-white" />
                  <button onClick={() => saveDiscount(discountDraft.extra)} disabled={!discountDraft.extra || parseFloat(discountDraft.extra) <= 0}
                    className="flex items-center gap-1 bg-red-600 text-white text-[11px] font-semibold px-3 py-1.5 rounded-lg disabled:opacity-50"><Check size={11}/> Apply</button>
                </div>
                {extra > 0 && (
                  <div className="mt-2 text-[9px] text-slate-600 bg-white border border-slate-200 rounded-lg p-2">
                    After save: Discount ₹{fmt(currentDiscount)} → <strong className="text-red-600">₹{fmt(newDiscount)}</strong> ·
                    Grand total ₹{fmt(grandTotal)} → <strong>₹{fmt(newGrandTotal)}</strong> ·
                    Due <strong className={newBalance < 0.5 ? 'text-emerald-600' : 'text-amber-600'}>₹{fmt(newBalance)}</strong>
                    {newBalance < 0.5 && ' ✓ Fully paid'}
                  </div>
                )}
              </div>
            );
          })()}
          {editAdvance && (
            <div className="mt-2 pt-2 border-t border-amber-200 bg-amber-50/40 -mx-3.5 px-3.5 py-2.5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">Edit Advance — fixes broken historical advance</span>
                <div className="flex gap-1">
                  <button onClick={async () => {
                    const amount = parseFloat(advDraft.amount) || 0;
                    if (amount < 0) { toast.error('Amount cannot be negative'); return; }
                    try {
                      await put(`/invoices/${invoice.id}`, {
                        advance_amount: amount,
                        advance_payment_method: amount > 0 ? advDraft.method : null,
                        advance_reference: amount > 0 && advDraft.reference.trim() ? advDraft.reference.trim() : null,
                      });
                      toast.success('Advance updated · balance recalculated');
                      setEditAdvance(false);
                      setDetail(null); // force refetch
                      onRefresh?.();
                    } catch (e) { toast.error(e?.sanitizedMessage || 'Failed to save'); }
                  }} className="flex items-center gap-1 text-[10px] font-semibold px-2 py-1 bg-amber-600 text-white rounded-lg"><Check size={10}/> Save</button>
                  <button onClick={() => setEditAdvance(false)} className="flex items-center gap-1 text-[10px] font-semibold px-2 py-1 bg-slate-100 text-slate-600 rounded-lg"><X size={10}/> Cancel</button>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <label className="text-[9px] text-slate-500 uppercase">Advance Amount ₹</label>
                  <input type="number" value={advDraft.amount} onChange={e => setAdvDraft(p => ({ ...p, amount: e.target.value }))}
                    className="w-full border border-amber-300 rounded-lg px-2 py-1.5 text-[11px] font-semibold focus:outline-none focus:border-amber-500 bg-white" />
                </div>
                <div>
                  <label className="text-[9px] text-slate-500 uppercase">Mode</label>
                  <select value={advDraft.method} onChange={e => setAdvDraft(p => ({ ...p, method: e.target.value }))}
                    className="w-full border border-amber-300 rounded-lg px-2 py-1.5 text-[11px] bg-white focus:outline-none focus:border-amber-500">
                    {['Cash','UPI','Card','Bank Transfer','Cheque'].map(m => <option key={m}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[9px] text-slate-500 uppercase">Ref / UTR</label>
                  <input value={advDraft.reference} onChange={e => setAdvDraft(p => ({ ...p, reference: e.target.value }))}
                    placeholder={advDraft.method === 'Cash' ? 'Receipt' : 'UTR'}
                    className="w-full border border-amber-300 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none focus:border-amber-500 bg-white" />
                </div>
              </div>
              <p className="text-[9px] text-amber-700 mt-1.5">
                Saving will recalculate balance_due. Current: Total ₹{fmt(invoice.grand_total)} − Paid ₹{fmt((detail?.payments || invoice.payments || []).reduce((s, p) => s + (p.amount || 0), 0))} − Advance ₹{fmt(parseFloat(advDraft.amount) || 0)} = Due ₹{fmt(Math.max(0, (invoice.grand_total || 0) - (detail?.payments || invoice.payments || []).reduce((s, p) => s + (p.amount || 0), 0) - (parseFloat(advDraft.amount) || 0)))}
              </p>
            </div>
          )}
          {editPay && (
            <div className="mt-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Edit Payments</span>
                <div className="flex gap-1">
                  <button onClick={savePays} className="flex items-center gap-1 text-[10px] font-semibold px-2 py-1 bg-emerald-600 text-white rounded-lg"><Check size={10}/> Save</button>
                  <button onClick={() => setEditPay(false)} className="flex items-center gap-1 text-[10px] font-semibold px-2 py-1 bg-slate-100 text-slate-600 rounded-lg"><X size={10}/> Cancel</button>
                </div>
              </div>
              {draftPays.map((p, i) => (
                <div key={i} className="mb-2 p-2 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="flex gap-1.5 items-center mb-1">
                    <select value={p.method} disabled={p.source === 'cashfree' && p.verified} onChange={e => setDraftPays(prev => prev.map((x, j) => j === i ? { ...x, method: e.target.value } : x))}
                      className="border border-slate-200 rounded-lg px-2 py-1.5 text-[10px] bg-white focus:outline-none min-w-[90px] disabled:bg-[#F7F4EF]">
                      {PAY_MODES.map(m => <option key={m}>{m}</option>)}
                    </select>
                    <input value={p.reference_number} disabled={p.source === 'cashfree' && p.verified} onChange={e => setDraftPays(prev => prev.map((x, j) => j === i ? { ...x, reference_number: e.target.value } : x))}
                      placeholder="Ref / UTR / TxnID" className="flex-1 border border-slate-200 rounded-lg px-2 py-1.5 text-[10px] focus:outline-none disabled:bg-[#F7F4EF]" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[9px] text-slate-400">Amount ₹</span>
                    <input type="number" value={p.amount} disabled={p.source === 'cashfree' && p.verified} onChange={e => setDraftPays(prev => prev.map((x, j) => j === i ? { ...x, amount: parseFloat(e.target.value) || 0 } : x))}
                      className="w-28 border border-slate-200 rounded-lg px-2 py-1 text-[10px] font-semibold focus:outline-none focus:border-blue-400 disabled:bg-[#F7F4EF]" />
                    {p.source === 'cashfree' && p.verified && <span className="ml-auto rounded bg-[#E9D9B4] px-1.5 py-1 text-[8px] font-bold text-[#5C0E1B]">CASHFREE VERIFIED</span>}
                    {draftPays.length > 1 && !(p.source === 'cashfree' && p.verified) && (
                      <button onClick={() => setDraftPays(prev => prev.filter((_, j) => j !== i))}
                        className="ml-auto text-[9px] text-red-500 hover:text-red-700"><X size={10}/></button>
                    )}
                  </div>
                </div>
              ))}
              <button onClick={() => setDraftPays(prev => [...prev, { method: 'Cash', reference_number: '', amount: 0 }])}
                className="text-[10px] text-blue-600 hover:text-blue-800 font-medium flex items-center gap-1 mt-1">
                <Plus size={10}/> Add payment row
              </button>
              {(() => {
                const paidTotal = draftPays.reduce((s, p) => s + (p.amount || 0), 0);
                const invoiceTotal = detail?.grand_total || invoice.grand_total || 0;
                const advanceUsed = detail?.advance_amount || invoice.advance_amount || 0;
                const diff = invoiceTotal - paidTotal - advanceUsed;
                return (
                  <div className={`mt-1.5 text-[9px] font-semibold ${Math.abs(diff) < 1 ? 'text-emerald-600' : 'text-amber-600'}`}>
                    Paid: ₹{fmt(paidTotal)}{advanceUsed > 0 && ` + Advance: ₹${fmt(advanceUsed)}`} / Total: ₹{fmt(invoiceTotal)}
                    {Math.abs(diff) >= 1 && <span className="ml-1">({diff > 0 ? `₹${fmt(diff)} still due` : `₹${fmt(-diff)} overpaid`})</span>}
                    {Math.abs(diff) < 1 && <span className="ml-1">✓ Fully paid</span>}
                  </div>
                );
              })()}
            </div>
          )}
          {editItems && (
            <div className="mt-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Edit Items</span>
                <div className="flex gap-1">
                  <button onClick={saveItems} className="flex items-center gap-1 text-[10px] font-semibold px-2 py-1 bg-emerald-600 text-white rounded-lg"><Check size={10}/> Save</button>
                  <button onClick={() => setEditItems(false)} className="flex items-center gap-1 text-[10px] font-semibold px-2 py-1 bg-slate-100 text-slate-600 rounded-lg"><X size={10}/> Cancel</button>
                </div>
              </div>
              {draftItems.map((item, idx) => {
                const net = Math.max(0, (parseFloat(item.gross_weight) || 0) - (parseFloat(item.less_weight) || 0));
                const goldVal = net * (parseFloat(item.metal_rate) || 0);
                return (
                  <div key={idx} className="mb-3 p-2 bg-slate-50 rounded-lg border border-slate-200">
                    <div className="text-[10px] font-semibold text-slate-600 mb-1.5 truncate">{idx + 1}. {item.description}</div>
                    <input value={item.description} onChange={e => updateDraftItem(idx, 'description', e.target.value)}
                      placeholder="Item name" className="w-full border border-slate-200 rounded px-2 py-1 text-[10px] mb-1.5 focus:outline-none focus:border-blue-400" />
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <div className="text-[9px] text-slate-400 mb-0.5">Purity</div>
                        <select value={item.purity} onChange={e => updateDraftItem(idx, 'purity', e.target.value)}
                          className="w-full border border-slate-200 rounded px-2 py-1 text-[10px] bg-white focus:outline-none focus:border-blue-400">
                          {PURITIES.map(p => <option key={p}>{p}</option>)}
                        </select>
                      </div>
                      <div>
                        <div className="text-[9px] text-slate-400 mb-0.5">Rate/gram (₹)</div>
                        <input type="number" value={item.metal_rate} onChange={e => updateDraftItem(idx, 'metal_rate', e.target.value)}
                          placeholder="e.g. 5900" className="w-full border border-slate-200 rounded px-2 py-1 text-[10px] focus:outline-none focus:border-blue-400" />
                      </div>
                      <div>
                        <div className="text-[9px] text-slate-400 mb-0.5">Gross Wt (g)</div>
                        <input type="number" step="0.001" value={item.gross_weight} onChange={e => updateDraftItem(idx, 'gross_weight', e.target.value)}
                          className="w-full border border-slate-200 rounded px-2 py-1 text-[10px] focus:outline-none focus:border-blue-400" />
                      </div>
                      <div>
                        <div className="text-[9px] text-slate-400 mb-0.5">Stone Wt (g)</div>
                        <input type="number" step="0.001" value={item.less_weight} onChange={e => updateDraftItem(idx, 'less_weight', e.target.value)}
                          className="w-full border border-slate-200 rounded px-2 py-1 text-[10px] focus:outline-none focus:border-blue-400" />
                      </div>
                      <div>
                        <div className="text-[9px] text-slate-400 mb-0.5">Making Type</div>
                        <select value={item.making_charge_type || 'Fixed'} onChange={e => updateDraftItem(idx, 'making_charge_type', e.target.value)}
                          className="w-full border border-slate-200 rounded px-2 py-1 text-[10px] bg-white focus:outline-none focus:border-blue-400">
                          <option value="Fixed">Fixed (₹)</option>
                          <option value="/g">Per Gram (₹/g)</option>
                          <option value="%">% of Gold Value</option>
                        </select>
                      </div>
                      <div>
                        <div className="text-[9px] text-slate-400 mb-0.5">
                          Making Value
                          {item.making_charge_type === '/g' && ' (₹/g)'}
                          {item.making_charge_type === '%' && ' (%)'}
                          {(!item.making_charge_type || item.making_charge_type === 'Fixed') && ' (₹)'}
                        </div>
                        <input type="number" value={item.making_charge_rate} onChange={e => updateDraftItem(idx, 'making_charge_rate', e.target.value)}
                          placeholder="0" className="w-full border border-slate-200 rounded px-2 py-1 text-[10px] focus:outline-none focus:border-blue-400" />
                      </div>
                      <div className="flex items-end pb-1">
                        <span className="text-[10px] text-slate-500">Net: <strong>{net.toFixed(3)}g</strong> · Gold: <strong>₹{fmt(goldVal)}</strong></span>
                      </div>
                    </div>
                  </div>
                );
              })}
              <p className="text-[9px] text-amber-600 mt-1">⚠ Invoice total will be recalculated. Discount & advance deducted automatically.</p>
            </div>
          )}
          {!editItems && detail?.items?.length > 0 && (
            <div className="mt-2 pt-2 border-t border-slate-100">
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
                  <div key={idx} className={`flex items-start gap-2 py-1.5 text-[10px] ${showHuidWarn ? 'bg-orange-50 -mx-1 px-1 rounded' : ''}`}>
                    <label className="cursor-pointer flex-shrink-0 mt-0.5" title="Add/change photo">
                      {item.item_image
                        ? <img src={`${process.env.REACT_APP_BACKEND_URL}${item.item_image}`} alt="" className="w-9 h-9 rounded-lg object-cover border border-slate-200" />
                        : <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center border border-dashed border-slate-300 hover:bg-slate-200 transition-colors"><Camera size={12} className="text-slate-400"/></div>
                      }
                      <input type="file" accept="image/*" className="hidden"
                        ref={el => fileInputRefs.current[idx] = el}
                        onChange={e => { uploadItemImage(idx, e.target.files?.[0]); e.target.value = ''; }} />
                    </label>
                    <button
                      type="button"
                      onClick={() => { setPickerItemIdx(idx); setPickerOpen(true); }}
                      className="p-1 text-amber-600 hover:bg-amber-50 rounded flex-shrink-0 mt-0.5"
                      title="Browse gallery"
                    >
                      <Images size={12} />
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-slate-700 font-medium">{item.description}</span>
                        <span className="text-slate-400">{item.purity} · {item.net_weight}g</span>
                        {item.huid && <span className="text-slate-500 font-mono px-1.5 py-0.5 bg-slate-100 rounded">{item.huid}</span>}
                        {item.huid_exempt && <span className="text-emerald-700 font-semibold px-1.5 py-0.5 bg-emerald-50 border border-emerald-200 rounded text-[9px]">BIS EXEMPT</span>}
                        {showHuidWarn && <span className="text-orange-600 font-semibold text-[9px]">⚠ HUID missing</span>}
                      </div>
                      {canEditHuid && (
                        <div className="flex items-center gap-1.5 mt-1">
                          <button onClick={editHuid} className="text-[9px] font-semibold px-2 py-0.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded border border-blue-200">
                            {item.huid ? 'Edit HUID' : 'Add HUID'}
                          </button>
                          <button onClick={() => updateItemField('huid_exempt', !item.huid_exempt)}
                            className={`text-[9px] font-semibold px-2 py-0.5 rounded border ${
                              item.huid_exempt
                                ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border-emerald-300'
                                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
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
          {invoice.connected_bills?.length > 0 && (
            <div className="mt-2 pt-2 border-t border-slate-100">
              <div className="flex items-center gap-1.5 flex-wrap">
                <Link2 size={10} className="text-blue-500" />
                <span className="text-[10px] font-semibold text-blue-600">Linked:</span>
                {invoice.connected_bills.map((billId, idx) => (
                  <span key={idx} className="text-[10px] px-1.5 py-0.5 bg-blue-50 text-blue-600 rounded font-mono">{billId.slice(0, 8)}</span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {showEinvoice && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/40 backdrop-blur-sm p-3" onClick={() => setShowEinvoice(false)}>
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="sticky top-0 bg-white border-b border-slate-100 px-5 py-3 flex items-center justify-between">
              <div>
                <div className="font-bold text-slate-900 flex items-center gap-2"><ReceiptIcon size={16} className="text-blue-600" /> E-Invoice (NIC IRP)</div>
                <div className="text-xs text-slate-500">{invoice.invoice_number} · GSTIN: {invoice.customer_gstin}</div>
              </div>
              <button onClick={() => setShowEinvoice(false)}><X size={18} className="text-slate-400" /></button>
            </div>

            <div className="p-5 space-y-4">
              {/* Status badge */}
              <div className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 ${
                invoice.e_invoice_status === 'Generated' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                invoice.e_invoice_status === 'Cancelled' ? 'bg-red-50 text-red-700 border border-red-200' :
                invoice.e_invoice_status === 'Pending' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                'bg-slate-50 text-slate-600 border border-slate-200'
              }`}>
                Status: {invoice.e_invoice_status || 'Not Generated'}
                {invoice.ack_no && <span className="ml-auto opacity-70">Ack: {invoice.ack_no}</span>}
              </div>

              {/* Step 1 — Download JSON */}
              <div className="border border-slate-200 rounded-xl p-3">
                <div className="text-xs font-bold text-slate-700 mb-2">STEP 1 · Download IRP-format JSON</div>
                <p className="text-[11px] text-slate-500 mb-2">A Schema 1.1 JSON file will be generated with all buyer/seller/item details for upload to einvoice1.gst.gov.in</p>
                <a
                  href={`${process.env.REACT_APP_BACKEND_URL}/api/einvoice/invoices/${invoice.id}/json?download=true`}
                  className="inline-flex items-center gap-1.5 bg-blue-600 text-white text-xs font-semibold px-3 py-1.5 rounded-lg hover:bg-blue-700"
                >
                  <Download size={12} /> Download JSON
                </a>
              </div>

              {/* Step 2 — Upload to IRP */}
              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/50">
                <div className="text-xs font-bold text-slate-700 mb-2">STEP 2 · Upload to IRP</div>
                <ol className="text-[11px] text-slate-600 space-y-1 list-decimal pl-4">
                  <li>Login at <a href="https://einvoice1.gst.gov.in" target="_blank" rel="noreferrer" className="text-blue-600 underline">einvoice1.gst.gov.in</a></li>
                  <li>Go to <strong>E-Invoice → Bulk Upload</strong></li>
                  <li>Upload the JSON file you just downloaded</li>
                  <li>IRP will return: <strong>IRN</strong>, <strong>Ack No</strong>, <strong>Ack Date</strong> and <strong>Signed QR</strong></li>
                  <li>Paste those values below ↓</li>
                </ol>
              </div>

              {/* Step 3 — Paste IRN response */}
              <div className="border border-slate-200 rounded-xl p-3">
                <div className="text-xs font-bold text-slate-700 mb-3">STEP 3 · Paste IRP response</div>
                <div className="space-y-2">
                  <div>
                    <label className="text-[10px] font-medium text-slate-500 uppercase">IRN (64 chars)</label>
                    <input value={irnDraft.irn} onChange={e => setIrnDraft({ ...irnDraft, irn: e.target.value.trim() })}
                      placeholder="64-character hash from IRP" maxLength={64}
                      className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] font-mono focus:outline-none focus:border-blue-400" />
                    <div className="text-[9px] text-slate-400 mt-0.5">{irnDraft.irn.length}/64</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] font-medium text-slate-500 uppercase">Ack No</label>
                      <input value={irnDraft.ack_no} onChange={e => setIrnDraft({ ...irnDraft, ack_no: e.target.value.trim() })}
                        placeholder="Acknowledgement number"
                        className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none focus:border-blue-400" />
                    </div>
                    <div>
                      <label className="text-[10px] font-medium text-slate-500 uppercase">Ack Date</label>
                      <input value={irnDraft.ack_date} onChange={e => setIrnDraft({ ...irnDraft, ack_date: e.target.value.trim() })}
                        placeholder="DD/MM/YYYY HH:MM:SS"
                        className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none focus:border-blue-400" />
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-medium text-slate-500 uppercase">Signed QR (optional)</label>
                    <textarea value={irnDraft.signed_qr} onChange={e => setIrnDraft({ ...irnDraft, signed_qr: e.target.value.trim() })}
                      placeholder="Base64-encoded signed QR data from IRP" rows={3}
                      className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-[10px] font-mono focus:outline-none focus:border-blue-400" />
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
                  className="w-full mt-3 bg-emerald-600 text-white py-2 rounded-lg font-semibold text-xs disabled:opacity-50 flex items-center justify-center gap-1"
                >
                  <Check size={12} /> {einvoiceSaving ? 'Saving...' : 'Save IRN to Invoice'}
                </button>
              </div>

              {invoice.irn && (
                <div className="text-[10px] text-slate-500 border-t border-slate-100 pt-3">
                  <div>Saved IRN: <span className="font-mono break-all">{invoice.irn}</span></div>
                  {invoice.e_invoice_generated_at && <div>Generated: {new Date(invoice.e_invoice_generated_at).toLocaleString('en-IN')}</div>}
                </div>
              )}
            </div>
          </div>
        </div>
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
    </div>
  );
}

function Btn({icon:I,label,onClick,color='slate',loading}){
  const c={slate:'bg-slate-100 text-slate-600',green:'bg-emerald-50 text-emerald-700',emerald:'bg-gradient-to-r from-emerald-600 to-emerald-500 text-white shadow-sm',red:'bg-red-50 text-red-600',blue:'bg-blue-50 text-blue-700',amber:'bg-amber-50 text-amber-700 border border-amber-200'};
  return <button onClick={e=>{e.stopPropagation();onClick?.()}} disabled={loading} className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-semibold transition-all ${c[color]||c.slate} ${loading?'opacity-50':''}`}><I size={11}/>{label}</button>;
}
