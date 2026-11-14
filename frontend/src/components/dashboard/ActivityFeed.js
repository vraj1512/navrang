import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import {
  Package, Sparkles, HandCoins, PackageX, CheckSquare,
  TrendingUp, ShoppingCart, RefreshCw, Inbox,
} from 'lucide-react';
import './ActivityFeed.css';

/**
 * Live activity list — real backend data, refreshed every 30s.
 *
 * Two presentation modes:
 *  - compact (default when embedded in the Dashboard's narrow right column):
 *    no card chrome or second heading, rows sized for ~300px so titles are
 *    readable instead of clipping to "Jewel…".
 *  - full: standalone card with its own header (kept for wide placements).
 */
const ActivityFeed = ({ limit = 5, compact = true }) => {
  const navigate = useNavigate();
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const aliveRef = useRef(true);

  const fetchActivities = async () => {
    try {
      setLoading(true);
      const response = await get(`/analytics/recent-activity?limit=${Math.max(limit, 10)}`);
      if (!aliveRef.current) return;
      const rows = (response.data?.activity || []).map(item => {
        let icon = Package;
        let tone = 'text-[#5C4A3F] dark:text-[#CBBBA9]';
        let path = '/ledger';
        switch (item.type) {
          case 'entry':
            icon = Sparkles;
            path = item.supplier_id ? `/ledger?supplier=${item.supplier_id}&entry=${item.id}` : '/ledger';
            break;
          case 'settlement':
            icon = HandCoins;
            tone = 'text-[hsl(var(--success))]';
            path = item.supplier_id ? `/ledger?supplier=${item.supplier_id}&settlement=${item.id}` : '/ledger';
            break;
          case 'order':
            icon = ShoppingCart;
            path = `/orders/${item.id}`;
            break;
          case 'return':
            icon = PackageX;
            tone = 'text-destructive';
            path = '/supplier-returns';
            break;
          case 'approval':
            icon = CheckSquare;
            tone = 'text-[#7A591D] dark:text-[#C89B4B]';
            path = '/notifications';
            break;
          case 'sale':
            icon = TrendingUp;
            tone = 'text-[hsl(var(--success))]';
            path = '/invoices';
            break;
          default:
            break;
        }
        return { id: item.id, icon, tone, title: item.description, timestamp: new Date(item.date), path };
      });
      setActivities(rows);
      setFailed(false);
    } catch {
      if (aliveRef.current) setFailed(true);
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    aliveRef.current = true;
    fetchActivities();
    const interval = setInterval(fetchActivities, 30000);
    return () => { aliveRef.current = false; clearInterval(interval); };
  }, []); // limit is fixed per placement

  const relative = (ts) => {
    const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diff < 60) return `${diff}s`;
    if (diff < 3600) return `${Math.floor(diff / 60)}m`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
    return `${Math.floor(diff / 86400)}d`;
  };

  const rows = activities.slice(0, limit);

  const list = failed && rows.length === 0 ? (
    <div className="py-6 text-center">
      <p className="text-xs text-muted-foreground">Could not load activity</p>
      <button onClick={fetchActivities} className="mt-2 text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B] hover:opacity-80">
        Try again
      </button>
    </div>
  ) : rows.length === 0 && !loading ? (
    <div className="py-6 text-center text-muted-foreground">
      <Inbox className="mx-auto mb-2 h-5 w-5 opacity-60" />
      <p className="text-xs">No recent activity</p>
    </div>
  ) : (
    <div className="m-stagger activity-feed-list space-y-1">
      {rows.map(a => {
        const Icon = a.icon;
        return (
          <button
            key={a.id}
            onClick={() => navigate(a.path)}
            className="group flex w-full items-start gap-2.5 rounded-xl px-2 py-2 text-left transition-colors hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D]"
            title={a.title}
          >
            <span className={`mt-0.5 grid h-7 w-7 flex-shrink-0 place-items-center rounded-lg bg-[#F1ECE3] dark:bg-[#2A231D] ${a.tone}`}>
              <Icon className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs leading-snug text-foreground line-clamp-2">{a.title}</span>
            </span>
            <span className="mt-0.5 flex-shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">{relative(a.timestamp)}</span>
          </button>
        );
      })}
    </div>
  );

  const footer = (
    <div className="mt-2 flex items-center justify-between border-t border-border pt-2">
      <button
        onClick={() => navigate('/notifications')}
        className="text-[11px] font-semibold text-[#7A591D] transition-opacity hover:opacity-80 dark:text-[#C89B4B]"
      >
        View all activity →
      </button>
      <button
        onClick={fetchActivities}
        disabled={loading}
        className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted disabled:opacity-50"
        aria-label="Refresh activity"
        title="Refresh now"
      >
        <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
      </button>
    </div>
  );

  if (compact) {
    return (
      <div>
        {loading && rows.length === 0 ? (
          <div className="space-y-1.5">{[1, 2, 3].map(i => <div key={i} className="h-10 animate-pulse rounded-xl bg-muted" />)}</div>
        ) : list}
        {footer}
      </div>
    );
  }

  return (
    <div className="rounded-card border border-border bg-card p-4">
      <div className="mb-3 flex items-center gap-2">
        <TrendingUp className="h-4 w-4 text-[#7A591D] dark:text-[#C89B4B]" />
        <h2 className="font-display text-base font-semibold text-foreground">Live activity</h2>
        <span className="ml-auto text-[10px] font-medium text-muted-foreground">Auto-refresh · 30s</span>
      </div>
      {list}
      {footer}
    </div>
  );
};

export default ActivityFeed;