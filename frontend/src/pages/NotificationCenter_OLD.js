import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import Header from '../components/Header';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card } from '../components/ui/card';
import apiClient, { get, post, put } from '../utils/api';
import { API } from '../App';
import Pagination from '../components/Pagination';
import ImageModal from '../components/ImageModal';
import { convertToApiUrl } from '../utils/imageUtils';

const NotificationCenter = () => {
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth(); // CRITICAL FIX #61: Removed token - now in httpOnly cookie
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
  const [activeTab, setActiveTab] = useState('all'); // 'all', 'approvals', 'payment_reminders'
  const audioRef = useRef(null);
  const [showImageModal, setShowImageModal] = useState(false);
  const [currentImage, setCurrentImage] = useState(null);
  const [imageTitle, setImageTitle] = useState('Image Preview');
  // Bulk approve feature
  const [selectedApprovals, setSelectedApprovals] = useState([]);
  const [isBulkApproving, setIsBulkApproving] = useState(false);

  // Using centralized API utility - authentication via httpOnly cookie
  // Note: /notifications endpoint does not support pagination - returns all notifications

  // Check access
  useEffect(() => {
    if (!isAdmin()) {
      toast.error('Access denied. Admin privileges required.');
      navigate('/dashboard');
    }
  }, [user, navigate, isAdmin]);

  // Fetch pending approvals - CRITICAL FIX #61: Removed token dependency
  useEffect(() => {
    if (isAdmin()) {
      fetchPendingApprovals();
    }
  }, [isAdmin]);

  const fetchPendingApprovals = async () => {
    try {
      setIsLoading(true);

      const response = await get(`/notifications`);

      // Set approvals
      if (response.data.approvals) {
        setPendingApprovals(response.data.approvals);
      }

      // Set payment reminders
      if (response.data.payment_reminders) {
        setPaymentReminders(response.data.payment_reminders);
      }

      // Play sound if there are new notifications
      const totalCount = response.data.total_count || 0;
      if (totalCount > 0 && audioRef.current) {
      }
    } catch (error) {
      console.error('Error fetching notifications:', error);
      console.error('Error details:', error.response?.data);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
        toast.error(`Failed to load notifications: ${errorMsg}`);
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
    } catch (err) {
      toast.error('Failed to download PDF');
    }
  };

  const handleApprove = async (approvalId) => {
    try {
      
      const response = await post(`/approvals/${approvalId}/approve`, {});
      
      toast.success('Entry approved successfully!');
      fetchPendingApprovals(); // Refresh the list
    } catch (error) {
      console.error('Error approving entry:', error);
      console.error('Error response:', error.response?.data);
      console.error('Error status:', error.response?.status);
      
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else if (error.response?.status === 404) {
        toast.error('Approval entry not found. It may have been processed already.');
        fetchPendingApprovals(); // Refresh to remove stale data
      } else {
        toast.error(`Failed to approve entry: ${error.response?.data?.detail || error.message}`);
      }
    }
  };

  const handleReject = async () => {
    if (!selectedApproval || !rejectReason.trim()) {
      toast.error('Please provide a reason for rejection');
      return;
    }

    try {

      const response = await post(`/approvals/${selectedApproval.id}/reject`, { reason: rejectReason });

      toast.success('Entry rejected successfully!');
      setShowRejectModal(false);
      setSelectedApproval(null);
      setRejectReason('');
      fetchPendingApprovals(); // Refresh the list
    } catch (error) {
      console.error('Error rejecting entry:', error);
      console.error('Error details:', error.response?.data);

      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else if (error.response?.status === 404) {
        toast.error('Approval entry not found. It may have been processed already.');
        fetchPendingApprovals(); // Refresh to remove stale data
      } else {
        toast.error(`Failed to reject entry: ${error.response?.data?.detail || error.message}`);
      }
    }
  };

  const handleEditAndApprove = async () => {
    if (!selectedApproval) {
      toast.error('No entry selected');
      return;
    }

    try {

      const response = await post(`/approvals/${selectedApproval.id}/edit-and-approve`, editedData);

      toast.success(`Entry approved with changes! Edited: ${response.data.edited_fields.join(', ')}`);
      setShowEditModal(false);
      setSelectedApproval(null);
      setEditedData({});
      fetchPendingApprovals(); // Refresh the list
    } catch (error) {
      console.error('Error editing and approving:', error);
      console.error('Error details:', error.response?.data);

      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else if (error.response?.status === 404) {
        toast.error('Approval entry not found.');
        fetchPendingApprovals();
      } else {
        toast.error(`Failed to edit and approve: ${error.response?.data?.detail || error.message}`);
      }
    }
  };

  const calculateFinePayable = (net_weight, purity, wastage, ghat_weight) => {
    if (!net_weight || !purity) return 0;

    const netWt = parseFloat(net_weight) || 0;
    const ghatWt = parseFloat(ghat_weight) || 0;
    const purityVal = parseFloat(purity) || 0;

    // For 999 purity special case (can be entered as 99.9 or 999 for 100% pure gold)
    if (purityVal >= 99.9) {
      return parseFloat((netWt + ghatWt).toFixed(3));
    }

    // CORRECT FORMULA: Fine = (Net Weight × (Purity% + Wastage%)) + Ghat Weight
    // Purity is a percentage (0-100), wastage is also a percentage that ADDS to purity
    // Example: net=5g, purity=92, wastage=5, ghat=0.5
    //          → (5 × (92+5)%) + 0.5 = (5 × 97%) + 0.5 = 4.85 + 0.5 = 5.35g
    // Ghat is added AFTER purity calculation
    const wastageVal = parseFloat(wastage) || 0;
    return parseFloat(((netWt * (purityVal + wastageVal) / 100) + ghatWt).toFixed(3));
  };

  const openEditModal = (approval) => {
    setSelectedApproval(approval);
    // Initialize editedData with current values for easy editing
    if (approval.type === 'jewellery_entry' && approval.data.items && approval.data.items.length > 0) {
      // For jewellery entries, initialize with first item's data
      setEditedData({
        items: approval.data.items.map(item => ({ ...item }))
      });
    } else if (approval.type === 'settlement') {
      setEditedData({
        amount: approval.data.amount,
        mode: approval.data.mode
      });
    }
    setShowEditModal(true);
  };

  const formatAmount = (data, type) => {
    if (type === 'settlement') {
      // CRITICAL FIX: Show correct unit based on settlement type (same as NotificationSystem.js)
      // - fine_metal: show grams (fine gold)
      // - rate_cut: show grams converted to cash
      // - money: show rupees
      if (data.settlement_type === 'fine_metal') {
        return `${(data.amount || 0).toFixed(2)}g fine`;
      } else if (data.settlement_type === 'rate_cut') {
        // Rate cut: gold converted to cash at a specific rate
        return `${(data.amount || 0).toFixed(2)}g @ ₹${data.rate_per_gram || 0}/g`;
      } else {
        // Money settlement: cash payment
        return `₹${(data.amount || 0).toFixed(2)}`;
      }
    }

    // For jewellery entries, calculate total fine payable from all items
    if (type === 'jewellery_entry' && data.items && Array.isArray(data.items)) {
      const totalFine = data.items.reduce((total, item) => total + (item.fine_payable || 0), 0);
      return `${totalFine.toFixed(2)}g fine`;
    }

    return `${data.fine_payable || 0}g fine`;
  };

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getEntryTypeLabel = (type) => {
    const types = {
      'jewellery_entry': 'Jewellery Entry',
      'settlement': 'Settlement'
    };
    return types[type] || type;
  };

  const viewImage = (imageUrl, title = 'Image Preview') => {
    if (imageUrl) {
      // Convert any image URL format to authenticated API URL
      const apiUrl = convertToApiUrl(imageUrl);
      setCurrentImage(apiUrl);
      setImageTitle(title);
      setShowImageModal(true);
    } else {
      toast.error('No image available');
    }
  };

  const toggleExpanded = (approvalId) => {
    setExpandedApprovals(prev => ({
      ...prev,
      [approvalId]: !prev[approvalId]
    }));
  };

  const viewFullDetails = (approval) => {
    setSelectedApproval(approval);
    setShowDetailModal(true);
  };

  // Bulk approve handlers
  const toggleSelectApproval = (approvalId) => {
    setSelectedApprovals(prev =>
      prev.includes(approvalId)
        ? prev.filter(id => id !== approvalId)
        : [...prev, approvalId]
    );
  };

  const toggleSelectAll = () => {
    if (selectedApprovals.length === pendingApprovals.length) {
      setSelectedApprovals([]);
    } else {
      setSelectedApprovals(pendingApprovals.map(a => a.id));
    }
  };

  const handleBulkApprove = async () => {
    if (selectedApprovals.length === 0) {
      toast.error('Please select at least one entry to approve');
      return;
    }

    const confirmed = window.confirm(
      `Are you sure you want to approve ${selectedApprovals.length} ${selectedApprovals.length === 1 ? 'entry' : 'entries'}?`
    );

    if (!confirmed) return;

    setIsBulkApproving(true);
    try {

      const response = await post('/approvals/bulk-approve', selectedApprovals);

      toast.success(
        `${response.data.successful_count} ${response.data.successful_count === 1 ? 'entry' : 'entries'} approved successfully!` +
        (response.data.failed_count > 0 ? ` (${response.data.failed_count} failed)` : '')
      );

      // Show detailed error messages if any failed
      if (response.data.details && response.data.details.failed && response.data.details.failed.length > 0) {
        response.data.details.failed.forEach(failed => {
          toast.error(`Failed: ${failed.reason}`, { duration: 5000 });
        });
      }

      setSelectedApprovals([]);
      fetchPendingApprovals(); // Refresh the list
    } catch (error) {
      console.error('Error bulk approving entries:', error);
      console.error('Error response:', error.response?.data);

      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        toast.error(`Failed to bulk approve: ${error.response?.data?.detail || error.message}`);
      }
    } finally {
      setIsBulkApproving(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors">
      <Header
        title="Notification Center"
        subtitle="Review and approve pending entries & settlements"
      />

      {/* Notification Sound */}
      <audio ref={audioRef} preload="auto">
        <source src="data:audio/mpeg;base64,SUQzBAAAAAABEVRYWFgAAAAtAAADY29tbWVudABCaWdTb3VuZEJhbmsuY29tIC8gTGFTb25vdGhlcXVlLm9yZwBURU5DAAAALQAAAGM=" type="audio/mpeg" />
      </audio>

      <div className="container mx-auto px-4 py-6">
        {/* Tabs */}
        <div className="flex gap-2 mb-6">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-6 py-3 rounded-lg font-medium transition-colors ${
              activeTab === 'all'
                ? 'bg-amber-600 text-white shadow-md dark:bg-amber-700'
                : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:bg-gray-800 dark:hover:bg-gray-700'
            }`}
          >
            📋 All ({(pendingApprovals.length || 0) + (paymentReminders.length || 0)})
          </button>
          <button
            onClick={() => setActiveTab('approvals')}
            className={`px-6 py-3 rounded-lg font-medium transition-colors ${
              activeTab === 'approvals'
                ? 'bg-amber-600 text-white shadow-md dark:bg-amber-700'
                : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:bg-gray-800 dark:hover:bg-gray-700'
            }`}
          >
            ✅ Approvals ({pendingApprovals.length || 0})
          </button>
          <button
            onClick={() => setActiveTab('payment_reminders')}
            className={`px-6 py-3 rounded-lg font-medium transition-colors ${
              activeTab === 'payment_reminders'
                ? 'bg-amber-600 text-white shadow-md dark:bg-amber-700'
                : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:bg-gray-800 dark:hover:bg-gray-700'
            }`}
          >
            💰 Payment Reminders ({paymentReminders.length || 0})
          </button>
        </div>

        {isLoading ? (
          <div className="text-center py-12">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-amber-600 mx-auto"></div>
            <p className="mt-4 text-gray-600 dark:text-gray-400">Loading notifications...</p>
          </div>
        ) : (pendingApprovals.length === 0 && paymentReminders.length === 0) ? (
          <Card className="p-8 text-center border border-amber-200 dark:border-gray-700">
            <div className="text-center py-8">
              <svg className="w-16 h-16 text-gray-300 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <h3 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-2">All Caught Up!</h3>
              <p className="text-gray-600 dark:text-gray-400">No pending notifications at this time.</p>
            </div>
          </Card>
        ) : (
          <div className="space-y-4">
            <div className="bg-amber-100 border border-amber-300 rounded-lg p-4 mb-6">
              <h3 className="font-semibold text-amber-800">
                🔔 {pendingApprovals.length} Pending Approval{pendingApprovals.length !== 1 ? 's' : ''} •
                 💰 {paymentReminders.length} Payment Reminder{paymentReminders.length !== 1 ? 's' : ''}
              </h3>
              <p className="text-sm text-amber-700 mt-1">
                {activeTab === 'all' && 'Review pending approvals and payment reminders'}
                {activeTab === 'approvals' && 'Review each entry carefully before approving or rejecting'}
                {activeTab === 'payment_reminders' && 'Customers with pending or overdue payments'}
              </p>
            </div>

            {/* Payment Reminders Section */}
            {(activeTab === 'all' || activeTab === 'payment_reminders') && paymentReminders.length > 0 && (
              <div className="space-y-4 mb-8">
                <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-4">💰 Payment Reminders</h2>
                {paymentReminders.map((reminder) => (
                  <Card key={reminder.id} className="p-6 border border-red-200 dark:border-red-800 shadow-sm hover:shadow-md transition-shadow bg-red-50 dark:bg-red-900/20">
                    <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
                      <div className="flex-1">
                        <div className="flex items-center gap-3 mb-3">
                          <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                            {reminder.customer_name}
                          </h3>
                          <span className={`flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold ${
                            reminder.reminder_type === 'overdue'
                              ? 'bg-red-600 dark:bg-red-700 text-white shadow-md'
                              : 'bg-orange-500 dark:bg-orange-600 text-white shadow-md'
                          }`}>
                            {reminder.reminder_type === 'overdue' ? (
                              <>
                                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                  <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                </svg>
                                OVERDUE
                              </>
                            ) : (
                              <>
                                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                  <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clipRule="evenodd" />
                                </svg>
                                DUE TODAY
                              </>
                            )}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-gray-700 dark:text-gray-300">
                          <div className="flex items-center gap-2">
                            <span className="font-medium">Amount:</span>
                            <span className="text-red-700 dark:text-red-400 font-bold text-lg">₹{reminder.amount?.toLocaleString('en-IN')}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-medium">Due Date:</span>
                            <span className={reminder.reminder_type === 'overdue' ? 'text-red-700 dark:text-red-400 font-semibold' : 'text-gray-700 dark:text-gray-300'}>
                              {new Date(reminder.due_date).toLocaleDateString('en-IN')}
                            </span>
                          </div>
                          {reminder.status === 'sent' && (
                            <div className="flex items-center gap-1 text-green-600 dark:text-green-400">
                              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                              </svg>
                              <span className="text-xs font-medium">Notification Sent</span>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex gap-2 flex-shrink-0">
                        <Button
                          onClick={() => navigate(`/customer-installments?customer_id=${reminder.customer_id}`)}
                          className="bg-blue-600 hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-600 text-white font-medium shadow-md"
                        >
                          <svg className="w-4 h-4 inline mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.543 7-1.275 4.057-5.065 7-9.543 7-4.477 0-8.268-2.943-9.542-7z" />
                          </svg>
                          View Details
                        </Button>
                        <Button
                          onClick={async () => {
                            try {
                              // CRITICAL FIX #28: Backend expects PUT not POST
                              await put(`/payment-reminders/${reminder.id}/mark-paid`, {});
                              toast.success('Marked as paid!');
                              fetchPendingApprovals();
                            } catch (error) {
                              const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
                              toast.error(`Failed to update: ${errorMsg}`);
                            }
                          }}
                          className="bg-green-600 hover:bg-green-700 dark:bg-green-700 dark:hover:bg-green-600 text-white font-medium shadow-md"
                        >
                          <svg className="w-4 h-4 inline mr-1" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                          </svg>
                          Mark Paid
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}

            {/* Approvals Section */}
            {(activeTab === 'all' || activeTab === 'approvals') && pendingApprovals.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">✅ Pending Approvals</h2>

                  {/* Bulk Action Bar */}
                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pendingApprovals.length > 0 && selectedApprovals.length === pendingApprovals.length}
                        onChange={toggleSelectAll}
                        className="w-5 h-5 text-amber-600 border-gray-300 rounded focus:ring-amber-500 cursor-pointer"
                      />
                      <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                        Select All ({pendingApprovals.length})
                      </span>
                    </label>

                    <Button
                      onClick={handleBulkApprove}
                      disabled={selectedApprovals.length === 0 || isBulkApproving}
                      className={`${
                        selectedApprovals.length > 0
                          ? 'bg-green-600 hover:bg-green-700 dark:bg-green-700 dark:hover:bg-green-600'
                          : 'bg-gray-300 cursor-not-allowed'
                      } text-white font-medium shadow-md transition-colors`}
                    >
                      {isBulkApproving ? (
                        <>
                          <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white inline" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                          </svg>
                          Approving...
                        </>
                      ) : (
                        <>
                          ✅ Bulk Approve ({selectedApprovals.length})
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                {pendingApprovals.map((approval) => {
                  // Get supplier name for settlements
                  const getSupplierName = () => {
                    if (approval.type === 'jewellery_entry' && approval.data.items && approval.data.items.length > 0) {
                      return approval.data.items[0].supplier_name;
                    } else if (approval.type === 'settlement') {
                      return approval.data.supplier_name || 'Unknown Supplier';
                    }
                    return 'Unknown';
                  };

                  const supplierName = getSupplierName();
                  const isSettlement = approval.type === 'settlement';
                  const isJewellery = approval.type === 'jewellery_entry';

                  return (
              <Card key={approval.id} className={`overflow-hidden border-2 ${selectedApprovals.includes(approval.id) ? 'border-green-500 shadow-xl' : 'border-gray-200 dark:border-gray-700'} shadow-lg hover:shadow-2xl transition-all duration-300`}>
                {/* Header Banner - Color coded by type */}
                <div className={`px-6 py-4 ${isSettlement ? 'bg-gradient-to-r from-purple-600 to-pink-600' : 'bg-gradient-to-r from-emerald-600 to-teal-600'}`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      {/* Checkbox */}
                      <input
                        type="checkbox"
                        checked={selectedApprovals.includes(approval.id)}
                        onChange={() => toggleSelectApproval(approval.id)}
                        className="w-6 h-6 text-green-600 border-white rounded focus:ring-2 focus:ring-white cursor-pointer"
                      />

                      {/* Type Badge */}
                      <div className="flex items-center gap-3">
                        <span className="text-3xl">
                          {isSettlement ? '💰' : '💎'}
                        </span>
                        <div>
                          <h3 className="text-xl font-bold text-white">
                            {getEntryTypeLabel(approval.type)}
                          </h3>
                          <p className="text-sm text-white/90">
                            ID: {approval.id.substring(0, 8)}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Amount Badge */}
                    <div className="bg-white/20 backdrop-blur-sm px-6 py-3 rounded-xl border-2 border-white/30">
                      <p className="text-sm text-white/90 font-medium">Amount</p>
                      <p className="text-2xl font-bold text-white">
                        {formatAmount(approval.data, approval.type)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Main Content */}
                <div className="p-6">
                  {/* Supplier & Submission Info - PROMINENT */}
                  <div className="bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-blue-900/20 dark:to-indigo-900/20 rounded-xl p-5 mb-6 border-2 border-blue-200 dark:border-blue-700">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {/* Supplier - MOST IMPORTANT */}
                      <div className="md:col-span-2">
                        <div className="flex items-center gap-2 mb-2">
                          <svg className="w-5 h-5 text-blue-600" fill="currentColor" viewBox="0 0 20 20">
                            <path d="M9 6a3 3 0 11-6 0 3 3 0 016 0zM17 6a3 3 0 11-6 0 3 3 0 016 0zM12.93 17c.046-.327.07-.66.07-1a6.97 6.97 0 00-1.5-4.33A5 5 0 0119 16v1h-6.07zM6 11a5 5 0 015 5v1H1v-1a5 5 0 015-5z"/>
                          </svg>
                          <span className="text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase tracking-wider">Supplier</span>
                        </div>
                        <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                          {supplierName}
                        </p>
                      </div>

                      {/* Submitted By */}
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                          <svg className="w-5 h-5 text-gray-600" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" clipRule="evenodd"/>
                          </svg>
                          <span className="text-xs font-semibold text-gray-600 dark:text-gray-400 uppercase tracking-wider">Submitted By</span>
                        </div>
                        <p className="text-lg font-semibold text-gray-800 dark:text-gray-200">
                          {approval.submitted_by_name}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                          {formatDate(approval.submitted_at)}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Quick Summary - Type Specific */}
                  <div className={`rounded-xl p-4 mb-4 border-2 ${isSettlement ? 'bg-purple-50 border-purple-200 dark:bg-purple-900/20 dark:border-purple-700' : 'bg-emerald-50 border-emerald-200 dark:bg-emerald-900/20 dark:border-emerald-700'}`}>
                    <div className="flex items-center justify-between">
                      <div className="flex-1">
                        {isJewellery && approval.data.items && (
                          <div className="flex flex-wrap items-center gap-4">
                            <div className="flex items-center gap-2">
                              <span className="text-2xl">📦</span>
                              <div>
                                <p className="text-xs text-gray-600 dark:text-gray-400">Items</p>
                                <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                                  {approval.data.items.length} {approval.data.items.length === 1 ? 'Item' : 'Items'}
                                </p>
                              </div>
                            </div>
                            {approval.data.items.length === 1 && (
                              <>
                                <div className="flex items-center gap-2">
                                  <span className="text-2xl">⚖️</span>
                                  <div>
                                    <p className="text-xs text-gray-600 dark:text-gray-400">Net Weight</p>
                                    <p className="text-lg font-bold text-gray-800 dark:text-gray-200">
                                      {approval.data.items[0].net_weight}g
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-2xl">✨</span>
                                  <div>
                                    <p className="text-xs text-gray-600 dark:text-gray-400">Purity</p>
                                    <p className="text-lg font-bold text-gray-800 dark:text-gray-200">
                                      {approval.data.items[0].purity}%
                                    </p>
                                  </div>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                        {isSettlement && (
                          <div className="flex flex-wrap items-center gap-4">
                            <div className="flex items-center gap-2">
                              <span className="text-2xl">💵</span>
                              <div>
                                <p className="text-xs text-gray-600 dark:text-gray-400">Settlement Type</p>
                                <p className="text-lg font-bold text-purple-700 dark:text-purple-400">
                                  {approval.data.settlement_type === 'fine_metal' ? 'Fine Metal' :
                                   approval.data.settlement_type === 'rate_cut' ? 'Rate Cut' : 'Money'}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-2xl">💳</span>
                              <div>
                                <p className="text-xs text-gray-600 dark:text-gray-400">Payment Mode</p>
                                <p className="text-lg font-bold text-gray-800 dark:text-gray-200">
                                  {approval.data.mode || 'N/A'}
                                </p>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                      <Button
                        onClick={() => toggleExpanded(approval.id)}
                        className="bg-white hover:bg-gray-100 text-gray-700 border-2 border-gray-300 px-4 py-2 font-semibold"
                      >
                        {expandedApprovals[approval.id] ? '▲ Show Less' : '▼ Show More'}
                      </Button>
                    </div>
                  </div>

                    {/* Entry Details - Expandable */}
                    {expandedApprovals[approval.id] && approval.type === 'jewellery_entry' && approval.data.items && (
                      <div className="bg-gray-50 dark:bg-gray-800 p-4 rounded-lg mb-4">
                        <h4 className="font-medium text-gray-900 dark:text-gray-100 mb-3">📋 Detailed Jewellery Items:</h4>
                        <div className="space-y-3">
                          {approval.data.items.map((item, index) => (
                            <div key={index} className="bg-white p-3 rounded border">
                              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
                                <div>
                                  <span className="font-medium text-gray-700">Supplier:</span>
                                  <p className="text-gray-900 dark:text-gray-100">{item.supplier_name}</p>
                                </div>
                                <div>
                                  <span className="font-medium text-gray-700">Net Weight:</span>
                                  <p className="text-gray-900 dark:text-gray-100">{item.net_weight}g</p>
                                </div>
                                <div>
                                  <span className="font-medium text-gray-700">Purity:</span>
                                  <p className="text-gray-900 dark:text-gray-100">{item.purity}K</p>
                                </div>
                                <div>
                                  <span className="font-medium text-gray-700">Fine Payable:</span>
                                  <p className="text-amber-600 font-medium">{item.fine_payable}g</p>
                                </div>
                                {item.extra_charges > 0 && (
                                  <div>
                                    <span className="font-medium text-gray-700">Extra Charges:</span>
                                    <p className="text-gray-900 dark:text-gray-100">₹{item.extra_charges}</p>
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {expandedApprovals[approval.id] && approval.type === 'settlement' && (
                      <div className="bg-gray-50 dark:bg-gray-800 p-4 rounded-lg mb-4">
                        <h4 className="font-medium text-gray-900 dark:text-gray-100 mb-3">💰 Settlement Details:</h4>
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
                          <div>
                            <span className="font-medium text-gray-700">Amount:</span>
                            <p className="text-gray-900 dark:text-gray-100">
                              {approval.data.settlement_type === 'fine_metal' ? `${approval.data.amount}g fine` : `₹${approval.data.amount}`}
                            </p>
                          </div>
                          <div>
                            <span className="font-medium text-gray-700">Mode:</span>
                            <p className="text-gray-900 dark:text-gray-100">{approval.data.mode}</p>
                          </div>
                          {approval.data.description && (
                            <div className="md:col-span-3">
                              <span className="font-medium text-gray-700">Description:</span>
                              <p className="text-gray-900 dark:text-gray-100">{approval.data.description}</p>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                  {/* Notes */}
                  {approval.data.notes && (
                    <div className="bg-gradient-to-r from-yellow-50 to-amber-50 dark:from-yellow-900/20 dark:to-amber-900/20 p-4 rounded-xl border-2 border-yellow-300 dark:border-yellow-700 mb-4">
                      <div className="flex items-start gap-2">
                        <span className="text-2xl">📝</span>
                        <div className="flex-1">
                          <p className="text-xs font-semibold text-yellow-800 dark:text-yellow-400 uppercase tracking-wider mb-1">Notes</p>
                          <p className="text-sm text-gray-800 dark:text-gray-200 leading-relaxed">{approval.data.notes}</p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Image & Action Buttons */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
                    {/* Voucher Images */}
                    {approval.data.voucher_images && approval.data.voucher_images.length > 0 && (
                      <>
                        {approval.data.voucher_images.map((voucherImg, idx) => (
                          <Button
                            key={idx}
                            onClick={() => viewImage(voucherImg, `📄 Voucher Page ${idx + 1}`)}
                            className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white py-3 font-semibold shadow-lg"
                          >
                            📄 Voucher Page {idx + 1}
                          </Button>
                        ))}
                      </>
                    )}

                    {/* Single Voucher */}
                    {!approval.data.voucher_images && approval.data.voucher_image && (
                      <Button
                        onClick={() => viewImage(approval.data.voucher_image, '📄 Voucher Image')}
                        className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white py-3 font-semibold shadow-lg"
                      >
                        📄 View Voucher
                      </Button>
                    )}

                    {/* Jewellery Images */}
                    {isJewellery && approval.data.items?.some(item => item.jewellery_image) && (
                      <Button
                        onClick={() => {
                          const item = approval.data.items.find(item => item.jewellery_image);
                          viewImage(item.jewellery_image, '💎 Jewellery Image');
                        }}
                        className="bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white py-3 font-semibold shadow-lg"
                      >
                        💎 View Jewellery
                      </Button>
                    )}

                    {/* Settlement PDF Voucher Download — always available, even before approval */}
                    {isSettlement && (
                      <Button
                        onClick={() => downloadSettlementPDF(approval.data.id || approval.id)}
                        className="bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white py-3 font-semibold shadow-lg"
                      >
                        📥 Download Voucher PDF
                      </Button>
                    )}

                    {/* Full Details Button */}
                    <Button
                      onClick={() => viewFullDetails(approval)}
                      className="bg-gradient-to-r from-gray-700 to-gray-900 hover:from-gray-800 hover:to-black text-white py-3 font-semibold shadow-lg"
                    >
                      👁️ Full Details
                    </Button>
                  </div>

                  {/* Action Buttons - Large & Clear */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-4 border-t-2 border-gray-200 dark:border-gray-700">
                    <Button
                      onClick={() => handleApprove(approval.id)}
                      className="bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white py-4 text-lg font-bold shadow-xl transform hover:scale-105 transition-all"
                    >
                      <span className="text-2xl mr-2">✅</span>
                      Approve
                    </Button>

                    <Button
                      onClick={() => openEditModal(approval)}
                      className="bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white py-4 text-lg font-bold shadow-xl transform hover:scale-105 transition-all"
                    >
                      <span className="text-2xl mr-2">✏️</span>
                      Edit & Approve
                    </Button>

                    <Button
                      onClick={() => {
                        setSelectedApproval(approval);
                        setShowRejectModal(true);
                      }}
                      className="bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 text-white py-4 text-lg font-bold shadow-xl transform hover:scale-105 transition-all"
                    >
                      <span className="text-2xl mr-2">❌</span>
                      Reject
                    </Button>
                  </div>
                </div>
              </Card>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Full Details Modal */}
        {showDetailModal && selectedApproval && (() => {
          const getSupplierName = () => {
            if (selectedApproval.type === 'jewellery_entry' && selectedApproval.data.items && selectedApproval.data.items.length > 0) {
              return selectedApproval.data.items[0].supplier_name;
            } else if (selectedApproval.type === 'settlement') {
              return selectedApproval.data.supplier_name || 'Unknown Supplier';
            }
            return 'Unknown';
          };

          return (
          <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4 overflow-y-auto">
            <Card className="w-full max-w-4xl p-0 bg-white my-8 max-h-[90vh] overflow-y-auto">
              {/* Header with color coding */}
              <div className={`px-6 py-5 ${selectedApproval.type === 'settlement' ? 'bg-gradient-to-r from-purple-600 to-pink-600' : 'bg-gradient-to-r from-emerald-600 to-teal-600'}`}>
                <div className="flex justify-between items-start">
                  <div className="flex items-center gap-4">
                    <span className="text-5xl">
                      {selectedApproval.type === 'settlement' ? '💰' : '💎'}
                    </span>
                    <div>
                      <h3 className="text-3xl font-bold text-white mb-1">
                        {getEntryTypeLabel(selectedApproval.type)} - Full Details
                      </h3>
                      <p className="text-white/90 text-sm">
                        ID: {selectedApproval.id.substring(0, 12)}
                      </p>
                    </div>
                  </div>
                  <Button
                    onClick={() => setShowDetailModal(false)}
                    className="bg-white/20 hover:bg-white/30 text-white border-2 border-white/30 px-4 py-2"
                  >
                    ✕ Close
                  </Button>
                </div>
              </div>

              <div className="p-6">
                {/* Supplier Info - VERY PROMINENT */}
                <div className="bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-blue-900/20 dark:to-indigo-900/20 rounded-xl p-6 mb-6 border-2 border-blue-300 dark:border-blue-700">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <div className="flex items-center gap-2 mb-2">
                        <svg className="w-6 h-6 text-blue-600" fill="currentColor" viewBox="0 0 20 20">
                          <path d="M9 6a3 3 0 11-6 0 3 3 0 016 0zM17 6a3 3 0 11-6 0 3 3 0 016 0zM12.93 17c.046-.327.07-.66.07-1a6.97 6.97 0 00-1.5-4.33A5 5 0 0119 16v1h-6.07zM6 11a5 5 0 015 5v1H1v-1a5 5 0 015-5z"/>
                        </svg>
                        <span className="text-sm font-bold text-blue-700 dark:text-blue-400 uppercase tracking-wider">Supplier</span>
                      </div>
                      <p className="text-3xl font-bold text-gray-900 dark:text-gray-100">
                        {getSupplierName()}
                      </p>
                    </div>

                    <div>
                      <div className="flex items-center gap-2 mb-2">
                        <svg className="w-6 h-6 text-gray-600" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" clipRule="evenodd"/>
                        </svg>
                        <span className="text-sm font-bold text-gray-600 dark:text-gray-400 uppercase tracking-wider">Submitted By</span>
                      </div>
                      <p className="text-xl font-semibold text-gray-800 dark:text-gray-200">
                        {selectedApproval.submitted_by_name}
                      </p>
                      <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                        {formatDate(selectedApproval.submitted_at)}
                      </p>
                    </div>
                  </div>

                  {/* Amount Badge */}
                  <div className={`mt-4 px-6 py-4 rounded-xl border-2 ${selectedApproval.type === 'settlement' ? 'bg-purple-100 border-purple-300' : 'bg-emerald-100 border-emerald-300'}`}>
                    <p className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1">Total Amount</p>
                    <p className="text-3xl font-bold text-gray-900">
                      {formatAmount(selectedApproval.data, selectedApproval.type)}
                    </p>
                  </div>
                </div>

              {/* Jewellery Entry Details */}
              {selectedApproval.type === 'jewellery_entry' && selectedApproval.data.items && (
                <div className="mb-6">
                  <h4 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">💎 Jewellery Items ({selectedApproval.data.items.length})</h4>
                  <div className="space-y-4">
                    {selectedApproval.data.items.map((item, index) => (
                      <Card key={index} className="p-4 border border-gray-200">
                        <div className="flex items-start justify-between mb-3">
                          <h5 className="font-semibold text-gray-900 dark:text-gray-100">Item #{index + 1}</h5>
                          {item.jewellery_image && (
                            <Button
                              onClick={() => viewImage(item.jewellery_image)}
                              className="bg-purple-100 hover:bg-purple-200 text-purple-700 text-xs px-3 py-1"
                            >
                              🖼️ View Image
                            </Button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 text-sm">
                          <div>
                            <span className="font-medium text-gray-600 dark:text-gray-400">Supplier:</span>
                            <p className="text-gray-900 dark:text-gray-100 font-semibold">{item.supplier_name}</p>
                          </div>
                          <div>
                            <span className="font-medium text-gray-600 dark:text-gray-400">Net Weight:</span>
                            <p className="text-gray-900 dark:text-gray-100">{item.net_weight}g</p>
                          </div>
                          <div>
                            <span className="font-medium text-gray-600 dark:text-gray-400">Purity:</span>
                            <p className="text-gray-900 dark:text-gray-100">{item.purity}K</p>
                          </div>
                          <div>
                            <span className="font-medium text-gray-600 dark:text-gray-400">Fine Payable:</span>
                            <p className="text-amber-600 font-bold">{item.fine_payable}g</p>
                          </div>
                          {item.extra_charges > 0 && (
                            <div>
                              <span className="font-medium text-gray-600 dark:text-gray-400">Extra Charges:</span>
                              <p className="text-gray-900 dark:text-gray-100">₹{item.extra_charges}</p>
                            </div>
                          )}
                          {item.notes && (
                            <div className="col-span-full">
                              <span className="font-medium text-gray-600 dark:text-gray-400">Notes:</span>
                              <p className="text-gray-900 dark:text-gray-100">{item.notes}</p>
                            </div>
                          )}
                        </div>
                      </Card>
                    ))}
                  </div>
                </div>
              )}

              {/* Settlement Details */}
              {selectedApproval.type === 'settlement' && (
                <div className="mb-6">
                  <h4 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">💰 Settlement Information</h4>
                  <Card className="p-4 border border-gray-200">
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
                      <div>
                        <span className="font-medium text-gray-600 dark:text-gray-400">Amount:</span>
                        <p className="text-gray-900 dark:text-gray-100 font-bold text-lg">₹{selectedApproval.data.amount}</p>
                      </div>
                      <div>
                        <span className="font-medium text-gray-600 dark:text-gray-400">Payment Mode:</span>
                        <p className="text-gray-900 dark:text-gray-100">{selectedApproval.data.mode}</p>
                      </div>
                      {selectedApproval.data.description && (
                        <div className="col-span-full">
                          <span className="font-medium text-gray-600 dark:text-gray-400">Description:</span>
                          <p className="text-gray-900 dark:text-gray-100">{selectedApproval.data.description}</p>
                        </div>
                      )}
                    </div>
                  </Card>
                </div>
              )}

              {/* Notes */}
              {selectedApproval.data.notes && (
                <div className="mb-6">
                  <h4 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-2">📝 Additional Notes</h4>
                  <Card className="p-4 bg-blue-50 border border-blue-200">
                    <p className="text-blue-900">{selectedApproval.data.notes}</p>
                  </Card>
                </div>
              )}

              {/* Images Section */}
              <div className="mb-6">
                <h4 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-3">🖼️ Attachments</h4>
                <div className="flex gap-3 flex-wrap">
                  {/* Multi-voucher support */}
                  {selectedApproval.data.voucher_images && selectedApproval.data.voucher_images.length > 0 && (
                    selectedApproval.data.voucher_images.map((voucherImg, idx) => (
                      <Button
                        key={idx}
                        onClick={() => viewImage(voucherImg, `📄 Voucher Page ${idx + 1}`)}
                        className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-3"
                      >
                        📄 Voucher Page {idx + 1}
                      </Button>
                    ))
                  )}
                  {/* Fallback for old single voucher entries */}
                  {!selectedApproval.data.voucher_images && selectedApproval.data.voucher_image && (
                    <Button
                      onClick={() => viewImage(selectedApproval.data.voucher_image)}
                      className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-3"
                    >
                      📄 View Voucher Image
                    </Button>
                  )}
                  {selectedApproval.type === 'jewellery_entry' && selectedApproval.data.items &&
                   selectedApproval.data.items.filter(item => item.jewellery_image).length > 0 && (
                    <span className="text-sm text-gray-600 dark:text-gray-400 flex items-center">
                      💎 {selectedApproval.data.items.filter(item => item.jewellery_image).length} jewellery image(s) available (view from items above)
                    </span>
                  )}
                </div>
              </div>

                {/* Action Buttons */}
                <div className="grid grid-cols-2 gap-4 pt-6 border-t-2">
                  <Button
                    onClick={() => {
                      setShowDetailModal(false);
                      handleApprove(selectedApproval.id);
                    }}
                    className="bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white font-bold py-4 text-lg shadow-xl transform hover:scale-105 transition-all"
                  >
                    <span className="text-2xl mr-2">✅</span>
                    Approve Entry
                  </Button>
                  <Button
                    onClick={() => {
                      setShowDetailModal(false);
                      setShowRejectModal(true);
                    }}
                    className="bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 text-white font-bold py-4 text-lg shadow-xl transform hover:scale-105 transition-all"
                  >
                    <span className="text-2xl mr-2">❌</span>
                    Reject Entry
                  </Button>
                </div>
              </div>
            </Card>
          </div>
          );
        })()}

        {/* Reject Modal */}
        {showRejectModal && selectedApproval && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md p-6 bg-white">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">
                Reject Entry: {getEntryTypeLabel(selectedApproval.type)}
              </h3>

              <div className="mb-4">
                <Label htmlFor="rejectReason">Reason for Rejection *</Label>
                <textarea
                  id="rejectReason"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Please provide a clear reason for rejecting this entry..."
                  className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 min-h-[100px]"
                  required
                />
              </div>

              <div className="flex gap-3">
                <Button
                  onClick={handleReject}
                  disabled={!rejectReason.trim()}
                  className="flex-1 bg-red-600 hover:bg-red-700 dark:bg-red-700 dark:hover:bg-red-600 text-white disabled:opacity-50"
                >
                  Confirm Rejection
                </Button>
                <Button
                  onClick={() => {
                    setShowRejectModal(false);
                    setSelectedApproval(null);
                    setRejectReason('');
                  }}
                  className="flex-1 bg-gray-50 dark:bg-gray-8000 hover:bg-gray-600 text-white"
                >
                  Cancel
                </Button>
              </div>
            </Card>
          </div>
        )}

        {/* Edit & Approve Modal */}
        {showEditModal && selectedApproval && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4 overflow-y-auto">
            <Card className="w-full max-w-3xl p-6 bg-white my-8 max-h-[90vh] overflow-y-auto">
              <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-4">
                ✏️ Edit & Approve: {getEntryTypeLabel(selectedApproval.type)}
              </h3>

              <div className="bg-amber-50 border border-amber-200 dark:border-gray-700 rounded-lg p-3 mb-4">
                <p className="text-sm text-amber-800">
                  💡 <strong>Tip:</strong> Edit any incorrect details below (like weights, amounts, etc.) and approve in one step. Images will be preserved - no need to re-upload!
                </p>
              </div>

              {/* Jewellery Entry Editing */}
              {selectedApproval.type === 'jewellery_entry' && editedData.items && (
                <div className="space-y-4">
                  {editedData.items.map((item, index) => (
                    <Card key={index} className="p-4 border border-gray-200">
                      <h4 className="font-semibold text-gray-900 dark:text-gray-100 mb-3">Item #{index + 1}</h4>

                      <div className="grid grid-cols-2 gap-3">
                        {/* Purity Dropdown */}
                        <div>
                          <Label>Purity (Fine %) *</Label>
                          <select
                            value={item.purity || ''}
                            onChange={(e) => {
                              const newItems = [...editedData.items];
                              const purityVal = parseFloat(e.target.value);
                              newItems[index].purity = purityVal;
                              // Auto-disable wastage for 999 purity
                              if (purityVal >= 99.9) {
                                newItems[index].wastage_percent = 0;
                              }
                              // Auto-calculate fine payable
                              newItems[index].fine_payable = calculateFinePayable(
                                newItems[index].net_weight,
                                newItems[index].purity,
                                newItems[index].wastage_percent,
                                newItems[index].ghat_weight
                              );
                              setEditedData({ ...editedData, items: newItems });
                            }}
                            className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                          >
                            <option value="">Select Purity</option>
                            <option value="999">999 - Pure Gold (24K)</option>
                            <option value="92">92% - ~22K Gold</option>
                            <option value="84">84% - ~20K Gold</option>
                            <option value="76">76% - ~18K Gold</option>
                          </select>
                        </div>

                        {/* Gross Weight */}
                        <div>
                          <Label>Gross Weight (g) *</Label>
                          <Input
                            type="number"
                            step="0.01"
                            value={item.gross_weight || ''}
                            onChange={(e) => {
                              const newItems = [...editedData.items];
                              const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                              newItems[index].gross_weight = isNaN(val) ? 0 : val;
                              setEditedData({ ...editedData, items: newItems });
                            }}
                            className="mt-1"
                            placeholder="0.00"
                          />
                        </div>

                        {/* Net Weight */}
                        <div>
                          <Label>Net Weight (g) *</Label>
                          <Input
                            type="number"
                            step="0.01"
                            value={item.net_weight || ''}
                            onChange={(e) => {
                              const newItems = [...editedData.items];
                              const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                              newItems[index].net_weight = isNaN(val) ? 0 : val;
                              // Auto-calculate fine payable
                              newItems[index].fine_payable = calculateFinePayable(
                                newItems[index].net_weight,
                                newItems[index].purity,
                                newItems[index].wastage_percent,
                                newItems[index].ghat_weight
                              );
                              setEditedData({ ...editedData, items: newItems });
                            }}
                            className="mt-1"
                            placeholder="0.00"
                          />
                        </div>

                        {/* Wastage % */}
                        <div>
                          <Label>Wastage %</Label>
                          <Input
                            type="number"
                            step="0.1"
                            value={item.wastage_percent || ''}
                            onChange={(e) => {
                              const newItems = [...editedData.items];
                              const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                              newItems[index].wastage_percent = isNaN(val) ? 0 : val;
                              // Auto-calculate fine payable
                              newItems[index].fine_payable = calculateFinePayable(
                                newItems[index].net_weight,
                                newItems[index].purity,
                                newItems[index].wastage_percent,
                                newItems[index].ghat_weight
                              );
                              setEditedData({ ...editedData, items: newItems });
                            }}
                            className="mt-1"
                            placeholder="0.0"
                            disabled={item.purity === 999}
                          />
                          {item.purity === 999 && (
                            <p className="text-xs text-amber-600 mt-1">
                              Wastage disabled for 999 purity (100% pure gold)
                            </p>
                          )}
                        </div>

                        {/* Ghat/Rhodium/Other Charge */}
                        <div>
                          <Label>Ghat/Rhodium/Other (g)</Label>
                          <Input
                            type="number"
                            step="0.001"
                            value={item.ghat_weight || ''}
                            onChange={(e) => {
                              const newItems = [...editedData.items];
                              const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                              newItems[index].ghat_weight = isNaN(val) ? 0 : val;
                              // Auto-calculate fine payable
                              newItems[index].fine_payable = calculateFinePayable(
                                newItems[index].net_weight,
                                newItems[index].purity,
                                newItems[index].wastage_percent,
                                newItems[index].ghat_weight
                              );
                              setEditedData({ ...editedData, items: newItems });
                            }}
                            className="mt-1"
                            placeholder="0.000"
                          />
                          <p className="text-xs text-amber-600 mt-1">
                            999 fine gold charge (e.g., 0.05g rhodium)
                          </p>
                        </div>

                        {/* Fine Payable - Auto-calculated */}
                        <div className="col-span-2">
                          <Label>Fine Payable (g) * <span className="text-xs text-amber-600">(Auto-calculated)</span></Label>
                          <Input
                            type="number"
                            step="0.001"
                            value={item.fine_payable || ''}
                            readOnly
                            className="mt-1 bg-amber-50 cursor-not-allowed"
                            placeholder="0.000"
                          />
                        </div>

                        {/* Extra Charges */}
                        <div>
                          <Label>Extra Charges (₹)</Label>
                          <Input
                            type="number"
                            step="0.01"
                            value={item.extra_charges || ''}
                            onChange={(e) => {
                              const newItems = [...editedData.items];
                              const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                              newItems[index].extra_charges = isNaN(val) ? 0 : val;
                              setEditedData({ ...editedData, items: newItems });
                            }}
                            className="mt-1"
                            placeholder="0.00"
                          />
                        </div>

                        {/* Item Description */}
                        <div>
                          <Label>Item Description</Label>
                          <Input
                            type="text"
                            value={item.item_description || ''}
                            onChange={(e) => {
                              const newItems = [...editedData.items];
                              newItems[index].item_description = e.target.value;
                              setEditedData({ ...editedData, items: newItems });
                            }}
                            className="mt-1"
                            placeholder="e.g., Ring, Necklace, Bracelet"
                          />
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              )}

              {/* Settlement Editing */}
              {selectedApproval.type === 'settlement' && (
                <div className="space-y-3">
                  <div>
                    <Label htmlFor="editAmount">Amount (₹)</Label>
                    <Input
                      id="editAmount"
                      type="number"
                      step="0.01"
                      value={editedData.amount || ''}
                      onChange={(e) => setEditedData({ ...editedData, amount: parseFloat(e.target.value) })}
                      className="mt-1"
                    />
                  </div>

                  <div>
                    <Label htmlFor="editMode">Payment Mode</Label>
                    <Input
                      id="editMode"
                      type="text"
                      value={editedData.mode || ''}
                      onChange={(e) => setEditedData({ ...editedData, mode: e.target.value })}
                      className="mt-1"
                    />
                  </div>
                </div>
              )}

              <div className="flex gap-3 mt-6 pt-4 border-t">
                <Button
                  onClick={handleEditAndApprove}
                  className="flex-1 bg-amber-600 hover:bg-amber-700 text-white font-medium py-3"
                >
                  ✅ Save Changes & Approve
                </Button>
                <Button
                  onClick={() => {
                    setShowEditModal(false);
                    setSelectedApproval(null);
                    setEditedData({});
                  }}
                  className="flex-1 bg-gray-50 dark:bg-gray-8000 hover:bg-gray-600 text-white"
                >
                  Cancel
                </Button>
              </div>
            </Card>
          </div>
        )}

        {/* Refresh Button */}
        <div className="text-center mt-8">
          <Button
            onClick={fetchPendingApprovals}
            className="bg-amber-600 hover:bg-amber-700 text-white px-6 py-2"
          >
            🔄 Refresh Notifications
          </Button>
        </div>
      </div>

      {/* Image Modal */}
      {showImageModal && (
        <ImageModal
          imageUrl={currentImage}
          title={imageTitle}
          onClose={() => setShowImageModal(false)}
        />
      )}
    </div>
  );
};

export default NotificationCenter;