import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IndianRupee, Search, Receipt } from 'lucide-react';
import { toast } from 'sonner';
import { get } from '../../utils/api';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

/**
 * Today's order payments + quick lookup — wires:
 *  - GET /order-payments/today-summary
 *  - GET /order-payments/by-receipt/{receipt_number}
 *  - GET /orders/by-number/{order_number}
 * All three existed on the backend with no UI.
 */
export default function PaymentsToday({ firmId }) {
  const navigate = useNavigate();
  const [sum, setSum] = useState(null);
  const [q, setQ] = useState('');
  const [looking, setLooking] = useState(false);

  useEffect(() => {
    let alive = true;
    get('/order-payments/today-summary', { params: { firm_id: firmId } })
      .then(res => { if (alive) setSum(res.data || null); })
      .catch(() => { /* strip optional */ });
    return () => { alive = false; };
  }, [firmId]);

  const lookup = async (e) => {
    e?.preventDefault?.();
    const term = q.trim().toUpperCase();
    if (!term || looking) return;
    setLooking(true);
    try {
      // JC-… = Jama Chitti receipt; anything else treated as an order number.
      if (term.startsWith('JC-')) {
        const res = await get(`/order-payments/by-receipt/${encodeURIComponent(term)}`, { params: { firm_id: firmId } });
        const p = res.data;
        if (p?.order_id) {
          toast.success(`Receipt ${p.receipt_number}: ${inr(p.amount)} — opening order`);
          navigate(`/orders/${p.order_id}`);
        }
      } else {
        const res = await get(`/orders/by-number/${encodeURIComponent(term)}`, { params: { firm_id: firmId } });
        if (res.data?.id) navigate(`/orders/${res.data.id}`);
      }
    } catch (err) {
      toast.error(err?.response?.status === 404 ? `No match for "${term}"` : 'Lookup failed');
    } finally {
      setLooking(false);
    }
  };

  const methods = Object.entries(sum?.by_method || {});

  return (
    <div className="bg-card rounded-card shadow-card border border-[#E7DCC6] dark:border-[#3A2F26] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#E9D9B4]/50 dark:bg-[#3A2F1D] grid place-items-center flex-shrink-0">
            <IndianRupee size={16} className="text-[#7A591D] dark:text-[#C89B4B]" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-stone-900 dark:text-white">
              Payments today{sum ? ` — ${inr(sum.total_amount)}` : ''}
            </div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
              {sum
                ? `${sum.total_payments} payment(s)${methods.length ? ' · ' + methods.map(([m, v]) => `${m}: ${inr(v.amount)}`).join(' · ') : ''}`
                : 'Loading today\'s Jama collections…'}
            </div>
          </div>
        </div>
        <form onSubmit={lookup} className="flex items-center gap-2 flex-1 sm:flex-none min-w-[220px]">
          <div className="flex items-center gap-1.5 flex-1 rounded-xl border border-[#E7DCC6] dark:border-[#3A2F26] bg-white dark:bg-[#241C18] px-3 py-2">
            <Receipt size={14} className="text-stone-400 flex-shrink-0" />
            <input
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Receipt JC-… or order NJ-…"
              className="w-full bg-transparent text-sm outline-none text-stone-800 dark:text-stone-100 placeholder:text-stone-400"
              aria-label="Find receipt or order by number"
            />
          </div>
          <button
            type="submit"
            disabled={looking || !q.trim()}
            className="rounded-xl bg-[#5C0E1B] px-3 py-2 text-sm font-semibold text-[#F7F0E2] hover:bg-[#7A1F2E] transition-colors disabled:opacity-50 flex items-center gap-1.5"
          >
            <Search size={14} /> {looking ? '…' : 'Find'}
          </button>
        </form>
      </div>
    </div>
  );
}