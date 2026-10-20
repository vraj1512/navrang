import { useEffect, useRef } from 'react';
import { toast } from 'sonner';

/**
 * UpdateGate — detects when a new build has been deployed and offers a manual
 * "Update" action so staff actually get the latest (fast) build instead of a
 * stale cached one.
 *
 * SAFETY (live POS — never lose a half-typed bill):
 *  - NEVER auto-reloads. Shows a persistent, non-blocking toast with an
 *    "Update" button; the user decides when to reload.
 *  - Loop-safe: the running version is captured ONCE at page load (baseline).
 *    After the user updates, the fresh page captures the new version as its
 *    baseline, so the prompt does not reappear.
 *  - Uses the existing build-stamped /VERSION file (written by package.json
 *    prebuild). No backend dependency.
 */

const POLL_MS = 30000; // match sibling app cadence — ask within ~30s of a deploy
const TOAST_ID = 'nj-update-available';
const REARM_MS = 10 * 60 * 1000; // ask again after 10 minutes on a newer build

async function fetchVersion() {
  try {
    // Cache-bust + no-store so we never read a cached VERSION.
    const res = await fetch(`/VERSION?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const txt = (await res.text()).trim();
    return txt || null;
  } catch {
    return null;
  }
}

async function applyUpdate() {
  // Wipe caches so the just-added service worker can't serve old static assets,
  // then reload — the no-store index.html pulls the new hashed bundle fresh.
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => {})));
    }
  } catch {
    /* best-effort — reload regardless */
  }
  window.location.reload();
}

const UpdateGate = () => {
  const baselineRef = useRef(null);
  const promptedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    const check = async () => {
      // Only check when the tab is visible (don't wake a backgrounded phone).
      if (document.visibilityState === 'hidden') return;
      const current = await fetchVersion();
      if (cancelled || !current) return;

      // First successful read establishes the baseline for this page life.
      if (baselineRef.current === null) {
        baselineRef.current = current;
        return;
      }

      if (current !== baselineRef.current && !promptedRef.current) {
        promptedRef.current = true;
        // Re-arm so a dismissed prompt is offered again on a later build. Until
        // now one dismissal silenced the prompt for the life of the page, which
        // on a suspended iOS PWA can be days.
        window.setTimeout(() => { promptedRef.current = false; }, REARM_MS);
        toast('New version ready', {
          id: TOAST_ID,
          description: 'Tap Update to load the latest, faster version.',
          duration: Infinity,
          action: { label: 'Update', onClick: () => applyUpdate() },
        });
      }
    };

    check();
    const interval = setInterval(check, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', check);

    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', check);
    };
  }, []);

  return null;
};

export default UpdateGate;
