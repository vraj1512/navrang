import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import axios from 'axios';
import { toast } from 'sonner';
import { API } from '../App';

const NotificationSystem = () => {
  const { user, isAdmin } = useAuth(); // CRITICAL FIX #61: Removed token - now in httpOnly cookie
  const [notificationCount, setNotificationCount] = useState(0);
  const [showDropdown, setShowDropdown] = useState(false);
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const audioRef = useRef(null);
  const intervalRef = useRef(null);

  // CRITICAL FIX #61: Use httpOnly cookie for authentication
  const getAxiosConfig = () => ({
    headers: {
      'Content-Type': 'application/json'
    },
    withCredentials: true // Send httpOnly cookie automatically
  });

  // Notification sound (WhatsApp-style ting)
  const playNotificationSound = () => {
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(e => console.log('Audio play failed:', e));
    }
  };

  // CRITICAL FIX #51: Use useCallback to prevent stale closure in setInterval
  // CRITICAL FIX #61: Removed token dependency - authentication via httpOnly cookie
  const fetchNotificationCount = useCallback(async () => {
    if (!isAdmin()) return;

    try {
      const response = await axios.get(`${API}/approvals/count`, getAxiosConfig());
      const newCount = response.data.count;

      // Play sound if count increased (now uses fresh notificationCount value!)
      if (newCount > notificationCount && notificationCount !== 0) {
        playNotificationSound();
      }

      setNotificationCount(newCount);
    } catch (error) {
      console.error('Error fetching notification count:', error);
      // Don't show error toast - just silently fail
    }
  }, [isAdmin, notificationCount]); // Removed token dependency

  // Fetch pending approvals details
  const fetchPendingApprovals = async () => {
    if (!isAdmin()) return; // CRITICAL FIX #61: Removed token check

    try {
      // Add pagination parameters to avoid errors
      const response = await axios.get(`${API}/approvals?page=1&page_size=50&status=pending`, getAxiosConfig());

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
      const response = await axios.post(`${API}/approvals/${approvalId}/approve`, {}, getAxiosConfig());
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
      const response = await axios.post(`${API}/approvals/${approvalId}/reject`, { reason }, getAxiosConfig());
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
      return `₹${data.amount || 0}`;
    }

    // For jewellery entries, calculate total fine payable from all items
    if (type === 'jewellery_entry' && data.items && Array.isArray(data.items)) {
      const totalFine = data.items.reduce((total, item) => total + (item.fine_payable || 0), 0);
      return `${totalFine.toFixed(2)}g fine`;
    }

    return `${data.fine_payable || 0}g fine`;
  };

  // Don't show for non-admin users
  if (!isAdmin()) {
    return null;
  }

  return (
    <div className="relative">
      {/* Notification Sound */}
      <audio ref={audioRef} preload="auto">
        <source src="data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmYfCjCS1e/IeS4GJH/M7tiNOwkXZ7jr5J9NEQ1Mn9vvs2ceET2QuO/GeBYOIpHU8+6JOQgTYrfs6aJQEQs=" type="audio/wav" />
      </audio>

      {/* Notification Bell */}
      <div className="relative">
        <button
          onClick={() => setShowDropdown(!showDropdown)}
          className="relative p-2 rounded-lg bg-gray-100 hover:bg-gray-200 transition-colors"
          aria-label="Notifications"
        >
          <svg className="w-6 h-6 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
          </svg>

          {/* Notification Badge */}
          {notificationCount > 0 && (
            <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs rounded-full w-6 h-6 flex items-center justify-center font-bold animate-pulse">
              {notificationCount}
            </span>
          )}
        </button>

        {/* Dropdown */}
        {showDropdown && (
          <div className="absolute right-0 top-full mt-2 w-96 bg-white rounded-lg shadow-xl border border-gray-200 z-50 max-h-80 overflow-y-auto">
            <div className="p-4 border-b border-gray-200">
              <h3 className="font-semibold text-gray-900">Pending Approvals ({notificationCount})</h3>
            </div>

            {pendingApprovals.length === 0 ? (
              <div className="p-4 text-center text-gray-500">
                No pending approvals
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto">
                {pendingApprovals.map((approval) => (
                  <div key={approval.id} className="p-4 border-b border-gray-100 hover:bg-gray-50">
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <p className="font-medium text-gray-900">{formatType(approval.type)}</p>
                        <p className="text-sm text-gray-600">By: {approval.submitted_by_name}</p>
                        <p className="text-xs text-gray-500">
                          {new Date(approval.submitted_at).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-medium text-amber-600">
                          {formatAmount(approval.data, approval.type)}
                        </p>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <button
                        onClick={() => handleApprove(approval.id)}
                        className="flex-1 bg-green-500 hover:bg-green-600 text-white py-1 px-3 rounded text-sm font-medium transition-colors"
                      >
                        Approve
                      </button>
                      <button
                        onClick={() => {
                          const reason = prompt('Reason for rejection (optional):');
                          handleReject(approval.id, reason || 'No reason provided');
                        }}
                        className="flex-1 bg-red-500 hover:bg-red-600 text-white py-1 px-3 rounded text-sm font-medium transition-colors"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Close dropdown when clicking outside */}
      {showDropdown && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => setShowDropdown(false)}
        />
      )}
    </div>
  );
};

export default NotificationSystem;
