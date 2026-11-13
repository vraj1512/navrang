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
    <div className="bg-white rounded-xl border border-stone-100 p-3 flex items-center justify-center">
      <Loader2 size={16} className="animate-spin text-stone-500 dark:text-stone-400" />
      <span className="text-xs text-stone-500 dark:text-stone-400 ml-2">Loading history...</span>
    </div>
  );
  if (!data?.found) return null;

  return (
    <div className="bg-[hsl(var(--success)/0.08)] rounded-xl border border-[hsl(var(--success)/0.3)] p-3">
      <span className="text-[10px] font-bold text-[hsl(var(--success))] uppercase tracking-wider">Customer History</span>
      <div className="grid grid-cols-3 gap-2 mt-2">
        <div className="text-center">
          <ShoppingBag size={14} className="text-[hsl(var(--success))] mx-auto mb-1" />
          <div className="text-sm font-bold text-stone-800 dark:text-stone-100">{data.purchase_count}</div>
          <div className="text-[9px] text-stone-500 dark:text-stone-400">Purchases</div>
        </div>
        <div className="text-center">
          <TrendingUp size={14} className="text-[hsl(var(--success))] mx-auto mb-1" />
          <div className="text-sm font-bold text-stone-800 dark:text-stone-100">₹{fmt(data.total_purchases)}</div>
          <div className="text-[9px] text-stone-500 dark:text-stone-400">Lifetime</div>
        </div>
        <div className="text-center">
          <Wallet size={14} className={`mx-auto mb-1 ${data.advance_balance > 0 ? 'text-[#9C7530] dark:text-[#C89B4B]' : 'text-stone-500 dark:text-stone-400'}`} />
          <div className={`text-sm font-bold ${data.advance_balance > 0 ? 'text-[#9C7530] dark:text-[#C89B4B]' : 'text-stone-500 dark:text-stone-400'}`}>₹{fmt(data.advance_balance)}</div>
          <div className="text-[9px] text-stone-500 dark:text-stone-400">Advance</div>
        </div>
      </div>
      {data.recent_invoices?.length > 0 && (
        <div className="mt-2 pt-2 border-t border-[hsl(var(--success)/0.3)]">
          <span className="text-[9px] text-stone-500 dark:text-stone-400">Recent:</span>
          {data.recent_invoices.map((inv, i) => (
            <div key={i} className="flex justify-between text-[10px] mt-0.5">
              <span className="text-stone-500 dark:text-stone-400">{inv.invoice_number} · {inv.items_count} items</span>
              <span className="font-semibold text-stone-700 dark:text-stone-300">₹{fmt(inv.grand_total)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
