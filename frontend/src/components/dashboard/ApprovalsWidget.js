import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post } from '../../utils/api';
import { toast } from 'sonner';
import { CheckCircle, XCircle, Sparkles, HandCoins, ArrowRight, RefreshCw, Bell } from 'lucide-react';
import FirmBadge from '../FirmBadge';

const fmtG = (n) => `${(n || 0).toFixed(2)}g`;
const timeAgo = (d) => {
  const s = Math.floor((Date.now() - new Date(d)) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const formatAmount = (data, type) => {
  if (type === 'settlement') {
    if (data.settlement_type === 'fine_metal') return `${(data.amount || 0).toFixed(2)}g fine`;
    if (data.settlement_type === 'rate_cut') return `${(data.amount || 0).toFixed(2)}g @ ₹${data.rate_per_gram || 0}/g`;
    return `₹${(data.amount || 0).toLocaleString('en-IN')}`;
  }
  if (type === 'jewellery_entry' && data.items?.length) {
    const totalFine = data.items.reduce((t, i) => t + (i.fine_payable || 0), 0);
    return `${totalFine.toFixed(2)}g fine`;
  }
  return `${data.fine_payable || 0}g fine`;
};

const getSupplierName = (approval) => {
  if (approval.type === 'jewellery_entry' && approval.data.items?.length)
    return approval.data.items[0].supplier_name;
  if (approval.type === 'settlement') return approval.data.supplier_name || 'Unknown';
  return 'Unknown';
};

export default function ApprovalsWidget() {
  const navigate = useNavigate();
  const [approvals, setApprovals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [approvingId, setApprovingId] = useState(null);

  const fetchApprovals = useCallback(async () => {
    try {
      const res = await get('/approvals?page=1&page_size=5&status=pending');
      setApprovals((res.data?.items || []).slice(0, 5));
    } catch { /* silent */ }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchApprovals(); }, [fetchApprovals]);

  const handleQuickApprove = async (e, approvalId) => {
    e.stopPropagation();
    setApprovingId(approvalId);
    try {
      await post(`/approvals/${approvalId}/approve`, {});
      toast.success('Approved!');
      setApprovals(p => p.filter(a => a.id !== approvalId));
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to approve');
    } finally { setApprovingId(null); }
  };

  if (loading) return null;
  if (approvals.length === 0) return (
    <div className="bg-white dark:bg-white/[0.03] border border-stone-200 dark:border-white/10 rounded-card p-4 flex items-center gap-3 shadow-card">
      <CheckCircle className="w-5 h-5 text-[hsl(var(--success))] flex-shrink-0" />
      <div>
        <p className="text-sm font-semibold text-stone-800 dark:text-white">All Caught Up</p>
        <p className="text-xs text-stone-500 dark:text-stone-400">No pending approvals</p>
      </div>
    </div>
  );

  return (
    <div className="bg-white dark:bg-white/[0.03] border border-[#D9C9A8] dark:border-[#B58A3A]/30 rounded-card overflow-hidden shadow-card">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#D9C9A8] dark:border-[#B58A3A]/30 bg-[#E9D9B4]/40 dark:bg-[#B58A3A]/[0.05]">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#B58A3A] grid place-items-center flex-shrink-0">
            <Bell className="w-3.5 h-3.5 text-white" />
          </div>
          <div>
            <span className="text-sm font-bold text-stone-900 dark:text-white">Pending Approvals</span>
            <span className="ml-2 text-[10px] font-bold bg-[#B58A3A] text-white px-1.5 py-0.5 rounded-full">{approvals.length}{approvals.length === 5 ? '+' : ''}</span>
          </div>
        </div>
        <button
          onClick={() => navigate('/approvals')}
          className="flex items-center gap-1 text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B] hover:underline"
        >
          View All <ArrowRight size={11} />
        </button>
      </div>

      {/* Approval list */}
      <div className="divide-y divide-stone-100 dark:divide-white/[0.06]">
        {approvals.map((approval) => {
          const isSettlement = approval.type === 'settlement';
          const isRestrictedHuidSale = approval.type === 'ie1_huid_sale';
          return (
            <div
              key={approval.id}
              className="flex items-center gap-3 px-4 py-3 hover:bg-stone-50 dark:hover:bg-white/[0.02] cursor-pointer transition-colors"
              onClick={() => navigate('/approvals')}
            >
              {/* Type icon */}
              <div className={`w-8 h-8 rounded-lg flex-shrink-0 grid place-items-center ${
                isRestrictedHuidSale ? 'bg-[#E9D9B4]/40 dark:bg-[#B58A3A]/15' : isSettlement ? 'bg-[#F1ECE3] dark:bg-muted' : 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)]'
              }`}>
                {isRestrictedHuidSale
                  ? <Sparkles size={14} className="text-[#7A591D] dark:text-[#C89B4B]" />
                  : isSettlement
                  ? <HandCoins size={14} className="text-[#5C4A3F] dark:text-[#CBBBA9]" />
                  : <Sparkles size={14} className="text-[hsl(var(--success))]" />
                }
              </div>

              {/* Info */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className={`text-[9px] font-bold px-1 py-0.5 rounded uppercase ${
                    isRestrictedHuidSale ? 'bg-[#E9D9B4]/40 dark:bg-[#B58A3A]/15 text-[#7A591D] dark:text-[#C89B4B]' : isSettlement ? 'bg-[#F1ECE3] dark:bg-muted text-[#5C4A3F] dark:text-[#CBBBA9]' : 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))] dark:text-[hsl(var(--success))]'
                  }`}>{isRestrictedHuidSale ? 'HUID sale' : isSettlement ? 'Settl.' : 'Entry'}</span>
                  <FirmBadge firmId={approval.firm_id} />
                  <span className="text-[11px] font-bold text-stone-900 dark:text-white truncate">{isRestrictedHuidSale ? `Bill review · ${(approval.data.restricted_stock || []).map(item => `#${item.tag_number}`).join(', ')}` : getSupplierName(approval)}</span>
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">{isRestrictedHuidSale ? 'Open Approvals to verify HUID details' : formatAmount(approval.data, approval.type)}</span>
                  <span className="text-[10px] text-stone-500 dark:text-stone-400">· {timeAgo(approval.submitted_at)}</span>
                </div>
              </div>

              {/* Quick approve button */}
              {!isRestrictedHuidSale && <button
                onClick={(e) => handleQuickApprove(e, approval.id)}
                disabled={approvingId === approval.id}
                className="flex-shrink-0 w-7 h-7 rounded-lg bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] hover:bg-[hsl(var(--success)/0.08)] dark:hover:bg-[hsl(var(--success)/0.1)] grid place-items-center transition-colors disabled:opacity-50"
                title="Quick Approve"
              >
                {approvingId === approval.id
                  ? <RefreshCw size={12} className="text-[hsl(var(--success))] animate-spin" />
                  : <CheckCircle size={12} className="text-[hsl(var(--success))]" />
                }
              </button>}
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div className="px-4 py-2.5 border-t border-stone-100 dark:border-white/[0.06]">
        <button
          onClick={() => navigate('/approvals')}
          className="w-full text-center text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B] hover:text-[#7A591D] dark:hover:text-[#C89B4B] py-1 transition-colors"
        >
          Open Approvals Command Center →
        </button>
      </div>
    </div>
  );
}
