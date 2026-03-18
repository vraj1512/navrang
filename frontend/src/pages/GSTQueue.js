import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, put, del } from '../utils/api';
import { Loader2, ChevronUp, ChevronDown, Lock, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import BillingPipeline from '../components/billing/BillingPipeline';

function fmtINR(n) { return (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }

export default function GSTQueue() {
  const navigate = useNavigate();
  const [queue, setQueue] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchQueue = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get('/invoices/queue');
      setQueue(res.data || res || []);
    } catch { toast.error('Failed to load queue'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchQueue(); }, [fetchQueue]);

  const moveUp = (idx) => {
    if (idx === 0) return;
    const newQueue = [...queue];
    [newQueue[idx - 1], newQueue[idx]] = [newQueue[idx], newQueue[idx - 1]];
    setQueue(newQueue);
  };

  const moveDown = (idx) => {
    if (idx >= queue.length - 1) return;
    const newQueue = [...queue];
    [newQueue[idx], newQueue[idx + 1]] = [newQueue[idx + 1], newQueue[idx]];
    setQueue(newQueue);
  };

  const saveOrder = async () => {
    try {
      const ids = queue.map(q => q.id);
      await put('/invoices/queue/reorder', ids);
      toast.success('Queue order saved');
    } catch { toast.error('Failed to save order'); }
  };

  const finalizeInvoice = async (invoiceId) => {
    try {
      const res = await put(`/invoices/${invoiceId}/finalize`);
      const data = res.data || res;
      toast.success(`Finalized: ${data.invoice_number}`);
      fetchQueue();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to finalize');
    }
  };

  const deleteFromQueue = async (invoiceId) => {
    if (!window.confirm('Delete this pending bill?')) return;
    try {
      await del(`/invoices/${invoiceId}`);
      toast.success('Deleted');
      fetchQueue();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to delete');
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-blue-50 p-4" style={{ fontFamily: "'Inter', sans-serif" }}>
      <BillingPipeline active="gst" />
      <div className="flex items-center justify-between px-4 py-2">
        <span className="bg-emerald-100 text-emerald-700 text-xs font-medium px-3 py-1 rounded-full">
          {queue.length} pending
        </span>
        <div className="flex items-center gap-2">
          <button onClick={() => navigate('/pos')}
            className="text-xs font-medium px-3 py-1.5 rounded-lg text-white"
            style={{ background: 'linear-gradient(135deg, #10B981, #059669)' }}>
            + New Invoice
          </button>
          {queue.length > 1 && (
            <button onClick={saveOrder}
              className="text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 ml-1">
              Save Order
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="max-w-2xl mx-auto">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="animate-spin text-slate-400" size={24} />
          </div>
        ) : queue.length === 0 ? (
          <div className="bg-white rounded-xl shadow-sm p-12 text-center">
            <div className="text-4xl mb-3">#</div>
            <p className="text-sm font-semibold text-slate-600">No estimates in queue</p>
            <p className="text-xs text-slate-400 mt-2 max-w-xs mx-auto">
              Go to POS, fill in customer + items, then click <b>"Save as Estimate"</b> instead of "Generate Invoice".
              Estimates appear here for reordering before finalizing.
            </p>
            <div className="flex gap-2 justify-center mt-4">
              <button onClick={() => navigate('/pos')} className="text-xs font-semibold text-white px-4 py-2 rounded-lg" style={{ background: 'linear-gradient(135deg, #10B981, #059669)' }}>
                Go to POS
              </button>
              <button onClick={() => navigate('/invoices')} className="text-xs font-semibold text-slate-600 px-4 py-2 rounded-lg border border-slate-200">
                All Invoices
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {queue.map((inv, idx) => (
              <div key={inv.id || inv._id} className="bg-white rounded-xl shadow-sm p-4">
                <div className="flex items-center gap-3">
                  {/* Reorder controls */}
                  <div className="flex flex-col items-center gap-0.5 flex-shrink-0">
                    <button onClick={() => moveUp(idx)} disabled={idx === 0}
                      className="p-1 rounded hover:bg-slate-100 disabled:opacity-20 transition-colors">
                      <ChevronUp size={14} className="text-slate-500" />
                    </button>
                    <span className="text-xs font-bold text-emerald-600">#{idx + 1}</span>
                    <button onClick={() => moveDown(idx)} disabled={idx >= queue.length - 1}
                      className="p-1 rounded hover:bg-slate-100 disabled:opacity-20 transition-colors">
                      <ChevronDown size={14} className="text-slate-500" />
                    </button>
                  </div>

                  {/* Invoice details */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">Estimate</span>
                      <span className="text-sm font-bold text-slate-800 truncate">{inv.customer_name}</span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      {inv.items?.length || 0} items &middot; {String(inv.created_at || '').slice(0, 10)}
                      {inv.customer_whatsapp && ` \u00B7 ${inv.customer_whatsapp}`}
                    </p>
                  </div>

                  {/* Amount + Actions */}
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="text-sm font-bold text-emerald-600">{'\u20B9'}{fmtINR(inv.grand_total)}</span>
                    <button onClick={() => finalizeInvoice(inv.id || inv._id)}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg text-white"
                      style={{ background: 'linear-gradient(135deg, #10B981, #059669)' }}>
                      <Lock size={12} /> Finalize
                    </button>
                    <button onClick={() => deleteFromQueue(inv.id || inv._id)}
                      className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 transition-colors">
                      <Trash2 size={13} className="text-red-500" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Info + Links */}
        <div className="mt-6 space-y-1 text-xs text-slate-400 px-1">
          <p>Pending bills are saved estimates waiting to be finalized.</p>
          <p>Reorder to control the invoice number series. Finalize assigns NJ/1/INV/XXXXXX.</p>
          <p>You can delete pending bills or finalize them when ready.</p>
        </div>
        <div className="flex gap-2 mt-4">
          <button onClick={() => navigate('/invoices')} className="text-xs font-semibold text-emerald-600">View All Invoices →</button>
        </div>
      </div>
    </div>
  );
}
