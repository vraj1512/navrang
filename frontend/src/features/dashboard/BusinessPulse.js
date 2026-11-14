import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { HeartPulse, Package, ClipboardCheck, Wallet } from 'lucide-react';
import { get } from '../../utils/api';

/**
 * Business pulse strip — wires GET /analytics/health-score and
 * GET /analytics/pending-counts (both built for HomeDashboard, never used).
 * Renders nothing until data arrives; each pill deep-links to its queue.
 */
export default function BusinessPulse({ firmId }) {
  const navigate = useNavigate();
  const [health, setHealth] = useState(null);
  const [counts, setCounts] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      get('/analytics/health-score', { params: { firm_id: firmId } }).catch(() => null),
      get('/analytics/pending-counts', { params: { firm_id: firmId } }).catch(() => null),
    ]).then(([h, c]) => {
      if (!alive) return;
      if (h?.data?.score != null) setHealth(h.data.score);
      if (c?.data) setCounts(c.data);
    });
    return () => { alive = false; };
  }, [firmId]);

  if (health == null && !counts) return null;

  const tone = health >= 85 ? 'text-[hsl(var(--success))]' : health >= 65 ? 'text-[hsl(var(--warning))]' : 'text-destructive';
  const pills = [
    health != null && {
      key: 'health', label: 'Business health', value: `${health}`, Icon: HeartPulse,
      cls: tone, onClick: () => navigate('/business-insights'),
    },
    counts?.orders > 0 && {
      key: 'orders', label: 'Orders open', value: counts.orders, Icon: Package,
      cls: 'text-[#7A591D] dark:text-[#C89B4B]', onClick: () => navigate('/orders'),
    },
    counts?.operations > 0 && {
      key: 'ops', label: 'Approvals', value: counts.operations, Icon: ClipboardCheck,
      cls: 'text-[#7A591D] dark:text-[#C89B4B]', onClick: () => navigate('/approvals'),
    },
    counts?.finance > 0 && {
      key: 'fin', label: 'Overdue EMI', value: counts.finance, Icon: Wallet,
      cls: 'text-destructive', onClick: () => navigate('/customer-installments'),
    },
  ].filter(Boolean);

  if (!pills.length) return null;

  return (
    <div className="flex gap-2 flex-wrap m-stagger">
      {pills.map(({ key, label, value, Icon, cls, onClick }) => (
        <button
          key={key}
          onClick={onClick}
          className="px-3 sm:px-3.5 py-2 min-w-[76px] sm:min-w-[88px] rounded-xl bg-muted border border-border text-left hover:border-[#B58A3A]/60 transition-colors"
        >
          <div className="flex items-center gap-1 text-[8px] sm:text-[9px] font-medium tracking-[0.1em] uppercase text-muted-foreground">
            <Icon size={10} className={cls} /> {label}
          </div>
          <div className={`text-[20px] sm:text-[22px] font-semibold leading-tight tabular-nums mt-0.5 ${cls}`}>{value}</div>
        </button>
      ))}
    </div>
  );
}