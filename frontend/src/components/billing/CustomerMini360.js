import React, { useState, useEffect, useRef } from 'react';
import { get } from '../../utils/api';
import { ShoppingBag, Wallet, TrendingUp, Loader2 } from 'lucide-react';

const fmt = n => (n||0).toLocaleString('en-IN',{maximumFractionDigits:0});

export default function CustomerMini360({ customerId, onAdvanceFound }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const cbRef = useRef(onAdvanceFound);
  cbRef.current = onAdvanceFound;

  useEffect(() => {
    if (!customerId) { setData(null); return; }
    let cancelled = false;
    const go = async () => {
      setLoading(true);
      try {
        const r = await get(`/billing/customer-mini360/${customerId}`);
        const d = r.data || r;
        if (!cancelled) {
          setData(d);
          if (d.advance_balance > 0 && cbRef.current) cbRef.current(d.advance_balance);
        }
      } catch (err) { console.error('CustomerMini360 fetch error:', err); if (!cancelled) setData(null); }
      finally { if (!cancelled) setLoading(false); }
    };
    go();
    return () => { cancelled = true; };
  }, [customerId]);

  if (!customerId) return null;
  if (loading) return (
    <div className="bg-white rounded-xl border border-slate-100 p-3 flex items-center justify-center">
      <Loader2 size={16} className="animate-spin text-slate-400" />
      <span className="text-xs text-slate-400 ml-2">Loading history...</span>
    </div>
  );
  if (!data?.found) return null;

  return (
    <div className="bg-gradient-to-r from-emerald-50 to-white rounded-xl border border-emerald-100 p-3">
      <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Customer History</span>
      <div className="grid grid-cols-3 gap-2 mt-2">
        <div className="text-center">
          <ShoppingBag size={14} className="text-emerald-600 mx-auto mb-1" />
          <div className="text-sm font-bold text-slate-800">{data.purchase_count}</div>
          <div className="text-[9px] text-slate-500">Purchases</div>
        </div>
        <div className="text-center">
          <TrendingUp size={14} className="text-emerald-600 mx-auto mb-1" />
          <div className="text-sm font-bold text-slate-800">₹{fmt(data.total_purchases)}</div>
          <div className="text-[9px] text-slate-500">Lifetime</div>
        </div>
        <div className="text-center">
          <Wallet size={14} className={`mx-auto mb-1 ${data.advance_balance > 0 ? 'text-amber-500' : 'text-slate-400'}`} />
          <div className={`text-sm font-bold ${data.advance_balance > 0 ? 'text-amber-600' : 'text-slate-400'}`}>₹{fmt(data.advance_balance)}</div>
          <div className="text-[9px] text-slate-500">Advance</div>
        </div>
      </div>
      {data.recent_invoices?.length > 0 && (
        <div className="mt-2 pt-2 border-t border-emerald-100">
          <span className="text-[9px] text-slate-500">Recent:</span>
          {data.recent_invoices.map((inv, i) => (
            <div key={i} className="flex justify-between text-[10px] mt-0.5">
              <span className="text-slate-500">{inv.invoice_number} · {inv.items_count} items</span>
              <span className="font-semibold text-slate-700">₹{fmt(inv.grand_total)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
