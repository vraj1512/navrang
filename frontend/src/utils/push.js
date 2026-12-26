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

function sameKey(a, b) {
  if (!a || !b) return false;
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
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

  const serverKey = urlBase64ToUint8Array(publicKey);
  let sub = await reg.pushManager.getSubscription();
  // A browser subscription is bound to the VAPID key it was created with. After
  // the server key is rotated an old subscription can never be delivered to, so
  // drop it and subscribe again under the current key.
  if (sub && !sameKey(sub.options && sub.options.applicationServerKey, serverKey)) {
    try {
      await apiClient.post('/push/unsubscribe', { endpoint: sub.endpoint });
    } catch {
      /* best effort; the row is pruned server-side anyway */
    }
    try {
      await sub.unsubscribe();
    } catch {
      /* ignore */
    }
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: serverKey,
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

/**
 * Detach this device from the signed-in user's push feed.
 *
 * A shop phone is shared. Without this, whoever logged in last keeps receiving
 * that user's financial notifications after logout. Best-effort: never throws,
 * and the local subscription is released even if the server call fails.
 */
export async function releasePushSubscription() {
  if (!pushSupported()) return false;
  try {
    // navigator.serviceWorker.ready NEVER settles when there is no active
    // registration, and this runs inside logout — so it could hang the logout
    // forever. Bound it.
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((resolve) => setTimeout(() => resolve(null), 3000)),
    ]);
    if (!reg) return false;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return false;
    // Tell the backend first — it needs the endpoint to delete the row.
    try {
      await apiClient.post('/push/unsubscribe', { endpoint: sub.endpoint });
    } catch {
      /* offline or already gone; still drop it locally */
    }
    await sub.unsubscribe();
    return true;
  } catch {
    return false;
  }
}
