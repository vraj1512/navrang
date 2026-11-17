import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import apiClient, { get, post, put } from '../utils/api';
import ImageModal from '../components/ImageModal';
import { convertToApiUrl } from '../utils/imageUtils';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import ApprovalReviewWorkspace from '../components/approvals/ApprovalReviewWorkspace';
import AlertsFeed from '../features/notifications/AlertsFeed';
import { CheckCircle, XCircle, RefreshCw, Eye, Clock, AlertTriangle, Bell } from 'lucide-react';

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
  const { user, isAdmin, hasModuleAccess } = useAuth();

  // ── State ────────────────────────────────────────────────────────────────────
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const [paymentReminders, setPaymentReminders] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedApproval, setSelectedApproval] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editedData, setEditedData] = useState({});
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(searchParams.get('tab') || 'approvals');
  const [showImageModal, setShowImageModal] = useState(false);
  const [currentImage, setCurrentImage] = useState(null);
  const [imageTitle, setImageTitle] = useState('Image Preview');
  const [selectedApprovals, setSelectedApprovals] = useState([]);
  const [isBulkApproving, setIsBulkApproving] = useState(false);

  // ── Access guard ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!isAdmin() && !hasModuleAccess('approvals_manage')) {
      toast.error('Access denied. Approval permission required.');
      navigate('/dashboard');
    }
  }, [user, navigate, isAdmin, hasModuleAccess]);

  useEffect(() => {
    if (isAdmin() || hasModuleAccess('approvals_manage')) fetchPendingApprovals();
  }, [isAdmin, hasModuleAccess]); // eslint-disable-line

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

  const handleApprove = async (approvalOrId) => {
    const approval = typeof approvalOrId === 'object' ? approvalOrId : null;
    const approvalId = approval?.id || approvalOrId;
    if (approval?.type === 'ie1_huid_sale' && !window.confirm('You verified every tag number, HUID code, and issue date. Approve this restricted sale?')) return;
    if (approval?.type === 'stock_weight_change') {
      const tags = (approval.data?.weight_changes || []).map((change) => `#${change.tag_number} ${Number(change.stock_net_weight || 0).toFixed(3)}g → ${Number(change.billed_net_weight || 0).toFixed(3)}g`).join('\n');
      if (!window.confirm(`Approve this weight change and finalize the bill?\n\n${tags}\n\nReason: ${approval.data?.reason_label || 'Weight change'}`)) return;
    }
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

  const handleBulkApprove = async (approvalIds = selectedApprovals) => {
    if (approvalIds.length === 0) { toast.error('Select at least one entry'); return; }
    if (!window.confirm(`Approve ${approvalIds.length} entr${approvalIds.length === 1 ? 'y' : 'ies'}?`)) return;
    setIsBulkApproving(true);
    try {
      const response = await post('/approvals/bulk-approve', approvalIds);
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
      if (data.settlement_type === 'money_to_fine') return `₹${(data.cash_paid || 0).toFixed(2)} → +${(data.amount || 0).toFixed(3)}g`;
      return `₹${(data.amount || 0).toFixed(2)}`;
    }
    if (type === 'jewellery_entry' && data.items?.length) {
      const totalFine = data.items.reduce((t, i) => t + (i.fine_payable || 0), 0);
      return `${(totalFine || 0).toFixed(2)}g fine`;
    }
    return `${data.fine_payable || 0}g fine`;
  };

  const viewImage = (imageUrl, title = 'Image Preview') => {
    if (imageUrl) { setCurrentImage(convertToApiUrl(imageUrl)); setImageTitle(title); setShowImageModal(true); }
    else toast.error('No image available');
  };

  const downloadApprovalPDF = (approval) => {
    if (approval.type === 'settlement') {
      downloadSettlementPDF(approval.data.id || approval.id);
      return;
    }
    toast.info('Supplier-return PDFs are generated after the return is approved.');
  };

  const getSupplierName = (approval) => {
    if (approval.type === 'jewellery_entry' && approval.data.items?.length) return approval.data.items[0].supplier_name;
    if (approval.type === 'settlement') return approval.data.supplier_name || 'Unknown Supplier';
    return 'Unknown';
  };

  // ── Render ────────────────────────────────────────────────────────────────

  const totalCount = pendingApprovals.length + paymentReminders.length;

  return (
    <AppLayout>
      <div className="min-h-screen bg-[#FBF8F1] dark:bg-[#1F1612]">
        {/* ── HEADER ── */}
        <div className="bg-white dark:bg-[#1F1612] border-b border-stone-200 dark:border-white/10 px-4 sm:px-6 py-4 sticky top-0 z-40">
          <div className="mx-auto flex max-w-[1800px] items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#B58A3A] grid place-items-center flex-shrink-0">
                <Bell className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold text-stone-900 dark:text-white leading-tight">Approvals & Alerts</h1>
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  {isLoading ? 'Loading…' : `${pendingApprovals.length} pending · ${paymentReminders.length} reminders`}
                </p>
              </div>
            </div>
            <button onClick={fetchPendingApprovals} className="p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-white/5 transition-colors" title="Refresh">
              <RefreshCw size={16} className={`text-stone-500 dark:text-stone-400 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* ── TABS ── */}
        <div className="bg-white dark:bg-[#1F1612] border-b border-stone-100 dark:border-white/10 px-4 sm:px-6">
          <div className="mx-auto flex max-w-[1800px] gap-0">
            {[
              { id: 'approvals', label: 'Approvals', count: pendingApprovals.length, Icon: CheckCircle },
              { id: 'payment_reminders', label: 'Reminders', count: paymentReminders.length, Icon: AlertTriangle },
              { id: 'alerts', label: 'Alerts', count: 0, Icon: Bell },
            ].map(({ id, label, count, Icon }) => (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`flex items-center gap-2 px-4 py-3 text-sm font-semibold border-b-2 transition-colors ${
                  activeTab === id
                    ? 'border-[hsl(var(--success)/0.3)] text-[hsl(var(--success))] dark:text-[hsl(var(--success))]'
                    : 'border-transparent text-stone-500 dark:text-stone-400 hover:text-stone-700 dark:hover:text-stone-300 dark:hover:text-stone-300'
                }`}
              >
                <Icon size={14} />
                {label}
                {count > 0 && (
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                    activeTab === id
                      ? 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))] dark:text-[hsl(var(--success))]'
                      : 'bg-stone-100 dark:bg-white/10 text-stone-600 dark:text-stone-400'
                  }`}>{count}</span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* ── MAIN CONTENT ── */}
        <div className="mx-auto max-w-[1800px] px-4 py-5 pb-24 sm:px-6 sm:pb-8">

          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3 text-stone-500 dark:text-stone-400">
              <RefreshCw size={28} className="animate-spin" />
              <span className="text-sm">Loading notifications…</span>
            </div>
          ) : totalCount === 0 && activeTab !== 'alerts' ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3 text-stone-500 dark:text-stone-400">
              <CheckCircle size={40} className="text-[hsl(var(--success))]" />
              <h3 className="text-base font-semibold text-stone-700 dark:text-stone-300">All Caught Up!</h3>
              <p className="text-sm">No pending notifications right now.</p>
            </div>
          ) : (

            <>
              {/* ══ APPROVALS TAB ══ */}
              {activeTab === 'approvals' && (
                <div className="mx-auto max-w-[1800px] px-4 pt-4 sm:px-6">
                  <div className="rounded-xl border border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-4 py-3 text-sm text-[#7A591D] dark:text-[#C89B4B]">
                    This screen still has bulk approve, edit-and-approve and PDF download. The
                    everyday queue now lives with the supplier ledger:{" "}
                    <a className="font-semibold underline" href="/approvals">
                      open the approval queue
                    </a>
                    .
                  </div>
                </div>
              )}
              {activeTab === 'approvals' && (
                <ApprovalReviewWorkspace
                  approvals={pendingApprovals}
                  selectedIds={selectedApprovals}
                  onSelectedIdsChange={setSelectedApprovals}
                  onApprove={(approval, bulkIds) => bulkIds ? handleBulkApprove(bulkIds) : handleApprove(approval)}
                  onEdit={openEditModal}
                  onReject={(approval) => { setSelectedApproval(approval); setShowRejectModal(true); }}
                  onViewImage={viewImage}
                  onDownloadPdf={downloadApprovalPDF}
                  isBulkApproving={isBulkApproving}
                />
              )}

              {/* ══ PAYMENT REMINDERS TAB ══ */}
              {activeTab === 'payment_reminders' && (
                <div className="space-y-3">

                  {paymentReminders.length === 0 ? (
                    <div className="flex flex-col items-center py-16 gap-2 text-stone-500 dark:text-stone-400">
                      <CheckCircle size={32} className="text-[hsl(var(--success))]" />
                      <p className="text-sm font-medium">No payment reminders</p>
                    </div>
                  ) : paymentReminders.map((reminder) => (
                    <div key={reminder.id} className={`bg-white dark:bg-white/[0.03] rounded-card border overflow-hidden flex shadow-card ${
                      reminder.reminder_type === 'overdue'
                        ? 'border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)]'
                        : 'border-[#D9C9A8] dark:border-[#B58A3A]/30'
                    }`}>
                      <div className={`w-1 flex-shrink-0 ${reminder.reminder_type === 'overdue' ? 'bg-destructive' : 'bg-[#B58A3A]'}`} />
                      <div className="flex-1 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <div className={`w-9 h-9 rounded-xl flex-shrink-0 grid place-items-center ${
                              reminder.reminder_type === 'overdue' ? 'bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)]' : 'bg-[#E9D9B4]/40 dark:bg-[#B58A3A]/15'
                            }`}>
                              <AlertTriangle size={16} className={reminder.reminder_type === 'overdue' ? 'text-destructive dark:text-destructive' : 'text-[#7A591D] dark:text-[#C89B4B]'} />
                            </div>
                            <div>
                              <div className="flex items-center gap-2 mb-0.5">
                                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wide ${
                                  reminder.reminder_type === 'overdue'
                                    ? 'bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] text-destructive dark:text-destructive'
                                    : 'bg-[#E9D9B4]/40 dark:bg-[#B58A3A]/15 text-[#7A591D] dark:text-[#C89B4B]'
                                }`}>
                                  {reminder.reminder_type === 'overdue' ? '⚠ Overdue' : 'Due Today'}
                                </span>
                                {reminder.status === 'sent' && (
                                  <span className="text-[9px] font-medium text-[hsl(var(--success))] flex items-center gap-0.5">
                                    <CheckCircle size={9} /> Notified
                                  </span>
                                )}
                              </div>
                              <h3 className="text-[14px] font-bold text-stone-900 dark:text-white">{reminder.customer_name}</h3>
                              <div className="flex items-center gap-3 mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                                <span className="font-bold text-stone-800 dark:text-stone-200 text-sm">{fmt(reminder.amount)}</span>
                                <span className="flex items-center gap-1"><Clock size={9} />{new Date(reminder.due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 flex-shrink-0">
                            <button
                              onClick={() => navigate(`/customer-installments?customer_id=${reminder.customer_id}`)}
                              className="flex items-center gap-1 text-xs bg-[#F1ECE3] dark:bg-muted text-[#5C4A3F] dark:text-[#CBBBA9] px-2.5 py-1.5 rounded-lg font-semibold hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] transition-colors"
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
                              className="flex items-center gap-1 text-xs bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white px-2.5 py-1.5 rounded-lg font-semibold transition-colors"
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

              {/* ══ ALERTS FEED TAB ══ */}
              {activeTab === 'alerts' && <AlertsFeed isAdmin={isAdmin()} />}
            </>
          )}
        </div>
      </div>

      {/* ══ REJECT MODAL ══ */}
      {showRejectModal && selectedApproval && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60" onClick={() => setShowRejectModal(false)}>
          <div className="bg-white dark:bg-stone-900 rounded-card shadow-card-lg w-full max-w-md" onClick={e => e.stopPropagation()}>
            <div className="p-5 border-b border-stone-100 dark:border-white/10">
              <h2 className="font-bold text-stone-900 dark:text-white text-base">Reject Entry</h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                {getSupplierName(selectedApproval)} — {formatAmount(selectedApproval.data, selectedApproval.type)}
              </p>
            </div>
            <div className="p-5">
              <label className="text-xs font-semibold text-stone-700 dark:text-stone-300 block mb-1.5">Reason for rejection *</label>
              <textarea
                value={rejectReason}
                onChange={e => setRejectReason(e.target.value)}
                placeholder="Explain why this entry is being rejected…"
                className="w-full border border-stone-200 dark:border-white/10 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[hsl(var(--destructive)/0.3)] dark:focus:border-[hsl(var(--destructive)/0.3)] bg-white dark:bg-white/5 text-stone-900 dark:text-white resize-none"
                rows={4}
                autoFocus
              />
              <div className="flex gap-2 mt-4">
                <button onClick={() => setShowRejectModal(false)} className="flex-1 py-2.5 rounded-xl text-sm text-stone-600 dark:text-stone-400 bg-stone-100 dark:bg-white/5 hover:bg-stone-200 dark:hover:bg-white/10 transition-colors font-semibold">Cancel</button>
                <button onClick={handleReject} disabled={!rejectReason.trim()} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white bg-destructive hover:bg-destructive disabled:opacity-50 transition-colors">Reject Entry</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ══ EDIT & APPROVE MODAL ══ */}
      {showEditModal && selectedApproval && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60" onClick={() => setShowEditModal(false)}>
          <div className="bg-white dark:bg-stone-900 rounded-card shadow-card-lg w-full max-w-xl max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="p-5 border-b border-stone-100 dark:border-white/10 flex items-center justify-between sticky top-0 z-10 bg-white dark:bg-stone-900">
              <div>
                <h2 className="font-bold text-stone-900 dark:text-white text-base">Edit &amp; Approve</h2>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">{getSupplierName(selectedApproval)}</p>
              </div>
              <button onClick={() => setShowEditModal(false)} className="p-1.5 rounded-lg hover:bg-stone-100 dark:hover:bg-white/10 text-stone-500 dark:text-stone-400"><XCircle size={18} /></button>
            </div>
            <div className="p-5 space-y-4">
              {selectedApproval.type === 'jewellery_entry' && editedData.items && editedData.items.map((item, i) => (
                <div key={i} className="border border-stone-100 dark:border-white/10 rounded-xl p-4 space-y-3">
                  <h4 className="font-bold text-stone-800 dark:text-stone-200 text-sm">{item.supplier_name} — Item {i + 1}</h4>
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
                        <label className="text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 block mb-1">{l}</label>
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
                          className="w-full border border-stone-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:border-border bg-white dark:bg-white/5 text-stone-900 dark:text-white"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] rounded-lg px-3 py-2 text-xs text-[hsl(var(--success))] font-semibold">
                    Fine Payable: {fmtG(item.fine_payable)}
                  </div>
                </div>
              ))}

              {selectedApproval.type === 'settlement' && (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 block mb-1">Amount</label>
                    <input type="number" value={editedData.amount || ''} onChange={e => setEditedData(p => ({ ...p, amount: parseFloat(e.target.value) || 0 }))} className="w-full border border-stone-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:border-border bg-white dark:bg-white/5 text-stone-900 dark:text-white" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 block mb-1">Payment Mode</label>
                    <select value={editedData.mode || ''} onChange={e => setEditedData(p => ({ ...p, mode: e.target.value }))} className="w-full border border-stone-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:border-border bg-white dark:bg-white/5 text-stone-900 dark:text-white">
                      {['Cash', 'Bank Transfer', 'Cheque', 'UPI', 'RTGS', 'NEFT'].map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button onClick={() => setShowEditModal(false)} className="flex-1 py-2.5 rounded-xl text-sm text-stone-600 dark:text-stone-400 bg-stone-100 dark:bg-white/5 hover:bg-stone-200 dark:hover:bg-white/10 font-semibold transition-colors">Cancel</button>
                <button onClick={handleEditAndApprove} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] transition-colors">Save &amp; Approve</button>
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
