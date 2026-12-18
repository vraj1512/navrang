import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { compressImageFile } from '../utils/imageCompress';
import apiClient, { get, post, put, postFormData, getApiFirmId, getApiFirmToken } from '../utils/api';
import { openPrintDocument } from '../utils/printDocument';
import { compute21KRate, roundQuotationRate } from '../utils/goldRates';
import { makingBillableWeight } from '../utils/makingWeight';
import {
  X, Printer, Plus, Trash2, CheckCircle, Search, Loader2, ScanLine, Copy,
  ArrowLeft, FileText, Diamond, Camera, Check, ChevronDown,
  AlertTriangle, Info, Link2, Share2, Pencil, Images, ChevronRight,
  ShoppingBag, TrendingUp, Wallet, Home, ShieldCheck, ShieldAlert, ShieldX, RefreshCw,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ALL_CITIES, getDistrictForCity } from '../data/gujaratLocations';
import useAutoDraft from '../hooks/useAutoDraft';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import ImagePickerModal from '../components/billing/ImagePickerModal';
import ImageModal from '../components/ImageModal';
import CashfreeCollectionSheet from '../components/billing/CashfreeCollectionSheet';
import WeightChangeApprovalSheet from '../components/billing/WeightChangeApprovalSheet';
import { convertToApiUrl } from '../utils/imageUtils';
import { appendPosItemImage, normalizePosItemImages, removePosItemImage, stockToPosFields } from '../utils/stockToPosItem';
import { clampAdvanceAmount, findTrackedStockIssue, getTrackedStockIssue } from '../utils/posSafety';
import { percentOfQuote } from '../utils/quoteCharges';
import SplitRateEditor, { splitRateError } from '../components/SplitRateEditor';
import Modal from '../components/ui/Modal';
import { calculateSplitRate, serializeRateSplits } from '../utils/rateSplits';
import {
  finalizedInvoiceCorrectionPath,
  inferCorrectionDiscount,
  inferInvoiceTaxMode,
  netInvoicePayment,
  resolveCorrectionCreatedAt,
} from '../utils/invoiceCorrectionCalculations';
import { HALLMARK_RATE_PER_PIECE } from '../features/stock/posAddons';

/*
 * POSNew — modern-luxe POS (Navrang Jewellers). Visual redesign only.
 * Every money function (calcItem, totals, buildItems, checkout, saveEstimate,
 * validate, the NJ/IE1 tax branch, advance/idempotency logic) is copied VERBATIM
 * from POS.js — behaviour and the 17 backend endpoints are unchanged. Only the
 * render (JSX + scoped `.posx` CSS) is new. Old POS.js stays at /pos-old.
 */

// ─── Constants (verbatim from POS.js) ─────────────────────────────────────────
const PURITY_OPTIONS = ['24K', '22K', '21K', '20K', '18K', '14K', '9K', '24K Bar', '24K Coin', 'Silver', '999 Silver Bar', '98 Silver Chorsa', 'Platinum'];
const DECORATIVE_ADDONS = ['Diamond', 'Kundan', 'Swaroski', 'Poto', 'Moti'];
function computeHSN(purity, addons = []) {
  if (purity === '24K Bar') return '71081200';
  if (purity === '24K Coin') return '7118';
  if (purity === '999 Silver Bar') return '71069220';
  if (purity === '98 Silver Chorsa') return '71069210';
  if (purity === 'Silver') return '7114';
  if (purity === 'Platinum') return '7115';
  const hasDecorative = (addons || []).some(a => DECORATIVE_ADDONS.includes(a.addon_type));
  return hasDecorative ? '71131940' : '71131910';
}
const ADDON_TYPES = [
  { type: 'Diamond', hasWeight: true, hasQty: true, defaultRate: 0 },
  { type: 'Swaroski', hasWeight: true, hasQty: true, defaultRate: 0 },
  { type: 'Poto', hasWeight: true, hasQty: true, defaultRate: 0 },
  { type: 'Moti', hasWeight: true, hasQty: true, defaultRate: 0 },
  { type: 'Rhodium', hasWeight: false, hasQty: false, defaultRate: 0 },
  { type: 'Dull Polish', hasWeight: false, hasQty: false, defaultRate: 0 },
  { type: 'Copper Core Pipe', hasWeight: false, hasQty: false, defaultRate: 0 },
  { type: 'Stone', hasWeight: true, hasQty: true, defaultRate: 0 },
  { type: 'Oxodized', hasWeight: false, hasQty: false, defaultRate: 0 },
  { type: 'Color Painting', hasWeight: false, hasQty: false, defaultRate: 0 },
  { type: 'Kundan', hasWeight: true, hasQty: true, defaultRate: 0 },
  { type: 'Hallmark', hasWeight: false, hasQty: true, defaultRate: HALLMARK_RATE_PER_PIECE },
  { type: 'HM STAMP PROCESS CHECKING CARD', hasWeight: false, hasQty: false, defaultRate: 0 },
  { type: 'Other', hasWeight: true, hasQty: true, defaultRate: 0 },
];
const ADDON_QUICK = ['Diamond', 'Kundan', 'Rhodium', 'Hallmark'];
const ADDON_MORE = ['Swaroski', 'Poto', 'Moti', 'Stone', 'Dull Polish', 'Copper Core Pipe', 'Oxodized', 'Color Painting', 'Other'];
const HM_STAMP_PROCESS_CARD = 'HM STAMP PROCESS CHECKING CARD';
// BIS: field keys the backend sends in mismatches, shown with human labels
const BIS_FIELD_LABELS = { purity: 'Purity', weight_grams: 'Weight (g)', issue_date: 'Issue date', centre: 'Centre' };
// One item can carry several codes (pendant set, tops pair): "AB12CD, EF34GH"
const parseHuidCodes = (raw) => [...new Set(String(raw || '').split(/[,\s]+/).map(c => c.trim().toUpperCase()).filter(c => /^[A-Z0-9]{6}$/.test(c)))];
const EMPTY_ADDON = { addon_type: '', label: '', quantity: 1, weight: 0, rate: 0, amount: 0 };
const EMPTY_ITEM = {
  description: '', sub_description: '', huid: '', qty: 1, hsn: '71131910', purity: '22K',
  gross_weight: '', less_weight: '', net_weight: '',
  metal_rate: '', rate_splits: [], metal_value: 0, making_charge_type: 'Fixed', making_charge_rate: '',
  making_charge_amount: 0, addons: [], addons_total: 0, is_unstock: true, item_image: null, item_images: [],
  other_charges: 0,
  cgst_amount: 0, sgst_amount: 0, igst_amount: 0, total_value: 0,
  ghat_type: null, ghat_value: '', ghat_amount: 0, quote_clone_source_barcode: null,
};
const EMPTY_CUSTOMER = {
  prefix: '', name: '', father_name: '', whatsapp: '', phone: '', address: '',
  city: '', state: 'Gujarat', village: '', pincode: '', aadhar: '', pan: '',
  gstin: '', business_name: '', community: '',
  birthday: '', anniversary: '',
  delivery_location: 'Gujarat', // Place of Supply (where goods are delivered)
};
const COMMUNITIES = ['Hindu', 'Muslim', 'Jain', 'Vora', 'Patidar', 'Patel', 'Christian', 'Sikh', 'Other'];
const PREFIXES = ['Mr.', 'Mrs.', 'Ms.', 'Shri', 'Smt.'];
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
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
const SELLER_STATE_CODE = '24';
const STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Delhi', 'Jammu & Kashmir', 'Ladakh', 'Puducherry', 'Chandigarh'];
const PAY_METHODS = ['Cash', 'UPI', 'Card', 'Net Banking', 'Wallet', 'Bank Transfer', 'Cheque', 'Old Gold Exchange'];
const ADV_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque'];
const CASHFREE_UI_ENABLED = process.env.REACT_APP_CASHFREE_ENABLED === 'true';

// ─── Helpers (verbatim from POS.js) ───────────────────────────────────────────
export function normalizeInvoiceItemTracking(item = {}) {
  const barcode = String(item.barcode ?? '').trim();
  return {
    ...item,
    item_id: barcode ? String(item.item_id ?? barcode).trim() : null,
    barcode: barcode || null,
    is_unstock: !barcode,
  };
}

export function calcItem(item, taxMode = 'cgst_sgst') {
  const nw = parseFloat(item.net_weight) || 0, rate = parseFloat(item.metal_rate) || 0;
  const splitCalculation = calculateSplitRate(item.rate_splits);
  const metalValue = splitCalculation.validCount >= 2 ? splitCalculation.totalValue : nw * rate;
  let ghatAmt = 0;
  if (item.ghat_type === 'weight') ghatAmt = (parseFloat(item.ghat_value) || 0) * rate;
  else if (item.ghat_type === 'amount') ghatAmt = parseFloat(item.ghat_value) || 0;
  let makingAmt = 0; const mr = parseFloat(item.making_charge_rate) || 0;
  if (item.making_charge_type === 'Fixed') makingAmt = mr;
  else if (item.making_charge_type === '/g') makingAmt = mr * makingBillableWeight(nw);
  else if (item.making_charge_type === '%') makingAmt = (mr / 100) * metalValue;
  const addonsTotal = (item.addons || []).reduce((s, a) => s + (parseFloat(a.amount) || 0), 0);
  const otherCharges = Math.max(0, parseFloat(item.other_charges) || 0);
  const sub = metalValue + ghatAmt + makingAmt + addonsTotal + otherCharges;
  let cgst = 0, sgst = 0, igst = 0;
  if (taxMode === 'igst') {
    igst = sub * 0.03;
  } else if (taxMode === 'cgst_sgst') {
    cgst = sub * 0.015;
    sgst = sub * 0.015;
  }
  return { ...item, metal_value: metalValue, ghat_amount: ghatAmt, making_charge_amount: makingAmt, addons_total: addonsTotal, stone_charge: addonsTotal, other_charges: otherCharges, cgst_amount: cgst, sgst_amount: sgst, igst_amount: igst, total_value_before_tax: sub, total_value: sub + cgst + sgst + igst };
}

export function recalculateHmProcessCharges(items, taxMode = 'cgst_sgst') {
  return items.map(item => {
    // HM stamp % is charged on the item it is attached to, not the whole
    // quotation. Using the invoice-wide total overcharged multi-item IE1 bills.
    const base = calcItem({
      ...item,
      addons: (item.addons || []).filter(addon => addon.addon_type !== HM_STAMP_PROCESS_CARD),
    }, taxMode).total_value_before_tax;
    return calcItem({
      ...item,
      addons: (item.addons || []).map(addon => addon.addon_type === HM_STAMP_PROCESS_CARD && addon.percent !== '' && addon.percent != null
        ? { ...addon, amount: percentOfQuote(base, addon.percent) }
        : addon),
    }, taxMode);
  });
}
function fmtINR(n) { return (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
const initial = (s) => (s || '?').trim().charAt(0).toUpperCase();

// ─── Scoped design CSS (.posx) ────────────────────────────────────────────────
const STYLES = `
.posx{
  --bg:#F7F4EF; --card:#FFFFFF; --card-2:#FBF8F1; --sunk:#F1ECE3;
  --ink:#1F1612; --ink-soft:#5C4A3F; --ink-mute:#9A8674;
  --wine:#5C0E1B; --wine-soft:#7A1F2E; --gold:#B58A3A; --gold-deep:#7A591D; --gold-soft:#EBDCB6;
  --rule:#E7DCC6; --rule-soft:#F0E8D6; --red:#8A1414; --green:#1F6A3F; --amber-bg:#F4E9D3;
  --sh:0 6px 20px rgba(60,40,20,.06); --sh-soft:0 4px 14px rgba(84,52,18,.06);
  --sh-lg:0 12px 34px rgba(60,40,20,.10); --sh-wine:0 14px 34px rgba(92,14,27,.26);
  --ease:cubic-bezier(.22,1,.36,1);
  background:var(--bg); color:var(--ink); min-height:100vh;
  font-family:'Space Grotesk','Inter Tight',system-ui,sans-serif; -webkit-font-smoothing:antialiased;
}
.posx *{ box-sizing:border-box; }
.posx .mono{ font-family:'JetBrains Mono',ui-monospace,monospace; font-variant-numeric:tabular-nums; }
.posx .lbl{ font-size:10px; letter-spacing:.15em; text-transform:uppercase; color:var(--ink-mute); font-weight:600; }
.posx .press{ transition:transform .16s var(--ease); } .posx .press:active{ transform:scale(.97); }
.posx .hidden{ display:none !important; }

/* header */
.posx .apphead{ padding:16px 18px 12px; display:flex; align-items:center; gap:12px; background:var(--bg); position:sticky; top:0; z-index:20; }
.posx .iconbtn{ width:40px; height:40px; border-radius:12px; flex:none; border:1px solid var(--rule); background:var(--card); box-shadow:var(--sh-soft); display:flex; align-items:center; justify-content:center; color:var(--wine); cursor:pointer; }
.posx .iconbtn:hover{ background:var(--card-2); } .posx .iconbtn svg{ width:19px; height:19px; }
.posx .htitle{ min-width:0; }
.posx .htitle .h{ font-weight:700; font-size:18px; letter-spacing:-.01em; line-height:1.05; }
.posx .htitle .m{ display:flex; align-items:center; gap:7px; margin-top:3px; }
.posx .modechip{ font-family:'JetBrains Mono',monospace; font-size:9.5px; font-weight:600; letter-spacing:.05em; padding:2px 7px; border-radius:6px; border:1px solid var(--rule); color:var(--wine); background:var(--card); }
.posx .modechip.ie1{ color:var(--gold-deep); background:var(--gold-soft); border-color:transparent; }
.posx .htitle .doc{ font-size:11px; color:var(--ink-mute); font-weight:500; }
.posx .apphead .spacer{ flex:1; }
.posx .statchip{ display:flex; flex-direction:column; align-items:flex-end; gap:2px; background:var(--card); border:1px solid var(--rule); border-radius:12px; padding:7px 12px; box-shadow:var(--sh-soft); }
.posx .statchip .k{ font-size:9px; letter-spacing:.14em; text-transform:uppercase; color:var(--ink-mute); font-weight:600; }
.posx .statchip .v{ font-family:'JetBrains Mono',monospace; font-size:12.5px; font-weight:700; color:var(--ink); }
.posx .statchip .v b{ color:var(--wine); }

/* steps */
.posx .steps{ display:flex; gap:7px; padding:4px 18px 14px; background:var(--bg); }
.posx .stepseg{ flex:1; display:flex; align-items:center; gap:8px; padding:9px 12px; border-radius:12px; background:var(--sunk); color:var(--ink-mute); cursor:pointer; transition:.2s var(--ease); border:1px solid transparent; }
.posx .stepseg .n{ width:19px; height:19px; border-radius:50%; flex:none; display:flex; align-items:center; justify-content:center; font-size:11px; font-weight:700; background:var(--card); color:var(--ink-mute); }
.posx .stepseg .t{ font-size:12px; font-weight:600; white-space:nowrap; }
.posx .stepseg.done{ color:var(--gold-deep); background:var(--gold-soft); } .posx .stepseg.done .n{ background:var(--gold); color:#241608; }
.posx .stepseg.active{ background:var(--wine); color:#F3E6CC; box-shadow:0 4px 12px rgba(92,14,27,.22); } .posx .stepseg.active .n{ background:var(--gold); color:#241608; }
.posx .stepseg svg{ width:12px; height:12px; }
@media (max-width:430px){ .posx .stepseg:not(.active) .t{ display:none; } }

/* body layout */
.posx .body{ padding:6px 18px 20px; display:flex; flex-direction:column; }
.posx .stepcontent{ min-width:0; }
.posx .railwrap{ margin-bottom:2px; }
@media (min-width:1024px){
  .posx .body{ display:grid; grid-template-columns:minmax(0,1fr) 372px; gap:22px; align-items:start; grid-template-areas:"main rail" "cta rail"; padding:10px 30px 44px; }
  .posx .stepcontent{ grid-area:main; }
  .posx .railwrap{ grid-area:rail; position:sticky; top:16px; margin:0; }
  .posx .ctawrap{ grid-area:cta; }
  .posx .steps{ padding:6px 30px 16px; }
  .posx .apphead{ padding:22px 30px 14px; }
  .posx .ctabar{ position:static; background:none; padding:6px 0 0; }
}

/* cards */
.posx .card{ background:var(--card); border-radius:20px; box-shadow:var(--sh); padding:18px; margin-bottom:14px; }
.posx .sec-h{ display:flex; align-items:center; justify-content:space-between; margin-bottom:13px; gap:10px; }
.posx .sec-h h3{ margin:0; font-size:15px; font-weight:700; letter-spacing:-.01em; }
.posx .sec-h .hint{ font-size:11px; color:var(--ink-mute); }

/* fields */
.posx .grid2{ display:grid; grid-template-columns:1fr 1fr; gap:11px; }
.posx .grid3{ display:grid; grid-template-columns:1fr 1fr 1fr; gap:11px; }
.posx .field{ display:flex; flex-direction:column; gap:6px; margin-bottom:11px; }
.posx .field.mb0{ margin-bottom:0; }
.posx .field > label{ font-size:11px; font-weight:600; color:var(--ink-soft); display:flex; align-items:center; gap:6px; }
.posx .field > label .req{ color:var(--red); }
.posx .field > label .adm{ font-size:8.5px; letter-spacing:.1em; text-transform:uppercase; color:var(--gold-deep); background:var(--gold-soft); padding:1px 5px; border-radius:5px; font-weight:700; }
.posx .field input, .posx .field select, .posx .field textarea{ font-family:inherit; font-size:14px; color:var(--ink); background:var(--card-2); border:1.5px solid var(--rule); border-radius:12px; padding:12px 13px; width:100%; transition:.16s var(--ease); }
.posx .field textarea{ resize:vertical; min-height:66px; }
.posx .field input.mono{ font-family:'JetBrains Mono',monospace; }
.posx .field input:focus, .posx .field select:focus, .posx .field textarea:focus{ outline:0; border-color:var(--gold); background:var(--card); box-shadow:0 0 0 3px rgba(181,138,58,.14); }
.posx .field input::placeholder, .posx .field textarea::placeholder{ color:var(--ink-mute); }
.posx .field.err input, .posx .field.err select{ border-color:var(--red); background:#FBEDED; }
.posx .ferr{ display:flex; align-items:center; gap:6px; color:var(--red); font-size:11.5px; font-weight:500; }
.posx .ferr svg{ width:13px; height:13px; flex:none; }
.posx .fhint{ display:flex; align-items:flex-start; gap:6px; font-size:11px; line-height:1.5; color:var(--ink-mute); }
.posx .fhint svg{ flex:none; margin-top:1px; }
.posx .field select, .posx .splitrow select{ appearance:none; background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%239A8674' stroke-width='2.4'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E"); background-repeat:no-repeat; background-position:right 13px center; padding-right:34px; }
.posx .prefsel{ display:grid; grid-template-columns:96px 1fr; gap:11px; }

/* pills */
.posx .pillrow{ display:inline-flex; background:var(--sunk); border-radius:999px; padding:4px; gap:3px; }
.posx .pillrow button{ border:0; background:transparent; color:var(--ink-soft); font-weight:600; font-size:12.5px; padding:8px 15px; border-radius:999px; cursor:pointer; transition:.18s var(--ease); font-family:inherit; }
.posx .pillrow button.on{ background:var(--wine); color:#F3E6CC; box-shadow:0 3px 8px rgba(92,14,27,.2); }
.posx .pillrow.gold button.on{ background:var(--gold); color:#241608; box-shadow:none; }
.posx .pillrow.sm button{ padding:6px 12px; font-size:11.5px; }

/* search */
.posx .searchwrap{ position:relative; margin-bottom:12px; }
.posx .searchbox{ display:flex; align-items:center; gap:10px; background:var(--card-2); border:1.5px solid var(--rule); border-radius:14px; padding:0 14px; transition:.16s var(--ease); }
.posx .searchbox:focus-within{ border-color:var(--gold); background:var(--card); box-shadow:0 0 0 3px rgba(181,138,58,.14); }
.posx .searchbox svg{ width:18px; height:18px; color:var(--ink-mute); flex:none; }
.posx .searchbox input{ border:0; background:transparent; font-family:inherit; font-size:14.5px; padding:14px 0; width:100%; color:var(--ink); }
.posx .searchbox input:focus{ outline:0; }
.posx .results{ position:absolute; left:0; right:0; top:calc(100% + 7px); z-index:30; background:var(--card); border:1px solid var(--rule); border-radius:12px; box-shadow:0 18px 45px rgba(60,38,20,.16),0 3px 10px rgba(60,38,20,.08); overflow:hidden; transform-origin:top center; }
.posx .resultshead{ display:flex; align-items:center; justify-content:space-between; min-height:40px; padding:9px 13px; background:var(--card-2); border-bottom:1px solid var(--rule); }
.posx .resultshead b{ font-size:12px; color:var(--ink-soft); font-weight:650; }
.posx .resultshead span{ font-family:'JetBrains Mono',monospace; font-size:10px; color:var(--ink-mute); }
.posx .resultsbody{ max-height:min(400px,56vh); overflow-y:auto; overscroll-behavior:contain; scrollbar-gutter:stable; -webkit-overflow-scrolling:touch; }
.posx .resultsbody::-webkit-scrollbar{ width:8px; }
.posx .resultsbody::-webkit-scrollbar-track{ background:transparent; }
.posx .resultsbody::-webkit-scrollbar-thumb{ background:var(--rule); border-radius:99px; border:2px solid var(--card); }
.posx .resultsbody::-webkit-scrollbar-thumb:hover{ background:var(--gold); }
.posx .resrow{ width:100%; min-height:68px; display:flex; align-items:center; gap:12px; padding:11px 13px; cursor:pointer; border:0; border-bottom:1px solid var(--rule-soft); background:var(--card); color:var(--ink); font-family:inherit; text-align:left; transition:background-color 140ms ease,transform 100ms ease-out; }
.posx .resrow:last-child{ border-bottom:0; }
.posx .resrow:hover, .posx .resrow:focus-visible{ background:var(--card-2); outline:0; }
.posx .resrow:active{ transform:scale(.995); }
.posx .resrow .rav{ width:42px; height:42px; border-radius:10px; flex:none; background:var(--gold-soft); border:1px solid rgba(181,138,58,.16); display:flex; align-items:center; justify-content:center; font-weight:750; color:var(--wine); font-size:14px; }
.posx .resrow .rbody{ flex:1; min-width:0; }
.posx .resrow .rn{ display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--ink); font-weight:650; font-size:14px; line-height:1.25; }
.posx .resrow .rcontact{ display:flex; align-items:center; flex-wrap:wrap; gap:3px 8px; margin-top:5px; min-width:0; color:var(--ink-mute); font-size:11px; line-height:1.25; }
.posx .resrow .rphone{ font-family:'JetBrains Mono',monospace; color:var(--ink-soft); }
.posx .resrow .rlocation{ overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.posx .resrow .rnext{ width:17px; height:17px; flex:none; color:var(--ink-mute); transition:transform 140ms ease-out,color 140ms ease; }
.posx .resrow:focus-visible .rnext{ color:var(--gold-deep); transform:translateX(2px); }
@media (hover:hover) and (pointer:fine){
  .posx .resrow:hover .rnext{ color:var(--gold-deep); transform:translateX(2px); }
}
.posx .resultempty{ padding:22px 16px 24px; text-align:center; }
.posx .resultempty .remptyicon{ width:36px; height:36px; margin:0 auto 9px; display:grid; place-items:center; border-radius:10px; background:var(--card-2); color:var(--ink-mute); }
.posx .resultempty .remptyicon svg{ width:17px; height:17px; }
.posx .resultempty b{ display:block; font-size:13px; color:var(--ink-soft); }
.posx .resultempty span{ display:block; margin-top:4px; font-size:11.5px; color:var(--ink-mute); }
@media(max-width:560px){ .posx .results{ left:-6px; right:-6px; } .posx .resultsbody{ max-height:min(300px,42vh); } .posx .resrow{ min-height:64px; padding:10px 12px; } }

/* banners */
.posx .banner{ display:flex; gap:11px; align-items:flex-start; padding:12px 14px; border-radius:14px; font-size:12.5px; line-height:1.45; margin-bottom:12px; }
.posx .banner svg{ width:17px; height:17px; flex:none; margin-top:1px; }
.posx .banner.amber{ background:var(--amber-bg); border:1px solid var(--rule); color:var(--ink-soft); } .posx .banner.amber svg{ color:var(--gold-deep); }
.posx .banner.amber b{ color:var(--ink); }
.posx .gstbadge{ display:inline-flex; align-items:center; gap:6px; font-family:'JetBrains Mono',monospace; font-size:11px; font-weight:600; padding:5px 10px; border-radius:8px; background:var(--sunk); color:var(--ink-soft); }
.posx .gstbadge.inter{ background:var(--amber-bg); color:var(--gold-deep); }
.posx .advchip{ display:inline-flex; align-items:center; gap:7px; font-size:12px; font-weight:600; color:var(--gold-deep); background:var(--gold-soft); padding:8px 13px; border-radius:11px; margin-bottom:12px; cursor:pointer; border:0; font-family:inherit; }
.posx .advchip svg{ width:15px; height:15px; }
.posx .dupbox{ display:flex; gap:11px; align-items:flex-start; padding:12px 14px; border-radius:14px; background:#F4E9D3; border:1px solid var(--rule); margin:-4px 0 12px; }
.posx .dupbox svg{ width:17px; height:17px; color:var(--gold-deep); flex:none; margin-top:1px; }
.posx .dupbox .dt{ font-size:12.5px; color:var(--ink-soft); line-height:1.45; } .posx .dupbox .dt b{ color:var(--ink); }
.posx .dupbox .da{ display:flex; gap:8px; margin-top:9px; }
.posx .linkbtn{ border:1px solid var(--rule); background:var(--card); color:var(--wine); font-weight:600; font-size:12px; padding:7px 12px; border-radius:9px; cursor:pointer; font-family:inherit; }
.posx .linkbtn.solid{ background:var(--wine); color:#F3E6CC; border-color:transparent; }
.posx .walk{ display:flex; align-items:center; justify-content:space-between; gap:10px; margin-top:2px; padding:11px 14px; border-radius:13px; border:1px dashed var(--rule); background:var(--card-2); }
.posx .walk .wt{ font-size:12.5px; color:var(--ink-soft); } .posx .walk .wt b{ color:var(--ink); font-weight:600; }
.posx .walk button{ border:0; background:var(--sunk); color:var(--wine); font-weight:600; font-size:12px; padding:8px 13px; border-radius:9px; cursor:pointer; white-space:nowrap; font-family:inherit; }
.posx .walk button:hover{ background:var(--gold-soft); color:var(--gold-deep); }

/* gold rate strip */
.posx .ratestrip{ display:flex; align-items:center; gap:14px; background:var(--wine); border-radius:16px; padding:13px 16px; margin-bottom:13px; box-shadow:var(--sh-soft); overflow-x:auto; }
.posx .ratestrip .rk{ font-size:9px; letter-spacing:.12em; text-transform:uppercase; color:#C9A96A; font-weight:600; }
.posx .ratestrip .rv{ font-family:'JetBrains Mono',monospace; font-size:15px; font-weight:700; color:#FFF7E8; display:flex; align-items:baseline; gap:5px; margin-top:3px; }
.posx .ratestrip .rv small{ font-size:10px; color:#C9A96A; font-weight:500; }
.posx .ratestrip .rd{ font-family:'JetBrains Mono',monospace; font-size:10.5px; font-weight:600; }
.posx .ratestrip .rd.up{ color:#8FE0B0; } .posx .ratestrip .rd.down{ color:#E8A2A2; }
.posx .ratestrip .rsep{ width:1px; align-self:stretch; background:rgba(233,212,168,.22); flex:none; }
.posx .ratestrip .rlock{ margin-left:auto; font-family:'JetBrains Mono',monospace; font-size:9px; color:#C9A96A; text-align:right; line-height:1.5; flex:none; } .posx .ratestrip .rlock b{ color:#F3E6CC; }

/* barcode */
.posx .scanbox{ display:flex; align-items:center; gap:11px; background:var(--card-2); border:1.5px dashed var(--gold); border-radius:14px; padding:0 14px; margin-bottom:12px; }
.posx .scanbox svg{ width:20px; height:20px; color:var(--gold-deep); flex:none; }
.posx .scanbox input{ border:0; background:transparent; font-family:'JetBrains Mono',monospace; font-size:14px; padding:14px 0; width:100%; }
.posx .scanbox input:focus{ outline:0; }
.posx .scanbox.err{ border-color:var(--red); background:#FBEDED; }
.posx .untagged-search{ position:relative; margin:-2px 0 12px; }
.posx .untagged-search .usinput{ display:flex; align-items:center; gap:9px; border:1px solid var(--rule); border-radius:12px; background:var(--card); padding:0 12px; }
.posx .untagged-search .usinput svg{ width:16px; height:16px; color:var(--ink-mute); flex:none; }
.posx .untagged-search .usinput input{ width:100%; border:0; outline:0; background:transparent; padding:11px 0; font-size:12.5px; font-family:inherit; }
.posx .untagged-results{ position:absolute; z-index:25; left:0; right:0; top:calc(100% + 5px); border:1px solid var(--rule); background:var(--card); box-shadow:var(--sh); max-height:min(400px,56vh); overflow:auto; -webkit-overflow-scrolling:touch; }
.posx .untagged-results::-webkit-scrollbar{ width:8px; }
.posx .untagged-results::-webkit-scrollbar-thumb{ background:var(--rule); border-radius:99px; border:2px solid var(--card); }
.posx .untagged-item{ width:100%; display:grid; grid-template-columns:42px 1fr auto; align-items:center; gap:10px; border:0; border-bottom:1px solid var(--rule-soft); background:transparent; padding:9px 11px; text-align:left; cursor:pointer; font-family:inherit; }
.posx .untagged-item:last-child{ border-bottom:0; }
.posx .untagged-item:hover{ background:var(--card-2); }
.posx .untagged-item img,.posx .untagged-item .usph{ width:42px; height:42px; object-fit:cover; background:var(--sunk); display:grid; place-items:center; color:var(--gold-deep); }
.posx .untagged-item .usph svg{ width:18px; height:18px; }
.posx .untagged-item .usname{ font-size:12.5px; font-weight:700; color:var(--ink); }
.posx .untagged-item .usmeta{ margin-top:3px; font-size:10.5px; color:var(--ink-mute); }
.posx .untagged-item .uswt{ font-family:'JetBrains Mono',monospace; font-size:11px; font-weight:700; color:var(--wine); }

/* item editor */
.posx .calcrow{ display:flex; align-items:center; justify-content:space-between; padding:11px 13px; border-radius:12px; background:var(--sunk); margin-bottom:11px; }
.posx .calcrow .ck{ font-size:11.5px; color:var(--ink-soft); font-weight:600; } .posx .calcrow .ck b{ color:var(--ink); }
.posx .calcrow .cv{ font-family:'JetBrains Mono',monospace; font-weight:700; font-size:15px; color:var(--ink); }
.posx .calcrow.gold{ background:var(--gold-soft); } .posx .calcrow.gold .cv{ color:var(--gold-deep); }
.posx .netfield input{ background:var(--sunk); border-color:var(--rule); color:var(--ink); font-weight:600; }
.posx .ghatprev{ font-family:'JetBrains Mono',monospace; font-size:12px; font-weight:600; color:var(--gold-deep); }
.posx .chiprow{ display:flex; flex-wrap:wrap; gap:8px; margin-bottom:11px; }
.posx .addchip{ display:inline-flex; align-items:center; gap:6px; border:1px solid var(--rule); background:var(--card); color:var(--ink-soft); font-weight:600; font-size:12px; padding:8px 12px; border-radius:10px; cursor:pointer; transition:.16s var(--ease); font-family:inherit; }
.posx .addchip:hover{ border-color:var(--gold); color:var(--gold-deep); background:var(--card-2); }
.posx .addchip svg{ width:13px; height:13px; } .posx .addchip.more{ border-style:dashed; }
.posx .addonitem{ display:grid; grid-template-columns:1.3fr .7fr .8fr .8fr .9fr 28px; gap:6px; align-items:center; padding:10px; border-radius:12px; background:var(--card-2); border:1px solid var(--rule-soft); margin-bottom:8px; }
.posx .addonitem input{ font-size:12.5px; padding:9px 10px; border-radius:9px; border:1.5px solid var(--rule); background:var(--card); font-family:inherit; width:100%; }
.posx .addonitem input.mono{ font-family:'JetBrains Mono',monospace; }
.posx .addonitem .axo{ border:0; background:transparent; color:var(--ink-mute); cursor:pointer; display:flex; align-items:center; justify-content:center; } .posx .addonitem .axo:hover{ color:var(--red); } .posx .addonitem .axo svg{ width:15px; height:15px; }
.posx .addonlabels{ display:grid; grid-template-columns:1.3fr .7fr .8fr .8fr .9fr 28px; gap:6px; padding:0 10px 2px; }
.posx .addonrow{ display:flex; flex-wrap:wrap; align-items:center; gap:6px; padding:10px; border-radius:12px; background:var(--card-2); border:1px solid var(--rule-soft); margin-bottom:8px; }
.posx .addonrow input{ font-size:12.5px; padding:8px 10px; border-radius:9px; border:1.5px solid var(--rule); background:var(--card); font-family:inherit; }
.posx .addonrow input.mono{ font-family:'JetBrains Mono',monospace; }
.posx .addonrow input:focus{ outline:0; border-color:var(--gold); box-shadow:0 0 0 3px rgba(181,138,58,.12); }
.posx .addonrow .alabel{ flex:1 1 96px; min-width:88px; font-weight:600; color:var(--gold-deep); }
.posx .addonrow .ain{ width:66px; flex:none; text-align:center; }
.posx .addonrow .aamt{ flex:1 1 96px; min-width:90px; font-weight:700; }
.posx .addonrow .axo{ border:0; background:transparent; color:var(--ink-mute); cursor:pointer; display:flex; align-items:center; margin-left:auto; }
.posx .addonrow .axo:hover{ color:var(--red); } .posx .addonrow .axo svg{ width:16px; height:16px; }
.posx .addonlabels span{ font-size:9px; letter-spacing:.08em; text-transform:uppercase; color:var(--ink-mute); font-weight:600; }
.posx .photoslot{ display:flex; align-items:center; gap:12px; padding:12px; border-radius:13px; border:1.5px dashed var(--rule); background:var(--card-2); cursor:pointer; margin-top:6px; }
.posx .photoslot:hover{ border-color:var(--gold); }
.posx .photoslot .pi{ width:46px; height:46px; border-radius:11px; flex:none; background:var(--sunk); display:flex; align-items:center; justify-content:center; color:var(--gold-deep); overflow:hidden; }
.posx .photoslot .pi svg{ width:22px; height:22px; } .posx .photoslot .pi img{ width:100%; height:100%; object-fit:cover; }
.posx .photoslot .pt{ font-size:12.5px; font-weight:600; color:var(--ink-soft); } .posx .photoslot .ps{ font-size:11px; color:var(--ink-mute); margin-top:2px; }
.posx .photostrip{ display:flex; gap:9px; overflow-x:auto; padding:9px 1px 2px; }
.posx .photothumb{ position:relative; width:64px; height:64px; flex:none; }
.posx .photopreview{ width:64px; height:64px; padding:0; border:1px solid var(--rule); border-radius:11px; overflow:hidden; background:var(--sunk); cursor:zoom-in; }
.posx .photopreview img{ width:100%; height:100%; object-fit:cover; display:block; }
.posx .photoremove{ position:absolute; top:-5px; right:-5px; width:21px; height:21px; border:0; border-radius:50%; background:var(--wine); color:white; display:grid; place-items:center; cursor:pointer; box-shadow:0 2px 7px rgba(31,22,18,.22); }
.posx .photoremove svg{ width:11px; height:11px; }
.posx .checkrow{ display:flex; align-items:center; gap:10px; padding:11px 0 2px; cursor:pointer; }
.posx .checkbox{ width:20px; height:20px; border-radius:7px; border:1.5px solid var(--rule); background:var(--card-2); flex:none; display:flex; align-items:center; justify-content:center; color:transparent; transition:.16s var(--ease); }
.posx .checkrow.on .checkbox{ background:var(--wine); border-color:var(--wine); color:#F3E6CC; }
.posx .checkbox svg{ width:13px; height:13px; }
.posx .checkrow .cl{ font-size:12.5px; font-weight:600; color:var(--ink-soft); } .posx .checkrow .cs{ font-size:11px; color:var(--ink-mute); }
.posx .itemsource{ display:flex; align-items:center; gap:8px; padding:10px 2px; margin-top:4px; border-top:1px solid var(--rule-soft); font-size:11.5px; font-weight:700; }
.posx .itemsource svg{ width:15px; height:15px; }
.posx .itemsource.manual{ color:var(--gold-deep); } .posx .itemsource.tracked{ color:var(--green); }
.posx .pricebreakdown{ margin:4px 0 12px; padding:12px 2px 4px; border-top:1px solid var(--rule); border-bottom:1px solid var(--rule); }
.posx .pricehead{ display:flex; justify-content:space-between; gap:12px; margin-bottom:8px; font-size:10px; font-weight:700; letter-spacing:.08em; text-transform:uppercase; color:var(--gold-deep); }
.posx .pricerow{ display:flex; justify-content:space-between; align-items:baseline; gap:12px; padding:5px 0; color:var(--ink-soft); font-size:12px; }
.posx .pricerow span{ min-width:0; } .posx .pricerow span b{ color:var(--ink); font-weight:700; }
.posx .pricerow small{ display:block; margin-top:2px; color:var(--ink-mute); font-family:'JetBrains Mono',monospace; font-size:10px; }
.posx .pricerow strong{ flex:none; color:var(--ink); font-family:'JetBrains Mono',monospace; font-size:12.5px; }
.posx .pricerow.subtotal{ margin-top:4px; padding-top:9px; border-top:1px dashed var(--rule); font-weight:700; }
.posx .pricerow.tax{ color:var(--gold-deep); }
.posx .pricetotal{ display:flex; justify-content:space-between; align-items:baseline; gap:12px; margin-top:6px; padding:11px 0 7px; border-top:1px solid var(--rule); color:var(--wine); font-size:13px; font-weight:800; }
.posx .pricetotal strong{ font-family:'JetBrains Mono',monospace; color:var(--gold-deep); font-size:20px; }
.posx .moremenu{ position:relative; }
.posx .morepop{ position:absolute; top:calc(100% + 6px); left:0; background:var(--card); border:1px solid var(--rule); border-radius:13px; box-shadow:var(--sh-lg); padding:6px; z-index:12; display:grid; grid-template-columns:1fr 1fr; gap:2px; width:230px; }
.posx .morepop button{ border:0; background:transparent; text-align:left; font-size:12.5px; font-weight:500; color:var(--ink-soft); padding:9px 11px; border-radius:9px; cursor:pointer; font-family:inherit; }
.posx .morepop button:hover{ background:var(--card-2); color:var(--gold-deep); }
.posx .editactions{ display:flex; gap:10px; margin-top:6px; }
.posx .uploadbtn{ display:inline-flex; align-items:center; gap:6px; border:1px solid var(--rule); background:var(--card); color:var(--wine); font-weight:600; font-size:12px; padding:9px 12px; border-radius:10px; cursor:pointer; font-family:inherit; }

/* item list */
.posx .itemcard{ display:flex; align-items:flex-start; gap:13px; padding:14px; border-radius:16px; background:var(--card); box-shadow:var(--sh); margin-bottom:11px; border:1px solid var(--rule-soft); }
.posx .itemcard .ith{ width:48px; height:48px; padding:0; border:0; border-radius:13px; flex:none; background:linear-gradient(150deg,#F2E7CD,#E7D6AE); display:flex; align-items:center; justify-content:center; color:var(--wine); overflow:hidden; cursor:zoom-in; }
.posx .itemcard .ith:disabled{ cursor:default; }
.posx .itemcard .ith svg{ width:22px; height:22px; } .posx .itemcard .ith img{ width:100%; height:100%; object-fit:cover; }
.posx .itemcard .iti{ flex:1; min-width:0; }
.posx .itemcard .itn{ font-weight:700; font-size:14px; letter-spacing:-.01em; }
.posx .itemcard .itsub{ font-size:11.5px; color:var(--ink-mute); margin-top:2px; }
.posx .itemcard .itmeta{ display:flex; flex-wrap:wrap; align-items:center; gap:7px; margin-top:8px; }
.posx .itemcard .ptag{ font-family:'JetBrains Mono',monospace; font-size:9.5px; font-weight:600; padding:3px 7px; border-radius:6px; border:1px solid var(--rule); color:var(--wine); background:var(--bg); }
.posx .itemcard .wtag{ font-family:'JetBrains Mono',monospace; font-size:11px; color:var(--ink-soft); }
.posx .itemcard .obtag{ font-family:'JetBrains Mono',monospace; font-size:9px; font-weight:600; padding:3px 7px; border-radius:6px; color:var(--gold-deep); background:var(--gold-soft); letter-spacing:.04em; text-transform:uppercase; }
.posx .itemcard .itr{ text-align:right; flex:none; display:flex; flex-direction:column; align-items:flex-end; gap:9px; }
.posx .itemcard .itt{ font-family:'JetBrains Mono',monospace; font-weight:700; font-size:15px; }
.posx .itemcard .itacts{ display:flex; gap:6px; }
.posx .minibtn{ width:30px; height:30px; border-radius:9px; border:1px solid var(--rule); background:var(--card); display:flex; align-items:center; justify-content:center; color:var(--ink-soft); cursor:pointer; }
.posx .minibtn:hover{ background:var(--card-2); color:var(--wine); } .posx .minibtn.del:hover{ color:var(--red); border-color:#E7C4C4; } .posx .minibtn svg{ width:15px; height:15px; }

/* BIS verification chips + panel */
.posx .bis-chip{ display:inline-flex; align-items:center; gap:4px; font-family:'JetBrains Mono',monospace; font-size:10px; font-weight:600; padding:4px 8px; border-radius:6px; border:1px solid var(--rule); background:var(--card); color:var(--ink-soft); cursor:pointer; }
.posx .bis-chip svg{ width:12px; height:12px; }
.posx .bis-chip.ok{ color:var(--green); border-color:rgba(31,106,63,.35); background:rgba(31,106,63,.08); }
.posx .bis-chip.warn{ color:var(--gold-deep); border-color:rgba(181,138,58,.45); background:var(--gold-soft); }
.posx .bis-chip.bad{ color:var(--red); border-color:rgba(138,20,20,.35); background:rgba(138,20,20,.07); }
.posx .bis-chip:disabled{ cursor:default; opacity:.7; }
.posx .bis-panel{ margin-top:8px; border:1px solid var(--rule); border-radius:12px; background:var(--card-2); padding:12px; font-size:12px; }
.posx .bis-panel .bpr{ display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:4px 0; border-top:1px solid var(--rule-soft); }
.posx .bis-panel .bpr:first-child{ border-top:0; }
.posx .bis-panel .bph{ font-family:'JetBrains Mono',monospace; font-weight:600; color:var(--wine); }
.posx .bis-panel .bpm{ color:var(--gold-deep); }
.posx .bis-panel .bpb{ color:var(--red); }
.posx .bis-panel .bpok{ color:var(--green); }

/* empty + skeleton */
.posx .empty{ display:flex; flex-direction:column; align-items:center; text-align:center; padding:30px 18px; color:var(--ink-mute); }
.posx .empty .ring{ width:60px; height:60px; border-radius:50%; border:1.5px dashed var(--rule); display:flex; align-items:center; justify-content:center; color:var(--gold); margin-bottom:14px; }
.posx .empty .ring svg{ width:28px; height:28px; }
.posx .empty .et{ font-weight:700; font-size:15px; color:var(--ink-soft); } .posx .empty .es{ font-size:12.5px; margin-top:5px; max-width:230px; line-height:1.5; }
.posx .skitem{ display:flex; align-items:center; gap:13px; padding:14px; border-radius:16px; background:var(--card); box-shadow:var(--sh); margin-bottom:11px; }
.posx .sk{ position:relative; overflow:hidden; background:var(--rule-soft); border-radius:8px; }
/* Shimmer on a pseudo-element with transform, not background-position:
   background-position repaints every frame and janks the PWA on phones. */
.posx .sk::before{ content:""; position:absolute; inset:0; background:linear-gradient(90deg,transparent,#F6EFDD,transparent); transform:translateX(-100%); animation:posxshimmer 1.3s ease-in-out infinite; }
@keyframes posxshimmer{ 0%{transform:translateX(-100%);} 100%{transform:translateX(100%);} }
.posx .sk.av{ width:48px; height:48px; border-radius:13px; flex:none; }
.posx .sk.l1{ height:12px; width:54%; } .posx .sk.l2{ height:10px; width:34%; margin-top:8px; } .posx .sk.amt{ height:14px; width:74px; }

/* payment */
.posx .splitrow{ display:grid; grid-template-columns:1.1fr 1.2fr 1fr 28px; gap:8px; align-items:center; margin-bottom:9px; }
.posx .splitrow select, .posx .splitrow input{ font-size:13px; padding:11px 11px; border:1.5px solid var(--rule); border-radius:11px; background:var(--card-2); font-family:inherit; width:100%; }
.posx .splitrow input.mono{ font-family:'JetBrains Mono',monospace; }
.posx .splitrow .full{ position:relative; }
.posx .splitrow .fullbtn{ position:absolute; right:6px; top:50%; transform:translateY(-50%); border:0; background:var(--gold-soft); color:var(--gold-deep); font-size:10px; font-weight:700; letter-spacing:.04em; text-transform:uppercase; padding:4px 8px; border-radius:7px; cursor:pointer; font-family:inherit; }
.posx .splitrow .axo{ border:0; background:transparent; color:var(--ink-mute); cursor:pointer; display:flex; align-items:center; justify-content:center; } .posx .splitrow .axo:hover{ color:var(--red); } .posx .splitrow .axo svg{ width:16px; height:16px; }
.posx .splitlabels{ display:grid; grid-template-columns:1.1fr 1.2fr 1fr 28px; gap:8px; padding:0 2px 3px; }
.posx .splitlabels span{ font-size:9px; letter-spacing:.08em; text-transform:uppercase; color:var(--ink-mute); font-weight:600; }
.posx .addsplit{ display:inline-flex; align-items:center; gap:7px; border:1px dashed var(--rule); background:var(--card-2); color:var(--wine); font-weight:600; font-size:12px; padding:9px 13px; border-radius:10px; cursor:pointer; margin-top:2px; font-family:inherit; } .posx .addsplit svg{ width:14px; height:14px; }
.posx .paysummary{ display:flex; flex-direction:column; gap:6px; padding:12px 13px; border-radius:12px; background:var(--sunk); margin-top:12px; font-size:12.5px; }
.posx .paysummary .pr{ display:flex; justify-content:space-between; }
.posx .paysummary .pk{ color:var(--ink-soft); font-weight:600; } .posx .paysummary .pv{ font-family:'JetBrains Mono',monospace; font-weight:700; }
.posx .paysummary .pv.red{ color:var(--red); } .posx .paysummary .pv.green{ color:var(--green); }

/* running total rail */
.posx .rail{ position:relative; overflow:hidden; border-radius:22px; background:var(--wine); color:#EAD8B8; box-shadow:var(--sh-wine); padding:20px; }
.posx .rail::before{ content:""; position:absolute; top:-30%; right:-25%; width:80%; height:120%; background:radial-gradient(circle at center, rgba(181,138,58,.32), rgba(181,138,58,0) 62%); pointer-events:none; }
.posx .rail > *{ position:relative; z-index:1; }
.posx .rail .rh{ display:flex; align-items:center; justify-content:space-between; margin-bottom:14px; }
.posx .rail .rh .rt{ font-size:10px; letter-spacing:.15em; text-transform:uppercase; color:#C9A96A; font-weight:700; }
.posx .rail .rh .rc{ font-family:'JetBrains Mono',monospace; font-size:10px; color:#C9A96A; }
.posx .rail .line{ display:flex; align-items:baseline; justify-content:space-between; gap:10px; padding:7px 0; }
.posx .rail .line .lk{ font-size:12.5px; color:#D9C6A6; }
.posx .rail .line .lk small{ display:block; font-size:10px; color:#B08F62; margin-top:2px; font-family:'JetBrains Mono',monospace; }
.posx .rail .line .lv{ font-family:'JetBrains Mono',monospace; font-size:13.5px; font-weight:600; color:#F3E6CC; }
.posx .rail .line .lv.minus{ color:#E8C79A; }
.posx .rail .divr{ height:1px; background:rgba(233,212,168,.2); margin:6px 0; }
.posx .rail .grand{ display:flex; align-items:flex-end; justify-content:space-between; gap:10px; margin:8px 0 4px; }
.posx .rail .grand .gk{ font-size:11px; letter-spacing:.14em; text-transform:uppercase; color:#C9A96A; font-weight:700; }
.posx .rail .grand .gv{ font-family:'JetBrains Mono',monospace; font-size:30px; font-weight:700; letter-spacing:-.02em; color:var(--gold); line-height:1; }
.posx .rail .grand .gv .cur{ font-size:18px; margin-right:1px; }
.posx .rail .netpay{ display:flex; justify-content:space-between; align-items:baseline; padding:6px 0 2px; }
.posx .rail .netpay .nk{ font-size:12px; color:#D9C6A6; } .posx .rail .netpay .nv{ font-family:'JetBrains Mono',monospace; font-size:14px; font-weight:600; color:#F3E6CC; }
.posx .rail .bal{ display:flex; align-items:center; justify-content:space-between; margin-top:12px; padding:12px 14px; border-radius:14px; }
.posx .rail .bal.due{ background:rgba(138,20,20,.24); } .posx .rail .bal.cr{ background:rgba(31,106,63,.24); } .posx .rail .bal.zero{ background:rgba(233,212,168,.12); }
.posx .rail .bal .bk{ font-size:11px; letter-spacing:.06em; text-transform:uppercase; font-weight:700; }
.posx .rail .bal.due .bk{ color:#F0B4B4; } .posx .rail .bal.cr .bk{ color:#A6E3BF; } .posx .rail .bal.zero .bk{ color:#C9A96A; }
.posx .rail .bal .bv{ font-family:'JetBrains Mono',monospace; font-size:18px; font-weight:700; }
.posx .rail .bal.due .bv{ color:#FFC9C9; } .posx .rail .bal.cr .bv{ color:#B7ECC9; } .posx .rail .bal.zero .bv{ color:#F3E6CC; }
.posx .rail .emptyrail{ text-align:center; padding:14px 0 6px; color:#C9A96A; font-size:12.5px; line-height:1.5; }

/* sticky CTA */
.posx .ctabar{ display:flex; gap:11px; padding:14px 18px calc(14px + env(safe-area-inset-bottom)); background:linear-gradient(180deg,rgba(247,244,239,0),var(--bg) 26%); position:sticky; bottom:0; z-index:18; }
.posx .btn{ font-family:'Space Grotesk',sans-serif; font-weight:600; font-size:15px; border-radius:14px; padding:15px 18px; cursor:pointer; border:1.5px solid transparent; display:inline-flex; align-items:center; justify-content:center; gap:9px; min-height:54px; transition:.18s var(--ease); }
.posx .btn svg{ width:18px; height:18px; }
.posx .btn:active{ transform:scale(.98); } .posx .btn:disabled{ opacity:.55; cursor:not-allowed; transform:none; }
.posx .btn-wine{ flex:1; background:var(--wine); color:#F3E6CC; box-shadow:0 8px 18px rgba(92,14,27,.24); } .posx .btn-wine:hover:not(:disabled){ background:var(--wine-soft); }
.posx .btn-gold{ flex:1; background:var(--gold); color:#241608; box-shadow:0 1px 0 rgba(255,255,255,.35) inset, 0 8px 18px rgba(150,110,40,.32); } .posx .btn-gold:hover:not(:disabled){ background:#C79A46; }
.posx .btn-outline{ background:var(--card); color:var(--wine); border-color:var(--rule); } .posx .btn-outline:hover:not(:disabled){ background:var(--card-2); border-color:var(--wine); }
.posx .btn.wide{ width:100%; }
.posx .spinner{ width:17px; height:17px; border-radius:50%; border:2.4px solid rgba(36,22,8,.28); border-top-color:#241608; animation:posxspin .7s linear infinite; }
.posx .btn-wine .spinner{ border-color:rgba(243,230,204,.3); border-top-color:#F3E6CC; }
@keyframes posxspin{ to{ transform:rotate(360deg); } }

/* success */
.posx .done{ padding:8px 4px; max-width:560px; margin:0 auto; }
.posx .donehero{ position:relative; overflow:hidden; border-radius:24px; background:var(--wine); color:#EAD8B8; box-shadow:var(--sh-wine); padding:26px 22px; text-align:center; }
.posx .donehero::before{ content:""; position:absolute; top:-40%; left:50%; transform:translateX(-50%); width:120%; height:130%; background:radial-gradient(circle at center, rgba(181,138,58,.34), rgba(181,138,58,0) 60%); }
.posx .donehero > *{ position:relative; z-index:1; }
.posx .donecheck{ width:64px; height:64px; border-radius:50%; margin:0 auto 16px; background:var(--gold); display:flex; align-items:center; justify-content:center; box-shadow:0 8px 20px rgba(150,110,40,.4); }
.posx .donecheck svg{ width:32px; height:32px; color:#241608; }
.posx .donek{ font-size:10px; letter-spacing:.16em; text-transform:uppercase; color:#C9A96A; font-weight:700; }
.posx .donetitle{ font-size:20px; font-weight:700; color:#FFF7E8; margin:8px 0 4px; letter-spacing:-.01em; }
.posx .doneno{ font-family:'JetBrains Mono',monospace; font-size:13px; color:#D9C6A6; }
.posx .donetot{ font-family:'JetBrains Mono',monospace; font-size:38px; font-weight:700; color:var(--gold); letter-spacing:-.02em; margin:16px 0 6px; line-height:1; } .posx .donetot .cur{ font-size:22px; }
.posx .donestate{ display:inline-flex; align-items:center; gap:8px; font-family:'JetBrains Mono',monospace; font-size:12.5px; font-weight:600; padding:7px 14px; border-radius:999px; }
.posx .donestate.due{ background:rgba(138,20,20,.26); color:#FFC9C9; } .posx .donestate.cr{ background:rgba(31,106,63,.26); color:#B7ECC9; } .posx .donestate.zero{ background:rgba(233,212,168,.14); color:#F3E6CC; }
.posx .doneacts{ display:grid; grid-template-columns:1fr 1fr; gap:11px; margin-top:18px; }
.posx .doneacts .btn.full3{ grid-column:1 / -1; }
.posx .donelinks{ display:flex; flex-direction:column; gap:2px; margin-top:16px; background:var(--card); border-radius:16px; box-shadow:var(--sh); overflow:hidden; }
.posx .donelink{ display:flex; align-items:center; gap:12px; padding:14px 16px; cursor:pointer; border-bottom:1px solid var(--rule-soft); text-align:left; border:0; background:transparent; width:100%; font-family:inherit; }
.posx .donelink:last-child{ border-bottom:0; } .posx .donelink:hover{ background:var(--card-2); }
.posx .donelink .dli{ width:36px; height:36px; border-radius:11px; flex:none; background:var(--gold-soft); color:var(--gold-deep); display:flex; align-items:center; justify-content:center; } .posx .donelink .dli svg{ width:17px; height:17px; }
.posx .donelink .dlt{ font-weight:600; font-size:13.5px; color:var(--ink); } .posx .donelink .dls{ font-size:11.5px; color:var(--ink-mute); margin-top:2px; }
.posx .donelink .dlx{ margin-left:auto; flex:none; color:var(--ink-mute); } .posx .donelink .dlx svg{ width:16px; height:16px; }
.posx .donetitle.mono{ font-family:'JetBrains Mono',monospace; font-size:18px; letter-spacing:0; }
.posx .donesec{ margin-top:18px; }
.posx .donelabel{ display:block; font-size:10px; letter-spacing:.14em; text-transform:uppercase; color:var(--ink-mute); font-weight:600; padding:0 4px 8px; }
.posx .donesec .donelinks{ margin-top:0; }
.posx .donelink .dlm{ flex:1; min-width:0; }
.posx .donelink .dlt, .posx .donelink .dls{ white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.posx .connrow{ display:flex; justify-content:space-between; gap:10px; padding:9px 12px; background:rgba(31,106,63,.08); border-radius:10px; margin-bottom:6px; font-size:12px; color:var(--green); font-weight:600; }
.posx .connrow .cv{ font-family:'JetBrains Mono',monospace; }

/* customer history card */
.posx .histcard{ padding:15px 16px; }
.posx .histtiles{ display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px; margin-top:10px; }
.posx .histtiles .ht{ text-align:center; background:var(--card-2); border:1px solid var(--rule-soft); border-radius:13px; padding:11px 6px; }
.posx .histtiles .ht svg{ width:16px; height:16px; color:var(--gold-deep); margin:0 auto 5px; display:block; }
.posx .histtiles .hv{ font-family:'JetBrains Mono',monospace; font-weight:700; font-size:14px; color:var(--ink); }
.posx .histtiles .hv.amber{ color:var(--gold-deep); }
.posx .histtiles .hl{ font-size:9.5px; letter-spacing:.06em; text-transform:uppercase; color:var(--ink-mute); margin-top:3px; font-weight:600; }
.posx .histrecent{ margin-top:11px; padding-top:11px; border-top:1px solid var(--rule-soft); }
.posx .histrecent .hrk{ font-size:9px; letter-spacing:.1em; text-transform:uppercase; color:var(--ink-mute); font-weight:600; }
.posx .histrecent .hrrow{ display:flex; justify-content:space-between; font-family:'JetBrains Mono',monospace; font-size:11px; color:var(--ink-soft); margin-top:4px; }
.posx .histrecent .hrv{ font-weight:600; color:var(--ink); }

/* scan add button + rail line */
.posx .scanadd{ border:0; background:var(--gold-soft); color:var(--gold-deep); font-weight:700; font-size:12px; padding:8px 14px; border-radius:10px; cursor:pointer; flex:none; font-family:inherit; display:flex; align-items:center; }
.posx .scanadd:hover{ background:var(--gold); color:#241608; }
.posx .rail .rline .lk{ font-size:11.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:60%; }
.posx .rail .rline{ padding:5px 0; }

/* ===== mobile responsiveness / snappiness ===== */
.posx button, .posx a, .posx input, .posx select, .posx textarea, .posx .stepseg, .posx .row, .posx .resrow, .posx .itemcard, .posx .donelink, .posx .checkrow, .posx .photoslot{ -webkit-tap-highlight-color:transparent; }
.posx button, .posx .stepseg, .posx .checkrow, .posx .photoslot, .posx .addchip, .posx .advchip{ touch-action:manipulation; }
/* off-screen item cards skip paint — big scroll win on long bills.
   Do NOT add .card here: content-visibility:auto implies contain:paint, which
   clips absolutely-positioned dropdowns (customer/stock search results) that
   overflow the card. Keeping it on .itemcard only preserves the perf win. */
.posx .itemcard{ content-visibility:auto; contain-intrinsic-size:auto 120px; }
/* step content fade — cheap, GPU */
@keyframes posxstep{ from{ opacity:0; transform:translateY(6px); } to{ opacity:1; transform:none; } }
/* fill-mode:backwards, NOT both — a filled transform keeps each card as a
   stacking context, which hid the customer/stock search dropdowns behind the
   next card. backwards lets the stack context drop once the 0.22s fade ends. */
.posx .stepcontent > *{ animation:posxstep .22s var(--ease) backwards; }
@media (prefers-reduced-motion:reduce){ .posx .stepcontent > *{ animation:none; } }

/* ===== after hours: same boutique world, warm near-black ===== */
html.dark .posx{
  --bg:#1A1310; --card:#241C18; --card-2:#2C221D; --sunk:#2E2320;
  --ink:#F3E6CC; --ink-soft:#C4A882; --ink-mute:#8A7060;
  --wine:#E8DCC8; --wine-soft:#D9C8AC; --gold:#C89B4B; --gold-deep:#C89B4B; --gold-soft:#3A2F1D;
  --rule:#3A2E26; --rule-soft:#2E2320; --red:#D97B6C; --green:#6FBF8F; --amber-bg:#3A2F1D;
  --sh:0 6px 20px rgba(0,0,0,.35); --sh-soft:0 4px 14px rgba(0,0,0,.25);
  --sh-lg:0 12px 34px rgba(0,0,0,.45); --sh-wine:0 14px 34px rgba(92,14,27,.5);
}
html.dark .posx .stepseg.active{ background:#7A1F2E; color:#F7EFDD; }
html.dark .posx .stepseg.active .n{ background:var(--gold); color:#241608; }
html.dark .posx .pillrow button.on{ background:#7A1F2E; color:#F7EFDD; }
html.dark .posx .pillrow.gold button.on{ background:var(--gold); color:#241608; }
html.dark .posx .dupbox{ background:#3A2F1D; border-color:#4A3D2A; }
html.dark .posx .resrow .rav{ color:#E9D9B4; border-color:rgba(200,155,75,.25); }
html.dark .posx .modechip{ color:#E8DCC8; }
html.dark .posx .modechip.ie1{ color:#C89B4B; background:#3A2F1D; }
html.dark .posx .stepseg.done{ color:#C89B4B; background:#3A2F1D; }
html.dark .posx .advchip{ color:#C89B4B; background:#3A2F1D; }
html.dark .posx .field > label .adm{ color:#C89B4B; background:#3A2F1D; }
html.dark .posx .linkbtn.solid{ background:#7A1F2E; color:#F7EFDD; }
html.dark .posx .ratestrip{ background:#430A14; }
html.dark .posx .rail{ background:linear-gradient(155deg,#6E1424 0%,#5C0E1B 46%,#430A14 100%); }
html.dark .posx .photoremove{ background:#7A1F2E; color:#F7EFDD; }
html.dark .posx .checkrow.on .checkbox{ background:#7A1F2E; border-color:#7A1F2E; color:#F7EFDD; }
html.dark .posx .itemcard .ith{ background:linear-gradient(150deg,#3A2F1D,#4A3D2A); color:#E9D9B4; }
`;

// ═══════════════════════════════════════════════════════════════════════════════
export default function POSNew() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const correctionRequested = searchParams.get('mode') === 'correction';
  const requestedResumeId = searchParams.get('resume');
  const quotationMode = searchParams.get('mode') === 'quotation';
  const [invoiceLoadState, setInvoiceLoadState] = useState(requestedResumeId || correctionRequested ? 'loading' : 'ready');
  const [resumeId, setResumeId] = useState(null);
  const [correctionInvoice, setCorrectionInvoice] = useState(null);
  const [correctionTaxMode, setCorrectionTaxMode] = useState('cgst_sgst');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [oldGoldExchange, setOldGoldExchange] = useState(null);
  const [step, setStep] = useState('customer');
  const [customer, setCustomer] = useState({ ...EMPTY_CUSTOMER });
  const [customerType, setCustomerType] = useState('individual');
  const [errors, setErrors] = useState({});
  const [items, setItems] = useState([]);
  const [bisMap, setBisMap] = useState({});          // HUID -> verification summary (POS badges)
  const [bisBusy, setBisBusy] = useState(false);
  const [bisPanelHuids, setBisPanelHuids] = useState(null); // codes shown in the detail panel
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState({ ...EMPTY_ITEM });
  const [editIdx, setEditIdx] = useState(null);
  const [barcode, setBarcode] = useState('');
  const barcodeRef = useRef(null);
  const [untaggedSearch, setUntaggedSearch] = useState('');
  const [untaggedResults, setUntaggedResults] = useState([]);
  const [untaggedSearching, setUntaggedSearching] = useState(false);
  const draftKeyRef = useRef(null);
  const finalizeKeyRef = useRef(null);
  const [payments, setPayments] = useState([{ mode: 'Cash', reference: '', amount: '' }]);
  const [discountMode, setDiscountMode] = useState('amount');
  const [discountAmt, setDiscountAmt] = useState('');
  const [discountPct, setDiscountPct] = useState('');
  const [advanceAmount, setAdvanceAmount] = useState('');
  const [udharAmount, setUdharAmount] = useState('');  // customer previous outstanding added to bill
  const [advanceMode, setAdvanceMode] = useState('Cash');
  const [advanceRef, setAdvanceRef] = useState('');
  const [advanceAvailable, setAdvanceAvailable] = useState(0);
  const [udharAvailable, setUdharAvailable] = useState(0);  // customer outstanding shown as a button to auto-fill
  const [paymentDueDate, setPaymentDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [finalInvoice, setFinalInvoice] = useState(null);
  const [reviewBusy, setReviewBusy] = useState('');
  const [showCashfree, setShowCashfree] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // In-app confirm for the BIS sold/melted warning. Native window.confirm is
  // unreliable in installed PWAs (iOS can suppress it); this sheet portals to
  // body like every other popup and stays warn-only.
  const [bisConfirm, setBisConfirm] = useState(null);
  const [weightChangePrompt, setWeightChangePrompt] = useState(null);
  const [connectQ, setConnectQ] = useState('');
  const [connectResults, setConnectResults] = useState([]);
  const [connectedBills, setConnectedBills] = useState([]);
  const [showConnect, setShowConnect] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);
  const [occasionChanges, setOccasionChanges] = useState({});
  const occasionCustomerId = useRef(null);
  const [customerDefaultGhat, setCustomerDefaultGhat] = useState({});
  const [pickerOpen, setPickerOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [scanMsg, setScanMsg] = useState(null);
  const [todayStat, setTodayStat] = useState(null);
  const [mini360, setMini360] = useState(null);
  const [otherComm, setOtherComm] = useState(false);
  const [pincodeLocs, setPincodeLocs] = useState([]);
  const [itemErrors, setItemErrors] = useState({});

  // customer search
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchCompleted, setSearchCompleted] = useState(false);
  const searchWrapRef = useRef(null);
  const searchTimer = useRef(null);
  const searchRequestRef = useRef(0);

  const { user, isLoading: authLoading } = useAuth();
  const { currentFirmId, isSecondFirmMode } = useSecondFirm();

  // Fetch today's gold rate on mount
  const [goldRates, setGoldRates] = useState(null);
  const activeGoldRates = useMemo(() => {
    if (!quotationMode || !goldRates) return goldRates;
    return {
      ...goldRates,
      rate_24k: roundQuotationRate(goldRates.rate_24k),
      rate_22k: roundQuotationRate(goldRates.rate_22k),
      rate_22k_gst: roundQuotationRate(goldRates.rate_22k_gst),
      rate_21k: roundQuotationRate(compute21KRate(goldRates.rate_24k)),
      rate_20k: roundQuotationRate(goldRates.rate_20k),
      rate_18k: roundQuotationRate(goldRates.rate_18k),
      rate_14k: roundQuotationRate(goldRates.rate_14k),
    };
  }, [goldRates, quotationMode]);
  useEffect(() => {
    get('/gold-rates/today?profile=billing').then(r => setGoldRates(r.data || r)).catch(() => {});
  }, []);

  // Today stat chip
  useEffect(() => {
    get('/billing/today-stats').then(r => setTodayStat(r.data || r)).catch(() => {});
  }, []);

  // Customer history and available advance. Applying it remains an explicit action.
  useEffect(() => {
    if (!selectedCustomerId) { setMini360(null); setAdvanceAvailable(0); setUdharAvailable(0); return; }
    let cancelled = false;
    get(`/billing/customer-mini360/${selectedCustomerId}`).then(r => {
      if (cancelled) return;
      const d = r.data || r;
      setMini360(d);
      setAdvanceAvailable(Math.max(0, Number(d.advance_balance) || 0));
      setUdharAvailable(Math.max(0, Number(d.udhar_balance) || 0));
    }).catch(() => { if (!cancelled) { setMini360(null); setAdvanceAvailable(0); setUdharAvailable(0); } });
    return () => { cancelled = true; };
  }, [selectedCustomerId]); // eslint-disable-line

  // Close search dropdown on outside click
  useEffect(() => {
    const h = e => { if (searchWrapRef.current && !searchWrapRef.current.contains(e.target)) setSearchOpen(false); };
    document.addEventListener('mousedown', h);
    return () => {
      document.removeEventListener('mousedown', h);
      clearTimeout(searchTimer.current);
      searchRequestRef.current += 1;
    };
  }, []);

  // Resume a draft/estimate, or load a finalized invoice in explicit correction mode.
  useEffect(() => {
    const rid = requestedResumeId;
    if (!rid) { setResumeId(null); setInvoiceLoadState('ready'); return; }
    if (authLoading) return;
    let cancelled = false;
    setInvoiceLoadState('loading');
    if (correctionRequested && user?.role !== 'admin') {
      setInvoiceLoadState('failed');
      toast.error('Only an admin can edit a finalized invoice');
      navigate('/invoices', { replace: true });
      return;
    }
    get(`/invoices/${rid}`).then(r => {
      if (cancelled) return;
      const inv = r.data || r;
      const isFinalizedCorrection = correctionRequested && inv.status === 'Finalized';
      if (inv.status === 'Finalized' && !isFinalizedCorrection) {
        toast.error('Use Edit Invoice from Invoice History to correct a finalized invoice');
        navigate('/invoices');
        return;
      }
      if (correctionRequested && !isFinalizedCorrection) {
        toast.error('Only finalized invoices can be opened in correction mode');
        navigate('/invoices');
        return;
      }
      const loadedTaxMode = inferInvoiceTaxMode(inv);
      setResumeId(inv.id);
      setCorrectionInvoice(isFinalizedCorrection ? {
        id: inv.id,
        invoice_number: inv.invoice_number,
        updated_at: inv.updated_at,
        created_at: inv.created_at,
      } : null);
      setCorrectionTaxMode(loadedTaxMode);
      setInvoiceDate((inv.created_at || '').slice(0, 10));
      setOldGoldExchange(inv.old_gold_exchange ? { ...inv.old_gold_exchange } : null);
      setSelectedCustomerId(inv.customer_id || null);
      occasionCustomerId.current = inv.customer_id || null;
      if (inv.customer_id) {
        get(`/customers/${inv.customer_id}`).then(response => {
          if (cancelled) return;
          const profile = response.data || response;
          setCustomer(current => ({ ...current, birthday: profile.birthday || '', anniversary: profile.anniversary || '' }));
        }).catch(() => toast.error('Could not load customer dates'));
      }
      const loadedCommunity = inv.customer_community || '';
      setOtherComm(!!loadedCommunity && !COMMUNITIES.includes(loadedCommunity));
      setCustomer({
        prefix: inv.customer_prefix || '', name: inv.customer_name || '',
        father_name: inv.customer_father_name || '', whatsapp: inv.customer_whatsapp || '',
        phone: inv.customer_phone || '', address: inv.customer_address || '',
        city: inv.customer_city || '', state: inv.customer_state || 'Gujarat',
        village: inv.customer_village || '', pincode: inv.customer_pincode || '',
        aadhar: inv.customer_aadhar || '', pan: inv.customer_pan || '',
        gstin: inv.customer_gstin || '', business_name: inv.customer_business_name || '',
        community: loadedCommunity,
        delivery_location: inv.delivery_location || 'Gujarat',
      });
      setCustomerType(inv.customer_gstin ? 'firm' : 'individual');
      setItems((inv.items || []).map(i => {
          const itemImages = normalizePosItemImages(i);
          const legacyAddonAmount = Number(i.addons_total || i.stone_charge) || 0;
          const loadedAddons = (i.addons || []).length
            ? i.addons
            : (legacyAddonAmount > 0 ? [{
                addon_type: 'Other', label: 'Additional charge', quantity: 1,
                weight: 0, rate: 0, amount: legacyAddonAmount,
              }] : []);
          const legacyMakingRate = i.making_charge_type === 'Fixed'
            && (!Number(i.making_charge_rate) && Number(i.making_charge_amount) > 0)
            ? i.making_charge_amount
            : i.making_charge_rate;
          return calcItem(normalizeInvoiceItemTracking({
            ...EMPTY_ITEM, ...i,
            addons: loadedAddons,
            item_images: itemImages,
            item_image: itemImages[0] || null,
            gross_weight: String(i.gross_weight || ''), less_weight: String(i.less_weight || ''),
            net_weight: String(i.net_weight || ''), metal_rate: String(i.metal_rate || ''),
            making_charge_type: i.making_charge_type || 'Fixed',
            making_charge_rate: String(legacyMakingRate ?? i.making_charge_amount ?? ''),
            ghat_type: i.ghat_type || ((Number(i.ghat_amount) || 0) > 0 ? 'amount' : null),
            ghat_value: i.ghat_value != null && Number(i.ghat_value) > 0
              ? String(i.ghat_value)
              : ((Number(i.ghat_amount) || 0) > 0 ? String(i.ghat_amount) : ''),
            other_charges: String(i.other_charges || ''),
          }), loadedTaxMode);
        }));
      const loadedDiscount = inferCorrectionDiscount(inv);
      if (loadedDiscount.mode === 'percent') {
        setDiscountMode('percent');
        setDiscountPct(String(loadedDiscount.value));
        setDiscountAmt('');
      } else {
        setDiscountMode('amount');
        setDiscountAmt(loadedDiscount.value ? String(loadedDiscount.value) : '');
        setDiscountPct('');
      }
      setPayments((inv.payments || []).length ? inv.payments.map(payment => ({
        ...payment,
        mode: payment.method || payment.mode || 'Cash',
        reference: payment.reference_number || payment.reference || '',
        amount: String(payment.amount || ''),
      })) : [{ mode: 'Cash', reference: '', amount: '' }]);
      setAdvanceAmount(inv.advance_amount ? String(inv.advance_amount) : '');
      setUdharAmount(inv.udhar_amount ? String(inv.udhar_amount) : '');
      setAdvanceMode(inv.advance_payment_method || 'Cash');
      setAdvanceRef(inv.advance_reference || '');
      setPaymentDueDate(inv.payment_due_date || '');
      setNotes(inv.notes || '');
      setStep('items');
      setInvoiceLoadState('ready');
      toast.success(isFinalizedCorrection
        ? `Editing finalized invoice ${inv.invoice_number}`
        : `Resuming ${inv.status} — add more items then save`);
    }).catch(() => {
      if (cancelled) return;
      setInvoiceLoadState('failed');
      toast.error(correctionRequested ? 'Could not open the finalized invoice for editing' : 'Could not load invoice to resume');
      if (correctionRequested) navigate('/invoices', { replace: true });
    });
    return () => { cancelled = true; };
  }, [authLoading, requestedResumeId, correctionRequested, user?.role, navigate]);

  // Auto-fill metal rate when purity changes (verbatim)
  useEffect(() => {
    if (!activeGoldRates || !editing.purity) return;
    const purityMap = { '24K': activeGoldRates.rate_24k, '22K': activeGoldRates.rate_22k, '21K': activeGoldRates.rate_21k || compute21KRate(activeGoldRates.rate_24k), '20K': activeGoldRates.rate_20k, '18K': activeGoldRates.rate_18k, '14K': activeGoldRates.rate_14k };
    const rate = purityMap[editing.purity];
    if (rate) setEditing(p => (p.rate_splits || []).length ? p : ({ ...p, metal_rate: String(rate) }));
  }, [editing.purity, activeGoldRates]); // eslint-disable-line

  // Auto-apply customer default ghat when purity changes on new items (verbatim)
  useEffect(() => {
    if (editIdx !== null) return;
    if (!editing.purity) return;
    const def = customerDefaultGhat[editing.purity];
    if (def) setEditing(p => ({ ...p, ghat_type: def.type, ghat_value: String(def.value) }));
    else setEditing(p => ({ ...p, ghat_type: null, ghat_value: '' }));
  }, [editing.purity, customerDefaultGhat]); // eslint-disable-line

  // Auto-draft (verbatim)
  const { clearDraft: clearLocalDraft } = useAutoDraft(
    'pos',
    user?.id,
    { customer, items, payments, discountMode, discountAmt, discountPct, advanceAmount, udharAmount, advanceMode, advanceRef, notes, step, selectedCustomerId, occasionChanges, editing, showForm },
    (saved) => {
      // An earlier Restore toast may outlive a navigation into a resumed invoice.
      if (requestedResumeId || correctionRequested) return;
      if (saved.customer) setCustomer(saved.customer);
      if (saved.items?.length) setItems(saved.items.map(normalizeInvoiceItemTracking));
      if (saved.payments?.length) setPayments(saved.payments);
      if (saved.discountMode) setDiscountMode(saved.discountMode);
      if (saved.discountAmt !== undefined) setDiscountAmt(saved.discountAmt);
      if (saved.discountPct !== undefined) setDiscountPct(saved.discountPct);
      if (saved.advanceAmount !== undefined) setAdvanceAmount(saved.advanceAmount);
      if (saved.udharAmount !== undefined) setUdharAmount(saved.udharAmount);
      if (saved.advanceMode) setAdvanceMode(saved.advanceMode);
      if (saved.advanceRef !== undefined) setAdvanceRef(saved.advanceRef);
      if (saved.notes !== undefined) setNotes(saved.notes);
      if (saved.step && saved.step !== 'done') setStep(saved.step);
      if (saved.selectedCustomerId) setSelectedCustomerId(saved.selectedCustomerId);
      if (saved.occasionChanges) setOccasionChanges(saved.occasionChanges);
      if (saved.editing) setEditing(normalizeInvoiceItemTracking(saved.editing));
      if (saved.showForm) setShowForm(true);
    },
    {
      enabled: step !== 'done' && !correctionRequested && !requestedResumeId,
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

  // A resumed invoice never owns the shared new-sale draft.
  const clearDraft = () => { if (!requestedResumeId) clearLocalDraft(); };

  // Net weight auto-calc (verbatim)
  useEffect(() => {
    const g = parseFloat(editing.gross_weight) || 0, l = parseFloat(editing.less_weight) || 0;
    const nw = Math.max(0, g - l).toFixed(3);
    if (nw !== editing.net_weight) setEditing(p => ({ ...p, net_weight: nw }));
  }, [editing.gross_weight, editing.less_weight]); // eslint-disable-line

  // Totals (verbatim)
  const subtotal = items.reduce((s, i) => s + (
    i.total_value - (i.cgst_amount || 0) - (i.sgst_amount || 0) - (i.igst_amount || 0)
  ), 0);
  // Place of Supply = where goods are delivered (shop pickup or parcel destination)
  const deliveryState = customer.delivery_location || customer.state || 'Gujarat';
  const buyerStateCode = (customer.gstin && customer.gstin.length >= 2)
    ? customer.gstin.substring(0, 2)
    : (Object.entries(GSTIN_STATE_MAP).find(([, name]) => name === deliveryState)?.[0] || SELLER_STATE_CODE);
  const derivedTaxMode = isSecondFirmMode ? 'none' : (buyerStateCode !== SELLER_STATE_CODE ? 'igst' : 'cgst_sgst');
  const taxMode = correctionInvoice ? correctionTaxMode : derivedTaxMode;
  const cgstT = items.reduce((s, i) => s + (i.cgst_amount || 0), 0);
  const sgstT = items.reduce((s, i) => s + (i.sgst_amount || 0), 0);
  const igstT = items.reduce((s, i) => s + (i.igst_amount || 0), 0);
  const isB2B = !!customer.gstin && GSTIN_REGEX.test(customer.gstin);
  const gross = items.reduce((s, i) => s + i.total_value, 0);
  const discount = discountMode === 'percent' ? ((parseFloat(discountPct) || 0) / 100) * gross : (parseFloat(discountAmt) || 0);
  const oldGoldExchangeValue = Math.max(0, parseFloat(oldGoldExchange?.exchange_value) || 0);
  const udhar = parseFloat(udharAmount) || 0;
  const afterDiscount = Math.max(0, gross - discount - oldGoldExchangeValue);
  const roundOff = Math.round(afterDiscount + udhar) - afterDiscount - udhar;
  const grandTotal = Math.round(afterDiscount + udhar);
  const advance = clampAdvanceAmount(advanceAmount, grandTotal);
  const netPayable = Math.max(0, grandTotal - advance);
  const totalPaid = payments.reduce((sum, payment) => sum + netInvoicePayment(payment), 0);
  const balanceDue = Math.max(0, netPayable - totalPaid);

  // Duplicate WhatsApp check (verbatim)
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

  // Re-classify tax on all items when buyer state changes (verbatim)
  useEffect(() => {
    if (!items.length) return;
    setItems(prev => prev.map(it => calcItem(it, taxMode)));
  }, [taxMode]); // eslint-disable-line

  // Validation (verbatim)
  const validate = () => {
    const e = {};
    if (customerType === 'firm') {
      if (!customer.business_name?.trim()) e.business_name = 'Business name required';
      if (!customer.gstin?.trim()) e.gstin = 'GSTIN required for firm billing';
    } else {
      if (!customer.name.trim()) e.name = 'Required';
    }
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

  // customer search
  const runSearch = useCallback(async (value) => {
    const v = value.trim();
    const requestId = ++searchRequestRef.current;
    if (v.length < 2) {
      setSearchResults([]); setSearchCompleted(false); setSearchOpen(false); setSearchLoading(false);
      return;
    }
    setSearchLoading(true);
    try {
      const r = await get(`/billing/customer-search?q=${encodeURIComponent(v)}`);
      if (requestId !== searchRequestRef.current) return;
      setSearchResults(r.data || r || []); setSearchCompleted(true); setSearchOpen(true);
    } catch {
      if (requestId !== searchRequestRef.current) return;
      setSearchResults([]); setSearchCompleted(false); setSearchOpen(false);
    } finally {
      if (requestId === searchRequestRef.current) setSearchLoading(false);
    }
  }, []);

  const selectCustomer = async c => {
    // Dates are profile metadata. A failed read must never stop the cashier from
    // billing this customer; fall back to whatever the search row already had.
    let profile = c;
    try {
      const response = await get(`/customers/${c.id}`);
      profile = response.data || response;
    } catch {
      toast.error('Could not load saved dates for this customer');
    }
    occasionCustomerId.current = c.id;
    setOccasionChanges({});
    setAdvanceAmount('');
    setUdharAmount('');
    setAdvanceMode('Cash');
    setAdvanceRef('');
    setAdvanceAvailable(0);
    setUdharAvailable(0);
    setMini360(null);
    setCustomer({
      prefix: c.prefix || '', name: c.name || '', father_name: c.father_name || '',
      whatsapp: c.contact || '', phone: '', address: c.address || '',
      city: c.city || '', state: c.state || 'Gujarat', village: c.village || '',
      pincode: c.pincode || '',
      aadhar: c.aadhar || '',
      pan: c.pan || '',
      gstin: c.gstin || '', business_name: c.business_name || '', community: c.community || '',
      birthday: profile.birthday || '', anniversary: profile.anniversary || '',
      delivery_location: 'Gujarat',
    });
    if (c.gstin) setCustomerType('firm'); else setCustomerType('individual');
    setSelectedCustomerId(c.id);
    setCustomerDefaultGhat(c.default_wastage || {});
    setErrors({});
    searchRequestRef.current += 1;
    setSearchQ(''); setSearchOpen(false); setSearchResults([]); setSearchCompleted(false); setSearchLoading(false);
    toast.success(`Loaded ${c.name}${Object.keys(c.default_wastage || {}).length ? ' · Ghat defaults loaded' : ''}`);
  };

  const walkIn = () => {
    occasionCustomerId.current = null;
    setOccasionChanges({});
    setAdvanceAmount('');
    setUdharAmount('');
    setAdvanceMode('Cash');
    setAdvanceRef('');
    setAdvanceAvailable(0);
    setUdharAvailable(0);
    setMini360(null);
    setCustomer({ ...EMPTY_CUSTOMER, name: 'Walk-in Customer' });
    setCustomerType('individual'); setSelectedCustomerId(null); setErrors({});
    setStep('items');
  };

  // pincode autofill — /billing/pincode/{pin} returns an ARRAY of post offices
  const onPincode = (val) => {
    const pin = val.replace(/\D/g, '').slice(0, 6);
    setCustomer(p => ({ ...p, pincode: pin }));
    if (pin.length === 6) {
      get(`/billing/pincode/${pin}`).then(r => {
        const locs = r.data || r;
        if (!Array.isArray(locs) || locs.length === 0) { setPincodeLocs([]); return; }
        setPincodeLocs(locs); // all post offices/villages for this pincode → picklist on the Village field
        const loc = locs[0];
        const city = loc.city || loc.district || '';
        // strip H.O/S.O/B.O/City suffixes so "Junagadh H.O" reads as the city, not a village
        const norm = s => (s || '').toLowerCase().replace(/\s*(h\.o|s\.o|b\.o|city|rural)\.?$/, '').trim();
        const village = (loc.village && norm(loc.village) !== norm(city) && norm(loc.village) !== norm(loc.district)) ? loc.village : '';
        setCustomer(p => ({ ...p, pincode: pin, city, village, state: loc.state || p.state || 'Gujarat' }));
        toast.success(`${locs.length} area${locs.length === 1 ? '' : 's'} · ${village || city}, ${loc.district || ''}`);
      }).catch(() => setPincodeLocs([]));
    }
  };
  // pick any village for the entered pincode (datalist)
  const onVillage = (v) => {
    const loc = pincodeLocs.find(l => l.village === v);
    setCustomer(p => ({ ...p, village: v, ...(loc ? { city: loc.city || loc.district || p.city, state: loc.state || p.state } : {}) }));
  };
  const onCity = (val) => {
    setCustomer(p => ({ ...p, city: val, village: getDistrictForCity(val) || p.village }));
  };
  const onGstin = (val) => {
    const g = val.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15);
    setCustomer(p => {
      const st = g.length >= 2 ? (GSTIN_STATE_MAP[g.substring(0, 2)] || p.state) : p.state;
      return { ...p, gstin: g, state: st };
    });
  };
  const changeCustomerType = (t) => {
    setCustomerType(t);
    if (t === 'individual') setCustomer(p => ({ ...p, gstin: '', business_name: '' }));
    setErrors({});
  };

  // ─── BIS verification (warn-only; never blocks billing on its own) ───
  const billHuids = useMemo(() => {
    if (isSecondFirmMode) return [];
    const codes = new Set();
    items.forEach(it => parseHuidCodes(it.huid).forEach(c => codes.add(c)));
    return [...codes];
  }, [items, isSecondFirmMode]);

  // Badge hydration: read stored summaries whenever the bill's codes change.
  useEffect(() => {
    const missing = billHuids.filter(c => !(c in bisMap));
    if (!missing.length) return undefined;
    let alive = true;
    (async () => {
      try {
        const res = await get(`/huid-entries/pos/verifications?huids=${encodeURIComponent(missing.join(','))}`);
        if (!alive) return;
        const found = (res.data || res).verifications || {};
        setBisMap(prev => ({ ...prev, ...found }));
      } catch { /* badges are advisory; stay silent */ }
    })();
    return () => { alive = false; };
    // bisMap intentionally excluded: hydrate only when the code list changes
  }, [billHuids]);

  const runBisCheck = useCallback(async (codes) => {
    const list = [...new Set((codes || []).map(c => String(c || '').trim().toUpperCase()).filter(c => /^[A-Z0-9]{6}$/.test(c)))];
    if (!list.length) { toast.error('Enter a 6-character HUID first'); return {}; }
    if (list.length > 10) { toast.error('Check up to 10 HUIDs at a time'); return {}; }
    setBisBusy(true);
    try {
      const res = await post('/huid-entries/pos/check', { huids: list }, { timeout: 90000 });
      const results = (res.data || res).results || {};
      setBisMap(prev => ({ ...prev, ...results }));
      const bad = Object.entries(results).filter(([, r]) => r.ok === false || !r.found || r.alert || (r.mismatches || []).length);
      if (bad.length) toast.warning(`BIS: ${bad.length} of ${list.length} code${list.length === 1 ? '' : 's'} ${bad.length === 1 ? 'needs' : 'need'} attention`);
      else toast.success(`BIS: all ${list.length} code${list.length === 1 ? '' : 's'} verified`);
      return results;
    } catch (err) {
      toast.error(err?.sanitizedMessage || err?.response?.data?.detail || 'BIS check failed');
      return {};
    } finally {
      setBisBusy(false);
    }
  }, []);

  const bisChipFor = useCallback((code) => {
    const v = bisMap[code];
    if (bisBusy) return <span className="bis-chip"><RefreshCw className="animate-spin" /> BIS…</span>;
    if (!v || v.ok === false) {
      return <button type="button" className="bis-chip" title={v?.error || 'Check this HUID against the BIS registry'} onClick={() => runBisCheck([code])}><ShieldCheck /> BIS?</button>;
    }
    if (!v.found) return <button type="button" className="bis-chip bad" title="BIS has no record of this HUID" onClick={() => { setBisPanelHuids([code]); }}><ShieldX /> Not in BIS</button>;
    if (v.alert) return <button type="button" className="bis-chip bad" title="BIS says this piece is already sold/melted" onClick={() => setBisPanelHuids([code])}><ShieldAlert /> BIS: {v.bis_status || 'Sold'}</button>;
    if ((v.mismatches || []).length) return <button type="button" className="bis-chip warn" title="Our details differ from BIS" onClick={() => setBisPanelHuids([code])}><ShieldAlert /> Mismatch ({v.mismatches.length})</button>;
    return <button type="button" className="bis-chip ok" title={`Verified against BIS${v.checked_at ? ` on ${String(v.checked_at).slice(0, 10)}` : ''}`} onClick={() => setBisPanelHuids([code])}><ShieldCheck /> BIS ✓</button>;
  }, [bisMap, bisBusy, runBisCheck]);

  // Barcode (verbatim behaviour)
  const [scanning, setScanning] = useState(false);
  const addTrackedStock = (stockItem, label) => {
    const stockFields = stockToPosFields(stockItem, String(stockItem.tag_number), activeGoldRates);
    const candidate = calcItem(normalizeInvoiceItemTracking({
      ...EMPTY_ITEM,
      ...stockFields,
      hsn: stockItem.hsn || computeHSN(stockFields.purity, stockFields.addons),
    }), taxMode);
    const issue = getTrackedStockIssue(candidate, items);
    if (issue) {
      setScanMsg({ ok: false, text: issue });
      toast.error(issue);
      return false;
    }
    setItems(previous => [...previous, candidate]);
    // Set hint: when this tag belongs to a stock set (e.g. half set + tops),
    // remind staff which partner tags are part of the combination.
    const partnerTags = (stockItem.set_member_tags || [])
      .map(Number)
      .filter(t => t && t !== Number(stockItem.tag_number));
    if (stockItem.set_group_id && partnerTags.length > 0) {
      const inBill = new Set([...items.map(x => String(x.barcode || x.item_id || '')), String(stockItem.tag_number)]);
      const missing = partnerTags.filter(t => !inBill.has(String(t)));
      const membersText = partnerTags.map(t => `#${t}`).join(' + ');
      if (missing.length === 0) {
        toast.success(`Full set on this bill: ${membersText}`, { duration: 6000 });
      } else {
        toast.message(`Part of set ${membersText}${stockItem.set_note ? ` (${stockItem.set_note})` : ''}. Not yet on bill: ${missing.map(t => `#${t}`).join(', ')}`, { duration: 8000 });
      }
    }
    setScanMsg({ ok: true, text: label });
    toast.success(label);
    return true;
  };

  useEffect(() => {
    const query = untaggedSearch.trim();
    if (query.length < 2) {
      setUntaggedResults([]);
      setUntaggedSearching(false);
      return undefined;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setUntaggedSearching(true);
      try {
        const response = await get('/stock/pos-search', { params: { q: query, limit: 12 }, signal: controller.signal });
        setUntaggedResults(response.data || response || []);
      } catch (error) {
        if (error?.name !== 'CanceledError' && error?.code !== 'ERR_CANCELED') setUntaggedResults([]);
      } finally {
        if (!controller.signal.aborted) setUntaggedSearching(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [untaggedSearch]);

  const scanBarcode = async e => {
    if (e) e.preventDefault();
    if (!barcode.trim() || scanning) return;
    setScanning(true); setScanMsg(null);
    try {
      const r = await get(`/stock/pos/${barcode.trim()}`); const s = r.data || r;
      addTrackedStock(s, `Stock tag #${barcode.trim()} added`);
    } catch (err) {
      if (err?.response?.status === 404) { setScanMsg({ ok: false, text: `Stock tag #${barcode.trim()} was not found` }); toast.error('Stock tag number not found'); }
      else {
        const detail = err?.response?.data?.detail || 'Could not use that stock tag';
        setScanMsg({ ok: false, text: detail }); toast.error(detail);
      }
    } finally { setScanning(false); setBarcode(''); barcodeRef.current?.focus(); }
  };

  // Addons (verbatim)
  const addAddon = t => {
    const c = ADDON_TYPES.find(a => a.type === t);
    setEditing(p => {
      const addons = [...p.addons, { ...EMPTY_ADDON, addon_type: t, label: t, quantity: c.hasQty ? 1 : 0, rate: c.defaultRate, amount: c.defaultRate || 0 }];
      return { ...p, addons, hsn: computeHSN(p.purity, addons) };
    });
    setMoreOpen(false);
  };
  const updateAddon = (i, f, v) => { setEditing(p => { const a = p.addons.map((x, j) => { if (j !== i) return x; const u = { ...x, [f]: v }; const c = ADDON_TYPES.find(t => t.type === u.addon_type); if (f !== 'amount' && c && parseFloat(u.rate) > 0) { if (c.hasQty) u.amount = (parseInt(u.quantity) || 1) * (parseFloat(u.rate) || 0); } return u; }); return { ...p, addons: a }; }); };
  const setHmProcessPercent = (i, value) => setEditing(current => {
    const base = calcItem({
      ...current,
      addons: (current.addons || []).filter(addon => addon.addon_type !== HM_STAMP_PROCESS_CARD),
    }, taxMode).total_value_before_tax;
    return calcItem({
      ...current,
      addons: current.addons.map((addon, index) => index === i
        ? { ...addon, percent: value, ...(value === '' ? {} : { amount: percentOfQuote(base, value) }) }
        : addon),
    }, taxMode);
  });
  const rmAddon = i => setEditing(p => { const addons = p.addons.filter((_, j) => j !== i); return { ...p, addons, hsn: computeHSN(p.purity, addons) }; });

  const onPurity = (v) => setEditing(p => ({ ...p, purity: v, hsn: computeHSN(v, p.addons) }));

  // Item image upload (verbatim)
  const uploadItemImage = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (normalizePosItemImages(editing).length >= 5) { toast.error('Maximum 5 item photos'); return; }
    const toastId = toast.loading('Compressing image...');
    // Compress first: phone cameras (S25 Ultra) shoot >10MB originals.
    const compressed = await compressImageFile(file);
    if (compressed.size > 10 * 1024 * 1024) { toast.error('Photo is still over 10 MB after compression. Please retake at a lower resolution.', { id: toastId }); return; }
    try {
      toast.loading('Uploading to cloud...', { id: toastId });
      const formData = new FormData();
      formData.append('file', new File([compressed], file.name, { type: compressed.type || file.type }));
      const res = await postFormData('/upload', formData);
      const data = res.data || res;
      setEditing(p => appendPosItemImage(p, data.url || data.filename));
      toast.success('Invoice photo uploaded', { id: toastId });
    } catch (err) { toast.error(err?.sanitizedMessage || err?.response?.data?.detail || 'Failed to upload photo', { id: toastId }); }
  };

  // Items (verbatim)
  const saveItem = () => {
    const c = calcItem(normalizeInvoiceItemTracking(editing), taxMode);
    const ie = {};
    if (!c.description.trim()) ie.description = 'Item name required';
    if (!c.gross_weight || parseFloat(c.gross_weight) <= 0) ie.gross_weight = 'Gross weight required';
    if (!c.metal_rate || parseFloat(c.metal_rate) <= 0) ie.metal_rate = 'Rate required';
    if (parseFloat(c.net_weight) <= 0) ie.net_weight = 'Net must be > 0';
    const rateError = splitRateError(c);
    if (rateError) ie.metal_rate = rateError;
    setItemErrors(ie);
    if (Object.keys(ie).length) { toast.error('Fix the highlighted item fields'); return; }
    // Existing cards may use the historical whole-quotation basis. Keep their
    // stored amounts unless the user explicitly edits the charge.
    const savedItem = editIdx === null ? recalculateHmProcessCharges([c], taxMode)[0] : c;
    const nextItems = editIdx !== null
      ? items.map((item, index) => index === editIdx ? savedItem : item)
      : [...items, savedItem];
    setItems(nextItems);
    if (editIdx !== null) {
      setEditing({ ...EMPTY_ITEM }); toast.success('Updated');
    } else {
      // carry purity / rate / making to the next line (fast multi-item bills)
      setEditing({ ...EMPTY_ITEM, purity: c.purity, metal_rate: c.metal_rate, making_charge_type: c.making_charge_type, making_charge_rate: c.making_charge_rate });
      toast.success('Added');
    }
    setEditIdx(null); setShowForm(false); setItemErrors({});
  };
  const editItem = useCallback((i) => { setEditing(normalizeInvoiceItemTracking(items[i])); setEditIdx(i); setShowForm(true); setItemErrors({}); }, [items]);
  const cloneItem = useCallback((i) => {
    const source = items[i];
    const sourceBarcode = String(source.barcode || source.quote_clone_source_barcode || '').trim();
    // A quotation clone is deliberately off-book: the same tag cannot be claimed twice on finalization.
    setEditing(normalizeInvoiceItemTracking({
      ...source,
      item_id: null,
      barcode: null,
      huid: null,
      is_unstock: true,
      quote_clone_source_barcode: sourceBarcode || null,
      rate_splits: [],
      gross_weight: String(source.net_weight || source.gross_weight || ''),
      less_weight: '0',
      net_weight: String(source.net_weight || ''),
    }));
    setEditIdx(null);
    setShowForm(true);
    setItemErrors({});
    toast.success('Quotation option copied. Edit any detail, including net weight.');
  }, [items]);
  const rmItem = useCallback((i) => setItems(p => p.filter((_, j) => j !== i)), []);
  const changeCloneNetWeight = value => setEditing(current => {
    const net = Math.max(0, parseFloat(value) || 0);
    const less = Math.max(0, parseFloat(current.less_weight) || 0);
    return {
      ...current,
      net_weight: value,
      gross_weight: value === '' ? '' : String(net + less),
      rate_splits: current.rate_splits?.length ? [] : current.rate_splits,
    };
  });

  // Payments (verbatim)
  const addPay = () => setPayments(p => [...p, { mode: 'Cash', reference: '', amount: '' }]);
  const rmPay = i => setPayments(p => p.filter((_, j) => j !== i));
  const setPay = (i, f, v) => setPayments(p => p.map((x, j) => j === i ? { ...x, [f]: v } : x));
  const fillPay = i => {
    const other = payments.reduce((sum, payment, index) => index === i ? sum : sum + netInvoicePayment(payment), 0);
    const refunded = Math.max(0, parseFloat(payments[i]?.refunded_amount) || 0);
    setPay(i, 'amount', (Math.max(0, netPayable - other) + refunded).toString());
  };

  const nn = v => Math.max(0, parseFloat(v) || 0);
  const buildItems = () => items.map(source => {
    const i = normalizeInvoiceItemTracking(source);
    return ({
      item_id: i.item_id, barcode: i.barcode,
      description: i.description, sub_description: i.sub_description, category: i.category || null,
      huid: isSecondFirmMode ? null : i.huid, huid_exempt: !!i.huid_exempt,
      quote_clone_source_barcode: i.quote_clone_source_barcode || null,
      qty: parseInt(i.qty) || 1, hsn: i.hsn, purity: i.purity,
      gross_weight: nn(i.gross_weight), less_weight: nn(i.less_weight), net_weight: nn(i.net_weight),
      metal_rate: nn(i.metal_rate), rate_splits: serializeRateSplits(i.rate_splits), metal_value: nn(i.metal_value),
      making_charge_code: i.making_charge_code || null,
      making_charge_type: i.making_charge_type, making_charge_rate: nn(i.making_charge_rate),
      making_charge_amount: nn(i.making_charge_amount),
      addons: (i.addons || []).map(a => ({
        addon_type: a.addon_type, label: a.label || null,
        quantity: Math.max(0, parseInt(a.quantity) || 0),
        weight: nn(a.weight), rate: nn(a.rate), amount: nn(a.amount), percent: a.percent === '' || a.percent == null ? null : nn(a.percent),
      })),
      addons_total: nn(i.addons_total), stone_charge: nn(i.addons_total), other_charges: nn(i.other_charges),
      ghat_type: i.ghat_type || null, ghat_value: nn(i.ghat_value), ghat_amount: nn(i.ghat_amount),
      cgst_amount: nn(i.cgst_amount), sgst_amount: nn(i.sgst_amount), igst_amount: nn(i.igst_amount),
      total_value_before_tax: nn(i.total_value - (i.cgst_amount || 0) - (i.sgst_amount || 0) - (i.igst_amount || 0)),
      is_unstock: i.is_unstock,
      item_image: normalizePosItemImages(i)[0] || null,
      item_images: normalizePosItemImages(i),
    });
  });

  const buildPayload = (withStatus) => {
    // Stable idempotency key per checkout/estimate session. Generated once on the first
    // draft attempt and reused on retries so network failures cannot create duplicates.
    if (!draftKeyRef.current) {
      draftKeyRef.current = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
    }
    return {
      customer_id: selectedCustomerId || null,
      customer_name: (customerType === 'firm' && customer.business_name) ? customer.business_name : customer.name,
      customer_prefix: customerType === 'firm' ? null : (customer.prefix || null),
      customer_birthday: customer.birthday || null, customer_anniversary: customer.anniversary || null,
      customer_father_name: customerType === 'firm' ? (customer.name && customer.name !== customer.business_name ? customer.name : null) : (customer.father_name || null),
      customer_whatsapp: customer.whatsapp || null, customer_phone: customer.phone || null,
      customer_address: customer.address || null, customer_city: customer.city || null,
      customer_state: customer.state || null, customer_village: customer.village || null,
      customer_pincode: customer.pincode || null, customer_aadhar: customer.aadhar || null,
      customer_pan: customer.pan ? customer.pan.toUpperCase() : null,
      customer_community: customer.community || null,
      delivery_location: customer.delivery_location || 'Gujarat',
      items: buildItems(),
      subtotal, discount_percent: discountMode === 'percent' ? parseFloat(discountPct) || 0 : null, discount_amount: discount,
      tax_details: isSecondFirmMode || taxMode === 'none'
        ? { cgst_percent: 0, cgst_amount: 0, sgst_percent: 0, sgst_amount: 0, igst_percent: 0, igst_amount: 0, total_tax: 0 }
        : taxMode === 'igst'
          ? { cgst_percent: 0, cgst_amount: 0, sgst_percent: 0, sgst_amount: 0, igst_percent: 3, igst_amount: igstT, total_tax: igstT }
          : { cgst_percent: 1.5, cgst_amount: cgstT, sgst_percent: 1.5, sgst_amount: sgstT, igst_percent: 0, igst_amount: 0, total_tax: cgstT + sgstT },
      customer_gstin: customer.gstin ? customer.gstin.toUpperCase() : null,
      customer_business_name: customer.business_name || null,
      is_b2b: isB2B,
      place_of_supply: GSTIN_STATE_MAP[buyerStateCode] || deliveryState,
      place_of_supply_code: buyerStateCode,
      grand_total: grandTotal, round_off: roundOff, advance_amount: advance, udhar_amount: udhar,
      advance_payment_method: advance > 0 ? advanceMode : null,
      advance_reference: advance > 0 && advanceRef.trim() ? advanceRef.trim() : null,
      payment_due_date: paymentDueDate || null,
      payments: payments.filter(p => parseFloat(p.amount) > 0).map(p => ({ method: p.mode, reference_number: p.reference || null, amount: parseFloat(p.amount) })),
      balance_due: balanceDue, notes: notes || null,
      firm_id: currentFirmId,
      idempotency_key: draftKeyRef.current,
      ...(withStatus ? { status: 'Draft' } : {}),
    };
  };

  const buildCorrectionPayload = () => ({
    expected_updated_at: correctionInvoice?.updated_at || null,
    customer_id: selectedCustomerId || null,
    customer_name: (customerType === 'firm' && customer.business_name) ? customer.business_name : customer.name,
    customer_prefix: customerType === 'firm' ? null : (customer.prefix || null),
    customer_birthday: customer.birthday || null,
    customer_anniversary: customer.anniversary || null,
    customer_father_name: customerType === 'firm'
      ? (customer.name && customer.name !== customer.business_name ? customer.name : null)
      : (customer.father_name || null),
    customer_whatsapp: customer.whatsapp || null,
    customer_phone: customer.phone || null,
    customer_address: customer.address || null,
    customer_city: customer.city || null,
    customer_state: customer.state || null,
    customer_village: customer.village || null,
    customer_pincode: customer.pincode || null,
    customer_aadhar: customer.aadhar || null,
    customer_pan: customer.pan ? customer.pan.toUpperCase() : null,
    customer_community: customer.community || null,
    delivery_location: customer.delivery_location || 'Gujarat',
    customer_gstin: customer.gstin ? customer.gstin.toUpperCase() : null,
    customer_business_name: customer.business_name || null,
    is_b2b: isB2B,
    place_of_supply: GSTIN_STATE_MAP[buyerStateCode] || deliveryState,
    place_of_supply_code: buyerStateCode,
    items: buildItems(),
    discount_percent: discountMode === 'percent' ? parseFloat(discountPct) || 0 : null,
    discount_amount: discountMode === 'amount' ? discount : 0,
    tax_mode: taxMode,
    old_gold_exchange: oldGoldExchange ? {
      gross_weight: nn(oldGoldExchange.gross_weight),
      net_weight: nn(oldGoldExchange.net_weight),
      purity_tested: oldGoldExchange.purity_tested || '',
      exchange_rate: nn(oldGoldExchange.exchange_rate),
      exchange_value: nn(oldGoldExchange.exchange_value),
      hallmark_verified: !!oldGoldExchange.hallmark_verified,
      notes: oldGoldExchange.notes || null,
    } : null,
    payments: payments.filter(p => parseFloat(p.amount) > 0).map(p => {
      const { mode, reference, ...storedPayment } = p;
      return {
        ...storedPayment,
        method: mode,
        reference_number: reference || null,
        amount: parseFloat(p.amount),
      };
    }),
    advance_amount: advance,
    udhar_amount: udhar,
    advance_payment_method: advance > 0 ? advanceMode : null,
    advance_reference: advance > 0 && advanceRef.trim() ? advanceRef.trim() : null,
    payment_due_date: paymentDueDate || null,
    notes: notes || null,
    created_at: resolveCorrectionCreatedAt(correctionInvoice?.created_at, invoiceDate),
  });

  const saveCustomerOccasions = async () => {
    const changes = occasionChanges;
    if (!Object.keys(changes).length) return selectedCustomerId;
    let id = occasionCustomerId.current || selectedCustomerId;
    if (id) {
      const response = await get(`/customers/${id}`);
      const profile = response.data || response;
      await put(`/customers/${id}`, { name: profile.name, ...changes });
    } else {
      const response = await post('/customers', {
        name: (customerType === 'firm' ? customer.business_name : customer.name).trim(),
        contact: customer.whatsapp || customer.phone || null,
        prefix: customer.prefix || null,
        father_name: customer.father_name || null,
        address: customer.address || null,
        village: customer.village || null,
        city: customer.city || null,
        state: customer.state || null,
        pincode: customer.pincode || null,
        aadhar: customer.aadhar || null,
        pan: customer.pan || null,
        gstin: customer.gstin || null,
        business_name: customer.business_name || null,
        community: customer.community || null,
        ...changes,
      });
      id = (response.data || response).id;
      occasionCustomerId.current = id;
      setSelectedCustomerId(id);
    }
    setOccasionChanges({});
    return id;
  };

  // Checkout
  const checkout = async () => {
    if (submitting) return;
    if (!items.length) { toast.error('No items'); return; }
    const stockIssue = findTrackedStockIssue(items);
    if (stockIssue) { toast.error(stockIssue); return; }
    if (!validate()) { toast.error('Fix customer'); goStep('customer'); return; }
    if (oldGoldExchangeValue > 0 && oldGoldExchangeValue > gross - discount + 0.005) {
      toast.error('Old-gold exchange cannot exceed the invoice value after discount');
      return;
    }
    if (totalPaid + advance > grandTotal + 0.005) {
      toast.error('Payments plus advance exceed the invoice total');
      return;
    }
    if (correctionInvoice && !window.confirm(
      `Update finalized invoice ${correctionInvoice.invoice_number}?\n\nThis saves a revision and updates stock, payments, discount, advance, and totals together.`
    )) return;
    // Warn-only BIS gate: alert on sold/melted codes, never hard-block.
    if (!isSecondFirmMode && !quotationMode && billHuids.length) {
      const alerts = billHuids.filter(c => bisMap[c]?.ok !== false && bisMap[c]?.found && bisMap[c]?.alert);
      const unchecked = billHuids.filter(c => !bisMap[c] || bisMap[c].ok === false);
      let warned = alerts;
      if (!warned.length && unchecked.length && unchecked.length <= 10) {
        const results = await runBisCheck(unchecked);
        warned = Object.entries(results).filter(([, r]) => r.ok !== false && r.found && r.alert).map(([c]) => c);
      }
      if (warned.length) {
        setBisConfirm({ codes: warned });
        return;
      }
    }
    setSubmitting(true);
    await finishInvoice();
  };

  // The actual invoice write, shared by checkout and the BIS warning's
  // "Bill anyway" path. Warn-only by design: BIS never blocks a bill.
  const finishInvoice = async () => {
    let invoiceId = resumeId;
    try {
      const customerId = await saveCustomerOccasions();
      if (correctionInvoice) {
        const response = await put(finalizedInvoiceCorrectionPath(correctionInvoice.id), { ...buildCorrectionPayload(), customer_id: customerId || null });
        const corrected = response.data || response;
        setCorrectionInvoice(current => ({ ...current, updated_at: corrected.updated_at }));
        setFinalInvoice(corrected);
        setStep('done');
        toast.success(`Invoice ${corrected.invoice_number} updated safely`);
        return;
      }
      const payload = buildPayload(true);
      payload.customer_id = customerId || null;
      if (resumeId) { await put(`/invoices/${resumeId}`, payload); }
      else { const dr = await post('/invoices/draft', payload); invoiceId = (dr.data || dr).id; }
      setResumeId(invoiceId);
      if (!finalizeKeyRef.current) {
        finalizeKeyRef.current = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
      }
      const fr = await apiClient.put(
        `/invoices/${invoiceId}/finalize?firm_id=${encodeURIComponent(getApiFirmId())}`,
        {},
        { headers: { 'Idempotency-Key': finalizeKeyRef.current } }
      );
      const f = fr.data || fr;
      draftKeyRef.current = null;
      finalizeKeyRef.current = null;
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
      // A tagged piece altered after weighing (hook removed, length changed,
      // pech removed) can never match the stock weight. The bill is already
      // saved, so staff can raise the reason-coded request from right here.
      if (invoiceId && /net weight does not match inventory/i.test(String(detail))) {
        draftKeyRef.current = null;
        finalizeKeyRef.current = null;
        setWeightChangePrompt({ invoiceId, detail: String(detail) });
        return;
      }
      toast.error(detail || 'Failed to create invoice');
    }
    finally { setSubmitting(false); }
  };

  // Save as Estimate (verbatim)
  const saveEstimate = async () => {
    if (submitting) return;
    if (correctionInvoice) {
      toast.error('A finalized invoice cannot be converted to an estimate from correction mode');
      return;
    }
    if (!items.length) { toast.error('No items'); return; }
    const stockIssue = findTrackedStockIssue(items);
    if (stockIssue) { toast.error(stockIssue); return; }
    if (!validate()) { toast.error('Fix customer'); goStep('customer'); return; }
    setSubmitting(true);
    try {
      const customerId = await saveCustomerOccasions();
      const payload = buildPayload(false);
      payload.customer_id = customerId || null;
      let invoiceId = resumeId;
      if (resumeId) { await put(`/invoices/${resumeId}`, payload); await put(`/invoices/${resumeId}/to-estimate`); }
      else { const dr = await post('/invoices/draft', payload); invoiceId = (dr.data || dr).id; setResumeId(invoiceId); await put(`/invoices/${invoiceId}/to-estimate`); }
      toast.success('Quotation saved — open Quotations to review or finalize');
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
    const base = `${API}/api/invoices/${finalInvoice.id}`;
    openPrintDocument(`${base}/html${q}`, {
      pdfUrl: `${base}/print.pdf${q}`,
      filename: `${(finalInvoice.invoice_number || 'invoice').replace(/\//g, '-')}.pdf`,
      title: `Invoice ${finalInvoice.invoice_number || ''}`,
    });
  };
  const openCert = i => {
    if (!finalInvoice?.id) return;
    const fid = getApiFirmId(), ftok = getApiFirmToken();
    const q = fid === 'IE1' ? `?firm_id=IE1&firm_token=${ftok}` : '';
    openPrintDocument(`${API}/api/invoices/${finalInvoice.id}/certificate/${i}${q}`);
  };
  const askReview = async (language) => {
    if (!finalInvoice?.id || reviewBusy) return;
    setReviewBusy(language);
    try {
      const r = await apiClient.post(`/invoices/${finalInvoice.id}/review-request`, { language });
      toast.success(`Review request sent — ${(r.data || r).campaign}`);
      setReviewBusy('');
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not send review request');
      setReviewBusy('');
    }
  };

  const shareWhatsApp = () => {
    const f = finalInvoice || {};
    const amt = fmtINR(f.grand_total != null ? f.grand_total : grandTotal);
    const txt = `${isSecondFirmMode ? 'Estimate' : 'Invoice'} ${f.invoice_number || ''}\nNavrang Jewellers\n${f.customer_name || customer.name}\nTotal: ₹${amt}`;
    if (navigator.share) { navigator.share({ title: 'Navrang Jewellers', text: txt }).catch(() => {}); }
    else { window.open(`https://wa.me/?text=${encodeURIComponent(txt)}`, '_blank'); }
  };
  const reset = () => { clearDraft(); occasionCustomerId.current = null; setOccasionChanges({}); draftKeyRef.current = null; finalizeKeyRef.current = null; setStep('customer'); setCustomer({ ...EMPTY_CUSTOMER }); setCustomerType('individual'); setErrors({}); setItems([]); setPayments([{ mode: 'Cash', reference: '', amount: '' }]); setDiscountAmt(''); setDiscountPct(''); setDiscountMode('amount'); setAdvanceAmount(''); setUdharAmount(''); setAdvanceMode('Cash'); setAdvanceRef(''); setAdvanceAvailable(0); setUdharAvailable(0); setPaymentDueDate(''); setFinalInvoice(null); setShowCashfree(false); setEditing({ ...EMPTY_ITEM }); setEditIdx(null); setShowForm(false); setItemErrors({}); setNotes(''); setConnectQ(''); setConnectResults([]); setConnectedBills([]); setShowConnect(false); setSelectedCustomerId(null); setResumeId(null); setCorrectionInvoice(null); setCorrectionTaxMode('cgst_sgst'); setInvoiceDate(''); setOldGoldExchange(null); };

  const searchConnect = async q => { if (q.length < 1) { setConnectResults([]); return; } try { const r = await get(`/invoices/search?q=${encodeURIComponent(q)}`); setConnectResults((r.data || r || []).filter(b => b.id !== finalInvoice?.id)); } catch { setConnectResults([]); } };
  const connectBill = async tid => { if (!finalInvoice?.id) return; try { await post(`/invoices/${finalInvoice.id}/connect/${tid}`); toast.success('Connected'); setConnectQ(''); setConnectResults([]); const r = await get(`/invoices/${finalInvoice.id}/connected`); setConnectedBills(r.data || r || []); } catch { toast.error('Failed'); } };

  // ─── derived render helpers ───
  const normalizedEditing = normalizeInvoiceItemTracking(editing);
  const editingCalc = calcItem(normalizedEditing, taxMode);
  const editingTax = editingCalc.cgst_amount + editingCalc.sgst_amount + editingCalc.igst_amount;
  const editingImages = normalizePosItemImages(editing);
  const goldChange = goldRates?.change_from_yesterday || 0;
  const goldUp = (goldRates?.trend || (goldChange >= 0 ? 'up' : 'down')) !== 'down';
  const docLabel = correctionInvoice
    ? `Editing ${correctionInvoice.invoice_number}`
    : (quotationMode ? 'Quotation' : (isSecondFirmMode ? 'Estimate' : 'Tax invoice'));
  const totalNet = items.reduce((s, i) => s + (parseFloat(i.net_weight) || 0), 0);
  const railBalance = netPayable - totalPaid;
  const railBalRounded = Math.round(railBalance);

  // Memoized item list — skips re-render while typing in the item editor
  const itemsListEl = useMemo(() => (
    items.length === 0 ? (
      <div className="card"><div className="empty">
        <div className="ring"><Diamond /></div>
        <div className="et">No items yet</div>
        <div className="es">Scan a tag or add an item manually above to start the bill.</div>
      </div></div>
    ) : items.map((it, i) => {
      const itemImage = normalizePosItemImages(it)[0];
      return (
      <div className="itemcard" key={i}>
        <button type="button" className="ith" onClick={() => itemImage && setPreviewImage(convertToApiUrl(itemImage))} aria-label={itemImage ? `Preview ${it.description || 'item'} photo` : 'No item photo'} disabled={!itemImage}>
          {itemImage ? <img src={convertToApiUrl(itemImage)} alt="" /> : <Diamond />}
        </button>
        <div className="iti">
          <div className="itn">{it.description}{it.qty > 1 && <span className="wtag"> ×{it.qty}</span>}</div>
          {it.sub_description && <div className="itsub">{it.sub_description}</div>}
          <div className="itmeta">
            <span className="ptag">{it.purity}</span>
            <span className="wtag">{parseFloat(it.net_weight || 0).toFixed(3)} g net</span>
            {it.quote_clone_source_barcode && <span className="obtag">Quote clone of #{it.quote_clone_source_barcode}</span>}
            {it.is_unstock && <span className="obtag">Off-book</span>}
            {!isSecondFirmMode && it.huid && <span className="wtag">HUID {it.huid}</span>}
            {!isSecondFirmMode && parseHuidCodes(it.huid).map(c => <span key={c}>{bisChipFor(c)}</span>)}
          </div>
        </div>
        <div className="itr">
          <div className="itt">₹{fmtINR(it.total_value)}</div>
          <div className="itacts">
            <button className="minibtn" onClick={() => editItem(i)}><Pencil /></button>
            {quotationMode && <button className="minibtn" onClick={() => cloneItem(i)} title="Clone as fully editable quotation option" aria-label="Clone as quotation option"><Copy /></button>}
            <button className="minibtn del" onClick={() => rmItem(i)}><Trash2 /></button>
          </div>
        </div>
      </div>
      );
    })
  ), [items, isSecondFirmMode, quotationMode, editItem, cloneItem, rmItem, bisChipFor]);

  // Memoized total rail — no dependency on `editing`, so item-editor typing never re-renders it
  const railEl = useMemo(() => (
    <div className="rail">
      <div className="rh">
        <span className="rt">{docLabel}</span>
        <span className="rc">{items.length === 0 ? 'Draft' : `${items.length} item${items.length === 1 ? '' : 's'}`}</span>
      </div>
      {items.length === 0 ? (
        <>
          <div className="grand"><span className="gk">Grand total</span><span className="gv"><span className="cur">₹</span>0</span></div>
          <div className="emptyrail">Add items and the bill builds up here — live.</div>
        </>
      ) : (
        <>
          {items.map((it, i) => (
            <div className="line rline" key={i}><span className="lk">{it.description}{it.qty > 1 ? ` ×${it.qty}` : ''}</span><span className="lv">₹{fmtINR(it.total_value)}</span></div>
          ))}
          <div className="divr" />
          <div className="line"><span className="lk">Subtotal <small>pre-tax</small></span><span className="lv">₹{fmtINR(subtotal)}</span></div>
          {!isSecondFirmMode && taxMode !== 'none' && (taxMode === 'igst' ? (
            <div className="line"><span className="lk">IGST 3% <small>inter-state</small></span><span className="lv">₹{fmtINR(igstT)}</span></div>
          ) : (
            <>
              <div className="line"><span className="lk">CGST 1.5%</span><span className="lv">₹{fmtINR(cgstT)}</span></div>
              <div className="line"><span className="lk">SGST 1.5%</span><span className="lv">₹{fmtINR(sgstT)}</span></div>
            </>
          ))}
          {discount > 0 && <div className="line"><span className="lk">Discount</span><span className="lv minus">−₹{fmtINR(discount)}</span></div>}
          {oldGoldExchangeValue > 0 && <div className="line"><span className="lk">Old-gold exchange</span><span className="lv minus">−₹{fmtINR(oldGoldExchangeValue)}</span></div>}
          {udhar > 0 && <div className="line"><span className="lk">Previous balance</span><span className="lv">+₹{fmtINR(udhar)}</span></div>}
          {Math.abs(roundOff) >= 0.005 && <div className="line"><span className="lk">Round-off</span><span className="lv">{roundOff >= 0 ? '+' : '−'}₹{Math.abs(roundOff).toFixed(2)}</span></div>}
          <div className="divr" />
          <div className="grand"><span className="gk">Grand total</span><span className="gv"><span className="cur">₹</span>{fmtINR(grandTotal)}</span></div>
          {advance > 0 && (
            <>
              <div className="line"><span className="lk">Advance paid</span><span className="lv minus">−₹{fmtINR(advance)}</span></div>
              <div className="netpay"><span className="nk">Net payable</span><span className="nv">₹{fmtINR(netPayable)}</span></div>
            </>
          )}
          {step === 'payment' && (railBalRounded > 0 ? (
            <div className="bal due"><span className="bk">Balance due</span><span className="bv">₹{fmtINR(Math.abs(railBalance))}</span></div>
          ) : railBalRounded < 0 ? (
            <div className="bal cr"><span className="bk">Advance CR</span><span className="bv">₹{fmtINR(Math.abs(railBalance))}</span></div>
          ) : totalPaid > 0 ? (
            <div className="bal zero"><span className="bk">Settled in full</span><span className="bv">₹0</span></div>
          ) : null)}
        </>
      )}
    </div>
  ), [items, subtotal, isSecondFirmMode, taxMode, igstT, cgstT, sgstT, discount, oldGoldExchangeValue, udhar, roundOff, grandTotal, advance, netPayable, totalPaid, railBalRounded, railBalance, step, docLabel]);

  if ((correctionRequested || requestedResumeId) && (invoiceLoadState !== 'ready' || (requestedResumeId && resumeId !== requestedResumeId))) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 text-sm font-semibold text-stone-600 dark:text-stone-300">
        {invoiceLoadState === 'failed' ? 'Could not open invoice.' : correctionRequested ? 'Opening finalized invoice...' : 'Opening quotation...'}
      </div>
    );
  }

  // ═══ DONE SCREEN ═══
  if (step === 'done') {
    const f = finalInvoice || {};
    const bal = (f.balance_due != null) ? f.balance_due : balanceDue;
    const balState = Math.round(bal) > 0 ? 'due' : (Math.round(bal) < 0 ? 'cr' : 'zero');
    return (
      <div className="posx">
        <style>{STYLES}</style>
        <header className="apphead">
          <button className="iconbtn press" onClick={correctionInvoice ? () => navigate('/invoices', { replace: true }) : reset} aria-label={correctionInvoice ? 'Back to invoices' : 'New bill'}><ArrowLeft /></button>
          <div className="htitle">
            <div className="h">{correctionInvoice ? 'Invoice updated' : 'Bill complete'}</div>
            <div className="m">
              <span className={`modechip${isSecondFirmMode ? ' ie1' : ''}`}>{currentFirmId || 'NJ'}</span>
              <span className="doc">{correctionInvoice ? 'Finalized invoice corrected' : (isSecondFirmMode ? 'Estimate saved' : 'Tax invoice generated')}</span>
            </div>
          </div>
        </header>
        <div className="body">
          <div className="stepcontent">
            <div className="done">
              <div className="donehero m-pop">
                <div className="donecheck"><CheckCircle /></div>
                <div className="donek">{correctionInvoice ? 'Finalized invoice updated' : (isSecondFirmMode ? 'Estimate saved' : 'Tax invoice generated')}</div>
                <div className="donetitle mono">{f.invoice_number || (isSecondFirmMode ? 'Estimate' : 'Invoice')}</div>
                <div className="doneno">{f.customer_name || customer.name} · {items.length} item{items.length === 1 ? '' : 's'} · {totalNet.toFixed(3)} g net</div>
                <div className="donetot"><span className="cur">₹</span>{fmtINR(f.grand_total != null ? f.grand_total : grandTotal)}</div>
                <div>
                  <span className={`donestate ${balState}`}>
                    {balState === 'due' ? `Balance due ₹${fmtINR(Math.abs(bal))}` : balState === 'cr' ? `Advance credit ₹${fmtINR(Math.abs(bal))}` : 'Settled in full'}
                  </span>
                </div>
                <div className="doneacts">
                  <button className="btn btn-gold" onClick={openPDF}><Printer />Print</button>
                  <button className="btn btn-outline" onClick={shareWhatsApp}><Share2 />Share</button>
                  {!isSecondFirmMode && finalInvoice?.id && (
                    <button className="btn btn-outline" disabled={!!reviewBusy} onClick={() => askReview('gujarati')}>
                      <CheckCircle />{reviewBusy === 'gujarati' ? 'Sending…' : 'Ask review'}
                    </button>
                  )}
                  {!isSecondFirmMode && finalInvoice?.id && (
                    <button className="btn btn-outline" disabled={!!reviewBusy} onClick={() => askReview('english')}>
                      <CheckCircle />{reviewBusy === 'english' ? 'Sending…' : 'Review · EN'}
                    </button>
                  )}
                  {CASHFREE_UI_ENABLED && !isSecondFirmMode && Number(bal) > 0.5 && <button className="btn btn-gold" onClick={() => setShowCashfree(true)}><Wallet />Collect online</button>}
                  <button className="btn btn-wine full3" onClick={correctionInvoice ? () => navigate('/invoices', { replace: true }) : reset}>
                    {correctionInvoice ? <><FileText />Back to invoices</> : <><Plus />New bill</>}
                  </button>
                </div>
              </div>
              <div className="donesec">
                <span className="donelabel">Documents</span>
                <div className="donelinks">
                  {items.map((it, i) => (
                    <button className="donelink" key={i} onClick={() => openCert(i)}>
                      <span className="dli"><FileText /></span>
                      <div className="dlm"><div className="dlt">Certificate · {it.description}</div><div className="dls">{it.purity} · {parseFloat(it.net_weight || 0).toFixed(3)} g net</div></div>
                      <span className="dlx"><ChevronDown style={{ transform: 'rotate(-90deg)' }} /></span>
                    </button>
                  ))}
                  <button className="donelink" onClick={() => setShowConnect(s => !s)}>
                    <span className="dli"><Link2 /></span>
                    <div className="dlm"><div className="dlt">Connect another bill</div><div className="dls">Club with an existing invoice for {(customer.name || 'this customer').split(' ')[0]}</div></div>
                    <span className="dlx"><ChevronDown style={{ transform: 'rotate(-90deg)' }} /></span>
                  </button>
                  <button className="donelink" onClick={() => navigate('/invoices')}>
                    <span className="dli"><FileText /></span>
                    <div className="dlm"><div className="dlt">All invoices</div><div className="dls">See today's bills and history</div></div>
                    <span className="dlx"><ChevronDown style={{ transform: 'rotate(-90deg)' }} /></span>
                  </button>
                  <button className="donelink" onClick={() => navigate('/')}>
                    <span className="dli"><Home /></span>
                    <div className="dlm"><div className="dlt">Dashboard</div><div className="dls">Back to the counter home</div></div>
                    <span className="dlx"><ChevronDown style={{ transform: 'rotate(-90deg)' }} /></span>
                  </button>
                </div>
              </div>
              {showConnect && (
                <div className="card" style={{ marginTop: 12 }}>
                  <div className="searchwrap">
                    <div className="searchbox">
                      <Search />
                      <input value={connectQ} onChange={e => { setConnectQ(e.target.value); searchConnect(e.target.value); }} placeholder="Search invoice number or name" />
                    </div>
                    {connectResults.length > 0 && (
                      <div className="results">
                        {connectResults.map(b => (
                          <div key={b.id} className="resrow" onClick={() => connectBill(b.id)}>
                            <div className="rav">{initial(b.customer_name)}</div>
                            <div><div className="rn">{b.customer_name}</div><div className="rm">{b.invoice_number}</div></div>
                            <div className="radv">₹{fmtINR(b.grand_total)}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  {connectedBills.length > 0 && (
                    <div style={{ marginTop: 10 }}>
                      {connectedBills.map(b => (
                        <div className="connrow" key={b.id}><span>{b.invoice_number} · {b.customer_name}</span><span className="cv">₹{fmtINR(b.grand_total)}</span></div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        {showCashfree && finalInvoice && (
          <CashfreeCollectionSheet
            invoice={finalInvoice}
            onClose={() => setShowCashfree(false)}
            onUpdated={async () => {
              try {
                const response = await get(`/invoices/${finalInvoice.id}`);
                setFinalInvoice(response.data || response);
              } catch { /* invoice list remains the recovery path */ }
            }}
            admin={user?.role === 'admin'}
          />
        )}
      </div>
    );
  }

  // ═══ MAIN (steps) ═══
  const stepMeta = [
    { key: 'customer', n: 1, t: 'Customer' },
    { key: 'items', n: 2, t: 'Items' },
    { key: 'payment', n: 3, t: 'Payment' },
  ];
  const stepIdx = stepMeta.findIndex(s => s.key === step);

  return (
    <div className="posx">
      <style>{STYLES}</style>

      <header className="apphead">
        <button className="iconbtn press" onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft /></button>
        <div className="htitle">
          <div className="h">{correctionInvoice ? `Edit ${correctionInvoice.invoice_number}` : quotationMode ? 'New quotation' : 'New bill'}</div>
          <div className="m">
            <span className={`modechip${isSecondFirmMode ? ' ie1' : ''}`}>{currentFirmId || 'NJ'}</span>
            <span className="doc">{docLabel}</span>
          </div>
        </div>
        <div className="spacer" />
        {todayStat && (
          <div className="statchip">
            <span className="k">Today</span>
            <span className="v"><b>{todayStat.today_count ?? 0}</b> bills · ₹{fmtINR(todayStat.today_amount || 0)}</span>
          </div>
        )}
      </header>

      <div className="steps">
        {stepMeta.map((s, i) => (
          <div key={s.key}
            className={`stepseg${step === s.key ? ' active' : i < stepIdx ? ' done' : ''}`}
            onClick={() => { if (i < stepIdx) setStep(s.key); else if (i > stepIdx) goStep(s.key); }}>
            <span className="n">{i < stepIdx ? <Check /> : s.n}</span>
            <span className="t">{s.t}</span>
          </div>
        ))}
      </div>

      <div className="body">
        <div className="stepcontent">

          {/* ───────── STEP 1 · CUSTOMER ───────── */}
          {step === 'customer' && (
            <>
              <div className="card">
                <div className="searchwrap" ref={searchWrapRef}>
                  <div className="searchbox">
                    <Search />
                    <input value={searchQ}
                      onChange={e => {
                        const value = e.target.value;
                        searchRequestRef.current += 1;
                        setSearchQ(value); setSearchOpen(false); setSearchCompleted(false); setSearchLoading(false);
                        clearTimeout(searchTimer.current);
                        searchTimer.current = setTimeout(() => runSearch(value), 300);
                      }}
                      onFocus={() => searchCompleted && setSearchOpen(true)}
                      aria-label="Search existing customers"
                      placeholder="Find existing customer by name or phone" />
                    {searchLoading && <Loader2 className="animate-spin" style={{ width: 16, height: 16 }} />}
                  </div>
                  {searchLoading && searchQ.trim().length >= 2 && searchResults.length === 0 && (
                    <div className="results" aria-label="Searching customers">
                      <div className="resultshead"><b>Searching customers</b><span>Please wait</span></div>
                      <div className="resultsbody">
                        {[0, 1, 2].map(i => (
                          <div className="resrow" key={i}>
                            <div className="sk av" style={{ width: 42, height: 42 }} />
                            <div style={{ flex: 1 }}><div className="sk l1" /><div className="sk l2" /></div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {searchOpen && searchCompleted && (
                    <div className="results">
                      <div className="resultshead">
                        <b>{searchResults.length > 0 ? 'Select a customer' : 'Customer search'}</b>
                        <span>{searchResults.length + (searchResults.length === 1 ? ' result' : ' results')}</span>
                      </div>
                      <div className="resultsbody">
                        {searchResults.length > 0 ? searchResults.map(c => (
                          <button type="button" key={c.id} className="resrow" onClick={() => selectCustomer(c)}>
                            <span className="rav">{initial(c.name)}</span>
                            <span className="rbody">
                              <span className="rn">{[c.prefix, c.name].filter(Boolean).join(' ')}</span>
                              <span className="rcontact">
                                <span className="rphone">{c.contact || 'No phone'}</span>
                                {(c.city || c.community) && <span className="rlocation">{[c.city, c.community].filter(Boolean).join(' · ')}</span>}
                              </span>
                            </span>
                            <ChevronRight className="rnext" aria-hidden="true" />
                          </button>
                        )) : (
                          <div className="resultempty">
                            <span className="remptyicon"><Search aria-hidden="true" /></span>
                            <b>No existing customer found</b>
                            <span>Continue with the new customer details below.</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                <div className="walk">
                  <div className="wt"><b>Walk-in customer?</b> Just a name, no ID needed.</div>
                  <button onClick={walkIn}>Quick walk-in</button>
                </div>
              </div>

              {mini360?.found && (
                <div className="card histcard">
                  <span className="lbl gold">Customer history</span>
                  <div className="histtiles">
                    <div className="ht"><ShoppingBag /><div className="hv">{mini360.purchase_count || 0}</div><div className="hl">Purchases</div></div>
                    <div className="ht"><TrendingUp /><div className="hv">₹{fmtINR(mini360.total_purchases)}</div><div className="hl">Lifetime</div></div>
                    <div className="ht"><Wallet /><div className={`hv${mini360.advance_balance > 0 ? ' amber' : ''}`}>₹{fmtINR(mini360.advance_balance)}</div><div className="hl">Advance</div></div>
                  </div>
                  {mini360.recent_invoices?.length > 0 && (
                    <div className="histrecent">
                      <span className="hrk">Recent</span>
                      {mini360.recent_invoices.map((inv, i) => (
                        <div className="hrrow" key={i}><span>{inv.invoice_number} · {inv.items_count} items</span><span className="hrv">₹{fmtINR(inv.grand_total)}</span></div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="card">
                <div className="sec-h">
                  <h3>Customer details</h3>
                  <div className="pillrow sm">
                    <button className={customerType === 'individual' ? 'on' : ''} onClick={() => changeCustomerType('individual')}>Individual</button>
                    <button className={customerType === 'firm' ? 'on' : ''} onClick={() => changeCustomerType('firm')}>Firm · GST</button>
                  </div>
                </div>

                {dupCustomer && (
                  <div className="dupbox">
                    <Info />
                    <div>
                      <div className="dt">This WhatsApp already belongs to <b>{dupCustomer.name}</b>{dupCustomer.city ? ` · ${dupCustomer.city}` : ''}. Use the existing customer?</div>
                      <div className="da">
                        <button className="linkbtn solid" onClick={() => selectCustomer(dupCustomer)}>Use {(dupCustomer.name || '').split(' ')[0]}</button>
                        <button className="linkbtn" onClick={() => setDupCustomer(null)}>Keep new</button>
                      </div>
                    </div>
                  </div>
                )}

                {customerType === 'firm' && (
                  <>
                    <div className={`field${errors.business_name ? ' err' : ''}`}>
                      <label>Business / legal name <span className="req">*</span></label>
                      <input value={customer.business_name} onChange={e => setCustomer(p => ({ ...p, business_name: e.target.value }))} placeholder="Registered firm name" />
                      {errors.business_name && <div className="ferr"><AlertTriangle />{errors.business_name}</div>}
                    </div>
                    <div className={`field${errors.gstin ? ' err' : ''}`}>
                      <label>GSTIN</label>
                      <input className="mono" value={customer.gstin} maxLength={15} onChange={e => onGstin(e.target.value)} placeholder="15-character GSTIN" />
                      <div>
                        <span className={`gstbadge${taxMode === 'igst' ? ' inter' : ''}`}>
                          {taxMode === 'igst' ? 'IGST 3%' : 'CGST + SGST 3%'} · {GSTIN_STATE_MAP[buyerStateCode] || deliveryState}
                        </span>
                      </div>
                      {errors.gstin && <div className="ferr"><AlertTriangle />{errors.gstin}</div>}
                    </div>
                    {taxMode === 'igst' && (
                      <div className="banner amber"><AlertTriangle /><div><b>Inter-state sale.</b> Delivering to {GSTIN_STATE_MAP[buyerStateCode] || deliveryState}. IGST 3% applies instead of CGST + SGST.</div></div>
                    )}
                  </>
                )}

                {customerType !== 'firm' && (
                  <>
                    <div className={`field${errors.name ? ' err' : ''}`}>
                      <label>Name <span className="req">*</span></label>
                      <div className="prefsel">
                        <select value={customer.prefix} onChange={e => setCustomer(p => ({ ...p, prefix: e.target.value }))}>
                          <option value="">Title</option>
                          {PREFIXES.map(x => <option key={x} value={x}>{x}</option>)}
                        </select>
                        <input value={customer.name} onChange={e => setCustomer(p => ({ ...p, name: e.target.value }))} placeholder="Customer name" />
                      </div>
                      {errors.name && <div className="ferr"><AlertTriangle />Customer name is required</div>}
                    </div>
                    <div className="grid2">
                      <div className="field"><label>Father's name</label><input value={customer.father_name} onChange={e => setCustomer(p => ({ ...p, father_name: e.target.value }))} placeholder="Father / husband" /></div>
                      <div className="field"><label>Community</label>
                        <select value={otherComm ? 'Other' : customer.community}
                          onChange={e => { const v = e.target.value; if (v === 'Other') { setOtherComm(true); setCustomer(p => ({ ...p, community: '' })); } else { setOtherComm(false); setCustomer(p => ({ ...p, community: v })); } }}>
                          <option value="">Select</option>
                          {COMMUNITIES.map(x => <option key={x} value={x}>{x}</option>)}
                        </select>
                        {otherComm && <input style={{ marginTop: 8 }} value={customer.community} onChange={e => setCustomer(p => ({ ...p, community: e.target.value }))} placeholder="Type community" />}
                      </div>
                    </div>
                  </>
                )}

                <div className="grid2">
                  <div className="field"><label htmlFor="pos-birthday">Birthday</label><input id="pos-birthday" type="date" value={customer.birthday || ''} onChange={e => { const value = e.target.value; setCustomer(p => ({ ...p, birthday: value })); setOccasionChanges(p => ({ ...p, birthday: value || null })); }} /></div>
                  <div className="field"><label htmlFor="pos-anniversary">Anniversary</label><input id="pos-anniversary" type="date" value={customer.anniversary || ''} onChange={e => { const value = e.target.value; setCustomer(p => ({ ...p, anniversary: value })); setOccasionChanges(p => ({ ...p, anniversary: value || null })); }} /></div>
                </div>
                <div className="grid2">
                  <div className={`field${errors.whatsapp ? ' err' : ''}`}>
                    <label>WhatsApp</label>
                    <input className="mono" type="tel" inputMode="numeric" maxLength={10} value={customer.whatsapp} onChange={e => setCustomer(p => ({ ...p, whatsapp: e.target.value.replace(/\D/g, '').slice(0, 10) }))} placeholder="10-digit number" />
                    {errors.whatsapp && <div className="ferr"><AlertTriangle />Enter a valid 10-digit number</div>}
                  </div>
                  <div className={`field${errors.phone ? ' err' : ''}`}>
                    <label>Other phone</label>
                    <input className="mono" type="tel" value={customer.phone} onChange={e => setCustomer(p => ({ ...p, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))} placeholder="Landline / alt" />
                    {errors.phone && <div className="ferr"><AlertTriangle />{errors.phone}</div>}
                  </div>
                </div>

                <div className="field"><label>Address</label><input value={customer.address} onChange={e => setCustomer(p => ({ ...p, address: e.target.value }))} placeholder="House / street" /></div>
                <div className="grid2">
                  <div className="field"><label>Village / town{pincodeLocs.length > 1 ? <span className="fhint" style={{ marginLeft: 6 }}>· {pincodeLocs.length} areas</span> : null}</label>
                    <input list="posx-villages" value={customer.village} onChange={e => onVillage(e.target.value)} placeholder="Area" />
                    {pincodeLocs.length > 0 && <datalist id="posx-villages">{[...new Set(pincodeLocs.map(l => l.village).filter(Boolean))].map(v => <option key={v} value={v} />)}</datalist>}
                  </div>
                  <div className={`field${errors.pincode ? ' err' : ''}`}>
                    <label>Pincode</label>
                    <input className="mono" type="tel" inputMode="numeric" maxLength={6} value={customer.pincode} onChange={e => onPincode(e.target.value)} placeholder="6 digits" />
                    {errors.pincode ? <div className="ferr"><AlertTriangle />6 digits</div> : <div className="fhint">City auto-fills on the 6th digit</div>}
                  </div>
                </div>
                <div className="grid2">
                  <div className="field"><label>City</label>
                    <input list="posx-cities" value={customer.city} onChange={e => onCity(e.target.value)} placeholder="City" />
                    <datalist id="posx-cities">{ALL_CITIES.slice(0, 400).map(c => <option key={c} value={c} />)}</datalist>
                  </div>
                  <div className="field"><label>State</label>
                    <select value={customer.state} onChange={e => setCustomer(p => ({ ...p, state: e.target.value }))}>
                      {STATES.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                </div>

                {/* Delivery Location — Place of Supply for GST */}
                <div className="field">
                  <label>Delivery Location (Place of Supply)</label>
                  <select
                    value={customer.delivery_location || 'Gujarat'}
                    onChange={e => setCustomer(p => ({ ...p, delivery_location: e.target.value }))}
                    style={{ fontWeight: 600 }}
                  >
                    <option value="Gujarat">🏪 Shop Pickup (Gujarat) → CGST + SGST</option>
                    {STATES.filter(s => s !== 'Gujarat').map(s => (
                      <option key={s} value={s}>📦 Parcel to {s} → IGST</option>
                    ))}
                  </select>
                  <div className="fhint">
                    <Info style={{ width: 14, height: 14 }} />
                    GST depends on where goods are delivered, not customer's address. Shop pickup = Gujarat = CGST+SGST. Parcel to other state = IGST.
                  </div>
                </div>

                {/* KYC — Aadhaar/PAN available to all roles (staff make bills too) */}
                {customerType !== 'firm' && (
                  <div className="grid2">
                    <div className={`field${errors.aadhar ? ' err' : ''}`}>
                      <label>Aadhaar</label>
                      <input className="mono" maxLength={14} value={customer.aadhar} onChange={e => setCustomer(p => ({ ...p, aadhar: e.target.value }))} placeholder="12-digit" />
                      {errors.aadhar && <div className="ferr"><AlertTriangle />{errors.aadhar}</div>}
                    </div>
                    <div className={`field${errors.pan ? ' err' : ''}`}>
                      <label>PAN</label>
                      <input className="mono" maxLength={10} value={customer.pan} onChange={e => setCustomer(p => ({ ...p, pan: e.target.value.toUpperCase() }))} placeholder="ABCDE1234F" />
                      {errors.pan && <div className="ferr"><AlertTriangle />{errors.pan}</div>}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* ───────── STEP 2 · ITEMS ───────── */}
          {step === 'items' && (
            <>
              <div className="ratestrip">
                <div className="ru"><div className="rk">24K · 999</div><div className="rv">₹{fmtINR(activeGoldRates?.rate_24k || 0)}<small>/g</small></div></div>
                <div className="rsep" />
                <div className="ru"><div className="rk">22K · 916</div><div className="rv">₹{fmtINR(activeGoldRates?.rate_22k || 0)}<small>/g</small>{goldChange !== 0 && <span className={`rd ${goldUp ? 'up' : 'down'}`}>{goldUp ? '▲' : '▼'}{fmtINR(Math.abs(goldChange))}</span>}</div></div>
                <div className="rsep" />
                <div className="ru"><div className="rk">18K · 750</div><div className="rv">₹{fmtINR(activeGoldRates?.rate_18k || 0)}<small>/g</small></div></div>
                <div className="rlock">{goldRates?.last_updated ? `Locked ${new Date(goldRates.last_updated).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : 'Rate not set'}<br /><b>{goldRates?.market_name || 'Junagadh'}</b></div>
              </div>

              <form onSubmit={scanBarcode}>
                <div className={`scanbox${scanMsg && !scanMsg.ok ? ' err' : ''}`}>
                  <ScanLine />
                  <input ref={barcodeRef} value={barcode} onChange={e => setBarcode(e.target.value)} inputMode="numeric" placeholder="Scan or enter stock tag number · e.g. 14027" aria-label="Stock tag number" />
                  <button type="submit" className="scanadd" disabled={scanning}>{scanning ? <span className="spinner" style={{ borderTopColor: 'var(--gold-deep)' }} /> : 'Add'}</button>
                </div>
              </form>
              {scanMsg && <div className="ferr" style={{ margin: '-6px 2px 12px', color: scanMsg.ok ? 'var(--green)' : 'var(--red)' }}>{scanMsg.ok ? <CheckCircle style={{ width: 14, height: 14 }} /> : <AlertTriangle />}{scanMsg.text}</div>}
              <div className="untagged-search">
                <div className="usinput"><Search /><input value={untaggedSearch} onChange={event => setUntaggedSearch(event.target.value)} placeholder="Search untagged stock by item, supplier, batch, tag or exact weight" aria-label="Search untagged stock" />{untaggedSearching && <Loader2 className="spinner" />}</div>
                {untaggedSearch.trim().length >= 2 && (untaggedResults.length > 0 || !untaggedSearching) && (
                  <div className="untagged-results">
                    {untaggedResults.length ? untaggedResults.map(stockItem => {
                      const image = stockItem.thumbnail_url || stockItem.image_urls?.[0];
                      return <button key={stockItem.id || stockItem.tag_number} type="button" className="untagged-item" onClick={() => {
                        if (addTrackedStock(stockItem, `Untagged stock #${stockItem.tag_number} added`)) {
                          setUntaggedSearch('');
                          setUntaggedResults([]);
                        }
                      }}>
                        {image ? <img src={convertToApiUrl(image)} alt="" /> : <span className="usph"><Diamond /></span>}
                        <span><span className="usname">{stockItem.item_name}</span><span className="usmeta">#{stockItem.tag_number} · {stockItem.supplier_name || 'No supplier'} · {stockItem.batch_id || stockItem.supplier_batch || 'No batch'}</span></span>
                        <span className="uswt">{Number(stockItem.gross_weight_grams || 0).toFixed(3)}g</span>
                      </button>;
                    }) : <div className="usmeta" style={{ padding: 12 }}>No POS-ready untagged stock matched.</div>}
                  </div>
                )}
              </div>

              {/* item editor */}
              <div className="card">
                <div className="sec-h"><h3>{editIdx !== null ? 'Edit item' : 'Add item'}</h3><span className="hint">HSN auto · rate from live gold</span></div>
                <div className={`field${itemErrors.description ? ' err' : ''}`}><label>Item name <span className="req">*</span></label><input value={editing.description} onChange={e => setEditing(p => ({ ...p, description: e.target.value }))} placeholder="e.g. Rajwadi bridal set" />{itemErrors.description && <div className="ferr"><AlertTriangle />{itemErrors.description}</div>}</div>
                <div className="field"><label>Sub-description</label><input value={editing.sub_description} onChange={e => setEditing(p => ({ ...p, sub_description: e.target.value }))} placeholder="Design / setting notes" /></div>
                <div className="grid3">
                  <div className="field"><label>Purity</label>
                    <select value={editing.purity} onChange={e => onPurity(e.target.value)}>{PURITY_OPTIONS.map(x => <option key={x} value={x}>{x}</option>)}</select>
                  </div>
                  <div className="field"><label>Qty</label><input className="mono" type="number" min="1" value={editing.qty} onChange={e => setEditing(p => ({ ...p, qty: e.target.value }))} /></div>
                  <div className="field"><label>HSN</label><input className="mono" value={editing.hsn} disabled={isSecondFirmMode} onChange={e => setEditing(p => ({ ...p, hsn: e.target.value }))} /></div>
                </div>
                <div className="grid3">
                  <div className={`field${itemErrors.metal_rate ? ' err' : ''}`}><label>Rate/g <span className="req">*</span></label><input className="mono" type="number" value={editing.metal_rate} disabled={(editing.rate_splits || []).length > 0} onChange={e => setEditing(p => ({ ...p, metal_rate: e.target.value }))} />{itemErrors.metal_rate && <div className="ferr"><AlertTriangle />{itemErrors.metal_rate}</div>}</div>
                  <div className={`field${itemErrors.gross_weight ? ' err' : ''}`}><label>Gross wt (g) <span className="req">*</span></label><input className="mono" type="number" step="0.001" value={editing.gross_weight} onChange={e => setEditing(p => ({ ...p, gross_weight: e.target.value }))} placeholder="0.000" /></div>
                  <div className="field"><label>Less wt (g)</label><input className="mono" type="number" step="0.001" value={editing.less_weight} onChange={e => setEditing(p => ({ ...p, less_weight: e.target.value }))} placeholder="0.000" /></div>
                </div>
                <div className={`field netfield mb0${itemErrors.net_weight ? ' err' : ''}`}><label>Net wt (g){editing.quote_clone_source_barcode ? ' · editable quotation option' : ' · auto'}</label><input className="mono" type={editing.quote_clone_source_barcode ? 'number' : undefined} step={editing.quote_clone_source_barcode ? '0.001' : undefined} value={editing.net_weight} readOnly={!editing.quote_clone_source_barcode} onChange={editing.quote_clone_source_barcode ? e => changeCloneNetWeight(e.target.value) : undefined} />{itemErrors.net_weight && <div className="ferr"><AlertTriangle />{itemErrors.net_weight}</div>}</div>
                {!editing.is_unstock && !editing.quote_clone_source_barcode && (
                  <div style={{ marginTop: 8, fontSize: 11, lineHeight: 1.5, color: 'var(--ink-mute)' }}>
                    Piece altered after weighing? Enter the real gross weight. The bill will ask your admin to approve
                    the change (hook removed / length altered / pech removed) before it can be finalized.
                  </div>
                )}
                <div style={{ marginTop: 12 }}><SplitRateEditor item={editing} setItem={setEditing} formatMoney={fmtINR} /></div>

                <div className="sec-h" style={{ marginTop: 14 }}>
                  <h4 style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>Ghat / wastage</h4>
                  <div className={`checkrow${editing.ghat_type ? ' on' : ''}`} onClick={() => setEditing(p => ({ ...p, ghat_type: p.ghat_type ? null : 'weight', ghat_value: p.ghat_type ? '' : p.ghat_value }))}>
                    <span className="checkbox"><Check /></span><span className="cl">{editing.ghat_type ? 'On' : 'Off'}</span>
                  </div>
                </div>
                {editing.ghat_type && (
                  <div className="grid2">
                    <div className="field"><label>Charge by</label>
                      <div className="pillrow sm">
                        <button className={editing.ghat_type === 'weight' ? 'on' : ''} onClick={() => setEditing(p => ({ ...p, ghat_type: 'weight' }))}>Weight · g</button>
                        <button className={editing.ghat_type === 'amount' ? 'on' : ''} onClick={() => setEditing(p => ({ ...p, ghat_type: 'amount' }))}>Amount · ₹</button>
                      </div>
                    </div>
                    <div className="field"><label>{editing.ghat_type === 'amount' ? 'Wastage (₹)' : 'Wastage (g)'}</label>
                      <input className="mono" type="number" value={editing.ghat_value} onChange={e => setEditing(p => ({ ...p, ghat_value: e.target.value }))} />
                      <div className="fhint">Adds <span className="ghatprev">= ₹{fmtINR(editingCalc.ghat_amount)}</span></div>
                    </div>
                  </div>
                )}

                <div className="field"><label>Making charge</label>
                  <div className="grid2">
                    <div className="pillrow sm">
                      <button className={editing.making_charge_type === 'Fixed' ? 'on' : ''} onClick={() => setEditing(p => ({ ...p, making_charge_type: 'Fixed' }))}>Fixed ₹</button>
                      <button className={editing.making_charge_type === '/g' ? 'on' : ''} onClick={() => setEditing(p => ({ ...p, making_charge_type: '/g' }))}>Per-g</button>
                      <button className={editing.making_charge_type === '%' ? 'on' : ''} onClick={() => setEditing(p => ({ ...p, making_charge_type: '%' }))}>%</button>
                    </div>
                    <input className="mono" type="number" value={editing.making_charge_rate} onChange={e => setEditing(p => ({ ...p, making_charge_rate: e.target.value }))} placeholder={editing.making_charge_type === '%' ? 'e.g. 12' : editing.making_charge_type === '/g' ? '₹ / gram' : '₹ total'} />
                  </div>
                </div>

                <div className="field">
                  <label>Other item charges (₹)</label>
                  <input className="mono" type="number" min="0" value={editing.other_charges || ''}
                    onChange={e => setEditing(p => ({ ...p, other_charges: e.target.value }))}
                    placeholder="Packing, repair, delivery, etc." />
                  <div className="fhint">Fixed charge for this item. It is added to the bill and is taxable for NJ.</div>
                </div>

                <div className="addonzone">
                  <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-soft)' }}>Additional charges / add-ons</label>
                  <div className="chiprow" style={{ marginTop: 8 }}>
                    {ADDON_QUICK.map(t => <button key={t} className="addchip" onClick={() => addAddon(t)}><Plus />{t}</button>)}
                    {isSecondFirmMode && <button className="addchip" onClick={() => addAddon(HM_STAMP_PROCESS_CARD)}><Plus />HM stamp card</button>}
                    <div className="moremenu">
                      <button className="addchip more" onClick={() => setMoreOpen(o => !o)}><Plus />More charges<ChevronDown /></button>
                      {moreOpen && <div className="morepop">{ADDON_MORE.map(t => <button key={t} onClick={() => addAddon(t)}>{t}</button>)}</div>}
                    </div>
                  </div>
                  {editing.addons.map((a, i) => {
                    const c = ADDON_TYPES.find(t => t.type === a.addon_type) || ADDON_TYPES.find(t => t.type === 'Other');
                    return (
                      <div className="addonrow" key={i}>
                        <input className="alabel" value={a.label ?? a.addon_type} onChange={e => updateAddon(i, 'label', e.target.value)} title="Rename — prints on the invoice" />
                        {c.hasQty && <input className="mono ain" type="number" min="1" value={a.quantity} onChange={e => updateAddon(i, 'quantity', e.target.value)} placeholder="Qty" />}
                        {c.hasWeight && <input className="mono ain" type="number" step="0.001" value={a.weight} onChange={e => updateAddon(i, 'weight', e.target.value)} placeholder="Wt g" />}
                        {(c.hasWeight || c.hasQty) && <input className="mono ain" type="number" value={a.rate} onChange={e => updateAddon(i, 'rate', e.target.value)} placeholder="Rate" />}
                        {isSecondFirmMode && a.addon_type === HM_STAMP_PROCESS_CARD && <input className="mono ain" type="number" min="0" step="0.01" value={a.percent || ''} onChange={e => setHmProcessPercent(i, e.target.value)} placeholder="% item" title="Percentage of this item before this HM charge" />}
                        <input className="mono aamt" type="number" value={a.amount} onChange={e => updateAddon(i, 'amount', e.target.value)} placeholder="₹ Amount" />
                        <button className="axo" onClick={() => rmAddon(i)}><X /></button>
                      </div>
                    );
                  })}
                </div>

                {!isSecondFirmMode && (
                  <div className="field" style={{ marginTop: 11 }}>
                    <label>HUID
                      <button type="button" className="bis-chip" disabled={bisBusy} onClick={() => runBisCheck(parseHuidCodes(editing.huid))} style={{ marginLeft: 'auto' }}>
                        {bisBusy ? <RefreshCw className="animate-spin" /> : <ShieldCheck />} Check with BIS
                      </button>
                    </label>
                    <input className="mono" value={editing.huid} onChange={e => setEditing(p => ({ ...p, huid: e.target.value.toUpperCase() }))} placeholder="6-char code · sets: AB12CD, EF34GH" />
                    <div className="fhint"><Info style={{ width: 14, height: 14 }} />One code per piece. A pendant set or tops pair carries 2 codes even at qty 1 — separate with commas.</div>
                    {parseHuidCodes(editing.huid).length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {parseHuidCodes(editing.huid).map(c => <span key={c}>{bisChipFor(c)}</span>)}
                      </div>
                    )}
                  </div>
                )}

                <div className="photoslot" onClick={() => document.getElementById('posx-photo')?.click()}>
                  <button type="button" className="pi" onClick={(e) => { e.stopPropagation(); if (editingImages[0]) setPreviewImage(convertToApiUrl(editingImages[0])); }} aria-label={editingImages[0] ? 'Preview first item photo' : 'Add item photo'}>
                    {editingImages[0] ? <img src={convertToApiUrl(editingImages[0])} alt="" /> : <Camera />}
                  </button>
                  <div style={{ flex: 1 }}><div className="pt">{editingImages.length ? `${editingImages.length} photo${editingImages.length === 1 ? '' : 's'} attached` : 'Add item photo'}</div><div className="ps">Camera or pick from gallery</div></div>
                  <button type="button" className="uploadbtn" onClick={(e) => { e.stopPropagation(); setPickerOpen(true); }}><Images style={{ width: 14, height: 14 }} />Gallery</button>
                </div>
                <input id="posx-photo" type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={uploadItemImage} />
                {editingImages.length > 0 && (
                  <div className="photostrip" aria-label="Item photos">
                    {editingImages.map((url, index) => (
                      <div className="photothumb" key={url}>
                        <button type="button" className="photopreview" onClick={() => setPreviewImage(convertToApiUrl(url))} aria-label={`Preview item photo ${index + 1}`}>
                          <img src={convertToApiUrl(url)} alt={`Item ${index + 1}`} />
                        </button>
                        <button type="button" className="photoremove" onClick={() => setEditing(current => removePosItemImage(current, index))} aria-label={`Remove item photo ${index + 1}`}><X /></button>
                      </div>
                    ))}
                  </div>
                )}

                <div className={`itemsource ${normalizedEditing.is_unstock ? 'manual' : 'tracked'}`}>
                  {normalizedEditing.is_unstock ? <ShoppingBag /> : <ScanLine />}
                  <span>{normalizedEditing.quote_clone_source_barcode ? `Quotation clone of stock tag #${normalizedEditing.quote_clone_source_barcode} · fully editable` : normalizedEditing.is_unstock ? 'Manual item · no barcode' : `Stock tag #${normalizedEditing.barcode}`}</span>
                </div>

                <div className="pricebreakdown" aria-label="Item price breakdown">
                  <div className="pricehead"><span>Live price · {editing.purity}</span><span>{taxMode === 'none' ? 'Tax free' : taxMode === 'igst' ? 'IGST' : 'GST'}</span></div>
                  <div className="pricerow">
                    <span><b>Gold value</b><small>₹{fmtINR(parseFloat(editing.metal_rate) || 0)}/g × {parseFloat(editing.net_weight || 0).toFixed(3)}g</small></span>
                    <strong>₹{fmtINR(editingCalc.metal_value)}</strong>
                  </div>
                  <div className="pricerow"><span>Making charges</span><strong>₹{fmtINR(editingCalc.making_charge_amount)}</strong></div>
                  {editingCalc.ghat_amount > 0 && <div className="pricerow"><span>Ghat / wastage</span><strong>₹{fmtINR(editingCalc.ghat_amount)}</strong></div>}
                  {editingCalc.addons_total > 0 && <div className="pricerow"><span>Additional charges</span><strong>₹{fmtINR(editingCalc.addons_total)}</strong></div>}
                  <div className="pricerow"><span>Other charges</span><strong>₹{fmtINR(editingCalc.other_charges)}</strong></div>
                  <div className="pricerow subtotal"><span>Subtotal before tax</span><strong>₹{fmtINR(editingCalc.total_value_before_tax)}</strong></div>
                  <div className="pricerow tax"><span>{taxMode === 'none' ? 'GST · not applied' : taxMode === 'igst' ? 'IGST · 3%' : 'GST · 3%'}</span><strong>₹{fmtINR(editingTax)}</strong></div>
                  <div className="pricetotal"><span>Line total</span><strong>₹{fmtINR(editingCalc.total_value)}</strong></div>
                </div>
                <div className="editactions">
                  <button className="btn btn-gold wide" onClick={saveItem}>{editIdx !== null ? 'Update item' : 'Add to bill'}</button>
                  {editIdx !== null && <button className="btn btn-outline" onClick={() => { setEditing({ ...EMPTY_ITEM }); setEditIdx(null); }}>Cancel</button>}
                </div>
              </div>

              <div className="sec-h"><h3 style={{ fontSize: 15 }}>Items in this bill</h3><span className="hint">{items.length} item{items.length === 1 ? '' : 's'}</span></div>
              {itemsListEl}
            </>
          )}

          {/* ───────── STEP 3 · PAYMENT ───────── */}
          {step === 'payment' && (
            <>
              <div className="card">
                <div className="sec-h"><h3>Discount</h3>
                  <div className="pillrow sm">
                    <button className={discountMode === 'amount' ? 'on' : ''} onClick={() => setDiscountMode('amount')}>₹ amount</button>
                    <button className={discountMode === 'percent' ? 'on' : ''} onClick={() => setDiscountMode('percent')}>%</button>
                  </div>
                </div>
                <div className="field mb0">
                  {discountMode === 'percent'
                    ? <input className="mono" type="number" value={discountPct} onChange={e => setDiscountPct(e.target.value)} placeholder="e.g. 2" />
                    : <input className="mono" type="number" value={discountAmt} onChange={e => setDiscountAmt(e.target.value)} placeholder="₹ off" />}
                </div>
              </div>

              {correctionInvoice && (
                <div className="card">
                  <div className="sec-h"><h3>Invoice details</h3><span className="hint">Existing number stays {correctionInvoice.invoice_number}</span></div>
                  <div className="grid2">
                    <div className="field mb0"><label>Invoice date</label><input className="mono" type="date" value={invoiceDate} onChange={e => setInvoiceDate(e.target.value)} /></div>
                    <div className="field mb0"><label>Tax treatment</label>
                      <select value={correctionTaxMode} disabled={isSecondFirmMode} onChange={e => {
                        const newMode = e.target.value;
                        const isGujaratCustomer = customer.state === 'Gujarat' || (!customer.gstin && !customer.state) || (customer.gstin && customer.gstin.startsWith('24'));
                        if (newMode === 'igst' && isGujaratCustomer) {
                          const confirmed = window.confirm(
                            '⚠️ Warning: Customer is in Gujarat (same state as seller).\n\n' +
                            'IGST is only for inter-state sales (Gujarat → other states).\n' +
                            'Gujarat customers should use CGST + SGST.\n\n' +
                            'Are you sure you want to charge IGST?'
                          );
                          if (!confirmed) return;
                        }
                        setCorrectionTaxMode(newMode);
                      }}>
                        <option value="cgst_sgst">CGST + SGST (3%)</option>
                        <option value="igst">IGST (3%)</option>
                        <option value="none">No GST</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {correctionInvoice && (
                <div className="card">
                  <div className="sec-h"><h3>Old-gold exchange</h3>
                    <div className={`checkrow${oldGoldExchange ? ' on' : ''}`} onClick={() => setOldGoldExchange(current => current ? null : {
                      gross_weight: '', net_weight: '', purity_tested: '22K', exchange_rate: '', exchange_value: '', hallmark_verified: false, notes: '',
                    })}>
                      <span className="checkbox"><Check /></span><span className="cl">{oldGoldExchange ? 'Included' : 'None'}</span>
                    </div>
                  </div>
                  {oldGoldExchange && (
                    <>
                      <div className="grid3">
                        <div className="field"><label>Gross wt (g)</label><input className="mono" type="number" step="0.001" value={oldGoldExchange.gross_weight ?? ''} onChange={e => setOldGoldExchange(p => ({ ...p, gross_weight: e.target.value }))} /></div>
                        <div className="field"><label>Net wt (g)</label><input className="mono" type="number" step="0.001" value={oldGoldExchange.net_weight ?? ''} onChange={e => setOldGoldExchange(p => ({ ...p, net_weight: e.target.value }))} /></div>
                        <div className="field"><label>Purity tested</label><input value={oldGoldExchange.purity_tested ?? ''} onChange={e => setOldGoldExchange(p => ({ ...p, purity_tested: e.target.value }))} /></div>
                      </div>
                      <div className="grid2">
                        <div className="field"><label>Exchange rate / g</label><input className="mono" type="number" value={oldGoldExchange.exchange_rate ?? ''} onChange={e => setOldGoldExchange(p => ({ ...p, exchange_rate: e.target.value }))} /></div>
                        <div className="field"><label>Exchange value (₹)</label><input className="mono" type="number" value={oldGoldExchange.exchange_value ?? ''} onChange={e => setOldGoldExchange(p => ({ ...p, exchange_value: e.target.value }))} /></div>
                      </div>
                      <div className={`checkrow${oldGoldExchange.hallmark_verified ? ' on' : ''}`} onClick={() => setOldGoldExchange(p => ({ ...p, hallmark_verified: !p.hallmark_verified }))}>
                        <span className="checkbox"><Check /></span><span className="cl">Hallmark verified</span>
                      </div>
                      <div className="field mb0"><label>Exchange notes</label><input value={oldGoldExchange.notes ?? ''} onChange={e => setOldGoldExchange(p => ({ ...p, notes: e.target.value }))} /></div>
                    </>
                  )}
                </div>
              )}

              <div className="card">
                <div className="sec-h"><h3>Advance paid earlier</h3></div>
                {advanceAvailable > 0 && (
                  <button className="advchip" onClick={() => setAdvanceAmount(String(clampAdvanceAmount(advanceAvailable, grandTotal)))}><Info />₹{fmtINR(advanceAvailable)} advance available · tap to apply</button>
                )}
                <div className="grid2">
                  <div className="field"><label>Amount</label><input className="mono" type="number" value={advanceAmount} onChange={e => setAdvanceAmount(e.target.value)} onBlur={() => setAdvanceAmount(advance > 0 ? String(advance) : '')} placeholder="₹ 0" /></div>
                  <div className="field"><label>Method</label>
                    <select value={advanceMode} onChange={e => setAdvanceMode(e.target.value)}>{ADV_METHODS.map(m => <option key={m} value={m}>{m}</option>)}</select>
                  </div>
                </div>
                <div className="field mb0"><label>Reference</label><input value={advanceRef} onChange={e => setAdvanceRef(e.target.value)} placeholder="UTR / receipt no." /></div>
              </div>

              <div className="card">
                <div className="sec-h"><h3>Previous balance (Udhar)</h3></div>
                {udharAvailable > 0 && (
                  <button className="advchip" onClick={() => setUdharAmount(String(udharAvailable))}><Info />₹{fmtINR(udharAvailable)} outstanding · tap to apply</button>
                )}
                <div className="field mb0"><label>Amount (₹)</label><input className="mono" type="number" value={udharAmount} onChange={e => setUdharAmount(e.target.value)} onBlur={() => setUdharAmount(udhar > 0 ? String(udhar) : '')} placeholder="₹ 0" /></div>
              </div>

              <div className="card">
                <div className="sec-h"><h3>Payment split</h3><span className="hint">of ₹{fmtINR(netPayable)} payable</span></div>
                <div className="splitlabels"><span>Method</span><span>Reference</span><span>Amount ₹</span><span /></div>
                {payments.map((p, i) => (
                  <div className="splitrow" key={i}>
                    <select value={p.mode} onChange={e => setPay(i, 'mode', e.target.value)}>{PAY_METHODS.map(m => <option key={m} value={m}>{m}</option>)}</select>
                    <input value={p.reference} onChange={e => setPay(i, 'reference', e.target.value)} placeholder="Ref / UTR" />
                    <div className="full">
                      <input className="mono" type="number" value={p.amount} onChange={e => setPay(i, 'amount', e.target.value)} placeholder="0" />
                      <button className="fullbtn" onClick={() => fillPay(i)}>Full</button>
                    </div>
                    <button className="axo" onClick={() => rmPay(i)} style={{ visibility: payments.length > 1 ? 'visible' : 'hidden' }}><Trash2 /></button>
                  </div>
                ))}
                <button className="addsplit" onClick={addPay}><Plus />Add payment</button>
                <div className="paysummary">
                  <div className="pr"><span className="pk">Paid now</span><span className="pv">₹{fmtINR(totalPaid)}</span></div>
                  <div className="pr"><span className="pk">{railBalRounded > 0 ? 'Balance due' : railBalRounded < 0 ? 'Advance CR' : 'Settled'}</span><span className={`pv ${railBalRounded > 0 ? 'red' : railBalRounded < 0 ? 'green' : ''}`}>₹{fmtINR(Math.abs(railBalance))}</span></div>
                </div>
              </div>

              {balanceDue > 0.5 && (
                <div className="card">
                  <div className="sec-h"><h3>Payment due date</h3></div>
                  <div className="field mb0"><input className="mono" type="date" min={new Date().toISOString().slice(0, 10)} value={paymentDueDate} onChange={e => setPaymentDueDate(e.target.value)} /></div>
                </div>
              )}

              <div className="card">
                <div className="sec-h"><h3>Notes</h3></div>
                <div className="field mb0"><textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Internal note, delivery instruction, etc." /></div>
              </div>
            </>
          )}
        </div>

        {/* ───────── RUNNING TOTAL RAIL (memoized) ───────── */}
        <div className="railwrap">
          {railEl}
        </div>

        {/* ───────── STICKY CTA ───────── */}
        <div className="ctawrap">
          <div className="ctabar">
            {step === 'customer' && <button className="btn btn-wine wide" onClick={() => goStep('items')}>Continue to items</button>}
            {step === 'items' && <button className="btn btn-wine wide" onClick={() => goStep('payment')} disabled={!items.length}>Continue to payment</button>}
            {step === 'payment' && (
              <>
                {!correctionInvoice && <button className="btn btn-outline" onClick={saveEstimate} disabled={submitting}>{quotationMode ? 'Save quotation' : isSecondFirmMode ? 'Save draft' : 'Save as estimate'}</button>}
                <button className="btn btn-gold" onClick={checkout} disabled={submitting}>
                  {submitting
                    ? <><span className="spinner" />Working…</>
                    : <><CheckCircle />{correctionInvoice ? 'Update finalized invoice' : `Generate ${isSecondFirmMode ? 'bill' : 'invoice'}`}</>}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {pickerOpen && (
        <ImagePickerModal
          isOpen={pickerOpen}
          onClose={() => setPickerOpen(false)}
          onSelect={(url) => {
            if (editingImages.length >= 5) {
              toast.error('Maximum 5 item photos');
            } else {
              setEditing(p => appendPosItemImage(p, url));
            }
            setPickerOpen(false);
          }}
        />
      )}
      {previewImage && <ImageModal imageUrl={previewImage} onClose={() => setPreviewImage(null)} title="Item photo" />}
      {bisPanelHuids && (
        <Modal onClose={() => setBisPanelHuids(null)} z={80} align="end-mobile">
          <div onClick={e => e.stopPropagation()} className="posx" style={{ width: '100%', maxWidth: 560 }}>
            <div style={{ background: 'var(--card)', border: '1px solid var(--rule)', borderRadius: 16, maxHeight: '85vh', overflowY: 'auto', padding: 16, paddingBottom: 'calc(16px + env(safe-area-inset-bottom))' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <ShieldCheck style={{ width: 16, height: 16, color: 'var(--gold-deep)' }} />
                <b style={{ fontSize: 15 }}>BIS registry details</b>
                <button type="button" className="minibtn" style={{ marginLeft: 'auto' }} onClick={() => setBisPanelHuids(null)} aria-label="Close BIS details"><X /></button>
              </div>
              <div className="bis-panel" style={{ marginTop: 0 }}>
                {bisPanelHuids.map(code => {
                  const v = bisMap[code];
                  if (!v || v.ok === false) {
                    return (
                      <div key={code} className="bpr">
                        <span className="bph">{code}</span>
                        <span>{v?.error || 'Not checked yet'}</span>
                        <button type="button" className="bis-chip" disabled={bisBusy} onClick={() => runBisCheck([code])}>{bisBusy ? <RefreshCw className="animate-spin" /> : <ShieldCheck />} Check with BIS</button>
                      </div>
                    );
                  }
                  const b = v.bis || {};
                  return (
                    <div key={code} style={{ padding: '8px 0', borderTop: '1px solid var(--rule-soft)' }}>
                      <div className="bpr" style={{ borderTop: 0 }}>
                        <span className="bph">{code}</span>
                        {bisChipFor(code)}
                        {v.cached && <span style={{ color: 'var(--ink-mute)', fontSize: 10 }}>cached {String(v.checked_at || '').slice(0, 10)}</span>}
                        <button type="button" className="bis-chip" disabled={bisBusy} style={{ marginLeft: 'auto' }} onClick={() => runBisCheck([code])}><RefreshCw /> Recheck</button>
                      </div>
                      {!v.found ? (
                        <div className="bpb" style={{ paddingTop: 4 }}>BIS has no record of this HUID. Verify the code on the piece; it may be mistyped or not hallmarked.</div>
                      ) : (
                        <>
                          {v.alert && <div className="bpb" style={{ paddingTop: 4 }}>BIS status: {b.bis_status || v.bis_status || 'Sold'}. This piece may already be sold or melted.</div>}
                          {(v.mismatches || []).map((m, mi) => <div key={mi} className="bpm" style={{ paddingTop: 4 }}>{typeof m === 'string' ? m : `${BIS_FIELD_LABELS[m.field] || m.field}: ours ${m.local ?? '—'} vs BIS ${m.bis ?? '—'}`}</div>)}
                          {!(v.mismatches || []).length && !v.alert && <div className="bpok" style={{ paddingTop: 4 }}>Matches our records</div>}
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 16px', paddingTop: 8, fontSize: 12, color: 'var(--ink-soft)' }}>
                            {b.product && <span>Product: <b>{b.product}</b></span>}
                            {b.purity_raw && <span>Purity: <b>{b.purity_raw}</b></span>}
                            {b.weight_grams != null && <span>Weight: <b>{b.weight_grams} g</b></span>}
                            {b.hallmark_date && <span>Hallmarked: <b>{b.hallmark_date}</b></span>}
                            {b.jeweller_name && <span>Jeweller: <b>{b.jeweller_name}</b></span>}
                            {b.ahc_name && <span>Centre: <b>{b.ahc_name}</b></span>}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-mute)', marginTop: 8 }}>Advisory only. The bill is never blocked by a BIS result.</div>
            </div>
          </div>
        </Modal>
      )}
      {bisConfirm && (
        <Modal onClose={() => setBisConfirm(null)} z={90} align="end-mobile">
          <div onClick={e => e.stopPropagation()} className="posx" style={{ width: '100%', maxWidth: 440 }}>
            <div style={{ background: 'var(--card)', border: '1px solid var(--rule)', borderRadius: 16, padding: 16, paddingBottom: 'calc(16px + env(safe-area-inset-bottom))' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <ShieldAlert style={{ width: 18, height: 18, color: 'var(--red)' }} />
                <b style={{ fontSize: 15 }}>BIS says already sold</b>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                {bisConfirm.codes.map(c => (
                  <span key={c} className="bis-chip bad"><ShieldAlert /> {c}: {bisMap[c]?.bis_status || bisMap[c]?.bis?.bis_status || 'Sold'}</span>
                ))}
              </div>
              <p style={{ fontSize: 13, lineHeight: 1.55, color: 'var(--ink-soft)', margin: '0 0 14px' }}>
                BIS lists {bisConfirm.codes.length === 1 ? 'this piece' : 'these pieces'} as sold, melted or damaged.
                Selling {bisConfirm.codes.length === 1 ? 'it' : 'them'} again may be a duplicate sale. Check the code on the piece first.
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={() => { const codes = bisConfirm.codes; setBisConfirm(null); setBisPanelHuids(codes); }}>Review details</button>
                <button type="button" className="btn btn-primary" style={{ flex: 1 }} disabled={submitting} onClick={async () => { setBisConfirm(null); setSubmitting(true); await finishInvoice(); }}>
                  {submitting ? 'Billing…' : 'Bill anyway'}
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}
      {weightChangePrompt && (
        <WeightChangeApprovalSheet
          invoiceId={weightChangePrompt.invoiceId}
          detail={weightChangePrompt.detail}
          onRequested={setWeightChangePrompt}
          onClose={() => {
            const wasRequested = Boolean(weightChangePrompt?.weight_changes || weightChangePrompt?.approval_id);
            setWeightChangePrompt(null);
            if (wasRequested) {
              toast.message('Bill saved. It is finalized automatically when an admin approves the weight.');
              navigate('/invoices');
            }
          }}
        />
      )}
    </div>
  );
}
