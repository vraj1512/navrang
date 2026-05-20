import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSecondFirm } from '../contexts/SecondFirmContext';

/* ─── iOS / Android-style PIN pad ────────────────────────────────────────────
   - Tap digits; hash is checked after every keystroke
   - Auto-accepts the moment the correct passcode is entered — no OK button
   - Wrong: dots shake and clear
   - Escape / backdrop closes modal
   - No text revealing what this screen is for
*/

const MAX_DOTS = 6;   // passcode is 6 digits — shake and clear if all 6 are wrong

function Dot({ filled, shake }) {
  return (
    <div className={`w-3.5 h-3.5 rounded-full border-2 border-slate-400 transition-all duration-150 ${
      filled ? 'bg-slate-700 border-slate-700 scale-110' : 'bg-transparent'
    } ${shake ? 'animate-shake' : ''}`} />
  );
}

const KEYS = [
  ['1','2','3'],
  ['4','5','6'],
  ['7','8','9'],
  ['cancel','0','⌫'],
];

export default function SecondFirmModal({ onClose }) {
  const { isSecondFirmMode, activateSecondFirm, deactivateSecondFirm } = useSecondFirm();
  const [digits, setDigits]   = useState('');
  const [shake, setShake]     = useState(false);
  const [checking, setChecking] = useState(false);
  const shakingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => { return () => { mountedRef.current = false; }; }, []);

  // Try to verify on every digit change
  const tryCode = useCallback(async (code) => {
    if (!code || checking || shakingRef.current) return;
    setChecking(true);
    const fn = isSecondFirmMode ? deactivateSecondFirm : activateSecondFirm;
    const ok = await fn(code);
    if (!mountedRef.current) return; // component unmounted while awaiting
    setChecking(false);
    if (ok) {
      onClose();
    } else if (code.length >= MAX_DOTS) {
      // Only shake when we've hit max length and it's wrong
      shakingRef.current = true;
      setShake(true);
      setTimeout(() => {
        setShake(false);
        setDigits('');
        shakingRef.current = false;
      }, 500);
    }
    // If wrong but length < MAX_DOTS, keep letting user type more
  }, [isSecondFirmMode, activateSecondFirm, deactivateSecondFirm, onClose, checking]);

  const handleKey = useCallback((key) => {
    if (checking || shakingRef.current) return;
    if (key === 'cancel') { onClose(); return; }
    if (key === '⌫') { setDigits(d => d.slice(0, -1)); return; }
    if (digits.length >= MAX_DOTS) return;
    const next = digits + key;
    setDigits(next);
    // Try matching on every keystroke
    tryCode(next);
  }, [digits, checking, tryCode, onClose]);

  // Physical keyboard support
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key >= '0' && e.key <= '9') { handleKey(e.key); return; }
      if (e.key === 'Backspace') { handleKey('⌫'); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleKey, onClose]);

  return (
    <>
      {/* Shake keyframe */}
      <style>{`
        @keyframes shake {
          0%,100%{transform:translateX(0)}
          20%{transform:translateX(-8px)}
          40%{transform:translateX(8px)}
          60%{transform:translateX(-6px)}
          80%{transform:translateX(6px)}
        }
        .animate-shake { animation: shake .45s ease-in-out; }
      `}</style>

      {/* Full-screen dark overlay — iOS lock-screen feel */}
      <div
        className="fixed inset-0 z-[100] flex flex-col items-center justify-center"
        style={{ background: 'rgba(10,15,28,0.96)', backdropFilter: 'blur(8px)' }}
        onClick={onClose}
      >
        {/* Card */}
        <div
          className="flex flex-col items-center gap-8 px-8 py-10 select-none"
          onClick={e => e.stopPropagation()}
        >
          {/* Dots row */}
          <div className={`flex items-center gap-3 ${shake ? 'animate-shake' : ''}`}>
            {Array.from({ length: Math.max(digits.length, 4) }).map((_, i) => (
              <Dot key={i} filled={i < digits.length} shake={false} />
            ))}
          </div>

          {/* Numpad */}
          <div className="grid grid-cols-3 gap-3">
            {KEYS.map((row, ri) =>
              row.map((key) => {
                if (key === 'cancel') {
                  return (
                    <button
                      key="cancel"
                      onClick={() => onClose()}
                      className="w-18 h-18 rounded-full flex items-center justify-center text-slate-400 text-xs font-semibold hover:text-white transition-colors"
                      style={{ width: 72, height: 72 }}
                    >
                      Cancel
                    </button>
                  );
                }
                if (key === '⌫') {
                  return (
                    <button
                      key="back"
                      onClick={() => handleKey('⌫')}
                      className="w-18 h-18 rounded-full flex items-center justify-center text-white text-2xl hover:bg-white/10 transition-colors active:bg-white/20"
                      style={{ width: 72, height: 72 }}
                    >
                      ⌫
                    </button>
                  );
                }
                return (
                  <button
                    key={key}
                    onClick={() => handleKey(key)}
                    className="rounded-full flex flex-col items-center justify-center font-light text-white transition-all active:scale-95"
                    style={{
                      width: 72, height: 72,
                      background: 'rgba(255,255,255,0.12)',
                      fontSize: 28,
                    }}
                    onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.18)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'rgba(255,255,255,0.12)'}
                  >
                    {key}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </>
  );
}
