/**
 * Small PWA capability helpers. Every one of these is best-effort: they are
 * unsupported on some browsers/OSes and must never break the app.
 */

/** Ask the browser not to evict our caches. Silent no-op where unsupported. */
export async function requestPersistentStorage() {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted?.()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/** Red dot on the installed app icon. Count 0 clears it. */
export function setAppBadge(count) {
  try {
    if (count > 0) {
      navigator.setAppBadge?.(count);
    } else {
      navigator.clearAppBadge?.();
    }
  } catch {
    /* unsupported */
  }
}

export function clearAppBadge() {
  try {
    navigator.clearAppBadge?.();
  } catch {
    /* unsupported */
  }
}