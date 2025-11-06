// OneSignal Configuration for Navrang Jewellers
// This file initializes OneSignal for push notifications

export const initializeOneSignal = (appId) => {
  if (!appId) {
    console.error('OneSignal App ID is required');
    return;
  }

  window.OneSignalDeferred = window.OneSignalDeferred || [];

  window.OneSignalDeferred.push(async function(OneSignal) {
    await OneSignal.init({
      appId: appId,
      safari_web_id: "web.onesignal.auto.XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX", // You'll get this from OneSignal
      notifyButton: {
        enable: false, // We'll use our own bell icon
      },
      allowLocalhostAsSecureOrigin: true, // For local development
    });

    // Show native prompt on page load (optional - remove if you want manual trigger)
    OneSignal.Slidedown.promptPush();
  });
};

// Request notification permission
export const requestNotificationPermission = async () => {
  if (!window.OneSignal) {
    console.error('OneSignal not initialized');
    return false;
  }

  try {
    const permission = await window.OneSignal.Notifications.permission;

    if (!permission) {
      // Request permission
      await window.OneSignal.Slidedown.promptPush();
      return await window.OneSignal.Notifications.permission;
    }

    return permission;
  } catch (error) {
    console.error('Error requesting notification permission:', error);
    return false;
  }
};

// Send notification to specific user
export const sendNotificationToUser = async (userId, title, message, url = '/') => {
  if (!window.OneSignal) {
    console.error('OneSignal not initialized');
    return;
  }

  try {
    // This requires server-side implementation
    // For now, we'll just log it
    console.log('Notification to be sent:', { userId, title, message, url });

    // You'll need to implement server-side API call to OneSignal REST API
    // Example: POST to your backend endpoint that calls OneSignal API
    // await fetch('/api/send-notification', {
    //   method: 'POST',
    //   headers: { 'Content-Type': 'application/json' },
    //   body: JSON.stringify({ userId, title, message, url })
    // });
  } catch (error) {
    console.error('Error sending notification:', error);
  }
};

// Send notification to all admins
export const sendNotificationToAdmins = async (title, message, url = '/notifications') => {
  if (!window.OneSignal) {
    console.error('OneSignal not initialized');
    return;
  }

  try {
    // This requires server-side implementation
    console.log('Admin notification:', { title, message, url });

    // Example server-side call:
    // await fetch('/api/send-admin-notification', {
    //   method: 'POST',
    //   headers: { 'Content-Type': 'application/json' },
    //   body: JSON.stringify({ title, message, url })
    // });
  } catch (error) {
    console.error('Error sending admin notification:', error);
  }
};

// Tag user with role (for targeting specific user groups)
export const tagUserWithRole = async (userId, role) => {
  if (!window.OneSignal) {
    console.error('OneSignal not initialized');
    return;
  }

  try {
    await window.OneSignal.User.addTag('role', role);
    await window.OneSignal.User.addTag('userId', userId);
    console.log('User tagged successfully:', { userId, role });
  } catch (error) {
    console.error('Error tagging user:', error);
  }
};

// Check if notifications are enabled
export const isNotificationEnabled = async () => {
  if (!window.OneSignal) {
    return false;
  }

  try {
    const permission = await window.OneSignal.Notifications.permission;
    return permission === true;
  } catch (error) {
    console.error('Error checking notification permission:', error);
    return false;
  }
};

export default {
  initializeOneSignal,
  requestNotificationPermission,
  sendNotificationToUser,
  sendNotificationToAdmins,
  tagUserWithRole,
  isNotificationEnabled
};
