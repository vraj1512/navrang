import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import apiClient, { get, post, put } from '../utils/api';
import { API } from '../App';
import ImageModal from '../components/ImageModal';
import { convertToApiUrl } from '../utils/imageUtils';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import {
  CheckCircle, XCircle, RefreshCw, ChevronDown, ChevronUp,
  Edit2, Download, Eye, Users, Clock, AlertTriangle,
  Sparkles, HandCoins, IndianRupee, CheckSquare, Square,
  ArrowRight, Bell, FileText, User, Zap
} from 'lucide-react';

const fmt = (n) => `₹${(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const fmtG = (n) => `${(n || 0).toFixed(3)}g`;
const timeAgo = (d) => {
  const s = Math.floor((Date.now() - new Date(d)) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

const NotificationCenter = () => {
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();

  // ── State ────────────────────────────────────────────────────────────────────
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const [paymentReminders, setPaymentReminders] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedApproval, setSelectedApproval] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editedData, setEditedData] = useState({});
  const [expandedApprovals, setExpandedApprovals] = useState({});
  const [activeTab, setActiveTab] = useState('approvals');
  const audioRef = useRef(null);
  const [showImageModal, setShowImageModal] = useState(false);
  const [currentImage, setCurrentImage] = useState(null);
  const [imageTitle, setImageTitle] = useState('Image Preview');
  const [selectedApprovals, setSelectedApprovals] = useState([]);
  const [isBulkApproving, setIsBulkApproving] = useState(false);

  // ── Access guard ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!isAdmin()) {
      toast.error('Access denied. Admin privileges required.');
      navigate('/dashboard');
    }
  }, [user, navigate, isAdmin]);

  useEffect(() => {
    if (isAdmin()) fetchPendingApprovals();
  }, [isAdmin]); // eslint-disable-line

  // ── API Calls ─────────────────────────────────────────────────────────────

  const fetchPendingApprovals = async () => {
    try {
      setIsLoading(true);
      const response = await get('/notifications');
      if (response.data.approvals) setPendingApprovals(response.data.approvals);
      if (response.data.payment_reminders) setPaymentReminders(response.data.payment_reminders);
    } catch (error) {
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        const detail = error.response?.data?.detail || error.message || 'Unknown error';
        toast.error(`Failed to load notifications: ${typeof detail === 'object' ? JSON.stringify(detail) : detail}`);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const downloadSettlementPDF = async (settlementId) => {
    try {
      const response = await apiClient.get(`/exports/settlement/${settlementId}/pdf`, { responseType: 'blob' });
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `settlement_${settlementId.slice(-8)}_${new Date().toISOString().split('T')[0]}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      toast.success('PDF downloaded!');
    } catch { toast.error('Failed to download PDF'); }
  };

  const handleApprove = async (approvalId) => {
    try {
      await post(`/approvals/${approvalId}/approve`, {});
      toast.success('Entry approved successfully!');
      fetchPendingApprovals();
    } catch (error) {
      if (error.response?.status === 401) { toast.error('Session expired.'); navigate('/'); }
      else if (error.response?.status === 404) { toast.error('Already processed.'); fetchPendingApprovals(); }
      else toast.error(`Failed to approve: ${error.response?.data?.detail || error.message}`);
    }
  };

  const handleReject = async () => {
    if (!selectedApproval || !rejectReason.trim()) { toast.error('Please provide a rejection reason'); return; }
    try {
      await post(`/approvals/${selectedApproval.id}/reject`, { reason: rejectReason });
      toast.success('Entry rejected successfully!');
      setShowRejectModal(false);
      setSelectedApproval(null);
      setRejectReason('');
      fetchPendingApprovals();
    } catch (error) {
      if (error.response?.status === 401) { toast.error('Session expired.'); navigate('/'); }
      else toast.error(`Failed to reject: ${error.response?.data?.detail || error.message}`);
    }
  };

  const handleEditAndApprove = async () => {
    if (!selectedApproval) { toast.error('No entry selected'); return; }
    try {
      const response = await post(`/approvals/${selectedApproval.id}/edit-and-approve`, editedData);
      toast.success(`Approved with changes! Edited: ${response.data.edited_fields.join(', ')}`);
      setShowEditModal(false);
      setSelectedApproval(null);
      setEditedData({});
      fetchPendingApprovals();
    } catch (error) {
      if (error.response?.status === 401) { toast.error('Session expired.'); navigate('/'); }
      else toast.error(`Failed: ${error.response?.data?.detail || error.message}`);
    }
  };

  const handleBulkApprove = async () => {
    if (selectedApprovals.length === 0) { toast.error('Select at least one entry'); return; }
    if (!window.confirm(`Approve ${selectedApprovals.length} entr${selectedApprovals.length === 1 ? 'y' : 'ies'}?`)) return;
    setIsBulkApproving(true);
    try {
      const response = await post('/approvals/bulk-approve', selectedApprovals);
      toast.success(
        `${response.data.successful_count} approved!` +
        (response.data.failed_count > 0 ? ` (${response.data.failed_count} failed)` : '')
      );
      if (response.data.details?.failed?.length > 0) {
        response.data.details.failed.forEach(f => toast.error(`Failed: ${f.reason}`, { duration: 5000 }));
      }
      setSelectedApprovals([]);
      fetchPendingApprovals();
    } catch (error) {
      if (error.response?.status === 401) { toast.error('Session expired.'); navigate('/'); }
      else toast.error(`Bulk approve failed: ${error.response?.data?.detail || error.message}`);
    } finally { setIsBulkApproving(false); }
  };

  // ── Helpers ───────────────────────────────────────────────────────────────

  const calculateFinePayable = (net_weight, purity, wastage, ghat_weight) => {
    if (!net_weight || !purity) return 0;
    const netWt = parseFloat(net_weight) || 0;
    const ghatWt = parseFloat(ghat_weight) || 0;
    const purityVal = parseFloat(purity) || 0;
    if (purityVal >= 99.9) return parseFloat((netWt + ghatWt).toFixed(3));
    const wastageVal = parseFloat(wastage) || 0;
    return parseFloat(((netWt * (purityVal + wastageVal) / 100) + ghatWt).toFixed(3));
  };

  const openEditModal = (approval) => {
    setSelectedApproval(approval);
    if (approval.type === 'jewellery_entry' && approval.data.items?.length > 0) {
      setEditedData({ items: approval.data.items.map(item => ({ ...item })) });
    } else if (approval.type === 'settlement') {
      setEditedData({ amount: approval.data.amount, mode: approval.data.mode });
    }
    setShowEditModal(true);
  };

  const formatAmount = (data, type) => {
    if (type === 'settlement') {
      if (data.settlement_type === 'fine_metal') return `${(data.amount || 0).toFixed(2)}g fine`;
      if (data.settlement_type === 'rate_cut') return `${(data.amount || 0).toFixed(2)}g @ ₹${data.rate_per_gram || 0}/g`;
      return `₹${(data.amount || 0).toFixed(2)}`;
    }
    if (type === 'jewellery_entry' && data.items?.length) {
      const totalFine = data.items.reduce((t, i) => t + (i.fine_payable || 0), 0);
      return `${totalFine.toFixed(2)}g fine`;
    }
    return `${data.fine_payable || 0}g fine`;
  };

  const formatDate = (d) => new Date(d).toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  const viewImage = (imageUrl, title = 'Image Preview') => {
    if (imageUrl) { setCurrentImage(convertToApiUrl(imageUrl)); setImageTitle(title); setShowImageModal(true); }
    else toast.error('No image available');
  };

  const toggleExpanded = (id) => setExpandedApprovals(p => ({ ...p, [id]: !p[id] }));
  const viewFullDetails = (approval) => { setSelectedApproval(approval); setShowDetailModal(true); };
  const toggleSelectApproval = (id) => setSelectedApprovals(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]);
  const toggleSelectAll = () => setSelectedApprovals(selectedApprovals.length === pendingApprovals.length ? [] : pendingApprovals.map(a => a.id));

  const getSupplierName = (approval) => {
    if (approval.type === 'jewellery_entry' && approval.data.items?.length) return approval.data.items[0].supplier_name;
    if (approval.type === 'settlement') return approval.data.supplier_name || 'Unknown Supplier';
    return 'Unknown';
  };

  // ── Render ────────────────────────────────────────────────────────────────

  const totalCount = pendingApprovals.length + paymentReminders.length;

  return (
    <AppLayout>
      <div className="min-h-screen bg-[#FAFBFC] dark:bg-[#0F172A]" style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}>
        <audio ref={audioRef} preload="auto">
          <source src="data:audio/mpeg;base64,SUQzBAAAAAABEVRYWFgAAAAtAAADY29tbWVudABCaWdTb3VuZEJhbmsuY29tIC8gTGFTb25vdGhlcXVlLm9yZwBURU5DAAAALQAAAGM=" type="audio/mpeg" />
        </audio>

        {/* ── HEADER ── */}
        <div className="bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-white/10 px-4 sm:px-6 py-4 sticky top-0 z-40">
          <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500 grid place-items-center flex-shrink-0">
                <Bell className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-gray-900 dark:text-white leading-tight">Approvals & Alerts</h1>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  {isLoading ? 'Loading…' : `${pendingApprovals.length} pending · ${paymentReminders.length} reminders`}
                </p>
              </div>
            </div>
            <button onClick={fetchPendingApprovals} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/5 transition-colors" title="Refresh">
              <RefreshCw size={16} className={`text-gray-500 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* ── TABS ── */}
        <div className="bg-white dark:bg-[#0F172A] border-b border-slate-100 dark:border-white/10 px-4 sm:px-6">
          <div className="max-w-5xl mx-auto flex gap-0">
            {[
              { id: 'approvals', label: 'Approvals', count: pendingApprovals.length, Icon: CheckCircle },
              { id: 'payment_reminders', label: 'Reminders', count: paymentReminders.length, Icon: AlertTriangle },
            ].map(({ id, label, count, Icon }) => (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`flex items-center gap-2 px-4 py-3 text-sm font-semibold border-b-2 transition-colors ${
                  activeTab === id
                    ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                    : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                }`}
              >
                <Icon size={14} />
                {label}
                {count > 0 && (
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                    activeTab === id
                      ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400'
                      : 'bg-gray-100 dark:bg-white/10 text-gray-600 dark:text-gray-400'
                  }`}>{count}</span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* ── MAIN CONTENT ── */}
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 pb-24 sm:pb-8">

          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3 text-gray-400">
              <RefreshCw size={28} className="animate-spin" />
              <span className="text-sm">Loading notifications…</span>
            </div>
          ) : totalCount === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3 text-gray-400">
              <CheckCircle size={40} className="text-emerald-300" />
              <h3 className="text-base font-semibold text-gray-700 dark:text-gray-300">All Caught Up!</h3>
              <p className="text-sm">No pending notifications right now.</p>
            </div>
          ) : (

            <>
              {/* ══ APPROVALS TAB ══ */}
              {activeTab === 'approvals' && (
                <div className="space-y-3">

                  {pendingApprovals.length === 0 ? (
                    <div className="flex flex-col items-center py-16 gap-2 text-gray-400">
                      <CheckCircle size={32} className="text-emerald-300" />
                      <p className="text-sm font-medium">No pending approvals</p>
                    </div>
                  ) : (
                    <>
                      {/* Bulk action bar */}
                      <div className="flex items-center justify-between bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 rounded-xl px-4 py-2.5 mb-1">
                        <label className="flex items-center gap-2 cursor-pointer select-none">
                          <div onClick={toggleSelectAll} className="cursor-pointer">
                            {selectedApprovals.length === pendingApprovals.length && pendingApprovals.length > 0
                              ? <CheckSquare size={18} className="text-emerald-600" />
                              : <Square size={18} className="text-gray-400" />
                            }
                          </div>
                          <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                            {selectedApprovals.length === 0 ? `Select All (${pendingApprovals.length})` : `${selectedApprovals.length} selected`}
                          </span>
                        </label>
                        {selectedApprovals.length > 0 && (
                          <button
                            onClick={handleBulkApprove}
                            disabled={isBulkApproving}
                            className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors"
                          >
                            {isBulkApproving
                              ? <><RefreshCw size={11} className="animate-spin" /> Approving…</>
                              : <><Zap size={11} /> Approve {selectedApprovals.length}</>
                            }
                          </button>
                        )}
                      </div>

                      {pendingApprovals.map((approval) => {
                        const isSettlement = approval.type === 'settlement';
                        const isRestrictedHuidSale = approval.type === 'ie1_huid_sale';
                        const supplierName = isRestrictedHuidSale
                          ? `Bill review for ${approval.data.customer_name || 'Walk-in customer'}`
                          : getSupplierName(approval);
                        const expanded = expandedApprovals[approval.id];
                        const isSelected = selectedApprovals.includes(approval.id);
                        const itemCount = isSettlement ? 1 : (approval.data.items?.length || 0);
                        const allImages = isSettlement
                          ? [approval.data.voucher_image].filter(Boolean)
                          : [
                              ...(approval.data.voucher_images || []),
                              ...(approval.data.voucher_image ? [approval.data.voucher_image] : []),
                            ];

                        return (
                          <div
                            key={approval.id}
                            className={`bg-white dark:bg-white/[0.03] rounded-2xl border transition-all ${
                              isSelected
                                ? 'border-emerald-400 dark:border-emerald-500 shadow-md shadow-emerald-100 dark:shadow-none'
                                : 'border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20'
                            }`}
                          >
                            {/* Left accent bar */}
                            <div className={`flex rounded-2xl overflow-hidden`}>
                              <div className={`w-1 flex-shrink-0 ${isSettlement ? 'bg-purple-500' : 'bg-emerald-500'}`} />

                              <div className="flex-1 p-4">
                                {/* Card header */}
                                <div className="flex items-start gap-3">
                                  {/* Checkbox */}
                                  {!isRestrictedHuidSale && <div className="flex-shrink-0 pt-0.5 cursor-pointer" onClick={() => toggleSelectApproval(approval.id)}>
                                    {isSelected
                                      ? <CheckSquare size={16} className="text-emerald-600" />
                                      : <Square size={16} className="text-gray-300 dark:text-gray-600" />
                                    }
                                  </div>}

                                  {/* Type icon — bigger, colour-coded by subtype */}
                                  {(() => {
                                    const sType = approval.data.settlement_type || '';
                                    const isMoney = sType === 'money';
                                    const isFine  = sType === 'fine_metal';
                                    const isRateCut = sType === 'rate_cut';
                                    const iconBg = isRestrictedHuidSale
                                      ? 'bg-amber-50 dark:bg-amber-500/10'
                                      : isSettlement
                                      ? (isMoney ? 'bg-blue-50 dark:bg-blue-500/10' : isFine ? 'bg-amber-50 dark:bg-amber-500/10' : 'bg-purple-50 dark:bg-purple-500/10')
                                      : 'bg-emerald-50 dark:bg-emerald-500/10';
                                    const iconColor = isRestrictedHuidSale
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : isSettlement
                                      ? (isMoney ? 'text-blue-600 dark:text-blue-400' : isFine ? 'text-amber-600 dark:text-amber-400' : 'text-purple-600 dark:text-purple-400')
                                      : 'text-emerald-600 dark:text-emerald-400';
                                    return (
                                      <div className={`w-10 h-10 rounded-xl flex-shrink-0 grid place-items-center ${iconBg}`}>
                                        {isRestrictedHuidSale
                                          ? <AlertTriangle size={18} className={iconColor} />
                                          : isSettlement
                                          ? (isMoney ? <IndianRupee size={18} className={iconColor} />
                                                     : isFine ? <Sparkles size={18} className={iconColor} />
                                                     : <HandCoins size={18} className={iconColor} />)
                                          : <Sparkles size={18} className={iconColor} />
                                        }
                                      </div>
                                    );
                                  })()}

                                  {/* Main info */}
                                  <div className="flex-1 min-w-0">
                                    {/* Type label — clear, big */}
                                    {(() => {
                                      const sType = approval.data.settlement_type || '';
                                      let label, labelCls;
                                      if (isRestrictedHuidSale) {
                                        label = 'Restricted HUID Sale Review'; labelCls = 'bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300';
                                      } else if (isSettlement) {
                                        if (sType === 'money')      { label = '💰 Money Payment';  labelCls = 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400'; }
                                        else if (sType === 'fine_metal') { label = '🔶 Fine Metal';  labelCls = 'bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400'; }
                                        else if (sType === 'rate_cut')   { label = '📊 Rate Cut';    labelCls = 'bg-purple-100 dark:bg-purple-500/15 text-purple-700 dark:text-purple-400'; }
                                        else { label = 'Settlement'; labelCls = 'bg-purple-100 dark:bg-purple-500/15 text-purple-700 dark:text-purple-400'; }
                                      } else {
                                        label = `💎 Jewellery Entry · ${itemCount} item${itemCount !== 1 ? 's' : ''}`;
                                        labelCls = 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400';
                                      }
                                      return (
                                        <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-lg mb-1 ${labelCls}`}>{label}</span>
                                      );
                                    })()}
                                    <h3 className="text-[15px] font-bold text-gray-900 dark:text-white truncate">{supplierName}</h3>
                                    {/* Amount — large + clear */}
                                    <div className="flex items-baseline gap-2 mt-0.5 flex-wrap">
                                      <span className="text-[18px] font-bold text-gray-900 dark:text-white font-mono leading-none">
                                        {isRestrictedHuidSale ? `₹${Number(approval.data.grand_total || 0).toLocaleString('en-IN')}` : formatAmount(approval.data, approval.type)}
                                      </span>
                                      {approval.data.mode && (
                                        <span className="text-[11px] text-gray-500 dark:text-gray-400 bg-slate-100 dark:bg-white/5 px-1.5 py-0.5 rounded">
                                          {approval.data.mode}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {/* Submitted info + expand */}
                                  <div className="flex-shrink-0 text-right flex flex-col items-end gap-1">
                                    <span className="text-[10px] text-gray-400 dark:text-gray-500">{timeAgo(approval.submitted_at)}</span>
                                    <span className="text-[10px] text-gray-500 dark:text-gray-400 flex items-center gap-1">
                                      <User size={9} />{approval.submitted_by_name || approval.submitted_by}
                                    </span>
                                    <button onClick={() => toggleExpanded(approval.id)} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 mt-0.5">
                                      {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                    </button>
                                  </div>
                                </div>

                                {/* Expanded details */}
                                {expanded && (
                                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-white/[0.06] space-y-2">
                                    {isRestrictedHuidSale ? (
                                      <div className="space-y-2">
                                        <div className="text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/10 rounded-lg px-3 py-2">Verify every tag and HUID below before approving this sale.</div>
                                        {(approval.data.restricted_stock || []).map((stock) => (
                                          <div key={stock.barcode} className="bg-slate-50 dark:bg-white/[0.03] rounded-xl p-3 text-xs">
                                            <div className="font-semibold text-gray-800 dark:text-gray-200">Tag #{stock.tag_number} · {stock.description}</div>
                                            {(stock.restricted_huids || []).map((piece) => <div key={`${stock.barcode}-${piece.huid}`} className="mt-1 text-gray-600 dark:text-gray-300">HUID <span className="font-mono font-semibold">{piece.huid}</span> · issued {piece.issue_date || 'date unavailable'}</div>)}
                                          </div>
                                        ))}
                                      </div>
                                    ) : isSettlement ? (
                                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                                        {[
                                          { l: 'Supplier', v: approval.data.supplier_name },
                                          { l: 'Type', v: (approval.data.settlement_type || '').replace('_', ' ') },
                                          { l: 'Amount', v: formatAmount(approval.data, approval.type) },
                                          approval.data.rate_per_gram && { l: 'Rate', v: `₹${approval.data.rate_per_gram}/g` },
                                          approval.data.mode && { l: 'Mode', v: approval.data.mode },
                                          approval.data.settlement_date && { l: 'Date', v: approval.data.settlement_date },
                                        ].filter(Boolean).map(({ l, v }) => (
                                          <div key={l} className="bg-slate-50 dark:bg-white/[0.03] rounded-lg px-2.5 py-1.5">
                                            <div className="text-[9px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">{l}</div>
                                            <div className="font-medium text-gray-800 dark:text-gray-200 mt-0.5 capitalize">{v}</div>
                                          </div>
                                        ))}
                                      </div>
                                    ) : (
                                      <div className="space-y-2">
                                        {(approval.data.items || []).map((item, i) => (
                                          <div key={i} className="bg-slate-50 dark:bg-white/[0.03] rounded-xl p-3 text-xs">
                                            <div className="font-semibold text-gray-800 dark:text-gray-200 mb-1.5">{item.supplier_name} · {item.item_description || `Item ${i + 1}`}</div>
                                            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                                              {[
                                                { l: 'Gross', v: fmtG(item.gross_weight) },
                                                { l: 'Net', v: fmtG(item.net_weight) },
                                                { l: 'Purity', v: `${item.purity}%` },
                                                { l: 'Wastage', v: `${item.wastage_percent || 0}%` },
                                                { l: 'Fine', v: fmtG(item.fine_payable) },
                                                item.ghat_weight > 0 && { l: 'Ghat', v: fmtG(item.ghat_weight) },
                                                item.extra_charges > 0 && { l: 'Charges', v: fmt(item.extra_charges) },
                                              ].filter(Boolean).map(({ l, v }) => (
                                                <div key={l}>
                                                  <div className="text-[9px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">{l}</div>
                                                  <div className="font-medium text-gray-800 dark:text-gray-200">{v}</div>
                                                </div>
                                              ))}
                                            </div>
                                            {item.jewellery_image && (
                                              <button onClick={() => viewImage(item.jewellery_image, 'Jewellery Photo')} className="mt-2 flex items-center gap-1 text-blue-600 dark:text-blue-400 text-[10px] font-semibold hover:underline">
                                                <Eye size={10} /> View Photo
                                              </button>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    )}

                                    {/* Notes */}
                                    {approval.data.notes && (
                                      <div className="bg-amber-50 dark:bg-amber-500/10 rounded-lg px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                                        <span className="font-semibold">Note:</span> {approval.data.notes}
                                      </div>
                                    )}

                                    {/* Voucher images */}
                                    {allImages.length > 0 && (
                                      <div className="flex flex-wrap gap-1.5">
                                        {allImages.map((img, i) => (
                                          <button key={i} onClick={() => viewImage(img, `Voucher ${i + 1}`)} className="flex items-center gap-1 text-xs bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-400 px-2.5 py-1 rounded-lg font-semibold hover:bg-blue-100 dark:hover:bg-blue-500/20">
                                            <Eye size={10} /> Voucher {allImages.length > 1 ? i + 1 : ''}
                                          </button>
                                        ))}
                                        {isSettlement && (
                                          <button onClick={() => downloadSettlementPDF(approval.data.id || approval.id)} className="flex items-center gap-1 text-xs bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 px-2.5 py-1 rounded-lg font-semibold hover:bg-slate-200 dark:hover:bg-white/10">
                                            <Download size={10} /> PDF
                                          </button>
                                        )}
                                        <button onClick={() => viewFullDetails(approval)} className="flex items-center gap-1 text-xs bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 px-2.5 py-1 rounded-lg font-semibold hover:bg-slate-200 dark:hover:bg-white/10">
                                          <FileText size={10} /> Full Details
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                )}

                                {/* ── Always-visible: image buttons + PDF ── */}
                                {(allImages.length > 0 || (!isSettlement && (approval.data.items || []).some(i => i.jewellery_image))) && (
                                  <div className="flex flex-wrap gap-2 mt-3 pt-2.5 border-t border-slate-100 dark:border-white/[0.06]">
                                    {allImages.map((img, i) => (
                                      <button key={i} onClick={() => viewImage(img, `Voucher${allImages.length > 1 ? ` ${i + 1}` : ''}`)}
                                        className="flex items-center gap-1.5 bg-indigo-50 dark:bg-indigo-500/10 hover:bg-indigo-100 dark:hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-400 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors border border-indigo-200 dark:border-indigo-500/30">
                                        <Eye size={12} /> 📄 Voucher{allImages.length > 1 ? ` ${i + 1}` : ''}
                                      </button>
                                    ))}
                                    {!isSettlement && (approval.data.items || []).filter(i => i.jewellery_image).map((item, i) => (
                                      <button key={`j${i}`} onClick={() => viewImage(item.jewellery_image, `Jewellery Photo${i > 0 ? ` ${i + 1}` : ''}`)}
                                        className="flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-500/10 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors border border-emerald-200 dark:border-emerald-500/30">
                                        <Eye size={12} /> 💎 Photo{i > 0 ? ` ${i + 1}` : ''}
                                      </button>
                                    ))}
                                    {isSettlement && (
                                      <button onClick={() => downloadSettlementPDF(approval.data.id || approval.id)}
                                        className="flex items-center gap-1.5 bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors">
                                        <Download size={12} /> PDF Voucher
                                      </button>
                                    )}
                                  </div>
                                )}

                                {/* ── Action buttons ── */}
                                <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-slate-100 dark:border-white/[0.06]">
                                  <button
                                    onClick={() => {
                                      if (!isRestrictedHuidSale || window.confirm('You verified the listed tag number, HUID code, and issue date. Approve this IE1 sale?')) handleApprove(approval.id);
                                    }}
                                    className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold px-4 py-2 rounded-lg transition-colors"
                                  >
                                    <CheckCircle size={14} /> {isRestrictedHuidSale ? 'Yes, approve sale' : 'Approve'}
                                  </button>
                                  {!isRestrictedHuidSale && <button
                                    onClick={() => openEditModal(approval)}
                                    className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-3 py-2 rounded-lg transition-colors"
                                  >
                                    <Edit2 size={12} /> Edit &amp; Approve
                                  </button>}
                                  <button
                                    onClick={() => { setSelectedApproval(approval); setShowRejectModal(true); }}
                                    className="flex items-center gap-1.5 bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 text-red-600 dark:text-red-400 text-xs font-semibold px-3 py-2 rounded-lg border border-red-200 dark:border-red-500/30 transition-colors"
                                  >
                                    <XCircle size={12} /> Reject
                                  </button>
                                  <button onClick={() => toggleExpanded(approval.id)} className="flex items-center gap-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-xs ml-auto">
                                    {expanded ? <><ChevronUp size={12} /> Less</> : <><ChevronDown size={12} /> Details</>}
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              )}

              {/* ══ PAYMENT REMINDERS TAB ══ */}
              {activeTab === 'payment_reminders' && (
                <div className="space-y-3">
                  {paymentReminders.length === 0 ? (
                    <div className="flex flex-col items-center py-16 gap-2 text-gray-400">
                      <CheckCircle size={32} className="text-emerald-300" />
                      <p className="text-sm font-medium">No payment reminders</p>
                    </div>
                  ) : paymentReminders.map((reminder) => (
                    <div key={reminder.id} className={`bg-white dark:bg-white/[0.03] rounded-2xl border overflow-hidden flex ${
                      reminder.reminder_type === 'overdue'
                        ? 'border-red-200 dark:border-red-500/30'
                        : 'border-amber-200 dark:border-amber-500/30'
                    }`}>
                      <div className={`w-1 flex-shrink-0 ${reminder.reminder_type === 'overdue' ? 'bg-red-500' : 'bg-amber-400'}`} />
                      <div className="flex-1 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <div className={`w-9 h-9 rounded-xl flex-shrink-0 grid place-items-center ${
                              reminder.reminder_type === 'overdue' ? 'bg-red-50 dark:bg-red-500/10' : 'bg-amber-50 dark:bg-amber-500/10'
                            }`}>
                              <AlertTriangle size={16} className={reminder.reminder_type === 'overdue' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'} />
                            </div>
                            <div>
                              <div className="flex items-center gap-2 mb-0.5">
                                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wide ${
                                  reminder.reminder_type === 'overdue'
                                    ? 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-400'
                                    : 'bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400'
                                }`}>
                                  {reminder.reminder_type === 'overdue' ? '⚠ Overdue' : 'Due Today'}
                                </span>
                                {reminder.status === 'sent' && (
                                  <span className="text-[9px] font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5">
                                    <CheckCircle size={9} /> Notified
                                  </span>
                                )}
                              </div>
                              <h3 className="text-[14px] font-bold text-gray-900 dark:text-white">{reminder.customer_name}</h3>
                              <div className="flex items-center gap-3 mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
                                <span className="font-bold text-gray-800 dark:text-gray-200 text-sm">{fmt(reminder.amount)}</span>
                                <span className="flex items-center gap-1"><Clock size={9} />{new Date(reminder.due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 flex-shrink-0">
                            <button
                              onClick={() => navigate(`/customer-installments?customer_id=${reminder.customer_id}`)}
                              className="flex items-center gap-1 text-xs bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-400 px-2.5 py-1.5 rounded-lg font-semibold hover:bg-blue-100 dark:hover:bg-blue-500/20 transition-colors"
                            >
                              <Eye size={11} /> View
                            </button>
                            <button
                              onClick={async () => {
                                try {
                                  await put(`/payment-reminders/${reminder.id}/mark-paid`, {});
                                  toast.success('Marked as paid!');
                                  fetchPendingApprovals();
                                } catch (error) {
                                  const detail = error.response?.data?.detail || error.response?.data?.message || error.message;
                                  toast.error(`Failed: ${typeof detail === 'object' ? JSON.stringify(detail) : detail}`);
                                }
                              }}
                              className="flex items-center gap-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded-lg font-semibold transition-colors"
                            >
                              <CheckCircle size={11} /> Mark Paid
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* ══ REJECT MODAL ══ */}
      {showRejectModal && selectedApproval && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" onClick={() => setShowRejectModal(false)}>
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-md" onClick={e => e.stopPropagation()}>
            <div className="p-5 border-b border-slate-100 dark:border-white/10">
              <h2 className="font-bold text-gray-900 dark:text-white text-base">Reject Entry</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                {getSupplierName(selectedApproval)} — {formatAmount(selectedApproval.data, selectedApproval.type)}
              </p>
            </div>
            <div className="p-5">
              <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 block mb-1.5">Reason for rejection *</label>
              <textarea
                value={rejectReason}
                onChange={e => setRejectReason(e.target.value)}
                placeholder="Explain why this entry is being rejected…"
                className="w-full border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-red-400 dark:focus:border-red-500 bg-white dark:bg-white/5 text-gray-900 dark:text-white resize-none"
                rows={4}
                autoFocus
              />
              <div className="flex gap-2 mt-4">
                <button onClick={() => setShowRejectModal(false)} className="flex-1 py-2.5 rounded-xl text-sm text-gray-600 dark:text-gray-400 bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 transition-colors font-semibold">Cancel</button>
                <button onClick={handleReject} disabled={!rejectReason.trim()} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 transition-colors">Reject Entry</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ══ FULL DETAILS MODAL ══ */}
      {showDetailModal && selectedApproval && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" onClick={() => setShowDetailModal(false)}>
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="p-5 border-b border-slate-100 dark:border-white/10 flex items-center justify-between sticky top-0 bg-white dark:bg-gray-900">
              <div>
                <h2 className="font-bold text-gray-900 dark:text-white text-base">Full Details</h2>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">ID: {selectedApproval.id}</p>
              </div>
              <button onClick={() => setShowDetailModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-gray-500">
                <XCircle size={18} />
              </button>
            </div>
            <div className="p-5 space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3">
                {[
                  { l: 'Type', v: selectedApproval.type === 'jewellery_entry' ? 'Jewellery Entry' : 'Settlement' },
                  { l: 'Submitted By', v: selectedApproval.submitted_by_name || selectedApproval.submitted_by },
                  { l: 'Submitted At', v: formatDate(selectedApproval.submitted_at) },
                  { l: 'Amount', v: formatAmount(selectedApproval.data, selectedApproval.type) },
                ].map(({ l, v }) => (
                  <div key={l} className="bg-slate-50 dark:bg-white/5 rounded-xl p-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">{l}</div>
                    <div className="font-semibold text-gray-800 dark:text-gray-200 mt-0.5">{v}</div>
                  </div>
                ))}
              </div>

              {selectedApproval.type === 'jewellery_entry' && (selectedApproval.data.items || []).map((item, i) => (
                <div key={i} className="border border-slate-100 dark:border-white/10 rounded-xl p-4">
                  <h4 className="font-bold text-gray-800 dark:text-gray-200 mb-3">Item {i + 1}: {item.supplier_name}</h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                    {[
                      { l: 'Description', v: item.item_description || '—' },
                      { l: 'Gross Weight', v: fmtG(item.gross_weight) },
                      { l: 'Net Weight', v: fmtG(item.net_weight) },
                      { l: 'Purity', v: `${item.purity}%` },
                      { l: 'Wastage', v: `${item.wastage_percent || 0}%` },
                      { l: 'Ghat', v: fmtG(item.ghat_weight) },
                      { l: 'Fine Payable', v: fmtG(item.fine_payable) },
                      item.extra_charges > 0 && { l: 'Extra Charges', v: fmt(item.extra_charges) },
                    ].filter(Boolean).map(({ l, v }) => (
                      <div key={l}>
                        <div className="text-[9px] font-bold uppercase text-gray-400 dark:text-gray-500">{l}</div>
                        <div className="font-medium text-gray-800 dark:text-gray-200 mt-0.5">{v}</div>
                      </div>
                    ))}
                  </div>
                  {item.jewellery_image && (
                    <button onClick={() => viewImage(item.jewellery_image, 'Jewellery Photo')} className="mt-3 flex items-center gap-1.5 text-blue-600 dark:text-blue-400 text-xs font-semibold hover:underline">
                      <Eye size={12} /> View Jewellery Photo
                    </button>
                  )}
                </div>
              ))}

              {selectedApproval.type === 'settlement' && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  {[
                    { l: 'Supplier', v: selectedApproval.data.supplier_name },
                    { l: 'Settlement Type', v: (selectedApproval.data.settlement_type || '').replace('_', ' ') },
                    { l: 'Amount', v: formatAmount(selectedApproval.data, selectedApproval.type) },
                    selectedApproval.data.rate_per_gram && { l: 'Rate Per Gram', v: `₹${selectedApproval.data.rate_per_gram}` },
                    selectedApproval.data.mode && { l: 'Payment Mode', v: selectedApproval.data.mode },
                    selectedApproval.data.settlement_date && { l: 'Settlement Date', v: selectedApproval.data.settlement_date },
                    selectedApproval.data.cash_paid > 0 && { l: 'Cash Paid', v: fmt(selectedApproval.data.cash_paid) },
                  ].filter(Boolean).map(({ l, v }) => (
                    <div key={l} className="bg-slate-50 dark:bg-white/5 rounded-xl p-2.5">
                      <div className="text-[9px] font-bold uppercase text-gray-400 dark:text-gray-500">{l}</div>
                      <div className="font-medium text-gray-800 dark:text-gray-200 mt-0.5 capitalize">{v}</div>
                    </div>
                  ))}
                </div>
              )}

              {selectedApproval.data.notes && (
                <div className="bg-amber-50 dark:bg-amber-500/10 rounded-xl p-3 text-xs text-amber-800 dark:text-amber-300">
                  <span className="font-semibold">Notes: </span>{selectedApproval.data.notes}
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button onClick={() => { setShowDetailModal(false); handleApprove(selectedApproval.id); }} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors">Approve</button>
                <button onClick={() => { setShowDetailModal(false); setShowRejectModal(true); }} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-red-600 bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 hover:bg-red-100 dark:hover:bg-red-500/20 transition-colors">Reject</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ══ EDIT & APPROVE MODAL ══ */}
      {showEditModal && selectedApproval && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" onClick={() => setShowEditModal(false)}>
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-xl max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="p-5 border-b border-slate-100 dark:border-white/10 flex items-center justify-between sticky top-0 bg-white dark:bg-gray-900">
              <div>
                <h2 className="font-bold text-gray-900 dark:text-white text-base">Edit &amp; Approve</h2>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{getSupplierName(selectedApproval)}</p>
              </div>
              <button onClick={() => setShowEditModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-gray-500"><XCircle size={18} /></button>
            </div>
            <div className="p-5 space-y-4">
              {selectedApproval.type === 'jewellery_entry' && editedData.items && editedData.items.map((item, i) => (
                <div key={i} className="border border-slate-100 dark:border-white/10 rounded-xl p-4 space-y-3">
                  <h4 className="font-bold text-gray-800 dark:text-gray-200 text-sm">{item.supplier_name} — Item {i + 1}</h4>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    {[
                      { k: 'gross_weight', l: 'Gross Weight (g)', type: 'number' },
                      { k: 'net_weight', l: 'Net Weight (g)', type: 'number' },
                      { k: 'purity', l: 'Purity (%)', type: 'number' },
                      { k: 'wastage_percent', l: 'Wastage (%)', type: 'number' },
                      { k: 'ghat_weight', l: 'Ghat Weight (g)', type: 'number' },
                      { k: 'extra_charges', l: 'Extra Charges (₹)', type: 'number' },
                    ].map(({ k, l, type }) => (
                      <div key={k}>
                        <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 block mb-1">{l}</label>
                        <input
                          type={type}
                          value={item[k] || ''}
                          onChange={e => {
                            const newItems = [...editedData.items];
                            newItems[i] = { ...newItems[i], [k]: e.target.value };
                            const fp = calculateFinePayable(newItems[i].net_weight, newItems[i].purity, newItems[i].wastage_percent, newItems[i].ghat_weight);
                            newItems[i].fine_payable = fp;
                            setEditedData({ items: newItems });
                          }}
                          className="w-full border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:border-blue-400 bg-white dark:bg-white/5 text-gray-900 dark:text-white"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="bg-emerald-50 dark:bg-emerald-500/10 rounded-lg px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300 font-semibold">
                    Fine Payable: {fmtG(item.fine_payable)}
                  </div>
                </div>
              ))}

              {selectedApproval.type === 'settlement' && (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 block mb-1">Amount</label>
                    <input type="number" value={editedData.amount || ''} onChange={e => setEditedData(p => ({ ...p, amount: parseFloat(e.target.value) || 0 }))} className="w-full border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:border-blue-400 bg-white dark:bg-white/5 text-gray-900 dark:text-white" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 block mb-1">Payment Mode</label>
                    <select value={editedData.mode || ''} onChange={e => setEditedData(p => ({ ...p, mode: e.target.value }))} className="w-full border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:border-blue-400 bg-white dark:bg-white/5 text-gray-900 dark:text-white">
                      {['Cash', 'Bank Transfer', 'Cheque', 'UPI', 'RTGS', 'NEFT'].map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button onClick={() => setShowEditModal(false)} className="flex-1 py-2.5 rounded-xl text-sm text-gray-600 dark:text-gray-400 bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 font-semibold transition-colors">Cancel</button>
                <button onClick={handleEditAndApprove} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors">Save &amp; Approve</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ══ IMAGE MODAL ══ */}
      {showImageModal && (
        <ImageModal
          isOpen={showImageModal}
          onClose={() => setShowImageModal(false)}
          imageUrl={currentImage}
          title={imageTitle}
        />
      )}

      <BottomNavigation />
    </AppLayout>
  );
};

export default NotificationCenter;
