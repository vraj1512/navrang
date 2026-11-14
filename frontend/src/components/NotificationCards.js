import { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { post } from '../utils/api';

/**
 * NotificationCards — WhatsApp-style in-app notification toast stack.
 *
 * Purely presentational + additive: it listens for a `nj_notify_card` window
 * CustomEvent (fired by the notification poll loop) and renders a top-right
 * stack of cards. Clicking a card navigates to its deep link. Auto-dismiss.
 *
 * No data mutation, no financial logic — safe to mount at app root.
 *
 * Event shape:
 *   window.dispatchEvent(new CustomEvent('nj_notify_card', {
 *     detail: { id, title, body, url }
 *   }))
 */

const AUTO_DISMISS_MS = 6000;
const MAX_CARDS = 4;
const EXIT_MS = 200;

const NotificationCards = () => {
  const [cards, setCards] = useState([]);
  const [entered, setEntered] = useState({});
  const navigate = useNavigate();

  const dismiss = useCallback((id) => {
    // Mark for exit first so the card transitions out, then unmount it.
    setCards((prev) => prev.map((c) => (c.id === id ? { ...c, exiting: true } : c)));
    window.setTimeout(() => {
      setCards((prev) => prev.filter((c) => c.id !== id));
    }, EXIT_MS);
  }, []);

  useEffect(() => {
    const onCard = (e) => {
      const d = (e && e.detail) || {};
      if (!d.title) return;
      const id = d.id || `${Date.now()}-${Math.round(performance.now())}`;
      setCards((prev) => {
        if (prev.some((c) => c.id === id)) return prev;
        const next = [{ id, title: d.title, body: d.body || '', url: d.url || '/' }, ...prev];
        return next.slice(0, MAX_CARDS);
      });
      window.setTimeout(() => dismiss(id), AUTO_DISMISS_MS);
    };
    window.addEventListener('nj_notify_card', onCard);
    return () => window.removeEventListener('nj_notify_card', onCard);
  }, [dismiss]);

  // Flip cards to their shown state on the next frame so the CSS transition runs.
  useEffect(() => {
    if (!cards.length) return undefined;
    const frame = window.requestAnimationFrame(() => {
      setEntered((prev) => {
        let changed = false;
        const next = { ...prev };
        cards.forEach((c) => {
          if (!next[c.id]) { next[c.id] = true; changed = true; }
        });
        return changed ? next : prev;
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [cards]);

  if (!cards.length) return null;

  return createPortal(
    <>
      <style>{`
        .nj-card {
          opacity: 0;
          transform: translateY(8px);
          transition:
            opacity var(--motion-dur-base) var(--motion-ease-out),
            transform var(--motion-dur-base) var(--motion-ease-out);
        }
        .nj-card[data-shown='true'] {
          opacity: 1;
          transform: translateY(0);
        }
        @media (prefers-reduced-motion: reduce) {
          .nj-card,
          .nj-card[data-shown='true'] {
            transform: none;
          }
          .nj-card {
            transition: opacity var(--motion-dur-fast) linear;
          }
        }
      `}</style>
      <div
        style={{
          position: 'fixed',
          top: 'max(0.75rem, calc(env(safe-area-inset-top) + 0.5rem))',
          right: 'max(0.5rem, env(safe-area-inset-right))',
          left: 'auto',
          // Above nav (z-50) and prompts (z-55), below every modal (z-60+).
          zIndex: 58,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          width: 'min(360px, calc(100vw - 1rem))',
          pointerEvents: 'none',
        }}
      >
        {cards.map((c) => (
          <div
            key={c.id}
            className="nj-card"
            data-shown={entered[c.id] && !c.exiting ? 'true' : 'false'}
            onClick={() => {
              dismiss(c.id);
              // Persist read state so the bell/unread count agrees across devices.
              // Best-effort: never block navigation on it.
              if (c.id) post('/notifications/feed/mark-read', { ids: [c.id] }).catch(() => {});
              if (c.url) navigate(c.url);
            }}
            style={{
              pointerEvents: 'auto',
              cursor: 'pointer',
              display: 'flex',
              gap: 10,
              alignItems: 'flex-start',
              padding: '12px 14px',
              borderRadius: 16,
              background: 'rgba(255,255,255,0.97)',
              border: '1px solid rgba(0,0,0,0.08)',
              boxShadow: '0 8px 28px rgba(0,0,0,0.18)',
              backdropFilter: 'blur(8px)',
            }}
          >
            <div
              style={{
                flexShrink: 0,
                width: 38,
                height: 38,
                borderRadius: 12,
                background: 'linear-gradient(135deg, #B58A3A, #9C7530)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                fontSize: 18,
              }}
            >
              🔔
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontWeight: 700,
                  fontSize: 14,
                  color: '#1F1612',
                  lineHeight: 1.25,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {c.title}
              </div>
              {c.body ? (
                <div
                  style={{
                    fontSize: 12.5,
                    color: '#5C4A3F',
                    marginTop: 2,
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {c.body}
                </div>
              ) : null}
            </div>
            <button
              onClick={(ev) => {
                ev.stopPropagation();
                dismiss(c.id);
              }}
              aria-label="Dismiss"
              style={{
                pointerEvents: 'auto',
                flexShrink: 0,
                border: 'none',
                background: 'transparent',
                color: '#9A8674',
                fontSize: 16,
                lineHeight: 1,
                cursor: 'pointer',
                padding: 2,
              }}
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </>,
    document.body
  );
};

export default NotificationCards;
