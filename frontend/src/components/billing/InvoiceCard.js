import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import imageCompression from 'browser-image-compression';
import { get, put, del, postFormData } from '../../utils/api';
import { toast } from 'sonner';
import { Printer, Award, Link2, ChevronDown, Trash2, Lock, Share2, Clock, CircleCheck, XCircle, FileText, User, Plus, Pencil, CreditCard, Camera, Check, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

const STATUS = {
  Draft: { bg: 'bg-slate-100', text: 'text-slate-600', icon: Clock },
  Estimate: { bg: 'bg-amber-100', text: 'text-amber-700', icon: Clock },
  Finalized: { bg: 'bg-emerald-50', text: 'text-emerald-700', icon: CircleCheck },
  Cancelled: { bg: 'bg-red-50', text: 'text-red-600', icon: XCircle },
};
const fmt = n => (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });

export default function InvoiceCard({ invoice, onRefresh }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState(null);
  const [editPay, setEditPay] = useState(false);
  const [draftPays, setDraftPays] = useState([]);
  const fileInputRefs = useRef({});
  const PAY_MODES = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Old Gold Exchange'];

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
    try { await put(`/invoices/${invoice.id}/finalize`); toast.success('Finalized!'); onRefresh?.(); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Failed'); } finally { setBusy(false); }
  };
  const convert = async () => {
    setBusy(true);
    try { const r = await put(`/invoices/${invoice.id}/finalize`); toast.success(`Converted! ${(r.data||r).invoice_number}`); onRefresh?.(); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Failed'); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm('Delete? Cannot undo.')) return;
    try { await del(`/invoices/${invoice.id}`); toast.success('Deleted'); onRefresh?.(); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Failed'); }
  };
  const openEditPay = () => {
    const pays = (detail?.payments || []).map(p => ({
      method: p.method || p.mode || 'Cash',
      reference_number: p.reference_number || p.reference || '',
      amount: p.amount || 0,
    }));
    setDraftPays(pays.length ? pays : [{ method: 'Cash', reference_number: '', amount: invoice.grand_total || 0 }]);
    setEditPay(true);
  };
  const savePays = async () => {
    try {
      await put(`/invoices/${invoice.id}`, { payments: draftPays });
      toast.success('Payments updated');
      setEditPay(false);
      setDetail(null);
      onRefresh?.();
    } catch (e) { toast.error(e?.response?.data?.detail || 'Failed to update payments'); }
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

  const share = () => {
    const t = `Invoice: ${invoice.invoice_number||'Draft'}\nCustomer: ${invoice.customer_name}\nAmount: ₹${fmt(invoice.grand_total)}\n\nNavrang Jewellers\nOpp. COCO Bank, Choksi Bazar, Junagadh\n+91-9429420243`;
    navigator.share ? navigator.share({ title: `Invoice ${invoice.invoice_number}`, text: t }) : window.open(`https://wa.me/?text=${encodeURIComponent(t)}`, '_blank');
  };

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden">
      <div className="p-3.5 cursor-pointer" onClick={() => setOpen(!open)}>
        <div className="flex justify-between items-start">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-0.5">
              <span className="text-sm font-bold text-slate-900 truncate">{invoice.invoice_number || 'DRAFT'}</span>
              <span className={`text-[9px] font-semibold px-2 py-0.5 rounded-full flex items-center gap-1 ${s.bg} ${s.text}`}><SI size={9} />{invoice.status}</span>
            </div>
            <p className="text-xs text-slate-500 truncate">{invoice.customer_name}</p>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-[10px] text-slate-400">{new Date(invoice.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})} · {invoice.items_count || 0} item{(invoice.items_count || 0)!==1?'s':''}</span>
              {invoice.connected_bills?.length > 0 && <span className="text-[9px] px-1.5 py-0.5 bg-blue-50 text-blue-600 rounded flex items-center gap-0.5 font-semibold"><Link2 size={8}/>{invoice.connected_bills.length} linked</span>}
            </div>
          </div>
          <div className="text-right ml-3">
            <span className={`text-base font-bold ${invoice.status==='Finalized'?'text-emerald-600':'text-slate-800'}`}>₹{fmt(invoice.grand_total)}</span>
            {invoice.advance_amount > 0 && <p className="text-[10px] text-amber-600 font-medium">Adv: ₹{fmt(invoice.advance_amount)}</p>}
            <ChevronDown size={14} className={`text-slate-400 ml-auto mt-1 transition-transform ${open?'rotate-180':''}`}/>
          </div>
        </div>
      </div>
      {open && (
        <div className="px-3.5 pb-3 border-t border-slate-100 pt-2.5">
          <div className="flex flex-wrap gap-1.5">
            {invoice.status==='Finalized' && <>
              <Btn icon={Printer} label="Print" onClick={()=>window.open(`${process.env.REACT_APP_BACKEND_URL}/api/invoices/${invoice.id}/html`,'_blank')}/>
              <Btn icon={Share2} label="Share" onClick={share} color="green"/>
              <Btn icon={Award} label="Cert" onClick={()=>window.open(`${process.env.REACT_APP_BACKEND_URL}/api/invoices/${invoice.id}/certificate/0`,'_blank')}/>
              <Btn icon={CreditCard} label="Edit Pay" onClick={openEditPay} color="blue"/>
              <Btn icon={Pencil} label="Date" onClick={() => {
                const newDate = prompt('Enter new date (YYYY-MM-DD):', (invoice.created_at || '').slice(0, 10));
                if (newDate && /^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
                  put(`/invoices/${invoice.id}`, { created_at: newDate + 'T00:00:00+05:30' })
                    .then(() => { toast.success('Date updated'); onRefresh?.(); })
                    .catch(() => toast.error('Failed to update'));
                }
              }} />
              {user?.role === 'admin' && (
                <Btn icon={Pencil} label="Edit #" onClick={() => {
                  const n = prompt('New invoice number:', invoice.invoice_number || '');
                  if (n && n.trim()) {
                    put(`/invoices/${invoice.id}`, { invoice_number: n.trim() })
                      .then(() => { toast.success('Invoice number updated'); onRefresh?.(); })
                      .catch(e => toast.error(e?.response?.data?.detail || 'Failed'));
                  }
                }} />
              )}
              {user?.role === 'admin' && (
                <Btn icon={Link2} label="Swap #" color="blue" onClick={async () => {
                  const targetNum = prompt('Enter invoice number to swap with (e.g. NJ/1/INV/000012):');
                  if (!targetNum) return;
                  try {
                    const searchRes = await get(`/invoices/search?q=${encodeURIComponent(targetNum.trim())}`);
                    const results = searchRes.data || searchRes || [];
                    const target = results.find(inv => inv.invoice_number === targetNum.trim());
                    if (!target) { toast.error(`Invoice ${targetNum} not found`); return; }
                    if (!window.confirm(`Swap ${invoice.invoice_number} ↔ ${target.invoice_number}?`)) return;
                    const { post } = await import('../../utils/api');
                    await post(`/invoices/swap-numbers?invoice_id_a=${invoice.id}&invoice_id_b=${target.id}`, {});
                    toast.success(`Swapped: ${invoice.invoice_number} ↔ ${target.invoice_number}`);
                    onRefresh?.();
                  } catch(e) {
                    toast.error(e?.response?.data?.detail || 'Swap failed');
                  }
                }} />
              )}
              <Btn icon={Trash2} label="Delete" onClick={remove} color="red"/>
              {invoice.customer_id && <Btn icon={User} label="Customer" onClick={()=>navigate(`/customer/${invoice.customer_id}`)}/>}
              <Btn icon={Plus} label="New" onClick={()=>navigate('/pos')}/>
            </>}
            {invoice.status==='Draft' && <>
              <Btn icon={Lock} label="Finalize" onClick={finalize} color="emerald" loading={busy}/>
              <Btn icon={Pencil} label="Date" onClick={() => {
                const newDate = prompt('Enter new date (YYYY-MM-DD):', (invoice.created_at || '').slice(0, 10));
                if (newDate && /^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
                  put(`/invoices/${invoice.id}`, { created_at: newDate + 'T00:00:00+05:30' })
                    .then(() => { toast.success('Date updated'); onRefresh?.(); })
                    .catch(() => toast.error('Failed to update'));
                }
              }} />
              <Btn icon={Trash2} label="Delete" onClick={remove} color="red"/>
              {invoice.customer_id && <Btn icon={User} label="Customer" onClick={()=>navigate(`/customer/${invoice.customer_id}`)}/>}
              <Btn icon={Plus} label="New" onClick={()=>navigate('/pos')}/>
            </>}
            {invoice.status==='Estimate' && <>
              <Btn icon={FileText} label="→ Invoice" onClick={convert} color="emerald" loading={busy}/>
              <Btn icon={Pencil} label="Date" onClick={() => {
                const newDate = prompt('Enter new date (YYYY-MM-DD):', (invoice.created_at || '').slice(0, 10));
                if (newDate && /^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
                  put(`/invoices/${invoice.id}`, { created_at: newDate + 'T00:00:00+05:30' })
                    .then(() => { toast.success('Date updated'); onRefresh?.(); })
                    .catch(() => toast.error('Failed to update'));
                }
              }} />
              <Btn icon={Trash2} label="Delete" onClick={remove} color="red"/>
              {invoice.customer_id && <Btn icon={User} label="Customer" onClick={()=>navigate(`/customer/${invoice.customer_id}`)}/>}
              <Btn icon={Plus} label="New" onClick={()=>navigate('/pos')}/>
            </>}
          </div>
          {(invoice.discount_amount>0||invoice.advance_amount>0) && <div className="flex gap-3 mt-2 text-[10px]">
            {invoice.discount_amount>0 && <span className="text-red-500">Disc: -₹{fmt(invoice.discount_amount)}</span>}
            {invoice.advance_amount>0 && <span className="text-amber-600">Adv: -₹{fmt(invoice.advance_amount)}</span>}
          </div>}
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
                <div key={i} className="flex gap-1.5 items-center mb-1.5">
                  <select value={p.method} onChange={e => setDraftPays(prev => prev.map((x, j) => j === i ? { ...x, method: e.target.value } : x))}
                    className="border border-slate-200 rounded-lg px-2 py-1.5 text-[10px] bg-white focus:outline-none min-w-[90px]">
                    {PAY_MODES.map(m => <option key={m}>{m}</option>)}
                  </select>
                  <input value={p.reference_number} onChange={e => setDraftPays(prev => prev.map((x, j) => j === i ? { ...x, reference_number: e.target.value } : x))}
                    placeholder="Ref / UTR / TxnID" className="flex-1 border border-slate-200 rounded-lg px-2 py-1.5 text-[10px] focus:outline-none" />
                  <span className="text-[10px] font-semibold text-slate-700 whitespace-nowrap">₹{(p.amount || 0).toLocaleString('en-IN')}</span>
                </div>
              ))}
            </div>
          )}
          {detail?.items?.length > 0 && (
            <div className="mt-2 pt-2 border-t border-slate-100">
              {detail.items.map((item, idx) => (
                <div key={idx} className="flex items-center gap-2 py-1.5 text-[10px]">
                  <label className="cursor-pointer flex-shrink-0" title="Add/change photo">
                    {item.item_image
                      ? <img src={`${process.env.REACT_APP_BACKEND_URL}${item.item_image}`} alt="" className="w-9 h-9 rounded-lg object-cover border border-slate-200" />
                      : <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center border border-dashed border-slate-300 hover:bg-slate-200 transition-colors"><Camera size={12} className="text-slate-400"/></div>
                    }
                    <input type="file" accept="image/*" capture="environment" className="hidden"
                      ref={el => fileInputRefs.current[idx] = el}
                      onChange={e => { uploadItemImage(idx, e.target.files?.[0]); e.target.value = ''; }} />
                  </label>
                  <div className="flex-1 min-w-0">
                    <span className="text-slate-700 font-medium">{item.description}</span>
                    <span className="text-slate-400 ml-1">{item.purity} · {item.net_weight}g</span>
                    {item.huid && <span className="text-slate-400 font-mono ml-1">{item.huid}</span>}
                  </div>
                </div>
              ))}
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
    </div>
  );
}

function Btn({icon:I,label,onClick,color='slate',loading}){
  const c={slate:'bg-slate-100 text-slate-600',green:'bg-emerald-50 text-emerald-700',emerald:'bg-gradient-to-r from-emerald-600 to-emerald-500 text-white shadow-sm',red:'bg-red-50 text-red-600',blue:'bg-blue-50 text-blue-700'};
  return <button onClick={e=>{e.stopPropagation();onClick?.()}} disabled={loading} className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-semibold transition-all ${c[color]} ${loading?'opacity-50':''}`}><I size={11}/>{label}</button>;
}
