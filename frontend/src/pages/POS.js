import React, { useState, useEffect, useRef, useCallback } from 'react';
import { get, post, put } from '../utils/api';
import {
  ScanLine, X, Printer, Plus, Trash2, CheckCircle, Search,
  User, ShoppingBag, CreditCard, ChevronRight, ChevronLeft,
  Diamond, Sparkles, Phone, MapPin, FileText, Percent, Tag,
  AlertCircle, Check, Loader2
} from 'lucide-react';
import { toast } from 'sonner';

// ─── Constants ───────────────────────────────────────────────────────────────

const PURITY_OPTIONS = ['24K', '22K', '20K', '18K', '14K', 'Silver', 'Platinum'];

const ADDON_TYPES = [
  { type: 'Diamond', icon: Diamond, hasWeight: true, hasQty: true, defaultRate: 0, label: 'Diamond' },
  { type: 'Rhodium', icon: Sparkles, hasWeight: false, hasQty: false, defaultRate: 0, label: 'Rhodium' },
  { type: 'Kundan', icon: Sparkles, hasWeight: true, hasQty: true, defaultRate: 0, label: 'Kundan' },
  { type: 'Hallmark', icon: Tag, hasWeight: false, hasQty: true, defaultRate: 45, label: 'Hallmark (HM)' },
  { type: 'Other', icon: Plus, hasWeight: false, hasQty: false, defaultRate: 0, label: 'Other Charge' },
];

const EMPTY_ADDON = { addon_type: '', label: '', quantity: 1, weight: 0, rate: 0, amount: 0 };

const EMPTY_ITEM = {
  description: '', sub_description: '', huid: '', qty: 1, hsn: '7113', purity: '22K',
  gross_weight: '', less_weight: '', net_weight: '',
  metal_rate: '', metal_value: 0,
  making_charge_type: 'Fixed', making_charge_rate: '',
  making_charge_amount: 0,
  addons: [],
  addons_total: 0,
  is_unstock: false, // off-book item, skip inventory
  cgst_amount: 0, sgst_amount: 0, total_value: 0,
};

const EMPTY_CUSTOMER = {
  name: '', whatsapp: '', phone: '', address: '',
  city: '', state: 'Gujarat', village: '', pincode: '',
  aadhar: '', pan: '',
};

const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka',
  'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
  'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Delhi', 'Jammu & Kashmir', 'Ladakh', 'Puducherry', 'Chandigarh',
  'Dadra & Nagar Haveli', 'Daman & Diu', 'Lakshadweep', 'Andaman & Nicobar',
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function calcItem(item) {
  const nw = parseFloat(item.net_weight) || 0;
  const rate = parseFloat(item.metal_rate) || 0;
  const metalValue = nw * rate;

  let makingAmt = 0;
  const makingRate = parseFloat(item.making_charge_rate) || 0;
  if (item.making_charge_type === 'Fixed') makingAmt = makingRate;
  else if (item.making_charge_type === '/g') makingAmt = makingRate * nw;
  else if (item.making_charge_type === '%') makingAmt = (makingRate / 100) * metalValue;

  const addonsTotal = (item.addons || []).reduce((s, a) => s + (parseFloat(a.amount) || 0), 0);
  const subtotal = metalValue + makingAmt + addonsTotal;
  const cgst = subtotal * 0.015;
  const sgst = subtotal * 0.015;
  const total = subtotal + cgst + sgst;

  return {
    ...item,
    metal_value: metalValue,
    making_charge_amount: makingAmt,
    addons_total: addonsTotal,
    stone_charge: addonsTotal, // backward compat
    cgst_amount: cgst,
    sgst_amount: sgst,
    total_value: total,
  };
}

function fmtINR(n) {
  return (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

// ─── Stepper ─────────────────────────────────────────────────────────────────

const STEPS = [
  { id: 'customer', label: 'Customer', icon: User },
  { id: 'items', label: 'Items', icon: ShoppingBag },
  { id: 'payment', label: 'Payment', icon: CreditCard },
];

function Stepper({ current, onStep, canGoTo }) {
  return (
    <div className="flex items-center justify-center gap-1 py-4 px-6 bg-white border-b border-gray-100">
      {STEPS.map((s, i) => {
        const Icon = s.icon;
        const isActive = s.id === current;
        const isDone = canGoTo(s.id) && STEPS.findIndex(x => x.id === current) > i;
        return (
          <React.Fragment key={s.id}>
            {i > 0 && <div className={`w-12 h-0.5 mx-1 rounded ${isDone ? 'bg-emerald-400' : 'bg-gray-200'}`} />}
            <button
              onClick={() => canGoTo(s.id) && onStep(s.id)}
              disabled={!canGoTo(s.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                isActive
                  ? 'bg-slate-900 text-white shadow-lg shadow-slate-900/20'
                  : isDone
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-gray-50 text-gray-400 cursor-not-allowed'
              }`}
            >
              {isDone ? <Check size={16} /> : <Icon size={16} />}
              <span className="hidden sm:inline">{s.label}</span>
              <span className="sm:hidden">{i + 1}</span>
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );
}

// ─── Customer Search Dropdown ────────────────────────────────────────────────

function CustomerSearchDropdown({ onSelect }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const ref = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => {
    function handleClick(e) { if (ref.current && !ref.current.contains(e.target)) setShow(false); }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const doSearch = useCallback(async (q) => {
    if (q.length < 2) { setResults([]); return; }
    setLoading(true);
    try {
      const res = await get(`/billing/customer-search?q=${encodeURIComponent(q)}`);
      setResults(res.data || []);
      setShow(true);
    } catch { setResults([]); }
    finally { setLoading(false); }
  }, []);

  const handleChange = (e) => {
    const v = e.target.value;
    setQuery(v);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => doSearch(v), 300);
  };

  return (
    <div ref={ref} className="relative">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
        <input
          value={query}
          onChange={handleChange}
          onFocus={() => results.length > 0 && setShow(true)}
          placeholder="Search saved customers by name or phone..."
          className="w-full pl-10 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 focus:bg-white transition-all"
        />
        {loading && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 animate-spin" size={16} />}
      </div>
      {show && results.length > 0 && (
        <div className="absolute z-20 w-full mt-1 bg-white rounded-xl border border-gray-200 shadow-xl max-h-60 overflow-auto">
          {results.map((c) => (
            <button
              key={c.id}
              onClick={() => { onSelect(c); setQuery(''); setShow(false); }}
              className="w-full text-left px-4 py-3 hover:bg-emerald-50 border-b border-gray-50 last:border-0 transition-colors"
            >
              <div className="font-semibold text-gray-900 text-sm">{c.name}</div>
              <div className="text-xs text-gray-500 flex items-center gap-3 mt-0.5">
                {c.contact && <span>{c.contact}</span>}
                {c.whatsapp && <span>WA: {c.whatsapp}</span>}
                {c.city && <span>{c.city}</span>}
              </div>
            </button>
          ))}
        </div>
      )}
      {show && query.length >= 2 && results.length === 0 && !loading && (
        <div className="absolute z-20 w-full mt-1 bg-white rounded-xl border border-gray-200 shadow-xl px-4 py-3 text-sm text-gray-500">
          No customers found — enter details below
        </div>
      )}
    </div>
  );
}

// ─── Labeled Input ───────────────────────────────────────────────────────────

function LabeledInput({ label, required, error, className = '', ...props }) {
  return (
    <div className={className}>
      <label className="block text-xs font-semibold text-gray-600 mb-1">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      <input
        {...props}
        className={`w-full border rounded-lg px-3 py-2.5 text-sm transition-all focus:ring-2 focus:outline-none ${
          error
            ? 'border-red-300 bg-red-50 focus:ring-red-500 focus:border-red-500'
            : 'border-gray-200 bg-white focus:ring-emerald-500 focus:border-emerald-500'
        }`}
      />
      {error && <p className="text-xs text-red-500 mt-1 flex items-center gap-1"><AlertCircle size={12} />{error}</p>}
    </div>
  );
}

// ─── Main POS Component ──────────────────────────────────────────────────────

export default function POS() {
  const [step, setStep] = useState('customer');
  const [customer, setCustomer] = useState({ ...EMPTY_CUSTOMER });
  const [customerErrors, setCustomerErrors] = useState({});
  const [items, setItems] = useState([]);
  const [showItemForm, setShowItemForm] = useState(false);
  const [editingItem, setEditingItem] = useState({ ...EMPTY_ITEM });
  const [editingIdx, setEditingIdx] = useState(null); // null = new, number = editing existing
  const [barcodeInput, setBarcodeInput] = useState('');
  const barcodeRef = useRef(null);
  const [payments, setPayments] = useState([{ mode: 'Cash', reference: '', amount: '' }]);
  const [discountPercent, setDiscountPercent] = useState('');
  const [discountAmount, setDiscountAmount] = useState('');
  const [discountMode, setDiscountMode] = useState('amount'); // 'amount' | 'percent'
  const [finalInvoice, setFinalInvoice] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notes, setNotes] = useState('');

  // ── Net weight auto-calc ──
  useEffect(() => {
    const gross = parseFloat(editingItem.gross_weight) || 0;
    const less = parseFloat(editingItem.less_weight) || 0;
    const nw = Math.max(0, gross - less).toFixed(3);
    if (nw !== editingItem.net_weight) {
      setEditingItem(prev => ({ ...prev, net_weight: nw }));
    }
  }, [editingItem.gross_weight, editingItem.less_weight]);

  // ── Totals ──
  const itemsSubtotal = items.reduce((s, i) => s + (i.total_value - i.cgst_amount - i.sgst_amount), 0);
  const cgstTotal = items.reduce((s, i) => s + i.cgst_amount, 0);
  const sgstTotal = items.reduce((s, i) => s + i.sgst_amount, 0);
  const itemsGross = items.reduce((s, i) => s + i.total_value, 0);

  // Discount calc
  let discount = 0;
  if (discountMode === 'percent') {
    const pct = parseFloat(discountPercent) || 0;
    discount = (pct / 100) * itemsGross;
  } else {
    discount = parseFloat(discountAmount) || 0;
  }

  const grandTotal = Math.max(0, itemsGross - discount);
  const roundOff = Math.round(grandTotal) - grandTotal;
  const roundedTotal = Math.round(grandTotal);
  const totalPaid = payments.reduce((s, p) => s + (parseFloat(p.amount) || 0), 0);
  const balanceDue = roundedTotal - totalPaid;

  // ── Customer validation ──
  const validateCustomer = () => {
    const errs = {};
    if (!customer.name.trim()) errs.name = 'Customer name is required';
    if (!customer.whatsapp.trim()) errs.whatsapp = 'WhatsApp number is required';
    else if (!/^\d{10}$/.test(customer.whatsapp.trim())) errs.whatsapp = 'Enter valid 10-digit number';
    if (customer.phone && !/^\d{10}$/.test(customer.phone.trim())) errs.phone = 'Enter valid 10-digit number';
    if (!customer.address.trim()) errs.address = 'Address is required';
    if (!customer.city.trim()) errs.city = 'City is required';
    if (!customer.state.trim()) errs.state = 'State is required';
    if (!customer.pincode.trim()) errs.pincode = 'PIN code is required';
    else if (!/^\d{6}$/.test(customer.pincode.trim())) errs.pincode = 'Enter valid 6-digit PIN';
    if (customer.aadhar && !/^\d{12}$/.test(customer.aadhar.replace(/\s/g, ''))) errs.aadhar = 'Aadhar must be 12 digits';
    if (customer.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(customer.pan.trim().toUpperCase())) errs.pan = 'Invalid PAN format (e.g. ABCDE1234F)';
    setCustomerErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const canGoTo = (stepId) => {
    if (stepId === 'customer') return true;
    if (stepId === 'items') return customer.name.trim().length > 0;
    if (stepId === 'payment') return items.length > 0 && customer.name.trim().length > 0;
    return false;
  };

  const handleStepChange = (newStep) => {
    if (step === 'customer' && newStep === 'items') {
      if (!validateCustomer()) { toast.error('Please fix customer details'); return; }
    }
    if (newStep === 'payment' && items.length === 0) { toast.error('Add at least one item'); return; }
    setStep(newStep);
  };

  // ── Customer from saved ──
  const handleCustomerSelect = (c) => {
    setCustomer({
      name: c.name || '',
      whatsapp: c.whatsapp || c.contact || '',
      phone: c.contact && c.whatsapp ? c.contact : '',
      address: c.address || '',
      city: c.city || '',
      state: c.state || 'Gujarat',
      village: c.village || '',
      pincode: c.pincode || '',
      aadhar: '',
      pan: '',
    });
    setCustomerErrors({});
    toast.success(`Loaded ${c.name}`);
  };

  // ── Barcode scan ──
  const handleBarcodeSubmit = async (e) => {
    e.preventDefault();
    if (!barcodeInput.trim()) return;
    try {
      const stockRes = await get(`/stock/barcode/${barcodeInput.trim()}`);
      const stockItem = stockRes.data;
      const newItem = calcItem({
        ...EMPTY_ITEM,
        description: stockItem.product_name || '',
        purity: stockItem.purity || '22K',
        gross_weight: stockItem.gross_weight || '',
        less_weight: stockItem.less_weight || '',
        net_weight: stockItem.net_weight || '',
        metal_rate: '',
        hsn: stockItem.hsn || '7113',
        huid: stockItem.huid || '',
      });
      setItems(prev => [...prev, newItem]);
      toast.success('Item added from stock');
    } catch {
      toast.error('Barcode not found — add item manually');
    }
    setBarcodeInput('');
    barcodeRef.current?.focus();
  };

  // ── Addon management ──
  const addAddon = (addonType) => {
    const cfg = ADDON_TYPES.find(a => a.type === addonType);
    const newAddon = {
      ...EMPTY_ADDON,
      addon_type: addonType,
      quantity: cfg.hasQty ? 1 : 0,
      rate: cfg.defaultRate,
      amount: cfg.defaultRate > 0 ? cfg.defaultRate : 0,
    };
    setEditingItem(prev => ({ ...prev, addons: [...prev.addons, newAddon] }));
  };

  const updateAddon = (idx, field, val) => {
    setEditingItem(prev => {
      const addons = prev.addons.map((a, i) => {
        if (i !== idx) return a;
        const updated = { ...a, [field]: val };
        // Auto-calc amount for certain types
        const cfg = ADDON_TYPES.find(t => t.type === updated.addon_type);
        if (field !== 'amount' && cfg) {
          if (cfg.hasWeight && cfg.hasQty) {
            // Diamond/Kundan: weight * rate * qty, or just manual
            const w = parseFloat(updated.weight) || 0;
            const r = parseFloat(updated.rate) || 0;
            const q = parseInt(updated.quantity) || 1;
            if (r > 0) updated.amount = w * r * q;
          } else if (cfg.hasQty && !cfg.hasWeight) {
            // Hallmark: qty * rate
            const q = parseInt(updated.quantity) || 1;
            const r = parseFloat(updated.rate) || 0;
            updated.amount = q * r;
          }
        }
        return updated;
      });
      return { ...prev, addons };
    });
  };

  const removeAddon = (idx) => {
    setEditingItem(prev => ({ ...prev, addons: prev.addons.filter((_, i) => i !== idx) }));
  };

  // ── Add / Edit item ──
  const saveItem = () => {
    const calc = calcItem(editingItem);
    if (!calc.description.trim()) { toast.error('Enter item description'); return; }
    if (!calc.net_weight || parseFloat(calc.net_weight) <= 0) { toast.error('Enter weight'); return; }
    if (!calc.metal_rate || parseFloat(calc.metal_rate) <= 0) { toast.error('Enter metal rate'); return; }

    if (editingIdx !== null) {
      setItems(prev => prev.map((it, i) => i === editingIdx ? calc : it));
      toast.success('Item updated');
    } else {
      setItems(prev => [...prev, calc]);
      toast.success('Item added to bill');
    }
    setEditingItem({ ...EMPTY_ITEM });
    setEditingIdx(null);
    setShowItemForm(false);
  };

  const editItem = (idx) => {
    setEditingItem({ ...items[idx] });
    setEditingIdx(idx);
    setShowItemForm(true);
  };

  const removeItem = (idx) => setItems(items.filter((_, i) => i !== idx));

  // ── Payments ──
  const addPaymentRow = () => setPayments(prev => [...prev, { mode: 'Cash', reference: '', amount: '' }]);
  const removePaymentRow = (idx) => setPayments(payments.filter((_, i) => i !== idx));
  const updatePayment = (idx, field, val) => setPayments(prev => prev.map((p, i) => i === idx ? { ...p, [field]: val } : p));

  const fillRemainingPayment = (idx) => {
    const otherPaid = payments.reduce((s, p, i) => i === idx ? s : s + (parseFloat(p.amount) || 0), 0);
    const remaining = roundedTotal - otherPaid;
    updatePayment(idx, 'amount', remaining > 0 ? remaining.toString() : '0');
  };

  // ── Checkout ──
  const handleCheckout = async () => {
    if (items.length === 0) { toast.error('No items in bill'); return; }
    if (!validateCustomer()) { toast.error('Fix customer details first'); setStep('customer'); return; }
    setIsSubmitting(true);
    try {
      const payload = {
        customer_name: customer.name,
        customer_whatsapp: customer.whatsapp || null,
        customer_phone: customer.phone || null,
        customer_address: customer.address || null,
        customer_city: customer.city || null,
        customer_state: customer.state || null,
        customer_village: customer.village || null,
        customer_pincode: customer.pincode || null,
        customer_aadhar: customer.aadhar || null,
        customer_pan: customer.pan ? customer.pan.toUpperCase() : null,
        items: items.map(i => ({
          description: i.description,
          sub_description: i.sub_description,
          huid: i.huid,
          qty: parseInt(i.qty) || 1,
          hsn: i.hsn,
          purity: i.purity,
          gross_weight: parseFloat(i.gross_weight) || 0,
          less_weight: parseFloat(i.less_weight) || 0,
          net_weight: parseFloat(i.net_weight) || 0,
          metal_rate: parseFloat(i.metal_rate) || 0,
          metal_value: i.metal_value,
          making_charge_type: i.making_charge_type,
          making_charge_rate: parseFloat(i.making_charge_rate) || 0,
          making_charge_amount: i.making_charge_amount,
          addons: (i.addons || []).map(a => ({
            addon_type: a.addon_type,
            label: a.label || null,
            quantity: parseInt(a.quantity) || 1,
            weight: parseFloat(a.weight) || 0,
            rate: parseFloat(a.rate) || 0,
            amount: parseFloat(a.amount) || 0,
          })),
          addons_total: i.addons_total,
          stone_charge: i.addons_total,
          other_charges: 0,
          cgst_amount: i.cgst_amount,
          sgst_amount: i.sgst_amount,
          total_value_before_tax: i.total_value - i.cgst_amount - i.sgst_amount,
          is_unstock: i.is_unstock || false,
        })),
        subtotal: itemsSubtotal,
        discount_percent: discountMode === 'percent' ? parseFloat(discountPercent) || 0 : null,
        discount_amount: discount,
        tax_details: {
          cgst_percent: 1.5, cgst_amount: cgstTotal,
          sgst_percent: 1.5, sgst_amount: sgstTotal,
          igst_percent: 0, igst_amount: 0,
          total_tax: cgstTotal + sgstTotal,
        },
        grand_total: roundedTotal,
        round_off: roundOff,
        payments: payments.filter(p => parseFloat(p.amount) > 0).map(p => ({
          method: p.mode,
          reference_number: p.reference || null,
          amount: parseFloat(p.amount),
        })),
        balance_due: balanceDue,
        notes: notes || null,
        status: 'Draft',
      };

      const draftRes = await post('/invoices/draft', payload);
      const draft = draftRes.data;
      const finalRes = await put(`/invoices/${draft.id}/finalize`);
      const finalized = finalRes.data;
      setFinalInvoice(finalized);
      setStep('done');
      toast.success(`Invoice ${finalized.invoice_number} created!`);
    } catch (err) {
      console.error('Invoice creation failed:', err?.response?.data || err?.message || err);
      const msg = err?.response?.data?.detail || err?.sanitizedMessage || 'Failed to create invoice';
      toast.error(typeof msg === 'string' ? msg : 'Failed to create invoice');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openPDF = () => {
    if (!finalInvoice?.id) return;
    window.open(`/api/invoices/${finalInvoice.id}/pdf`, '_blank');
  };

  const resetPOS = () => {
    setStep('customer');
    setCustomer({ ...EMPTY_CUSTOMER });
    setCustomerErrors({});
    setItems([]);
    setPayments([{ mode: 'Cash', reference: '', amount: '' }]);
    setDiscountPercent('');
    setDiscountAmount('');
    setDiscountMode('amount');
    setFinalInvoice(null);
    setEditingItem({ ...EMPTY_ITEM });
    setEditingIdx(null);
    setShowItemForm(false);
    setNotes('');
  };

  // ── Bill Connection state ──
  const [connectQuery, setConnectQuery] = useState('');
  const [connectResults, setConnectResults] = useState([]);
  const [connectedBills, setConnectedBills] = useState([]);
  const [showConnect, setShowConnect] = useState(false);

  const searchBillsForConnect = async (q) => {
    if (q.length < 1) { setConnectResults([]); return; }
    try {
      const res = await get(`/invoices/search?q=${encodeURIComponent(q)}`);
      setConnectResults((res.data || res || []).filter(b => b.id !== finalInvoice?.id));
    } catch { setConnectResults([]); }
  };

  const connectBill = async (targetId) => {
    if (!finalInvoice?.id) return;
    try {
      await post(`/invoices/${finalInvoice.id}/connect/${targetId}`);
      toast.success('Bill connected');
      setConnectQuery('');
      setConnectResults([]);
      // Refresh connected list
      const res = await get(`/invoices/${finalInvoice.id}/connected`);
      setConnectedBills(res.data || res || []);
    } catch { toast.error('Failed to connect bill'); }
  };

  const openCertificate = (itemIdx) => {
    if (!finalInvoice?.id) return;
    window.open(`/api/invoices/${finalInvoice.id}/certificate/${itemIdx}`, '_blank');
  };

  // ── DONE SCREEN ──
  if (step === 'done') {
    return (
      <div className="min-h-[calc(100vh-64px)] bg-gradient-to-br from-emerald-50 via-white to-slate-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-3xl shadow-2xl shadow-emerald-500/10 p-10 max-w-2xl w-full border border-emerald-100">
          <div className="text-center mb-8">
            <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <CheckCircle className="text-emerald-600" size={40} />
            </div>
            <h2 className="text-2xl font-bold text-gray-900 mb-2">Invoice Created Successfully</h2>
            <p className="text-xl font-mono font-bold text-emerald-700 mb-1">{finalInvoice?.invoice_number}</p>
            <div className="flex items-center justify-center gap-2 text-gray-500 mb-2">
              <User size={14} />
              <span>{customer.name}</span>
            </div>
            <p className="text-3xl font-bold text-gray-900">₹{fmtINR(roundedTotal)}</p>
          </div>

          {/* Action Buttons */}
          <div className="flex gap-3 justify-center mb-6">
            <button onClick={openPDF} className="flex items-center gap-2 bg-slate-900 text-white px-6 py-3 rounded-xl font-semibold hover:bg-slate-800 transition-colors shadow-lg shadow-slate-900/20">
              <Printer size={18} /> Print Invoice
            </button>
            <button onClick={resetPOS} className="flex items-center gap-2 bg-emerald-600 text-white px-6 py-3 rounded-xl font-semibold hover:bg-emerald-700 transition-colors">
              <Plus size={18} /> New Bill
            </button>
          </div>

          {/* Certificate of Authenticity — per item */}
          {items.length > 0 && (
            <div className="border-t border-gray-100 pt-4 mb-4">
              <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-3">Certificate of Authenticity</h3>
              <div className="space-y-2">
                {items.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between px-3 py-2 bg-gray-50 rounded-lg">
                    <div className="text-sm">
                      <span className="font-semibold text-gray-800">{item.description}</span>
                      <span className="text-gray-400 ml-2">{item.purity}</span>
                      {item.huid && <span className="text-gray-400 ml-2 font-mono text-xs">HUID: {item.huid}</span>}
                    </div>
                    <button onClick={() => openCertificate(idx)}
                      className="text-xs font-semibold text-emerald-600 hover:text-emerald-800 flex items-center gap-1 px-3 py-1.5 rounded-lg hover:bg-emerald-50 transition-colors">
                      <FileText size={14} /> Certificate
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Bill Connection */}
          <div className="border-t border-gray-100 pt-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wide">Connect Related Bills</h3>
              <button onClick={() => setShowConnect(!showConnect)}
                className="text-xs font-semibold text-emerald-600 hover:text-emerald-800">
                {showConnect ? 'Close' : '+ Connect Bill'}
              </button>
            </div>

            {showConnect && (
              <div className="mb-3">
                <div className="flex gap-2">
                  <input value={connectQuery}
                    onChange={e => { setConnectQuery(e.target.value); searchBillsForConnect(e.target.value); }}
                    placeholder="Search by invoice number or customer name..."
                    className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                  />
                </div>
                {connectResults.length > 0 && (
                  <div className="mt-2 border border-gray-200 rounded-lg overflow-hidden">
                    {connectResults.map(b => (
                      <button key={b.id} onClick={() => connectBill(b.id)}
                        className="w-full text-left px-3 py-2 hover:bg-emerald-50 border-b border-gray-50 last:border-0 flex justify-between items-center text-sm">
                        <div>
                          <span className="font-semibold text-gray-800">{b.invoice_number}</span>
                          <span className="text-gray-400 ml-2">{b.customer_name}</span>
                        </div>
                        <span className="text-gray-500 font-mono">₹{fmtINR(b.grand_total)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {connectedBills.length > 0 && (
              <div className="space-y-1">
                {connectedBills.map(b => (
                  <div key={b.id} className="flex items-center justify-between px-3 py-2 bg-blue-50 rounded-lg text-sm">
                    <div>
                      <span className="font-semibold text-blue-800">{b.invoice_number}</span>
                      <span className="text-blue-500 ml-2">{b.customer_name}</span>
                    </div>
                    <span className="text-blue-600 font-mono">₹{fmtINR(b.grand_total)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── MAIN LAYOUT ──
  return (
    <div className="flex flex-col h-[calc(100vh-64px)] bg-gray-50">
      {/* Stepper */}
      <Stepper current={step} onStep={handleStepChange} canGoTo={canGoTo} />

      <div className="flex flex-1 overflow-hidden">
        {/* ── LEFT: Content ── */}
        <div className="flex-1 overflow-auto">

          {/* ═══ STEP 1: CUSTOMER ═══ */}
          {step === 'customer' && (
            <div className="max-w-3xl mx-auto p-6 space-y-5">
              {/* Search existing customer */}
              <div className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm">
                <h3 className="text-sm font-bold text-gray-800 mb-3 flex items-center gap-2">
                  <Search size={16} className="text-emerald-600" />
                  Find Saved Customer
                </h3>
                <CustomerSearchDropdown onSelect={handleCustomerSelect} />
              </div>

              {/* Customer form */}
              <div className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm">
                <h3 className="text-sm font-bold text-gray-800 mb-4 flex items-center gap-2">
                  <User size={16} className="text-emerald-600" />
                  Customer Details
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <LabeledInput
                    label="Customer Name" required
                    value={customer.name}
                    onChange={e => setCustomer(p => ({ ...p, name: e.target.value }))}
                    error={customerErrors.name}
                    placeholder="Full name"
                    className="sm:col-span-2"
                  />
                  <LabeledInput
                    label="WhatsApp Number" required
                    value={customer.whatsapp}
                    onChange={e => setCustomer(p => ({ ...p, whatsapp: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                    error={customerErrors.whatsapp}
                    placeholder="10-digit WhatsApp number"
                    maxLength={10}
                    inputMode="numeric"
                  />
                  <LabeledInput
                    label="Other Phone (optional)"
                    value={customer.phone}
                    onChange={e => setCustomer(p => ({ ...p, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                    error={customerErrors.phone}
                    placeholder="10-digit number"
                    maxLength={10}
                    inputMode="numeric"
                  />
                </div>

                <div className="mt-4 pt-4 border-t border-gray-100">
                  <h4 className="text-xs font-bold text-gray-600 mb-3 flex items-center gap-2 uppercase tracking-wide">
                    <MapPin size={14} className="text-emerald-600" />
                    Address (for courier / Diwali cards)
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <LabeledInput
                      label="Address" required
                      value={customer.address}
                      onChange={e => setCustomer(p => ({ ...p, address: e.target.value }))}
                      error={customerErrors.address}
                      placeholder="Street, area, landmark"
                      className="sm:col-span-2"
                    />
                    <LabeledInput
                      label="Village / Town"
                      value={customer.village}
                      onChange={e => setCustomer(p => ({ ...p, village: e.target.value }))}
                      placeholder="Village or town name"
                    />
                    <LabeledInput
                      label="City" required
                      value={customer.city}
                      onChange={e => setCustomer(p => ({ ...p, city: e.target.value }))}
                      error={customerErrors.city}
                      placeholder="e.g. Junagadh"
                    />
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">
                        State <span className="text-red-500">*</span>
                      </label>
                      <select
                        value={customer.state}
                        onChange={e => setCustomer(p => ({ ...p, state: e.target.value }))}
                        className={`w-full border rounded-lg px-3 py-2.5 text-sm transition-all focus:ring-2 focus:outline-none ${
                          customerErrors.state
                            ? 'border-red-300 bg-red-50 focus:ring-red-500'
                            : 'border-gray-200 bg-white focus:ring-emerald-500 focus:border-emerald-500'
                        }`}
                      >
                        <option value="">Select state</option>
                        {INDIAN_STATES.map(s => <option key={s} value={s}>{s}</option>)}
                      </select>
                      {customerErrors.state && <p className="text-xs text-red-500 mt-1">{customerErrors.state}</p>}
                    </div>
                    <LabeledInput
                      label="PIN Code" required
                      value={customer.pincode}
                      onChange={e => setCustomer(p => ({ ...p, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                      error={customerErrors.pincode}
                      placeholder="6-digit PIN"
                      maxLength={6}
                      inputMode="numeric"
                    />
                  </div>
                </div>

                <div className="mt-4 pt-4 border-t border-gray-100">
                  <h4 className="text-xs font-bold text-gray-600 mb-3 flex items-center gap-2 uppercase tracking-wide">
                    <FileText size={14} className="text-emerald-600" />
                    ID Documents (optional)
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <LabeledInput
                      label="Aadhar Number"
                      value={customer.aadhar}
                      onChange={e => setCustomer(p => ({ ...p, aadhar: e.target.value.replace(/\D/g, '').slice(0, 12) }))}
                      error={customerErrors.aadhar}
                      placeholder="12-digit Aadhar number"
                      maxLength={12}
                      inputMode="numeric"
                    />
                    <LabeledInput
                      label="PAN Card"
                      value={customer.pan}
                      onChange={e => setCustomer(p => ({ ...p, pan: e.target.value.toUpperCase().slice(0, 10) }))}
                      error={customerErrors.pan}
                      placeholder="e.g. ABCDE1234F"
                      maxLength={10}
                    />
                  </div>
                </div>
              </div>

              {/* Next button */}
              <button
                onClick={() => handleStepChange('items')}
                className="w-full py-4 bg-slate-900 text-white rounded-xl font-bold text-base hover:bg-slate-800 transition-colors flex items-center justify-center gap-2 shadow-lg shadow-slate-900/10"
              >
                Continue to Items <ChevronRight size={20} />
              </button>
            </div>
          )}

          {/* ═══ STEP 2: ITEMS ═══ */}
          {step === 'items' && (
            <div className="max-w-4xl mx-auto p-6 space-y-5">
              {/* Barcode Scanner */}
              <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm">
                <form onSubmit={handleBarcodeSubmit} className="flex gap-2">
                  <div className="relative flex-1">
                    <ScanLine className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                    <input
                      ref={barcodeRef}
                      value={barcodeInput}
                      onChange={e => setBarcodeInput(e.target.value)}
                      placeholder="Scan barcode or type stock code..."
                      className="w-full pl-10 pr-4 py-3 border border-gray-200 rounded-xl font-mono text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-gray-50 focus:bg-white transition-all"
                    />
                  </div>
                  <button type="submit" className="bg-slate-900 text-white px-5 py-3 rounded-xl text-sm font-semibold hover:bg-slate-800 transition-colors">
                    Lookup
                  </button>
                </form>
              </div>

              {/* Manual Item Form */}
              {!showItemForm ? (
                <button
                  onClick={() => { setEditingItem({ ...EMPTY_ITEM }); setEditingIdx(null); setShowItemForm(true); }}
                  className="w-full border-2 border-dashed border-gray-300 rounded-2xl py-5 text-gray-500 text-sm font-semibold hover:border-emerald-400 hover:text-emerald-700 hover:bg-emerald-50/50 flex items-center justify-center gap-2 transition-all"
                >
                  <Plus size={20} /> Add Item Manually
                </button>
              ) : (
                <div className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-gray-800 flex items-center gap-2">
                      <ShoppingBag size={16} className="text-emerald-600" />
                      {editingIdx !== null ? 'Edit Item' : 'New Item'}
                    </h3>
                    <button onClick={() => { setShowItemForm(false); setEditingIdx(null); }} className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100">
                      <X size={18} />
                    </button>
                  </div>

                  {/* Row 1: Name, Sub-desc */}
                  <div className="grid grid-cols-3 gap-3">
                    <LabeledInput label="Item Name" required className="col-span-2"
                      value={editingItem.description}
                      onChange={e => setEditingItem(p => ({ ...p, description: e.target.value }))}
                      placeholder="e.g. Gold Ring, Necklace"
                    />
                    <LabeledInput label="Sub-description"
                      value={editingItem.sub_description}
                      onChange={e => setEditingItem(p => ({ ...p, sub_description: e.target.value }))}
                      placeholder="e.g. Oxidise"
                    />
                  </div>

                  {/* Row 2: Purity, Qty, HSN, Rate */}
                  <div className="grid grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Purity</label>
                      <select value={editingItem.purity} onChange={e => setEditingItem(p => ({ ...p, purity: e.target.value }))}
                        className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-white">
                        {PURITY_OPTIONS.map(o => <option key={o}>{o}</option>)}
                      </select>
                    </div>
                    <LabeledInput label="Qty" type="number" min="1"
                      value={editingItem.qty}
                      onChange={e => setEditingItem(p => ({ ...p, qty: e.target.value }))}
                    />
                    <LabeledInput label="HSN"
                      value={editingItem.hsn}
                      onChange={e => setEditingItem(p => ({ ...p, hsn: e.target.value }))}
                    />
                    <LabeledInput label="Rate/g (₹)" required type="number"
                      value={editingItem.metal_rate}
                      onChange={e => setEditingItem(p => ({ ...p, metal_rate: e.target.value }))}
                      placeholder="₹/gram"
                    />
                  </div>

                  {/* Row 3: Weights */}
                  <div className="grid grid-cols-3 gap-3">
                    <LabeledInput label="Gross Weight (g)" required type="number" step="0.001"
                      value={editingItem.gross_weight}
                      onChange={e => setEditingItem(p => ({ ...p, gross_weight: e.target.value }))}
                      placeholder="0.000"
                    />
                    <LabeledInput label="Less Weight (g)" type="number" step="0.001"
                      value={editingItem.less_weight}
                      onChange={e => setEditingItem(p => ({ ...p, less_weight: e.target.value }))}
                      placeholder="0.000"
                    />
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Net Weight (g) <span className="text-emerald-600 text-[10px]">auto</span></label>
                      <input value={editingItem.net_weight} readOnly
                        className="w-full border border-gray-100 bg-emerald-50 rounded-lg px-3 py-2.5 text-sm font-mono font-semibold text-emerald-800"
                      />
                    </div>
                  </div>

                  {/* Row 4: Labour / Making */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Labour / Making Charge</label>
                    <div className="flex gap-2">
                      <select value={editingItem.making_charge_type} onChange={e => setEditingItem(p => ({ ...p, making_charge_type: e.target.value }))}
                        className="border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-white min-w-[140px]">
                        <option value="Fixed">Fixed (₹)</option>
                        <option value="/g">Per Gram NW (₹/g)</option>
                        <option value="%">Percentage (%)</option>
                      </select>
                      <input value={editingItem.making_charge_rate}
                        onChange={e => setEditingItem(p => ({ ...p, making_charge_rate: e.target.value }))}
                        type="number" step="0.01"
                        placeholder={editingItem.making_charge_type === '%' ? 'e.g. 12' : 'e.g. 500'}
                        className="flex-1 border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-white"
                      />
                    </div>
                  </div>

                  {/* ── Addon Charges ── */}
                  <div className="border-t border-gray-100 pt-4">
                    <div className="flex items-center justify-between mb-3">
                      <label className="text-xs font-bold text-gray-600 uppercase tracking-wide flex items-center gap-1.5">
                        <Sparkles size={14} className="text-emerald-600" />
                        Additional Charges
                      </label>
                    </div>

                    {/* Existing addons */}
                    {editingItem.addons.map((addon, idx) => {
                      const cfg = ADDON_TYPES.find(t => t.type === addon.addon_type) || ADDON_TYPES[4];
                      return (
                        <div key={idx} className="flex items-center gap-2 mb-2 p-3 bg-gray-50 rounded-xl">
                          <span className="text-xs font-bold text-gray-700 min-w-[80px]">
                            {cfg.label}
                          </span>
                          {addon.addon_type === 'Other' && (
                            <input value={addon.label || ''} onChange={e => updateAddon(idx, 'label', e.target.value)}
                              placeholder="Name" className="w-24 border border-gray-200 rounded-lg px-2 py-1.5 text-xs bg-white focus:ring-1 focus:ring-emerald-500" />
                          )}
                          {cfg.hasQty && (
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] text-gray-500">Qty</span>
                              <input value={addon.quantity} onChange={e => updateAddon(idx, 'quantity', e.target.value)}
                                type="number" min="1" className="w-14 border border-gray-200 rounded-lg px-2 py-1.5 text-xs bg-white text-center focus:ring-1 focus:ring-emerald-500" />
                            </div>
                          )}
                          {cfg.hasWeight && (
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] text-gray-500">Wt(g)</span>
                              <input value={addon.weight} onChange={e => updateAddon(idx, 'weight', e.target.value)}
                                type="number" step="0.001" className="w-20 border border-gray-200 rounded-lg px-2 py-1.5 text-xs bg-white focus:ring-1 focus:ring-emerald-500" />
                            </div>
                          )}
                          {(cfg.hasWeight || cfg.hasQty) && (
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] text-gray-500">Rate</span>
                              <input value={addon.rate} onChange={e => updateAddon(idx, 'rate', e.target.value)}
                                type="number" step="0.01" className="w-20 border border-gray-200 rounded-lg px-2 py-1.5 text-xs bg-white focus:ring-1 focus:ring-emerald-500" />
                            </div>
                          )}
                          <div className="flex items-center gap-1 ml-auto">
                            <span className="text-[10px] text-gray-500">₹</span>
                            <input value={addon.amount} onChange={e => updateAddon(idx, 'amount', parseFloat(e.target.value) || 0)}
                              type="number" step="0.01"
                              className="w-24 border border-gray-200 rounded-lg px-2 py-1.5 text-xs bg-white font-mono font-semibold focus:ring-1 focus:ring-emerald-500" />
                          </div>
                          <button onClick={() => removeAddon(idx)} className="text-red-400 hover:text-red-600 p-1 rounded hover:bg-red-50">
                            <X size={14} />
                          </button>
                        </div>
                      );
                    })}

                    {/* Add addon buttons */}
                    <div className="flex flex-wrap gap-2 mt-2">
                      {ADDON_TYPES.map(a => (
                        <button key={a.type} onClick={() => addAddon(a.type)}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-gray-200 rounded-lg text-gray-600 hover:border-emerald-400 hover:text-emerald-700 hover:bg-emerald-50 transition-all">
                          <Plus size={12} /> {a.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* HUID — 6 chars uppercase alphanumeric per piece */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">
                      HUID (optional) {(parseInt(editingItem.qty) || 1) > 1 && <span className="text-emerald-600">— enter {editingItem.qty} HUIDs comma-separated (6 chars each)</span>}
                    </label>
                    <input value={editingItem.huid}
                      onChange={e => {
                        // Auto-uppercase, allow only alphanumeric + comma/space separators
                        const val = e.target.value.toUpperCase().replace(/[^A-Z0-9,\s]/g, '');
                        setEditingItem(p => ({ ...p, huid: val }));
                      }}
                      placeholder={(parseInt(editingItem.qty) || 1) > 1 ? 'Z11RHS, AHBFJE, ...' : 'e.g. Z11RHS'}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-mono uppercase tracking-wider focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-white"
                      maxLength={(parseInt(editingItem.qty) || 1) > 1 ? undefined : 6}
                    />
                    {editingItem.huid && (() => {
                      const huids = editingItem.huid.split(/[,\s]+/).filter(Boolean);
                      const invalid = huids.filter(h => !/^[A-Z0-9]{6}$/.test(h));
                      return invalid.length > 0 ? (
                        <p className="text-xs text-amber-600 mt-1">Each HUID must be exactly 6 alphanumeric characters ({invalid.join(', ')} invalid)</p>
                      ) : null;
                    })()}
                  </div>

                  {/* Unstock toggle */}
                  <label className="flex items-center gap-3 cursor-pointer py-1">
                    <input
                      type="checkbox"
                      checked={editingItem.is_unstock}
                      onChange={e => setEditingItem(p => ({ ...p, is_unstock: e.target.checked }))}
                      className="w-4 h-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <div>
                      <span className="text-sm font-semibold text-gray-700">Off-book / Unstock item</span>
                      <p className="text-xs text-gray-400">Won't be tracked in inventory when sold</p>
                    </div>
                  </label>

                  {/* Preview total */}
                  {(() => {
                    const preview = calcItem(editingItem);
                    return preview.total_value > 0 ? (
                      <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-3">
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
                          <span>Metal: <b className="text-gray-900">₹{fmtINR(preview.metal_value)}</b></span>
                          {preview.making_charge_amount > 0 && <span>Making: <b className="text-gray-900">₹{fmtINR(preview.making_charge_amount)}</b></span>}
                          {preview.addons_total > 0 && <span>Addons: <b className="text-gray-900">₹{fmtINR(preview.addons_total)}</b></span>}
                          <span>GST 3%: <b className="text-gray-900">₹{fmtINR(preview.cgst_amount + preview.sgst_amount)}</b></span>
                        </div>
                        <div className="text-right mt-1">
                          <span className="text-base font-bold text-emerald-800">Total: ₹{fmtINR(preview.total_value)}</span>
                        </div>
                      </div>
                    ) : null;
                  })()}

                  <button onClick={saveItem}
                    className="w-full bg-emerald-600 text-white py-3 rounded-xl font-semibold text-sm hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2">
                    <Check size={18} /> {editingIdx !== null ? 'Update Item' : 'Add to Bill'}
                  </button>
                </div>
              )}

              {/* Items Table */}
              {items.length > 0 && (
                <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden shadow-sm">
                  <div className="px-5 py-3 bg-gray-50 border-b border-gray-100 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-gray-800">{items.length} Item{items.length > 1 ? 's' : ''} in Bill</h3>
                  </div>
                  <div className="divide-y divide-gray-50">
                    {items.map((item, idx) => (
                      <div key={idx} className="px-5 py-3 hover:bg-gray-50/50 transition-colors">
                        <div className="flex items-start justify-between">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-gray-900 text-sm">{item.description}</span>
                              <span className="text-[10px] px-1.5 py-0.5 bg-gray-100 rounded text-gray-500 font-mono">{item.purity}</span>
                            </div>
                            {item.sub_description && <div className="text-xs text-gray-400">{item.sub_description}</div>}
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-xs text-gray-500">
                              <span>GW: {parseFloat(item.gross_weight || 0).toFixed(3)}g</span>
                              {parseFloat(item.less_weight) > 0 && <span>LW: {parseFloat(item.less_weight).toFixed(3)}g</span>}
                              <span>NW: <b className="text-gray-700">{parseFloat(item.net_weight || 0).toFixed(3)}g</b></span>
                              <span>Rate: ₹{fmtINR(parseFloat(item.metal_rate))}/g</span>
                              {item.making_charge_amount > 0 && <span>Making: ₹{fmtINR(item.making_charge_amount)}</span>}
                              {item.addons_total > 0 && <span>Addons: ₹{fmtINR(item.addons_total)}</span>}
                              {item.huid && <span className="font-mono">HUID: {item.huid}</span>}
                            </div>
                            {item.addons && item.addons.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 mt-1">
                                {item.addons.map((a, ai) => (
                                  <span key={ai} className="text-[10px] px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded-full font-semibold">
                                    {a.addon_type}{a.label ? `: ${a.label}` : ''} ₹{fmtINR(a.amount)}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 ml-4">
                            <span className="font-bold text-gray-900 font-mono">₹{fmtINR(item.total_value)}</span>
                            <button onClick={() => editItem(idx)} className="text-gray-400 hover:text-emerald-600 p-1.5 rounded-lg hover:bg-emerald-50 transition-colors">
                              <FileText size={14} />
                            </button>
                            <button onClick={() => removeItem(idx)} className="text-gray-400 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50 transition-colors">
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Navigation */}
              <div className="flex gap-3">
                <button onClick={() => handleStepChange('customer')}
                  className="flex-1 py-3 border border-gray-200 text-gray-700 rounded-xl font-semibold text-sm hover:bg-gray-50 transition-colors flex items-center justify-center gap-2">
                  <ChevronLeft size={18} /> Back
                </button>
                <button onClick={() => handleStepChange('payment')}
                  disabled={items.length === 0}
                  className="flex-[2] py-3 bg-slate-900 text-white rounded-xl font-semibold text-sm hover:bg-slate-800 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2">
                  Continue to Payment <ChevronRight size={18} />
                </button>
              </div>
            </div>
          )}

          {/* ═══ STEP 3: PAYMENT ═══ */}
          {step === 'payment' && (
            <div className="max-w-3xl mx-auto p-6 space-y-5">

              {/* Discount */}
              <div className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm">
                <h3 className="text-sm font-bold text-gray-800 mb-3 flex items-center gap-2">
                  <Percent size={16} className="text-emerald-600" />
                  Discount
                </h3>
                <div className="flex gap-3 items-end">
                  <div className="flex bg-gray-100 rounded-lg p-0.5">
                    <button onClick={() => setDiscountMode('amount')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${discountMode === 'amount' ? 'bg-white shadow text-gray-900' : 'text-gray-500'}`}>
                      ₹ Amount
                    </button>
                    <button onClick={() => setDiscountMode('percent')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${discountMode === 'percent' ? 'bg-white shadow text-gray-900' : 'text-gray-500'}`}>
                      % Percent
                    </button>
                  </div>
                  {discountMode === 'amount' ? (
                    <LabeledInput label="Discount Amount (₹)" type="number" className="flex-1"
                      value={discountAmount} onChange={e => setDiscountAmount(e.target.value)}
                      placeholder="0" />
                  ) : (
                    <LabeledInput label="Discount %" type="number" className="flex-1"
                      value={discountPercent} onChange={e => setDiscountPercent(e.target.value)}
                      placeholder="0" />
                  )}
                  {discount > 0 && (
                    <div className="text-sm font-semibold text-red-600 whitespace-nowrap pb-1">
                      -₹{fmtINR(discount)}
                    </div>
                  )}
                </div>
              </div>

              {/* Payment Methods */}
              <div className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm">
                <h3 className="text-sm font-bold text-gray-800 mb-3 flex items-center gap-2">
                  <CreditCard size={16} className="text-emerald-600" />
                  Payment Methods
                </h3>
                <div className="space-y-3">
                  {payments.map((p, idx) => (
                    <div key={idx} className="flex gap-2 items-center">
                      <select value={p.mode} onChange={e => updatePayment(idx, 'mode', e.target.value)}
                        className="border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-white min-w-[130px]">
                        {['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Old Gold Exchange'].map(m => <option key={m}>{m}</option>)}
                      </select>
                      <input value={p.reference} onChange={e => updatePayment(idx, 'reference', e.target.value)}
                        placeholder="Ref / UTR / Doc No"
                        className="flex-1 border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-white" />
                      <div className="relative">
                        <input value={p.amount} onChange={e => updatePayment(idx, 'amount', e.target.value)}
                          type="number" placeholder="₹ Amount"
                          className="w-32 border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-white font-mono" />
                      </div>
                      <button onClick={() => fillRemainingPayment(idx)}
                        title="Fill remaining amount"
                        className="text-emerald-500 hover:text-emerald-700 p-1.5 rounded-lg hover:bg-emerald-50 text-xs font-bold transition-colors">
                        Full
                      </button>
                      {payments.length > 1 && (
                        <button onClick={() => removePaymentRow(idx)} className="text-red-400 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50">
                          <X size={16} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <button onClick={addPaymentRow}
                  className="mt-3 text-sm text-emerald-600 font-semibold flex items-center gap-1.5 hover:text-emerald-800 transition-colors">
                  <Plus size={14} /> Add payment mode
                </button>
              </div>

              {/* Notes */}
              <div className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm">
                <label className="block text-xs font-semibold text-gray-600 mb-1">Notes (optional)</label>
                <textarea value={notes} onChange={e => setNotes(e.target.value)}
                  rows={2} placeholder="Any special notes for this invoice..."
                  className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-white resize-none"
                />
              </div>

              {/* Navigation */}
              <div className="flex gap-3">
                <button onClick={() => handleStepChange('items')}
                  className="flex-1 py-3 border border-gray-200 text-gray-700 rounded-xl font-semibold text-sm hover:bg-gray-50 transition-colors flex items-center justify-center gap-2">
                  <ChevronLeft size={18} /> Back
                </button>
                <button onClick={handleCheckout}
                  disabled={isSubmitting || items.length === 0}
                  className="flex-[2] py-4 bg-emerald-600 text-white rounded-xl font-bold text-base hover:bg-emerald-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20">
                  {isSubmitting ? <><Loader2 size={20} className="animate-spin" /> Processing...</> : <><FileText size={20} /> Generate Invoice</>}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ── RIGHT: Live Summary ── */}
        <div className="hidden lg:flex w-80 bg-slate-900 text-white flex-col border-l border-slate-800">
          {/* Customer */}
          <div className="p-5 border-b border-slate-700/50">
            <div className="text-slate-400 text-[10px] font-bold uppercase tracking-widest mb-1">Customer</div>
            <div className="font-bold text-white text-sm truncate">{customer.name || '—'}</div>
            {customer.whatsapp && <div className="text-slate-400 text-xs flex items-center gap-1 mt-0.5"><Phone size={10} />{customer.whatsapp}</div>}
            {customer.city && <div className="text-slate-500 text-xs">{customer.city}{customer.state ? `, ${customer.state}` : ''}</div>}
          </div>

          {/* Items */}
          <div className="p-5 flex-1 overflow-auto">
            <div className="text-slate-400 text-[10px] font-bold uppercase tracking-widest mb-3">Bill Summary</div>

            {items.length === 0 ? (
              <div className="text-slate-600 text-xs text-center py-8">No items yet</div>
            ) : (
              <div className="space-y-2 mb-4">
                {items.map((item, idx) => (
                  <div key={idx} className="flex justify-between text-xs">
                    <span className="text-slate-300 truncate mr-2">{item.description} <span className="text-slate-500">×{item.qty}</span></span>
                    <span className="text-slate-200 font-mono whitespace-nowrap">₹{fmtINR(item.total_value)}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="border-t border-slate-700/50 pt-3 space-y-1.5">
              <div className="flex justify-between text-xs text-slate-400">
                <span>Subtotal ({items.length} items)</span>
                <span className="font-mono">₹{fmtINR(itemsSubtotal)}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-500">
                <span>CGST 1.5%</span>
                <span className="font-mono">₹{fmtINR(cgstTotal)}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-500">
                <span>SGST 1.5%</span>
                <span className="font-mono">₹{fmtINR(sgstTotal)}</span>
              </div>
              {discount > 0 && (
                <div className="flex justify-between text-xs text-red-400">
                  <span>Discount</span>
                  <span className="font-mono">-₹{fmtINR(discount)}</span>
                </div>
              )}
              {roundOff !== 0 && (
                <div className="flex justify-between text-xs text-slate-500">
                  <span>Round off</span>
                  <span className="font-mono">{roundOff > 0 ? '+' : ''}₹{roundOff.toFixed(2)}</span>
                </div>
              )}
            </div>
          </div>

          {/* Total */}
          <div className="p-5 border-t border-slate-700/50">
            <div className="flex justify-between items-end mb-3">
              <span className="text-slate-300 text-xs font-semibold uppercase tracking-wide">Grand Total</span>
              <span className="font-mono text-2xl font-bold text-emerald-400">₹{fmtINR(roundedTotal)}</span>
            </div>
            {step === 'payment' && totalPaid > 0 && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-400">
                  <span>Paid</span>
                  <span className="font-mono text-emerald-400">₹{fmtINR(totalPaid)}</span>
                </div>
                {balanceDue !== 0 && (
                  <div className={`flex justify-between text-xs font-bold ${balanceDue > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                    <span>{balanceDue > 0 ? 'Balance Due' : 'Advance (CR)'}</span>
                    <span className="font-mono">₹{fmtINR(Math.abs(balanceDue))}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
