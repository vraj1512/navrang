import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get, put, getApiFirmId, getApiFirmToken } from '../utils/api';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import {
  ArrowLeft, Download, Share2, CheckCircle2, Clock, Truck,
  Package, MapPin, Calendar, X, RefreshCw
} from 'lucide-react';

const STATUS_COLORS = {
  open: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] border-border',
  dispatched: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border-[#D9C9A8] dark:border-[#4A3D2A]',
  received: 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] border-[hsl(var(--success)/0.3)]',
  closed: 'bg-stone-100 text-stone-600 dark:text-stone-300 border-stone-200',
};

const STATUS_NEXT = {
  open: 'dispatched',
  dispatched: 'received',
};

const fmtDate = (iso) => {
  if (!iso) return '—';
  try { return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch { return iso.slice(0, 16).replace('T', ' '); }
};

const fmtWt = (v) => parseFloat(v || 0).toFixed(3);

export default function ChallanDetail() {
  const { challanId } = useParams();
  const navigate = useNavigate();

  const [challan, setChallan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closeForm, setCloseForm] = useState({ return_date: '', return_notes: '', items_returned: [] });
  const [closing, setClosing] = useState(false);

  const fetchChallan = async () => {
    setLoading(true);
    try {
      const r = await get(`/challans/${challanId}`);
      const c = r.data || {};
      setChallan(c);
      // Pre-fill close form with item stubs
      setCloseForm(f => ({
        ...f,
        return_date: new Date().toISOString().split('T')[0],
        items_returned: (c.items || []).map((item, idx) => ({
          item_idx: idx,
          returned_weight: item.net_weight || 0,
          finished_description: '',
        })),
      }));
    } catch {
      toast.error('Failed to load challan');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchChallan(); }, [challanId]);

  const advanceStatus = async () => {
    const next = STATUS_NEXT[challan.status];
    if (!next) return;
    setUpdatingStatus(true);
    try {
      const r = await put(`/challans/${challanId}`, { status: next });
      setChallan(r.data || {});
      toast.success(`Status updated to ${next}`);
    } catch {
      toast.error('Failed to update status');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleClose = async () => {
    setClosing(true);
    try {
      const r = await put(`/challans/${challanId}/close`, closeForm);
      setChallan(r.data || {});
      setShowCloseModal(false);
      toast.success('Challan closed — goods received');
    } catch (e) {
      toast.error(e?.sanitizedMessage || 'Failed to close challan');
    } finally {
      setClosing(false);
    }
  };

  // Build firm-aware query string for window.open() PDF downloads.
  // IE1 mode requires firm_token in the URL because cookies don't carry the
  // X-Firm-Token header that axios normally injects.
  const firmQuery = () => {
    const fid = getApiFirmId();
    const ftok = getApiFirmToken();
    return fid === 'IE1' ? `?firm_id=IE1&firm_token=${encodeURIComponent(ftok)}` : '';
  };

  const downloadPDF = () => {
    const url = `${process.env.REACT_APP_BACKEND_URL}/api/challans/${challanId}/pdf${firmQuery()}`;
    window.open(url, '_blank');
  };

  const shareWhatsApp = () => {
    if (!challan) return;
    const phone = challan.consignee_contact || '';
    const pdfUrl = `${process.env.REACT_APP_BACKEND_URL}/api/challans/${challanId}/pdf${firmQuery()}`;
    const items = (challan.items || []).map(i => `• ${i.description} (${i.purity}) — ${fmtWt(i.net_weight)}g NW`).join('\n');
    const msg = encodeURIComponent(
      `Dear ${challan.consignee_name},\n\n` +
      `Please find Delivery Challan ${challan.challan_number} dated ${new Date(challan.challan_date).toLocaleDateString('en-IN')} ` +
      `from Navrang Jewellers.\n\n` +
      `Purpose: ${challan.purpose}${challan.purpose_detail ? ` — ${challan.purpose_detail}` : ''}\n\n` +
      `Items:\n${items}\n\n` +
      `Download PDF: ${pdfUrl}\n\n` +
      `This is a legally valid document under CGST Rule 55. Kindly confirm receipt by scanning the QR code on the PDF.\n\n` +
      `— Navrang Jewellers, Junagadh`
    );
    // Normalise phone: strip non-digits, drop leading 91 if already present, then prefix 91
    let digits = (phone || '').replace(/\D/g, '');
    if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(2);
    const url = digits ? `https://wa.me/91${digits}?text=${msg}` : `https://wa.me/?text=${msg}`;
    window.open(url, '_blank');
  };

  if (loading) {
    return (
      <AppLayout>
        <div className="flex justify-center py-20">
          <RefreshCw className="h-6 w-6 animate-spin text-[#7A591D] dark:text-[#C89B4B]" />
        </div>
        <BottomNavigation />
      </AppLayout>
    );
  }

  if (!challan) return null;

  const totalNW = (challan.items || []).reduce((s, i) => s + (parseFloat(i.net_weight) || 0), 0);
  const totalVal = (challan.items || []).reduce((s, i) => s + (parseFloat(i.taxable_value) || 0), 0);
  const canAdvance = !!STATUS_NEXT[challan.status];
  const canClose = ['dispatched', 'received'].includes(challan.status);

  return (
    <AppLayout>
      <div className="min-h-screen bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-card border-b border-[#D9C9A8] dark:border-stone-700 px-4 py-3">
          <div className="max-w-2xl mx-auto flex items-center gap-3">
            <button onClick={() => navigate('/challan')} className="p-1.5 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="flex-1 min-w-0">
              <h1 className="font-display text-lg font-bold text-stone-900 dark:text-white font-mono">{challan.challan_number}</h1>
              <p className="text-xs text-stone-500 dark:text-stone-400">{challan.consignee_name}</p>
            </div>
            <span className={`text-xs font-bold px-3 py-1 rounded-full border capitalize ${STATUS_COLORS[challan.status] || STATUS_COLORS.open}`}>
              {challan.status}
            </span>
          </div>
        </div>

        <div className="max-w-2xl mx-auto px-4 py-4 space-y-4 pb-24">
          {/* Action buttons */}
          <div className="flex gap-2 flex-wrap">
            <button onClick={downloadPDF}
              className="flex items-center gap-1.5 bg-[#B58A3A] hover:bg-[#9C7530] text-white text-sm font-semibold px-4 py-2 rounded-xl">
              <Download className="h-4 w-4" /> Download PDF (3 Copies)
            </button>
            <button onClick={shareWhatsApp}
              className="flex items-center gap-1.5 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white text-sm font-semibold px-4 py-2 rounded-xl">
              <Share2 className="h-4 w-4" /> Share WhatsApp
            </button>
            {canAdvance && (
              <button onClick={advanceStatus} disabled={updatingStatus}
                className="flex items-center gap-1.5 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] text-sm font-semibold px-4 py-2 rounded-xl disabled:opacity-50">
                <Truck className="h-4 w-4" />
                Mark as {STATUS_NEXT[challan.status]}
              </button>
            )}
            {canClose && (
              <button onClick={() => setShowCloseModal(true)}
                className="flex items-center gap-1.5 bg-stone-700 hover:bg-stone-800 text-white text-sm font-semibold px-4 py-2 rounded-xl">
                <CheckCircle2 className="h-4 w-4" /> Receive & Close
              </button>
            )}
          </div>

          {/* Summary card */}
          <div className="bg-white dark:bg-stone-800 rounded-card border border-stone-100 dark:border-stone-700 p-4 space-y-3 shadow-card">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div><span className="text-xs text-stone-500 dark:text-stone-400">Date & Time</span><p className="font-medium dark:text-white">{fmtDate(challan.challan_date)}</p></div>
              <div><span className="text-xs text-stone-500 dark:text-stone-400">Purpose</span><p className="font-medium dark:text-white">{challan.purpose}{challan.purpose_detail ? ` — ${challan.purpose_detail}` : ''}</p></div>
              <div><span className="text-xs text-stone-500 dark:text-stone-400">Consignee GSTIN</span><p className="font-medium dark:text-white">{challan.consignee_gstin || '—'}</p></div>
              <div><span className="text-xs text-stone-500 dark:text-stone-400">Place of Supply</span><p className="font-medium dark:text-white">{challan.place_of_supply}</p></div>
              {challan.consignee_address && <div className="col-span-2"><span className="text-xs text-stone-500 dark:text-stone-400">Address</span><p className="font-medium dark:text-white text-sm">{challan.consignee_address}</p></div>}
              {challan.expected_return_date && <div><span className="text-xs text-stone-500 dark:text-stone-400 flex items-center gap-1"><Calendar className="h-3 w-3" />Expected Return</span><p className="font-medium text-[#7A591D] dark:text-[#C89B4B]">{challan.expected_return_date}</p></div>}
            </div>
          </div>

          {/* Items */}
          <div className="bg-white dark:bg-stone-800 rounded-card border border-stone-100 dark:border-stone-700 overflow-hidden shadow-card">
            <div className="px-4 py-3 border-b dark:border-stone-700">
              <span className="font-bold text-stone-900 dark:text-white flex items-center gap-2">
                <Package className="h-4 w-4 text-[#7A591D] dark:text-[#C89B4B]" />
                Items — {(challan.items || []).length} · {totalNW.toFixed(3)} g NW
              </span>
            </div>
            <div className="divide-y dark:divide-stone-700">
              {(challan.items || []).map((item, idx) => (
                <div key={idx} className="px-4 py-3">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="font-medium text-sm text-stone-900 dark:text-white">{item.description}</p>
                      <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">{item.purity} · HSN {item.hsn}</p>
                    </div>
                    <div className="text-right text-xs">
                      <p className="font-semibold text-stone-700 dark:text-stone-300">GW {fmtWt(item.gross_weight)}g</p>
                      <p className="text-stone-500 dark:text-stone-400">NW {fmtWt(item.net_weight)}g</p>
                    </div>
                  </div>
                  {item.taxable_value > 0 && (
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">Taxable value: ₹{parseFloat(item.taxable_value).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</p>
                  )}
                </div>
              ))}
              <div className="px-4 py-3 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]">
                <div className="flex justify-between text-sm font-bold">
                  <span className="text-stone-700 dark:text-stone-300">Total</span>
                  <div className="text-right">
                    <span className="text-stone-900 dark:text-white">{totalNW.toFixed(3)} g NW</span>
                    {totalVal > 0 && <span className="ml-3 text-[#7A591D] dark:text-[#C89B4B]">₹{totalVal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Logistics */}
          {(challan.vehicle_number || challan.driver_name || challan.security_seal) && (
            <div className="bg-white dark:bg-stone-800 rounded-card border border-stone-100 dark:border-stone-700 p-4 shadow-card">
              <h3 className="font-bold text-sm text-stone-900 dark:text-white mb-3 flex items-center gap-2">
                <Truck className="h-4 w-4 text-[#7A591D] dark:text-[#C89B4B]" /> Logistics
              </h3>
              <div className="grid grid-cols-2 gap-2 text-sm">
                {challan.vehicle_number && <div><span className="text-xs text-stone-500 dark:text-stone-400">Vehicle</span><p className="font-medium dark:text-white">{challan.vehicle_number}</p></div>}
                {challan.driver_name && <div><span className="text-xs text-stone-500 dark:text-stone-400">Driver</span><p className="font-medium dark:text-white">{challan.driver_name}</p></div>}
                {challan.driver_id && <div><span className="text-xs text-stone-500 dark:text-stone-400">DL/Aadhaar</span><p className="font-medium dark:text-white">{challan.driver_id}</p></div>}
                {challan.transporter_gstin && <div><span className="text-xs text-stone-500 dark:text-stone-400">Transporter GSTIN</span><p className="font-medium dark:text-white">{challan.transporter_gstin}</p></div>}
                {challan.security_seal && <div><span className="text-xs text-stone-500 dark:text-stone-400">Security Seal</span><p className="font-medium text-[#7A591D] dark:text-[#C89B4B]">{challan.security_seal}</p></div>}
              </div>
            </div>
          )}

          {/* Geo-tag */}
          {challan.issue_latitude && (
            <div className="bg-white dark:bg-stone-800 rounded-card border border-stone-100 dark:border-stone-700 p-4 flex items-center gap-3 shadow-card">
              <MapPin className="h-4 w-4 text-[#7A591D] dark:text-[#C89B4B] shrink-0" />
              <div>
                <p className="text-xs text-stone-500 dark:text-stone-400">Issued from (GPS)</p>
                <p className="text-sm font-medium dark:text-white">{challan.issue_latitude.toFixed(6)}, {challan.issue_longitude?.toFixed(6)}</p>
              </div>
            </div>
          )}

          {/* Reconciliation result if closed */}
          {challan.status === 'closed' && challan.return_date && (
            <div className="bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] border border-[hsl(var(--success)/0.3)] rounded-card p-4">
              <h3 className="font-bold text-sm text-[hsl(var(--success))] mb-2 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4" /> Goods Received
              </h3>
              <p className="text-sm text-[hsl(var(--success))]">Return date: {challan.return_date}</p>
              {challan.return_notes && <p className="text-sm text-[hsl(var(--success))] mt-1">{challan.return_notes}</p>}
              {(challan.items_returned || []).length > 0 && (
                <div className="mt-2 space-y-1">
                  {challan.items_returned.map((r, i) => {
                    const orig = (challan.items || [])[r.item_idx];
                    const sentNW = parseFloat(orig?.net_weight || 0);
                    const retNW = parseFloat(r.returned_weight || 0);
                    const wastage = sentNW > 0 ? ((sentNW - retNW) / sentNW * 100).toFixed(2) : 0;
                    return (
                      <div key={i} className="text-xs text-[hsl(var(--success))]">
                        Item {r.item_idx + 1}: Sent {sentNW.toFixed(3)}g → Received {retNW.toFixed(3)}g (wastage {wastage}%)
                        {r.finished_description && <span className="ml-2 text-[hsl(var(--success))]">"{r.finished_description}"</span>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Close/Reconcile Modal */}
      {showCloseModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end md:items-center justify-center p-4">
          <div className="bg-white dark:bg-stone-800 w-full max-w-md rounded-card shadow-card-lg p-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-stone-900 dark:text-white">Receive & Close Challan</h3>
              <button onClick={() => setShowCloseModal(false)}><X className="h-5 w-5 text-stone-500 dark:text-stone-400" /></button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-stone-600 dark:text-stone-400 block mb-1">Return Date *</label>
                <input type="date" value={closeForm.return_date}
                  onChange={e => setCloseForm(f => ({ ...f, return_date: e.target.value }))}
                  className="w-full px-3 py-2.5 border border-stone-200 dark:border-stone-600 rounded-xl text-sm dark:bg-stone-700 dark:text-white"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-stone-600 dark:text-stone-400 block mb-1">Notes</label>
                <textarea value={closeForm.return_notes}
                  onChange={e => setCloseForm(f => ({ ...f, return_notes: e.target.value }))}
                  rows={2} placeholder="Any notes about the return…"
                  className="w-full px-3 py-2.5 border border-stone-200 dark:border-stone-600 rounded-xl text-sm dark:bg-stone-700 dark:text-white resize-none"
                />
              </div>

              {/* Per-item actual weight returned */}
              {(challan.items || []).map((item, idx) => (
                <div key={idx} className="bg-stone-50 dark:bg-stone-700 rounded-xl p-3 space-y-2">
                  <p className="text-xs font-semibold text-stone-600 dark:text-stone-400">
                    Item {idx + 1}: {item.description} (sent {fmtWt(item.net_weight)}g NW)
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-xs text-stone-500 dark:text-stone-400 block mb-1">Returned NW (g)</label>
                      <input type="number" step="0.001" min="0"
                        value={closeForm.items_returned[idx]?.returned_weight ?? ''}
                        onChange={e => setCloseForm(f => {
                          const ir = [...f.items_returned];
                          ir[idx] = { ...ir[idx], item_idx: idx, returned_weight: e.target.value };
                          return { ...f, items_returned: ir };
                        })}
                        className="w-full px-2 py-1.5 border border-stone-200 dark:border-stone-600 rounded-lg text-sm dark:bg-stone-600 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-stone-500 dark:text-stone-400 block mb-1">Finished goods description</label>
                      <input type="text"
                        value={closeForm.items_returned[idx]?.finished_description ?? ''}
                        onChange={e => setCloseForm(f => {
                          const ir = [...f.items_returned];
                          ir[idx] = { ...ir[idx], item_idx: idx, finished_description: e.target.value };
                          return { ...f, items_returned: ir };
                        })}
                        placeholder="e.g. 14 Payal rings"
                        className="w-full px-2 py-1.5 border border-stone-200 dark:border-stone-600 rounded-lg text-sm dark:bg-stone-600 dark:text-white"
                      />
                    </div>
                  </div>
                  {closeForm.items_returned[idx]?.returned_weight && (
                    <p className="text-xs text-[#7A591D] dark:text-[#C89B4B]">
                      Wastage: {(parseFloat(item.net_weight) - parseFloat(closeForm.items_returned[idx].returned_weight || 0)).toFixed(3)}g
                      ({((parseFloat(item.net_weight) - parseFloat(closeForm.items_returned[idx].returned_weight || 0)) / parseFloat(item.net_weight) * 100).toFixed(2)}%)
                    </p>
                  )}
                </div>
              ))}

              <div className="flex gap-2 pt-2">
                <button onClick={handleClose} disabled={closing || !closeForm.return_date}
                  className="flex-1 py-3 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white rounded-xl text-sm font-bold disabled:opacity-50">
                  {closing ? 'Closing…' : 'Confirm Receipt & Close'}
                </button>
                <button onClick={() => setShowCloseModal(false)}
                  className="px-4 py-3 border border-stone-200 dark:border-stone-600 rounded-xl text-sm dark:text-stone-300">
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <BottomNavigation />
    </AppLayout>
  );
}
