import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../contexts/AuthContext';
import { get, put } from '../../utils/api';
import { useSecondFirm } from '../../contexts/SecondFirmContext';
import {
  RefreshCw,
  AlertTriangle,
  Clock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  Hammer,
  Calendar,
  User,
  FileText,
  ExternalLink,
  Loader2
} from 'lucide-react';

/**
 * KarigarDashboard — Mobile-first work queue for artisans (karigar role).
 *
 * API note: Uses GET /orders/dashboard/by-karigar?karigar_id={userId}
 * This endpoint requires admin/staff role currently. If a karigar-specific
 * listing endpoint is added later (e.g. GET /orders/my-items), update
 * fetchMyItems() accordingly.
 *
 * Item action endpoints (karigar-allowed):
 *   Start working: PUT /orders/{orderId}/items/{itemId}/assign-karigar?karigar_id={userId}
 *   Mark done:     PUT /orders/{orderId}/items/{itemId}/complete
 */

// ─── Helpers ────────────────────────────────────────────────────────────────

const today = () => new Date().toISOString().split('T')[0];

const dueDateInfo = (dateStr) => {
  if (!dateStr) return { label: 'No date', color: 'text-stone-500 dark:text-stone-400', border: 'border-stone-200' };
  const due = new Date(dateStr.split('T')[0]);
  const now = new Date(today());
  const diffDays = Math.round((due - now) / 86400000);
  if (diffDays < 0)  return { label: `${Math.abs(diffDays)}d overdue`, color: 'text-destructive font-semibold',   border: 'border-[hsl(var(--destructive)/0.3)]',   bg: 'bg-[hsl(var(--destructive)/0.08)]' };
  if (diffDays === 0) return { label: 'Due today',                    color: 'text-[#7A591D] dark:text-[#C89B4B] font-semibold', border: 'border-[#D9C9A8] dark:border-[#4A3D2A]', bg: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]' };
  return              { label: `${diffDays}d left`,                   color: 'text-[hsl(var(--success))]',              border: 'border-[hsl(var(--success)/0.3)]', bg: 'bg-white' };
};

const firstNameOnly = (fullName) => {
  if (!fullName) return 'Customer';
  return fullName.split(' ')[0];
};

const formatItemType = (item) => {
  if (item.item_type === 'custom' && item.item_type_custom) return item.item_type_custom;
  const labels = {
    ring: 'Ring', bangle: 'Bangle', chain: 'Chain', necklace: 'Necklace',
    earring: 'Earring', pendant: 'Pendant', bracelet: 'Bracelet',
    mangalsutra: 'Mangalsutra', custom: 'Custom'
  };
  return labels[item.item_type] || item.item_type || 'Item';
};

// ─── Skeleton Cards ──────────────────────────────────────────────────────────

const SkeletonCard = () => (
  <div className="bg-card rounded-card border border-stone-100 p-4 animate-pulse shadow-card">
    <div className="h-5 bg-stone-200 rounded w-2/5 mb-3" />
    <div className="h-4 bg-stone-100 rounded w-3/5 mb-2" />
    <div className="h-4 bg-stone-100 rounded w-1/2 mb-4" />
    <div className="h-12 bg-stone-100 rounded-xl" />
  </div>
);

// ─── Confirm Dialog ──────────────────────────────────────────────────────────

const ConfirmDialog = ({ open, title, message, onConfirm, onCancel, loading }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/50 px-4 pb-safe">
      <div className="bg-card rounded-card shadow-card-lg w-full max-w-sm p-6">
        <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-2">{title}</h3>
        <p className="text-stone-600 dark:text-stone-300 text-sm mb-6">{message}</p>
        <div className="flex gap-3">
          <button
            onClick={onCancel}
            disabled={loading}
            className="flex-1 py-3 rounded-xl border border-stone-200 text-stone-700 dark:text-stone-300 font-semibold text-base active:bg-stone-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={loading}
            className="flex-1 py-3 rounded-xl bg-[hsl(var(--success))] text-white font-semibold text-base active:bg-[hsl(var(--success))] disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
};

// ─── Item Card ───────────────────────────────────────────────────────────────

const ItemCard = ({ item, onStartWork, onMarkDone, loadingItemId }) => {
  const navigate = useNavigate();
  const due = dueDateInfo(item.delivery_date);
  const isLoading = loadingItemId === item.item_id;
  const status = item.status; // pending | in_progress | completed

  return (
    <div className={`bg-white rounded-card border-2 ${due.border} shadow-card p-4 space-y-3`}>
      {/* Top row: item type + due date */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <div className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] p-2 rounded-xl flex-shrink-0">
            <Hammer className="h-5 w-5 text-[#7A591D] dark:text-[#C89B4B]" />
          </div>
          <div className="min-w-0">
            <p className="text-lg font-bold text-stone-900 dark:text-stone-100 leading-tight">{formatItemType(item)}</p>
            <p className="text-sm text-stone-500 dark:text-stone-400 font-medium">
              {item.purity} {item.weight ? `— ${item.weight}g` : ''}
            </p>
          </div>
        </div>
        <div className={`flex items-center gap-1 text-xs px-2 py-1 rounded-full flex-shrink-0 ${due.color} ${due.bg || 'bg-stone-50'}`}>
          <Calendar className="h-3 w-3" />
          <span>{due.label}</span>
        </div>
      </div>

      {/* Customer + order number */}
      <div className="flex items-center gap-4 text-sm">
        <div className="flex items-center gap-1.5 text-stone-600 dark:text-stone-300">
          <User className="h-3.5 w-3.5 flex-shrink-0" />
          <span className="font-medium">{firstNameOnly(item.customer_name)}</span>
        </div>
        {item.order_number && (
          <div className="flex items-center gap-1.5 text-stone-500 dark:text-stone-400">
            <FileText className="h-3.5 w-3.5 flex-shrink-0" />
            <span>{item.order_number}</span>
          </div>
        )}
      </div>

      {/* Design notes */}
      {item.description && (
        <p className="text-sm text-stone-600 dark:text-stone-300 leading-snug line-clamp-2 bg-stone-50 rounded-xl px-3 py-2">
          {item.description}
        </p>
      )}

      {/* Action buttons */}
      <div className="space-y-2 pt-1">
        {status === 'pending' && (
          <button
            onClick={() => onStartWork(item)}
            disabled={isLoading}
            className="w-full py-3.5 bg-[#B58A3A] hover:bg-[#B58A3A] active:bg-[#9C7530] text-white font-bold text-base rounded-xl transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {isLoading
              ? <><Loader2 className="h-4 w-4 animate-spin" /> Starting...</>
              : <><Clock className="h-4 w-4" /> Start Working</>
            }
          </button>
        )}

        {status === 'in_progress' && (
          <button
            onClick={() => onMarkDone(item)}
            disabled={isLoading}
            className="w-full py-3.5 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] active:bg-green-800 text-white font-bold text-base rounded-xl transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {isLoading
              ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving...</>
              : <><CheckCircle2 className="h-4 w-4" /> Mark as Done</>
            }
          </button>
        )}

        {status === 'completed' && (
          <div className="w-full py-3 bg-[hsl(var(--success)/0.08)] border border-[hsl(var(--success)/0.3)] text-[hsl(var(--success))] font-semibold text-base rounded-xl flex items-center justify-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            Completed
          </div>
        )}

        {/* View order — small text link */}
        {item.order_id && (
          <button
            onClick={() => navigate(`/orders/${item.order_id}`)}
            className="w-full py-2 text-sm text-stone-500 dark:text-stone-400 hover:text-[hsl(var(--success))] flex items-center justify-center gap-1.5 transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            View Full Order
          </button>
        )}
      </div>
    </div>
  );
};

// ─── Section Header ──────────────────────────────────────────────────────────

const SectionHeader = ({ label, count, colorClass, collapsed, onToggle }) => (
  <button
    onClick={onToggle}
    className={`w-full flex items-center justify-between px-4 py-3 rounded-xl ${colorClass} transition-colors`}
  >
    <div className="flex items-center gap-2">
      <span className="font-bold text-base">{label}</span>
      <span className="text-sm font-semibold opacity-80">({count})</span>
    </div>
    {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
  </button>
);

// ─── KPI Pill ────────────────────────────────────────────────────────────────

const KpiPill = ({ label, value, colorClass }) => (
  <div className={`flex-1 rounded-card p-3 text-center ${colorClass}`}>
    <p className="text-3xl font-black leading-none mb-1">{value}</p>
    <p className="text-xs font-semibold opacity-80 leading-tight">{label}</p>
  </div>
);

// ─── Main Component ──────────────────────────────────────────────────────────

const KarigarDashboard = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { currentFirmId } = useSecondFirm();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [loadingItemId, setLoadingItemId] = useState(null);

  // Confirm dialog state
  const [confirmDialog, setConfirmDialog] = useState({
    open: false, title: '', message: '', onConfirm: null, loading: false
  });

  // Collapsible sections
  const [completedCollapsed, setCompletedCollapsed] = useState(true);

  // ── Fetch items ──────────────────────────────────────────────────────────
  const fetchMyItems = useCallback(async () => {
    if (!user) return;
    try {
      setLoading(true);
      setError(null);

      // GET /orders/dashboard/by-karigar?karigar_id={userId}
      // This endpoint groups order items assigned to a specific karigar.
      // NOTE: Currently requires admin/staff role. If this page is accessed
      // by karigar role directly, backend should be updated to allow karigar
      // role with self-only access (karigar_id must match current_user.id).
      const response = await get(`/orders/dashboard/by-karigar?karigar_id=${user.id}&firm_id=${currentFirmId}`);

      // The response is an array of karigar groups. Since we're filtering by
      // karigar_id, there should be at most one group (our own).
      const groups = Array.isArray(response.data) ? response.data : [];
      const myGroup = groups.find(g => g.karigar_id === user.id);
      const rawItems = myGroup ? myGroup.items : [];

      // Flatten into a unified list with all needed fields
      setItems(rawItems);
    } catch (err) {
      console.error('KarigarDashboard: failed to fetch items', err);
      setError('Could not load your work. Tap to retry.');
    } finally {
      setLoading(false);
    }
  }, [user, currentFirmId]);

  useEffect(() => {
    fetchMyItems();
  }, [fetchMyItems]);

  // ── KPI calculations ─────────────────────────────────────────────────────
  const todayStr = today();

  const activeItems = items.filter(i => i.status !== 'completed');
  const doneToday = items.filter(i =>
    i.status === 'completed' &&
    i.production_completed_at &&
    i.production_completed_at.startsWith(todayStr)
  );
  const overdueItems = items.filter(i =>
    i.status !== 'completed' &&
    i.delivery_date &&
    i.delivery_date.split('T')[0] < todayStr
  );

  // ── Grouped sections ─────────────────────────────────────────────────────
  const urgentItems = overdueItems;
  const readyItems  = items.filter(i =>
    (i.status === 'pending' || i.status === 'in_progress') &&
    (!i.delivery_date || i.delivery_date.split('T')[0] >= todayStr)
  );
  const completedTodayItems = doneToday;

  // ── Actions ──────────────────────────────────────────────────────────────
  const handleStartWork = (item) => {
    setConfirmDialog({
      open: true,
      title: 'Start Working?',
      message: `Mark "${formatItemType(item)}" as in progress?`,
      loading: false,
      onConfirm: async () => {
        setConfirmDialog(d => ({ ...d, loading: true }));
        setLoadingItemId(item.item_id);
        try {
          // Assign karigar to item — this also moves item_status to in_progress
          await put(
            `/orders/${item.order_id}/items/${item.item_id}/assign-karigar?karigar_id=${user.id}`
          );
          toast.success('Started! Good luck.');
          setConfirmDialog(d => ({ ...d, open: false }));
          fetchMyItems();
        } catch (err) {
          toast.error('Could not start item. Please try again.');
          setConfirmDialog(d => ({ ...d, loading: false }));
        } finally {
          setLoadingItemId(null);
        }
      },
      onCancel: () => setConfirmDialog(d => ({ ...d, open: false }))
    });
  };

  const handleMarkDone = (item) => {
    setConfirmDialog({
      open: true,
      title: 'Mark as Done?',
      message: `Are you sure "${formatItemType(item)}" is fully completed? This will notify the shop.`,
      loading: false,
      onConfirm: async () => {
        setConfirmDialog(d => ({ ...d, loading: true }));
        setLoadingItemId(item.item_id);
        try {
          await put(`/orders/${item.order_id}/items/${item.item_id}/complete`);
          toast.success('Marked as done! Great work.');
          setConfirmDialog(d => ({ ...d, open: false }));
          fetchMyItems();
        } catch (err) {
          toast.error('Could not mark as done. Please try again.');
          setConfirmDialog(d => ({ ...d, loading: false }));
        } finally {
          setLoadingItemId(null);
        }
      },
      onCancel: () => setConfirmDialog(d => ({ ...d, open: false }))
    });
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-stone-50 pb-24">

      {/* Header */}
      <div className="bg-[#B58A3A] sticky top-0 z-10 shadow-lg">
        <div className="px-4 pt-4 pb-4">
          <div className="flex items-center justify-between mb-1">
            <button
              onClick={() => navigate('/')}
              className="text-white/80 hover:text-white p-1.5 -ml-1.5 rounded-xl active:bg-white/20"
              aria-label="Back to dashboard"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <button
              onClick={fetchMyItems}
              disabled={loading}
              className="text-white/80 hover:text-white p-1.5 -mr-1.5 rounded-xl active:bg-white/20 disabled:opacity-40"
              aria-label="Refresh"
            >
              <RefreshCw className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">My Work</h1>
            <p className="text-[#7A591D] dark:text-[#C89B4B] text-sm font-medium">
              Welcome, {user?.username || user?.full_name || 'Karigar'}
            </p>
          </div>
        </div>
      </div>

      {/* KPI Row */}
      <div className="px-4 py-4">
        <div className="flex gap-3">
          <KpiPill
            label="Active"
            value={loading ? '—' : activeItems.length}
            colorClass="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]"
          />
          <KpiPill
            label="Done Today"
            value={loading ? '—' : doneToday.length}
            colorClass="bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]"
          />
          <KpiPill
            label="Overdue"
            value={loading ? '—' : overdueItems.length}
            colorClass={overdueItems.length > 0 ? 'bg-[hsl(var(--destructive)/0.08)] text-destructive' : 'bg-stone-100 text-stone-500 dark:text-stone-400'}
          />
        </div>
      </div>

      {/* Content */}
      <div className="px-4 space-y-5">

        {/* Loading */}
        {loading && (
          <div className="space-y-3">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        )}

        {/* Error */}
        {!loading && error && (
          <button
            onClick={fetchMyItems}
            className="w-full bg-card border-2 border-[hsl(var(--destructive)/0.3)] rounded-card p-8 text-center shadow-card active:bg-[hsl(var(--destructive)/0.08)] transition-colors"
          >
            <AlertTriangle className="h-10 w-10 text-destructive mx-auto mb-3" />
            <p className="text-destructive font-semibold text-base mb-1">{error}</p>
            <p className="text-destructive text-sm">Tap to retry</p>
          </button>
        )}

        {/* Empty */}
        {!loading && !error && items.length === 0 && (
          <div className="bg-card border border-stone-100 rounded-card p-10 text-center shadow-card">
            <div className="w-16 h-16 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-full flex items-center justify-center mx-auto mb-4">
              <Hammer className="h-8 w-8 text-[#7A591D] dark:text-[#C89B4B]" />
            </div>
            <p className="text-stone-800 dark:text-stone-100 font-bold text-lg mb-2">No items assigned</p>
            <p className="text-stone-500 dark:text-stone-400 text-sm">Ask admin to assign work to you.</p>
          </div>
        )}

        {/* Urgent — Overdue */}
        {!loading && !error && urgentItems.length > 0 && (
          <div className="space-y-3">
            <SectionHeader
              label="Urgent — Overdue"
              count={urgentItems.length}
              colorClass="bg-[hsl(var(--destructive)/0.08)] text-destructive"
              collapsed={false}
              onToggle={() => {}} // always visible, no collapse
            />
            {urgentItems.map(item => (
              <ItemCard
                key={item.item_id}
                item={item}
                onStartWork={handleStartWork}
                onMarkDone={handleMarkDone}
                loadingItemId={loadingItemId}
              />
            ))}
          </div>
        )}

        {/* Ready to Work */}
        {!loading && !error && readyItems.length > 0 && (
          <div className="space-y-3">
            <SectionHeader
              label="Ready to Work"
              count={readyItems.length}
              colorClass="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]"
              collapsed={false}
              onToggle={() => {}}
            />
            {readyItems.map(item => (
              <ItemCard
                key={item.item_id}
                item={item}
                onStartWork={handleStartWork}
                onMarkDone={handleMarkDone}
                loadingItemId={loadingItemId}
              />
            ))}
          </div>
        )}

        {/* Completed Today — collapsible */}
        {!loading && !error && completedTodayItems.length > 0 && (
          <div className="space-y-3">
            <SectionHeader
              label="Completed Today"
              count={completedTodayItems.length}
              colorClass="bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]"
              collapsed={completedCollapsed}
              onToggle={() => setCompletedCollapsed(c => !c)}
            />
            {!completedCollapsed && completedTodayItems.map(item => (
              <ItemCard
                key={item.item_id}
                item={item}
                onStartWork={handleStartWork}
                onMarkDone={handleMarkDone}
                loadingItemId={loadingItemId}
              />
            ))}
          </div>
        )}

      </div>

      {/* Confirm Dialog */}
      <ConfirmDialog
        open={confirmDialog.open}
        title={confirmDialog.title}
        message={confirmDialog.message}
        loading={confirmDialog.loading}
        onConfirm={confirmDialog.onConfirm}
        onCancel={confirmDialog.onCancel}
      />
    </div>
  );
};

export default KarigarDashboard;
