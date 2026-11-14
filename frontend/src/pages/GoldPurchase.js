import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get, post, put, del } from '../utils/api';
import {
  ArrowLeft, Plus, RefreshCw, Trash2, FileText, Building2, Wallet, TrendingUp,
  CheckCircle, X, Calendar, Hash, Receipt, ChevronRight, Coins, AlertCircle, Lock,
  Search, SquareCheck, Square
} from 'lucide-react';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import BillingPipeline from '../components/billing/BillingPipeline';
import { useAuth } from '../contexts/AuthContext';

const fmt = n => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
const fmtL = n => {
  if (Math.abs(n) >= 10000000) return `₹${(n / 10000000).toFixed(2)}Cr`;
  if (Math.abs(n) >= 100000) return `₹${(n / 100000).toFixed(2)}L`;
  if (Math.abs(n) >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
  return fmt(n);
};
const today = () => new Date().toISOString().split('T')[0];

// ─── Add Deposit Modal ─────────────────────────────────────────────────────────
function AddDepositModal({ period, suggested, onClose, onDone }) {
  const [form, setForm] = useState({
    amount: String(Math.max(0, suggested)),
    deposit_date: today(),
    bank_account: '',
    reference: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!form.amount || parseFloat(form.amount) <= 0) { toast.error('Enter a valid amount'); return; }
    setSaving(true);
    try {
      await post(`/gold-purchase/periods/${period.id}/deposits`, {
        amount: parseFloat(form.amount),
        deposit_date: form.deposit_date,
        bank_account: form.bank_account || null,
        reference: form.reference || null,
        notes: form.notes || null,
      });
      toast.success('Deposit recorded — Cash Flow updated');
      onDone();
    } catch (e) { toast.error(e?.sanitizedMessage || 'Failed to record deposit'); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/40 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-card rounded-t-2xl md:rounded-card w-full max-w-sm p-5 shadow-card-lg" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="font-bold text-stone-900 dark:text-stone-100">Record Cash Deposit</div>
            <div className="text-xs text-stone-500 dark:text-stone-400">{period.name}</div>
          </div>
          <button onClick={onClose}><X size={18} className="text-stone-500 dark:text-stone-400" /></button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Amount Deposited (₹)</label>
            <input type="number" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })}
              className="w-full border-2 border-stone-200 rounded-xl px-3 py-2.5 text-sm font-semibold focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
          </div>
          <div>
            <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Deposit Date</label>
            <input type="date" value={form.deposit_date} onChange={e => setForm({ ...form, deposit_date: e.target.value })}
              max={today()}
              className="w-full border-2 border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
          </div>
          <div>
            <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Bank / Account (optional)</label>
            <input value={form.bank_account} onChange={e => setForm({ ...form, bank_account: e.target.value })}
              placeholder="e.g. HDFC Current"
              className="w-full border-2 border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
          </div>
          <div>
            <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Receipt / Reference (optional)</label>
            <input value={form.reference} onChange={e => setForm({ ...form, reference: e.target.value })}
              placeholder="Bank receipt no."
              className="w-full border-2 border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
          </div>
          <button onClick={save} disabled={saving}
            className="w-full bg-[hsl(var(--success))] text-white py-3 rounded-xl font-semibold text-sm disabled:opacity-50 flex items-center justify-center gap-2">
            <CheckCircle size={16} /> {saving ? 'Saving...' : 'Record Deposit'}
          </button>
          <p className="text-[10px] text-center text-stone-500 dark:text-stone-400">A matching Cash Flow OUT entry will be auto-created.</p>
        </div>
      </div>
    </div>
  );
}

// ─── Add Supplier Purchase Modal ──────────────────────────────────────────────
function AddPurchaseModal({ period, onClose, onDone }) {
  const [form, setForm] = useState({
    supplier_id: '', supplier_name: '', amount_paid: '', invoice_date: today(), invoice_number: '', notes: '',
  });
  const [suppliers, setSuppliers] = useState([]);
  const [showSupList, setShowSupList] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    get('/suppliers').then(r => {
      const data = r.data || r;
      setSuppliers(data.suppliers || data.items || (Array.isArray(data) ? data : []));
    }).catch(() => {});
  }, []);

  const filteredSups = suppliers.filter(s =>
    !form.supplier_id && form.supplier_name &&
    (s.name || '').toLowerCase().includes(form.supplier_name.toLowerCase())
  ).slice(0, 6);

  const split = (() => {
    const amt = parseFloat(form.amount_paid) || 0;
    if (amt <= 0) return null;
    const taxable = amt / 1.03;
    const gst = amt - taxable;
    return { taxable, gst, cgst: gst / 2, sgst: gst / 2 };
  })();

  const save = async () => {
    if (!form.supplier_name.trim()) { toast.error('Supplier name required'); return; }
    if (!parseFloat(form.amount_paid) || parseFloat(form.amount_paid) <= 0) { toast.error('Amount must be > 0'); return; }
    setSaving(true);
    try {
      const url = period?.id ? `/gold-purchase/supplier-purchases?period_id=${period.id}` : '/gold-purchase/supplier-purchases';
      await post(url, {
        supplier_id: form.supplier_id || null,
        supplier_name: form.supplier_name.trim(),
        amount_paid: parseFloat(form.amount_paid),
        invoice_date: form.invoice_date,
        invoice_number: form.invoice_number || null,
        notes: form.notes || null,
      });
      toast.success(`Purchase logged — Input GST ₹${(split.gst).toFixed(2)} captured`);
      onDone();
    } catch (e) { toast.error(e?.sanitizedMessage || 'Failed to log purchase'); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/40 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-card rounded-t-2xl md:rounded-card w-full max-w-md p-5 shadow-card-lg" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="font-bold text-stone-900 dark:text-stone-100">Log Supplier Purchase</div>
            <div className="text-xs text-stone-500 dark:text-stone-400">{period?.name || 'Independent entry'}</div>
          </div>
          <button onClick={onClose}><X size={18} className="text-stone-500 dark:text-stone-400" /></button>
        </div>
        <div className="space-y-3">
          <div className="relative">
            <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Supplier *</label>
            <input value={form.supplier_name}
              onChange={e => { setForm({ ...form, supplier_name: e.target.value, supplier_id: '' }); setShowSupList(true); }}
              onFocus={() => setShowSupList(true)}
              placeholder="Type supplier name..."
              className="w-full border-2 border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
            {showSupList && filteredSups.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1 bg-card border border-stone-200 rounded-xl shadow-lg max-h-40 overflow-y-auto z-10">
                {filteredSups.map(s => (
                  <button key={s.id} onClick={() => { setForm({ ...form, supplier_name: s.name, supplier_id: s.id }); setShowSupList(false); }}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-[hsl(var(--success)/0.08)] border-b border-stone-100 last:border-0">
                    <span className="font-medium">{s.name}</span>
                    {s.contact && <span className="text-xs text-stone-500 dark:text-stone-400 ml-2">{s.contact}</span>}
                  </button>
                ))}
              </div>
            )}
            {form.supplier_id && (
              <div className="mt-1 text-xs text-[hsl(var(--success))] font-semibold">✓ Linked to existing supplier</div>
            )}
          </div>
          <div>
            <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Amount Paid (₹) — incl. 3% GST *</label>
            <input type="number" value={form.amount_paid} onChange={e => setForm({ ...form, amount_paid: e.target.value })}
              placeholder="e.g. 103000"
              className="w-full border-2 border-stone-200 rounded-xl px-3 py-2.5 text-sm font-semibold focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
            {split && (
              <div className="mt-2 p-3 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-lg space-y-1">
                <div className="flex justify-between text-xs"><span className="text-stone-600 dark:text-stone-300">Taxable amount</span><span className="font-semibold">{fmt(split.taxable)}</span></div>
                <div className="flex justify-between text-xs"><span className="text-stone-600 dark:text-stone-300">CGST (1.5%)</span><span className="font-semibold">{fmt(split.cgst)}</span></div>
                <div className="flex justify-between text-xs"><span className="text-stone-600 dark:text-stone-300">SGST (1.5%)</span><span className="font-semibold">{fmt(split.sgst)}</span></div>
                <div className="flex justify-between text-xs pt-1 border-t border-[#D9C9A8] dark:border-[#4A3D2A]"><span className="font-bold text-[#7A591D] dark:text-[#C89B4B]">Total Input GST</span><span className="font-bold text-[#7A591D] dark:text-[#C89B4B]">{fmt(split.gst)}</span></div>
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Date *</label>
              <input type="date" value={form.invoice_date} onChange={e => setForm({ ...form, invoice_date: e.target.value })}
                max={today()}
                className="w-full border-2 border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Invoice # (optional)</label>
              <input value={form.invoice_number} onChange={e => setForm({ ...form, invoice_number: e.target.value })}
                placeholder="Supplier invoice"
                className="w-full border-2 border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
            </div>
          </div>
          <button onClick={save} disabled={saving}
            className="w-full bg-[hsl(var(--success))] text-white py-3 rounded-xl font-semibold text-sm disabled:opacity-50 flex items-center justify-center gap-2">
            <CheckCircle size={16} /> {saving ? 'Saving...' : 'Save Purchase'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Create Period Modal (with live preview) ──────────────────────────────────
function CreatePeriodModal({ onClose, onDone }) {
  const monthNow = new Date();
  const monthName = monthNow.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const firstDayOfMonth = `${monthNow.getFullYear()}-${String(monthNow.getMonth() + 1).padStart(2, '0')}-01`;

  const [form, setForm] = useState({
    name: monthName,
    use_invoice: false,
    use_date: true,
    start_invoice: '',
    end_invoice: '',
    start_date: firstDayOfMonth,
    end_date: today(),
    buffer_percent: 10,
  });
  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchPreview = useCallback(async () => {
    const hasInvoice = form.use_invoice && (form.start_invoice || form.end_invoice);
    const hasDate = form.use_date && (form.start_date || form.end_date);
    if (!hasInvoice && !hasDate) { setPreview(null); return; }
    setLoadingPreview(true);
    const params = new URLSearchParams();
    if (form.use_invoice && form.start_invoice) params.set('start_invoice', form.start_invoice);
    if (form.use_invoice && form.end_invoice) params.set('end_invoice', form.end_invoice);
    if (form.use_date && form.start_date) params.set('start_date', form.start_date);
    if (form.use_date && form.end_date) params.set('end_date', form.end_date);
    params.set('buffer_percent', form.buffer_percent);
    try {
      const r = await get(`/gold-purchase/preview?${params}`);
      setPreview(r.data || r);
    } catch (e) {
      setPreview(null);
    } finally { setLoadingPreview(false); }
  }, [form]);

  useEffect(() => {
    const t = setTimeout(fetchPreview, 350);
    return () => clearTimeout(t);
  }, [fetchPreview]);

  const save = async () => {
    if (!form.name.trim()) { toast.error('Name the period'); return; }
    if (!form.use_invoice && !form.use_date) { toast.error('Pick at least one filter'); return; }
    setSaving(true);
    try {
      const payload = { name: form.name.trim(), buffer_percent: parseFloat(form.buffer_percent) };
      if (form.use_invoice) {
        if (form.start_invoice) payload.start_invoice = parseInt(form.start_invoice);
        if (form.end_invoice) payload.end_invoice = parseInt(form.end_invoice);
      }
      if (form.use_date) {
        if (form.start_date) payload.start_date = form.start_date;
        if (form.end_date) payload.end_date = form.end_date;
      }
      const r = await post('/gold-purchase/periods', payload);
      toast.success(`Period "${form.name}" saved`);
      onDone(r.data || r);
    } catch (e) { toast.error(e?.sanitizedMessage || 'Failed to create period'); }
    finally { setSaving(false); }
  };

  const snap = preview?.snapshot;

  return (
    <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/40 backdrop-blur-sm overflow-y-auto py-4" onClick={onClose}>
      <div className="bg-card rounded-t-2xl md:rounded-card w-full max-w-2xl p-5 shadow-card-lg my-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <div className="font-bold text-stone-900 dark:text-stone-100 text-lg">New Reconciliation Period</div>
          <button onClick={onClose}><X size={18} className="text-stone-500 dark:text-stone-400" /></button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1 block">Period Name *</label>
            <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. April 2026"
              className="w-full border-2 border-stone-200 rounded-xl px-3 py-2.5 text-sm font-semibold focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
          </div>

          {/* Date range filter */}
          <div className={`border-2 rounded-xl p-3 transition-colors ${form.use_date ? 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.1)]' : 'border-stone-200'}`}>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.use_date} onChange={e => setForm({ ...form, use_date: e.target.checked })}
                className="w-4 h-4 accent-green-600" />
              <span className="text-sm font-semibold text-stone-800 dark:text-stone-100 flex items-center gap-1.5"><Calendar size={14} /> Filter by Date Range</span>
            </label>
            {form.use_date && (
              <div className="grid grid-cols-2 gap-2 mt-3">
                <input type="date" value={form.start_date} onChange={e => setForm({ ...form, start_date: e.target.value })}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
                <input type="date" value={form.end_date} onChange={e => setForm({ ...form, end_date: e.target.value })}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
              </div>
            )}
          </div>

          {/* Invoice range filter */}
          <div className={`border-2 rounded-xl p-3 transition-colors ${form.use_invoice ? 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.1)]' : 'border-stone-200'}`}>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.use_invoice} onChange={e => setForm({ ...form, use_invoice: e.target.checked })}
                className="w-4 h-4 accent-green-600" />
              <span className="text-sm font-semibold text-stone-800 dark:text-stone-100 flex items-center gap-1.5"><Hash size={14} /> Filter by Invoice Number Range</span>
            </label>
            {form.use_invoice && (
              <div className="grid grid-cols-2 gap-2 mt-3">
                <input type="number" placeholder="From #" value={form.start_invoice} onChange={e => setForm({ ...form, start_invoice: e.target.value })}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
                <input type="number" placeholder="To #" value={form.end_invoice} onChange={e => setForm({ ...form, end_invoice: e.target.value })}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
              </div>
            )}
          </div>

          {/* Cash buffer slider */}
          <div className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-2 border-[#D9C9A8] dark:border-[#4A3D2A] rounded-xl p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold text-stone-800 dark:text-stone-100">Cash Buffer (kept at shop)</span>
              <span className="text-sm font-bold text-[#7A591D] dark:text-[#C89B4B]">{form.buffer_percent}%</span>
            </div>
            <input type="range" min="0" max="50" step="1" value={form.buffer_percent}
              onChange={e => setForm({ ...form, buffer_percent: e.target.value })}
              className="w-full accent-[#B58A3A]" />
            <p className="text-[10px] text-[#7A591D] dark:text-[#C89B4B] mt-1">Default 10% — kept at shop for daily expenses, the rest is suggested for bank deposit.</p>
          </div>

          {/* Live preview */}
          <div className="bg-primary rounded-xl p-4 text-white">
            <div className="text-[10px] uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-2 flex items-center gap-1">
              <TrendingUp size={11} /> Live Preview
              {loadingPreview && <RefreshCw size={10} className="animate-spin ml-auto" />}
            </div>
            {!preview && !loadingPreview && <div className="text-xs text-stone-500 dark:text-stone-400 py-3">Pick a filter above to see breakdown</div>}
            {snap && (
              <div className="space-y-2 text-xs">
                <div className="flex justify-between"><span className="text-stone-500 dark:text-stone-400">Invoices matched</span><span className="font-bold">{snap.invoice_count}</span></div>
                <div className="flex justify-between"><span className="text-stone-500 dark:text-stone-400">Total Sales</span><span className="font-bold text-[hsl(var(--success))]">{fmtL(snap.total_sales)}</span></div>
                <div className="flex justify-between"><span className="text-stone-500 dark:text-stone-400">Cash Collected</span><span className="font-bold text-[#7A591D] dark:text-[#C89B4B]">{fmtL(snap.total_cash)}</span></div>
                <div className="flex justify-between"><span className="text-stone-500 dark:text-stone-400">Online (UPI/Card/Bank/Cheque/Adv)</span><span className="font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{fmtL(snap.total_online)}</span></div>
                <div className="flex justify-between"><span className="text-stone-500 dark:text-stone-400">Output GST (3%)</span><span className="font-bold">{fmtL(snap.output_gst)}</span></div>
                <div className="border-t border-stone-700 my-2" />
                <div className="flex justify-between"><span className="text-[#7A591D] dark:text-[#C89B4B] font-semibold">Suggested Bank Deposit</span><span className="font-bold text-[hsl(var(--success))]">{fmtL(preview.suggested_deposit)}</span></div>
                <div className="flex justify-between text-[10px] text-stone-500 dark:text-stone-400"><span>Buffer kept at shop</span><span>{fmtL(preview.buffer_amount)}</span></div>
              </div>
            )}
          </div>

          <button onClick={save} disabled={saving || !preview}
            className="w-full bg-[hsl(var(--success))] text-white py-3 rounded-xl font-semibold text-sm disabled:opacity-50 flex items-center justify-center gap-2">
            <CheckCircle size={16} /> {saving ? 'Saving...' : 'Save Period (frozen snapshot)'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Period Detail View ───────────────────────────────────────────────────────
function PeriodDetail({ period, onBack, onRefresh }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [bufferDraft, setBufferDraft] = useState(period.buffer_percent || 10);
  const [showAddDeposit, setShowAddDeposit] = useState(false);
  const [showAddPurchase, setShowAddPurchase] = useState(false);

  // Invoice panel state
  const [periodInvoices, setPeriodInvoices] = useState([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('summary'); // 'summary' | 'invoices'
  const [recomputing, setRecomputing] = useState(false);
  const [showAddInvoice, setShowAddInvoice] = useState(false);
  const [invSearch, setInvSearch] = useState('');
  const [invSearchResults, setInvSearchResults] = useState([]);
  const [invSearching, setInvSearching] = useState(false);

  const fetchDetail = useCallback(async () => {
    setLoading(true);
    try {
      const r = await get(`/gold-purchase/periods/${period.id}`);
      const d = r.data || r;
      setDetail(d);
      setBufferDraft(d.period?.buffer_percent || 10);
    } catch { toast.error('Failed to load detail'); }
    finally { setLoading(false); }
  }, [period.id]);

  useEffect(() => { fetchDetail(); }, [fetchDetail]);

  const fetchPeriodInvoices = useCallback(async () => {
    setInvoicesLoading(true);
    try {
      const r = await get(`/gold-purchase/periods/${period.id}/invoices`);
      setPeriodInvoices((r.data || r).invoices || []);
    } catch { toast.error('Failed to load invoices'); }
    finally { setInvoicesLoading(false); }
  }, [period.id]);

  useEffect(() => {
    if (activeTab === 'invoices') fetchPeriodInvoices();
  }, [activeTab, fetchPeriodInvoices]);

  // Recompute snapshot from current include/exclude state, then reload
  const recompute = async () => {
    setRecomputing(true);
    try {
      await post(`/gold-purchase/periods/${period.id}/recompute`, {});
      await fetchDetail();
      await fetchPeriodInvoices();
      toast.success('Snapshot recomputed');
    } catch (e) { toast.error(e?.sanitizedMessage || 'Recompute failed'); }
    finally { setRecomputing(false); }
  };

  // Toggle a single invoice included/excluded
  const toggleInvoice = async (inv) => {
    if (!detail) return;
    const p = detail.period;
    const excludedNow = p.excluded_invoice_ids || [];
    const extraNow = p.extra_invoice_ids || [];
    let newExcluded, newExtra;

    if (inv.included) {
      // Currently included → exclude it
      newExcluded = [...new Set([...excludedNow, inv.id])];
      newExtra = extraNow;
    } else {
      // Currently excluded → re-include
      newExcluded = excludedNow.filter(id => id !== inv.id);
      newExtra = extraNow;
    }

    // Capture scroll before any re-render so we can restore it after
    const savedScroll = window.scrollY;

    try {
      await put(`/gold-purchase/periods/${period.id}`, {
        excluded_invoice_ids: newExcluded,
        extra_invoice_ids: newExtra,
      });

      // Update local state — liveSnap recomputes instantly from periodInvoices
      // Use flushSync equivalent: batch both state updates before any paint
      setPeriodInvoices(prev => prev.map(i => i.id === inv.id ? { ...i, included: !i.included } : i));
      setDetail(prev => prev ? { ...prev, period: { ...prev.period, excluded_invoice_ids: newExcluded } } : prev);

      // Restore scroll position after React paints (prevents list jumping to top)
      requestAnimationFrame(() => window.scrollTo({ top: savedScroll, behavior: 'instant' }));

      // Persist snapshot to server in background — no fetchDetail() so no extra re-render
      post(`/gold-purchase/periods/${period.id}/recompute`, {}).catch(() => {});
    } catch { toast.error('Failed to update'); }
  };

  // Add an invoice from search results to the period
  const addInvoiceToPeriod = async (inv) => {
    if (!detail) return;
    const p = detail.period;
    const extraNow = p.extra_invoice_ids || [];
    if (extraNow.includes(inv.id) || (p.snapshot?.invoice_ids || []).includes(inv.id)) {
      toast.info('Invoice already in this period');
      return;
    }
    const newExtra = [...new Set([...extraNow, inv.id])];
    try {
      await put(`/gold-purchase/periods/${period.id}`, { extra_invoice_ids: newExtra });
      setDetail(prev => prev ? { ...prev, period: { ...prev.period, extra_invoice_ids: newExtra } } : prev);
      await fetchPeriodInvoices();
      toast.success(`Invoice ${inv.invoice_number || inv.id.slice(0, 8)} added`);
    } catch { toast.error('Failed to add invoice'); }
  };

  // Remove a manually-added invoice completely
  const removeExtraInvoice = async (inv) => {
    if (!detail) return;
    const p = detail.period;
    const newExtra = (p.extra_invoice_ids || []).filter(id => id !== inv.id);
    try {
      await put(`/gold-purchase/periods/${period.id}`, { extra_invoice_ids: newExtra });
      setPeriodInvoices(prev => prev.filter(i => i.id !== inv.id));
      setDetail(prev => prev ? { ...prev, period: { ...prev.period, extra_invoice_ids: newExtra } } : prev);
    } catch { toast.error('Failed to remove invoice'); }
  };

  // Search for invoices to add
  useEffect(() => {
    if (!invSearch.trim() || invSearch.length < 2) { setInvSearchResults([]); return; }
    const t = setTimeout(async () => {
      setInvSearching(true);
      try {
        const r = await get(`/invoices?search=${encodeURIComponent(invSearch)}&status=Finalized&limit=20`);
        setInvSearchResults((r.data || r).invoices || []);
      } catch { setInvSearchResults([]); }
      finally { setInvSearching(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [invSearch]);

  const updateBuffer = async (pct) => {
    try {
      await put(`/gold-purchase/periods/${period.id}`, { buffer_percent: parseFloat(pct) });
      fetchDetail();
    } catch { toast.error('Failed to update buffer'); }
  };

  const deletePeriod = async () => {
    if (!window.confirm(`Delete "${period.name}"? Cash deposits will be removed; supplier purchases will be unlinked.`)) return;
    try {
      await del(`/gold-purchase/periods/${period.id}`);
      toast.success('Period deleted');
      onBack();
    } catch (e) { toast.error(e?.sanitizedMessage || 'Failed to delete'); }
  };

  const deleteDeposit = async (id) => {
    if (!window.confirm('Remove this deposit? The matching Cash Flow entry will also be deleted.')) return;
    try { await del(`/gold-purchase/periods/${period.id}/deposits/${id}`); toast.success('Deposit removed'); fetchDetail(); }
    catch { toast.error('Failed to delete'); }
  };

  const deletePurchase = async (id) => {
    if (!window.confirm('Remove this supplier purchase?')) return;
    try { await del(`/gold-purchase/supplier-purchases/${id}`); toast.success('Purchase removed'); fetchDetail(); }
    catch { toast.error('Failed to delete'); }
  };

  const togglePeriodStatus = async () => {
    const newStatus = (detail?.period?.status === 'closed') ? 'open' : 'closed';
    try {
      await put(`/gold-purchase/periods/${period.id}`, { status: newStatus });
      toast.success(newStatus === 'closed' ? 'Period closed' : 'Period reopened');
      fetchDetail();
    } catch { toast.error('Failed to update'); }
  };

  if (loading || !detail) {
    return <div className="flex items-center justify-center py-20 text-stone-500 dark:text-stone-400"><RefreshCw size={20} className="animate-spin mr-2" />Loading...</div>;
  }

  const p = detail.period;
  const snap = p.snapshot || {};
  const s = detail.summary;
  const isClosed = p.status === 'closed';

  // Real-time computed totals from the current invoice list (no server round-trip needed)
  const liveSnap = periodInvoices.length > 0 ? (() => {
    const inc = periodInvoices.filter(i => i.included);
    return {
      total_sales:   inc.reduce((a, i) => a + (i.grand_total    || 0), 0),
      total_cash:    inc.reduce((a, i) => a + (i.cash_received   || 0), 0),
      total_online:  inc.reduce((a, i) => a + (i.online_received || 0), 0),
      output_gst:    inc.reduce((a, i) => a + (i.output_gst      || 0), 0),
      invoice_count: inc.length,
    };
  })() : null;

  // Prefer live (from invoice list) over stale server snapshot
  const ds = liveSnap || snap;  // ds = displaySnap
  const liveNetGst = ((ds.output_gst ?? snap.output_gst) ?? 0) - (s.input_gst_total ?? 0);

  return (
    <>
      <div className="px-4 md:px-6 py-3 bg-card border-b border-stone-100 flex items-center gap-3">
        <button onClick={onBack} className="p-1.5 rounded-lg hover:bg-stone-100"><ArrowLeft size={16} /></button>
        <div className="flex-1">
          <div className="font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
            {p.name}
            {isClosed && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 dark:text-stone-300 flex items-center gap-1"><Lock size={10}/>CLOSED</span>}
          </div>
          <div className="text-xs text-stone-500 dark:text-stone-400">
            {p.start_date && p.end_date && `${p.start_date} → ${p.end_date}`}
            {p.start_invoice != null && ` · #${p.start_invoice}-${p.end_invoice ?? '∞'}`}
            {' · '}{snap.invoice_count} invoices
          </div>
        </div>
        <button onClick={() => window.open(`${process.env.REACT_APP_BACKEND_URL}/api/gold-purchase/periods/${p.id}/pdf`, '_blank')}
          className="p-2 rounded-lg border border-stone-200 hover:bg-stone-50" title="Print summary">
          <FileText size={14} className="text-stone-600 dark:text-stone-300" />
        </button>
        <button onClick={togglePeriodStatus} className={`text-xs font-semibold px-3 py-1.5 rounded-lg ${isClosed ? 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] border border-[hsl(var(--success)/0.3)]' : 'bg-stone-100 text-stone-600 dark:text-stone-300'}`}>
          {isClosed ? 'Reopen' : 'Close'}
        </button>
        <button onClick={deletePeriod} className="p-2 rounded-lg border border-[hsl(var(--destructive)/0.3)] text-destructive hover:bg-[hsl(var(--destructive)/0.08)]" title="Delete period"><Trash2 size={14} /></button>
      </div>

      {/* ── Tab bar ── */}
      <div className="flex border-b border-stone-200 bg-card px-4 md:px-6">
        {[
          { id: 'summary',  label: 'Summary' },
          { id: 'invoices', label: `Sales Invoices${ds.invoice_count ? ` (${ds.invoice_count})` : ''}` },
        ].map(tab => (
          <button key={tab.id} onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-3 text-sm font-semibold border-b-2 transition-colors -mb-px ${
              activeTab === tab.id
                ? 'border-[hsl(var(--success)/0.3)] text-[hsl(var(--success))]'
                : 'border-transparent text-stone-500 dark:text-stone-400 hover:text-stone-700 dark:hover:text-stone-300'
            }`}>
            {tab.label}
          </button>
        ))}
        {liveSnap && (
          <span className="ml-auto self-center text-[10px] text-[hsl(var(--success))] font-semibold flex items-center gap-1 pr-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[hsl(var(--success))] animate-pulse" />LIVE
          </span>
        )}
      </div>

      <div className="px-4 md:px-6 py-4 pb-24 md:pb-8 space-y-4">
        {/* KPI strip — always visible, uses live values when available */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <div className="bg-[hsl(var(--success)/0.08)] rounded-xl p-3 border border-[hsl(var(--success)/0.3)]">
            <div className="text-[10px] font-bold text-[hsl(var(--success))] uppercase">Total Sales</div>
            <div className="text-lg font-bold text-[hsl(var(--success))] mt-1">{fmtL(ds.total_sales)}</div>
          </div>
          <div className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-xl p-3 border border-[#D9C9A8]">
            <div className="text-[10px] font-bold text-[#7A591D] dark:text-[#C89B4B] uppercase">Cash</div>
            <div className="text-lg font-bold text-[#7A591D] dark:text-[#C89B4B] mt-1">{fmtL(ds.total_cash)}</div>
          </div>
          <div className="bg-[#F1ECE3] dark:bg-[#2A231D] rounded-xl p-3 border border-border">
            <div className="text-[10px] font-bold text-[#5C4A3F] dark:text-[#CBBBA9] uppercase">Online</div>
            <div className="text-lg font-bold text-[#5C4A3F] dark:text-[#CBBBA9] mt-1">{fmtL(ds.total_online)}</div>
          </div>
          <div className="bg-[#F1ECE3] dark:bg-[#2A231D] rounded-xl p-3 border border-border">
            <div className="text-[10px] font-bold text-[#5C4A3F] dark:text-[#CBBBA9] uppercase">Output GST</div>
            <div className="text-lg font-bold text-[#5C4A3F] dark:text-[#CBBBA9] mt-1">{fmtL(ds.output_gst || snap.output_gst)}</div>
          </div>
        </div>

        {activeTab === 'summary' && (<>

        {/* Cash deposit panel */}
        <div className="bg-card rounded-card border border-stone-100 shadow-card p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2"><Wallet size={16} className="text-[#7A591D] dark:text-[#C89B4B]" /> Cash Deposit Plan</div>
            {!isClosed && (
              <button onClick={() => setShowAddDeposit(true)}
                className="flex items-center gap-1 bg-[hsl(var(--success))] text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
                <Plus size={11} /> Record Deposit
              </button>
            )}
          </div>

          <div className="bg-stone-50 rounded-xl p-3 mb-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-stone-600 dark:text-stone-300">Buffer kept at shop</span>
              <span className="text-sm font-bold text-[#7A591D] dark:text-[#C89B4B]">{bufferDraft}% = {fmt(snap.total_cash * bufferDraft / 100)}</span>
            </div>
            <input type="range" min="0" max="50" step="1" value={bufferDraft}
              onChange={e => setBufferDraft(Number(e.target.value))}
              onMouseUp={e => updateBuffer(e.target.value)}
              onTouchEnd={e => updateBuffer(e.target.value)}
              disabled={isClosed}
              className="w-full accent-[#B58A3A]" />
            <div className="grid grid-cols-3 gap-2 mt-3 text-xs">
              <div><div className="text-stone-500 dark:text-stone-400">Cash collected</div><div className="font-bold text-stone-800 dark:text-stone-100">{fmt(snap.total_cash)}</div></div>
              <div><div className="text-stone-500 dark:text-stone-400">Suggested deposit</div><div className="font-bold text-[hsl(var(--success))]">{fmt(snap.total_cash * (1 - bufferDraft / 100))}</div></div>
              <div><div className="text-stone-500 dark:text-stone-400">Already deposited</div><div className="font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{fmt(s.deposited_total)}</div></div>
            </div>
            {s.remaining_to_deposit > 0.5 ? (
              <div className="mt-2 pt-2 border-t border-stone-200 text-sm font-bold text-[#7A591D] dark:text-[#C89B4B]">
                ⚠️ Still to deposit: {fmt(s.remaining_to_deposit)}
              </div>
            ) : (
              <div className="mt-2 pt-2 border-t border-stone-200 text-sm font-bold text-[hsl(var(--success))] flex items-center gap-1">
                <CheckCircle size={14} /> All cash deposited
              </div>
            )}
          </div>

          {detail.deposits.length === 0 ? (
            <div className="text-center py-4 text-sm text-stone-500 dark:text-stone-400">No deposits recorded yet</div>
          ) : (
            <div className="space-y-2">
              {detail.deposits.map(d => (
                <div key={d.id} className="flex items-center justify-between p-2 bg-stone-50 rounded-lg">
                  <div>
                    <div className="text-sm font-semibold text-stone-800 dark:text-stone-100">{fmt(d.amount)}</div>
                    <div className="text-[10px] text-stone-500 dark:text-stone-400">
                      {new Date(d.deposit_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      {d.bank_account && ` · ${d.bank_account}`}
                      {d.reference && ` · ${d.reference}`}
                    </div>
                  </div>
                  {!isClosed && (
                    <button onClick={() => deleteDeposit(d.id)} className="text-destructive hover:text-destructive"><Trash2 size={12} /></button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Supplier purchases */}
        <div className="bg-card rounded-card border border-stone-100 shadow-card p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2"><Building2 size={16} className="text-[#5C4A3F] dark:text-[#CBBBA9]" /> Supplier Purchases (Input GST)</div>
            {!isClosed && (
              <button onClick={() => setShowAddPurchase(true)}
                className="flex items-center gap-1 bg-[hsl(var(--success))] text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
                <Plus size={11} /> Log Purchase
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs mb-3 p-3 bg-[#F1ECE3] dark:bg-[#2A231D] rounded-xl border border-border">
            <div><div className="text-[#5C4A3F] dark:text-[#CBBBA9] font-medium">Total Paid</div><div className="font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{fmt(s.purchase_paid_total)}</div></div>
            <div><div className="text-[#5C4A3F] dark:text-[#CBBBA9] font-medium">Taxable Amount</div><div className="font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{fmt(s.input_taxable_total)}</div></div>
            <div><div className="text-[#5C4A3F] dark:text-[#CBBBA9] font-medium">Input GST</div><div className="font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{fmt(s.input_gst_total)}</div></div>
          </div>

          {detail.supplier_purchases.length === 0 ? (
            <div className="text-center py-6 text-sm text-stone-500 dark:text-stone-400">
              <Coins size={28} className="mx-auto mb-2 opacity-40" />
              No purchases logged for this period yet
            </div>
          ) : (
            <div className="space-y-2">
              {detail.supplier_purchases.map(p => (
                <div key={p.id} className="flex items-center justify-between p-2.5 bg-stone-50 rounded-lg">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-stone-800 dark:text-stone-100 truncate">{p.supplier_name}</div>
                    <div className="text-[10px] text-stone-500 dark:text-stone-400">
                      {new Date(p.invoice_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      {p.invoice_number && ` · ${p.invoice_number}`}
                      {' · GST: '}<span className="text-[#5C4A3F] dark:text-[#CBBBA9] font-semibold">{fmt(p.total_gst)}</span>
                    </div>
                  </div>
                  <div className="text-right mr-2">
                    <div className="text-sm font-bold text-stone-800 dark:text-stone-100">{fmt(p.amount_paid)}</div>
                    <div className="text-[10px] text-stone-500 dark:text-stone-400">paid</div>
                  </div>
                  {!isClosed && (
                    <button onClick={() => deletePurchase(p.id)} className="text-destructive hover:text-destructive"><Trash2 size={12} /></button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Net GST Payable hero — live */}
        <div className={`rounded-card p-5 text-white shadow-lg ${liveNetGst > 0 ? 'bg-[#B58A3A]' : 'bg-[hsl(var(--success))]'}`}>
          <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">Net GST Payable{liveSnap ? ' · LIVE' : ''}</div>
          <div className="text-3xl font-extrabold mt-1">{fmt(liveNetGst)}</div>
          <div className="text-xs opacity-90 mt-2">
            Output GST {fmt(ds.output_gst || snap.output_gst)} − Input GST {fmt(s.input_gst_total)}
          </div>
          {liveNetGst > 0 && (
            <div className="text-[10px] opacity-80 mt-2 flex items-center gap-1">
              <AlertCircle size={11} /> Buy more gold from suppliers to reduce this liability
            </div>
          )}
        </div>

        </>)} {/* end summary tab */}

        {/* ── Invoices tab ── */}
        {activeTab === 'invoices' && (
        <div className="bg-card rounded-card border border-stone-100 shadow-card">
          {/* Tab header */}
          <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-stone-100">
            <div className="font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
              <FileText size={16} className="text-[hsl(var(--success))]" />
              Sales Invoices
              {liveSnap && <span className="text-xs font-normal text-[hsl(var(--success))]">· {liveSnap.invoice_count} included</span>}
            </div>
            {!isClosed && (
              <button
                onClick={() => { setShowAddInvoice(true); setInvSearch(''); setInvSearchResults([]); }}
                className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg bg-[hsl(var(--success))] text-white">
                <Plus size={11} /> Add Invoice
              </button>
            )}
          </div>

          <div className="p-4">
            {invoicesLoading ? (
              <div className="text-center py-8 text-sm text-stone-500 dark:text-stone-400 flex items-center justify-center gap-2">
                <RefreshCw size={14} className="animate-spin" /> Loading invoices…
              </div>
            ) : periodInvoices.length === 0 ? (
              <div className="text-center py-8 text-sm text-stone-500 dark:text-stone-400">No invoices in this period</div>
            ) : (
              <>
              {/* ── Live summary dashboard ── */}
              {liveSnap && (
                <div className="mb-4 space-y-2">

                  {/* Row 1 — Sales vs Purchases (the two big numbers) */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-[hsl(var(--success)/0.08)] border border-[hsl(var(--success)/0.3)] rounded-xl p-3">
                      <div className="text-[9px] font-bold uppercase tracking-wider text-[hsl(var(--success))] flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-[hsl(var(--success))] animate-pulse" /> Sales · LIVE
                      </div>
                      <div className="text-xl font-extrabold text-[hsl(var(--success))] mt-0.5 tabular-nums">{fmtL(liveSnap.total_sales)}</div>
                      <div className="text-[10px] text-[hsl(var(--success))] mt-0.5">{liveSnap.invoice_count} invoice{liveSnap.invoice_count !== 1 ? 's' : ''} incl. GST</div>
                    </div>
                    <div className="bg-[#F1ECE3] dark:bg-[#2A231D] border border-border rounded-xl p-3">
                      <div className="text-[9px] font-bold uppercase tracking-wider text-[#5C4A3F] dark:text-[#CBBBA9]">Purchases</div>
                      <div className="text-xl font-extrabold text-[#5C4A3F] dark:text-[#CBBBA9] mt-0.5 tabular-nums">{fmtL(s.purchase_paid_total || 0)}</div>
                      <div className="text-[10px] text-[#5C4A3F] dark:text-[#CBBBA9] mt-0.5">Input GST: {fmt(s.input_gst_total)}</div>
                    </div>
                  </div>

                  {/* Row 2 — Cash / Online / Output GST breakdown */}
                  <div className="grid grid-cols-3 gap-2 p-3 bg-stone-50 rounded-xl border border-stone-100 text-xs">
                    <div>
                      <div className="text-[9px] text-stone-500 dark:text-stone-400 uppercase font-bold">Cash</div>
                      <div className="font-bold text-[#7A591D] dark:text-[#C89B4B]">{fmt(liveSnap.total_cash)}</div>
                      <div className="text-[9px] text-stone-500 dark:text-stone-400">incl. advance</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-stone-500 dark:text-stone-400 uppercase font-bold">Online</div>
                      <div className="font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{fmt(liveSnap.total_online)}</div>
                      <div className="text-[9px] text-stone-500 dark:text-stone-400">incl. advance</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-stone-500 dark:text-stone-400 uppercase font-bold">Output GST</div>
                      <div className="font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{fmt(liveSnap.output_gst)}</div>
                      <div className="text-[9px] text-stone-500 dark:text-stone-400">CGST+SGST</div>
                    </div>
                  </div>

                  {/* Row 3 — Net GST Payable hero */}
                  <div className={`rounded-xl p-3 text-white flex items-center justify-between ${liveNetGst > 0 ? 'bg-[#B58A3A]' : 'bg-[hsl(var(--success))]'}`}>
                    <div>
                      <div className="text-[9px] font-bold uppercase tracking-wider opacity-80">Net GST Payable · LIVE</div>
                      <div className="text-2xl font-extrabold leading-tight tabular-nums">{fmt(liveNetGst)}</div>
                      <div className="text-[10px] opacity-80 mt-0.5">
                        Output {fmt(liveSnap.output_gst)} − Input {fmt(s.input_gst_total)}
                      </div>
                    </div>
                    <div className="text-right shrink-0 ml-4 text-[10px] opacity-90 space-y-1">
                      <div><div className="opacity-70 uppercase text-[9px]">Invoices</div><div className="font-bold text-base">{liveSnap.invoice_count}</div></div>
                      <div><div className="opacity-70 uppercase text-[9px]">Input GST</div><div className="font-bold text-base">{fmt(s.input_gst_total)}</div></div>
                    </div>
                  </div>
                </div>
              )}
              <div className="text-[10px] text-stone-500 dark:text-stone-400 mb-2">
                Tick/untick to include or exclude — all numbers update instantly.
              </div>
              {/* Invoice list header */}
              <div className="grid grid-cols-[auto_1fr_auto_auto_auto] gap-x-2 px-2 pb-1 border-b border-stone-100 text-[9px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                <span />
                <span>Invoice</span>
                <span className="text-right text-[#7A591D] dark:text-[#C89B4B]">Cash</span>
                <span className="text-right text-[#5C4A3F] dark:text-[#CBBBA9]">Online</span>
                <span className="text-right">Total</span>
              </div>
                <div className="space-y-0.5 max-h-[420px] overflow-y-auto pr-0.5">
                  <div className="text-[10px] text-stone-500 dark:text-stone-400 py-1 px-1">
                    Tick/untick to include or exclude. <strong>Recalculate</strong> to save.
                    Cash = Cash + Old Gold (incl. advance). Online = UPI/Card/Bank/Cheque (incl. advance).
                  </div>
                  {periodInvoices.map(inv => {
                    const hasDue = (inv.balance_due || 0) > 0.5;
                    const cashAmt = inv.cash_received || 0;
                    const onlineAmt = inv.online_received || 0;
                    const total = inv.grand_total || 0;
                    return (
                      <div key={inv.id}
                        className={`rounded-xl border transition-colors cursor-pointer ${
                          inv.included
                            ? 'border-stone-100 hover:border-[hsl(var(--success)/0.3)] hover:bg-[hsl(var(--success)/0.1)]'
                            : 'border-stone-100 bg-stone-50 opacity-50 hover:opacity-70'
                        }`}
                        onClick={() => !isClosed && toggleInvoice(inv)}>
                        <div className="flex items-center gap-2 px-2.5 pt-2.5 pb-1.5">
                          {/* Checkbox */}
                          <div className={`shrink-0 ${inv.included ? 'text-[hsl(var(--success))]' : 'text-stone-300'}`}>
                            {inv.included ? <SquareCheck size={15} /> : <Square size={15} />}
                          </div>

                          {/* Invoice number + badges */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[11px] font-mono font-bold text-stone-800 dark:text-stone-100">
                                {inv.invoice_number || inv.id.slice(-6)}
                              </span>
                              {inv.is_extra && (
                                <span className="text-[8px] bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] px-1 py-0.5 rounded font-bold">ADDED</span>
                              )}
                              {!inv.included && (
                                <span className="text-[8px] bg-stone-200 text-stone-500 dark:text-stone-400 px-1 py-0.5 rounded font-bold">EXCL</span>
                              )}
                              {hasDue && (
                                <span className="text-[8px] bg-[hsl(var(--destructive)/0.08)] text-destructive px-1 py-0.5 rounded font-bold">
                                  DUE {fmt(inv.balance_due)}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-stone-500 dark:text-stone-400 truncate">{inv.customer_name}</div>
                          </div>

                          {/* Grand total */}
                          <div className="text-[11px] font-bold text-stone-700 dark:text-stone-300 shrink-0">{fmt(total)}</div>

                          {/* Remove button for extra invoices */}
                          {!isClosed && inv.is_extra && (
                            <button
                              onClick={e => { e.stopPropagation(); removeExtraInvoice(inv); }}
                              className="text-destructive hover:text-destructive shrink-0 ml-0.5" title="Remove">
                              <X size={11} />
                            </button>
                          )}
                        </div>

                        {/* Cash / Online payment bar */}
                        {(cashAmt > 0 || onlineAmt > 0) && (
                          <div className="px-2.5 pb-2">
                            <div className="flex items-center gap-3 text-[10px]">
                              {cashAmt > 0 && (
                                <span className="flex items-center gap-1 text-[#7A591D] dark:text-[#C89B4B] font-semibold">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#B58A3A] shrink-0" />
                                  Cash {fmt(cashAmt)}
                                </span>
                              )}
                              {onlineAmt > 0 && (
                                <span className="flex items-center gap-1 text-[#5C4A3F] dark:text-[#CBBBA9] font-semibold">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#F1ECE3] dark:bg-[#2A231D] shrink-0" />
                                  Online {fmt(onlineAmt)}
                                </span>
                              )}
                              {inv.advance_amount > 0 && (
                                <span className="text-stone-500 dark:text-stone-400 italic">
                                  (incl. ₹{Math.round(inv.advance_amount / 1000)}K adv)
                                </span>
                              )}
                            </div>
                            {/* Visual proportion bar */}
                            {(cashAmt > 0 || onlineAmt > 0) && (() => {
                              const total2 = cashAmt + onlineAmt;
                              const cashPct = Math.round((cashAmt / total2) * 100);
                              return (
                                <div className="flex h-1 rounded-full overflow-hidden mt-1 bg-stone-100">
                                  {cashPct > 0 && <div className="bg-[#B58A3A]" style={{ width: `${cashPct}%` }} />}
                                  {cashPct < 100 && <div className="bg-blue-400 flex-1" />}
                                </div>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Add Invoice Modal */}
      {showAddInvoice && (
        <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/40 backdrop-blur-sm" onClick={() => setShowAddInvoice(false)}>
          <div className="bg-card rounded-t-2xl md:rounded-card w-full max-w-md p-5 shadow-card-lg" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <div className="font-bold text-stone-900 dark:text-stone-100">Add Invoice to Period</div>
              <button onClick={() => setShowAddInvoice(false)}><X size={18} className="text-stone-500 dark:text-stone-400" /></button>
            </div>
            <div className="relative mb-3">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" />
              <input
                autoFocus
                value={invSearch}
                onChange={e => setInvSearch(e.target.value)}
                placeholder="Search by customer name or invoice number…"
                className="w-full pl-8 pr-3 py-2.5 border-2 border-stone-200 rounded-xl text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]"
              />
              {invSearching && <RefreshCw size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400 animate-spin" />}
            </div>
            {invSearch.length >= 2 && invSearchResults.length === 0 && !invSearching && (
              <div className="text-center py-4 text-sm text-stone-500 dark:text-stone-400">No invoices found</div>
            )}
            {invSearch.length < 2 && (
              <div className="text-center py-4 text-xs text-stone-500 dark:text-stone-400">Type at least 2 characters to search</div>
            )}
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {invSearchResults.map(inv => {
                const alreadyIn = periodInvoices.some(pi => pi.id === inv.id);
                return (
                  <div key={inv.id} className={`flex items-center gap-3 p-2.5 rounded-xl border ${alreadyIn ? 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)]' : 'border-stone-100 hover:border-[hsl(var(--success)/0.3)] hover:bg-[hsl(var(--success)/0.08)] cursor-pointer'}`}
                    onClick={() => !alreadyIn && addInvoiceToPeriod(inv)}>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-stone-800 dark:text-stone-100 flex items-center gap-2">
                        <span className="font-mono">{inv.invoice_number || '—'}</span>
                        {alreadyIn && <span className="text-[9px] bg-green-200 text-[hsl(var(--success))] px-1.5 rounded font-bold">IN PERIOD</span>}
                      </div>
                      <div className="text-[10px] text-stone-500 dark:text-stone-400 truncate">{inv.customer_name}</div>
                      <div className="text-[10px] text-stone-500 dark:text-stone-400">{inv.created_at ? new Date(inv.created_at).toLocaleDateString('en-IN') : ''}</div>
                    </div>
                    <div className="text-xs font-bold text-stone-700 dark:text-stone-300 shrink-0">{fmt(inv.grand_total)}</div>
                    {!alreadyIn && <Plus size={14} className="text-[hsl(var(--success))] shrink-0" />}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {showAddDeposit && (
        <AddDepositModal period={p} suggested={s.remaining_to_deposit}
          onClose={() => setShowAddDeposit(false)}
          onDone={() => { setShowAddDeposit(false); fetchDetail(); }} />
      )}
      {showAddPurchase && (
        <AddPurchaseModal period={p}
          onClose={() => setShowAddPurchase(false)}
          onDone={() => { setShowAddPurchase(false); fetchDetail(); }} />
      )}
    </>
  );
}

// ─── Period List ──────────────────────────────────────────────────────────────
function PeriodList({ periods, loading, onSelect, onCreate }) {
  return (
    <div className="px-4 md:px-6 py-4 pb-24 md:pb-8">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="font-display font-bold text-stone-900 dark:text-stone-100 text-xl">Reconciliation Periods</h1>
          <p className="text-xs text-stone-500 dark:text-stone-400">Monthly cash deposit plan + GST input/output tracking</p>
        </div>
        <button onClick={onCreate} className="flex items-center gap-2 bg-[hsl(var(--success))] text-white px-4 py-2 rounded-xl text-sm font-semibold">
          <Plus size={14} /> New Period
        </button>
      </div>

      {loading && (
        <div className="flex items-center justify-center py-16 text-stone-500 dark:text-stone-400">
          <RefreshCw size={18} className="animate-spin mr-2" /> Loading...
        </div>
      )}

      {!loading && periods.length === 0 && (
        <div className="text-center py-16 text-stone-500 dark:text-stone-400 bg-card rounded-card border border-stone-100 shadow-card">
          <Receipt size={36} className="mx-auto mb-3 opacity-40" />
          <div className="text-sm font-medium">No periods saved yet</div>
          <div className="text-xs mt-1">Create one for this month to plan cash deposits + track GST</div>
          <button onClick={onCreate} className="mt-4 inline-flex items-center gap-2 bg-[hsl(var(--success))] text-white text-sm font-semibold px-4 py-2 rounded-xl">
            <Plus size={14} /> Create First Period
          </button>
        </div>
      )}

      <div className="space-y-3">
        {periods.map(p => {
          const snap = p.snapshot || {};
          const isClosed = p.status === 'closed';
          return (
            <button key={p.id} onClick={() => onSelect(p)}
              className={`w-full text-left bg-white rounded-card border shadow-sm p-4 hover:border-[hsl(var(--success)/0.3)] hover:shadow-card transition-colors ${isClosed ? 'border-stone-200 opacity-90' : 'border-stone-100'}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <div className="font-bold text-stone-900 dark:text-stone-100">{p.name}</div>
                    {isClosed
                      ? <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 dark:text-stone-300 flex items-center gap-1"><Lock size={9} />CLOSED</span>
                      : <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]">OPEN</span>
                    }
                  </div>
                  <div className="text-xs text-stone-500 dark:text-stone-400">
                    {p.start_date && p.end_date && `${p.start_date} → ${p.end_date}`}
                    {p.start_invoice != null && ` · #${p.start_invoice}-${p.end_invoice ?? '∞'}`}
                  </div>
                  <div className="text-[10px] text-stone-500 dark:text-stone-400 mt-1">{snap.invoice_count} invoices · {fmtL(snap.total_sales)} sales</div>
                </div>
                <ChevronRight size={16} className="text-stone-500 dark:text-stone-400 flex-shrink-0 mt-1" />
              </div>
              <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-stone-50">
                <div>
                  <div className="text-[9px] text-stone-500 dark:text-stone-400 uppercase">Cash</div>
                  <div className="text-xs font-bold text-[#7A591D] dark:text-[#C89B4B]">{fmtL(snap.total_cash)}</div>
                </div>
                <div>
                  <div className="text-[9px] text-stone-500 dark:text-stone-400 uppercase">Online</div>
                  <div className="text-xs font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{fmtL(snap.total_online)}</div>
                </div>
                <div>
                  <div className="text-[9px] text-stone-500 dark:text-stone-400 uppercase">Output GST</div>
                  <div className="text-xs font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{fmtL(snap.output_gst)}</div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
export default function GoldPurchase() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [periods, setPeriods] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedPeriod, setSelectedPeriod] = useState(null);
  const [showCreate, setShowCreate] = useState(false);

  const fetchPeriods = useCallback(async () => {
    setLoading(true);
    try {
      const r = await get('/gold-purchase/periods');
      const data = r.data || r;
      setPeriods(data.periods || []);
    } catch { toast.error('Failed to load periods'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchPeriods(); }, [fetchPeriods]);

  // Admin-only guard
  if (user && user.role !== 'admin') {
    return (
      <AppLayout>
        <BillingPipeline active="gold-purchase" />
        <div className="flex flex-col items-center justify-center py-20 text-stone-500 dark:text-stone-400">
          <Lock size={32} className="mb-3 opacity-50" />
          <div className="text-sm font-medium">Admin only</div>
          <div className="text-xs mt-1">This module contains sensitive financial data</div>
          <button onClick={() => navigate('/')} className="mt-4 text-xs text-[hsl(var(--success))] font-semibold">← Back to Dashboard</button>
        </div>
        <BottomNavigation />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <BillingPipeline active="gold-purchase" />
      {selectedPeriod ? (
        <PeriodDetail
          period={selectedPeriod}
          onBack={() => { setSelectedPeriod(null); fetchPeriods(); }}
          onRefresh={fetchPeriods}
        />
      ) : (
        <PeriodList
          periods={periods}
          loading={loading}
          onSelect={setSelectedPeriod}
          onCreate={() => setShowCreate(true)}
        />
      )}
      {showCreate && (
        <CreatePeriodModal
          onClose={() => setShowCreate(false)}
          onDone={(newPeriod) => { setShowCreate(false); fetchPeriods(); setSelectedPeriod(newPeriod); }}
        />
      )}
      <BottomNavigation />
    </AppLayout>
  );
}
