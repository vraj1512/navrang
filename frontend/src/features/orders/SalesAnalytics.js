import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IndianRupee, TrendingUp, Users, AlertCircle } from 'lucide-react';
import { get } from '../../utils/api';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

/**
 * Server-side sales analytics — wires GET /orders/analytics/sales-report and
 * GET /orders/analytics/pending-collections (both existed with no UI).
 * The date range follows the report page's own range selector.
 */
export default function SalesAnalytics({ firmId, fromDate, toDate, rangeLabel }) {
  const navigate = useNavigate();
  const [sales, setSales] = useState(null);
  const [collections, setCollections] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const params = { firm_id: firmId };
    if (fromDate) params.start_date = fromDate;
    if (toDate) params.end_date = `${toDate}T23:59:59`;
    Promise.all([
      get('/orders/analytics/sales-report', { params }).catch(() => null),
      get('/orders/analytics/pending-collections', { params: { firm_id: firmId } }).catch(() => null),
    ]).then(([s, c]) => {
      if (!alive) return;
      setSales(s?.data || null);
      setCollections(c?.data || null);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [firmId, fromDate, toDate]);

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {[1, 2].map(i => (
          <div key={i} className="bg-card rounded-card shadow-card border border-[#E7DCC6] dark:border-[#3A2F26] p-5">
            <div className="h-4 w-40 bg-[#F1ECE3] dark:bg-[#2A231D] animate-pulse rounded mb-4" />
            <div className="space-y-2">{[1, 2, 3].map(j => <div key={j} className="h-10 bg-[#F1ECE3] dark:bg-[#2A231D] animate-pulse rounded" />)}</div>
          </div>
        ))}
      </div>
    );
  }

  const s = sales?.summary;
  const topCustomers = (sales?.top_customers || []).slice(0, 5);
  const pendingOrders = (collections?.orders || []).slice(0, 8);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Sales summary + top customers */}
      <div className="bg-card rounded-card shadow-card border border-[#E7DCC6] dark:border-[#3A2F26] p-4 sm:p-6">
        <h2 className="font-display text-base sm:text-lg font-semibold text-stone-900 dark:text-white mb-3 flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-[#7A591D] dark:text-[#C89B4B]" />
          Sales — {rangeLabel || 'selected range'}
        </h2>
        {s ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
              {[
                ['Orders', s.total_orders ?? 0],
                ['Sales', inr(s.total_sales)],
                ['Collected', inr(s.total_collected)],
                ['Collection %', `${s.collection_percentage ?? 0}%`],
              ].map(([l, v]) => (
                <div key={l} className="rounded-xl bg-[#FBF8F1] dark:bg-[#241C18] border border-[#F1ECE3] dark:border-[#3A2F26] px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase text-stone-500 dark:text-stone-400">{l}</div>
                  <div className="text-sm font-bold text-stone-900 dark:text-white tabular-nums">{v}</div>
                </div>
              ))}
            </div>
            {topCustomers.length > 0 && (
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-2 flex items-center gap-1.5">
                  <Users size={12} /> Top customers
                </div>
                <div className="space-y-1.5">
                  {topCustomers.map((c, i) => (
                    <div key={c.name || i} className="flex items-center justify-between rounded-lg px-3 py-2 bg-[#FBF8F1] dark:bg-[#241C18] text-sm">
                      <span className="truncate text-stone-700 dark:text-stone-300">
                        <span className="mr-2 text-[10px] font-bold text-[#B58A3A]">{i + 1}</span>
                        {c.name}
                        <span className="ml-2 text-[11px] text-stone-400">{c.order_count} orders</span>
                      </span>
                      <span className="font-semibold tabular-nums text-stone-900 dark:text-white">{inr(c.total_value)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="text-sm text-stone-500 dark:text-stone-400">Sales analytics unavailable for this range.</p>
        )}
      </div>

      {/* Pending collections */}
      <div className="bg-card rounded-card shadow-card border border-[#E7DCC6] dark:border-[#3A2F26] p-4 sm:p-6">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-base sm:text-lg font-semibold text-stone-900 dark:text-white flex items-center gap-2">
            <IndianRupee className="w-4 h-4 text-[#7A591D] dark:text-[#C89B4B]" />
            Pending Collections
          </h2>
          {collections && (
            <span className="text-xs font-semibold bg-[hsl(var(--warning)/0.1)] text-[hsl(var(--warning))] px-2.5 py-1 rounded-full">
              {inr(collections.total_pending_amount)} · {collections.pending_orders_count} orders
            </span>
          )}
        </div>
        {pendingOrders.length > 0 ? (
          <div className="space-y-1.5">
            {pendingOrders.map(o => (
              <button
                key={o.id}
                onClick={() => navigate(`/orders/${o.id}`)}
                className="w-full flex items-center justify-between rounded-lg px-3 py-2 bg-[#FBF8F1] dark:bg-[#241C18] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] transition-colors text-left text-sm"
              >
                <span className="min-w-0 truncate">
                  <span className="font-mono text-xs text-[#7A591D] dark:text-[#C89B4B] mr-2">{o.order_number}</span>
                  <span className="text-stone-700 dark:text-stone-300">{o.customer_name}</span>
                </span>
                <span className="flex items-center gap-2 flex-shrink-0">
                  <span className="text-[10px] text-stone-400">{Math.round(o.payment_percentage || 0)}% paid</span>
                  <span className="font-semibold tabular-nums text-destructive">{inr(o.balance_remaining)}</span>
                </span>
              </button>
            ))}
            {collections.pending_orders_count > pendingOrders.length && (
              <button onClick={() => navigate('/orders')} className="w-full text-center text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B] py-1.5 hover:underline">
                View all {collections.pending_orders_count} orders with balance →
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center py-8 gap-2 text-stone-500 dark:text-stone-400">
            <AlertCircle size={24} className="text-[hsl(var(--success))]" />
            <p className="text-sm">No pending order collections 🎉</p>
          </div>
        )}
      </div>
    </div>
  );
}