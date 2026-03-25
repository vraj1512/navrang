import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronUp, ChevronDown, Lock, RefreshCw, FileText, Trash2, User, Plus } from 'lucide-react';
import { get, put, del } from '../utils/api';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import BillingPipeline from '../components/billing/BillingPipeline';

const fmt = n => `₹${(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

export default function GSTQueue() {
  const navigate = useNavigate();
  const [queue, setQueue] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null); // track which item is being finalized

  const fetchQueue = useCallback(async () => {
    try {
      setLoading(true);
      const res = await get('/invoices/queue');
      const data = res.data || res;
      setQueue(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error('Failed to load pending estimates');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchQueue(); }, [fetchQueue]);

  const moveUp = async (idx) => {
    if (idx <= 0) return;
    const arr = [...queue];
    [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
    setQueue(arr);
    // Persist new order
    try {
      await put('/invoices/queue/reorder', arr.map(q => q.id));
    } catch {
      toast.error('Failed to save order');
      fetchQueue();
    }
  };

  const moveDown = async (idx) => {
    if (idx >= queue.length - 1) return;
    const arr = [...queue];
    [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
    setQueue(arr);
    try {
      await put('/invoices/queue/reorder', arr.map(q => q.id));
    } catch {
      toast.error('Failed to save order');
      fetchQueue();
    }
  };

  const finalize = async (item) => {
    if (!window.confirm(`Finalize "${item.customer_name}"? This assigns a permanent invoice number.`)) return;
    setBusy(item.id);
    try {
      const res = await put(`/invoices/${item.id}/finalize`);
      const data = res.data || res;
      toast.success(`Finalized! ${data.invoice_number || ''}`);
      fetchQueue();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Failed to finalize');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (item) => {
    if (!window.confirm(`Delete estimate for "${item.customer_name}"? Cannot undo.`)) return;
    try {
      await del(`/invoices/${item.id}`);
      toast.success('Deleted');
      fetchQueue();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Failed to delete');
    }
  };

  const totalValue = queue.reduce((s, q) => s + (q.grand_total || 0), 0);
  const totalGST = queue.reduce((s, q) => {
    const tax = q.tax_details || {};
    return s + (tax.cgst_amount || 0) + (tax.sgst_amount || 0);
  }, 0);

  return (
    <AppLayout>
      <BillingPipeline active="gst" />

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-white">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center text-amber-600 text-sm font-bold">{queue.length}</div>
          <div>
            <h1 className="font-bold text-gray-900 text-xl">Pending Estimates</h1>
            <p className="text-sm text-gray-500">Reorder before finalizing to control invoice number series</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button onClick={fetchQueue} className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50">
            <RefreshCw size={16} className={`text-gray-600 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button onClick={() => navigate('/pos')} className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-semibold">
            <Plus size={16} /> New Invoice
          </button>
        </div>
      </div>

      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 bg-white border-b border-gray-100">
        <span className="font-bold text-gray-900 text-base">Pending Estimates</span>
        <div className="flex items-center gap-2">
          <button onClick={fetchQueue} className="w-9 h-9 border border-gray-200 rounded-xl flex items-center justify-center">
            <RefreshCw size={15} className={`text-gray-600 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Stats banner */}
      {queue.length > 0 && (
        <div className="bg-gradient-to-r from-amber-500 to-amber-600 px-4 md:px-6 py-2.5">
          <div className="flex items-center justify-between text-white">
            <span className="text-sm font-semibold">{queue.length} pending</span>
            <span className="text-sm font-medium">{fmt(totalValue)} value · {fmt(totalGST)} GST</span>
          </div>
        </div>
      )}

      <div className="px-4 md:px-6 py-4 pb-24 md:pb-8">
        {/* Loading */}
        {loading && queue.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-gray-400">
            <RefreshCw size={24} className="animate-spin mb-3" />
            <span className="text-sm">Loading queue...</span>
          </div>
        )}

        {/* Empty state */}
        {!loading && queue.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-gray-400">
            <FileText size={32} className="mb-3 opacity-50" />
            <span className="text-sm font-medium">No pending estimates</span>
            <span className="text-xs mt-1">Save an invoice as "Estimate" from POS to see it here</span>
          </div>
        )}

        {/* Queue items */}
        <div className="flex flex-col gap-3">
          {queue.map((item, idx) => (
            <div key={item.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="p-4">
                <div className="flex items-start gap-3">
                  {/* Rank + reorder */}
                  <div className="flex flex-col items-center gap-0.5 flex-shrink-0 pt-1">
                    <button onClick={() => moveUp(idx)} disabled={idx === 0} className="text-gray-400 hover:text-gray-700 disabled:opacity-30 p-0.5">
                      <ChevronUp size={16} />
                    </button>
                    <span className="text-xs font-bold text-gray-400 w-6 text-center">#{idx + 1}</span>
                    <button onClick={() => moveDown(idx)} disabled={idx === queue.length - 1} className="text-gray-400 hover:text-gray-700 disabled:opacity-30 p-0.5">
                      <ChevronDown size={16} />
                    </button>
                  </div>

                  {/* Details */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">Estimate</span>
                      <span className="font-bold text-gray-900 text-sm truncate">{item.customer_name || 'No name'}</span>
                    </div>
                    <div className="text-xs text-gray-500">
                      {(item.items || []).length} item{(item.items || []).length !== 1 ? 's' : ''}
                      {' · '}
                      {new Date(item.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      {item.customer_whatsapp && ` · ${item.customer_whatsapp}`}
                    </div>
                    {item.notes && <div className="text-xs text-gray-400 mt-0.5 truncate">{item.notes}</div>}
                  </div>

                  {/* Amount */}
                  <div className="text-right flex-shrink-0">
                    <div className="font-bold text-emerald-600 text-base">{fmt(item.grand_total)}</div>
                    {(item.tax_details?.cgst_amount || 0) + (item.tax_details?.sgst_amount || 0) > 0 && (
                      <div className="text-[10px] text-gray-400">
                        GST: {fmt((item.tax_details?.cgst_amount || 0) + (item.tax_details?.sgst_amount || 0))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 mt-3 pt-3 border-t border-gray-100">
                  <button
                    onClick={() => finalize(item)}
                    disabled={busy === item.id}
                    className="flex items-center gap-1.5 bg-gradient-to-r from-emerald-600 to-emerald-500 text-white px-3 py-1.5 rounded-lg text-xs font-semibold shadow-sm disabled:opacity-50"
                  >
                    <Lock size={11} /> {busy === item.id ? 'Finalizing...' : 'Finalize'}
                  </button>
                  <button onClick={() => remove(item)} className="flex items-center gap-1.5 bg-red-50 text-red-600 px-2.5 py-1.5 rounded-lg text-xs font-semibold">
                    <Trash2 size={11} /> Delete
                  </button>
                  {item.customer_id && (
                    <button onClick={() => navigate(`/customer/${item.customer_id}`)} className="flex items-center gap-1.5 bg-slate-100 text-slate-600 px-2.5 py-1.5 rounded-lg text-xs font-semibold">
                      <User size={11} /> Customer
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {queue.length > 0 && (
          <div className="mt-4 text-xs text-gray-400 text-center">
            Reorder estimates before finalizing to control invoice number series.
            <br />Finalize assigns a permanent NJ/1/INV/XXXXXX number.
          </div>
        )}
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
