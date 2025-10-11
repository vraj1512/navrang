// NJ - Navrang Jewellers PWA Service Worker

const CACHE_NAME = 'nj-navrang-v2';
const urlsToCache = [
  '/',
  '/static/css/main.css',
  '/static/js/main.js',
  '/manifest.json',
  '/logo192.png',
  '/logo512.png'
];

// Install event
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(urlsToCache))
  );
  self.skipWaiting();
});

// Activate event
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// Fetch event
self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.match(event.request)
      .then((response) => {
        return response || fetch(event.request);
      })
  );
});

// Push notification event
self.addEventListener('push', (event) => {
  console.log('Push notification received:', event);
  
  let notificationData = {};
  
  if (event.data) {
    try {
      notificationData = event.data.json();
    } catch (e) {
      notificationData = {
        title: 'Navrang Jewellers',
        body: event.data.text() || 'New notification',
        icon: '/logo192.png'
      };
    }
  }

  const options = {
    body: notificationData.body || 'New notification from Navrang Jewellers',
    icon: notificationData.icon || '/logo192.png',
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
        title: 'Dismiss'
      }
    ],
    data: {
      url: notificationData.url || '/',
      timestamp: Date.now(),
      ...notificationData.data
    }
  };

  event.waitUntil(
    self.registration.showNotification(
      notificationData.title || 'Navrang Jewellers',
      options
    )
  );
});

// Notification click event
self.addEventListener('notificationclick', (event) => {
  console.log('Notification clicked:', event);
  
  event.notification.close();

  if (event.action === 'dismiss') {
    return;
  }

  const urlToOpen = event.notification.data?.url || '/';
  
  event.waitUntil(
    clients.matchAll({ type: 'window' })
      .then((clientList) => {
        // Check if app is already open
        for (const client of clientList) {
          if (client.url === self.location.origin + urlToOpen && 'focus' in client) {
            return client.focus();
          }
        }
        
        // Open new window if app is not open
        if (clients.openWindow) {
          return clients.openWindow(urlToOpen);
        }
      })
  );
});

// Background sync for offline actions
self.addEventListener('sync', (event) => {
  if (event.tag === 'background-sync') {
    event.waitUntil(
      handleBackgroundSync()
    );
  }
});

// Handle background sync tasks
async function handleBackgroundSync() {
  try {
    console.log('Background sync triggered - checking for notifications');
    
    // Get stored user data
    const token = await getStoredValue('token');
    const userStr = await getStoredValue('user');
    
    if (!token || !userStr) return;
    
    const user = JSON.parse(userStr);
    
    // Only check for admin and staff
    if (!['admin', 'staff'].includes(user.role)) return;
    
    const baseUrl = await getBackendUrl();
    
    // Check for approvals (admin only)
    if (user.role === 'admin') {
      await checkBackgroundApprovals(baseUrl, token);
    }
    
    // Check for payment reminders (admin & staff)
    if (['admin', 'staff'].includes(user.role)) {
      await checkBackgroundPayments(baseUrl, token);
    }
    
  } catch (error) {
    console.warn('Background sync failed:', error);
  }
}

// Helper function to get stored values (works in service worker)
async function getStoredValue(key) {
  return new Promise((resolve) => {
    // For service worker, we'll need to communicate with main thread
    // For now, we'll use a simple approach
    resolve(null); // This would need proper implementation
  });
}

// Get backend URL
async function getBackendUrl() {
  // This would typically come from environment or configuration
  return 'https://api.nj.zexus.co/api';
}

// Check for approvals in background
async function checkBackgroundApprovals(baseUrl, token) {
  try {
    const response = await fetch(`${baseUrl}/approvals/count`, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    });
    
    if (response.ok) {
      const data = await response.json();
      
      if (data.count > 0) {
        self.registration.showNotification(
          'Navrang Jewellers - New Approvals',
          {
            body: `${data.count} pending approval${data.count > 1 ? 's' : ''} need your attention`,
            icon: '/logo192.png',
            badge: '/logo192.png',
            tag: 'approval-background',
            requireInteraction: true,
            data: { url: '/notifications' }
          }
        );
      }
    }
  } catch (error) {
    console.warn('Background approval check failed:', error);
  }
}

// Check for payment reminders in background
async function checkBackgroundPayments(baseUrl, token) {
  try {
    const response = await fetch(`${baseUrl}/payment-reminders/due-today`, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    });
    
    if (response.ok) {
      const data = await response.json();
      const reminders = data.data || [];
      
      if (reminders.length > 0) {
        self.registration.showNotification(
          'Navrang Jewellers - Payment Reminders',
          {
            body: `${reminders.length} payment${reminders.length > 1 ? 's' : ''} due today`,
            icon: '/logo192.png',
            badge: '/logo192.png',
            tag: 'payment-background',
            requireInteraction: false,
            data: { url: '/customer-installments' }
          }
        );
      }
    }
  } catch (error) {
    console.warn('Background payment check failed:', error);
  }
}

// Periodic background sync (every 5 minutes when app is closed)
setInterval(() => {
  if (self.registration && self.registration.sync) {
    self.registration.sync.register('background-sync').catch(console.warn);
  }
}, 5 * 60 * 1000); // 5 minutes
