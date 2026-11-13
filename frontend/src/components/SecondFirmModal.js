import React, { useState, useEffect, useRef } from 'react';
import { useSecondFirm } from '../contexts/SecondFirmContext';

/* ─── iOS / Android-style PIN pad ────────────────────────────────────────────
   - 4 dots shown by default; grows to 5 then 6 as digits are typed
   - API called ONCE when all 6 digits are entered (no per-keystroke calls)
   - Wrong: dots shake and clear
   - Escape / backdrop / Cancel closes modal
   - Keyboard listener added once — never re-added on re-render (no stale lag)
*/

const MAX_DOTS = 6;

function Dot({ filled }) {
  return (
    <div className={`w-3.5 h-3.5 rounded-full border-2 border-stone-400 transition-colors duration-150 ${
      filled ? 'bg-stone-700 border-stone-700 scale-110' : 'bg-transparent'
    }`} />
  );
}

const KEYS = [
  ['1','2','3'],
  ['4','5','6'],
  ['7','8','9'],
  ['cancel','0','⌫'],
];

// mode: 'switch' (default) = activate/deactivate IE1 firm.
//       'reveal'          = verify passcode then reveal NJ→IE1 convert button WITHOUT switching firm.
export default function SecondFirmModal({ onClose, mode = 'switch' }) {
  const { isSecondFirmMode, activateSecondFirm, deactivateSecondFirm, revealConvert } = useSecondFirm();
  const [digits, setDigits] = useState('');
  const [shake, setShake]   = useState(false);
  const [checking, setChecking] = useState(false);

  // Refs so the stable keyboard listener always reads the latest values
  const mountedRef  = useRef(true);
  const stateRef    = useRef({ digits: '', checking: false, shaking: false });
  const contextRef  = useRef({ isSecondFirmMode, activateSecondFirm, deactivateSecondFirm, revealConvert, onClose, mode });

  useEffect(() => { return () => { mountedRef.current = false; }; }, []);

  // Keep contextRef fresh every render (avoids stale closures without re-adding listeners)
  contextRef.current = { isSecondFirmMode, activateSecondFirm, deactivateSecondFirm, revealConvert, onClose, mode };

  // Called only when all MAX_DOTS digits are entered
  const submit = async (code) => {
    if (stateRef.current.checking || stateRef.current.shaking) return;
    stateRef.current.checking = true;
    setChecking(true);

    const { isSecondFirmMode: ie1, activateSecondFirm: activate, deactivateSecondFirm: deactivate, revealConvert: reveal, mode: m } = contextRef.current;
    const ok = m === 'reveal'
      ? await reveal(code)
      : await (ie1 ? deactivate(code) : activate(code));

    if (!mountedRef.current) return;
    stateRef.current.checking = false;
    setChecking(false);

    if (ok) {
      contextRef.current.onClose();
    } else {
      stateRef.current.shaking = true;
      setShake(true);
      setTimeout(() => {
        if (!mountedRef.current) return;
        setShake(false);
        setDigits('');
        stateRef.current.digits = '';
        stateRef.current.shaking = false;
      }, 500);
    }
  };

  const pressKey = (key) => {
    if (stateRef.current.checking || stateRef.current.shaking) return;
    if (key === 'cancel') { contextRef.current.onClose(); return; }
    if (key === '⌫') {
      const next = stateRef.current.digits.slice(0, -1);
      stateRef.current.digits = next;
      setDigits(next);
      return;
    }
    if (stateRef.current.digits.length >= MAX_DOTS) return;
    const next = stateRef.current.digits + key;
    stateRef.current.digits = next;
    setDigits(next);
    if (next.length === MAX_DOTS) submit(next);
  };

  // Keyboard handler — added ONCE, reads from refs so it's always fresh
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape')    { contextRef.current.onClose(); return; }
      if (e.key >= '0' && e.key <= '9') { pressKey(e.key); return; }
      if (e.key === 'Backspace') { pressKey('⌫'); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []); // eslint-disable-line

  return (
    <>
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

      {/* Full-screen dark overlay */}
      <div
        className="fixed inset-0 z-[100] flex flex-col items-center justify-center"
        style={{ background: 'rgba(10,15,28,0.96)', backdropFilter: 'blur(8px)' }}
        onClick={() => contextRef.current.onClose()}
      >
        {/* Card — stops backdrop click from propagating */}
        <div
          className="flex flex-col items-center gap-8 px-8 py-10 select-none"
          onClick={e => e.stopPropagation()}
        >
          {/* Dots — 4 min, grows to 5 then 6 */}
          <div className={`flex items-center gap-3 ${shake ? 'animate-shake' : ''}`}>
            {Array.from({ length: Math.max(digits.length, 4) }).map((_, i) => (
              <Dot key={i} filled={i < digits.length} />
            ))}
          </div>

          {/* Spinner while checking */}
          {checking && (
            <div className="absolute w-2 h-2 rounded-full bg-white/50 animate-pulse" />
          )}

          {/* Numpad */}
          <div className="grid grid-cols-3 gap-3">
            {KEYS.flat().map((key) => {
              if (key === 'cancel') {
                return (
                  <button
                    key="cancel"
                    onClick={() => contextRef.current.onClose()}
                    className="flex items-center justify-center text-stone-500 dark:text-stone-400 text-xs font-semibold hover:text-white transition-colors active:scale-95"
                    style={{ width: 72, height: 72, borderRadius: '50%' }}
                  >
                    Cancel
                  </button>
                );
              }
              if (key === '⌫') {
                return (
                  <button
                    key="back"
                    onClick={() => pressKey('⌫')}
                    className="flex items-center justify-center text-white text-2xl hover:bg-white/10 transition-colors active:scale-95 active:bg-white/20"
                    style={{ width: 72, height: 72, borderRadius: '50%' }}
                  >
                    ⌫
                  </button>
                );
              }
              return (
                <button
                  key={key}
                  onClick={() => pressKey(key)}
                  className="flex items-center justify-center font-light text-white transition-colors active:scale-90 active:bg-white/25"
                  style={{
                    width: 72, height: 72,
                    borderRadius: '50%',
                    background: 'rgba(255,255,255,0.12)',
                    fontSize: 28,
                    WebkitTapHighlightColor: 'transparent',
                    touchAction: 'manipulation',
                  }}
                >
                  {key}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}
