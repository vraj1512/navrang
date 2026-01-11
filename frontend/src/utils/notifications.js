// PWA Push Notifications Manager
class NotificationManager {
  constructor() {
    this.registration = null;
    this.permission = 'default';
    this.backgroundSyncInterval = null;
    this.isInitialized = false;
    this.currentUser = null;
  }

  // Initialize notification manager
  async initialize() {
    if (this.isInitialized) return;

    try {
      // Fetch current user to determine role
      await this.fetchCurrentUser();
      if ('serviceWorker' in navigator) {
        this.registration = await navigator.serviceWorker.register('/service-worker.js');
        console.log('Service worker registered successfully');
      }

      // Sync permission from browser
      if ('Notification' in window) {
        this.permission = Notification.permission;
      }

      this.isInitialized = true;

      // Start background sync if permission granted
      if (this.permission === 'granted') {
        this.startBackgroundSync();
      }
    } catch (error) {
      console.warn('Failed to initialize notification manager:', error);
    }
  }

  // Request notification permission
  async requestPermission() {
    if (!('Notification' in window)) {
      throw new Error('This browser does not support notifications');
    }

    if (!('serviceWorker' in navigator)) {
      throw new Error('This browser does not support service workers');
    }

    // Initialize if not done
    await this.initialize();

    // Request permission
    this.permission = await Notification.requestPermission();
    
    if (this.permission === 'granted') {
      this.startBackgroundSync();
      return true;
    }
    
    return false;
  }

  // Start background notification sync
  startBackgroundSync() {
    // Clear any existing interval
    if (this.backgroundSyncInterval) {
      clearInterval(this.backgroundSyncInterval);
    }

    // Check for notifications every 30 seconds
    this.backgroundSyncInterval = setInterval(() => {
      this.checkForNotifications();
    }, 30000); // 30 seconds
  }

  // Stop background sync
  stopBackgroundSync() {
    if (this.backgroundSyncInterval) {
      clearInterval(this.backgroundSyncInterval);
      this.backgroundSyncInterval = null;
    }
  }

  // Fetch current user from API (replacing localStorage)
  async fetchCurrentUser() {
    try {
      const response = await fetch(`${process.env.REACT_APP_BACKEND_URL}/api/auth/me`, {
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' }
      });
      if (response.ok) {
        this.currentUser = await response.json();
        // 🔒 SECURITY FIX: Remove PII from localStorage
        localStorage.removeItem('nj_user');
        sessionStorage.removeItem('nj_user');
      }
    } catch (error) {
      console.warn('Failed to fetch user for notifications:', error);
    }
  }

  // Check for new notifications (simulate server-side push)
  async checkForNotifications() {
    try {
      // Refresh user session occasionally
      if (!this.currentUser) {
          await this.fetchCurrentUser();
      }
      
      if (!this.currentUser) return;

      const user = this.currentUser;

      // Role-based notification checking
      if (!this.shouldReceiveNotifications(user.role)) return;

      // Check for new approvals (Admin only)
      if (user.role === 'admin') {
        await this.checkApprovals();
      }

      // Check for payment reminders (Admin & Staff)
      if (user.role === 'admin' || user.role === 'staff') {
        await this.checkPaymentReminders();
      }
      
    } catch (error) {
      console.warn('Background notification check failed:', error);
    }
  }

  // Check for new approvals
  async checkApprovals() {
    try {
      // CRITICAL FIX #60: Use httpOnly cookie for authentication (credentials: 'include')
      const response = await fetch(`${process.env.REACT_APP_BACKEND_URL}/api/approvals/count`, {
        credentials: 'include', // Send httpOnly cookie
        headers: {
          'Content-Type': 'application/json'
        }
      });

      if (response.ok) {
        const data = await response.json();
        const currentCount = localStorage.getItem('lastApprovalCount') || '0';
        
        if (data.count > parseInt(currentCount)) {
          await this.showNotification(
            'New Approval Required',
            {
              body: `${data.count} pending approval${data.count > 1 ? 's' : ''} need your attention`,
              tag: 'approval-notification',
              data: { url: '/notifications' }
            }
          );
          localStorage.setItem('lastApprovalCount', data.count.toString());
        }
      }
    } catch (error) {
      console.warn('Failed to check approvals:', error);
    }
  }

  // Check for payment reminders
  async checkPaymentReminders() {
    try {
      // CRITICAL FIX #60: Use httpOnly cookie for authentication (credentials: 'include')
      const response = await fetch(`${process.env.REACT_APP_BACKEND_URL}/api/payment-reminders/due-today`, {
        credentials: 'include', // Send httpOnly cookie
        headers: {
          'Content-Type': 'application/json'
        }
      });

      if (response.ok) {
        const data = await response.json();
        const reminders = data.data || [];
        
        if (reminders.length > 0) {
          const lastCheck = localStorage.getItem('lastPaymentReminderCheck');
          const now = new Date().getTime();
          
          // Send reminder every 2 hours maximum
          if (!lastCheck || (now - parseInt(lastCheck)) > 2 * 60 * 60 * 1000) {
            await this.showNotification(
              'Payment Reminders',
              {
                body: `${reminders.length} payment${reminders.length > 1 ? 's' : ''} due today`,
                tag: 'payment-reminder',
                data: { url: '/customer-installments' }
              }
            );
            localStorage.setItem('lastPaymentReminderCheck', now.toString());
          }
        }
      }
    } catch (error) {
      console.warn('Failed to check payment reminders:', error);
    }
  }

  // Check if user role should receive notifications
  shouldReceiveNotifications(userRole) {
    const notificationRoles = ['admin', 'staff'];
    return notificationRoles.includes(userRole);
  }

  // Check if notifications are supported and permitted
  isSupported() {
    return (
      'Notification' in window &&
      'serviceWorker' in navigator &&
      Notification.permission === 'granted'
    );
  }

  // Show local notification
  async showNotification(title, options = {}) {
    // Check browser support
    if (!('Notification' in window)) {
      throw new Error('This browser does not support notifications');
    }

    // Check permission
    if (Notification.permission !== 'granted') {
      console.warn('Notification permission not granted. Current permission:', Notification.permission);
      throw new Error('Notification permission not granted. Please enable notifications in your browser settings.');
    }

    const defaultOptions = {
      icon: '/logo192.png',
      badge: '/logo192.png',
      vibrate: [200, 100, 200],
      requireInteraction: false,
      data: {
        url: options.url || '/',
        timestamp: Date.now(),
        ...options.data
      }
    };

    const notificationOptions = { ...defaultOptions, ...options };

    try {
      // Try service worker first for better background support
      if (this.registration && this.registration.showNotification) {
        // Wait a bit to ensure service worker is fully ready
        await this.registration.showNotification(title, notificationOptions);
        console.log('Notification shown via service worker');
      } else {
        // Fallback to browser notification API
        console.log('Service worker not available, using browser Notification API');
        const notification = new Notification(title, notificationOptions);

        // Handle notification click
        notification.onclick = (event) => {
          event.preventDefault();
          if (notificationOptions.data?.url) {
            window.open(notificationOptions.data.url, '_blank');
          }
          notification.close();
        };

        // Auto close after 8 seconds for browser notifications
        if (!notificationOptions.requireInteraction) {
          setTimeout(() => {
            notification.close();
          }, 8000);
        }
      }

      // Play notification sound
      this.playNotificationSound();
    } catch (error) {
      console.error('Failed to show notification:', error);
      throw error;
    }
  }

  // Clean up resources
  cleanup() {
    this.stopBackgroundSync();
    
    // Clear stored notification states
    localStorage.removeItem('lastApprovalCount');
    localStorage.removeItem('lastPaymentReminderCheck');
  }

  // Play notification sound
  playNotificationSound() {
    try {
      const audio = new Audio('data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRDSM1/LNeSsFJHfH8N2QQAoUXrTp66hVFApGn+DyvmQeRA==');
      audio.volume = 0.3;
      audio.play().catch(() => {
        // Ignore audio play errors
      });
    } catch (error) {
      // Ignore audio errors
    }
  }

  // Role-based notification helper
  async sendRoleBasedNotification(userRole, notificationType, title, message, options = {}) {
    const rolePermissions = {
      'payment': ['admin', 'staff'],
      'approval': ['admin'],
      'reminder': ['admin', 'staff'],
      'system': ['admin'],
      'jewellery': ['admin', 'staff', 'karigar'],
      'settlement': ['admin', 'staff']
    };

    const allowedRoles = rolePermissions[notificationType] || [];
    
    if (allowedRoles.includes(userRole)) {
      await this.showNotification(title, {
        body: message,
        tag: notificationType,
        ...options
      });
    }
  }
}

export const notificationManager = new NotificationManager();

// Auto-initialize when module loads
if (typeof window !== 'undefined') {
  notificationManager.initialize().catch(console.warn);
}

// Initialize on page load
window.addEventListener('load', () => {
  notificationManager.initialize();
});

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
  // Don't cleanup on page unload to maintain background notifications
  // notificationManager.cleanup(); 
});

// Clean up only on logout
export const cleanupNotifications = () => {
  notificationManager.cleanup();
};

// Notification types for different scenarios
export const NotificationTypes = {
  PAYMENT_RECEIVED: 'payment',
  APPROVAL_NEEDED: 'approval',
  PAYMENT_REMINDER: 'reminder',
  SYSTEM_ALERT: 'system',
  JEWELLERY_ENTRY: 'jewellery',
  SETTLEMENT_CREATED: 'settlement'
};

// Helper function to send notifications based on user role
export const sendNotification = async (userRole, type, title, message, options = {}) => {
  // Role-based filtering
  if (!notificationManager.shouldReceiveNotifications(userRole)) {
    console.log(`Notification blocked for role: ${userRole}`);
    return;
  }
  
  await notificationManager.sendRoleBasedNotification(userRole, type, title, message, options);
};

// Force check for notifications (for manual refresh)
export const forceNotificationCheck = async () => {
  await notificationManager.checkForNotifications();
};