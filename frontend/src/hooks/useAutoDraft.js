import { useEffect, useRef, useCallback } from 'react';
import { toast } from 'sonner';
import { getApiFirmId } from '../utils/api';

/**
 * Auto-save form drafts to localStorage, per user.
 *
 * @param {string} pageKey - Unique page identifier (e.g. 'pos', 'order_form')
 * @param {string|null} userId - Current user ID for per-user keying
 * @param {object} stateObj - Object containing all form state to save
 * @param {function} restoreCallback - Called with saved state if user confirms restore
 * @param {object} options - { ttlHours: 24, intervalMs: 10000, enabled: true }
 * @returns {{ clearDraft: function }}
 */
export default function useAutoDraft(pageKey, userId, stateObj, restoreCallback, options = {}) {
  const { ttlHours = 24, intervalMs = 10000, enabled = true } = options;
  // Include firm_id so NJ and IE1 drafts are stored in separate keys and never cross-contaminate.
  const storageKey = `draft_${userId || 'anon'}_${getApiFirmId()}_${pageKey}`;
  const stateRef = useRef(stateObj);
  const restoredRef = useRef(false);
  const mountedRef = useRef(true);

  // Sync ref on every render (synchronous — guarantees unmount save sees latest state)
  stateRef.current = stateObj;

  // Save draft to localStorage
  const saveDraft = useCallback(() => {
    if (!enabled || !mountedRef.current) return;
    try {
      const data = { state: stateRef.current, savedAt: new Date().toISOString() };
      localStorage.setItem(storageKey, JSON.stringify(data));
    } catch { /* quota exceeded or private browsing */ }
  }, [storageKey, enabled]);

  // Clear draft from localStorage
  const clearDraft = useCallback(() => {
    try { localStorage.removeItem(storageKey); } catch {}
  }, [storageKey]);

  // Restore draft on mount (once)
  useEffect(() => {
    if (!enabled || restoredRef.current) return;
    restoredRef.current = true;

    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const { state, savedAt } = JSON.parse(raw);
      if (!state || !savedAt) return;

      // TTL check
      const age = (Date.now() - new Date(savedAt).getTime()) / (1000 * 60 * 60);
      if (age > ttlHours) {
        localStorage.removeItem(storageKey);
        return;
      }

      const timeAgo = age < 1 ? `${Math.round(age * 60)} minutes` : `${Math.round(age)} hours`;
      // Non-blocking toast with action — works on mobile (no window.confirm suppression)
      toast(`Unsaved draft from ${timeAgo} ago`, {
        duration: 8000,
        action: {
          label: 'Restore',
          onClick: () => restoreCallback(state),
        },
        cancel: {
          label: 'Discard',
          onClick: () => localStorage.removeItem(storageKey),
        },
      });
    } catch {
      localStorage.removeItem(storageKey);
    }
  }, [storageKey, ttlHours, enabled]); // eslint-disable-line

  // Auto-save interval
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(saveDraft, intervalMs);
    return () => clearInterval(timer);
  }, [saveDraft, intervalMs, enabled]);

  // Save on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (enabled) {
        try {
          const data = { state: stateRef.current, savedAt: new Date().toISOString() };
          localStorage.setItem(`draft_${userId || 'anon'}_${getApiFirmId()}_${pageKey}`, JSON.stringify(data));
        } catch {}
      }
    };
  }, [pageKey, userId, enabled]); // eslint-disable-line

  return { clearDraft, saveDraft };
}
