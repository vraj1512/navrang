import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, TrendingUp, AlertTriangle, Wallet } from 'lucide-react';
import { get } from '../../utils/api';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

/**
 * Receivables strip — wires GET /analytics/finance-metrics (built for the
 * finance hub, never used). Complements the cash-book summary above it with
 * installment collections, receivables and overdue counts.
 */
export default function FinancePulse({ firmId }) {
  const navigate = useNavigate();
  const [m, setM] = useState(null);

  useEffect(() => {
    let alive = true;
    get('/analytics/finance-metrics', { params: { firm_id: firmId } })
      .then(res => { if (alive) setM(res.data || null); })
      .catch(() => { /* strip is optional */ });
    return () => { alive = false; };
  }, [firmId]);

  if (!m) return null;

  const cards = [
    { label: 'EMI collected today', value: inr(m.today_collections), Icon: TrendingUp, cls: 'text-[hsl(var(--success))]', to: '/customer-installments' },
    { label: 'Pending receivables', value: inr(m.pending_receivables), Icon: Wallet, cls: 'text-[#7A591D] dark:text-[#C89B4B]', to: '/customer-installments' },
    { label: 'Overdue installments', value: m.overdue_installments ?? 0, Icon: AlertTriangle, cls: m.overdue_installments > 0 ? 'text-destructive' : 'text-stone-700 dark:text-stone-300', to: '/customer-installments' },
    { label: 'Reminders due today', value: m.today_reminders ?? 0, Icon: CalendarClock, cls: 'text-[#7A591D] dark:text-[#C89B4B]', to: '/payment-reminders' },
  ];

  return (
    <div>
      <h3 className="text-xs font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider mb-2">Receivables &amp; Installments</h3>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map(({ label, value, Icon, cls, to }) => (
          <button
            key={label}
            onClick={() => navigate(to)}
            className="bg-card rounded-card shadow-card border border-[#E7DCC6] dark:border-[#3A2F26] p-4 text-left hover:border-[#B58A3A]/60 transition-colors"
          >
            <div className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
              <Icon size={13} className={cls} /> {label}
            </div>
            <div className={`text-xl font-bold mt-1 tabular-nums ${cls}`}>{value}</div>
            <div className="text-[10px] text-stone-400 dark:text-stone-500 mt-0.5">{m.active_plans ?? 0} active plans</div>
          </button>
        ))}
      </div>
    </div>
  );
}