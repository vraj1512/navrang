import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Card } from './ui/card';
import { Button } from './ui/button';
import { get } from '../utils/api';
import { toast } from 'sonner';
import { X, Trash2 } from 'lucide-react';
import { useSwipeable } from 'react-swipeable';

// Notification types
const NotificationTypes = {
  PAYMENT_RECEIVED: 'payment',
  APPROVAL_NEEDED: 'approval',
  PAYMENT_REMINDER: 'reminder',
  SYSTEM_ALERT: 'system',
  JEWELLERY_ENTRY: 'jewellery',
  SETTLEMENT_CREATED: 'settlement'
};

const DashboardNotifications = () => {
  const { user, isAdmin, isStaff } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const [overduePlans, setOverduePlans] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [notificationPermission, setNotificationPermission] = useState('default');
  const [oneSignalReady, setOneSignalReady] = useState(false);
  const [dismissedNotifications, setDismissedNotifications] = useState(() => {
    // Load dismissed notifications from localStorage
    try {
      const stored = localStorage.getItem('dismissedNotifications');
      return stored ? JSON.parse(stored) : [];
    } catch (error) {
      console.error('Failed to load dismissed notifications:', error);
      return [];
    }
  });
  const [swipedNotification, setSwipedNotification] = useState(null);

  useEffect(() => {
    // Check if OneSignal is initialized
    checkOneSignalInitialization();
    fetchDashboardNotifications();

    // Set up periodic refresh
    const interval = setInterval(fetchDashboardNotifications, 30000); // 30 seconds

    return () => clearInterval(interval);
  }, [user]);

  const checkOneSignalInitialization = async () => {
    // Try to initialize OneSignal with retries over 10 seconds max
    const maxRetries = 10;
    const retryDelay = 1000; // 1 second between retries

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        console.log(`OneSignal check attempt ${attempt + 1}/${maxRetries}`);

        // Check if OneSignal is available on window object
        if (window.OneSignal) {
          console.log('OneSignal found on window object');

          // Try to check if it's actually ready
          const isPushSupported = await window.OneSignal.Notifications.isPushSupported();
          console.log('Push supported:', isPushSupported);

          if (isPushSupported) {
            const permission = await window.OneSignal.Notifications.permission;
            setNotificationPermission(permission ? 'granted' : 'default');
            console.log('Permission status:', permission);

            // Tag user with role if permission granted
            if (permission && user) {
              await window.OneSignal.User.addTag('role', user.role);
              await window.OneSignal.User.addTag('userId', user.id);
              console.log('User tagged with role:', user.role);
            }
          }

          setOneSignalReady(true);
          console.log('OneSignal ready!');
          return; // Success! Exit the retry loop
        }

        // OneSignal not ready yet, wait before retry
        await new Promise(resolve => setTimeout(resolve, retryDelay));

      } catch (error) {
        console.warn(`OneSignal check attempt ${attempt + 1} failed:`, error);

        // If this is the last attempt, give up
        if (attempt === maxRetries - 1) {
          console.error('OneSignal initialization failed after all retries');
          setOneSignalReady(false);
          toast.error('Notification service unavailable. App will work without push notifications.');
        } else {
          // Wait before next retry
          await new Promise(resolve => setTimeout(resolve, retryDelay));
        }
      }
    }

    // If we get here, all retries failed
    console.warn('OneSignal not available after 10 seconds, continuing without it');
    setOneSignalReady(false);
  };

  const fetchDashboardNotifications = async () => {
    try {
      const promises = [];

      // Fetch unified notifications (approvals + payment reminders)
      if (isAdmin() || isStaff()) {
        promises.push(get('/notifications'));
      }

      const results = await Promise.all(promises.filter(Boolean));

      if (results[0]) {
        processNotifications(results[0].data);
      }

    } catch (error) {
      console.error('Error fetching notifications:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchOverdueInstallments = async () => {
    // DISABLED: Backend endpoint /api/installment-plans/{customer_id} returns 405
    // This feature requires backend fix before it can work
    console.log('⚠️ Overdue installments check disabled (backend endpoint broken)');
    return { data: [] };

    /* COMMENTED OUT UNTIL BACKEND IS FIXED
    try {
      const response = await get('/customers');
      // Handle both paginated and non-paginated responses
      const customers = response.data?.items || response.data || [];
      const overdue = [];

      // Ensure customers is an array
      if (!Array.isArray(customers)) {
        console.warn('Customers response is not an array:', customers);
        return { data: [] };
      }

      for (const customer of customers) {
        try {
          const plansResponse = await get(`/installment-plans/${customer.id}`);
          // Handle both paginated and non-paginated responses
          const plans = plansResponse.data?.items || plansResponse.data || [];

          // Ensure plans is an array
          if (!Array.isArray(plans)) {
            console.warn('Plans response is not an array:', plans);
            continue;
          }

          for (const plan of plans) {
            if (plan.is_active && plan.remaining_amount > 0) {
              try {
                const scheduleResponse = await get(`/installment-plans/${plan.id}/schedule`);
                // Handle both paginated and non-paginated responses
                const schedules = scheduleResponse.data?.items || scheduleResponse.data || [];

                // Ensure schedules is an array
                if (!Array.isArray(schedules)) {
                  console.warn('Schedules response is not an array:', schedules);
                  continue;
                }

                const overdueSchedules = schedules.filter(s =>
                  s.status === 'overdue' || (s.status === 'pending' && new Date(s.due_date) < new Date())
                );

                if (overdueSchedules.length > 0) {
                  overdue.push({
                    customer: customer.name,
                    plan: plan,
                    overdueCount: overdueSchedules.length,
                    totalOverdue: overdueSchedules.reduce((sum, s) => sum + (s.due_amount - s.paid_amount), 0)
                  });
                }
              } catch (scheduleError) {
                // Silently skip if schedule endpoint fails (405 or other errors)
                console.warn(`Skipping schedule fetch for plan ${plan.id}:`, scheduleError.message);
                continue;
              }
            }
          }
        } catch (planError) {
          // Silently skip if installment plans endpoint fails (405 or other errors)
          console.warn(`Skipping plans fetch for customer ${customer.id}:`, planError.message);
          continue;
        }
      }

      return { data: overdue };
    } catch (error) {
      console.error('Error fetching overdue installments:', error);
      return { data: [] };
    }
    */
  };

  const processNotifications = (notificationsData) => {
    const allNotifications = [];

    // Process approvals (admin only)
    if (isAdmin() && notificationsData.approvals) {
      const approvals = Array.isArray(notificationsData.approvals) ? notificationsData.approvals : [];
      setPendingApprovals(approvals);

      approvals.forEach(approval => {
        allNotifications.push({
          id: `approval-${approval.id}`,
          type: NotificationTypes.APPROVAL_NEEDED,
          title: 'Approval Required',
          message: `${approval.submitted_by} submitted ${approval.approval_type === 'jewellery_entry' ? 'jewellery entry' : 'settlement'} for approval`,
          timestamp: approval.submitted_at,
          priority: 'high',
          action: () => window.location.href = '/notifications'
        });
      });
    }

    // Process payment reminders (admin & staff)
    if ((isAdmin() || isStaff()) && notificationsData.payment_reminders) {
      const reminders = Array.isArray(notificationsData.payment_reminders) ? notificationsData.payment_reminders : [];

      reminders.forEach(reminder => {
        allNotifications.push({
          id: `reminder-${reminder.id}`,
          type: NotificationTypes.PAYMENT_REMINDER,
          title: reminder.reminder_type === 'overdue' ? '🚨 Overdue Payment' : '💰 Payment Due',
          message: `${reminder.customer_name} - ₹${reminder.amount.toLocaleString('en-IN')} ${reminder.reminder_type === 'overdue' ? 'overdue' : 'due today'}`,
          timestamp: reminder.due_date,
          priority: reminder.reminder_type === 'overdue' ? 'high' : 'medium',
          action: () => window.location.href = '/notifications'
        });
      });
    }

    // Sort by priority and timestamp
    allNotifications.sort((a, b) => {
      const priorityOrder = { 'high': 3, 'medium': 2, 'low': 1 };
      if (priorityOrder[a.priority] !== priorityOrder[b.priority]) {
        return priorityOrder[b.priority] - priorityOrder[a.priority];
      }
      return new Date(b.timestamp) - new Date(a.timestamp);
    });

    setNotifications(allNotifications.slice(0, 10)); // Keep latest 10
  };

  const handleNotificationClick = (notification) => {
    if (notification.action) {
      notification.action();
    }
  };

  const handleDismissNotification = (notificationId, e) => {
    e.stopPropagation(); // Prevent card click event
    setDismissedNotifications(prev => {
      const updated = [...prev, notificationId];
      // Save to localStorage for persistence across reloads
      try {
        localStorage.setItem('dismissedNotifications', JSON.stringify(updated));
      } catch (error) {
        console.error('Failed to save dismissed notifications:', error);
      }
      return updated;
    });
    toast.success('Notification dismissed');
  };

  const enableNotifications = async () => {
    try {
      if (!oneSignalReady || !window.OneSignal) {
        toast.error('OneSignal is not initialized yet. Please wait a moment and try again.');
        return;
      }

      // Request permission using OneSignal
      await window.OneSignal.Slidedown.promptPush();

      // Wait a bit for permission to be processed
      await new Promise(resolve => setTimeout(resolve, 1000));

      // Check permission status
      const permission = await window.OneSignal.Notifications.permission;
      setNotificationPermission(permission ? 'granted' : 'denied');

      if (permission) {
        // Tag user with their role for targeted notifications
        if (user) {
          await window.OneSignal.User.addTag('role', user.role);
          await window.OneSignal.User.addTag('userId', user.id);
          console.log('User tagged successfully');
        }
        toast.success('Notifications enabled! You will receive alerts even when the app is closed.');
      } else {
        toast.error('Notification permission denied. You can enable it in your browser settings.');
      }
    } catch (error) {
      console.error('Failed to enable notifications:', error);
      toast.error('Failed to enable notifications. Please check your browser settings.');
    }
  };

  const sendTestNotification = async () => {
    try {
      if (!oneSignalReady || !window.OneSignal) {
        toast.error('OneSignal is not initialized yet. Please wait a moment and try again.');
        return;
      }

      const permission = await window.OneSignal.Notifications.permission;
      if (!permission) {
        toast.error('Please enable notifications first.');
        return;
      }

      // Send a test notification using browser's Notification API
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('Test Notification - Navrang Jewellers', {
          body: 'Push notifications are working! You will receive alerts even when the app is closed.',
          icon: '/logo192.png',
          tag: 'test-notification',
        });
        toast.success('Test notification sent! Check your browser notifications.');
      } else {
        toast.error('Notification permission not granted.');
      }
    } catch (error) {
      console.error('Test notification failed:', error);
      toast.error('Test notification failed. Please check browser permissions.');
    }
  };

  const getPriorityColor = (priority) => {
    switch (priority) {
      case 'high': return 'border-red-200 bg-red-50';
      case 'medium': return 'border-yellow-200 bg-yellow-50';
      default: return 'border-blue-200 bg-blue-50';
    }
  };

  const getTypeIcon = (type) => {
    switch (type) {
      case NotificationTypes.APPROVAL_NEEDED: return '⚠️';
      case NotificationTypes.PAYMENT_REMINDER: return '💰';
      case NotificationTypes.SYSTEM_ALERT: return '🔔';
      default: return '📢';
    }
  };

  // Swipeable Notification Item Component
  const SwipeableNotificationItem = ({ notification }) => {
    const [offset, setOffset] = useState(0);
    const [isSwiping, setIsSwiping] = useState(false);

    const handlers = useSwipeable({
      onSwiping: (eventData) => {
        if (eventData.dir === 'Left') {
          setIsSwiping(true);
          setOffset(Math.max(eventData.deltaX, -100)); // Limit to -100px
        }
      },
      onSwiped: (eventData) => {
        setIsSwiping(false);
        if (eventData.dir === 'Left' && Math.abs(eventData.deltaX) > 80) {
          // Swipe threshold met - dismiss notification
          handleDismissNotification(notification.id, { stopPropagation: () => {} });
          setOffset(0);
        } else {
          // Snap back
          setOffset(0);
        }
      },
      trackMouse: false,
      trackTouch: true
    });

    return (
      <div className="relative overflow-hidden">
        {/* Delete background */}
        <div
          className="absolute inset-0 bg-red-500 flex items-center justify-end px-4 rounded-lg"
          style={{ opacity: Math.abs(offset) / 100 }}
        >
          <Trash2 className="w-5 h-5 text-white" />
        </div>

        {/* Notification content */}
        <div
          {...handlers}
          style={{
            transform: `translateX(${offset}px)`,
            transition: isSwiping ? 'none' : 'transform 0.3s ease-out'
          }}
          onClick={() => !isSwiping && handleNotificationClick(notification)}
          className={`p-3 rounded-lg border cursor-pointer transition-colors hover:shadow-md ${getPriorityColor(notification.priority)} relative bg-white`}
        >
          {/* iOS/Android style dismiss button - Always visible */}
          <button
            onClick={(e) => handleDismissNotification(notification.id, e)}
            className="absolute top-2 right-2 p-1 rounded-full bg-gray-300 hover:bg-red-500 text-gray-600 hover:text-white transition-all duration-200 z-10 shadow-sm"
            title="Dismiss notification"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-start gap-3 pr-8">
            <span className="text-lg">{getTypeIcon(notification.type)}</span>
            <div className="flex-1 min-w-0">
              <h4 className="font-medium text-gray-900 truncate">{notification.title}</h4>
              <p className="text-sm text-gray-600 mt-1">{notification.message}</p>
              <p className="text-xs text-gray-400 mt-1">
                {new Date(notification.timestamp).toLocaleString('en-IN')}
              </p>
            </div>
            <div className="flex-shrink-0">
              <span className={`px-2 py-1 text-xs rounded-full ${
                notification.priority === 'high' ? 'bg-red-100 text-red-800' :
                notification.priority === 'medium' ? 'bg-yellow-100 text-yellow-800' :
                'bg-blue-100 text-blue-800'
              }`}>
                {notification.priority}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  if (isLoading) {
    return (
      <Card className="p-4 border border-amber-200">
        <div className="flex items-center justify-center py-4">
          <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-amber-600"></div>
          <span className="ml-2 text-gray-600">Loading notifications...</span>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-4 border border-amber-200">
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-lg font-semibold text-gray-900 flex items-center">
          🔔 Notification Center
          {notifications.filter(n => !dismissedNotifications.includes(n.id)).length > 0 && (
            <span className="ml-2 bg-red-500 text-white text-xs rounded-full px-2 py-1">
              {notifications.filter(n => !dismissedNotifications.includes(n.id)).length}
            </span>
          )}
        </h3>

        <div className="flex gap-2">
          {notificationPermission !== 'granted' && (
            <Button
              onClick={enableNotifications}
              disabled={!oneSignalReady}
              className="bg-amber-600 hover:bg-amber-700 text-white text-sm px-3 py-1 disabled:opacity-50"
            >
              {oneSignalReady ? 'Enable Push Notifications' : 'Loading...'}
            </Button>
          )}
          {notificationPermission === 'granted' && (
            <Button
              onClick={sendTestNotification}
              className="bg-blue-600 hover:bg-blue-700 text-white text-sm px-3 py-1"
            >
              🔔 Test Notification
            </Button>
          )}
        </div>
      </div>

      {notificationPermission === 'granted' && (
        <div className="mb-3 p-2 bg-green-50 border border-green-200 rounded text-sm text-green-700">
          ✅ Push notifications enabled - You'll receive alerts even when the app is closed
        </div>
      )}

      {!oneSignalReady && (
        <div className="mb-3 p-2 bg-yellow-50 border border-yellow-200 rounded text-sm text-yellow-700">
          ⚠️ Push notifications unavailable. Check browser console for details or continue using the app normally.
        </div>
      )}

      <div className="space-y-2 max-h-96 overflow-y-auto">
        {notifications.filter(n => !dismissedNotifications.includes(n.id)).length === 0 ? (
          <div className="text-center py-8 text-gray-500">
            <svg className="w-12 h-12 text-gray-300 mx-auto mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-5 5v-5zM11 17H6l5 5v-5zM12 12a4 4 0 108 0 4 4 0 00-8 0z" />
            </svg>
            <p className="font-medium">All caught up!</p>
            <p className="text-sm">No pending notifications at this time.</p>
          </div>
        ) : (
          notifications
            .filter(n => !dismissedNotifications.includes(n.id))
            .map((notification) => (
              <SwipeableNotificationItem
                key={notification.id}
                notification={notification}
              />
            ))
        )}
      </div>

      {/* Quick Summary */}
      <div className="mt-4 pt-3 border-t border-amber-200">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
          {isAdmin() && (
            <div>
              <div className="text-2xl font-bold text-red-600">{pendingApprovals.length}</div>
              <div className="text-xs text-gray-600">Pending Approvals</div>
            </div>
          )}
          <div>
            <div className="text-2xl font-bold text-yellow-600">{overduePlans.length}</div>
            <div className="text-xs text-gray-600">Overdue Customers</div>
          </div>
          <div>
            <div className="text-2xl font-bold text-green-600">
              {notifications.filter(n => !dismissedNotifications.includes(n.id) && n.type === NotificationTypes.PAYMENT_REMINDER).length}
            </div>
            <div className="text-xs text-gray-600">Payment Reminders</div>
          </div>
          <div>
            <div className="text-2xl font-bold text-blue-600">
              {notifications.filter(n => !dismissedNotifications.includes(n.id)).length}
            </div>
            <div className="text-xs text-gray-600">Total Notifications</div>
          </div>
        </div>
      </div>
    </Card>
  );
};

export default DashboardNotifications;
