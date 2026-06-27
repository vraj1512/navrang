import apiClient from './api';

/**
 * Web Push subscription helper (VAPID). Subscribes the current device to push
 * and registers it with the backend. All functions are safe no-ops when push
 * is unsupported or not configured (no VAPID key) — they never throw upward
 * unless the caller asked to requestPermission and it was denied.
 */

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

export function pushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/**
 * Ensure this device is subscribed to push.
 * @param {{requestPermission?: boolean}} opts
 * @returns {Promise<boolean>} true if subscribed
 */
export async function ensurePushSubscription({ requestPermission = false } = {}) {
  if (!pushSupported()) return false;

  // Permission gate. Only prompt if explicitly asked (must be a user gesture).
  let perm = Notification.permission;
  if (perm === 'default' && requestPermission) {
    perm = await Notification.requestPermission();
  }
  if (perm !== 'granted') return false;

  // Backend public key — empty string means push is disabled server-side.
  let publicKey = '';
  try {
    const res = await apiClient.get('/push/vapid-public-key');
    publicKey = (res.data && res.data.public_key) || '';
  } catch {
    return false;
  }
  if (!publicKey) return false;

  const reg = await navigator.serviceWorker.ready;

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const json = sub.toJSON();
  try {
    await apiClient.post('/push/subscribe', {
      endpoint: sub.endpoint,
      keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    });
  } catch {
    return false;
  }
  return true;
}
