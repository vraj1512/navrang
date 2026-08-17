import { useEffect, useRef, useCallback, useState } from 'react';
import { toast } from 'sonner';
import { getApiFirmId } from '../utils/api';

/**
 * Auto-save form drafts to localStorage, per user.
 *
 * @param {string} pageKey - Unique page identifier (e.g. 'pos', 'order_form')
 * @param {string|null} userId - Current user ID for per-user keying
 * @param {object} stateObj - Object containing all form state to save
 * @param {function} restoreCallback - Called with saved state if user confirms restore
 * @param {object} options - Draft timing, restore behaviour, and optional state projection.
 * @returns {{ clearDraft: function, saveDraft: function, restoreStatus: string, restoreAvailableDraft: function, discardAvailableDraft: function }}
 */
export default function useAutoDraft(pageKey, userId, stateObj, restoreCallback, options = {}) {
  const {
    ttlHours = 24,
    intervalMs = 10000,
    enabled = true,
    restoreMode = 'prompt',
    saveOnChange = false,
    changeDelayMs = 500,
    serialize = (state) => state,
  } = options;
  // Include firm_id so NJ and IE1 drafts are stored in separate keys and never cross-contaminate.
  const storageKey = `draft_${userId || 'anon'}_${getApiFirmId()}_${pageKey}`;
  const stateRef = useRef(stateObj);
  const restoreCallbackRef = useRef(restoreCallback);
  const serializeRef = useRef(serialize);
  const restoredRef = useRef(false);
  const mountedRef = useRef(true);
  const suspendedRef = useRef(false);
  const awaitingDecisionRef = useRef(false);
  const availableDraftRef = useRef(null);
  const [restoreStatus, setRestoreStatus] = useState('pending');

  // Sync ref on every render (synchronous — guarantees unmount save sees latest state)
  stateRef.current = stateObj;
  restoreCallbackRef.current = restoreCallback;
  serializeRef.current = serialize;

  // Save draft to localStorage
  const saveDraft = useCallback(() => {
    if (!enabled || !mountedRef.current || suspendedRef.current || awaitingDecisionRef.current) return;
    try {
      const data = { state: serializeRef.current(stateRef.current), savedAt: new Date().toISOString() };
      localStorage.setItem(storageKey, JSON.stringify(data));
    } catch { /* quota exceeded or private browsing */ }
  }, [storageKey, enabled]);

  // Clear draft from localStorage
  const clearDraft = useCallback(({ suspend = false } = {}) => {
    suspendedRef.current = suspend;
    awaitingDecisionRef.current = false;
    availableDraftRef.current = null;
    try { localStorage.removeItem(storageKey); } catch {}
  }, [storageKey]);

  const restoreAvailableDraft = useCallback(() => {
    const draft = availableDraftRef.current;
    if (!draft) return false;
    awaitingDecisionRef.current = false;
    availableDraftRef.current = null;
    restoreCallbackRef.current(draft);
    setRestoreStatus('restored');
    return true;
  }, []);

  const discardAvailableDraft = useCallback(() => {
    awaitingDecisionRef.current = false;
    availableDraftRef.current = null;
    try { localStorage.removeItem(storageKey); } catch {}
    setRestoreStatus('discarded');
  }, [storageKey]);

  // Restore draft on mount (once)
  useEffect(() => {
    if (!enabled || restoredRef.current) return;
    restoredRef.current = true;

    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) {
        setRestoreStatus('empty');
        return;
      }
      const { state, savedAt } = JSON.parse(raw);
      if (!state || !savedAt) {
        localStorage.removeItem(storageKey);
        setRestoreStatus('empty');
        return;
      }

      // TTL check
      const age = (Date.now() - new Date(savedAt).getTime()) / (1000 * 60 * 60);
      if (age > ttlHours) {
        localStorage.removeItem(storageKey);
        setRestoreStatus('expired');
        return;
      }

      const timeAgo = age < 1 ? `${Math.round(age * 60)} minutes` : `${Math.round(age)} hours`;
      if (restoreMode === 'auto') {
        restoreCallbackRef.current(state);
        setRestoreStatus('restored');
        toast.success('Draft restored automatically');
        return;
      }

      availableDraftRef.current = state;
      awaitingDecisionRef.current = true;
      setRestoreStatus('available');
      if (restoreMode === 'manual') return;

      // Non-blocking toast with action — works on mobile (no window.confirm suppression)
      toast(`Unsaved draft from ${timeAgo} ago`, {
        duration: Infinity,
        action: {
          label: 'Restore',
          onClick: restoreAvailableDraft,
        },
        cancel: {
          label: 'Discard',
          onClick: discardAvailableDraft,
        },
      });
    } catch {
      awaitingDecisionRef.current = false;
      availableDraftRef.current = null;
      localStorage.removeItem(storageKey);
      setRestoreStatus('error');
    }
  }, [storageKey, ttlHours, enabled, restoreMode, restoreAvailableDraft, discardAvailableDraft]);

  // Save shortly after a field changes. Useful for mobile forms that may be
  // killed before the normal interval or React unmount cleanup can run.
  useEffect(() => {
    if (!enabled || !saveOnChange || restoreStatus === 'pending') return undefined;
    const timer = setTimeout(saveDraft, changeDelayMs);
    return () => clearTimeout(timer);
  }, [stateObj, saveDraft, changeDelayMs, enabled, saveOnChange, restoreStatus]);

  // Auto-save interval
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(saveDraft, intervalMs);
    return () => clearInterval(timer);
  }, [saveDraft, intervalMs, enabled]);

  // PWA lifecycle: Android/iOS can freeze or terminate the web view without a
  // normal React unmount. Persist while the page is still alive and hidden.
  useEffect(() => {
    if (!enabled) return undefined;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') saveDraft();
    };
    window.addEventListener('pagehide', saveDraft);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', saveDraft);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled, saveDraft]);

  // Save on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (enabled && !suspendedRef.current && !awaitingDecisionRef.current) {
        try {
          const data = { state: serializeRef.current(stateRef.current), savedAt: new Date().toISOString() };
          localStorage.setItem(`draft_${userId || 'anon'}_${getApiFirmId()}_${pageKey}`, JSON.stringify(data));
        } catch {}
      }
    };
  }, [pageKey, userId, enabled]); // eslint-disable-line

  return { clearDraft, saveDraft, restoreStatus, restoreAvailableDraft, discardAvailableDraft };
}
