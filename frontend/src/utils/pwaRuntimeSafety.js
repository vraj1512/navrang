const BOOT_STATE_KEY = 'nj_pwa_boot_state';
const INCOMPLETE_BOOT_WINDOW_MS = 30_000;
const RECOVERY_WINDOW_MS = 120_000;
const FAILURE_LIMIT = 3;

function readState(storage) {
  try {
    const value = JSON.parse(storage.getItem(BOOT_STATE_KEY) || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

function writeState(storage, state) {
  try {
    storage.setItem(BOOT_STATE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function evaluatePwaBootSafety({ storage, now, isStandalone }) {
  if (!isStandalone || !storage) return { action: 'normal', failures: 0 };

  const previous = readState(storage);
  const previousIncomplete = previous.inProgress === true
    && Number.isFinite(previous.startedAt)
    && previous.startedAt <= now
    && now - previous.startedAt <= INCOMPLETE_BOOT_WINDOW_MS;
  const failures = previousIncomplete ? Math.max(0, Number(previous.failures) || 0) + 1 : 0;
  const recoveryAt = Number(previous.recoveryAt) || 0;

  let action = 'normal';
  let nextFailures = failures;
  let nextRecoveryAt = recoveryAt;
  if (failures >= FAILURE_LIMIT) {
    if (recoveryAt > 0 && recoveryAt <= now && now - recoveryAt <= RECOVERY_WINDOW_MS) {
      action = 'block';
    } else {
      action = 'recover';
      nextFailures = 0;
      nextRecoveryAt = now;
    }
  }

  const saved = writeState(storage, {
    inProgress: true,
    startedAt: now,
    failures: nextFailures,
    recoveryAt: nextRecoveryAt,
  });
  return saved ? { action, failures } : { action: 'normal', failures: 0 };
}

export function acknowledgePwaBoot(storage) {
  if (!storage) return;
  const state = readState(storage);
  writeState(storage, {
    ...state,
    inProgress: false,
    failures: 0,
  });
}

export async function clearPwaStaticCaches() {
  try {
    if (!('caches' in window)) return;
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((key) => key.startsWith('navrang-static-')).map((key) => caches.delete(key)),
    );
  } catch {
    // Best-effort recovery; the application still uses the network.
  }
}

export function resetPwaRecovery(storage) {
  try { storage?.removeItem(BOOT_STATE_KEY); } catch { /* ignore */ }
}

export function ensurePwaServiceWorkerRegistration({ serviceWorker, windowObject, documentObject }) {
  if (!serviceWorker) return 'unsupported';
  const register = () => serviceWorker.register('/service-worker.js').catch(() => {});
  if (documentObject.readyState === 'complete') {
    register();
    return 'immediate';
  }
  windowObject.addEventListener('load', register, { once: true });
  return 'deferred';
}
