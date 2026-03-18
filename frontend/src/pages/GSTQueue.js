import React, { useState, useEffect, useCallback } from 'react';
import { get, put, post } from '../utils/api';
import { Loader2, ChevronUp, ChevronDown, Lock } from 'lucide-react';
import { toast } from 'sonner';

const TF = "'JetBrains Mono', monospace";
const GREEN = '#00D084';
const DARK = '#000000';
const BORDER = '#E0E0E0';
const GRAY = '#777777';
const LGRAY = '#888888';

function fmtINR(n) { return (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }

export default function GSTQueue() {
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

  return (
    <div className="min-h-[calc(100vh-64px)] flex flex-col" style={{ background: '#F5F5F5', fontFamily: TF }}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 sm:px-10 h-12" style={{ background: DARK }}>
        <div className="flex items-center gap-3">
          <span className="font-bold" style={{ color: GREEN }}>&gt;</span>
          <span className="text-sm font-medium text-white">gst_quotation_queue</span>
        </div>
        <span className="text-xs" style={{ color: GRAY }}>// estimates pending finalization</span>
      </div>

      <div className="max-w-4xl mx-auto w-full p-4 sm:p-8 space-y-4">
        {/* Stats bar */}
        <div className="flex items-center justify-between">
          <div className="text-xs" style={{ color: LGRAY }}>
            {queue.length} estimate{queue.length !== 1 ? 's' : ''} in queue
          </div>
          {queue.length > 1 && (
            <button onClick={saveOrder} className="text-xs font-bold px-4 py-2" style={{ background: DARK, color: GREEN }}>
              $ save_order --confirm
            </button>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="animate-spin" size={24} color={GRAY} />
          </div>
        ) : queue.length === 0 ? (
          <div className="bg-white border p-12 text-center" style={{ borderColor: BORDER }}>
            <div className="text-xs" style={{ color: LGRAY }}>// no estimates in queue</div>
            <div className="text-sm mt-2" style={{ color: GRAY }}>Create invoices and convert them to estimates to see them here.</div>
            <div className="text-xs mt-4 px-4 py-2 inline-block" style={{ background: '#f0f0f0', color: GRAY }}>
              $ POST /invoices/{'<id>'}/to-estimate
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {queue.map((inv, idx) => (
              <div key={inv.id || inv._id} className="bg-white border flex items-stretch" style={{ borderColor: BORDER }}>
                {/* Reorder controls */}
                <div className="flex flex-col border-r px-2 justify-center" style={{ borderColor: BORDER }}>
                  <button onClick={() => moveUp(idx)} disabled={idx === 0} className="p-1 disabled:opacity-20">
                    <ChevronUp size={14} />
                  </button>
                  <span className="text-[10px] text-center font-bold" style={{ color: GREEN }}>#{idx + 1}</span>
                  <button onClick={() => moveDown(idx)} disabled={idx >= queue.length - 1} className="p-1 disabled:opacity-20">
                    <ChevronDown size={14} />
                  </button>
                </div>

                {/* Invoice details */}
                <div className="flex-1 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] px-2 py-0.5 font-bold" style={{ background: '#fff3cd', color: '#856404' }}>[ESTIMATE]</span>
                    <span className="text-xs font-bold">{inv.customer_name}</span>
                  </div>
                  <div className="text-[10px] mt-1" style={{ color: LGRAY }}>
                    {inv.items?.length || 0} items :: created {String(inv.created_at || '').slice(0, 10)}
                    {inv.customer_whatsapp && ` :: ph:${inv.customer_whatsapp}`}
                  </div>
                </div>

                {/* Amount */}
                <div className="flex items-center px-4 border-l" style={{ borderColor: BORDER }}>
                  <span className="text-sm font-bold" style={{ color: GREEN }}>₹{fmtINR(inv.grand_total)}</span>
                </div>

                {/* Finalize button */}
                <button onClick={() => finalizeInvoice(inv.id || inv._id)}
                  className="flex items-center gap-2 px-4 border-l text-xs font-bold"
                  style={{ borderColor: BORDER, background: GREEN, color: DARK }}>
                  <Lock size={12} /> FINALIZE
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Info */}
        <div className="text-[10px] space-y-1 pt-4" style={{ color: '#aaa' }}>
          <div>// drag items to reorder the invoice series before filing</div>
          <div>// finalize assigns permanent NJ/1/INV/XXXXXX number</div>
          <div>// finalized invoices cannot be reordered</div>
        </div>
      </div>
    </div>
  );
}
