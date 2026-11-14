import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import apiClient from '../utils/api';
import { initSoundUnlock, playNotificationSound } from '../utils/sound';
import { ensurePushSubscription, pushSupported } from '../utils/push';

/**
 * NotificationsRuntime — drives the in-app notification experience:
 *   - unlocks the WebAudio "ting" on first gesture
 *   - silently re-subscribes to push if permission was already granted
 *   - polls the per-user feed; on a genuinely new item, plays the ting and
 *     fires a `nj_notify_card` event (rendered by <NotificationCards/>)
 *   - shows a one-time "Turn on alerts" prompt
 *
 * Additive + defensive: all network calls are caught; failure is silent and
 * never affects the rest of the app.
 */

const POLL_MS = 20000;
const PROMPT_DISMISS_KEY = 'nj_push_prompt_dismissed';

// Reading storage throws SecurityError when the browser blocks site data, and
// this runs inside an effect, so an unguarded read took the whole app down to
// the error screen on every launch.
const isPromptDismissed = () => {
  try {
    return localStorage.getItem(PROMPT_DISMISS_KEY) === '1';
  } catch {
    return true;
  }
};

const NotificationsRuntime = () => {
  const { user } = useAuth();
  const location = useLocation();
  const isPublicGallery = location.pathname.startsWith('/stock-gallery/s/');
  const seenRef = useRef(new Set());
  const initializedRef = useRef(false);
  const [showPrompt, setShowPrompt] = useState(false);

  // Unlock sound once, regardless of auth.
  useEffect(() => {
    initSoundUnlock();
  }, []);

  useEffect(() => {
    if (!user || isPublicGallery) return;
    let cancelled = false;

    // Silent re-subscribe if the user already granted permission before.
    if (pushSupported() && Notification.permission === 'granted') {
      ensurePushSubscription({ requestPermission: false }).catch(() => {});
    }

    // Decide whether to show the enable-alerts prompt.
    // iOS web push only works once the PWA is installed to the Home Screen
    // (Apple requirement) — don't nag iOS users who haven't installed.
    const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    if (
      pushSupported() &&
      Notification.permission === 'default' &&
      !(isIos && !isStandalone) &&
      !isPromptDismissed()
    ) {
      setShowPrompt(true);
    }

    const poll = async () => {
      if (document.visibilityState === 'hidden') return;
      let items = [];
      try {
        const res = await apiClient.get('/notifications/feed', { params: { limit: 20 } });
        items = (res.data && res.data.items) || [];
      } catch {
        return;
      }
      if (cancelled) return;

      // First pass: seed the seen-set so we don't ting for pre-existing items.
      if (!initializedRef.current) {
        items.forEach((it) => seenRef.current.add(it.id));
        initializedRef.current = true;
        return;
      }

      // Newest-first; surface unseen+unread items oldest→newest so the newest
      // ends up on top of the card stack.
      const fresh = items.filter((it) => it.id && !seenRef.current.has(it.id));
      fresh.reverse().forEach((it) => {
        seenRef.current.add(it.id);
        if (it.read) return;
        playNotificationSound();
        window.dispatchEvent(
          new CustomEvent('nj_notify_card', {
            detail: { id: it.id, title: it.title, body: it.body, url: it.url || '/' },
          })
        );
      });
    };

    poll();
    const interval = setInterval(poll, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') poll();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isPublicGallery, user]);

  const enableAlerts = async () => {
    setShowPrompt(false);
    try {
      await ensurePushSubscription({ requestPermission: true });
    } catch {
      /* denied — nothing to do */
    }
  };

  const dismissPrompt = () => {
    setShowPrompt(false);
    try {
      localStorage.setItem(PROMPT_DISMISS_KEY, '1');
    } catch {
      /* ignore */
    }
  };

  // One-time prompts must not stack: tell the install prompt (z-100, bottom
  // sheet) to wait while this pill is on screen (it floats above it).
  useEffect(() => {
    const showing = showPrompt && !isPublicGallery;
    window.__njPushPromptVisible = showing;
    window.dispatchEvent(new CustomEvent('nj-push-prompt', { detail: showing }));
    return () => {
      window.__njPushPromptVisible = false;
    };
  }, [showPrompt, isPublicGallery]);

  if (!showPrompt || isPublicGallery) return null;

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 'max(1rem, calc(env(safe-area-inset-bottom) + 4.5rem))',
        left: '50%',
        transform: 'translateX(-50%)',
        // Above the bottom nav (z-50) but BELOW every modal (z-60+): this pill
        // used to sit at near-max z and covered the second card inside the
        // Jewellery-cards sheet on phones.
        zIndex: 55,
        width: 'min(420px, calc(100vw - 1.5rem))',
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '12px 14px',
        borderRadius: 14,
        background: '#1F1612',
        color: '#fff',
        boxShadow: '0 10px 30px rgba(0,0,0,0.3)',
      }}
    >
      <span style={{ fontSize: 20 }}>🔔</span>
      <span style={{ flex: 1, fontSize: 13, lineHeight: 1.3 }}>
        Turn on alerts to get approval, order & payment notifications — even when the app is closed.
      </span>
      <button
        onClick={enableAlerts}
        style={{
          border: 'none',
          background: 'linear-gradient(135deg, #B58A3A, #9C7530)',
          color: '#fff',
          fontWeight: 700,
          fontSize: 13,
          padding: '7px 12px',
          borderRadius: 10,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        }}
      >
        Turn on
      </button>
      <button
        onClick={dismissPrompt}
        aria-label="Dismiss"
        style={{ border: 'none', background: 'transparent', color: '#9A8674', fontSize: 16, cursor: 'pointer' }}
      >
        ✕
      </button>
    </div>
  );
};

export default NotificationsRuntime;
