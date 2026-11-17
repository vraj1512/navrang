import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Download, Edit3,
  Eye, FileText, Image as ImageIcon, Search, ShieldCheck, XCircle, ZoomIn, ZoomOut,
} from 'lucide-react';
import { convertToApiUrl } from '../../utils/imageUtils';
import FirmBadge from '../FirmBadge';

const hasValue = (value) => value !== undefined && value !== null && value !== '';
const n = (value) => Number(value || 0);
const grams = (value) => hasValue(value) ? `${n(value).toFixed(3)} g` : null;
const money = (value) => hasValue(value) ? `Rs. ${n(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null;
const percent = (value) => hasValue(value) ? `${n(value).toFixed(3)}%` : null;
const when = (value) => value ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Not provided';

const TYPE = {
  jewellery_entry: ['Jewellery', 'bg-[#F1ECE3] text-[#5C4A3F] border-border dark:bg-muted dark:text-[#A08D7B] dark:border-border'],
  settlement: ['Settlement', 'bg-[#F1ECE3] text-[#5C4A3F] border-border dark:bg-muted dark:text-[#A08D7B] dark:border-border'],
  supplier_return: ['Return', 'bg-[#F1ECE3] text-[#5C4A3F] border-border dark:bg-muted dark:text-[#A08D7B] dark:border-border'],
  ie1_huid_sale: ['HUID sale', 'bg-[#E9D9B4]/40 text-[#7A591D] border-[#D9C9A8] dark:bg-[#B58A3A]/15 dark:text-[#C89B4B] dark:border-[#B58A3A]/30'],
  stock_weight_change: ['Weight', 'bg-[#E9D9B4]/40 text-[#7A591D] border-[#D9C9A8] dark:bg-[#B58A3A]/15 dark:text-[#C89B4B] dark:border-[#B58A3A]/30'],
};

const typeInfo = (approval) => TYPE[approval.type] || ['Approval', 'bg-stone-50 text-stone-700 dark:text-stone-300 border-stone-200'];
const nameFor = (approval) => {
  if (approval.type === 'jewellery_entry') return approval.data.items?.[0]?.supplier_name || 'Supplier not provided';
  if (approval.type === 'ie1_huid_sale') return approval.data.customer_name || 'Walk-in customer';
  if (approval.type === 'stock_weight_change') {
    const tags = (approval.data?.weight_changes || []).map((change) => `#${change.tag_number}`);
    return tags.length ? `${approval.data?.customer_name || 'Walk-in customer'} · ${tags.join(', ')}` : approval.data?.customer_name || 'Weight change';
  }
  return approval.data.supplier_name || 'Supplier not provided';
};
const amountFor = (approval) => {
  if (approval.type === 'jewellery_entry') return grams((approval.data.items || []).reduce((total, item) => total + n(item.fine_payable), 0));
  if (approval.type === 'supplier_return') return grams(approval.data.fine_metal_returned);
  if (approval.type === 'ie1_huid_sale') return money(approval.data.grand_total);
  if (approval.type === 'stock_weight_change') {
    const changedGrams = (approval.data?.weight_changes || []).reduce((total, change) => total + Math.abs(n(change.difference_grams)), 0);
    return `${money(approval.data.grand_total)} · ${changedGrams.toFixed(3)} g`;
  }
  if (approval.data.settlement_type === 'money') return money(approval.data.amount);
  if (approval.data.settlement_type === 'money_to_fine') {
    return `${money(approval.data.cash_paid)} → +${grams(approval.data.amount)}`;
  }
  return grams(approval.data.amount);
};
const mediaFor = (approval) => {
  const data = approval.data || {};
  const unique = (items) => items.filter(Boolean).filter((item, index, all) => all.indexOf(item) === index);
  const vouchers = unique([...(data.voucher_images || []), data.voucher_image]).map((url, index) => ({ url, label: `Voucher ${index + 1}`, group: 'Voucher' }));
  const photos = (data.items || []).flatMap((item, itemIndex) => unique([...(item.jewellery_images || []), item.jewellery_image]).map((url, index) => ({ url, label: `Item ${itemIndex + 1} photo ${index + 1}`, group: 'Item photo' })));
  const returns = unique(data.return_images || []).map((url, index) => ({ url, label: `Return photo ${index + 1}`, group: 'Return photo' }));
  return [...vouchers, ...photos, ...returns];
};

function Row({ label, value, green = false }) {
  return <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 border-b border-stone-100 py-2 last:border-0 dark:border-white/[0.06]">
    <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-stone-500 dark:text-stone-400">{label}</span>
    <span className={`text-right text-xs ${green ? 'font-bold text-[hsl(var(--success))] dark:text-[hsl(var(--success))]' : 'font-medium text-stone-900 dark:text-white'}`}>{value ?? 'Not provided'}</span>
  </div>;
}

function Title({ children }) {
  return <h3 className="mb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-stone-500 dark:text-stone-400">{children}</h3>;
}

function JewelleryDetails({ approval, itemIndex, setItemIndex, onViewImage }) {
  const items = approval.data.items || [];
  const item = items[itemIndex] || items[0];
  if (!item) return <p className="p-4 text-sm text-stone-500 dark:text-stone-400">No jewellery items were submitted.</p>;
  const calculated = item.purity >= 99.9
    ? n(item.net_weight) + n(item.ghat_weight)
    : n(item.net_weight) * (n(item.purity) + n(item.wastage_percent)) / 100 + n(item.ghat_weight);
  const valid = Math.abs(n(item.fine_payable) - calculated) <= 0.02;
  const photos = [...(item.jewellery_images || []), item.jewellery_image].filter(Boolean);
  return <>
    <section className="border-b border-stone-200 px-4 py-4 dark:border-white/10">
      <div className="mb-3 flex items-center justify-between"><Title>Submitted Item</Title>{items.length > 1 && <div className="flex items-center gap-1"><button type="button" disabled={itemIndex === 0} onClick={() => setItemIndex(itemIndex - 1)} className="grid h-7 w-7 place-items-center border border-stone-200 disabled:opacity-30 dark:border-white/10"><ChevronLeft size={14} /></button><span className="font-mono text-[11px]">{itemIndex + 1}/{items.length}</span><button type="button" disabled={itemIndex === items.length - 1} onClick={() => setItemIndex(itemIndex + 1)} className="grid h-7 w-7 place-items-center border border-stone-200 disabled:opacity-30 dark:border-white/10"><ChevronRight size={14} /></button></div>}</div>
      <div className="mb-3 flex gap-3">{photos[0] && <button type="button" onClick={() => onViewImage(photos[0], 'Jewellery photo')} className="h-16 w-16 shrink-0 overflow-hidden border border-stone-200 bg-stone-100 dark:border-white/10"><img src={convertToApiUrl(photos[0])} alt="Submitted jewellery" className="h-full w-full object-cover" /></button>}<div><p className="text-sm font-bold text-stone-900 dark:text-white">{item.item_description || `Item ${itemIndex + 1}`}</p><p className="text-xs text-stone-500 dark:text-stone-400">{item.supplier_name}</p></div></div>
      <div className="font-mono"><Row label="Gross weight" value={grams(item.gross_weight)} /><Row label="Net weight" value={grams(item.net_weight)} /><Row label="Purity" value={percent(item.purity)} /><Row label="Wastage" value={percent(item.wastage_percent)} /><Row label="Ghat weight" value={grams(item.ghat_weight)} /><Row label="Extra charges" value={money(item.extra_charges)} /><Row label="Fine payable" value={grams(item.fine_payable)} green /></div>
    </section>
    <section className="border-b border-stone-200 bg-stone-50/70 px-4 py-4 dark:border-white/10 dark:bg-white/[0.025]"><Title>Fine Calculation</Title><p className="font-mono text-[11px] text-stone-600 dark:text-stone-300">{item.purity >= 99.9 ? 'Net + Ghat' : 'Net x (Purity + Wastage) / 100 + Ghat'}</p><p className="mt-2 font-mono text-xs font-bold">{grams(item.net_weight)} x {percent(n(item.purity) + n(item.wastage_percent))} + {grams(item.ghat_weight)} = {grams(calculated)}</p><div className={`mt-3 flex gap-2 border px-2.5 py-2 text-[11px] ${valid ? 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] dark:border-[hsl(var(--success)/0.3)] dark:bg-[hsl(var(--success)/0.1)] dark:text-[hsl(var(--success))]' : 'border-[#D9C9A8] bg-[#E9D9B4]/40 text-[#7A591D] dark:border-[#B58A3A]/30 dark:bg-[#B58A3A]/15 dark:text-[#E9D9B4]'}`}>{valid ? <CheckCircle2 size={14} className="shrink-0" /> : <AlertTriangle size={14} className="shrink-0" />}{valid ? 'Submitted fine payable is within the server validation tolerance.' : `Submitted fine payable differs by ${grams(Math.abs(n(item.fine_payable) - calculated))}. Review before approval.`}</div></section>
    <section className="px-4 py-4"><Title>Total Submission</Title><div className="font-mono"><Row label="Total gross" value={grams(items.reduce((total, row) => total + n(row.gross_weight), 0))} /><Row label="Total net" value={grams(items.reduce((total, row) => total + n(row.net_weight), 0))} /><Row label="Total fine" value={grams(items.reduce((total, row) => total + n(row.fine_payable), 0))} green /></div></section>
  </>;
}

function RecordDetails({ approval, itemIndex, setItemIndex, onViewImage }) {
  const data = approval.data || {};
  if (approval.type === 'jewellery_entry') return <JewelleryDetails approval={approval} itemIndex={itemIndex} setItemIndex={setItemIndex} onViewImage={onViewImage} />;
  if (approval.type === 'settlement') return <section className="px-4 py-4"><Title>Settlement Submission</Title><div className="font-mono"><Row label="Voucher number" value={data.voucher_number || 'Pending number'} /><Row label="Settlement type" value={(data.settlement_type || '').replaceAll('_', ' ')} /><Row label="Amount" value={data.settlement_type === 'money' ? money(data.amount) : data.settlement_type === 'money_to_fine' ? `${money(data.cash_paid)} → +${grams(data.amount)}` : grams(data.amount)} green /><Row label="Rate / gram" value={data.rate_per_gram ? money(data.rate_per_gram) : null} /><Row label={data.settlement_type === 'money_to_fine' ? 'Cash converted' : 'Cash paid'} value={data.cash_paid !== undefined ? money(data.cash_paid) : null} /><Row label="Payment mode" value={data.mode} /><Row label="Settlement date" value={when(data.settlement_date)} /><Row label="Insurance value" value={data.insurance_value !== undefined ? money(data.insurance_value) : null} /><Row label="Courier" value={data.courier} /></div></section>;
  if (approval.type === 'supplier_return') return <section className="px-4 py-4"><Title>Return Submission</Title><div className="font-mono"><Row label="Item" value={data.item_description} /><Row label="Return reason" value={(data.return_reason || '').replaceAll('_', ' ')} /><Row label="Purity" value={percent(data.purity)} /><Row label="Gross weight" value={grams(data.gross_weight)} /><Row label="Net weight" value={grams(data.net_weight)} /><Row label="Fine metal returned" value={grams(data.fine_metal_returned)} green /><Row label="Insurance value" value={money(data.insurance_value)} /><Row label="Courier" value={data.courier} /><Row label="Tracking number" value={data.tracking_number || 'Pending'} /></div></section>;
  return <section className="px-4 py-4"><Title>Restricted HUID Review</Title><Row label="Customer" value={data.customer_name || 'Walk-in customer'} /><Row label="Grand total" value={money(data.grand_total)} green />{(data.restricted_stock || []).map((stock) => <div key={stock.barcode || stock.tag_number} className="mt-3 border border-[#D9C9A8] bg-[#E9D9B4]/40 p-3 text-xs dark:border-[#B58A3A]/30 dark:bg-[#B58A3A]/15"><p className="font-bold">Tag #{stock.tag_number} · {stock.description}</p>{(stock.restricted_huids || []).map((piece) => <p key={piece.huid} className="mt-1 font-mono text-[11px]">{piece.huid} · issued {piece.issue_date || 'not available'}</p>)}</div>)}</section>;
}

function Evidence({ approval, onViewImage, onDownloadPdf }) {
  const files = useMemo(() => mediaFor(approval), [approval]);
  const [active, setActive] = useState(0);
  const [zoom, setZoom] = useState(1);
  useEffect(() => { setActive(0); setZoom(1); }, [approval.id]);
  const file = files[active];
  const hasPdf = approval.type === 'settlement';
  return <section className="flex min-h-[390px] flex-col bg-stone-100 dark:bg-stone-950"><div className="flex items-center justify-between border-b border-stone-200 bg-white px-3 py-2 dark:border-white/10 dark:bg-stone-900"><div><p className="text-[10px] font-bold uppercase tracking-[0.12em] text-stone-500 dark:text-stone-400">Evidence</p><p className="text-xs font-medium">{file?.label || 'No image submitted'}</p></div><div className="flex gap-1"><button type="button" onClick={() => setZoom(Math.max(.75, zoom - .25))} title="Zoom out" className="grid h-8 w-8 place-items-center"><ZoomOut size={15} /></button><button type="button" onClick={() => setZoom(Math.min(2.5, zoom + .25))} title="Zoom in" className="grid h-8 w-8 place-items-center"><ZoomIn size={15} /></button></div></div><div className="flex min-h-[270px] flex-1 items-center justify-center overflow-auto p-4">{file ? <button type="button" onClick={() => onViewImage(file.url, file.label)} className="cursor-zoom-in"><img src={convertToApiUrl(file.url)} alt={file.label} style={{ transform: `scale(${zoom})` }} className="max-h-[420px] max-w-full border border-stone-300 bg-card object-contain shadow-sm transition-transform dark:border-white/10" /></button> : <div className="text-center text-stone-500 dark:text-stone-400"><ImageIcon className="mx-auto mb-2" size={26} /><p className="text-sm">No evidence image was submitted.</p></div>}</div><div className="border-t border-stone-200 bg-white p-3 dark:border-white/10 dark:bg-stone-900"><div className="mb-2 flex items-center justify-between"><span className="text-[10px] font-bold uppercase tracking-[0.1em] text-stone-500 dark:text-stone-400">Submitted files</span>{hasPdf && <button type="button" onClick={() => onDownloadPdf(approval)} className="flex items-center gap-1 text-xs font-semibold"><Download size={13} /> PDF</button>}</div><div className="flex gap-2 overflow-x-auto">{files.map((item, index) => <button type="button" key={`${item.url}-${index}`} onClick={() => setActive(index)} className={`w-16 shrink-0 overflow-hidden border p-0.5 ${index === active ? 'border-[hsl(var(--success)/0.3)] ring-1 ring-green-600' : 'border-stone-200 dark:border-white/10'}`}><img src={convertToApiUrl(item.url)} alt={item.label} className="h-12 w-full object-cover" /><span className="block truncate pt-1 text-[9px]">{item.group}</span></button>)}</div></div></section>;
}

function PrintedFields({ approval }) {
  const data = approval.data || {};
  if (approval.type === 'settlement') return <section className="border-t border-stone-200 px-4 py-4 dark:border-white/10"><Title>Printed Settlement Voucher</Title><p className="mb-2 text-[11px] text-stone-500 dark:text-stone-400">Fields used by the current PDF generator.</p><div className="font-mono"><Row label="Voucher / challan no." value={data.voucher_number || data.id || approval.id} /><Row label="Date" value={when(data.settlement_date)} /><Row label="Settlement type" value={data.settlement_type} /><Row label="Gross weight line" value={grams(data.amount)} /><Row label="Amount line" value={money(data.insurance_value || data.fine_paid)} /><Row label="Courier" value={data.courier} /><Row label="Remarks" value={data.notes} /></div></section>;
  if (approval.type === 'supplier_return') return <section className="border-t border-stone-200 px-4 py-4 dark:border-white/10"><Title>Printed Return Voucher</Title><p className="mb-2 text-[11px] text-stone-500 dark:text-stone-400">Fields used by the current supplier-return PDF.</p><div className="font-mono"><Row label="Return voucher no." value={`RV-${(data.id || approval.id).slice(-6)}`} /><Row label="Return date" value={when(data.return_date)} /><Row label="Description" value={data.item_description} /><Row label="Purity" value={data.purity} /><Row label="Gross weight" value={grams(data.gross_weight)} /><Row label="Net weight" value={grams(data.net_weight)} /><Row label="Fine metal returned" value={grams(data.fine_metal_returned)} green /><Row label="Insurance value" value={money(data.insurance_value)} /><Row label="Courier / tracking" value={`${data.courier || 'Not provided'}${data.tracking_number ? ` / ${data.tracking_number}` : ''}`} /></div></section>;
  return null;
}

export default function ApprovalReviewWorkspace({ approvals, selectedIds, onSelectedIdsChange, onApprove, onEdit, onReject, onViewImage, onDownloadPdf, isBulkApproving }) {
  const [activeId, setActiveId] = useState(null);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [itemIndex, setItemIndex] = useState(0);
  const [mobileTab, setMobileTab] = useState('record');
  useEffect(() => { if (!approvals.some((approval) => approval.id === activeId)) setActiveId(approvals[0]?.id || null); }, [approvals, activeId]);
  const active = approvals.find((approval) => approval.id === activeId) || approvals[0];
  useEffect(() => setItemIndex(0), [active?.id]);
  const queue = approvals.filter((approval) => (filter === 'all' || approval.type === filter) && `${approval.id} ${nameFor(approval)} ${approval.submitted_by_name || ''}`.toLowerCase().includes(search.toLowerCase()));
  const selectable = queue.filter((approval) => approval.type !== 'ie1_huid_sale');
  const toggleAll = () => onSelectedIdsChange(selectedIds.length === selectable.length && selectable.length ? [] : selectable.map((approval) => approval.id));
  const toggle = (id) => onSelectedIdsChange(selectedIds.includes(id) ? selectedIds.filter((value) => value !== id) : [...selectedIds, id]);
  if (!active) return <div className="py-20 text-center"><CheckCircle2 className="mx-auto mb-3 text-[hsl(var(--success))]" size={34} /><p className="font-semibold">No pending approvals</p></div>;
  return <div className="overflow-hidden border border-stone-200 bg-white shadow-sm dark:border-white/10 dark:bg-stone-900 xl:h-[calc(100vh-190px)] xl:min-h-[620px]"><div className="grid xl:h-full xl:grid-cols-[264px_minmax(270px,0.88fr)_minmax(360px,1.25fr)_minmax(284px,0.86fr)]">
    <aside className="border-b border-stone-200 bg-stone-50 dark:border-white/10 dark:bg-stone-950 xl:overflow-y-auto xl:border-b-0 xl:border-r"><div className="border-b border-stone-200 p-3 dark:border-white/10"><div className="mb-2 flex justify-between"><p className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-500 dark:text-stone-400">Approval queue</p><span className="bg-stone-200 px-1.5 py-0.5 text-[10px] font-bold dark:bg-white/10">{approvals.length}</span></div><label className="flex h-9 items-center gap-2 border border-stone-200 bg-white px-2 text-stone-500 dark:text-stone-400 dark:border-white/10 dark:bg-stone-900"><Search size={14} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search supplier or ID" className="min-w-0 flex-1 bg-transparent text-xs outline-none" /></label><div className="mt-2 flex gap-1 overflow-x-auto">{[{ id: 'all', label: 'All' }, { id: 'jewellery_entry', label: 'Jewellery' }, { id: 'settlement', label: 'Settlement' }, { id: 'supplier_return', label: 'Return' }, { id: 'ie1_huid_sale', label: 'HUID' }].map((entry) => <button type="button" key={entry.id} onClick={() => setFilter(entry.id)} className={`shrink-0 border px-2 py-1 text-[10px] font-semibold ${filter === entry.id ? 'border-stone-800 bg-stone-800 text-white dark:border-white dark:bg-white dark:text-stone-100' : 'border-stone-200 bg-white text-stone-600 dark:border-white/10 dark:bg-transparent dark:text-stone-300'}`}>{entry.label}</button>)}</div></div>{selectable.length > 0 && <button type="button" onClick={toggleAll} className="flex w-full items-center gap-2 border-b border-stone-200 px-3 py-2 text-left text-[11px] font-semibold dark:border-white/10">{selectedIds.length === selectable.length ? <CheckCircle2 size={14} className="text-[hsl(var(--success))]" /> : <span className="h-3.5 w-3.5 border border-stone-400" />} {selectedIds.length ? `${selectedIds.length} selected` : `Select visible (${selectable.length})`}</button>}<div>{queue.map((approval) => { const [kind, tone] = typeInfo(approval); const restricted = approval.type === 'ie1_huid_sale'; return <div key={approval.id} className={`flex gap-2 border-b border-stone-200 px-3 py-3 dark:border-white/[0.06] ${approval.id === active.id ? 'border-l-2 border-l-emerald-600 bg-[hsl(var(--success)/0.1)] pl-2.5 dark:bg-[hsl(var(--success)/0.1)]' : 'hover:bg-white dark:hover:bg-white/[0.03]'}`}><button type="button" disabled={restricted} onClick={() => toggle(approval.id)} className="mt-0.5 h-4 w-4 shrink-0 disabled:opacity-40">{restricted ? <AlertTriangle size={14} className="text-[#7A591D] dark:text-[#C89B4B]" /> : selectedIds.includes(approval.id) ? <CheckCircle2 size={15} className="text-[hsl(var(--success))]" /> : <span className="block h-3.5 w-3.5 border border-stone-400" />}</button><button type="button" onClick={() => setActiveId(approval.id)} className="min-w-0 flex-1 text-left"><span className={`inline-block border px-1.5 py-0.5 text-[9px] font-bold uppercase ${tone}`}>{kind}</span><FirmBadge firmId={approval.firm_id} /><p className="mt-1 truncate text-xs font-bold">{nameFor(approval)}</p><p className="mt-0.5 flex justify-between gap-2 text-[10px] text-stone-500 dark:text-stone-400"><span className="truncate">{approval.id.slice(-8)} · {approval.submitted_by_name || approval.submitted_by}</span><span className="font-mono text-stone-700 dark:text-stone-300">{amountFor(approval)}</span></p></button></div>; })}</div></aside>
    <div className={`border-b border-stone-200 dark:border-white/10 xl:overflow-y-auto xl:border-b-0 xl:border-r ${mobileTab !== 'record' ? 'hidden xl:block' : ''}`}><div className="border-b border-stone-200 px-4 py-3 dark:border-white/10"><p className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-500 dark:text-stone-400">Record context</p><p className="mt-1 text-sm font-bold">{active.id}</p><p className="mt-1 text-xs text-stone-500 dark:text-stone-400">Submitted by {active.submitted_by_name || active.submitted_by} · {when(active.submitted_at)}</p></div><div className="px-4 py-3"><Row label="Supplier / customer" value={nameFor(active)} />{active.data.entry_date && <Row label="Entry date" value={when(active.data.entry_date)} />}{active.data.notes && <div className="mt-3 border-l-2 border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 px-3 py-2 text-xs text-[#7A591D] dark:bg-[#B58A3A]/15 dark:text-[#E9D9B4]"><span className="font-bold">Note: </span>{active.data.notes}</div>}{active.data.return_notes && <div className="mt-3 border-l-2 border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 px-3 py-2 text-xs text-[#7A591D] dark:bg-[#B58A3A]/15 dark:text-[#E9D9B4]"><span className="font-bold">Return note: </span>{active.data.return_notes}</div>}</div><RecordDetails approval={active} itemIndex={itemIndex} setItemIndex={setItemIndex} onViewImage={onViewImage} /></div>
    <div className={`border-b border-stone-200 dark:border-white/10 xl:overflow-y-auto xl:border-b-0 xl:border-r ${mobileTab !== 'document' ? 'hidden xl:block' : ''}`}><Evidence approval={active} onViewImage={onViewImage} onDownloadPdf={onDownloadPdf} /></div>
    <div className={`flex flex-col bg-white dark:bg-stone-900 xl:overflow-y-auto ${mobileTab !== 'verify' ? 'hidden xl:flex' : ''}`}><div className="px-4 py-4"><Title>Review Decision</Title><div className="flex gap-2 border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] px-3 py-2 text-xs text-[hsl(var(--success))] dark:border-[hsl(var(--success)/0.3)] dark:bg-[hsl(var(--success)/0.1)]"><ShieldCheck size={16} className="shrink-0" /><span>Review submitted evidence and figures before approving. Automated checks do not replace your verification.</span></div></div><PrintedFields approval={active} /><div className="mt-auto border-t border-stone-200 bg-white p-3 dark:border-white/10 dark:bg-stone-900"><div className="grid grid-cols-2 gap-2"><button type="button" disabled={active.type === 'ie1_huid_sale'} onClick={() => onEdit(active)} className="flex items-center justify-center gap-1.5 border border-stone-300 px-3 py-2 text-xs font-bold disabled:opacity-40 dark:border-white/15"><Edit3 size={13} /> Edit & approve</button><button type="button" onClick={() => onApprove(active)} className="flex items-center justify-center gap-1.5 bg-[hsl(var(--success))] px-3 py-2 text-xs font-bold text-white hover:bg-[hsl(var(--success))]"><CheckCircle2 size={13} /> Approve</button></div><button type="button" onClick={() => onReject(active)} className="mt-2 flex w-full items-center justify-center gap-1.5 border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] px-3 py-2 text-xs font-bold text-destructive hover:bg-[hsl(var(--destructive)/0.08)] dark:border-[hsl(var(--destructive)/0.3)] dark:bg-[hsl(var(--destructive)/0.1)]"><XCircle size={13} /> Reject with reason</button>{selectedIds.length > 0 && <button type="button" disabled={isBulkApproving} onClick={() => onApprove(null, selectedIds)} className="mt-2 flex w-full items-center justify-center gap-1.5 border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] px-3 py-2 text-xs font-bold text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)] disabled:opacity-50 dark:border-[hsl(var(--success)/0.3)] dark:bg-[hsl(var(--success)/0.1)]"><CheckCircle2 size={13} /> {isBulkApproving ? 'Approving...' : `Approve selected (${selectedIds.length})`}</button>}</div></div>
  </div><div className="flex border-t border-stone-200 bg-white p-2 dark:border-white/10 dark:bg-stone-900 xl:hidden">{[{ id: 'record', label: 'Record', Icon: FileText }, { id: 'document', label: 'Document', Icon: Eye }, { id: 'verify', label: 'Verify', Icon: ShieldCheck }].map(({ id, label, Icon }) => <button type="button" key={id} onClick={() => setMobileTab(id)} className={`flex flex-1 items-center justify-center gap-1 py-2 text-xs font-bold ${mobileTab === id ? 'text-[hsl(var(--success))] dark:text-[hsl(var(--success))]' : 'text-stone-500 dark:text-stone-400'}`}><Icon size={13} /> {label}</button>)}</div></div>;
}
