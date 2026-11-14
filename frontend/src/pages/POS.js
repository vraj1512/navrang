import React, { useState, useEffect, useRef, useCallback } from 'react';
import imageCompression from 'browser-image-compression';
import apiClient, { get, post, put, postFormData, getApiFirmId, getApiFirmToken } from '../utils/api';
import { compute21KRate } from '../utils/goldRates';
import { makingBillableWeight } from '../utils/makingWeight';
import {
  X, Printer, Plus, Trash2, CheckCircle, Search, Loader2,
  ScanLine, ChevronLeft, ChevronRight, ArrowRight, FileText,
  User, ShoppingBag, CreditCard, Diamond, Sparkles, Tag,
  Percent, RotateCcw, Pencil, ArrowLeft, Home, Share2, Camera, Images
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { HALLMARK_RATE_PER_PIECE } from '../features/stock/posAddons';
import { toast } from 'sonner';
import BillingPipeline from '../components/billing/BillingPipeline';
import CustomerMini360 from '../components/billing/CustomerMini360';
import { ALL_CITIES, getDistrictForCity } from '../data/gujaratLocations';
import useAutoDraft from '../hooks/useAutoDraft';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import ImagePickerModal from '../components/billing/ImagePickerModal';
import { stockToPosFields } from '../utils/stockToPosItem';
import { clampAdvanceAmount, findTrackedStockIssue, getTrackedStockIssue } from '../utils/posSafety';
import SplitRateEditor, { splitRateError } from '../components/SplitRateEditor';
import { calculateSplitRate, serializeRateSplits } from '../utils/rateSplits';
import { loadRecentSearches, rememberSearch } from './posSearchHistory';

// ─── Constants ───────────────────────────────────────────────────────────────
const PURITY_OPTIONS = ['24K', '22K', '21K', '20K', '18K', '14K', '9K', '24K Bar', '24K Coin', 'Silver', '999 Silver Bar', '98 Silver Chorsa', 'Platinum'];

// Decorative addons that change HSN to 71131940 (jewellery with stones/embellishments)
const DECORATIVE_ADDONS = ['Diamond', 'Kundan', 'Swaroski', 'Poto', 'Moti'];

// Compute HSN code from purity + addons
function computeHSN(purity, addons = []) {
  if (purity === '24K Bar') return '71081200';
  if (purity === '24K Coin') return '7118';
  if (purity === '999 Silver Bar') return '71069220';
  if (purity === '98 Silver Chorsa') return '71069210';
  if (purity === 'Silver') return '7114';
  if (purity === 'Platinum') return '7115';
  // Gold jewellery (22K, 20K, 18K, 14K, 9K, 24K jewellery)
  const hasDecorative = (addons || []).some(a => DECORATIVE_ADDONS.includes(a.addon_type));
  return hasDecorative ? '71131940' : '71131910';
}
const ADDON_TYPES = [
  { type: 'Diamond', icon: Diamond, hasWeight: true, hasQty: true, defaultRate: 0, color: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]' },
  { type: 'Swaroski', icon: Diamond, hasWeight: true, hasQty: true, defaultRate: 0, color: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]' },
  { type: 'Poto', icon: Diamond, hasWeight: true, hasQty: true, defaultRate: 0, color: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]' },
  { type: 'Moti', icon: Diamond, hasWeight: true, hasQty: true, defaultRate: 0, color: 'bg-[hsl(var(--destructive)/0.08)] text-destructive' },
  { type: 'Rhodium', icon: Sparkles, hasWeight: false, hasQty: false, defaultRate: 0, color: 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]' },
  { type: 'Oxodized', icon: Sparkles, hasWeight: false, hasQty: false, defaultRate: 0, color: 'bg-stone-100 text-stone-700 dark:text-stone-300' },
  { type: 'Color Painting', icon: Sparkles, hasWeight: false, hasQty: false, defaultRate: 0, color: 'bg-[hsl(var(--destructive)/0.08)] text-destructive' },
  { type: 'Kundan', icon: Sparkles, hasWeight: true, hasQty: true, defaultRate: 0, color: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]' },
  { type: 'Hallmark', icon: Tag, hasWeight: false, hasQty: true, defaultRate: HALLMARK_RATE_PER_PIECE, color: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]' },
  { type: 'Other', icon: Plus, hasWeight: true, hasQty: true, defaultRate: 0, color: 'bg-stone-50 text-stone-600 dark:text-stone-300' },
];
const EMPTY_ADDON = { addon_type: '', label: '', quantity: 1, weight: 0, rate: 0, amount: 0 };
const PURITY_COLORS = {
  '24K': 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border border-[#D9C9A8] dark:border-[#4A3D2A]',
  '24K Bar': 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border border-[#D9C9A8] dark:border-[#4A3D2A]',
  '24K Coin': 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border border-[#D9C9A8] dark:border-[#4A3D2A]',
  '22K': 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border border-[#D9C9A8] dark:border-[#4A3D2A]',
  '21K': 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border border-[#D9C9A8] dark:border-[#4A3D2A]',
  '20K': 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border border-[#D9C9A8] dark:border-[#4A3D2A]',
  '18K': 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] border border-border',
  '14K': 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] border border-border',
  '9K': 'bg-[hsl(var(--destructive)/0.08)] text-destructive border border-[hsl(var(--destructive)/0.3)]',
  'Silver': 'bg-stone-200 text-stone-700 dark:text-stone-300 border border-stone-400',
  '999 Silver Bar': 'bg-stone-300 text-stone-800 dark:text-stone-100 border border-stone-500',
  '98 Silver Chorsa': 'bg-stone-200 text-stone-800 dark:text-stone-100 border border-stone-400',
  'Platinum': 'bg-stone-200 text-stone-700 dark:text-stone-300 border border-stone-400',
};
// PURITY_HSN_MAP removed — now computed dynamically via computeHSN(purity, addons)
const EMPTY_ITEM = {
  description: '', sub_description: '', huid: '', qty: 1, hsn: '71131910', purity: '22K',
  gross_weight: '', less_weight: '', net_weight: '',
  metal_rate: '', rate_splits: [], metal_value: 0, making_charge_type: 'Fixed', making_charge_rate: '',
  making_charge_amount: 0, addons: [], addons_total: 0, is_unstock: true, item_image: null,
  cgst_amount: 0, sgst_amount: 0, igst_amount: 0, total_value: 0,
  ghat_type: null, ghat_value: '', ghat_amount: 0,
};
const EMPTY_CUSTOMER = {
  prefix: '', name: '', father_name: '', whatsapp: '', phone: '', address: '',
  city: '', state: 'Gujarat', village: '', pincode: '', aadhar: '', pan: '',
  gstin: '', business_name: '', community: '',
};
const COMMUNITIES = ['Hindu', 'Muslim', 'Jain', 'Vora', 'Patidar', 'Patel', 'Christian', 'Sikh', 'Other'];

// GSTIN format: 2 digits state + 5 letters PAN + 4 digits + 1 letter + 1 alphanumeric + Z + 1 alphanumeric
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

// First-2-chars of GSTIN → state name (matches backend gst_state_codes.py)
const GSTIN_STATE_MAP = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan',
  '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh',
  '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura',
  '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '32': 'Kerala',
  '33': 'Tamil Nadu', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
};

const SELLER_STATE_CODE = '24';  // Gujarat — Navrang Jewellers
const STATES = ['Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa','Gujarat','Haryana','Himachal Pradesh','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal','Delhi','Jammu & Kashmir','Ladakh','Puducherry','Chandigarh'];

// ─── Helpers ─────────────────────────────────────────────────────────────────
function calcItem(item, taxMode = 'cgst_sgst') {
  const nw = parseFloat(item.net_weight) || 0, rate = parseFloat(item.metal_rate) || 0;
  const splitCalculation = calculateSplitRate(item.rate_splits);
  const metalValue = splitCalculation.validCount >= 2 ? splitCalculation.totalValue : nw * rate;
  // Ghat — added to taxable subtotal (GST applies on ghat too)
  // "weight": ghat_value grams × metal_rate  |  "amount": ghat_value rupees directly
  let ghatAmt = 0;
  if (item.ghat_type === 'weight') ghatAmt = (parseFloat(item.ghat_value) || 0) * rate;
  else if (item.ghat_type === 'amount') ghatAmt = parseFloat(item.ghat_value) || 0;
  let makingAmt = 0; const mr = parseFloat(item.making_charge_rate) || 0;
  if (item.making_charge_type === 'Fixed') makingAmt = mr;
  else if (item.making_charge_type === '/g') makingAmt = mr * makingBillableWeight(nw);
  else if (item.making_charge_type === '%') makingAmt = (mr / 100) * metalValue;
  const addonsTotal = (item.addons || []).reduce((s, a) => s + (parseFloat(a.amount) || 0), 0);
  const sub = metalValue + ghatAmt + makingAmt + addonsTotal;
  let cgst = 0, sgst = 0, igst = 0;
  if (taxMode === 'igst') {
    igst = sub * 0.03;
  } else if (taxMode === 'cgst_sgst') {
    cgst = sub * 0.015;
    sgst = sub * 0.015;
  }
  // taxMode === 'none': all stay 0 (IE1 firm — no GST)
  return { ...item, metal_value: metalValue, ghat_amount: ghatAmt, making_charge_amount: makingAmt, addons_total: addonsTotal, stone_charge: addonsTotal, cgst_amount: cgst, sgst_amount: sgst, igst_amount: igst, total_value: sub + cgst + sgst + igst };
}
function fmtINR(n) { return (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }

// ─── Reusable Input ──────────────────────────────────────────────────────────
function Input({ label, required, error, className = '', ...props }) {
  return (
    <div className={className}>
      {label && <label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">{label} {required && <span className="text-[hsl(var(--success))]">*</span>}</label>}
      <input {...props} className={`w-full border-2 rounded-lg px-3 py-2.5 text-sm transition-colors focus:outline-none focus:ring-0 ${error ? 'border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] focus:border-[hsl(var(--destructive)/0.3)]' : 'border-stone-200 bg-white focus:border-[hsl(var(--success)/0.3)]'}`} />
      {error && <p className="text-[11px] text-destructive mt-0.5">{error}</p>}
    </div>
  );
}

// ─── Progress Bar ────────────────────────────────────────────────────────────
function StepProgress({ current }) {
  const idx = ['customer', 'items', 'payment'].indexOf(current);
  const labels = ['Customer', 'Items', 'Payment'];
  return (
    <div className="bg-card px-4 sm:px-6 py-3">
      <div className="flex gap-1.5 mb-2">
        {[0, 1, 2].map(i => <div key={i} className={`h-1 flex-1 rounded-full transition-colors duration-500 ${i <= idx ? 'bg-[hsl(var(--success))]' : 'bg-stone-200'}`} />)}
      </div>
      <div className="flex justify-between text-[10px] font-medium">
        {labels.map((l, i) => <span key={l} className={i <= idx ? 'text-[hsl(var(--success))]' : 'text-stone-500 dark:text-stone-400'}>{l}</span>)}
      </div>
    </div>
  );
}

// ─── Customer Search ─────────────────────────────────────────────────────────
function CustomerSearch({ onSelect }) {
  const [q, setQ] = useState(''), [results, setResults] = useState([]), [recent, setRecent] = useState(() => loadRecentSearches()), [show, setShow] = useState(false), [loading, setLoading] = useState(false), [searched, setSearched] = useState(false), [active, setActive] = useState(-1);
  const ref = useRef(null), timer = useRef(null), requestRef = useRef(0);
  useEffect(() => { const h = e => { if (ref.current && !ref.current.contains(e.target)) setShow(false); }; document.addEventListener('mousedown', h); return () => { document.removeEventListener('mousedown', h); clearTimeout(timer.current); requestRef.current += 1; }; }, []);
  const search = useCallback(async (value) => {
    const v = value.trim(), requestId = ++requestRef.current;
    if (v.length < 2) { setResults([]); setSearched(false); setShow(v.length === 0); setLoading(false); setActive(-1); return; }
    setLoading(true);
    try {
      const r = await get(`/billing/customer-search?q=${encodeURIComponent(v)}`);
      if (requestId !== requestRef.current) return;
      setResults(r.data || r || []); setSearched(true); setShow(true); setActive(-1);
    } catch {
      if (requestId !== requestRef.current) return;
      setResults([]); setSearched(false); setShow(false);
    } finally { if (requestId === requestRef.current) setLoading(false); }
  }, []);
  const hasQuery = Boolean(q.trim());
  const options = hasQuery ? results : recent;
  const menuOpen = show && (hasQuery ? searched : recent.length > 0);
  const choose = (customer) => {
    if (hasQuery) setRecent(rememberSearch(q));
    requestRef.current += 1;
    onSelect(customer);
    setQ(''); setShow(false); setSearched(false); setLoading(false); setActive(-1);
  };
  const applyRecent = (term) => {
    setQ(term); setShow(false); setSearched(false); setActive(-1);
    search(term);
  };
  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!menuOpen) setShow(true);
      setActive((index) => Math.min(index + 1, Math.max(options.length - 1, 0)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter' && menuOpen && active >= 0 && options[active]) {
      event.preventDefault();
      if (hasQuery) choose(options[active]); else applyRecent(options[active]);
    } else if (event.key === 'Escape') {
      setShow(false); setActive(-1);
    }
  };
  return (
    <div ref={ref} className="relative">
      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" size={17} />
        <input value={q} onChange={e => { const value = e.target.value; requestRef.current += 1; setQ(value); setShow(value.trim() === ''); setSearched(false); setLoading(false); setActive(-1); clearTimeout(timer.current); timer.current = setTimeout(() => search(value), 300); }}
          onFocus={() => { if (hasQuery ? searched : recent.length > 0) setShow(true); }}
          onKeyDown={onKeyDown}
          placeholder="Find existing customer by name or phone"
          aria-label="Search existing customers"
          role="combobox"
          aria-expanded={menuOpen}
          aria-controls="pos-customer-search-results"
          aria-autocomplete="list"
          autoComplete="off"
          className="w-full h-11 pl-10 pr-10 bg-stone-50 border border-stone-200 rounded-lg text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)] focus:bg-card focus:ring-2 focus:ring-ring transition-colors" />
        {loading && <Loader2 className="absolute right-3.5 top-1/2 -translate-y-1/2 animate-spin text-[hsl(var(--success))]" size={16} />}
      </div>
      {menuOpen && (
        <div id="pos-customer-search-results" className="absolute z-30 w-full mt-2 overflow-hidden bg-card rounded-lg border border-stone-200 shadow-card-lg shadow-card">
          <div className="flex items-center justify-between px-3 py-2 bg-stone-50 border-b border-stone-100">
            <span className="text-[10px] font-bold uppercase text-stone-500 dark:text-stone-400">{hasQuery ? 'Existing customers' : 'Recent searches'}</span>
            <span className="text-[10px] text-stone-500 dark:text-stone-400">{hasQuery ? `${results.length} found` : `${recent.length} recent`}</span>
          </div>
          {hasQuery ? (results.length > 0 ? (
            <div role="listbox" className="max-h-72 overflow-auto divide-y divide-stone-100">
              {results.map((c, index) => (
                <button type="button" role="option" aria-selected={index === active} key={c.id} onMouseEnter={() => setActive(index)} onClick={() => choose(c)}
                  className={`group w-full min-h-[58px] text-left px-3 py-2.5 focus:outline-none transition-colors ${index === active ? 'bg-[hsl(var(--success)/0.08)]' : 'hover:bg-[hsl(var(--success)/0.08)] focus:bg-[hsl(var(--success)/0.08)]'}`}>
                  <div className="flex items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-stone-100 text-stone-500 dark:text-stone-400 group-hover:bg-[hsl(var(--success)/0.08)] group-hover:text-[hsl(var(--success))]"><User size={16} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-stone-800 dark:text-stone-100">{[c.prefix, c.name].filter(Boolean).join(' ')}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-stone-500 dark:text-stone-400">{[c.contact, c.city, c.community].filter(Boolean).join(' · ') || 'No contact details'}</span>
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-stone-300 group-hover:text-[hsl(var(--success))]" />
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="px-4 py-4 text-center">
              <p className="text-sm font-semibold text-stone-700 dark:text-stone-300">No existing customer found</p>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">Enter the new customer details below.</p>
            </div>
          )) : (
            <div role="listbox" className="max-h-72 overflow-auto divide-y divide-stone-100">
              {recent.map((term, index) => (
                <button type="button" role="option" aria-selected={index === active} key={term} onMouseEnter={() => setActive(index)} onClick={() => applyRecent(term)}
                  className={`group flex w-full min-h-[44px] items-center gap-3 px-3 py-2.5 text-left focus:outline-none transition-colors ${index === active ? 'bg-[hsl(var(--success)/0.08)]' : 'hover:bg-[hsl(var(--success)/0.08)] focus:bg-[hsl(var(--success)/0.08)]'}`}>
                  <Search size={15} className="shrink-0 text-stone-500 dark:text-stone-400 group-hover:text-[hsl(var(--success))]" />
                  <span className="min-w-0 flex-1 truncate text-sm text-stone-700 dark:text-stone-300">{term}</span>
                  <ChevronRight size={15} className="shrink-0 text-stone-300 group-hover:text-[hsl(var(--success))]" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
export default function POS() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [resumeId, setResumeId] = useState(null);
  const [step, setStep] = useState('customer');
  const [customer, setCustomer] = useState({ ...EMPTY_CUSTOMER });
  const [customerType, setCustomerType] = useState('individual'); // 'individual' | 'firm'
  const [errors, setErrors] = useState({});
  const [items, setItems] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState({ ...EMPTY_ITEM });
  const [editIdx, setEditIdx] = useState(null);
  const [barcode, setBarcode] = useState('');
  const barcodeRef = useRef(null);
  // Stable idempotency key per checkout session — generated once on first finalize attempt,
  // reused on any retry within the same session, cleared after success or reset.
  const draftKeyRef = useRef(null);
  const finalizeKeyRef = useRef(null);
  const [payments, setPayments] = useState([{ mode: 'Cash', reference: '', amount: '' }]);
  const [discountMode, setDiscountMode] = useState('amount');
  const [discountAmt, setDiscountAmt] = useState('');
  const [discountPct, setDiscountPct] = useState('');
  const [advanceAmount, setAdvanceAmount] = useState('');
  const [advanceMode, setAdvanceMode] = useState('Cash');
  const [advanceRef, setAdvanceRef] = useState('');
  const [paymentDueDate, setPaymentDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [finalInvoice, setFinalInvoice] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [connectQ, setConnectQ] = useState('');
  const [connectResults, setConnectResults] = useState([]);
  const [connectedBills, setConnectedBills] = useState([]);
  const [showConnect, setShowConnect] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);
  const [customerDefaultGhat, setCustomerDefaultGhat] = useState({});
  const [pickerOpen, setPickerOpen] = useState(false);

  const { user } = useAuth();
  const { currentFirmId, isSecondFirmMode } = useSecondFirm();

  // Fetch today's gold rate on mount
  const [goldRates, setGoldRates] = useState(null);
  useEffect(() => {
    get('/gold-rates/today?profile=billing').then(r => setGoldRates(r.data || r)).catch(() => {});
  }, []);

  // Resume an existing Draft/Estimate — load it into the form
  useEffect(() => {
    const rid = searchParams.get('resume');
    if (!rid) return;
    get(`/invoices/${rid}`).then(r => {
      const inv = r.data || r;
      setResumeId(inv.id);
      setSelectedCustomerId(inv.customer_id || null);
      setCustomer({
        prefix: inv.customer_prefix || '', name: inv.customer_name || '',
        father_name: inv.customer_father_name || '', whatsapp: inv.customer_whatsapp || '',
        phone: inv.customer_phone || '', address: inv.customer_address || '',
        city: inv.customer_city || '', state: inv.customer_state || 'Gujarat',
        village: inv.customer_village || '', pincode: inv.customer_pincode || '',
        aadhar: inv.customer_aadhar || '', pan: inv.customer_pan || '',
        gstin: inv.customer_gstin || '', business_name: inv.customer_business_name || '',
        community: inv.customer_community || '',
      });
      if (inv.customer_gstin) setCustomerType('firm');
      if (inv.items?.length) {
        // Re-run each saved line through calcItem() so metal_value / making / ghat / tax /
        // total_value are recomputed. Without this the spread drops them (DB stores
        // total_value_before_tax, UI reads total_value) and every item shows ₹0 until
        // manually re-edited. The [taxMode] recalc effect below is only a backstop that
        // fires on tax-mode change, not on items load — so compute here at load time.
        setItems(inv.items.map(i => calcItem({
          ...EMPTY_ITEM, ...i,
          gross_weight: String(i.gross_weight || ''), less_weight: String(i.less_weight || ''),
          net_weight: String(i.net_weight || ''), metal_rate: String(i.metal_rate || ''),
          making_charge_rate: String(i.making_charge_rate || ''),
          ghat_value: i.ghat_value != null ? String(i.ghat_value) : '',
        }, taxMode)));
      }
      if (inv.discount_amount) setDiscountAmt(String(inv.discount_amount));
      if (inv.discount_percent) { setDiscountMode('percent'); setDiscountPct(String(inv.discount_percent)); }
      if (inv.advance_amount) setAdvanceAmount(String(inv.advance_amount));
      if (inv.notes) setNotes(inv.notes);
      setStep('items');
      toast.success(`Resuming ${inv.status} — add more items then save`);
    }).catch(() => toast.error('Could not load invoice to resume'));
  }, []); // eslint-disable-line

  // Auto-fill metal rate when purity changes (if gold rates available)
  useEffect(() => {
    if (!goldRates || !editing.purity) return;
    const purityMap = { '24K': goldRates.rate_24k, '22K': goldRates.rate_22k, '21K': compute21KRate(goldRates.rate_24k), '20K': goldRates.rate_20k, '18K': goldRates.rate_18k, '14K': goldRates.rate_14k };
    const rate = purityMap[editing.purity];
    if (rate) {
      setEditing(p => (p.rate_splits || []).length ? p : ({ ...p, metal_rate: String(rate) }));
    }
  }, [editing.purity, goldRates]); // eslint-disable-line

  // Auto-apply customer default ghat when purity changes on new items
  useEffect(() => {
    if (editIdx !== null) return; // don't override ghat on existing item edits
    if (!editing.purity) return;
    const def = customerDefaultGhat[editing.purity];
    if (def) {
      setEditing(p => ({ ...p, ghat_type: def.type, ghat_value: String(def.value) }));
    } else {
      setEditing(p => ({ ...p, ghat_type: null, ghat_value: '' }));
    }
  }, [editing.purity, customerDefaultGhat]); // eslint-disable-line

  // Auto-draft save — saves form state every 10 seconds, restores on page reload
  const { clearDraft } = useAutoDraft(
    'pos',
    user?.id,
    { customer, items, payments, discountMode, discountAmt, discountPct, advanceAmount, advanceMode, advanceRef, notes, step, selectedCustomerId, editing, showForm },
    (saved) => {
      if (saved.customer) setCustomer(saved.customer);
      if (saved.items?.length) setItems(saved.items);
      if (saved.payments?.length) setPayments(saved.payments);
      if (saved.discountMode) setDiscountMode(saved.discountMode);
      if (saved.discountAmt !== undefined) setDiscountAmt(saved.discountAmt);
      if (saved.discountPct !== undefined) setDiscountPct(saved.discountPct);
      if (saved.advanceAmount !== undefined) setAdvanceAmount(saved.advanceAmount);
      if (saved.advanceMode) setAdvanceMode(saved.advanceMode);
      if (saved.advanceRef !== undefined) setAdvanceRef(saved.advanceRef);
      if (saved.notes !== undefined) setNotes(saved.notes);
      if (saved.step && saved.step !== 'done') setStep(saved.step);
      if (saved.selectedCustomerId) setSelectedCustomerId(saved.selectedCustomerId);
      if (saved.editing) setEditing(saved.editing);
      if (saved.showForm) setShowForm(true);
    },
    {
      enabled: step !== 'done',
      serialize: (state) => ({
        items: state.items,
        discountMode: state.discountMode,
        discountAmt: state.discountAmt,
        discountPct: state.discountPct,
        step: state.step,
        editing: state.editing,
        showForm: state.showForm,
      }),
    }
  );

  // Net weight auto-calc
  useEffect(() => {
    const g = parseFloat(editing.gross_weight) || 0, l = parseFloat(editing.less_weight) || 0;
    const nw = Math.max(0, g - l).toFixed(3);
    if (nw !== editing.net_weight) setEditing(p => ({ ...p, net_weight: nw }));
  }, [editing.gross_weight, editing.less_weight]);

  // Totals
  const subtotal = items.reduce((s, i) => s + (i.total_value - i.cgst_amount - i.sgst_amount), 0);
  // Tax mode: IGST when buyer state ≠ seller state (Gujarat 24)
  // Detected from GSTIN first 2 chars (most reliable) OR fallback to selected state
  const buyerStateCode = (customer.gstin && customer.gstin.length >= 2)
    ? customer.gstin.substring(0, 2)
    : (Object.entries(GSTIN_STATE_MAP).find(([, name]) => name === customer.state)?.[0] || SELLER_STATE_CODE);
  const taxMode = isSecondFirmMode ? 'none' : (buyerStateCode !== SELLER_STATE_CODE ? 'igst' : 'cgst_sgst');
  const cgstT = items.reduce((s, i) => s + (i.cgst_amount || 0), 0);
  const sgstT = items.reduce((s, i) => s + (i.sgst_amount || 0), 0);
  const igstT = items.reduce((s, i) => s + (i.igst_amount || 0), 0);
  const isB2B = !!customer.gstin && GSTIN_REGEX.test(customer.gstin);
  const gross = items.reduce((s, i) => s + i.total_value, 0);
  const discount = discountMode === 'percent' ? ((parseFloat(discountPct) || 0) / 100) * gross : (parseFloat(discountAmt) || 0);
  const afterDiscount = Math.max(0, gross - discount);
  const roundOff = Math.round(afterDiscount) - afterDiscount;
  const grandTotal = Math.round(afterDiscount);
  const advance = clampAdvanceAmount(advanceAmount, grandTotal);
  const netPayable = Math.max(0, grandTotal - advance);
  const totalPaid = payments.reduce((s, p) => s + (parseFloat(p.amount) || 0), 0);
  const balanceDue = Math.max(0, netPayable - totalPaid);

  // Duplicate WhatsApp check — warn if number already exists for a different customer
  const [dupCustomer, setDupCustomer] = useState(null);
  useEffect(() => {
    const w = customer.whatsapp;
    if (!/^\d{10}$/.test(w)) { setDupCustomer(null); return; }
    let cancelled = false;
    get(`/billing/customer-search?q=${w}`).then(r => {
      if (cancelled) return;
      const results = r.data || r;
      const match = Array.isArray(results) ? results.find(c => c.contact === w && c.id !== selectedCustomerId) : null;
      setDupCustomer(match || null);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [customer.whatsapp, selectedCustomerId]); // eslint-disable-line

  // Validation
  const validate = () => {
    const e = {};
    if (customerType === 'firm') {
      if (!customer.business_name?.trim()) e.business_name = 'Business name required';
      if (!customer.gstin?.trim()) e.gstin = 'GSTIN required for firm billing';
    } else {
      if (!customer.name.trim()) e.name = 'Required';
    }
    // WhatsApp is optional — but if entered must be 10 digits
    if (customer.whatsapp.trim() && !/^\d{10}$/.test(customer.whatsapp)) e.whatsapp = '10 digits';
    if (customer.phone && !/^\d{10}$/.test(customer.phone)) e.phone = '10 digits';
    if (customer.pincode.trim() && !/^\d{6}$/.test(customer.pincode)) e.pincode = '6 digits';
    if (customer.aadhar && !/^\d{12}$/.test(customer.aadhar.replace(/\s/g, ''))) e.aadhar = '12 digits';
    if (customer.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(customer.pan.toUpperCase())) e.pan = 'ABCDE1234F';
    if (customer.gstin && !GSTIN_REGEX.test(customer.gstin.toUpperCase())) e.gstin = 'Invalid GSTIN format';
    setErrors(e); return !Object.keys(e).length;
  };

  const goStep = ns => {
    if (step === 'customer' && ns !== 'customer') { if (!validate()) { toast.error('Fix customer details'); return; } }
    if (ns === 'payment' && !items.length) { toast.error('Add items first'); return; }
    setStep(ns);
  };

  const selectCustomer = c => {
    setAdvanceAmount('');
    setAdvanceMode('Cash');
    setAdvanceRef('');
    setCustomer({
      prefix: c.prefix || '',
      name: c.name || '',
      father_name: c.father_name || '',
      whatsapp: c.contact || '',
      phone: '',
      address: c.address || '',
      city: c.city || '',
      state: c.state || 'Gujarat',
      village: c.village || '',
      pincode: c.pincode || '',
      aadhar: user?.role === 'admin' ? (c.aadhar || '') : '',
      pan: user?.role === 'admin' ? (c.pan || '') : '',
      gstin: c.gstin || '',
      business_name: c.business_name || '',
      community: c.community || '',
    });
    if (c.gstin) setCustomerType('firm'); else setCustomerType('individual');
    setSelectedCustomerId(c.id);
    setCustomerDefaultGhat(c.default_wastage || {});
    setErrors({});
    toast.success(`Loaded ${c.name}${Object.keys(c.default_wastage || {}).length ? ' · Ghat defaults loaded' : ''}`);
  };

  const setManualCustomerName = name => {
    if (selectedCustomerId) {
      setSelectedCustomerId(null);
      setCustomerDefaultGhat({});
      setAdvanceAmount('');
      setAdvanceMode('Cash');
      setAdvanceRef('');
    }
    setCustomer(p => ({ ...p, name }));
  };

  // Barcode
  const [scanning, setScanning] = useState(false);
  const scanBarcode = async e => {
    e.preventDefault(); if (!barcode.trim() || scanning) return;
    setScanning(true);
    try { const r = await get(`/stock/pos/${barcode.trim()}`); const s = r.data || r;
      const stockFields = stockToPosFields(s, barcode.trim(), goldRates);
      const candidate = calcItem({ ...EMPTY_ITEM, ...stockFields, hsn: s.hsn || computeHSN(stockFields.purity, stockFields.addons) }, taxMode);
      const issue = getTrackedStockIssue(candidate, items);
      if (issue) { toast.error(issue); return; }
      setItems(p => [...p, candidate]); toast.success(`Stock tag #${barcode.trim()} added`);
    } catch (err) {
      if (err?.response?.status === 404) {
        toast.error('Stock tag number not found');
      } else {
        toast.error(err?.response?.data?.detail || 'Could not use that stock tag');
      }
    } finally { setScanning(false); setBarcode(''); barcodeRef.current?.focus(); }
  };

  // Addons
  const addAddon = t => {
    const c = ADDON_TYPES.find(a => a.type === t);
    setEditing(p => {
      const addons = [...p.addons, { ...EMPTY_ADDON, addon_type: t, label: t, quantity: c.hasQty ? 1 : 0, rate: c.defaultRate, amount: c.defaultRate || 0 }];
      return { ...p, addons, hsn: computeHSN(p.purity, addons) };
    });
  };
  const updateAddon = (i, f, v) => { setEditing(p => { const a = p.addons.map((x, j) => { if (j !== i) return x; const u = { ...x, [f]: v }; const c = ADDON_TYPES.find(t => t.type === u.addon_type); if (f !== 'amount' && c && parseFloat(u.rate) > 0) { if (c.hasQty) u.amount = (parseInt(u.quantity) || 1) * (parseFloat(u.rate) || 0); } return u; }); return { ...p, addons: a }; }); };
  const rmAddon = i => setEditing(p => {
    const addons = p.addons.filter((_, j) => j !== i);
    return { ...p, addons, hsn: computeHSN(p.purity, addons) };
  });

  // Item image upload (matches JewelleryEntry UX: compress → upload → success)
  const uploadItemImage = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { toast.error('Image too large (max 10MB)'); return; }
    const toastId = toast.loading('Compressing image...');
    let compressed = file;
    try {
      compressed = await imageCompression(file, {
        maxSizeMB: 1, maxWidthOrHeight: 1920, useWebWorker: true, quality: 0.85, preserveExif: false,
      });
    } catch {
      toast.loading('Compression failed, uploading original...', { id: toastId });
    }
    try {
      toast.loading('Uploading to cloud...', { id: toastId });
      const formData = new FormData();
      formData.append('file', new File([compressed], file.name, { type: file.type }));
      const res = await postFormData('/upload', formData);
      const data = res.data || res;
      setEditing(p => ({ ...p, item_image: data.url || data.filename }));
      toast.success('Invoice photo uploaded', { id: toastId });
    } catch (err) {
      toast.error(err?.sanitizedMessage || err?.response?.data?.detail || 'Failed to upload photo', { id: toastId });
    }
  };

  // Re-classify tax on all items when buyer state changes (CGST+SGST ↔ IGST)
  useEffect(() => {
    if (!items.length) return;
    setItems(prev => prev.map(it => calcItem(it, taxMode)));
  }, [taxMode]); // eslint-disable-line

  // Items
  const saveItem = () => {
    const c = calcItem(editing, taxMode);
    if (!c.description.trim()) { toast.error('Enter item name'); return; }
    if (!c.gross_weight || parseFloat(c.gross_weight) <= 0) { toast.error('Enter gross weight'); return; }
    if (!c.metal_rate || parseFloat(c.metal_rate) <= 0) { toast.error('Enter metal rate per gram'); return; }
    if (parseFloat(c.net_weight) <= 0) { toast.error('Net weight must be > 0'); return; }
    const rateError = splitRateError(c);
    if (rateError) { toast.error(rateError); return; }
    if (editIdx !== null) { setItems(p => p.map((x, i) => i === editIdx ? c : x)); toast.success('Updated'); }
    else { setItems(p => [...p, c]); toast.success('Added'); }
    setEditing({ ...EMPTY_ITEM }); setEditIdx(null); setShowForm(false);
  };

  // Payments
  const addPay = () => setPayments(p => [...p, { mode: 'Cash', reference: '', amount: '' }]);
  const rmPay = i => setPayments(p => p.filter((_, j) => j !== i));
  const setPay = (i, f, v) => setPayments(p => p.map((x, j) => j === i ? { ...x, [f]: v } : x));
  const fillPay = i => { const other = payments.reduce((s, p, j) => j === i ? s : s + (parseFloat(p.amount) || 0), 0); setPay(i, 'amount', Math.max(0, netPayable - other).toString()); };

  // Clamp to non-negative — prevents floating-point rounding producing -0.002 etc.
  const nn = v => Math.max(0, parseFloat(v) || 0);
  const buildItems = () => items.map(i => ({
    item_id: i.item_id || null, barcode: i.barcode || null,
    description: i.description, sub_description: i.sub_description, huid: isSecondFirmMode ? null : i.huid,
    qty: parseInt(i.qty) || 1, hsn: i.hsn, purity: i.purity,
    gross_weight: nn(i.gross_weight), less_weight: nn(i.less_weight), net_weight: nn(i.net_weight),
    metal_rate: nn(i.metal_rate), rate_splits: serializeRateSplits(i.rate_splits), metal_value: nn(i.metal_value),
    making_charge_type: i.making_charge_type, making_charge_rate: nn(i.making_charge_rate),
    making_charge_amount: nn(i.making_charge_amount),
    addons: (i.addons || []).map(a => ({
      addon_type: a.addon_type, label: a.label || null,
      quantity: Math.max(0, parseInt(a.quantity) || 0),
      weight: nn(a.weight), rate: nn(a.rate), amount: nn(a.amount),
    })),
    addons_total: nn(i.addons_total), stone_charge: nn(i.addons_total), other_charges: 0,
    ghat_type: i.ghat_type || null, ghat_value: nn(i.ghat_value), ghat_amount: nn(i.ghat_amount),
    cgst_amount: nn(i.cgst_amount), sgst_amount: nn(i.sgst_amount), igst_amount: nn(i.igst_amount),
    total_value_before_tax: nn(i.total_value - (i.cgst_amount || 0) - (i.sgst_amount || 0) - (i.igst_amount || 0)),
    is_unstock: !!i.is_unstock, item_image: i.item_image || null,
  }));

  // Checkout
  const checkout = async () => {
    if (submitting) return;
    if (!items.length) { toast.error('No items'); return; }
    const stockIssue = findTrackedStockIssue(items);
    if (stockIssue) { toast.error(stockIssue); return; }
    if (!validate()) { toast.error('Fix customer'); goStep('customer'); return; }
    setSubmitting(true);
    try {
      const payload = {
        customer_id: selectedCustomerId || null,
        // For B2B firm bills, the firm IS the customer — store business_name as customer_name
        // so older PDF/UI code paths still display the right "Bill To" name. Contact person stays in customer_name only for individuals.
        customer_name: (customerType === 'firm' && customer.business_name) ? customer.business_name : customer.name,
        customer_prefix: customerType === 'firm' ? null : (customer.prefix || null),
        customer_father_name: customerType === 'firm' ? (customer.name && customer.name !== customer.business_name ? customer.name : null) : (customer.father_name || null),
        customer_whatsapp: customer.whatsapp || null, customer_phone: customer.phone || null,
        customer_address: customer.address || null, customer_city: customer.city || null,
        customer_state: customer.state || null, customer_village: customer.village || null,
        customer_pincode: customer.pincode || null, customer_aadhar: customer.aadhar || null,
        customer_pan: customer.pan ? customer.pan.toUpperCase() : null,
        customer_community: customer.community || null,
        items: buildItems(),
        subtotal, discount_percent: discountMode === 'percent' ? parseFloat(discountPct) || 0 : null, discount_amount: discount,
        tax_details: isSecondFirmMode
          ? { cgst_percent: 0, cgst_amount: 0, sgst_percent: 0, sgst_amount: 0, igst_percent: 0, igst_amount: 0, total_tax: 0 }
          : taxMode === 'igst'
            ? { cgst_percent: 0, cgst_amount: 0, sgst_percent: 0, sgst_amount: 0, igst_percent: 3, igst_amount: igstT, total_tax: igstT }
            : { cgst_percent: 1.5, cgst_amount: cgstT, sgst_percent: 1.5, sgst_amount: sgstT, igst_percent: 0, igst_amount: 0, total_tax: cgstT + sgstT },
        customer_gstin: customer.gstin ? customer.gstin.toUpperCase() : null,
        customer_business_name: customer.business_name || null,
        is_b2b: isB2B,
        place_of_supply: GSTIN_STATE_MAP[buyerStateCode] || customer.state || null,
        place_of_supply_code: buyerStateCode,
        grand_total: grandTotal, round_off: roundOff, advance_amount: advance,
        advance_payment_method: advance > 0 ? advanceMode : null,
        advance_reference: advance > 0 && advanceRef.trim() ? advanceRef.trim() : null,
        payment_due_date: paymentDueDate || null,
        payments: payments.filter(p => parseFloat(p.amount) > 0).map(p => ({ method: p.mode, reference_number: p.reference || null, amount: parseFloat(p.amount) })),
        balance_due: balanceDue, notes: notes || null, status: 'Draft',
        firm_id: currentFirmId,
        idempotency_key: draftKeyRef.current,
      };
      if (!draftKeyRef.current) {
        draftKeyRef.current = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
      }
      payload.idempotency_key = draftKeyRef.current;
      let invoiceId = resumeId;
      if (resumeId) {
        await put(`/invoices/${resumeId}`, payload);
      } else {
        const dr = await post('/invoices/draft', payload); invoiceId = (dr.data || dr).id;
      }
      setResumeId(invoiceId);
      // Generate a stable idempotency key once per checkout session.
      // On double-tap / retry the same key is reused so the backend deduplicates safely.
      if (!finalizeKeyRef.current) {
        finalizeKeyRef.current = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
      }
      const fr = await apiClient.put(
        `/invoices/${invoiceId}/finalize?firm_id=${encodeURIComponent(getApiFirmId())}`,
        {},
        { headers: { 'Idempotency-Key': finalizeKeyRef.current } }
      );
      const f = fr.data || fr;
      draftKeyRef.current = null; // clear so a brand-new bill gets a fresh draft key
      finalizeKeyRef.current = null; // clear so a brand-new bill gets a fresh key
      setFinalInvoice(f); setStep('done'); clearDraft(); toast.success(`Invoice ${f.invoice_number} created!`);
    } catch (err) {
      const detail = err?.response?.data?.detail || err?.sanitizedMessage || '';
      if (isSecondFirmMode && invoiceId && detail.startsWith('Admin approval is required before IE1 can sell restricted HUID')) {
        try {
          const approval = await post(`/invoices/${invoiceId}/ie1-huid-sale-approval`, {});
          draftKeyRef.current = null;
          finalizeKeyRef.current = null;
          toast.message((approval.data || approval).message || 'Sent to an admin for review');
        } catch (approvalError) {
          toast.error(approvalError?.sanitizedMessage || 'Could not send the HUID sale for approval');
        }
        return;
      }
      toast.error(detail || 'Failed to create invoice');
    }
    finally { setSubmitting(false); }
  };

  // Save as Estimate (for GST Queue — finalize later)
  const saveEstimate = async () => {
    if (submitting) return;
    if (!items.length) { toast.error('No items'); return; }
    const stockIssue = findTrackedStockIssue(items);
    if (stockIssue) { toast.error(stockIssue); return; }
    if (!validate()) { toast.error('Fix customer'); goStep('customer'); return; }
    setSubmitting(true);
    try {
      const payload = {
        customer_id: selectedCustomerId || null,
        // For B2B firm bills, the firm IS the customer — store business_name as customer_name
        // so older PDF/UI code paths still display the right "Bill To" name. Contact person stays in customer_name only for individuals.
        customer_name: (customerType === 'firm' && customer.business_name) ? customer.business_name : customer.name,
        customer_prefix: customerType === 'firm' ? null : (customer.prefix || null),
        customer_father_name: customerType === 'firm' ? (customer.name && customer.name !== customer.business_name ? customer.name : null) : (customer.father_name || null),
        customer_whatsapp: customer.whatsapp || null, customer_phone: customer.phone || null,
        customer_address: customer.address || null, customer_city: customer.city || null,
        customer_state: customer.state || null, customer_village: customer.village || null,
        customer_pincode: customer.pincode || null, customer_aadhar: customer.aadhar || null,
        customer_pan: customer.pan ? customer.pan.toUpperCase() : null,
        customer_community: customer.community || null,
        items: buildItems(),
        subtotal, discount_percent: discountMode === 'percent' ? parseFloat(discountPct) || 0 : null, discount_amount: discount,
        tax_details: isSecondFirmMode
          ? { cgst_percent: 0, cgst_amount: 0, sgst_percent: 0, sgst_amount: 0, igst_percent: 0, igst_amount: 0, total_tax: 0 }
          : taxMode === 'igst'
            ? { cgst_percent: 0, cgst_amount: 0, sgst_percent: 0, sgst_amount: 0, igst_percent: 3, igst_amount: igstT, total_tax: igstT }
            : { cgst_percent: 1.5, cgst_amount: cgstT, sgst_percent: 1.5, sgst_amount: sgstT, igst_percent: 0, igst_amount: 0, total_tax: cgstT + sgstT },
        customer_gstin: customer.gstin ? customer.gstin.toUpperCase() : null,
        customer_business_name: customer.business_name || null,
        is_b2b: isB2B,
        place_of_supply: GSTIN_STATE_MAP[buyerStateCode] || customer.state || null,
        place_of_supply_code: buyerStateCode,
        grand_total: grandTotal, round_off: roundOff, advance_amount: advance,
        advance_payment_method: advance > 0 ? advanceMode : null,
        advance_reference: advance > 0 && advanceRef.trim() ? advanceRef.trim() : null,
        payment_due_date: paymentDueDate || null,
        payments: payments.filter(p => parseFloat(p.amount) > 0).map(p => ({ method: p.mode, reference_number: p.reference || null, amount: parseFloat(p.amount) })),
        balance_due: balanceDue, notes: notes || null,
        idempotency_key: draftKeyRef.current,
        // NOTE: deliberately NOT sending status here. On a fresh bill POST /draft forces
        // "Draft" server-side; on resume the PUT would otherwise DEMOTE an existing
        // Estimate back to Draft — and if the /to-estimate call below then failed, the
        // invoice would be stuck as a Draft (the "Save as Estimate saved a draft" bug).
        firm_id: currentFirmId,
      };
      if (!draftKeyRef.current) {
        draftKeyRef.current = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
      }
      payload.idempotency_key = draftKeyRef.current;
      let invoiceId = resumeId;
      if (resumeId) {
        await put(`/invoices/${resumeId}`, payload);
        await put(`/invoices/${resumeId}/to-estimate`);
      } else {
        const dr = await post('/invoices/draft', payload); invoiceId = (dr.data || dr).id;
        await put(`/invoices/${invoiceId}/to-estimate`);
      }
      toast.success('Estimate updated — go to Pending Bills to finalize');
      reset();
      navigate('/gst-queue');
    } catch (err) { toast.error(err?.sanitizedMessage || 'Failed to save estimate'); }
    finally { setSubmitting(false); }
  };

  const API = process.env.REACT_APP_BACKEND_URL;
  const openPDF = () => {
    if (!finalInvoice?.id) return;
    const fid = getApiFirmId(), ftok = getApiFirmToken();
    const q = fid === 'IE1' ? `?firm_id=IE1&firm_token=${ftok}` : '';
    window.open(`${API}/api/invoices/${finalInvoice.id}/html${q}`, '_blank');
  };
  const openCert = i => {
    if (!finalInvoice?.id) return;
    const fid = getApiFirmId(), ftok = getApiFirmToken();
    const q = fid === 'IE1' ? `?firm_id=IE1&firm_token=${ftok}` : '';
    window.open(`${API}/api/invoices/${finalInvoice.id}/certificate/${i}${q}`, '_blank');
  };
  const reset = () => { clearDraft(); draftKeyRef.current = null; finalizeKeyRef.current = null; setStep('customer'); setCustomer({ ...EMPTY_CUSTOMER }); setCustomerType('individual'); setErrors({}); setItems([]); setPayments([{ mode: 'Cash', reference: '', amount: '' }]); setDiscountAmt(''); setDiscountPct(''); setDiscountMode('amount'); setAdvanceAmount(''); setAdvanceMode('Cash'); setAdvanceRef(''); setPaymentDueDate(''); setFinalInvoice(null); setEditing({ ...EMPTY_ITEM }); setEditIdx(null); setShowForm(false); setNotes(''); setConnectQ(''); setConnectResults([]); setConnectedBills([]); setShowConnect(false); setSelectedCustomerId(null); setResumeId(null); };

  const searchConnect = async q => { if (q.length < 1) { setConnectResults([]); return; } try { const r = await get(`/invoices/search?q=${encodeURIComponent(q)}`); setConnectResults((r.data || r || []).filter(b => b.id !== finalInvoice?.id)); } catch { setConnectResults([]); } };
  const connectBill = async tid => { if (!finalInvoice?.id) return; try { await post(`/invoices/${finalInvoice.id}/connect/${tid}`); toast.success('Connected'); setConnectQ(''); setConnectResults([]); const r = await get(`/invoices/${finalInvoice.id}/connected`); setConnectedBills(r.data || r || []); } catch { toast.error('Failed'); } };

  // ─── Bill Summary Component ────────────────────────────────────────────────
  const Summary = ({ className = '' }) => (
    <div className={`bg-stone-800 rounded-card p-4 sm:p-5 ${className}`}>
      <h3 className="text-xs font-semibold text-stone-500 dark:text-stone-400 mb-3 uppercase tracking-wider">Bill Summary</h3>
      {items.length === 0 ? <p className="text-xs text-stone-500 dark:text-stone-400 text-center py-6">No items yet</p> : (
        <div className="space-y-1.5 mb-3">{items.map((it, i) => (
          <div key={i} className="flex justify-between text-xs"><span className="text-stone-500 dark:text-stone-400 truncate mr-2">{it.description} ×{it.qty}</span><span className="text-stone-300">₹{fmtINR(it.total_value)}</span></div>
        ))}</div>
      )}
      <div className="border-t border-stone-700 pt-3 space-y-1">
        <div className="flex justify-between text-xs text-stone-500 dark:text-stone-400"><span>Subtotal</span><span>₹{fmtINR(subtotal)}</span></div>
        {!isSecondFirmMode && (taxMode === 'igst' ? (
          <div className="flex justify-between text-xs text-[#5C4A3F] dark:text-[#CBBBA9]"><span>IGST 3% <span className="opacity-60">(inter-state)</span></span><span>₹{fmtINR(igstT)}</span></div>
        ) : (
          <div className="flex justify-between text-xs text-stone-500 dark:text-stone-400"><span>GST 3% <span className="opacity-60">(CGST 1.5% + SGST 1.5%)</span></span><span>₹{fmtINR(cgstT + sgstT)}</span></div>
        ))}
        {isB2B && <div className="flex items-center gap-1 text-[10px] text-[#5C4A3F] dark:text-[#CBBBA9] mt-1"><span className="bg-muted px-1.5 py-0.5 rounded">B2B</span><span>{customer.gstin}</span></div>}
        {discount > 0 && <div className="flex justify-between text-xs text-destructive"><span>Discount</span><span>-₹{fmtINR(discount)}</span></div>}
        {advance > 0 && <div className="flex justify-between text-xs text-[#7A591D] dark:text-[#C89B4B]"><span>Advance</span><span>-₹{fmtINR(advance)}</span></div>}
        {roundOff !== 0 && <div className="flex justify-between text-xs text-stone-500 dark:text-stone-400"><span>Round off</span><span>{roundOff > 0 ? '+' : ''}₹{roundOff.toFixed(2)}</span></div>}
      </div>
      <div className="flex justify-between items-end mt-3 pt-3 border-t border-stone-700">
        <span className="text-xs font-semibold text-stone-500 dark:text-stone-400">Grand Total</span>
        <span className="text-2xl font-bold text-[hsl(var(--success))]">₹{fmtINR(grandTotal)}</span>
      </div>
      {advance > 0 && <div className="flex justify-between text-xs mt-1 text-[#7A591D] dark:text-[#C89B4B] font-semibold"><span>Net Payable</span><span>₹{fmtINR(netPayable)}</span></div>}
      {step === 'payment' && totalPaid > 0 && balanceDue !== 0 && (
        <div className={`flex justify-between text-xs mt-1 font-bold ${balanceDue > 0 ? 'text-[#7A591D] dark:text-[#C89B4B]' : 'text-[hsl(var(--success))]'}`}>
          <span>{balanceDue > 0 ? 'Balance Due' : 'Advance (CR)'}</span><span>₹{fmtINR(Math.abs(balanceDue))}</span>
        </div>
      )}
    </div>
  );

  // ═══ DONE SCREEN ═══
  if (step === 'done') return (
    <div className="min-h-[calc(100vh-64px)] bg-[hsl(var(--success)/0.08)] flex items-center justify-center p-4">
      <div className="bg-card rounded-card shadow-card-lg max-w-lg w-full overflow-hidden">
        <div className="text-center p-8">
          <div className="w-16 h-16 rounded-full bg-[hsl(var(--success))] flex items-center justify-center mx-auto mb-4 shadow-lg shadow-card">
            <CheckCircle size={32} className="text-white" />
          </div>
          <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100">Invoice Created!</h2>
          <span className="inline-block mt-2 px-4 py-1 bg-[hsl(var(--success)/0.08)] rounded-full text-[hsl(var(--success))] text-sm font-bold">{finalInvoice?.invoice_number}</span>
          <p className="text-stone-500 dark:text-stone-400 text-sm mt-1">{customer.name}{customer.father_name ? ` · S/o ${customer.father_name}` : ''}</p>
          <p className="text-3xl font-extrabold text-stone-900 dark:text-stone-100 mt-2">₹{fmtINR(grandTotal)}</p>
        </div>
        <div className="grid grid-cols-3 gap-2 px-6 pb-2">
          <button onClick={openPDF} className="flex items-center justify-center gap-2 py-3 bg-stone-800 text-white rounded-xl text-sm font-semibold hover:bg-stone-700 transition-colors"><Printer size={16} /> Print</button>
          <button onClick={() => {
            const text = `Invoice: ${finalInvoice?.invoice_number}\nCustomer: ${customer.name}\nAmount: ₹${fmtINR(grandTotal)}\n\nNavrang Jewellers\nOpp. COCO Bank, Choksi Bazar, Junagadh\n9429420243`;
            if (navigator.share) navigator.share({ title: `Invoice ${finalInvoice?.invoice_number}`, text });
            else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
          }} className="flex items-center justify-center gap-2 py-3 bg-[hsl(var(--success))] text-white rounded-xl text-sm font-semibold hover:bg-[hsl(var(--success))] transition-colors">
            <Share2 size={16} /> WhatsApp
          </button>
          <button onClick={reset} className="flex items-center justify-center gap-2 py-3 bg-[hsl(var(--success))] text-white rounded-xl text-sm font-semibold transition-colors shadow-md shadow-card"><Plus size={16} /> New Bill</button>
        </div>
        <div className="grid grid-cols-2 gap-2 px-6 pb-4">
          <button onClick={() => navigate('/invoices')} className="flex items-center justify-center gap-2 py-2.5 border-2 border-stone-200 text-stone-600 dark:text-stone-300 rounded-xl text-xs font-medium hover:bg-stone-50"><FileText size={14} /> All Invoices</button>
          <button onClick={() => navigate('/')} className="flex items-center justify-center gap-2 py-2.5 border-2 border-stone-200 text-stone-600 dark:text-stone-300 rounded-xl text-xs font-medium hover:bg-stone-50"><Home size={14} /> Dashboard</button>
        </div>
        {items.length > 0 && (
          <div className="px-6 pb-4 border-t border-stone-100 pt-4">
            <h4 className="text-xs font-semibold text-stone-500 dark:text-stone-400 mb-2">Certificates</h4>
            {items.map((it, i) => (
              <div key={i} className="flex items-center justify-between py-1.5 border-b border-stone-50 last:border-0">
                <span className="text-xs text-stone-700 dark:text-stone-300">{it.description} · {it.purity}{it.huid ? ` · ${it.huid}` : ''}</span>
                <button onClick={() => openCert(i)} className="text-[10px] font-semibold text-[hsl(var(--success))] border border-[hsl(var(--success)/0.3)] rounded-md px-2 py-0.5 hover:bg-[hsl(var(--success)/0.08)]">Certificate</button>
              </div>
            ))}
          </div>
        )}
        <div className="px-6 pb-6 border-t border-stone-100 pt-4">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-xs font-semibold text-stone-500 dark:text-stone-400">Connected Bills</h4>
            <button onClick={() => setShowConnect(!showConnect)} className="text-xs font-semibold text-[hsl(var(--success))]">{showConnect ? 'Close' : '+ Connect'}</button>
          </div>
          {showConnect && <div className="mb-2"><input value={connectQ} onChange={e => { setConnectQ(e.target.value); searchConnect(e.target.value); }} placeholder="Search invoice..." className="w-full border-2 border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
            {connectResults.length > 0 && <div className="border border-stone-200 rounded-lg mt-1 overflow-hidden">{connectResults.map(b => (
              <button key={b.id} onClick={() => connectBill(b.id)} className="w-full text-left px-3 py-2 hover:bg-[hsl(var(--success)/0.08)] text-xs border-b last:border-0 flex justify-between"><span className="font-semibold">{b.invoice_number} <span className="text-stone-500 dark:text-stone-400">{b.customer_name}</span></span><span className="text-stone-500 dark:text-stone-400">₹{fmtINR(b.grand_total)}</span></button>
            ))}</div>}
          </div>}
          {connectedBills.map(b => <div key={b.id} className="flex justify-between px-3 py-2 bg-[hsl(var(--success)/0.08)] rounded-lg mb-1 text-xs"><span className="font-semibold text-[hsl(var(--success))]">{b.invoice_number} · {b.customer_name}</span><span className="text-[hsl(var(--success))]">₹{fmtINR(b.grand_total)}</span></div>)}
        </div>
      </div>
    </div>
  );

  // ═══ MAIN LAYOUT ═══
  return (
    <div className="flex flex-col h-[calc(100vh-64px)] bg-muted">
      <BillingPipeline active="pos" collapsed={true} />
      <StepProgress current={step} />

      <div className="flex flex-1 overflow-hidden">
        {/* ── Content ── */}
        <div className="flex-1 overflow-auto pb-24 md:pb-0">

          {/* ═══ CUSTOMER ═══ */}
          {step === 'customer' && (
            <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-4">
              <div className="bg-card rounded-xl shadow-sm border border-stone-100 p-4">
                <div className="flex items-center gap-2 mb-3"><Search size={16} className="text-[hsl(var(--success))]" /><span className="text-sm font-semibold text-stone-800 dark:text-stone-100">Find Customer</span></div>
                <CustomerSearch onSelect={selectCustomer} />
              </div>
              {selectedCustomerId && (
                <CustomerMini360
                  key={selectedCustomerId}
                  customerId={selectedCustomerId}
                  onAdvanceFound={(amt) => {
                    const applied = clampAdvanceAmount(amt, grandTotal);
                    setAdvanceAmount(applied > 0 ? String(applied) : '');
                  }}
                />
              )}
              <div className="bg-card rounded-xl shadow-sm border border-stone-100 p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2"><User size={16} className="text-[hsl(var(--success))]" /><span className="text-sm font-semibold text-stone-800 dark:text-stone-100">{customerType === 'firm' ? 'Firm Details (B2B)' : 'Customer Details'}</span></div>
                  <div className="flex bg-stone-100 rounded-lg p-0.5">
                    <button onClick={() => { setCustomerType('individual'); setCustomer(p => ({ ...p, gstin: '', business_name: '' })); }}
                      className={`px-3 py-1 text-[11px] font-semibold rounded-md transition-colors ${customerType === 'individual' ? 'bg-[hsl(var(--success))] text-white shadow-sm' : 'text-stone-500 dark:text-stone-400'}`}>
                      👤 Individual
                    </button>
                    <button onClick={() => setCustomerType('firm')}
                      className={`px-3 py-1 text-[11px] font-semibold rounded-md transition-colors ${customerType === 'firm' ? 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C0E1B] dark:text-[#E8D9C4] shadow-sm' : 'text-stone-500 dark:text-stone-400'}`}>
                      🏢 Firm (GST)
                    </button>
                  </div>
                </div>

                {/* Firm mode: GSTIN at the top, prominent */}
                {customerType === 'firm' && (
                  <div className="bg-[#F1ECE3] dark:bg-[#2A231D] border-2 border-border rounded-lg p-3 space-y-2">
                    <div className="flex items-center gap-2 text-[10px] font-bold text-[#5C4A3F] dark:text-[#CBBBA9] uppercase tracking-wider">
                      🏢 GST Registration {isB2B && <span className="ml-auto bg-[#F1ECE3] dark:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] px-2 py-0.5 rounded text-[9px]">{taxMode === 'igst' ? 'IGST 3%' : 'CGST+SGST 3%'}</span>}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <input value={customer.gstin}
                          onChange={e => {
                            const val = e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15);
                            setCustomer(p => {
                              const next = { ...p, gstin: val };
                              const detectedState = GSTIN_STATE_MAP[val.substring(0, 2)];
                              if (detectedState && val.length >= 2) next.state = detectedState;
                              return next;
                            });
                          }}
                          placeholder="GSTIN — 22AAAAA0000A1Z5"
                          maxLength={15}
                          className={`w-full border-2 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none ${errors.gstin ? 'border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)]' : 'border-border bg-white focus:border-border'}`} />
                        {errors.gstin && <p className="text-[10px] text-destructive mt-0.5">{errors.gstin}</p>}
                        {customer.gstin && customer.gstin.length >= 2 && GSTIN_STATE_MAP[customer.gstin.substring(0, 2)] && (
                          <p className="text-[10px] text-[#5C4A3F] dark:text-[#CBBBA9] mt-0.5">📍 {GSTIN_STATE_MAP[customer.gstin.substring(0, 2)]}</p>
                        )}
                      </div>
                      <div>
                        <input value={customer.business_name}
                          onChange={e => setCustomer(p => ({ ...p, business_name: e.target.value }))}
                          placeholder="Business / Legal Name (as per GST) *"
                          className={`w-full border-2 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none ${errors.business_name ? 'border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)]' : 'border-border focus:border-border'}`} />
                        {errors.business_name && <p className="text-[10px] text-destructive mt-0.5">{errors.business_name}</p>}
                      </div>
                    </div>
                    {isB2B && taxMode === 'igst' && (
                      <p className="text-[10px] text-[#7A591D] dark:text-[#C89B4B] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] rounded px-2 py-1">
                        ⚠️ Inter-state — IGST 3% will apply
                      </p>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">
                      {customerType === 'firm' ? 'Contact Person at Firm (optional)' : 'Customer Name'}
                      {customerType === 'individual' && <span className="text-[hsl(var(--success))]"> *</span>}
                    </label>
                    <div className="flex gap-2">
                      {customerType === 'individual' && (
                        <select value={customer.prefix || ''} onChange={e => setCustomer(p => ({ ...p, prefix: e.target.value }))} className="border-2 border-stone-200 rounded-lg px-2 py-2.5 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)] bg-card w-20">
                          <option value="">--</option><option>Mr.</option><option>Mrs.</option><option>Ms.</option><option>Shri</option><option>Smt.</option>
                        </select>
                      )}
                      <input value={customer.name} onChange={e => setManualCustomerName(e.target.value)}
                        placeholder={customerType === 'firm' ? 'e.g. Mr. Sharma (the buyer)' : ''}
                        className={`flex-1 border-2 rounded-lg px-3 py-2.5 text-sm transition-colors focus:outline-none focus:ring-0 ${errors.name ? 'border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] focus:border-[hsl(var(--destructive)/0.3)]' : 'border-stone-200 bg-white focus:border-[hsl(var(--success)/0.3)]'}`} />
                    </div>
                    {errors.name && <p className="text-[11px] text-destructive mt-0.5">{errors.name}</p>}
                    {customerType === 'firm' && (
                      <p className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">The bill is issued to the firm. Contact person is just optional metadata.</p>
                    )}
                  </div>
                  {customerType === 'individual' && <Input label="Father's Name" value={customer.father_name} onChange={e => setCustomer(p => ({ ...p, father_name: e.target.value }))} placeholder="Optional" />}
                  {/* Community / Religion — dropdown with free-text fallback for "Other" */}
                  <div>
                    <label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">Community / Religion</label>
                    <select
                      value={['Hindu','Muslim','Jain','Vora','Patidar','Patel','Christian','Sikh'].includes(customer.community) ? customer.community : customer.community ? 'Other' : ''}
                      onChange={e => setCustomer(p => ({ ...p, community: e.target.value === 'Other' ? '_other_' : e.target.value }))}
                      className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm bg-card focus:outline-none focus:border-[hsl(var(--success)/0.3)]"
                    >
                      <option value="">Select (Optional)</option>
                      <option value="Hindu">Hindu</option>
                      <option value="Muslim">Muslim</option>
                      <option value="Jain">Jain</option>
                      <option value="Vora">Vora</option>
                      <option value="Patidar">Patidar</option>
                      <option value="Patel">Patel</option>
                      <option value="Christian">Christian</option>
                      <option value="Sikh">Sikh</option>
                      <option value="Other">Other</option>
                    </select>
                    {/* Text input appears when "Other" selected or community already has a custom value */}
                    {(customer.community === '_other_' || (!['Hindu','Muslim','Jain','Vora','Patidar','Patel','Christian','Sikh','','_other_',null,undefined].includes(customer.community))) && (
                      <input
                        autoFocus={customer.community === '_other_'}
                        value={customer.community === '_other_' ? '' : (customer.community || '')}
                        onChange={e => setCustomer(p => ({ ...p, community: e.target.value }))}
                        placeholder="Type community / religion..."
                        className="mt-1.5 w-full border border-[hsl(var(--success)/0.3)] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)]"
                      />
                    )}
                  </div>
                  <div>
                    <Input label="WhatsApp Number" value={customer.whatsapp} onChange={e => { setCustomer(p => ({ ...p, whatsapp: e.target.value.replace(/\D/g, '').slice(0, 10) })); }} error={errors.whatsapp} maxLength={10} inputMode="numeric" placeholder="Optional" />
                    {dupCustomer && (
                      <div className="mt-1.5 flex items-center gap-2 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-lg px-3 py-2">
                        <span className="text-xs text-[#7A591D] dark:text-[#C89B4B] flex-1">⚠️ <strong>{dupCustomer.name}</strong> already has this number</span>
                        <button onClick={() => { selectCustomer(dupCustomer); setDupCustomer(null); toast.success(`Loaded ${dupCustomer.name}`); }}
                          className="text-[11px] font-semibold bg-[#B58A3A] text-white px-2 py-1 rounded-md whitespace-nowrap">Use Existing</button>
                      </div>
                    )}
                  </div>
                  <Input label="Other Phone" value={customer.phone} onChange={e => setCustomer(p => ({ ...p, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))} error={errors.phone} maxLength={10} inputMode="numeric" placeholder="Optional" />
                </div>
                <div className="border-t border-stone-100 pt-3">
                  <div className="flex items-center gap-1.5 mb-3 text-[10px] font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider">📍 Address</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input label="Address" className="sm:col-span-2" value={customer.address} onChange={e => setCustomer(p => ({ ...p, address: e.target.value }))} />
                    <Input label="Village / Town" value={customer.village} onChange={e => setCustomer(p => ({ ...p, village: e.target.value }))} />
                    <div>
                      <label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">City</label>
                      <input
                        list="city-list"
                        value={customer.city}
                        onChange={e => {
                          const city = e.target.value;
                          setCustomer(p => ({ ...p, city }));
                          const district = getDistrictForCity(city);
                          if (district) setCustomer(p => ({ ...p, city, village: district }));
                        }}
                        className={`w-full border-2 rounded-lg px-3 py-2.5 text-sm transition-colors focus:outline-none focus:ring-0 ${errors.city ? 'border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)]' : 'border-stone-200 bg-white focus:border-[hsl(var(--success)/0.3)]'}`}
                      />
                      <datalist id="city-list">
                        {ALL_CITIES.map(c => <option key={c} value={c} />)}
                      </datalist>
                      {errors.city && <p className="text-[11px] text-destructive mt-0.5">{errors.city}</p>}
                    </div>
                    <div><label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">State</label>
                      <select value={customer.state} onChange={e => setCustomer(p => ({ ...p, state: e.target.value }))} className="w-full border-2 border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)] bg-card">
                        <option value="">Select</option>{STATES.map(s => <option key={s}>{s}</option>)}
                      </select></div>
                    <div>
                      <label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">PIN Code</label>
                      <input
                        value={customer.pincode}
                        onChange={async e => {
                          const pin = e.target.value.replace(/\D/g, '').slice(0, 6);
                          setCustomer(p => ({ ...p, pincode: pin }));
                          // Auto-fetch location when 6 digits entered
                          if (pin.length === 6) {
                            try {
                              const r = await get(`/billing/pincode/${pin}`);
                              const locs = r.data || r;
                              if (locs && locs.length > 0) {
                                const loc = locs[0];
                                setCustomer(p => ({
                                  ...p,
                                  pincode: pin,
                                  city: p.city || loc.city || loc.district || '',
                                  village: p.village || loc.village || '',
                                  state: loc.state || p.state || 'Gujarat',
                                }));
                                toast.success(`Found: ${loc.village || loc.city}, ${loc.district}`);
                              }
                            } catch {}
                          }
                        }}
                        maxLength={6}
                        inputMode="numeric"
                        placeholder="Enter 6-digit PIN to auto-fill"
                        className={`w-full border-2 rounded-lg px-3 py-2.5 text-sm transition-colors focus:outline-none focus:ring-0 ${errors.pincode ? 'border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] focus:border-[hsl(var(--destructive)/0.3)]' : 'border-stone-200 bg-white focus:border-[hsl(var(--success)/0.3)]'}`}
                      />
                      {errors.pincode && <p className="text-[11px] text-destructive mt-0.5">{errors.pincode}</p>}
                    </div>
                  </div>
                </div>
                {customerType === 'individual' && (
                  <div className="border-t border-stone-100 pt-3">
                    <div className="flex items-center gap-1.5 mb-3 text-[10px] font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider">📄 ID Documents (optional)</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Input label="Aadhar Number" value={customer.aadhar} onChange={e => setCustomer(p => ({ ...p, aadhar: e.target.value.replace(/\D/g, '').slice(0, 12) }))} error={errors.aadhar} maxLength={12} inputMode="numeric" placeholder="12 digits" />
                      <Input label="PAN Card" value={customer.pan} onChange={e => setCustomer(p => ({ ...p, pan: e.target.value.toUpperCase().slice(0, 10) }))} error={errors.pan} maxLength={10} placeholder="ABCDE1234F" />
                    </div>
                  </div>
                )}
              </div>
              <button onClick={() => goStep('items')} className="w-full py-3.5 bg-[hsl(var(--success))] text-white rounded-xl font-semibold flex items-center justify-center gap-2 shadow-lg shadow-card transition-colors">
                Continue to Items <ArrowRight size={18} />
              </button>
            </div>
          )}

          {/* ═══ ITEMS ═══ */}
          {step === 'items' && (
            <div className="max-w-3xl mx-auto p-4 sm:p-6 space-y-4">
              {goldRates && (
                <div className="flex items-center gap-3 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-xl px-3 py-2 text-xs">
                  <span className="font-bold text-[#7A591D] dark:text-[#C89B4B]">Today's Rate:</span>
                  <span className="text-[#7A591D] dark:text-[#C89B4B]">24K: ₹{goldRates.rate_24k?.toLocaleString('en-IN')}</span>
                  <span className="text-[#7A591D] dark:text-[#C89B4B] font-semibold">22K: ₹{goldRates.rate_22k?.toLocaleString('en-IN')}</span>
                  <span className="text-[#7A591D] dark:text-[#C89B4B]">18K: ₹{goldRates.rate_18k?.toLocaleString('en-IN')}</span>
                  {goldRates.trend && <span className={`ml-auto font-semibold ${goldRates.trend === 'up' ? 'text-destructive' : goldRates.trend === 'down' ? 'text-[hsl(var(--success))]' : 'text-stone-500 dark:text-stone-400'}`}>{goldRates.trend === 'up' ? '▲' : goldRates.trend === 'down' ? '▼' : '—'} {goldRates.change_from_yesterday ? `₹${Math.abs(goldRates.change_from_yesterday)}` : ''}</span>}
                </div>
              )}
              <div className="bg-card rounded-xl shadow-sm border border-stone-100 p-3">
                <form onSubmit={scanBarcode} className="flex gap-2">
                  <div className="relative flex-1"><ScanLine className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" size={16} />
                    <input ref={barcodeRef} value={barcode} onChange={e => setBarcode(e.target.value)} inputMode="numeric" placeholder="Scan or enter stock tag number · e.g. 14027" aria-label="Stock tag number" className="w-full pl-9 pr-3 py-2.5 bg-stone-50 border-2 border-stone-200 rounded-lg text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
                  </div>
                  <button type="submit" disabled={scanning} aria-label="Search barcode" className="w-10 h-10 bg-stone-800 rounded-lg flex items-center justify-center disabled:opacity-50">{scanning ? <Loader2 size={16} className="text-white animate-spin" /> : <Search size={16} className="text-white" />}</button>
                </form>
              </div>

              {!showForm ? (
                <button onClick={() => {
                  const lastPurity = items.length > 0 ? items[items.length - 1].purity : EMPTY_ITEM.purity;
                  const lastRate = items.length > 0 ? String(items[items.length - 1].metal_rate || '') : '';
                  const purityMap = goldRates ? { '24K': goldRates.rate_24k, '22K': goldRates.rate_22k, '21K': compute21KRate(goldRates.rate_24k), '20K': goldRates.rate_20k, '18K': goldRates.rate_18k, '14K': goldRates.rate_14k } : {};
                  const defaultRate = purityMap[lastPurity] ? String(purityMap[lastPurity]) : lastRate;
                  const defGhat = customerDefaultGhat[lastPurity] || {};
                  setEditing({ ...EMPTY_ITEM, purity: lastPurity, metal_rate: defaultRate, ghat_type: defGhat.type || null, ghat_value: defGhat.value ? String(defGhat.value) : '' });
                  setEditIdx(null); setShowForm(true);
                }}
                  className="w-full border-2 border-[hsl(var(--success)/0.3)] border-dashed rounded-xl py-3 text-[hsl(var(--success))] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[hsl(var(--success)/0.08)] transition-colors">
                  <Plus size={16} /> Add Item Manually
                </button>
              ) : (
                <div className="bg-card rounded-xl shadow-sm border border-stone-100 p-4 space-y-3">
                  <div className="flex justify-between items-center"><span className="text-sm font-semibold text-stone-800 dark:text-stone-100 flex items-center gap-2"><ShoppingBag size={14} className="text-[hsl(var(--success))]" />{editIdx !== null ? 'Edit' : 'New'} Item</span><button aria-label="Close item form" onClick={() => { setShowForm(false); setEditIdx(null); }}><X size={16} className="text-stone-500 dark:text-stone-400" /></button></div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <Input label="Item Name" required className="col-span-2" value={editing.description} onChange={e => setEditing(p => ({ ...p, description: e.target.value }))} />
                    <Input label="Sub-description" value={editing.sub_description} onChange={e => setEditing(p => ({ ...p, sub_description: e.target.value }))} />
                    <div><label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">Purity / Type</label><select value={editing.purity} onChange={e => { const v = e.target.value; setEditing(p => ({ ...p, purity: v, hsn: computeHSN(v, p.addons) })); }} className="w-full border-2 border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)] bg-card">{PURITY_OPTIONS.map(o => <option key={o}>{o}</option>)}</select></div>
                    <Input label="Qty" type="number" min="1" value={editing.qty} onChange={e => setEditing(p => ({ ...p, qty: e.target.value }))} />
                    <Input label="HSN" value={editing.hsn} onChange={e => setEditing(p => ({ ...p, hsn: e.target.value }))} />
                    <Input label="Rate/g (₹)" required type="number" value={editing.metal_rate} disabled={(editing.rate_splits || []).length > 0} onChange={e => setEditing(p => ({ ...p, metal_rate: e.target.value }))} />
                    <Input label="Gross Wt (g)" required type="number" step="0.001" value={editing.gross_weight} onChange={e => setEditing(p => ({ ...p, gross_weight: e.target.value }))} />
                    <Input label="Less Wt (g)" type="number" step="0.001" value={editing.less_weight} onChange={e => setEditing(p => ({ ...p, less_weight: e.target.value }))} />
                    <div><label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">Net Wt <span className="text-[hsl(var(--success))] text-[10px]">auto</span></label><div className="border-2 border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] rounded-lg px-3 py-2.5 text-sm font-semibold text-[hsl(var(--success))]">{editing.net_weight || '0.000'}</div></div>
                  </div>
                  <SplitRateEditor item={editing} setItem={setEditing} formatMoney={fmtINR} />
                  {/* Ghat */}
                  <div className="flex items-center gap-2 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-lg px-3 py-2">
                    <span className="text-[10px] font-bold text-[#7A591D] dark:text-[#C89B4B] uppercase tracking-wider whitespace-nowrap">Ghat</span>
                    <div className="flex border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-md overflow-hidden">
                      <button type="button"
                        onClick={() => setEditing(p => ({ ...p, ghat_type: p.ghat_type === 'weight' ? null : 'weight', ghat_value: '' }))}
                        className={`px-2.5 py-1 text-[11px] font-bold transition-colors ${editing.ghat_type === 'weight' ? 'bg-[#B58A3A] text-white' : 'bg-white text-[#7A591D] dark:text-[#C89B4B] hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D]'}`}>g</button>
                      <button type="button"
                        onClick={() => setEditing(p => ({ ...p, ghat_type: p.ghat_type === 'amount' ? null : 'amount', ghat_value: '' }))}
                        className={`px-2.5 py-1 text-[11px] font-bold border-l border-[#D9C9A8] dark:border-[#4A3D2A] transition-colors ${editing.ghat_type === 'amount' ? 'bg-[#B58A3A] text-white' : 'bg-white text-[#7A591D] dark:text-[#C89B4B] hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D]'}`}>₹</button>
                    </div>
                    {editing.ghat_type ? (
                      <input type="number" step={editing.ghat_type === 'weight' ? '0.001' : '1'}
                        value={editing.ghat_value}
                        onChange={e => setEditing(p => ({ ...p, ghat_value: e.target.value }))}
                        placeholder={editing.ghat_type === 'weight' ? '0.000 g' : '0 ₹'}
                        className="w-24 border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-md px-2 py-1 text-xs focus:outline-none focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] bg-card" />
                    ) : (
                      <span className="text-[10px] text-[#7A591D] dark:text-[#C89B4B] italic">None — tap g or ₹ to add</span>
                    )}
                    {editing.ghat_type && parseFloat(editing.ghat_value) > 0 && parseFloat(editing.metal_rate) > 0 && (() => {
                      const rate = parseFloat(editing.metal_rate) || 0;
                      const val = parseFloat(editing.ghat_value) || 0;
                      const amt = editing.ghat_type === 'weight' ? val * rate : val;
                      return <span className="text-[10px] font-semibold text-[#7A591D] dark:text-[#C89B4B] ml-auto whitespace-nowrap">= ₹{fmtINR(amt)} <span className="font-normal opacity-70">(taxable)</span></span>;
                    })()}
                  </div>
                  {/* Making */}
                  <div className="flex gap-2"><select value={editing.making_charge_type} onChange={e => setEditing(p => ({ ...p, making_charge_type: e.target.value }))} className="border-2 border-stone-200 rounded-lg px-3 py-2 text-xs bg-card focus:outline-none focus:border-[hsl(var(--success)/0.3)] min-w-[110px]"><option value="Fixed">Fixed ₹</option><option value="/g">₹/g NW</option><option value="%">% of metal</option></select>
                    <input value={editing.making_charge_rate} onChange={e => setEditing(p => ({ ...p, making_charge_rate: e.target.value }))} type="number" step="0.01" placeholder="Amount" className="flex-1 border-2 border-stone-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-[hsl(var(--success)/0.3)]" /></div>
                  {/* Addons */}
                  <div className="border-t border-stone-100 pt-3">
                    <span className="text-[10px] font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider">Additional Charges</span>
                    {editing.addons.map((a, i) => { const c = ADDON_TYPES.find(t => t.type === a.addon_type) || ADDON_TYPES[4]; return (
                      <div key={i} className="flex items-center gap-2 mt-2 p-2 bg-stone-50 rounded-lg flex-wrap">
                        <input
                          value={a.label ?? a.addon_type}
                          onChange={e => updateAddon(i, 'label', e.target.value)}
                          className={`border rounded px-2 py-0.5 text-[10px] font-bold focus:outline-none focus:ring-1 focus:ring-offset-0 ${c.color}`}
                          style={{ width: `${Math.max(6, (a.label ?? a.addon_type).length + 1)}ch` }}
                          title="Click to rename (prints on invoice)"
                        />
                        {c.hasQty && <input value={a.quantity} onChange={e => updateAddon(i, 'quantity', e.target.value)} type="number" min="1" className="w-12 border border-stone-200 rounded px-1 py-1 text-[10px] text-center" placeholder="qty" />}
                        {c.hasWeight && <input value={a.weight} onChange={e => updateAddon(i, 'weight', e.target.value)} type="number" step="0.001" className="w-16 border border-stone-200 rounded px-1 py-1 text-[10px]" placeholder="wt(g)" />}
                        {(c.hasWeight || c.hasQty) && <input value={a.rate} onChange={e => updateAddon(i, 'rate', e.target.value)} type="number" className="w-16 border border-stone-200 rounded px-1 py-1 text-[10px]" placeholder="rate" />}
                        <span className="text-[10px] text-stone-500 dark:text-stone-400 ml-auto">₹</span>
                        <input value={a.amount} onChange={e => updateAddon(i, 'amount', parseFloat(e.target.value) || 0)} type="number" className="w-20 border border-stone-200 rounded px-1 py-1 text-[10px] font-semibold" />
                        <button aria-label="Remove addon" onClick={() => rmAddon(i)}><X size={12} className="text-stone-500 dark:text-stone-400" /></button>
                      </div>); })}
                    {/* Common addons visible; rare ones behind "More charges ▾" expander */}
                    <div className="mt-2">
                      <div className="flex flex-wrap gap-1.5">
                        {['Diamond', 'Kundan', 'Hallmark'].map(name => {
                          const a = ADDON_TYPES.find(t => t.type === name);
                          if (!a) return null;
                          return (
                            <button key={a.type} onClick={() => addAddon(a.type)}
                              className="text-[11px] font-semibold px-3 py-1.5 rounded-md border border-stone-200 text-stone-700 dark:text-stone-300 hover:border-[hsl(var(--success)/0.3)] hover:text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)] transition-colors min-h-[32px]"
                            >+ {a.type}</button>
                          );
                        })}
                        <details className="inline-block">
                          <summary className="cursor-pointer list-none text-[11px] font-semibold px-3 py-1.5 rounded-md border border-dashed border-stone-300 text-stone-500 dark:text-stone-400 hover:border-[hsl(var(--success)/0.3)] hover:text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)] transition-colors min-h-[32px] inline-flex items-center">
                            More charges ▾
                          </summary>
                          <div className="flex flex-wrap gap-1.5 mt-2">
                            {ADDON_TYPES.filter(a => !['Diamond', 'Kundan', 'Hallmark'].includes(a.type)).map(a => (
                              <button key={a.type} onClick={() => addAddon(a.type)}
                                className="text-[11px] font-semibold px-3 py-1.5 rounded-md border border-stone-200 text-stone-600 dark:text-stone-300 hover:border-[hsl(var(--success)/0.3)] hover:text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)] transition-colors min-h-[32px]"
                              >+ {a.type}</button>
                            ))}
                          </div>
                        </details>
                      </div>
                    </div>
                  </div>
                  {/* HUID — only for NJ firm (IE1 invoices don't carry BIS hallmark codes) */}
                  {!isSecondFirmMode && (
                    <>
                      <Input label={`HUID${(parseInt(editing.qty) || 1) > 1 ? ` (${editing.qty} codes, comma-separated)` : ''}`} value={editing.huid}
                        onChange={e => setEditing(p => ({ ...p, huid: e.target.value.toUpperCase().replace(/[^A-Z0-9,\s]/g, '') }))}
                        placeholder="e.g. Z11RHS" maxLength={(parseInt(editing.qty) || 1) > 1 ? undefined : 6} />
                      {editing.huid && (() => { const h = editing.huid.split(/[,\s]+/).filter(Boolean); const bad = h.filter(x => !/^[A-Z0-9]{6}$/.test(x)); return bad.length ? <p className="text-[10px] text-[#7A591D] dark:text-[#C89B4B]">Each HUID must be 6 alphanumeric chars ({bad.join(', ')} invalid)</p> : null; })()}
                    </>
                  )}
                  {/* Item Image */}
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-2 px-3 py-2 border-2 border-dashed border-stone-200 rounded-lg cursor-pointer hover:border-[hsl(var(--success)/0.3)] hover:bg-[hsl(var(--success)/0.08)] transition-colors text-xs text-stone-500 dark:text-stone-400">
                      <Camera size={14} />
                      <span>{editing.item_image ? 'Change Photo' : 'Add Photo'}</span>
                      <input type="file" accept="image/*" onChange={uploadItemImage} className="hidden" />
                    </label>
                    <button
                      type="button"
                      onClick={() => setPickerOpen(true)}
                      className="p-1.5 text-[#7A591D] dark:text-[#C89B4B] hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D] rounded-lg"
                      title="Browse gallery"
                    >
                      <Images size={16} />
                    </button>
                    {editing.item_image && (
                      <div className="relative">
                        <img src={`${process.env.REACT_APP_BACKEND_URL}${editing.item_image}`} alt="Item image" className="w-12 h-12 rounded-lg object-cover border border-stone-200" />
                        <button aria-label="Remove item image" onClick={() => setEditing(p => ({ ...p, item_image: null }))} className="absolute -top-1 -right-1 w-4 h-4 bg-destructive text-white rounded-full flex items-center justify-center text-[8px]">x</button>
                      </div>
                    )}
                  </div>
                  {/* Unstock */}
                  <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={editing.is_unstock} onChange={e => setEditing(p => ({ ...p, is_unstock: e.target.checked }))} className="w-4 h-4 rounded border-stone-300 text-[hsl(var(--success))] focus:ring-ring" /><div><span className="text-xs text-stone-600 dark:text-stone-300 font-medium">Off-book / Unstock</span><p className="text-[10px] text-stone-500 dark:text-stone-400">This item is NOT from your stock. When sold, it won't be marked as "Sold" in inventory. Use for items you don't track (e.g. bought from another shop for this customer).</p></div></label>
                  {/* Preview */}
                  {(() => { const p = calcItem(editing, taxMode); return p.total_value > 0 ? (
                    <div className="bg-stone-800 rounded-xl p-3 flex flex-wrap justify-between items-center gap-2">
                      <div className="flex flex-wrap gap-x-3 text-[10px] text-stone-500 dark:text-stone-400">
                        <span>Metal: ₹{fmtINR(p.metal_value)}</span>
                        {p.ghat_amount > 0 && <span className="text-[#7A591D] dark:text-[#C89B4B]">Ghat: ₹{fmtINR(p.ghat_amount)}</span>}
                        {p.making_charge_amount > 0 && <span>Making: ₹{fmtINR(p.making_charge_amount)}</span>}
                        {p.addons_total > 0 && <span>Addons: ₹{fmtINR(p.addons_total)}</span>}
                        {!isSecondFirmMode && <span>GST: ₹{fmtINR(p.cgst_amount + p.sgst_amount)}</span>}
                      </div>
                      <span className="text-sm font-bold text-[hsl(var(--success))]">₹{fmtINR(p.total_value)}</span>
                    </div>) : null; })()}
                  <button onClick={saveItem} className="w-full py-3 bg-[hsl(var(--success))] text-white rounded-xl font-semibold text-sm shadow-md shadow-card">{editIdx !== null ? 'Update Item' : 'Add to Bill'}</button>
                </div>
              )}

              {/* Items list */}
              {items.length > 0 && items.map((it, i) => (
                <div key={i} className="bg-card rounded-xl shadow-sm border border-stone-100 p-4">
                  <div className="flex justify-between items-start">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2"><span className="font-semibold text-stone-800 dark:text-stone-100 text-sm">{it.description}</span><span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${PURITY_COLORS[it.purity] || 'bg-stone-100 text-stone-600 dark:text-stone-300 border border-stone-300'}`}>{it.purity}</span>{it.is_unstock && <span className="text-[10px] px-1.5 py-0.5 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] rounded">Unstock</span>}</div>
                      <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">{it.purity} · GW:{parseFloat(it.gross_weight||0).toFixed(3)}g · NW:{parseFloat(it.net_weight||0).toFixed(3)}g · ₹{fmtINR(parseFloat(it.metal_rate))}/g{it.ghat_type && it.ghat_amount > 0 ? <span className="text-[#7A591D] dark:text-[#C89B4B]"> · Ghat:₹{fmtINR(it.ghat_amount)}{it.ghat_type === 'weight' ? ` (${parseFloat(it.ghat_value||0).toFixed(3)}g)` : ''}</span> : null}</div>
                      {it.addons?.length > 0 && <div className="flex flex-wrap gap-1 mt-1.5">{it.addons.map((a, j) => { const c = ADDON_TYPES.find(t => t.type === a.addon_type); return <span key={j} className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${c?.color || 'bg-stone-50 text-stone-600 dark:text-stone-300'}`}>{a.label || a.addon_type} ₹{fmtINR(a.amount)}</span>; })}</div>}
                      {it.huid && !isSecondFirmMode && <div className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">HUID: {it.huid}</div>}
                    </div>
                    <div className="flex items-center gap-2 ml-3">
                      <div className="text-right">
                        <div className="text-[10px] text-stone-500 dark:text-stone-400 font-medium leading-none mb-0.5">
                          {isSecondFirmMode ? `₹${fmtINR(it.total_value)}` : `₹${fmtINR(it.total_value - it.cgst_amount - it.sgst_amount)}`}{!isSecondFirmMode && <span className="text-stone-300"> +GST</span>}
                        </div>
                        <span className="text-sm font-bold text-[hsl(var(--success))]">₹{fmtINR(it.total_value)}</span>
                      </div>
                      <button aria-label="Edit item" onClick={() => { setEditing({ ...it }); setEditIdx(i); setShowForm(true); }} className="p-1.5 rounded-lg bg-stone-50 hover:bg-stone-100"><Pencil size={12} className="text-stone-500 dark:text-stone-400" /></button>
                      <button aria-label="Remove item" onClick={() => setItems(items.filter((_, j) => j !== i))} className="p-1.5 rounded-lg bg-[hsl(var(--destructive)/0.08)] hover:bg-[hsl(var(--destructive)/0.08)]"><Trash2 size={12} className="text-destructive" /></button>
                    </div>
                  </div>
                </div>
              ))}

              {/* Mobile summary */}
              <div className="lg:hidden"><Summary /></div>

              <div className="flex gap-2">
                <button onClick={() => goStep('customer')} className="flex-1 py-3 border-2 border-stone-200 rounded-xl text-stone-600 dark:text-stone-300 text-sm font-medium flex items-center justify-center gap-1"><ChevronLeft size={16} /> Back</button>
                <button onClick={() => goStep('payment')} disabled={!items.length} className="flex-[2] py-3 bg-[hsl(var(--success))] text-white rounded-xl font-semibold text-sm disabled:opacity-40 flex items-center justify-center gap-1 shadow-md shadow-card">Payment <ChevronRight size={16} /></button>
              </div>
            </div>
          )}

          {/* ═══ PAYMENT ═══ */}
          {step === 'payment' && (
            <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-4">
              {/* Discount */}
              <div className="bg-card rounded-xl shadow-sm border border-stone-100 p-4">
                <span className="text-sm font-semibold text-stone-800 dark:text-stone-100 flex items-center gap-2 mb-3"><Percent size={14} className="text-[hsl(var(--success))]" /> Discount</span>
                <div className="flex gap-2 items-center">
                  <div className="flex bg-stone-100 rounded-lg p-0.5"><button onClick={() => setDiscountMode('amount')} className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${discountMode === 'amount' ? 'bg-[hsl(var(--success))] text-white shadow-sm' : 'text-stone-500 dark:text-stone-400'}`}>₹ Amt</button><button onClick={() => setDiscountMode('percent')} className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${discountMode === 'percent' ? 'bg-[hsl(var(--success))] text-white shadow-sm' : 'text-stone-500 dark:text-stone-400'}`}>% Pct</button></div>
                  {discountMode === 'amount' ? <Input className="flex-1" type="number" value={discountAmt} onChange={e => setDiscountAmt(e.target.value)} placeholder="0" /> : <Input className="flex-1" type="number" value={discountPct} onChange={e => setDiscountPct(e.target.value)} placeholder="0" />}
                  {discount > 0 && <span className="text-sm font-bold text-destructive whitespace-nowrap">-₹{fmtINR(discount)}</span>}
                </div>
              </div>
              {/* Advance */}
              <div className="bg-card rounded-xl shadow-sm border border-stone-100 p-4">
                <span className="text-sm font-semibold text-stone-800 dark:text-stone-100 flex items-center gap-2 mb-3"><RotateCcw size={14} className="text-[#7A591D] dark:text-[#C89B4B]" /> Advance Paid Earlier</span>
                <div className="flex gap-2 items-center mb-2">
                  <Input className="flex-1" type="number" value={advanceAmount} onChange={e => setAdvanceAmount(e.target.value)} onBlur={() => setAdvanceAmount(advance > 0 ? String(advance) : '')} placeholder="₹ Advance amount" />
                  <select value={advanceMode} onChange={e => setAdvanceMode(e.target.value)}
                    className="border-2 border-stone-200 rounded-lg px-2 py-2.5 text-xs bg-card focus:outline-none focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] min-w-[90px]">
                    {['Cash','UPI','Card','Bank Transfer','Cheque'].map(m => <option key={m}>{m}</option>)}
                  </select>
                </div>
                {advance > 0 && (
                  <input value={advanceRef} onChange={e => setAdvanceRef(e.target.value)}
                    placeholder={advanceMode === 'Cash' ? 'Receipt no. (optional)' : 'UTR / Transaction ID'}
                    className="w-full border-2 border-stone-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] mb-2" />
                )}
                {advance > 0 && (
                  <p className="text-xs text-[#7A591D] dark:text-[#C89B4B]">
                    ₹{fmtINR(advance)} via {advanceMode}{advanceRef ? ` · ${advanceRef}` : ''} — Net payable: ₹{fmtINR(netPayable)}
                  </p>
                )}
              </div>
              {/* Payments */}
              <div className="bg-card rounded-xl shadow-sm border border-stone-100 p-4">
                <span className="text-sm font-semibold text-stone-800 dark:text-stone-100 flex items-center gap-2 mb-3"><CreditCard size={14} className="text-[hsl(var(--success))]" /> Payment Methods</span>
                {payments.map((p, i) => (
                  <div key={i} className="flex gap-2 items-center mb-2">
                    <select value={p.mode} onChange={e => setPay(i, 'mode', e.target.value)} className="border-2 border-stone-200 rounded-lg px-2 py-2.5 text-xs bg-card focus:outline-none focus:border-[hsl(var(--success)/0.3)] min-w-[90px]">{['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Old Gold Exchange'].map(m => <option key={m}>{m}</option>)}</select>
                    <input value={p.reference} onChange={e => setPay(i, 'reference', e.target.value)} placeholder="Ref" className="flex-1 border-2 border-stone-200 rounded-lg px-2 py-2.5 text-xs focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
                    <input value={p.amount} onChange={e => setPay(i, 'amount', e.target.value)} type="number" placeholder="₹" className="w-24 border-2 border-stone-200 rounded-lg px-2 py-2.5 text-xs focus:outline-none focus:border-[hsl(var(--success)/0.3)] font-semibold" />
                    <button onClick={() => fillPay(i)} className="text-[10px] font-bold text-[hsl(var(--success))] bg-[hsl(var(--success)/0.08)] px-2 py-1.5 rounded-lg">Full</button>
                    {payments.length > 1 && <button aria-label="Remove payment method" onClick={() => rmPay(i)}><X size={14} className="text-stone-500 dark:text-stone-400" /></button>}
                  </div>
                ))}
                <button onClick={addPay} className="text-xs font-semibold text-[hsl(var(--success))] mt-1">+ Add payment method</button>
              </div>
              {/* Payment Due Date — shown when balance will remain after payments */}
              {balanceDue > 0.5 && (
                <div className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-xl p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-sm font-semibold text-[#7A591D] dark:text-[#C89B4B]">⏰ Set Reminder — ₹{fmtINR(balanceDue)} still due</span>
                  </div>
                  <p className="text-xs text-[#7A591D] dark:text-[#C89B4B] mb-3">When should this customer pay the remaining balance? Set a date and the system will highlight it as overdue after that date.</p>
                  <div className="flex items-center gap-3">
                    <input type="date" value={paymentDueDate} onChange={e => setPaymentDueDate(e.target.value)}
                      min={new Date().toISOString().split('T')[0]}
                      className="flex-1 border-2 border-[#D9C9A8] dark:border-[#4A3D2A] rounded-lg px-3 py-2.5 text-sm bg-card focus:outline-none focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A]" />
                    {paymentDueDate && (
                      <button onClick={() => setPaymentDueDate('')} className="text-xs text-[#7A591D] dark:text-[#C89B4B] underline">Clear</button>
                    )}
                  </div>
                  {paymentDueDate && (
                    <p className="text-xs text-[#7A591D] dark:text-[#C89B4B] font-medium mt-2">
                      Reminder set for {new Date(paymentDueDate).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
                    </p>
                  )}
                </div>
              )}

              <div className="bg-card rounded-xl shadow-sm border border-stone-100 p-4">
                <label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">Notes (optional)</label>
                <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} className="w-full border-2 border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)] resize-none" />
              </div>
              <div className="lg:hidden"><Summary /></div>
              <div className="flex gap-2">
                <button onClick={() => !submitting && goStep('items')} disabled={submitting} className="py-3 px-4 border-2 border-stone-200 rounded-xl text-stone-600 dark:text-stone-300 text-sm font-medium flex items-center justify-center gap-1 disabled:opacity-40"><ChevronLeft size={16} /> Back</button>
                <button onClick={saveEstimate} disabled={submitting || !items.length} className="flex-1 py-3.5 border-2 border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] rounded-xl font-semibold text-sm disabled:opacity-40 flex items-center justify-center gap-2">
                  Save as Estimate
                </button>
                <button onClick={checkout} disabled={submitting || !items.length} className="flex-[2] py-3.5 bg-[hsl(var(--success))] text-white rounded-xl font-semibold disabled:opacity-40 flex items-center justify-center gap-2 shadow-lg shadow-card">
                  {submitting ? <><Loader2 size={16} className="animate-spin" /> Processing...</> : <><FileText size={16} /> Generate Invoice</>}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ── Desktop Sidebar ── */}
        <div className="hidden lg:flex w-80 flex-col bg-stone-800 border-l border-stone-700">
          <div className="p-5 border-b border-stone-700">
            <div className="text-[10px] font-bold text-stone-500 dark:text-stone-400 uppercase tracking-widest mb-1">Customer</div>
            <div className="font-semibold text-white text-sm">{customer.name || '—'}</div>
            {customer.father_name && <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">S/o {customer.father_name}</div>}
            {customer.whatsapp && <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">{customer.whatsapp}{customer.city ? ` · ${customer.city}` : ''}</div>}
          </div>
          <div className="flex-1 overflow-auto p-5"><Summary /></div>
        </div>
      </div>
      <ImagePickerModal
        isOpen={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(url) => {
          setEditing(p => ({ ...p, item_image: url }));
          setPickerOpen(false);
        }}
        firmId={currentFirmId || 'NJ'}
      />
    </div>
  );
}
