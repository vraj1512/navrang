import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Plus, RefreshCw, Wallet, CheckCircle, ArrowDownCircle, Receipt, Search, X, Download, Share2 } from 'lucide-react';
import { get, post, put, del, getApiFirmId, getApiFirmToken } from '../utils/api';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { useAuth } from '../contexts/AuthContext';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import BillingPipeline from '../components/billing/BillingPipeline';
import { generateVoucherImage, shareToWhatsAppWithImage } from '../utils/voucherGenerator';

const fmt = n => `₹${(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const STATUS_TABS = ['Active', 'Used', 'All'];
const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque'];
const newIdempotencyKey = prefix => (
  globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`
);
const todayLocal = () => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60 * 1000;
  return new Date(now.getTime() - offset).toISOString().split('T')[0];
};
const emptyAdvanceForm = () => ({
  customer_name: '', customer_id: '', customer_phone: '', amount: '',
  payment_date: todayLocal(), payment_method: 'Cash', reference_number: '', notes: '',
});
const remainingForAdvance = advance => {
  if (advance?.remaining_amount != null) return Number(advance.remaining_amount) || 0;
  return Math.max(0, (Number(advance?.amount) || 0) - (Number(advance?.used_amount) || 0));
};

export default function AdvanceMoney() {
  const navigate = useNavigate();
  const { currentFirmId } = useSecondFirm();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [advances, setAdvances] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState(0);
  const [showAddModal, setShowAddModal] = useState(false);
  const [search, setSearch] = useState('');

  // Add form state
  const [form, setForm] = useState(emptyAdvanceForm);
  const [customerResults, setCustomerResults] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const createAdvanceKeyRef = useRef(null);
  const [generatedReceipt, setGeneratedReceipt] = useState(null);
  const [receiptData, setReceiptData] = useState(null);

  // Add money (top-up) state
  const [showTopUpModal, setShowTopUpModal] = useState(false);
  const [topUpTarget, setTopUpTarget] = useState(null);
  const [topUpForm, setTopUpForm] = useState({ amount: '', payment_date: todayLocal(), payment_method: 'Cash', reference_number: '', notes: '' });
  const [topUpSubmitting, setTopUpSubmitting] = useState(false);
  const topUpKeyRef = useRef(null);

  // Use Advance modal state
  const [showUseModal, setShowUseModal] = useState(false);
  const [useTarget, setUseTarget] = useState(null);
  const [useInvoiceQ, setUseInvoiceQ] = useState('');
  const [useInvoiceResults, setUseInvoiceResults] = useState([]);
  const [useSelectedInvoice, setUseSelectedInvoice] = useState(null);
  const [useAmount, setUseAmount] = useState('');
  const [useSubmitting, setUseSubmitting] = useState(false);
  const useAdvanceKeyRef = useRef(null);

  const statusFilter = activeTab === 0 ? 'Active' : activeTab === 1 ? 'Used' : '';
  const reqIdRef = useRef(0);

  const fetchAdvances = useCallback(async () => {
    const myReqId = ++reqIdRef.current;
    try {
      setLoading(true);
      let url = '/advances';
      if (statusFilter) url += `?status=${statusFilter}`;
      const res = await get(url);
      const data = res.data || res;
      if (myReqId !== reqIdRef.current) return;
      // Handle paginated response { items, total, page, page_size } or legacy flat array
      setAdvances(Array.isArray(data) ? data : (data.items || []));
    } catch (err) {
      if (myReqId !== reqIdRef.current) return;
      toast.error('Failed to load advances');
    } finally {
      if (myReqId === reqIdRef.current) setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => { fetchAdvances(); }, [fetchAdvances]);

  // Customer search for add form
  const searchCustomers = async (q) => {
    if (q.length < 2) { setCustomerResults([]); return; }
    try {
      const res = await get(`/billing/customer-search?q=${encodeURIComponent(q)}`);
      setCustomerResults(res.data || res || []);
    } catch { setCustomerResults([]); }
  };

  const handleSubmit = async () => {
    if (!form.customer_name.trim()) return toast.error('Customer name required');
    if (!form.payment_date) return toast.error('Payment date required');
    if (!form.amount || parseFloat(form.amount) <= 0) return toast.error('Amount must be > 0');

    if (!createAdvanceKeyRef.current) {
      createAdvanceKeyRef.current = newIdempotencyKey('advance-create');
    }
    setSubmitting(true);
    try {
      const response = await post('/advances', {
        // customer_id empty => backend resolves-or-creates a walk-in customer
        // from the name + optional phone (new-customer support)
        customer_id: form.customer_id || undefined,
        customer_name: form.customer_name.trim(),
        customer_phone: form.customer_phone.trim() || undefined,
        amount: parseFloat(form.amount),
        payment_date: form.payment_date,
        payment_method: form.payment_method,
        reference_number: form.reference_number || undefined,
        notes: form.notes || undefined,
        firm_id: currentFirmId,
        idempotency_key: createAdvanceKeyRef.current,
      });
      const savedAdvance = response?.data || response;
      const voucherInfo = {
        customerName: form.customer_name.trim(),
        amountReceived: parseFloat(form.amount),
        date: form.payment_date,
        receiptNo: `ADV-${String(savedAdvance?.id || Date.now()).slice(0, 8).toUpperCase()}`,
        paymentMethod: form.payment_method,
        customerPhone: form.customer_phone,
        remainingBalance: parseFloat(form.amount),
        receiptTitle: 'ADVANCE PAYMENT RECEIPT',
        balanceLabel: 'ADVANCE BALANCE:',
        footerMessage: 'Thank you for your advance payment!',
      };
      try {
        const receiptImage = await generateVoucherImage(voucherInfo);
        setGeneratedReceipt(receiptImage);
        setReceiptData(voucherInfo);
      } catch (receiptError) {
        console.error('Advance receipt image generation failed:', receiptError);
        toast.error('Advance saved, but receipt image could not be generated');
      }
      toast.success('Advance saved!');
      setShowAddModal(false);
      createAdvanceKeyRef.current = null;
      setForm(emptyAdvanceForm());
      fetchAdvances();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Failed to save advance');
    } finally {
      setSubmitting(false);
    }
  };

  const openAddModal = () => {
    createAdvanceKeyRef.current = newIdempotencyKey('advance-create');
    setShowAddModal(true);
  };

  const closeAddModal = () => {
    createAdvanceKeyRef.current = null;
    setShowAddModal(false);
  };

  // Reset modal state on close: without this, backdrop/X-click leaves useTarget/useAmount/useSelectedInvoice
  // populated from the previous session. Opening the modal again pre-fills the WRONG customer's advance.
  const closeUseModal = () => {
    setShowUseModal(false);
    setUseTarget(null);
    setUseAmount('');
    setUseSelectedInvoice(null);
    setUseInvoiceQ('');
    setUseInvoiceResults([]);
    useAdvanceKeyRef.current = null;
  };

  const handleUse = (adv) => {
    setUseTarget(adv);
    setUseAmount(String(remainingForAdvance(adv) || ''));
    setUseSelectedInvoice(null);
    setUseInvoiceQ('');
    setUseInvoiceResults([]);
    useAdvanceKeyRef.current = newIdempotencyKey('advance-use');
    setShowUseModal(true);
  };

  const openTopUp = (adv) => {
    setTopUpTarget(adv);
    setTopUpForm({ amount: '', payment_date: todayLocal(), payment_method: 'Cash', reference_number: '', notes: '' });
    topUpKeyRef.current = newIdempotencyKey('advance-topup');
    setShowTopUpModal(true);
  };

  const closeTopUp = () => {
    setShowTopUpModal(false);
    setTopUpTarget(null);
    setTopUpForm({ amount: '', payment_date: todayLocal(), payment_method: 'Cash', reference_number: '', notes: '' });
    topUpKeyRef.current = null;
  };

  const submitTopUp = async () => {
    if (!topUpTarget) return;
    const amount = parseFloat(topUpForm.amount);
    if (isNaN(amount) || amount <= 0) return toast.error('Enter a valid amount');
    if (!topUpForm.payment_date) return toast.error('Payment date required');
    if (!topUpKeyRef.current) topUpKeyRef.current = newIdempotencyKey('advance-topup');

    setTopUpSubmitting(true);
    try {
      const response = await post(`/advances/${topUpTarget.id}/topup`, {
        amount,
        payment_date: topUpForm.payment_date,
        payment_method: topUpForm.payment_method,
        reference_number: topUpForm.reference_number || undefined,
        notes: topUpForm.notes || undefined,
        firm_id: currentFirmId,
        idempotency_key: topUpKeyRef.current,
      });
      const updated = response?.data || response;
      const savedTarget = topUpTarget;
      const depositNumber = (savedTarget.topup_records?.length || 0) + 2;
      const voucherInfo = {
        customerName: savedTarget.customer_name,
        amountReceived: amount,
        date: topUpForm.payment_date,
        receiptNo: `ADV-${String(savedTarget.id).slice(0, 8).toUpperCase()}-${depositNumber}`,
        paymentMethod: topUpForm.payment_method,
        customerPhone: savedTarget.customer_phone || '',
        remainingBalance: Number(updated?.remaining_amount ?? (remainingForAdvance(savedTarget) + amount)),
        receiptTitle: 'ADVANCE ADDED',
        balanceLabel: 'ADVANCE BALANCE:',
        footerMessage: 'Thank you for adding to your advance!',
      };
      try {
        const receiptImage = await generateVoucherImage(voucherInfo);
        setGeneratedReceipt(receiptImage);
        setReceiptData(voucherInfo);
      } catch (receiptError) {
        console.error('Advance top-up receipt generation failed:', receiptError);
        toast.error('Money added, but the receipt image could not be generated');
      }
      toast.success('Advance updated');
      closeTopUp();
      fetchAdvances();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Failed to add money to this advance');
    } finally {
      setTopUpSubmitting(false);
    }
  };

  const searchInvoicesForUse = async (q) => {
    if (q.length < 2) { setUseInvoiceResults([]); return; }
    try {
      const res = await get(`/invoices/search?q=${encodeURIComponent(q)}`);
      setUseInvoiceResults(res.data || res || []);
    } catch { setUseInvoiceResults([]); }
  };

  const confirmUseAdvance = async () => {
    const amount = parseFloat(useAmount);
    if (isNaN(amount) || amount <= 0) return toast.error('Enter a valid amount');
    if (amount > remainingForAdvance(useTarget)) return toast.error('Amount exceeds remaining balance');
    if (!useSelectedInvoice?.id) return toast.error('Select the invoice receiving this advance');

    setUseSubmitting(true);
    try {
      await put(`/advances/${useTarget.id}/use`, {
        invoice_id: useSelectedInvoice.id,
        amount_used: amount,
        idempotency_key: useAdvanceKeyRef.current,
      });
      toast.success('Advance used successfully!');
      closeUseModal();
      fetchAdvances();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Failed to use advance');
    } finally {
      setUseSubmitting(false);
    }
  };

  const downloadGeneratedReceipt = () => {
    if (!generatedReceipt || !receiptData) return;
    const link = document.createElement('a');
    link.download = `${receiptData.customerName.replace(/\s+/g, '_')}_advance_receipt_${receiptData.date}.png`;
    link.href = generatedReceipt;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const shareGeneratedReceipt = async () => {
    if (!generatedReceipt || !receiptData) return;
    const result = await shareToWhatsAppWithImage(receiptData.customerPhone || '', generatedReceipt, receiptData);
    if (!result.success && !result.cancelled) {
      toast.error(result.error || 'Image sharing is not supported on this device');
    }
  };

  const closeGeneratedReceipt = () => {
    setGeneratedReceipt(null);
    setReceiptData(null);
  };

  const openReceipt = (adv) => {
    const ftok = getApiFirmToken();
    const fid = getApiFirmId();
    const q = (fid && fid !== 'NJ') ? `?firm_id=${fid}&firm_token=${ftok}` : '';
    window.open(`${process.env.REACT_APP_BACKEND_URL}/api/advances/${adv.id}/receipt${q}`, '_blank');
  };

  // PERMANENT delete (admin only): typed code embeds the amount so a huge
  // advance cannot be wiped by reflex. Server audits every deletion.
  const permanentDelete = async (adv) => {
    const remaining = remainingForAdvance(adv);
    const code = `DELETE ${Math.round(remaining)}`;
    const typed = window.prompt(
      `PERMANENTLY DELETE this advance?\n\n`
      + `Customer: ${adv.customer_name}\n`
      + `Amount: ₹${(adv.amount || 0).toLocaleString('en-IN')} (remaining ₹${remaining.toLocaleString('en-IN')})\n\n`
      + `This CANNOT be undone. The record is removed from the database.\n`
      + `Type exactly: ${code}`,
    );
    if (typed === null) return;
    if (typed.trim() !== code) { toast.error('Confirmation code did not match. Nothing was deleted.'); return; }
    try {
      const fid = getApiFirmId();
      const q = (fid && fid !== 'NJ') ? `?firm_id=${fid}` : '';
      await del(`/advances/${adv.id}/permanent${q}`);
      toast.success(`Advance for ${adv.customer_name} permanently deleted`);
      fetchAdvances();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Delete failed; the advance is untouched');
    }
  };

  // KPIs
  const activeTotal = advances.filter(a => a.status === 'Active').reduce((s, a) => s + remainingForAdvance(a), 0);
  const usedTotal = advances.filter(a => a.status === 'Used').reduce((s, a) => s + (a.amount || 0), 0);
  const allTotal = advances.reduce((s, a) => s + (a.amount || 0), 0);

  // Filter by search
  const filtered = advances.filter(a => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (a.customer_name || '').toLowerCase().includes(q) || (a.notes || '').toLowerCase().includes(q);
  });

  return (
    <AppLayout>
      <BillingPipeline active="advance" />

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-stone-100 bg-card">
        <div>
          <h1 className="font-display font-bold text-stone-900 dark:text-stone-100 text-xl">Advance Money</h1>
          <p className="text-sm text-stone-500 dark:text-stone-400">Track customer advance deposits</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search customer..."
              className="pl-9 pr-4 py-2 border border-stone-200 rounded-xl text-sm w-52 focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <button onClick={openAddModal} className="flex items-center gap-2 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white px-4 py-2 rounded-xl text-sm font-semibold">
            <Plus size={16} /> New Advance
          </button>
        </div>
      </div>

      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 bg-card border-b border-stone-100">
        <span className="font-bold text-stone-900 dark:text-stone-100 text-base">Advance Money</span>
        <div className="flex items-center gap-2">
          <button onClick={fetchAdvances} className="w-9 h-9 border border-stone-200 rounded-xl flex items-center justify-center">
            <RefreshCw size={15} className={`text-stone-600 dark:text-stone-300 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button onClick={openAddModal} className="w-9 h-9 bg-[hsl(var(--success))] text-white rounded-full flex items-center justify-center">
            <Plus size={16} />
          </button>
        </div>
      </div>

      <div className="px-4 md:px-6 py-3 pb-24 md:pb-8">
        {/* KPI row */}
        <div className="grid grid-cols-3 gap-2 mb-4">
          <div className="bg-[hsl(var(--success)/0.08)] rounded-card px-3 py-3">
            <div className="text-[10px] font-bold tracking-wide text-[hsl(var(--success))]">ACTIVE</div>
            <div className="font-bold text-base mt-0.5 text-[hsl(var(--success))]">{fmt(activeTotal)}</div>
          </div>
          <div className="bg-[#F1ECE3] dark:bg-[#2A231D] rounded-card px-3 py-3">
            <div className="text-[10px] font-bold tracking-wide text-[#5C4A3F] dark:text-[#CBBBA9]">USED</div>
            <div className="font-bold text-base mt-0.5 text-[#5C4A3F] dark:text-[#CBBBA9]">{fmt(usedTotal)}</div>
          </div>
          <div className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-card px-3 py-3">
            <div className="text-[10px] font-bold tracking-wide text-[#7A591D] dark:text-[#C89B4B]">TOTAL</div>
            <div className="font-bold text-base mt-0.5 text-[#7A591D] dark:text-[#C89B4B]">{fmt(allTotal)}</div>
          </div>
        </div>

        {/* Status tabs */}
        <div className="flex gap-2 mb-4">
          {STATUS_TABS.map((tab, i) => (
            <button
              key={tab}
              onClick={() => setActiveTab(i)}
              className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                activeTab === i
                  ? 'bg-[hsl(var(--success))] text-white'
                  : 'bg-white border border-stone-200 text-stone-600 dark:text-stone-300 hover:bg-stone-50'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Loading */}
        {loading && filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-stone-500 dark:text-stone-400">
            <RefreshCw size={24} className="animate-spin mb-3" />
            <span className="text-sm">Loading...</span>
          </div>
        )}

        {/* Empty state */}
        {!loading && filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-stone-500 dark:text-stone-400">
            <Wallet size={32} className="mb-3 opacity-50" />
            <span className="text-sm font-medium">No advances found</span>
            <span className="text-xs mt-1">{statusFilter ? `No ${statusFilter.toLowerCase()} advances` : 'Create your first advance'}</span>
          </div>
        )}

        {/* Advance cards */}
        <div className="flex flex-col gap-3">
          {filtered.map(adv => (
            <div key={adv.id} className="bg-card rounded-card border border-stone-100 shadow-card p-4">
              <div className="flex items-start justify-between mb-2">
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-stone-900 dark:text-stone-100 truncate">{adv.customer_name}</div>
                  <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                    {new Date(`${adv.payment_date || String(adv.created_at).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    {adv.payment_method && ` · ${adv.payment_method}`}
                    {adv.reference_number && ` · Ref: ${adv.reference_number}`}
                    {(adv.topup_records?.length || 0) > 0 && ` · ${adv.topup_records.length + 1} deposits`}
                  </div>
                </div>
                <div className="text-right ml-3">
                  <div className="font-bold text-[hsl(var(--success))] text-lg">{fmt(adv.amount)}</div>
                  {adv.status === 'Active' && adv.used_amount > 0 && (
                    <div className="text-[10px] text-[#7A591D] dark:text-[#C89B4B]">Remaining: {fmt(remainingForAdvance(adv))}</div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 mb-2">
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                  adv.status === 'Active' ? 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]' :
                  adv.status === 'Used' ? 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]' :
                  'bg-stone-100 text-stone-600 dark:text-stone-300'
                }`}>{adv.status}</span>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${adv.firm_id === 'IE1' ? 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]' : 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]'}`}>{adv.firm_id === 'IE1' ? 'IE1' : 'NJ'}</span>
                {adv.used_in_invoices?.length > 0 && (
                  <span className="text-[10px] text-stone-500 dark:text-stone-400">Used in {adv.used_in_invoices.length} invoice{adv.used_in_invoices.length !== 1 ? 's' : ''}</span>
                )}
              </div>

              {adv.notes && <div className="text-xs text-stone-500 dark:text-stone-400 mb-3">{adv.notes}</div>}

              <div className="flex items-center gap-2 pt-2 border-t border-stone-100">
                {adv.status === 'Active' && (
                  <button onClick={() => handleUse(adv)} className="flex items-center gap-1.5 border border-[#D9C9A8] dark:border-[#4A3D2A] text-[#7A591D] dark:text-[#C89B4B] font-semibold text-xs px-3 py-1.5 rounded-lg hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D]">
                    <ArrowDownCircle size={12} /> Use
                  </button>
                )}
                {adv.status === 'Active' && (
                  <button onClick={() => openTopUp(adv)} className="flex items-center gap-1.5 border border-[hsl(var(--success)/0.35)] text-[hsl(var(--success))] font-semibold text-xs px-3 py-1.5 rounded-lg hover:bg-[hsl(var(--success)/0.08)]">
                    <Plus size={12} /> Add Money
                  </button>
                )}
                {isAdmin && (
                  <button onClick={() => permanentDelete(adv)} className="flex items-center gap-1.5 border border-[hsl(var(--destructive)/0.3)] text-destructive font-semibold text-xs px-3 py-1.5 rounded-lg hover:bg-[hsl(var(--destructive)/0.08)]">
                    <X size={12} /> Delete
                  </button>
                )}
                <button onClick={() => openReceipt(adv)} className="flex items-center gap-1.5 bg-stone-100 text-stone-600 dark:text-stone-300 font-semibold text-xs px-3 py-1.5 rounded-lg hover:bg-stone-200">
                  <Receipt size={12} /> Receipt
                </button>
                {adv.customer_id && (
                  <button onClick={() => navigate(`/customer/${adv.customer_id}`)} className="flex items-center gap-1.5 bg-stone-100 text-stone-600 dark:text-stone-300 font-semibold text-xs px-3 py-1.5 rounded-lg hover:bg-stone-200">
                    <CheckCircle size={12} /> Customer
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Use Advance Modal */}
      {showUseModal && useTarget && (
        <div className="fixed inset-0 bg-black/50 z-[60] flex items-end md:items-center justify-center" onClick={closeUseModal}>
          <div className="bg-card rounded-t-3xl md:rounded-card p-5 w-full md:max-w-md max-h-[85vh] overflow-y-auto shadow-card" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-bold text-stone-900 dark:text-stone-100 text-lg">Use Advance</h2>
              <button onClick={closeUseModal} className="p-1 rounded-lg hover:bg-stone-100">
                <X size={18} className="text-stone-500 dark:text-stone-400" />
              </button>
            </div>

            <div className="bg-[hsl(var(--success)/0.08)] rounded-xl p-3 mb-4">
              <div className="text-xs text-[hsl(var(--success))] font-medium">{useTarget.customer_name}</div>
              <div className="text-lg font-bold text-[hsl(var(--success))]">{fmt(remainingForAdvance(useTarget))} remaining</div>
              <div className="text-xs text-[hsl(var(--success))]">of {fmt(useTarget.amount)} total advance</div>
            </div>

            <div className="space-y-3">
              {/* Invoice search */}
              <div>
                <label className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block">Invoice *</label>
                <input
                  value={useInvoiceQ}
                  onChange={e => { setUseInvoiceQ(e.target.value); searchInvoicesForUse(e.target.value); }}
                  className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="Search invoice number or customer..."
                />
                {useInvoiceResults.length > 0 && !useSelectedInvoice && (
                  <div className="mt-1 bg-card border border-stone-200 rounded-xl shadow-lg max-h-32 overflow-y-auto">
                    {useInvoiceResults.map(inv => (
                      <button
                        key={inv.id}
                        onClick={() => { setUseSelectedInvoice(inv); setUseInvoiceQ(inv.invoice_number); setUseInvoiceResults([]); }}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-stone-50 border-b border-stone-100 last:border-0"
                      >
                        <span className="font-semibold text-[hsl(var(--success))]">{inv.invoice_number}</span>
                        <span className="text-stone-500 dark:text-stone-400 ml-2">{inv.customer_name}</span>
                        <span className="text-stone-500 dark:text-stone-400 ml-2 float-right">{fmt(inv.grand_total)}</span>
                      </button>
                    ))}
                  </div>
                )}
                {useSelectedInvoice && (
                  <div className="mt-1 flex items-center justify-between bg-[hsl(var(--success)/0.08)] rounded-lg px-3 py-2">
                    <span className="text-sm font-medium text-[hsl(var(--success))]">{useSelectedInvoice.invoice_number} — {useSelectedInvoice.customer_name}</span>
                    <button onClick={() => { setUseSelectedInvoice(null); setUseInvoiceQ(''); }} className="text-xs text-stone-500 dark:text-stone-400 hover:text-destructive">Clear</button>
                  </div>
                )}
              </div>

              {/* Amount */}
              <div>
                <label className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block">Amount to Use (₹) *</label>
                <input
                  type="number"
                  value={useAmount}
                  onChange={e => setUseAmount(e.target.value)}
                  className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="Enter amount"
                  max={remainingForAdvance(useTarget)}
                  min="1"
                />
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">Max: {fmt(remainingForAdvance(useTarget))}</p>
              </div>

              <button
                onClick={confirmUseAdvance}
                disabled={useSubmitting}
                className="w-full bg-[#B58A3A] hover:bg-[#B58A3A] text-white font-semibold py-3 rounded-xl text-sm disabled:opacity-50 transition-colors"
              >
                {useSubmitting ? 'Processing...' : `Use ${useAmount ? fmt(parseFloat(useAmount)) : '₹0'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Money (top-up) Modal */}
      {showTopUpModal && topUpTarget && (
        <div className="fixed inset-0 bg-black/50 z-[60] flex items-end md:items-center justify-center" onClick={closeTopUp}>
          <div className="bg-card rounded-t-3xl md:rounded-card p-5 w-full md:max-w-md max-h-[85vh] overflow-y-auto shadow-card" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-bold text-stone-900 dark:text-stone-100 text-lg">Add Money</h2>
                <p className="text-xs text-stone-500 dark:text-stone-400">{topUpTarget.customer_name}</p>
              </div>
              <button onClick={closeTopUp} className="p-1 rounded-lg hover:bg-stone-100" aria-label="Close add money">
                <X size={18} className="text-stone-500 dark:text-stone-400" />
              </button>
            </div>

            <div className="bg-[hsl(var(--success)/0.08)] rounded-xl p-3 mb-4">
              <div className="text-xs text-[hsl(var(--success))] font-medium">Current advance</div>
              <div className="text-lg font-bold text-[hsl(var(--success))]">{fmt(topUpTarget.amount)}</div>
              <div className="text-xs text-[hsl(var(--success))]">Remaining {fmt(remainingForAdvance(topUpTarget))}</div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block">Amount Received (₹) *</label>
                <input
                  type="number"
                  value={topUpForm.amount}
                  onChange={e => setTopUpForm({ ...topUpForm, amount: e.target.value })}
                  className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="2500000"
                  min="1"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block">Payment Date *</label>
                <input
                  type="date"
                  value={topUpForm.payment_date}
                  onChange={e => setTopUpForm({ ...topUpForm, payment_date: e.target.value })}
                  className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  required
                />
              </div>

              <div>
                <label className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block">Payment Method</label>
                <div className="flex flex-wrap gap-2">
                  {PAYMENT_METHODS.map(m => (
                    <button
                      key={m}
                      onClick={() => setTopUpForm({ ...topUpForm, payment_method: m })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        topUpForm.payment_method === m
                          ? 'bg-[hsl(var(--success))] text-white border-[hsl(var(--success)/0.3)]'
                          : 'bg-white text-stone-600 dark:text-stone-300 border-stone-200 hover:bg-stone-50'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block">Reference / Receipt #</label>
                <input
                  value={topUpForm.reference_number}
                  onChange={e => setTopUpForm({ ...topUpForm, reference_number: e.target.value })}
                  className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="Optional"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block">Note / Purpose</label>
                <input
                  value={topUpForm.notes}
                  onChange={e => setTopUpForm({ ...topUpForm, notes: e.target.value })}
                  className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="More advance received"
                />
              </div>

              <button
                onClick={submitTopUp}
                disabled={topUpSubmitting}
                className="w-full bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white font-semibold py-3 rounded-xl text-sm disabled:opacity-50 transition-colors"
              >
                {topUpSubmitting ? 'Adding...' : `Add ${topUpForm.amount ? fmt(parseFloat(topUpForm.amount)) : '₹0'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Advance Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/50 z-[60] flex items-end md:items-center justify-center" onClick={closeAddModal}>
          <div className="bg-card rounded-t-3xl md:rounded-card p-5 w-full md:max-w-md max-h-[85vh] overflow-y-auto shadow-card" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-bold text-stone-900 dark:text-stone-100 text-lg">New Advance</h2>
              <button onClick={closeAddModal} className="p-1 rounded-lg hover:bg-stone-100">
                <X size={18} className="text-stone-500 dark:text-stone-400" />
              </button>
            </div>

            <div className="space-y-3">
              {/* Customer search */}
              <div>
                <label className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block">Customer *</label>
                <input
                  value={form.customer_name}
                  onChange={e => {
                    setForm({ ...form, customer_name: e.target.value, customer_id: '' });
                    searchCustomers(e.target.value);
                  }}
                  className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="Find existing customer..."
                />
                {customerResults.length > 0 && !form.customer_id && (
                  <div className="mt-1 bg-card border border-stone-200 rounded-xl shadow-lg max-h-40 overflow-y-auto">
                    {customerResults.map(c => (
                      <button
                        key={c.id}
                        onClick={() => {
                          setForm({ ...form, customer_name: c.name, customer_id: c.id, customer_phone: c.contact || '' });
                          setCustomerResults([]);
                        }}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-[hsl(var(--success)/0.08)] border-b border-stone-100 last:border-0 flex items-center justify-between"
                      >
                        <span className="font-medium text-stone-900 dark:text-stone-100">{c.name}</span>
                        {c.contact && <span className="text-xs text-stone-500 dark:text-stone-400 bg-stone-100 px-2 py-0.5 rounded-full">{c.contact}</span>}
                      </button>
                    ))}
                  </div>
                )}
                {form.customer_id ? (
                  <div className="mt-1 flex items-center gap-2">
                    <span className="text-xs text-[hsl(var(--success))] font-semibold">✓ Existing customer linked</span>
                    <button onClick={() => setForm({ ...form, customer_id: '', customer_phone: '' })} className="text-xs text-stone-500 dark:text-stone-400 hover:text-stone-600 dark:hover:text-stone-300">Clear</button>
                  </div>
                ) : (
                  <div className="mt-1.5 flex items-start gap-2 bg-[hsl(var(--success)/0.08)] border border-[hsl(var(--success)/0.3)] rounded-lg px-2.5 py-2">
                    <span className="text-[11px] text-[hsl(var(--success))] leading-snug">
                      <b>New customer?</b> Just type the name above and leave it unlinked — the customer record is created automatically with this advance.
                    </span>
                  </div>
                )}
              </div>

              {/* Phone — auto-filled when existing customer selected, or enter manually for new */}
              <div>
                <label className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block">WhatsApp / Phone (optional)</label>
                <input
                  value={form.customer_phone}
                  onChange={e => setForm({ ...form, customer_phone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                  className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="10-digit number"
                  inputMode="numeric"
                  maxLength={10}
                  readOnly={!!form.customer_id}
                />
              </div>

              {/* Amount */}
              <div>
                <label className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block">Amount (₹) *</label>
                <input
                  type="number"
                  value={form.amount}
                  onChange={e => setForm({ ...form, amount: e.target.value })}
                  className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="25000"
                  min="1"
                />
              </div>

              {/* Payment date */}
              <div>
                <label className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block">Payment Date *</label>
                <input
                  type="date"
                  value={form.payment_date}
                  onChange={e => setForm({ ...form, payment_date: e.target.value })}
                  className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  required
                />
              </div>

              {/* Payment method */}
              <div>
                <label className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block">Payment Method</label>
                <div className="flex flex-wrap gap-2">
                  {PAYMENT_METHODS.map(m => (
                    <button
                      key={m}
                      onClick={() => setForm({ ...form, payment_method: m })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        form.payment_method === m
                          ? 'bg-[hsl(var(--success))] text-white border-[hsl(var(--success)/0.3)]'
                          : 'bg-white text-stone-600 dark:text-stone-300 border-stone-200 hover:bg-stone-50'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {/* Reference */}
              <div>
                <label className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block">Reference / Receipt #</label>
                <input
                  value={form.reference_number}
                  onChange={e => setForm({ ...form, reference_number: e.target.value })}
                  className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="Optional"
                />
              </div>

              {/* Notes */}
              <div>
                <label className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block">Note / Purpose</label>
                <input
                  value={form.notes}
                  onChange={e => setForm({ ...form, notes: e.target.value })}
                  className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="Ring purchase deposit"
                />
              </div>

              <button
                onClick={handleSubmit}
                disabled={submitting}
                className="w-full bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white font-semibold py-3 rounded-xl text-sm disabled:opacity-50 transition-colors"
              >
                {submitting ? 'Saving...' : 'Save Advance'}
              </button>
            </div>
          </div>
        </div>
      )}

      {generatedReceipt && receiptData && (
        <div className="fixed inset-0 bg-black/60 z-[70] flex items-end md:items-center justify-center p-4" onClick={closeGeneratedReceipt}>
          <div className="bg-card rounded-2xl p-5 w-full max-w-lg shadow-card" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-bold text-stone-900 dark:text-stone-100 text-lg">Advance Receipt Ready</h2>
                <p className="text-xs text-stone-500 dark:text-stone-400">Download or share the generated image.</p>
              </div>
              <button onClick={closeGeneratedReceipt} className="p-1 rounded-lg hover:bg-stone-100" aria-label="Close receipt preview">
                <X size={18} className="text-stone-500 dark:text-stone-400" />
              </button>
            </div>
            <img src={generatedReceipt} alt="Generated advance payment receipt" className="w-full rounded-xl border border-stone-200 mb-4" />
            <div className="grid grid-cols-2 gap-3">
              <button onClick={shareGeneratedReceipt} className="flex items-center justify-center gap-2 bg-[hsl(var(--success))] text-white font-semibold py-3 rounded-xl text-sm">
                <Share2 size={16} /> Share Image
              </button>
              <button onClick={downloadGeneratedReceipt} className="flex items-center justify-center gap-2 bg-stone-100 text-stone-700 dark:text-stone-200 font-semibold py-3 rounded-xl text-sm">
                <Download size={16} /> Download
              </button>
            </div>
          </div>
        </div>
      )}

      <BottomNavigation />
    </AppLayout>
  );
}
