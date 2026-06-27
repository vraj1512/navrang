/**
 * Notification sound — synthesized WhatsApp-style "ting" via the Web Audio API.
 * No audio file to download; a two-oscillator chime generated on the fly.
 *
 * Browsers block audio until the first user gesture, so call initSoundUnlock()
 * once on app mount — it resumes a shared AudioContext on the first
 * pointer/key/touch so later programmatic plays are allowed.
 */

let _ctx = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!_ctx) {
    try {
      _ctx = new AC();
    } catch {
      return null;
    }
  }
  return _ctx;
}

let _unlocked = false;

export function initSoundUnlock() {
  if (_unlocked || typeof window === 'undefined') return;
  _unlocked = true;
  const resume = () => {
    const ctx = getCtx();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  };
  ['pointerdown', 'keydown', 'touchstart'].forEach((ev) =>
    window.addEventListener(ev, resume, { once: true, passive: true })
  );
}

/**
 * Play the notification ting. Safe to call anytime; silently no-ops if Web
 * Audio is unavailable or still locked.
 */
export function playNotificationSound() {
  const ctx = getCtx();
  if (!ctx) return;
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  try {
    const now = ctx.currentTime;

    // Primary tone: 1400 -> 1050 Hz sine, quick decay.
    const o1 = ctx.createOscillator();
    const g1 = ctx.createGain();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(1400, now);
    o1.frequency.exponentialRampToValueAtTime(1050, now + 0.08);
    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.exponentialRampToValueAtTime(0.5, now + 0.02);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    o1.connect(g1).connect(ctx.destination);
    o1.start(now);
    o1.stop(now + 0.6);

    // Bright click layer: 2800 Hz, very short.
    const o2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(2800, now);
    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.exponentialRampToValueAtTime(0.16, now + 0.01);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    o2.connect(g2).connect(ctx.destination);
    o2.start(now);
    o2.stop(now + 0.2);
  } catch {
    /* ignore audio errors */
  }
}
