import React, { useState, useEffect, useRef, useCallback } from 'react';
import { get, post, put } from '../utils/api';
import { X, Printer, Plus, Trash2, CheckCircle, Search, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

// ─── Terminal Design Constants ───────────────────────────────────────────────
const TF = "'JetBrains Mono', monospace"; // terminal font
const GREEN = '#00D084';
const DARK = '#000000';
const CARD_BG = '#FFFFFF';
const PAGE_BG = '#F5F5F5';
const BORDER = '#E0E0E0';
const GRAY = '#777777';
const LGRAY = '#888888';

const PURITY_OPTIONS = ['24K', '22K', '20K', '18K', '14K', 'Silver', 'Platinum'];

const ADDON_TYPES = [
  { type: 'Diamond', hasWeight: true, hasQty: true, defaultRate: 0 },
  { type: 'Rhodium', hasWeight: false, hasQty: false, defaultRate: 0 },
  { type: 'Kundan', hasWeight: true, hasQty: true, defaultRate: 0 },
  { type: 'Hallmark', hasWeight: false, hasQty: true, defaultRate: 45 },
  { type: 'Other', hasWeight: false, hasQty: false, defaultRate: 0 },
];

const EMPTY_ADDON = { addon_type: '', label: '', quantity: 1, weight: 0, rate: 0, amount: 0 };

const EMPTY_ITEM = {
  description: '', sub_description: '', huid: '', qty: 1, hsn: '7113', purity: '22K',
  gross_weight: '', less_weight: '', net_weight: '',
  metal_rate: '', metal_value: 0,
  making_charge_type: 'Fixed', making_charge_rate: '',
  making_charge_amount: 0,
  addons: [], addons_total: 0,
  is_unstock: false,
  cgst_amount: 0, sgst_amount: 0, total_value: 0,
};

const EMPTY_CUSTOMER = {
  name: '', whatsapp: '', phone: '', address: '',
  city: '', state: 'Gujarat', village: '', pincode: '',
  aadhar: '', pan: '',
};

const INDIAN_STATES = [
  'Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa','Gujarat','Haryana',
  'Himachal Pradesh','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur',
  'Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana',
  'Tripura','Uttar Pradesh','Uttarakhand','West Bengal','Delhi','Jammu & Kashmir','Ladakh',
  'Puducherry','Chandigarh','Dadra & Nagar Haveli','Daman & Diu','Lakshadweep','Andaman & Nicobar',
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
  return { ...item, metal_value: metalValue, making_charge_amount: makingAmt, addons_total: addonsTotal, stone_charge: addonsTotal, cgst_amount: cgst, sgst_amount: sgst, total_value: subtotal + cgst + sgst };
}

function fmtINR(n) { return (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }

// ─── Terminal Input Component ────────────────────────────────────────────────
function TInput({ label, required, error, className = '', ...props }) {
  return (
    <div className={className}>
      <label style={{ fontFamily: TF }} className="block text-xs font-medium text-gray-500 mb-1 uppercase tracking-wider">
        {label} {required && <span style={{ color: GREEN }}>*</span>}
      </label>
      <input {...props} style={{ fontFamily: TF }}
        className={`w-full border px-3 py-2.5 text-sm focus:outline-none focus:ring-1 ${error ? 'border-red-400 focus:ring-red-400 bg-red-50' : 'border-gray-300 focus:ring-[#00D084] bg-white'}`}
      />
      {error && <p style={{ fontFamily: TF }} className="text-xs text-red-500 mt-1">! {error}</p>}
    </div>
  );
}

// ─── Terminal Stepper ────────────────────────────────────────────────────────
function TerminalStepper({ current, onStep, canGoTo }) {
  const steps = [
    { id: 'customer', num: '01', label: 'customer' },
    { id: 'items', num: '02', label: 'items' },
    { id: 'payment', num: '03', label: 'payment' },
  ];
  const currentIdx = steps.findIndex(s => s.id === current);

  return (
    <>
      {/* Desktop stepper */}
      <div className="hidden sm:flex items-center justify-center gap-2 py-3 bg-white border-b" style={{ borderColor: BORDER, fontFamily: TF }}>
        {steps.map((s, i) => {
          const isDone = currentIdx > i;
          const isActive = s.id === current;
          return (
            <React.Fragment key={s.id}>
              {i > 0 && <div className="w-10 h-px" style={{ background: isDone ? GREEN : '#333' }} />}
              <button onClick={() => canGoTo(s.id) && onStep(s.id)} disabled={!canGoTo(s.id)}
                className="flex items-center gap-2 px-4 py-2 text-xs font-medium transition-all"
                style={{
                  background: isActive ? GREEN : isDone ? '#1A1A1A' : '#1A1A1A',
                  color: isActive ? DARK : isDone ? GREEN : '#666',
                }}>
                <span className="font-bold">{isDone ? '[✓]' : `[${s.num}]`}</span>
                <span className={isActive ? 'font-bold' : ''}>{s.label}{isActive ? ' [ACTIVE]' : ''}</span>
              </button>
            </React.Fragment>
          );
        })}
      </div>
      {/* Mobile stepper */}
      <div className="flex sm:hidden items-center justify-center gap-2 py-2 bg-white border-b" style={{ borderColor: BORDER, fontFamily: TF }}>
        {steps.map((s, i) => {
          const isDone = currentIdx > i;
          const isActive = s.id === current;
          return (
            <React.Fragment key={s.id}>
              {i > 0 && <span className="text-gray-300" style={{ fontFamily: TF }}>──</span>}
              <button onClick={() => canGoTo(s.id) && onStep(s.id)} disabled={!canGoTo(s.id)}
                className="flex items-center gap-1 px-2 py-1 text-[10px]"
                style={{ color: isActive ? GREEN : isDone ? GREEN : LGRAY, fontWeight: isActive ? 700 : 400 }}>
                <span>{isDone ? '✓' : `[${i + 1}]`}</span>
                <span className="uppercase">{s.label}</span>
              </button>
            </React.Fragment>
          );
        })}
      </div>
    </>
  );
}

// ─── Customer Search ─────────────────────────────────────────────────────────
function CustomerSearch({ onSelect }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const ref = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setShow(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const doSearch = useCallback(async (q) => {
    if (q.length < 2) { setResults([]); return; }
    setLoading(true);
    try {
      const res = await get(`/billing/customer-search?q=${encodeURIComponent(q)}`);
      setResults(res.data || res || []);
      setShow(true);
    } catch { setResults([]); }
    finally { setLoading(false); }
  }, []);

  return (
    <div ref={ref} className="relative">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" style={{ fontFamily: TF, fontSize: 12 }}>$</span>
          <input value={query} style={{ fontFamily: TF }}
            onChange={e => { setQuery(e.target.value); clearTimeout(timerRef.current); timerRef.current = setTimeout(() => doSearch(e.target.value), 300); }}
            onFocus={() => results.length > 0 && setShow(true)}
            placeholder="search..."
            className="w-full pl-8 pr-3 py-2.5 border text-sm focus:outline-none focus:ring-1 focus:ring-[#00D084]"
            style={{ fontFamily: TF, borderColor: BORDER }}
          />
          {loading && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 animate-spin" size={14} />}
        </div>
        <button onClick={() => doSearch(query)} style={{ fontFamily: TF, background: DARK, color: '#fff' }}
          className="px-4 py-2.5 text-xs font-bold tracking-wider">SEARCH</button>
      </div>
      {show && results.length > 0 && (
        <div className="absolute z-20 w-full mt-1 bg-white border shadow-lg max-h-48 overflow-auto" style={{ borderColor: BORDER }}>
          {results.map((c) => (
            <button key={c.id} onClick={() => { onSelect(c); setQuery(''); setShow(false); }}
              className="w-full text-left px-3 py-2 hover:bg-gray-50 border-b last:border-0 text-xs" style={{ fontFamily: TF, borderColor: '#f0f0f0' }}>
              <span className="font-bold">{c.name}</span>
              {c.contact && <span className="text-gray-400 ml-2">{c.contact}</span>}
              {c.city && <span className="text-gray-400 ml-2">:: {c.city}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// MAIN POS COMPONENT
// ═════════════════════════════════════════════════════════════════════════════

export default function POS() {
  const [step, setStep] = useState('customer');
  const [customer, setCustomer] = useState({ ...EMPTY_CUSTOMER });
  const [customerErrors, setCustomerErrors] = useState({});
  const [items, setItems] = useState([]);
  const [showItemForm, setShowItemForm] = useState(false);
  const [editingItem, setEditingItem] = useState({ ...EMPTY_ITEM });
  const [editingIdx, setEditingIdx] = useState(null);
  const [barcodeInput, setBarcodeInput] = useState('');
  const barcodeRef = useRef(null);
  const [payments, setPayments] = useState([{ mode: 'Cash', reference: '', amount: '' }]);
  const [discountPercent, setDiscountPercent] = useState('');
  const [discountAmount, setDiscountAmount] = useState('');
  const [discountMode, setDiscountMode] = useState('amount');
  const [finalInvoice, setFinalInvoice] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notes, setNotes] = useState('');

  // Bill connection state
  const [connectQuery, setConnectQuery] = useState('');
  const [connectResults, setConnectResults] = useState([]);
  const [connectedBills, setConnectedBills] = useState([]);
  const [showConnect, setShowConnect] = useState(false);

  // Net weight auto-calc
  useEffect(() => {
    const gross = parseFloat(editingItem.gross_weight) || 0;
    const less = parseFloat(editingItem.less_weight) || 0;
    const nw = Math.max(0, gross - less).toFixed(3);
    if (nw !== editingItem.net_weight) setEditingItem(prev => ({ ...prev, net_weight: nw }));
  }, [editingItem.gross_weight, editingItem.less_weight]);

  // Totals
  const itemsSubtotal = items.reduce((s, i) => s + (i.total_value - i.cgst_amount - i.sgst_amount), 0);
  const cgstTotal = items.reduce((s, i) => s + i.cgst_amount, 0);
  const sgstTotal = items.reduce((s, i) => s + i.sgst_amount, 0);
  const itemsGross = items.reduce((s, i) => s + i.total_value, 0);
  let discount = discountMode === 'percent' ? ((parseFloat(discountPercent) || 0) / 100) * itemsGross : (parseFloat(discountAmount) || 0);
  const grandTotal = Math.max(0, itemsGross - discount);
  const roundOff = Math.round(grandTotal) - grandTotal;
  const roundedTotal = Math.round(grandTotal);
  const totalPaid = payments.reduce((s, p) => s + (parseFloat(p.amount) || 0), 0);
  const balanceDue = roundedTotal - totalPaid;

  // Validation
  const validateCustomer = () => {
    const errs = {};
    if (!customer.name.trim()) errs.name = 'required';
    if (!customer.whatsapp.trim()) errs.whatsapp = 'required';
    else if (!/^\d{10}$/.test(customer.whatsapp.trim())) errs.whatsapp = '10 digits required';
    if (customer.phone && !/^\d{10}$/.test(customer.phone.trim())) errs.phone = '10 digits required';
    if (!customer.address.trim()) errs.address = 'required';
    if (!customer.city.trim()) errs.city = 'required';
    if (!customer.state.trim()) errs.state = 'required';
    if (!customer.pincode.trim()) errs.pincode = 'required';
    else if (!/^\d{6}$/.test(customer.pincode.trim())) errs.pincode = '6 digits required';
    if (customer.aadhar && !/^\d{12}$/.test(customer.aadhar.replace(/\s/g, ''))) errs.aadhar = '12 digits required';
    if (customer.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(customer.pan.trim().toUpperCase())) errs.pan = 'format: ABCDE1234F';
    setCustomerErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const canGoTo = (id) => {
    if (id === 'customer') return true;
    if (id === 'items') return customer.name.trim().length > 0;
    if (id === 'payment') return items.length > 0 && customer.name.trim().length > 0;
    return false;
  };

  const handleStepChange = (newStep) => {
    if (step === 'customer' && newStep === 'items') { if (!validateCustomer()) { toast.error('Fix customer details'); return; } }
    if (newStep === 'payment' && items.length === 0) { toast.error('Add items first'); return; }
    setStep(newStep);
  };

  const handleCustomerSelect = (c) => {
    setCustomer({ name: c.name || '', whatsapp: c.contact || '', phone: '', address: c.address || '', city: c.city || '', state: c.state || 'Gujarat', village: c.village || '', pincode: c.pincode || '', aadhar: '', pan: '' });
    setCustomerErrors({});
    toast.success(`Loaded ${c.name}`);
  };

  // Barcode
  const handleBarcodeSubmit = async (e) => {
    e.preventDefault();
    if (!barcodeInput.trim()) return;
    try {
      const stockRes = await get(`/stock/barcode/${barcodeInput.trim()}`);
      const stockItem = stockRes.data || stockRes;
      const newItem = calcItem({ ...EMPTY_ITEM, description: stockItem.product_name || '', purity: stockItem.purity || '22K', gross_weight: stockItem.gross_weight || '', less_weight: stockItem.less_weight || '', net_weight: stockItem.net_weight || '', hsn: stockItem.hsn || '7113', huid: stockItem.huid || '' });
      setItems(prev => [...prev, newItem]);
      toast.success('Item added from stock');
    } catch { toast.error('Barcode not found'); }
    setBarcodeInput('');
    barcodeRef.current?.focus();
  };

  // Addons
  const addAddon = (type) => {
    const cfg = ADDON_TYPES.find(a => a.type === type);
    setEditingItem(prev => ({ ...prev, addons: [...prev.addons, { ...EMPTY_ADDON, addon_type: type, quantity: cfg.hasQty ? 1 : 0, rate: cfg.defaultRate, amount: cfg.defaultRate || 0 }] }));
  };
  const updateAddon = (idx, field, val) => {
    setEditingItem(prev => {
      const addons = prev.addons.map((a, i) => {
        if (i !== idx) return a;
        const u = { ...a, [field]: val };
        const cfg = ADDON_TYPES.find(t => t.type === u.addon_type);
        if (field !== 'amount' && cfg) {
          if (cfg.hasWeight && cfg.hasQty) u.amount = (parseFloat(u.weight) || 0) * (parseFloat(u.rate) || 0) * (parseInt(u.quantity) || 1);
          else if (cfg.hasQty && !cfg.hasWeight) u.amount = (parseInt(u.quantity) || 1) * (parseFloat(u.rate) || 0);
        }
        return u;
      });
      return { ...prev, addons };
    });
  };
  const removeAddon = (idx) => setEditingItem(prev => ({ ...prev, addons: prev.addons.filter((_, i) => i !== idx) }));

  // Items
  const saveItem = () => {
    const calc = calcItem(editingItem);
    if (!calc.description.trim()) { toast.error('Enter item name'); return; }
    if (!calc.net_weight || parseFloat(calc.net_weight) <= 0) { toast.error('Enter weight'); return; }
    if (!calc.metal_rate || parseFloat(calc.metal_rate) <= 0) { toast.error('Enter rate'); return; }
    if (editingIdx !== null) { setItems(prev => prev.map((it, i) => i === editingIdx ? calc : it)); toast.success('Item updated'); }
    else { setItems(prev => [...prev, calc]); toast.success('Item added'); }
    setEditingItem({ ...EMPTY_ITEM }); setEditingIdx(null); setShowItemForm(false);
  };
  const editItem = (idx) => { setEditingItem({ ...items[idx] }); setEditingIdx(idx); setShowItemForm(true); };
  const removeItem = (idx) => setItems(items.filter((_, i) => i !== idx));

  // Payments
  const addPaymentRow = () => setPayments(prev => [...prev, { mode: 'Cash', reference: '', amount: '' }]);
  const removePaymentRow = (idx) => setPayments(payments.filter((_, i) => i !== idx));
  const updatePayment = (idx, field, val) => setPayments(prev => prev.map((p, i) => i === idx ? { ...p, [field]: val } : p));
  const fillRemaining = (idx) => {
    const otherPaid = payments.reduce((s, p, i) => i === idx ? s : s + (parseFloat(p.amount) || 0), 0);
    updatePayment(idx, 'amount', Math.max(0, roundedTotal - otherPaid).toString());
  };

  // Checkout
  const handleCheckout = async () => {
    if (items.length === 0) { toast.error('No items'); return; }
    if (!validateCustomer()) { toast.error('Fix customer details'); setStep('customer'); return; }
    setIsSubmitting(true);
    try {
      const payload = {
        customer_name: customer.name, customer_whatsapp: customer.whatsapp || null, customer_phone: customer.phone || null,
        customer_address: customer.address || null, customer_city: customer.city || null, customer_state: customer.state || null,
        customer_village: customer.village || null, customer_pincode: customer.pincode || null,
        customer_aadhar: customer.aadhar || null, customer_pan: customer.pan ? customer.pan.toUpperCase() : null,
        items: items.map(i => ({
          description: i.description, sub_description: i.sub_description, huid: i.huid, qty: parseInt(i.qty) || 1,
          hsn: i.hsn, purity: i.purity, gross_weight: parseFloat(i.gross_weight) || 0, less_weight: parseFloat(i.less_weight) || 0,
          net_weight: parseFloat(i.net_weight) || 0, metal_rate: parseFloat(i.metal_rate) || 0, metal_value: i.metal_value,
          making_charge_type: i.making_charge_type, making_charge_rate: parseFloat(i.making_charge_rate) || 0,
          making_charge_amount: i.making_charge_amount,
          addons: (i.addons || []).map(a => ({ addon_type: a.addon_type, label: a.label || null, quantity: parseInt(a.quantity) || 1, weight: parseFloat(a.weight) || 0, rate: parseFloat(a.rate) || 0, amount: parseFloat(a.amount) || 0 })),
          addons_total: i.addons_total, stone_charge: i.addons_total, other_charges: 0,
          cgst_amount: i.cgst_amount, sgst_amount: i.sgst_amount, total_value_before_tax: i.total_value - i.cgst_amount - i.sgst_amount,
          is_unstock: i.is_unstock || false,
        })),
        subtotal: itemsSubtotal, discount_percent: discountMode === 'percent' ? parseFloat(discountPercent) || 0 : null, discount_amount: discount,
        tax_details: { cgst_percent: 1.5, cgst_amount: cgstTotal, sgst_percent: 1.5, sgst_amount: sgstTotal, igst_percent: 0, igst_amount: 0, total_tax: cgstTotal + sgstTotal },
        grand_total: roundedTotal, round_off: roundOff,
        payments: payments.filter(p => parseFloat(p.amount) > 0).map(p => ({ method: p.mode, reference_number: p.reference || null, amount: parseFloat(p.amount) })),
        balance_due: balanceDue, notes: notes || null, status: 'Draft',
      };
      const draftRes = await post('/invoices/draft', payload);
      const draft = draftRes.data || draftRes;
      const finalRes = await put(`/invoices/${draft.id}/finalize`);
      const finalized = finalRes.data || finalRes;
      setFinalInvoice(finalized);
      setStep('done');
      toast.success(`Invoice ${finalized.invoice_number} created!`);
    } catch (err) {
      console.error('Invoice creation failed:', err?.response?.data || err?.message || err);
      toast.error(err?.response?.data?.detail || 'Failed to create invoice');
    } finally { setIsSubmitting(false); }
  };

  const openPDF = () => { if (finalInvoice?.id) window.open(`/api/invoices/${finalInvoice.id}/pdf`, '_blank'); };
  const openCertificate = (idx) => { if (finalInvoice?.id) window.open(`/api/invoices/${finalInvoice.id}/certificate/${idx}`, '_blank'); };

  const resetPOS = () => {
    setStep('customer'); setCustomer({ ...EMPTY_CUSTOMER }); setCustomerErrors({}); setItems([]);
    setPayments([{ mode: 'Cash', reference: '', amount: '' }]); setDiscountPercent(''); setDiscountAmount('');
    setDiscountMode('amount'); setFinalInvoice(null); setEditingItem({ ...EMPTY_ITEM }); setEditingIdx(null);
    setShowItemForm(false); setNotes(''); setConnectQuery(''); setConnectResults([]); setConnectedBills([]); setShowConnect(false);
  };

  const searchBillsForConnect = async (q) => {
    if (q.length < 1) { setConnectResults([]); return; }
    try { const res = await get(`/invoices/search?q=${encodeURIComponent(q)}`); setConnectResults((res.data || res || []).filter(b => b.id !== finalInvoice?.id)); } catch { setConnectResults([]); }
  };
  const connectBill = async (targetId) => {
    if (!finalInvoice?.id) return;
    try {
      await post(`/invoices/${finalInvoice.id}/connect/${targetId}`);
      toast.success('Bill connected');
      setConnectQuery(''); setConnectResults([]);
      const res = await get(`/invoices/${finalInvoice.id}/connected`);
      setConnectedBills(res.data || res || []);
    } catch { toast.error('Failed to connect'); }
  };

  // ── BILL SUMMARY (shared between desktop sidebar & mobile card) ──
  const BillSummary = ({ className = '' }) => (
    <div className={className} style={{ background: '#0D0D0D', color: '#fff', fontFamily: TF }}>
      {/* Customer */}
      <div className="px-5 py-4 border-b" style={{ borderColor: '#222' }}>
        <div className="text-[10px] font-bold tracking-widest" style={{ color: '#555' }}>// customer_info</div>
        <div className="font-bold text-sm mt-1">{customer.name || '—'}</div>
        {customer.whatsapp && <div className="text-xs" style={{ color: '#555' }}>{customer.whatsapp}{customer.city ? ` :: ${customer.city}` : ''}</div>}
      </div>
      {/* Items */}
      <div className="px-5 py-4 flex-1">
        <div className="text-[10px] font-bold tracking-widest mb-3" style={{ color: '#555' }}>// bill_summary</div>
        {items.length === 0 ? <div className="text-xs text-center py-6" style={{ color: '#444' }}>no items</div> : (
          <div className="space-y-2 mb-4">
            {items.map((item, idx) => (
              <div key={idx} className="flex justify-between text-xs">
                <span style={{ color: '#999' }} className="truncate mr-2">{item.description} <span style={{ color: '#555' }}>×{item.qty}</span></span>
                <span style={{ color: '#ccc' }}>₹{fmtINR(item.total_value)}</span>
              </div>
            ))}
          </div>
        )}
        <div className="border-t pt-3 space-y-1.5" style={{ borderColor: '#222' }}>
          <div className="flex justify-between text-xs" style={{ color: '#777' }}><span>item_subtotal</span><span>₹{fmtINR(itemsSubtotal)}</span></div>
          <div className="flex justify-between text-xs" style={{ color: '#555' }}><span>tax_gst_3pct</span><span>₹{fmtINR(cgstTotal + sgstTotal)}</span></div>
          {discount > 0 && <div className="flex justify-between text-xs text-red-400"><span>discount_applied</span><span>-₹{fmtINR(discount)}</span></div>}
        </div>
      </div>
      {/* Total */}
      <div className="px-5 py-4 border-t" style={{ borderColor: '#222' }}>
        <div className="flex justify-between items-end">
          <span className="text-[10px] font-bold tracking-widest" style={{ color: '#555' }}>$ grand_total</span>
          <span className="text-2xl font-bold" style={{ color: GREEN }}>₹{fmtINR(roundedTotal)}</span>
        </div>
        {step === 'payment' && totalPaid > 0 && balanceDue !== 0 && (
          <div className={`flex justify-between text-xs mt-2 font-bold ${balanceDue > 0 ? 'text-amber-400' : 'text-green-400'}`}>
            <span>{balanceDue > 0 ? 'balance_due' : 'advance_cr'}</span>
            <span>₹{fmtINR(Math.abs(balanceDue))}</span>
          </div>
        )}
      </div>
    </div>
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // DONE SCREEN
  // ═══════════════════════════════════════════════════════════════════════════
  if (step === 'done') {
    return (
      <div className="min-h-[calc(100vh-64px)] flex items-center justify-center p-4 sm:p-8" style={{ background: PAGE_BG, fontFamily: TF }}>
        <div className="bg-white border max-w-2xl w-full" style={{ borderColor: BORDER }}>
          {/* Header */}
          <div className="text-center p-8 border-b" style={{ borderColor: BORDER }}>
            <div className="w-16 h-16 mx-auto mb-4 flex items-center justify-center" style={{ background: GREEN }}>
              <CheckCircle size={32} color={DARK} />
            </div>
            <div className="text-xs mb-1" style={{ color: GRAY }}>// invoice_created_successfully</div>
            <div className="text-xl font-bold mb-1" style={{ color: GREEN }}>{finalInvoice?.invoice_number}</div>
            <div className="text-sm" style={{ color: LGRAY }}>{customer.name}</div>
            <div className="text-3xl font-bold mt-2">₹{fmtINR(roundedTotal)}</div>
          </div>
          {/* Actions */}
          <div className="flex gap-2 p-4 border-b" style={{ borderColor: BORDER }}>
            <button onClick={openPDF} className="flex-1 flex items-center justify-center gap-2 py-3 text-xs font-bold" style={{ background: DARK, color: '#fff' }}>
              <Printer size={16} /> $ print_invoice
            </button>
            <button onClick={resetPOS} className="flex-1 flex items-center justify-center gap-2 py-3 text-xs font-bold" style={{ background: GREEN, color: DARK }}>
              <Plus size={16} /> $ new_bill
            </button>
          </div>
          {/* Certificates */}
          {items.length > 0 && (
            <div className="p-4 border-b" style={{ borderColor: BORDER }}>
              <div className="text-[10px] font-bold tracking-widest mb-3" style={{ color: GRAY }}>// certificates_of_authenticity</div>
              {items.map((item, idx) => (
                <div key={idx} className="flex items-center justify-between py-2 border-b last:border-0" style={{ borderColor: '#f0f0f0' }}>
                  <div className="text-xs"><span className="font-bold">{item.description}</span> <span style={{ color: LGRAY }}>{item.purity}</span>{item.huid && <span style={{ color: LGRAY }}> :: HUID:{item.huid}</span>}</div>
                  <button onClick={() => openCertificate(idx)} className="text-[10px] font-bold px-3 py-1 border" style={{ borderColor: GREEN, color: GREEN }}>CERT</button>
                </div>
              ))}
            </div>
          )}
          {/* Bill Connection */}
          <div className="p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-[10px] font-bold tracking-widest" style={{ color: GRAY }}>// connected_bills</span>
              <button onClick={() => setShowConnect(!showConnect)} className="text-[10px] font-bold" style={{ color: GREEN }}>{showConnect ? 'close' : '+ connect_bill'}</button>
            </div>
            {showConnect && (
              <div className="mb-3">
                <input value={connectQuery} onChange={e => { setConnectQuery(e.target.value); searchBillsForConnect(e.target.value); }}
                  placeholder="$ search --invoice-number or --customer..." className="w-full border px-3 py-2 text-xs" style={{ borderColor: BORDER }} />
                {connectResults.length > 0 && (
                  <div className="border mt-1" style={{ borderColor: BORDER }}>
                    {connectResults.map(b => (
                      <button key={b.id} onClick={() => connectBill(b.id)} className="w-full text-left px-3 py-2 hover:bg-gray-50 text-xs flex justify-between border-b last:border-0" style={{ borderColor: '#f0f0f0' }}>
                        <span><span className="font-bold">{b.invoice_number}</span> <span style={{ color: LGRAY }}>{b.customer_name}</span></span>
                        <span style={{ color: LGRAY }}>₹{fmtINR(b.grand_total)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {connectedBills.length > 0 && connectedBills.map(b => (
              <div key={b.id} className="flex justify-between px-3 py-2 mb-1 text-xs" style={{ background: '#1A1A1A', color: GREEN }}>
                <span>{b.invoice_number} :: {b.customer_name}</span>
                <span>₹{fmtINR(b.grand_total)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MAIN LAYOUT
  // ═══════════════════════════════════════════════════════════════════════════
  return (
    <div className="flex flex-col h-[calc(100vh-64px)]" style={{ background: PAGE_BG, fontFamily: TF }}>
      {/* Terminal Header */}
      <div className="flex items-center justify-between px-4 sm:px-10 h-12" style={{ background: DARK }}>
        <div className="flex items-center gap-2 sm:gap-3">
          <span className="text-base font-bold" style={{ color: GREEN }}>&gt;</span>
          <span className="text-sm font-medium text-white">pos_terminal</span>
        </div>
        <div className="hidden sm:flex items-center gap-8 text-xs">
          <span style={{ color: GREEN }}>[POS]</span>
          <span style={{ color: GRAY }}>CUSTOMERS</span>
          <span style={{ color: GRAY }}>INVENTORY</span>
          <span style={{ color: GRAY }}>REPORTS</span>
        </div>
        <span className="text-xs sm:hidden" style={{ color: GRAY }}>// {step}_step</span>
      </div>

      {/* Stepper */}
      <TerminalStepper current={step} onStep={handleStepChange} canGoTo={canGoTo} />

      <div className="flex flex-1 overflow-hidden">
        {/* ── LEFT CONTENT ── */}
        <div className="flex-1 overflow-auto">

          {/* ═══ STEP 1: CUSTOMER ═══ */}
          {step === 'customer' && (
            <div className="max-w-[860px] mx-auto p-4 sm:p-10 space-y-6">
              {/* Search */}
              <div className="bg-white border p-4 sm:p-6" style={{ borderColor: BORDER }}>
                <div className="text-xs mb-3" style={{ color: LGRAY }}>// find_saved_customer</div>
                <CustomerSearch onSelect={handleCustomerSelect} />
              </div>
              {/* Form */}
              <div className="bg-white border p-4 sm:p-6" style={{ borderColor: BORDER }}>
                <div className="text-xs mb-4" style={{ color: LGRAY }}>// new_customer_details</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <TInput label="CUSTOMER_NAME" required value={customer.name} onChange={e => setCustomer(p => ({ ...p, name: e.target.value }))} error={customerErrors.name} className="sm:col-span-2" />
                  <TInput label="WHATSAPP_NUMBER" required value={customer.whatsapp} onChange={e => setCustomer(p => ({ ...p, whatsapp: e.target.value.replace(/\D/g, '').slice(0, 10) }))} error={customerErrors.whatsapp} maxLength={10} inputMode="numeric" />
                  <TInput label="OTHER_PHONE (optional)" value={customer.phone} onChange={e => setCustomer(p => ({ ...p, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))} error={customerErrors.phone} maxLength={10} inputMode="numeric" />
                  <TInput label="ADDRESS" required value={customer.address} onChange={e => setCustomer(p => ({ ...p, address: e.target.value }))} error={customerErrors.address} className="sm:col-span-2" />
                  <TInput label="CITY" required value={customer.city} onChange={e => setCustomer(p => ({ ...p, city: e.target.value }))} error={customerErrors.city} />
                  <div>
                    <label style={{ fontFamily: TF }} className="block text-xs font-medium text-gray-500 mb-1 uppercase tracking-wider">STATE <span style={{ color: GREEN }}>*</span></label>
                    <select value={customer.state} onChange={e => setCustomer(p => ({ ...p, state: e.target.value }))} style={{ fontFamily: TF }}
                      className="w-full border border-gray-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-[#00D084] bg-white">
                      <option value="">--select--</option>
                      {INDIAN_STATES.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <TInput label="VILLAGE_TOWN" value={customer.village} onChange={e => setCustomer(p => ({ ...p, village: e.target.value }))} />
                  <TInput label="PINCODE" required value={customer.pincode} onChange={e => setCustomer(p => ({ ...p, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))} error={customerErrors.pincode} maxLength={6} inputMode="numeric" />
                  <TInput label="AADHAR_NUMBER" value={customer.aadhar} onChange={e => setCustomer(p => ({ ...p, aadhar: e.target.value.replace(/\D/g, '').slice(0, 12) }))} error={customerErrors.aadhar} maxLength={12} inputMode="numeric" />
                  <TInput label="PAN_CARD" value={customer.pan} onChange={e => setCustomer(p => ({ ...p, pan: e.target.value.toUpperCase().slice(0, 10) }))} error={customerErrors.pan} maxLength={10} />
                </div>
              </div>
              {/* Continue */}
              <button onClick={() => handleStepChange('items')} className="w-full py-3 text-sm font-bold flex items-center justify-center gap-2" style={{ background: GREEN, color: DARK }}>
                &gt; CONTINUE TO ITEMS
              </button>
            </div>
          )}

          {/* ═══ STEP 2: ITEMS ═══ */}
          {step === 'items' && (
            <div className="max-w-[960px] mx-auto p-4 sm:p-6 space-y-4">
              {/* Barcode */}
              <div className="bg-white border p-3 sm:p-4" style={{ borderColor: BORDER }}>
                <div className="text-[10px] mb-2" style={{ color: LGRAY }}>$ scan_item --barcode</div>
                <form onSubmit={handleBarcodeSubmit} className="flex gap-2">
                  <input ref={barcodeRef} value={barcodeInput} onChange={e => setBarcodeInput(e.target.value)} placeholder="scan_barcode or type item code..." style={{ fontFamily: TF, borderColor: BORDER }}
                    className="flex-1 border px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-[#00D084]" />
                  <button type="submit" className="px-4 py-2.5 text-xs font-bold" style={{ background: DARK, color: '#fff', fontFamily: TF }}>LOOKUP</button>
                </form>
              </div>

              {/* Add item */}
              {!showItemForm ? (
                <button onClick={() => { setEditingItem({ ...EMPTY_ITEM }); setEditingIdx(null); setShowItemForm(true); }}
                  className="w-full border py-3 text-xs font-medium flex items-center justify-center gap-2" style={{ borderColor: '#333', fontFamily: TF }}>
                  + add_item_manually
                </button>
              ) : (
                <div className="bg-white border p-4" style={{ borderColor: BORDER }}>
                  <div className="flex justify-between items-center mb-4">
                    <span className="text-xs" style={{ color: LGRAY }}>// {editingIdx !== null ? 'edit' : 'new'}_item</span>
                    <button onClick={() => { setShowItemForm(false); setEditingIdx(null); }}><X size={16} color={LGRAY} /></button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <TInput label="ITEM_NAME" required value={editingItem.description} onChange={e => setEditingItem(p => ({ ...p, description: e.target.value }))} className="col-span-2" />
                    <TInput label="SUB_DESC" value={editingItem.sub_description} onChange={e => setEditingItem(p => ({ ...p, sub_description: e.target.value }))} />
                    <div>
                      <label style={{ fontFamily: TF }} className="block text-xs font-medium text-gray-500 mb-1 uppercase tracking-wider">PURITY</label>
                      <select value={editingItem.purity} onChange={e => setEditingItem(p => ({ ...p, purity: e.target.value }))} style={{ fontFamily: TF }}
                        className="w-full border border-gray-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-[#00D084] bg-white">
                        {PURITY_OPTIONS.map(o => <option key={o}>{o}</option>)}
                      </select>
                    </div>
                    <TInput label="QTY" type="number" min="1" value={editingItem.qty} onChange={e => setEditingItem(p => ({ ...p, qty: e.target.value }))} />
                    <TInput label="HSN" value={editingItem.hsn} onChange={e => setEditingItem(p => ({ ...p, hsn: e.target.value }))} />
                    <TInput label="RATE_PER_GRAM" required type="number" value={editingItem.metal_rate} onChange={e => setEditingItem(p => ({ ...p, metal_rate: e.target.value }))} />
                    <TInput label="GROSS_WT" required type="number" step="0.001" value={editingItem.gross_weight} onChange={e => setEditingItem(p => ({ ...p, gross_weight: e.target.value }))} />
                    <TInput label="LESS_WT" type="number" step="0.001" value={editingItem.less_weight} onChange={e => setEditingItem(p => ({ ...p, less_weight: e.target.value }))} />
                    <div>
                      <label style={{ fontFamily: TF }} className="block text-xs font-medium text-gray-500 mb-1 uppercase tracking-wider">NET_WT <span className="text-[10px]" style={{ color: GREEN }}>[auto]</span></label>
                      <div className="border px-3 py-2.5 text-sm font-bold" style={{ background: '#f0fff0', borderColor: GREEN, fontFamily: TF }}>{editingItem.net_weight || '0.000'}</div>
                    </div>
                  </div>
                  {/* Making */}
                  <div className="mt-3 flex gap-2">
                    <select value={editingItem.making_charge_type} onChange={e => setEditingItem(p => ({ ...p, making_charge_type: e.target.value }))} style={{ fontFamily: TF }}
                      className="border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-[#00D084] bg-white min-w-[120px]">
                      <option value="Fixed">Fixed ₹</option><option value="/g">₹/gram NW</option><option value="%">% of metal</option>
                    </select>
                    <input value={editingItem.making_charge_rate} onChange={e => setEditingItem(p => ({ ...p, making_charge_rate: e.target.value }))} type="number" step="0.01"
                      placeholder="making_charge" style={{ fontFamily: TF, borderColor: BORDER }} className="flex-1 border px-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-[#00D084]" />
                  </div>
                  {/* Addons */}
                  <div className="mt-3 border-t pt-3" style={{ borderColor: '#f0f0f0' }}>
                    <div className="text-[10px] mb-2" style={{ color: LGRAY }}>// additional_charges</div>
                    {editingItem.addons.map((addon, idx) => (
                      <div key={idx} className="flex items-center gap-2 mb-2 px-2 py-2" style={{ background: '#fafafa' }}>
                        <span className="text-[10px] font-bold min-w-[70px]">[{addon.addon_type.toUpperCase()}]</span>
                        {ADDON_TYPES.find(t => t.type === addon.addon_type)?.hasQty && <input value={addon.quantity} onChange={e => updateAddon(idx, 'quantity', e.target.value)} type="number" min="1" placeholder="qty" style={{ fontFamily: TF }} className="w-12 border px-1 py-1 text-[10px] text-center" />}
                        {ADDON_TYPES.find(t => t.type === addon.addon_type)?.hasWeight && <input value={addon.weight} onChange={e => updateAddon(idx, 'weight', e.target.value)} type="number" step="0.001" placeholder="wt" style={{ fontFamily: TF }} className="w-16 border px-1 py-1 text-[10px]" />}
                        {(ADDON_TYPES.find(t => t.type === addon.addon_type)?.hasWeight || ADDON_TYPES.find(t => t.type === addon.addon_type)?.hasQty) && <input value={addon.rate} onChange={e => updateAddon(idx, 'rate', e.target.value)} type="number" placeholder="rate" style={{ fontFamily: TF }} className="w-16 border px-1 py-1 text-[10px]" />}
                        {addon.addon_type === 'Other' && <input value={addon.label || ''} onChange={e => updateAddon(idx, 'label', e.target.value)} placeholder="label" style={{ fontFamily: TF }} className="w-20 border px-1 py-1 text-[10px]" />}
                        <span className="text-[10px]" style={{ color: LGRAY }}>₹</span>
                        <input value={addon.amount} onChange={e => updateAddon(idx, 'amount', parseFloat(e.target.value) || 0)} type="number" style={{ fontFamily: TF }} className="w-20 border px-1 py-1 text-[10px] font-bold ml-auto" />
                        <button onClick={() => removeAddon(idx)}><X size={12} color={LGRAY} /></button>
                      </div>
                    ))}
                    <div className="flex flex-wrap gap-1 mt-1">
                      {ADDON_TYPES.map(a => <button key={a.type} onClick={() => addAddon(a.type)} className="text-[10px] px-2 py-1 border" style={{ borderColor: '#ddd', fontFamily: TF }}>+ {a.type}</button>)}
                    </div>
                  </div>
                  {/* HUID */}
                  <div className="mt-3">
                    <label style={{ fontFamily: TF }} className="block text-xs font-medium text-gray-500 mb-1 uppercase tracking-wider">HUID {(parseInt(editingItem.qty) || 1) > 1 && <span style={{ color: GREEN }}>({editingItem.qty} codes)</span>}</label>
                    <input value={editingItem.huid} onChange={e => setEditingItem(p => ({ ...p, huid: e.target.value.toUpperCase().replace(/[^A-Z0-9,\s]/g, '') }))}
                      placeholder="e.g. Z11RHS" maxLength={(parseInt(editingItem.qty) || 1) > 1 ? undefined : 6}
                      style={{ fontFamily: TF, borderColor: BORDER }} className="w-full border px-3 py-2.5 text-sm uppercase tracking-widest focus:outline-none focus:ring-1 focus:ring-[#00D084]" />
                  </div>
                  {/* Unstock */}
                  <label className="flex items-center gap-2 mt-3 cursor-pointer">
                    <input type="checkbox" checked={editingItem.is_unstock} onChange={e => setEditingItem(p => ({ ...p, is_unstock: e.target.checked }))} className="w-3.5 h-3.5" />
                    <span className="text-[10px]" style={{ color: LGRAY }}>[UNSTOCK] off-book item, skip inventory</span>
                  </label>
                  {/* Preview */}
                  {(() => { const p = calcItem(editingItem); return p.total_value > 0 ? (
                    <div className="mt-3 px-3 py-2 text-xs flex justify-between" style={{ background: '#0D0D0D', color: GREEN, fontFamily: TF }}>
                      <span>metal:{fmtINR(p.metal_value)} + making:{fmtINR(p.making_charge_amount)} + addons:{fmtINR(p.addons_total)} + gst:{fmtINR(p.cgst_amount + p.sgst_amount)}</span>
                      <span className="font-bold">= ₹{fmtINR(p.total_value)}</span>
                    </div>
                  ) : null; })()}
                  <button onClick={saveItem} className="w-full mt-3 py-3 text-xs font-bold" style={{ background: GREEN, color: DARK, fontFamily: TF }}>
                    $ {editingIdx !== null ? 'update' : 'add'}_item --confirm
                  </button>
                </div>
              )}

              {/* Items list */}
              {items.length > 0 && (
                <div className="bg-white border" style={{ borderColor: BORDER }}>
                  <div className="flex items-center justify-between px-4 py-2 border-b" style={{ borderColor: BORDER }}>
                    <span className="text-xs" style={{ color: LGRAY }}>// bill_items</span>
                    <span className="text-xs" style={{ color: GRAY }}>{items.length} items</span>
                  </div>
                  {items.map((item, idx) => (
                    <div key={idx} className="px-4 py-3 border-b last:border-0" style={{ borderColor: '#f0f0f0' }}>
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold">{item.description}</span>
                            <span className="text-[10px] px-1.5 py-0.5 font-bold" style={{ background: '#f0f0f0', color: LGRAY }}>{item.purity}</span>
                            {item.is_unstock && <span className="text-[10px] px-1.5 py-0.5 font-bold" style={{ background: '#fff3cd', color: '#856404' }}>[UNSTOCK]</span>}
                          </div>
                          <div className="text-[10px] mt-1" style={{ color: LGRAY }}>
                            GW:{parseFloat(item.gross_weight || 0).toFixed(3)}g :: NW:{parseFloat(item.net_weight || 0).toFixed(3)}g :: Rate:₹{fmtINR(parseFloat(item.metal_rate))}/g
                            {item.making_charge_amount > 0 && ` :: Making:₹${fmtINR(item.making_charge_amount)}`}
                          </div>
                          {item.addons && item.addons.length > 0 && (
                            <div className="flex gap-1 mt-1">
                              {item.addons.map((a, ai) => (
                                <span key={ai} className="text-[10px] px-2 py-0.5 font-bold" style={{ background: GREEN + '15', color: GREEN }}>[{a.addon_type.toUpperCase()}] ₹{fmtINR(a.amount)}</span>
                              ))}
                            </div>
                          )}
                          {item.huid && <div className="text-[10px] mt-0.5" style={{ color: LGRAY }}>HUID: {item.huid}</div>}
                        </div>
                        <div className="flex items-center gap-3 ml-3">
                          <span className="text-sm font-bold">₹{fmtINR(item.total_value)}</span>
                          <button onClick={() => editItem(idx)} className="text-[10px] font-bold" style={{ color: LGRAY }}>[e]</button>
                          <button onClick={() => removeItem(idx)} className="text-[10px] font-bold" style={{ color: LGRAY }}>[x]</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Mobile bill summary */}
              <div className="lg:hidden"><BillSummary className="w-full" /></div>

              {/* Nav */}
              <div className="flex gap-2">
                <button onClick={() => handleStepChange('customer')} className="flex-1 py-3 border text-xs font-medium" style={{ borderColor: DARK, fontFamily: TF }}>&lt; back</button>
                <button onClick={() => handleStepChange('payment')} disabled={items.length === 0}
                  className="flex-[2] py-3 text-xs font-bold disabled:opacity-30" style={{ background: DARK, color: GREEN, fontFamily: TF }}>$ continue --payment &gt;</button>
              </div>
            </div>
          )}

          {/* ═══ STEP 3: PAYMENT ═══ */}
          {step === 'payment' && (
            <div className="max-w-[860px] mx-auto p-4 sm:p-6 space-y-4">
              {/* Discount */}
              <div className="bg-white border p-4" style={{ borderColor: BORDER }}>
                <div className="text-[10px] mb-3" style={{ color: LGRAY }}>// discount</div>
                <div className="flex gap-2 items-end">
                  <div className="flex border" style={{ borderColor: BORDER }}>
                    <button onClick={() => setDiscountMode('amount')} className="px-3 py-1.5 text-[10px] font-bold" style={{ background: discountMode === 'amount' ? DARK : '#fff', color: discountMode === 'amount' ? '#fff' : GRAY, fontFamily: TF }}>₹ AMT</button>
                    <button onClick={() => setDiscountMode('percent')} className="px-3 py-1.5 text-[10px] font-bold" style={{ background: discountMode === 'percent' ? DARK : '#fff', color: discountMode === 'percent' ? '#fff' : GRAY, fontFamily: TF }}>% PCT</button>
                  </div>
                  {discountMode === 'amount'
                    ? <TInput label="DISCOUNT_AMOUNT" type="number" className="flex-1" value={discountAmount} onChange={e => setDiscountAmount(e.target.value)} />
                    : <TInput label="DISCOUNT_PERCENT" type="number" className="flex-1" value={discountPercent} onChange={e => setDiscountPercent(e.target.value)} />}
                  {discount > 0 && <div className="text-xs font-bold text-red-500 pb-1" style={{ fontFamily: TF }}>-₹{fmtINR(discount)}</div>}
                </div>
              </div>
              {/* Payments */}
              <div className="bg-white border p-4" style={{ borderColor: BORDER }}>
                <div className="text-[10px] mb-3" style={{ color: LGRAY }}>// payment_methods</div>
                {payments.map((p, idx) => (
                  <div key={idx} className="flex gap-2 items-center mb-2">
                    <select value={p.mode} onChange={e => updatePayment(idx, 'mode', e.target.value)} style={{ fontFamily: TF, borderColor: BORDER }}
                      className="border px-2 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-[#00D084] bg-white min-w-[110px]">
                      {['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Old Gold Exchange'].map(m => <option key={m}>{m}</option>)}
                    </select>
                    <input value={p.reference} onChange={e => updatePayment(idx, 'reference', e.target.value)} placeholder="ref/utr" style={{ fontFamily: TF, borderColor: BORDER }}
                      className="flex-1 border px-2 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-[#00D084]" />
                    <input value={p.amount} onChange={e => updatePayment(idx, 'amount', e.target.value)} type="number" placeholder="₹ amount" style={{ fontFamily: TF, borderColor: BORDER }}
                      className="w-24 border px-2 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-[#00D084]" />
                    <button onClick={() => fillRemaining(idx)} className="text-[10px] font-bold px-2 py-1 border" style={{ borderColor: GREEN, color: GREEN, fontFamily: TF }}>FULL</button>
                    {payments.length > 1 && <button onClick={() => removePaymentRow(idx)}><X size={14} color={LGRAY} /></button>}
                  </div>
                ))}
                <button onClick={addPaymentRow} className="text-[10px] font-bold mt-1" style={{ color: GREEN, fontFamily: TF }}>+ add_payment_mode</button>
              </div>
              {/* Notes */}
              <div className="bg-white border p-4" style={{ borderColor: BORDER }}>
                <label style={{ fontFamily: TF }} className="block text-xs font-medium text-gray-500 mb-1 uppercase tracking-wider">NOTES (optional)</label>
                <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} style={{ fontFamily: TF, borderColor: BORDER }}
                  className="w-full border px-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-[#00D084] resize-none" />
              </div>
              {/* Mobile summary */}
              <div className="lg:hidden"><BillSummary className="w-full" /></div>
              {/* Nav */}
              <div className="flex gap-2">
                <button onClick={() => handleStepChange('items')} className="flex-1 py-3 border text-xs font-medium" style={{ borderColor: DARK, fontFamily: TF }}>&lt; back</button>
                <button onClick={handleCheckout} disabled={isSubmitting || items.length === 0}
                  className="flex-[2] py-4 text-sm font-bold disabled:opacity-30 flex items-center justify-center gap-2" style={{ background: GREEN, color: DARK, fontFamily: TF }}>
                  {isSubmitting ? <><Loader2 size={16} className="animate-spin" /> processing...</> : <span>$ generate_invoice --finalize &gt;</span>}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ── RIGHT SIDEBAR (desktop only) ── */}
        <div className="hidden lg:flex w-80 flex-col">
          <BillSummary className="flex flex-col h-full" />
        </div>
      </div>
    </div>
  );
}
