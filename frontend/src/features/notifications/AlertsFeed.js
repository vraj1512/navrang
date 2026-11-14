import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Bell, CheckCheck, RefreshCw, ExternalLink, Zap } from 'lucide-react';
import { get, post } from '../../utils/api';

const timeAgo = (d) => {
  if (!d) return '';
  const t = new Date(d).getTime();
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

/**
 * Alerts tab — wires the push notification feed into the Notification Center:
 * GET /notifications/feed, GET /notifications/feed/unread-count,
 * POST /notifications/feed/mark-read, POST /notifications/trigger-refresh (admin).
 * Previously the feed only existed as transient toast cards.
 */
export default function AlertsFeed({ isAdmin }) {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [feed, count] = await Promise.all([
        get('/notifications/feed', { params: { limit: 50 } }),
        get('/notifications/feed/unread-count'),
      ]);
      setItems(feed.data?.items || []);
      setUnread(count.data?.count || 0);
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Could not load alerts');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const markAllRead = async () => {
    try {
      await post('/notifications/feed/mark-read', { all: true });
      setItems(prev => prev.map(i => ({ ...i, read: true })));
      setUnread(0);
      toast.success('All alerts marked read');
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Could not mark read');
    }
  };

  const openItem = async (item) => {
    if (!item.read) {
      post('/notifications/feed/mark-read', { ids: [item.id] }).catch(() => {});
      setItems(prev => prev.map(i => (i.id === item.id ? { ...i, read: true } : i)));
      setUnread(u => Math.max(0, u - 1));
    }
    if (item.url) navigate(item.url);
  };

  const triggerRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await post('/notifications/trigger-refresh', {});
      toast.success('Reminder jobs ran — feed refreshed');
      await load();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Refresh failed');
    } finally {
      setRefreshing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16 gap-3 text-stone-500 dark:text-stone-400">
        <RefreshCw size={24} className="animate-spin" />
        <span className="text-sm">Loading alerts…</span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm text-stone-600 dark:text-stone-300">
          <span className="font-semibold text-stone-900 dark:text-white">{unread}</span> unread of {items.length} alerts
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <button
              onClick={triggerRefresh}
              disabled={refreshing}
              className="flex items-center gap-1.5 rounded-lg bg-[#F1ECE3] dark:bg-[#2A231D] px-3 py-1.5 text-xs font-semibold text-[#5C4A3F] dark:text-[#CBBBA9] hover:bg-[#E9D9B4]/60 transition-colors disabled:opacity-50"
              title="Run reminder jobs now (admin)"
            >
              <Zap size={12} className={refreshing ? 'animate-pulse' : ''} /> {refreshing ? 'Running…' : 'Run reminder jobs'}
            </button>
          )}
          <button
            onClick={markAllRead}
            disabled={unread === 0}
            className="flex items-center gap-1.5 rounded-lg bg-[#5C0E1B] px-3 py-1.5 text-xs font-semibold text-[#F7F0E2] hover:bg-[#7A1F2E] transition-colors disabled:opacity-40"
          >
            <CheckCheck size={12} /> Mark all read
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center py-16 gap-2 text-stone-500 dark:text-stone-400">
          <Bell size={32} className="text-[#B58A3A]" />
          <p className="text-sm font-medium">No alerts yet</p>
          <p className="text-xs">Payment dues, order updates and approvals will appear here.</p>
        </div>
      ) : items.map(item => (
        <button
          key={item.id}
          onClick={() => openItem(item)}
          className={`w-full text-left bg-white dark:bg-white/[0.03] rounded-card border overflow-hidden flex shadow-card transition-colors hover:bg-[#FBF8F1] dark:hover:bg-white/[0.06] ${
            item.read ? 'border-[#E7DCC6] dark:border-[#3A2F26]' : 'border-[#B58A3A]/50 dark:border-[#C89B4B]/40'
          }`}
        >
          <div className={`w-1 flex-shrink-0 ${item.read ? 'bg-[#E7DCC6] dark:bg-[#3A2F26]' : 'bg-[#B58A3A]'}`} />
          <div className="flex-1 p-4 flex items-start gap-3">
            <div className={`w-9 h-9 rounded-xl flex-shrink-0 grid place-items-center ${item.read ? 'bg-[#F1ECE3] dark:bg-[#2A231D]' : 'bg-[#E9D9B4]/50 dark:bg-[#B58A3A]/15'}`}>
              <Bell size={15} className="text-[#7A591D] dark:text-[#C89B4B]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h3 className={`text-sm truncate ${item.read ? 'font-medium text-stone-700 dark:text-stone-300' : 'font-bold text-stone-900 dark:text-white'}`}>{item.title}</h3>
                {!item.read && <span className="h-2 w-2 rounded-full bg-[#B58A3A] flex-shrink-0" aria-label="unread" />}
              </div>
              {item.body && <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 line-clamp-2">{item.body}</p>}
              <div className="mt-1 text-[11px] text-stone-400 dark:text-stone-500">{timeAgo(item.created_at)}</div>
            </div>
            {item.url && <ExternalLink size={13} className="text-stone-400 dark:text-stone-500 flex-shrink-0 mt-1" />}
          </div>
        </button>
      ))}
    </div>
  );
}