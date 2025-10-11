// PWA Push Notifications Manager
class NotificationManager {
  constructor() {
    this.registration = null;
    this.permission = 'default';
  }

  // Request notification permission
  async requestPermission() {
    if (!('Notification' in window)) {
      throw new Error('This browser does not support notifications');
    }

    if (!('serviceWorker' in navigator)) {
      throw new Error('This browser does not support service workers');
    }

    // Request permission
    this.permission = await Notification.requestPermission();
    
    if (this.permission === 'granted') {
      // Register service worker
      this.registration = await navigator.serviceWorker.register('/service-worker.js');
      return true;
    }
    
    return false;
  }

  // Check if notifications are supported and permitted
  isSupported() {
    return (
      'Notification' in window &&
      'serviceWorker' in navigator &&
      this.permission === 'granted'
    );
  }

  // Show local notification
  async showNotification(title, options = {}) {
    if (!this.isSupported()) {
      console.warn('Notifications not supported or not permitted');
      return;
    }

    const defaultOptions = {
      icon: '/logo192.png',
      badge: '/logo192.png',
      vibrate: [200, 100, 200],
      requireInteraction: true,
      actions: [
        {
          action: 'view',
          title: 'View Details',
          icon: '/logo192.png'
        },
        {
          action: 'dismiss',
          title: 'Dismiss',
          icon: '/logo192.png'
        }
      ],
      data: {
        url: options.url || '/',
        timestamp: Date.now()
      }
    };

    const notificationOptions = { ...defaultOptions, ...options };

    if (this.registration && this.registration.showNotification) {
      // Use service worker notification (works when app is closed)
      await this.registration.showNotification(title, notificationOptions);
    } else {
      // Fallback to browser notification
      new Notification(title, notificationOptions);
    }

    // Play notification sound
    this.playNotificationSound();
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

// Auto-initialize on load
document.addEventListener('DOMContentLoaded', () => {
  if ('serviceWorker' in navigator) {
    notificationManager.requestPermission().catch(console.warn);
  }
});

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
  await notificationManager.sendRoleBasedNotification(userRole, type, title, message, options);
};