import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import apiClient, { getAuthHeaders } from '../utils/api';

const NotificationSystem = () => {
  const { user, isAdmin } = useAuth();
  const [notificationCount, setNotificationCount] = useState(0);
  const [showDropdown, setShowDropdown] = useState(false);
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const audioRef = useRef(null);
  const intervalRef = useRef(null);

  // Notification sound (WhatsApp-style ting)
  const playNotificationSound = () => {
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(e => console.log('Audio play failed:', e));
    }
  };

  // Fetch notification count using apiClient
  const fetchNotificationCount = useCallback(async () => {
    if (!isAdmin()) return;

    try {
      const response = await apiClient.get('/approvals/count');
      const newCount = response.data.count;

      // Play sound if count increased
      if (newCount > notificationCount && notificationCount !== 0) {
        playNotificationSound();
      }

      setNotificationCount(newCount);
    } catch (error) {
      console.error('Error fetching notification count:', error);
      // Don't show error toast - just silently fail
    }
  }, [isAdmin, notificationCount]);

  // Fetch pending approvals details
  const fetchPendingApprovals = async () => {
    if (!isAdmin()) return;

    try {
      // Add pagination parameters to avoid errors
      const response = await apiClient.get('/approvals?page=1&page_size=50&status=pending');

      // Handle paginated response
      if (response.data && response.data.items) {
        setPendingApprovals(response.data.items);
      } else if (Array.isArray(response.data)) {
        setPendingApprovals(response.data);
      } else {
        setPendingApprovals([]);
      }
    } catch (error) {
      console.error('Error fetching pending approvals:', error);
      // Don't show error toast for bell icon - just log it
      setPendingApprovals([]);
    }
  };

  // Real-time polling for notifications - CRITICAL FIX #61: Removed token dependency
  useEffect(() => {
    if (isAdmin()) {
      fetchNotificationCount();

      // Poll every 10 seconds for real-time updates
      intervalRef.current = setInterval(fetchNotificationCount, 10000);

      return () => {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
        }
      };
    }
  }, [user, isAdmin, fetchNotificationCount]); // Removed token dependency

  // Fetch details when dropdown opens - CRITICAL FIX #61: Removed token dependency
  useEffect(() => {
    if (showDropdown && isAdmin()) {
      fetchPendingApprovals();
    }
  }, [showDropdown, isAdmin]); // Removed token dependency

  // Approve/Reject functions
  const handleApprove = async (approvalId) => {
    try {
      console.log('Approving entry with ID:', approvalId);
      const response = await apiClient.post(`/approvals/${approvalId}/approve`, {});
      console.log('Approval response:', response.data);
      toast.success('Entry approved successfully!');
      fetchPendingApprovals();
      fetchNotificationCount();
    } catch (error) {
      console.error('Error approving entry:', error);
      console.error('Error details:', error.response);
      if (error.response && error.response.status === 401) {
        toast.error('Authentication failed. Please login again.');
      } else if (error.response && error.response.status === 404) {
        toast.error('Approval entry not found. It may have been processed already.');
      } else {
        const detail = error.response && error.response.data && error.response.data.detail;
        toast.error(`Failed to approve entry: ${detail || error.message}`);
      }
    }
  };

  const handleReject = async (approvalId, reason) => {
    try {
      console.log('Rejecting entry with ID:', approvalId, 'Reason:', reason);
      const response = await apiClient.post(`/approvals/${approvalId}/reject`, { reason });
      console.log('Rejection response:', response.data);
      toast.success('Entry rejected successfully!');
      fetchPendingApprovals();
      fetchNotificationCount();
    } catch (error) {
      console.error('Error rejecting entry:', error);
      console.error('Error details:', error.response);
      if (error.response && error.response.status === 401) {
        toast.error('Authentication failed. Please login again.');
      } else if (error.response && error.response.status === 404) {
        toast.error('Approval entry not found. It may have been processed already.');
      } else {
        const detail = error.response && error.response.data && error.response.data.detail;
        toast.error(`Failed to reject entry: ${detail || error.message}`);
      }
    }
  };

  const formatType = (type) => {
    return type === 'jewellery_entry' ? 'Jewellery Entry' : 'Settlement';
  };

  const formatAmount = (data, type) => {
    if (type === 'settlement') {
      // CRITICAL FIX: Show correct unit based on settlement type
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

  // Debug logging
  console.log('NotificationSystem - User:', user);
  console.log('NotificationSystem - isAdmin():', isAdmin());
  console.log('NotificationSystem - user?.role:', user?.role);

  // Don't show for non-admin users
  if (!isAdmin()) {
    console.log('NotificationSystem - Returning null (not admin)');
    return null;
  }

  console.log('NotificationSystem - Rendering notification bell');
  return (
    <>
      {/* Notification Sound */}
      <audio ref={audioRef} preload="auto">
        <source src="data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmYfCjCS1e/IeS4GJH/M7tiNOwkXZ7jr5J9NEQ1Mn9vvs2ceET2QuO/GeBYOIpHU8+6JOQgTYrfs6aJQEQs=" type="audio/wav" />
      </audio>

      {/* Redesigned Modern Notification Bell */}
      <div className="relative">
        <button
          onClick={() => setShowDropdown(!showDropdown)}
          className={`relative p-2.5 rounded-xl transition-all duration-300 ${
            notificationCount > 0
              ? 'bg-gradient-to-br from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 shadow-lg hover:shadow-xl'
              : 'bg-gradient-to-br from-gray-100 to-gray-200 dark:from-gray-700 dark:to-gray-800 hover:from-gray-200 hover:to-gray-300 dark:hover:from-gray-600 dark:hover:to-gray-700'
          }`}
          aria-label="Notifications"
          title={notificationCount > 0 ? `${notificationCount} pending approval${notificationCount !== 1 ? 's' : ''}` : 'No pending approvals'}
        >
          <svg
            className={`w-6 h-6 transition-all duration-300 ${
              notificationCount > 0
                ? 'text-white animate-bounce'
                : 'text-gray-600 dark:text-gray-300'
            }`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2.5"
              d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
            />
          </svg>

          {/* Redesigned Notification Badge with Pulse Effect */}
          {notificationCount > 0 && (
            <div className="absolute -top-1 -right-1">
              <span className="relative flex h-7 w-7">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-7 w-7 bg-gradient-to-br from-red-500 to-red-600 text-white text-xs font-bold items-center justify-center shadow-lg">
                  {notificationCount > 99 ? '99+' : notificationCount}
                </span>
              </span>
            </div>
          )}
        </button>

        {/* Redesigned Modern Dropdown with Glassmorphism */}
        {showDropdown && (
          <div className="absolute right-0 top-full mt-3 w-96 max-w-[calc(100vw-2rem)] bg-white/95 dark:bg-gray-900/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 z-50 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
            {/* Header with Gradient */}
            <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-red-500 p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-white text-lg flex items-center gap-2">
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M10 2a6 6 0 00-6 6v3.586l-.707.707A1 1 0 004 14h12a1 1 0 00.707-1.707L16 11.586V8a6 6 0 00-6-6zM10 18a3 3 0 01-3-3h6a3 3 0 01-3 3z" />
                  </svg>
                  Pending Approvals
                </h3>
                <div className="flex items-center gap-2">
                  <span className="bg-white/20 backdrop-blur-sm text-white text-sm font-bold px-3 py-1 rounded-full">
                    {notificationCount}
                  </span>
                  <button
                    onClick={() => setShowDropdown(false)}
                    className="text-white/80 hover:text-white hover:bg-white/20 p-1 rounded-lg transition-colors"
                    aria-label="Close"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>

            {/* Content */}
            {pendingApprovals.length === 0 ? (
              <div className="p-8 text-center">
                <div className="mx-auto w-16 h-16 bg-green-100 dark:bg-green-900/30 rounded-full flex items-center justify-center mb-3">
                  <svg className="w-8 h-8 text-green-600 dark:text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <p className="font-semibold text-gray-900 dark:text-gray-100 mb-1">All Caught Up!</p>
                <p className="text-sm text-gray-500 dark:text-gray-400">No pending approvals at this time</p>
              </div>
            ) : (
              <div className="max-h-[28rem] overflow-y-auto">
                {pendingApprovals.map((approval, index) => (
                  <div
                    key={approval.id}
                    className={`p-4 ${
                      index !== pendingApprovals.length - 1 ? 'border-b border-gray-200 dark:border-gray-700' : ''
                    } hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors`}
                  >
                    {/* Header */}
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${
                            approval.type === 'jewellery_entry'
                              ? 'bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300'
                              : 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300'
                          }`}>
                            {approval.type === 'jewellery_entry' ? '💎' : '💰'}
                            {formatType(approval.type)}
                          </span>
                        </div>
                        <p className="text-sm text-gray-600 dark:text-gray-400 flex items-center gap-1">
                          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" clipRule="evenodd" />
                          </svg>
                          {approval.submitted_by_name}
                        </p>
                        <p className="text-xs text-gray-400 dark:text-gray-500 flex items-center gap-1 mt-0.5">
                          <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clipRule="evenodd" />
                          </svg>
                          {new Date(approval.submitted_at).toLocaleString('en-IN', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </p>
                      </div>
                      <div className="ml-3 text-right">
                        <p className="text-lg font-bold bg-gradient-to-r from-amber-600 to-orange-600 bg-clip-text text-transparent">
                          {formatAmount(approval.data, approval.type)}
                        </p>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleApprove(approval.id)}
                        className="flex-1 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white py-2.5 px-4 rounded-xl text-sm font-semibold transition-all duration-200 hover:shadow-lg hover:scale-105 flex items-center justify-center gap-1.5"
                      >
                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                        </svg>
                        Approve
                      </button>
                      <button
                        onClick={() => {
                          const reason = prompt('Reason for rejection (optional):');
                          if (reason !== null) {
                            handleReject(approval.id, reason || 'No reason provided');
                          }
                        }}
                        className="flex-1 bg-gradient-to-r from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 text-white py-2.5 px-4 rounded-xl text-sm font-semibold transition-all duration-200 hover:shadow-lg hover:scale-105 flex items-center justify-center gap-1.5"
                      >
                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                        </svg>
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Footer with View All Button */}
            {pendingApprovals.length > 0 && (
              <div className="p-3 bg-gray-50 dark:bg-gray-800/50 border-t border-gray-200 dark:border-gray-700">
                <a
                  href="/notifications"
                  className="block text-center text-sm font-semibold text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 transition-colors"
                >
                  View All Approvals →
                </a>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Close dropdown when clicking outside */}
      {showDropdown && (
        <div
          className="fixed inset-0 z-30"
          onClick={() => setShowDropdown(false)}
        />
      )}
    </>
  );
};

export default NotificationSystem;
