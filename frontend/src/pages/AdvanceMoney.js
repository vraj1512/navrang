import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Plus, RefreshCw, Wallet, CheckCircle, ArrowDownCircle, Receipt, Search, X } from 'lucide-react';
import { get, post, put, del, getApiFirmId, getApiFirmToken } from '../utils/api';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { useAuth } from '../contexts/AuthContext';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import BillingPipeline from '../components/billing/BillingPipeline';

const fmt = n => `₹${(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const STATUS_TABS = ['Active', 'Used', 'All'];
const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque'];
const newIdempotencyKey = prefix => (
  globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`
);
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
  const [form, setForm] = useState({ customer_name: '', customer_id: '', customer_phone: '', amount: '', payment_method: 'Cash', reference_number: '', notes: '' });
  const [customerResults, setCustomerResults] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const createAdvanceKeyRef = useRef(null);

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
    if (!form.amount || parseFloat(form.amount) <= 0) return toast.error('Amount must be > 0');

    if (!createAdvanceKeyRef.current) {
      createAdvanceKeyRef.current = newIdempotencyKey('advance-create');
    }
    setSubmitting(true);
    try {
      await post('/advances', {
        // customer_id empty => backend resolves-or-creates a walk-in customer
        // from the name + optional phone (new-customer support)
        customer_id: form.customer_id || undefined,
        customer_name: form.customer_name.trim(),
        customer_phone: form.customer_phone.trim() || undefined,
        amount: parseFloat(form.amount),
        payment_method: form.payment_method,
        reference_number: form.reference_number || undefined,
        notes: form.notes || undefined,
        firm_id: currentFirmId,
        idempotency_key: createAdvanceKeyRef.current,
      });
      toast.success('Advance saved!');
      setShowAddModal(false);
      createAdvanceKeyRef.current = null;
      setForm({ customer_name: '', customer_id: '', customer_phone: '', amount: '', payment_method: 'Cash', reference_number: '', notes: '' });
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
      <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-white">
        <div>
          <h1 className="font-bold text-gray-900 text-xl">Advance Money</h1>
          <p className="text-sm text-gray-500">Track customer advance deposits</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search customer..."
              className="pl-9 pr-4 py-2 border border-gray-200 rounded-xl text-sm w-52 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
            />
          </div>
          <button onClick={openAddModal} className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-semibold">
            <Plus size={16} /> New Advance
          </button>
        </div>
      </div>

      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 bg-white border-b border-gray-100">
        <span className="font-bold text-gray-900 text-base">Advance Money</span>
        <div className="flex items-center gap-2">
          <button onClick={fetchAdvances} className="w-9 h-9 border border-gray-200 rounded-xl flex items-center justify-center">
            <RefreshCw size={15} className={`text-gray-600 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button onClick={openAddModal} className="w-9 h-9 bg-emerald-600 text-white rounded-full flex items-center justify-center">
            <Plus size={16} />
          </button>
        </div>
      </div>

      <div className="px-4 md:px-6 py-3 pb-24 md:pb-8">
        {/* KPI row */}
        <div className="grid grid-cols-3 gap-2 mb-4">
          <div className="bg-emerald-50 rounded-2xl px-3 py-3">
            <div className="text-[10px] font-bold tracking-wide text-emerald-600">ACTIVE</div>
            <div className="font-bold text-base mt-0.5 text-emerald-600">{fmt(activeTotal)}</div>
          </div>
          <div className="bg-blue-50 rounded-2xl px-3 py-3">
            <div className="text-[10px] font-bold tracking-wide text-blue-600">USED</div>
            <div className="font-bold text-base mt-0.5 text-blue-600">{fmt(usedTotal)}</div>
          </div>
          <div className="bg-amber-50 rounded-2xl px-3 py-3">
            <div className="text-[10px] font-bold tracking-wide text-amber-600">TOTAL</div>
            <div className="font-bold text-base mt-0.5 text-amber-600">{fmt(allTotal)}</div>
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
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Loading */}
        {loading && filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-gray-400">
            <RefreshCw size={24} className="animate-spin mb-3" />
            <span className="text-sm">Loading...</span>
          </div>
        )}

        {/* Empty state */}
        {!loading && filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-gray-400">
            <Wallet size={32} className="mb-3 opacity-50" />
            <span className="text-sm font-medium">No advances found</span>
            <span className="text-xs mt-1">{statusFilter ? `No ${statusFilter.toLowerCase()} advances` : 'Create your first advance'}</span>
          </div>
        )}

        {/* Advance cards */}
        <div className="flex flex-col gap-3">
          {filtered.map(adv => (
            <div key={adv.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
              <div className="flex items-start justify-between mb-2">
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-gray-900 truncate">{adv.customer_name}</div>
                  <div className="text-xs text-gray-400 mt-0.5">
                    {new Date(adv.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    {adv.payment_method && ` · ${adv.payment_method}`}
                    {adv.reference_number && ` · Ref: ${adv.reference_number}`}
                  </div>
                </div>
                <div className="text-right ml-3">
                  <div className="font-bold text-emerald-600 text-lg">{fmt(adv.amount)}</div>
                  {adv.status === 'Active' && adv.used_amount > 0 && (
                    <div className="text-[10px] text-amber-600">Remaining: {fmt(remainingForAdvance(adv))}</div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 mb-2">
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                  adv.status === 'Active' ? 'bg-emerald-100 text-emerald-700' :
                  adv.status === 'Used' ? 'bg-blue-100 text-blue-600' :
                  'bg-gray-100 text-gray-600'
                }`}>{adv.status}</span>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${adv.firm_id === 'IE1' ? 'bg-purple-100 text-purple-700' : 'bg-amber-100 text-amber-700'}`}>{adv.firm_id === 'IE1' ? 'IE1' : 'NJ'}</span>
                {adv.used_in_invoices?.length > 0 && (
                  <span className="text-[10px] text-gray-400">Used in {adv.used_in_invoices.length} invoice{adv.used_in_invoices.length !== 1 ? 's' : ''}</span>
                )}
              </div>

              {adv.notes && <div className="text-xs text-gray-500 mb-3">{adv.notes}</div>}

              <div className="flex items-center gap-2 pt-2 border-t border-gray-100">
                {adv.status === 'Active' && (
                  <button onClick={() => handleUse(adv)} className="flex items-center gap-1.5 border border-amber-400 text-amber-700 font-semibold text-xs px-3 py-1.5 rounded-lg hover:bg-amber-50">
                    <ArrowDownCircle size={12} /> Use
                  </button>
                )}
                {isAdmin && (
                  <button onClick={() => permanentDelete(adv)} className="flex items-center gap-1.5 border border-red-200 text-red-600 font-semibold text-xs px-3 py-1.5 rounded-lg hover:bg-red-50">
                    <X size={12} /> Delete
                  </button>
                )}
                <button onClick={() => openReceipt(adv)} className="flex items-center gap-1.5 bg-slate-100 text-slate-600 font-semibold text-xs px-3 py-1.5 rounded-lg hover:bg-slate-200">
                  <Receipt size={12} /> Receipt
                </button>
                {adv.customer_id && (
                  <button onClick={() => navigate(`/customer/${adv.customer_id}`)} className="flex items-center gap-1.5 bg-slate-100 text-slate-600 font-semibold text-xs px-3 py-1.5 rounded-lg hover:bg-slate-200">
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
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end md:items-center justify-center" onClick={closeUseModal}>
          <div className="bg-white rounded-t-3xl md:rounded-2xl p-5 w-full md:max-w-md max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-bold text-gray-900 text-lg">Use Advance</h2>
              <button onClick={closeUseModal} className="p-1 rounded-lg hover:bg-gray-100">
                <X size={18} className="text-gray-400" />
              </button>
            </div>

            <div className="bg-emerald-50 rounded-xl p-3 mb-4">
              <div className="text-xs text-emerald-600 font-medium">{useTarget.customer_name}</div>
              <div className="text-lg font-bold text-emerald-700">{fmt(remainingForAdvance(useTarget))} remaining</div>
              <div className="text-xs text-emerald-500">of {fmt(useTarget.amount)} total advance</div>
            </div>

            <div className="space-y-3">
              {/* Invoice search */}
              <div>
                <label className="text-xs font-medium text-gray-500 mb-1 block">Invoice *</label>
                <input
                  value={useInvoiceQ}
                  onChange={e => { setUseInvoiceQ(e.target.value); searchInvoicesForUse(e.target.value); }}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  placeholder="Search invoice number or customer..."
                />
                {useInvoiceResults.length > 0 && !useSelectedInvoice && (
                  <div className="mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-32 overflow-y-auto">
                    {useInvoiceResults.map(inv => (
                      <button
                        key={inv.id}
                        onClick={() => { setUseSelectedInvoice(inv); setUseInvoiceQ(inv.invoice_number); setUseInvoiceResults([]); }}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 border-b border-gray-100 last:border-0"
                      >
                        <span className="font-semibold text-emerald-700">{inv.invoice_number}</span>
                        <span className="text-gray-400 ml-2">{inv.customer_name}</span>
                        <span className="text-gray-500 ml-2 float-right">{fmt(inv.grand_total)}</span>
                      </button>
                    ))}
                  </div>
                )}
                {useSelectedInvoice && (
                  <div className="mt-1 flex items-center justify-between bg-emerald-50 rounded-lg px-3 py-2">
                    <span className="text-sm font-medium text-emerald-700">{useSelectedInvoice.invoice_number} — {useSelectedInvoice.customer_name}</span>
                    <button onClick={() => { setUseSelectedInvoice(null); setUseInvoiceQ(''); }} className="text-xs text-gray-400 hover:text-red-500">Clear</button>
                  </div>
                )}
              </div>

              {/* Amount */}
              <div>
                <label className="text-xs font-medium text-gray-500 mb-1 block">Amount to Use (₹) *</label>
                <input
                  type="number"
                  value={useAmount}
                  onChange={e => setUseAmount(e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  placeholder="Enter amount"
                  max={remainingForAdvance(useTarget)}
                  min="1"
                />
                <p className="text-xs text-gray-400 mt-1">Max: {fmt(remainingForAdvance(useTarget))}</p>
              </div>

              <button
                onClick={confirmUseAdvance}
                disabled={useSubmitting}
                className="w-full bg-amber-500 hover:bg-amber-600 text-white font-semibold py-3 rounded-xl text-sm disabled:opacity-50 transition-colors"
              >
                {useSubmitting ? 'Processing...' : `Use ${useAmount ? fmt(parseFloat(useAmount)) : '₹0'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Advance Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end md:items-center justify-center" onClick={closeAddModal}>
          <div className="bg-white rounded-t-3xl md:rounded-2xl p-5 w-full md:max-w-md max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-bold text-gray-900 text-lg">New Advance</h2>
              <button onClick={closeAddModal} className="p-1 rounded-lg hover:bg-gray-100">
                <X size={18} className="text-gray-400" />
              </button>
            </div>

            <div className="space-y-3">
              {/* Customer search */}
              <div>
                <label className="text-xs font-medium text-gray-500 mb-1 block">Customer *</label>
                <input
                  value={form.customer_name}
                  onChange={e => {
                    setForm({ ...form, customer_name: e.target.value, customer_id: '' });
                    searchCustomers(e.target.value);
                  }}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  placeholder="Find existing customer..."
                />
                {customerResults.length > 0 && !form.customer_id && (
                  <div className="mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-40 overflow-y-auto">
                    {customerResults.map(c => (
                      <button
                        key={c.id}
                        onClick={() => {
                          setForm({ ...form, customer_name: c.name, customer_id: c.id, customer_phone: c.contact || '' });
                          setCustomerResults([]);
                        }}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-emerald-50 border-b border-gray-100 last:border-0 flex items-center justify-between"
                      >
                        <span className="font-medium text-gray-900">{c.name}</span>
                        {c.contact && <span className="text-xs text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">{c.contact}</span>}
                      </button>
                    ))}
                  </div>
                )}
                {form.customer_id ? (
                  <div className="mt-1 flex items-center gap-2">
                    <span className="text-xs text-emerald-600 font-semibold">✓ Existing customer linked</span>
                    <button onClick={() => setForm({ ...form, customer_id: '', customer_phone: '' })} className="text-xs text-gray-400 hover:text-gray-600">Clear</button>
                  </div>
                ) : (
                  <div className="mt-1.5 flex items-start gap-2 bg-emerald-50 border border-emerald-100 rounded-lg px-2.5 py-2">
                    <span className="text-[11px] text-emerald-700 leading-snug">
                      <b>New customer?</b> Just type the name above and leave it unlinked — the customer record is created automatically with this advance.
                    </span>
                  </div>
                )}
              </div>

              {/* Phone — auto-filled when existing customer selected, or enter manually for new */}
              <div>
                <label className="text-xs font-medium text-gray-500 mb-1 block">WhatsApp / Phone (optional)</label>
                <input
                  value={form.customer_phone}
                  onChange={e => setForm({ ...form, customer_phone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  placeholder="10-digit number"
                  inputMode="numeric"
                  maxLength={10}
                  readOnly={!!form.customer_id}
                />
              </div>

              {/* Amount */}
              <div>
                <label className="text-xs font-medium text-gray-500 mb-1 block">Amount (₹) *</label>
                <input
                  type="number"
                  value={form.amount}
                  onChange={e => setForm({ ...form, amount: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  placeholder="25000"
                  min="1"
                />
              </div>

              {/* Payment method */}
              <div>
                <label className="text-xs font-medium text-gray-500 mb-1 block">Payment Method</label>
                <div className="flex flex-wrap gap-2">
                  {PAYMENT_METHODS.map(m => (
                    <button
                      key={m}
                      onClick={() => setForm({ ...form, payment_method: m })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        form.payment_method === m
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {/* Reference */}
              <div>
                <label className="text-xs font-medium text-gray-500 mb-1 block">Reference / Receipt #</label>
                <input
                  value={form.reference_number}
                  onChange={e => setForm({ ...form, reference_number: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  placeholder="Optional"
                />
              </div>

              {/* Notes */}
              <div>
                <label className="text-xs font-medium text-gray-500 mb-1 block">Note / Purpose</label>
                <input
                  value={form.notes}
                  onChange={e => setForm({ ...form, notes: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  placeholder="Ring purchase deposit"
                />
              </div>

              <button
                onClick={handleSubmit}
                disabled={submitting}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-3 rounded-xl text-sm disabled:opacity-50 transition-colors"
              >
                {submitting ? 'Saving...' : 'Save Advance'}
              </button>
            </div>
          </div>
        </div>
      )}

      <BottomNavigation />
    </AppLayout>
  );
}
