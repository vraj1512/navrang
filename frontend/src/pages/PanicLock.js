import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePanic } from '../contexts/PanicContext';

/**
 * Secret inspection mode activation page.
 * Visit /v — enter passcode to activate inspection mode.
 * Wrong code silently redirects to login. No visual hint this page does anything special.
 */
export default function PanicLock() {
  const navigate = useNavigate();
  const { activatePanicWithCode, deactivatePanic, panicMode } = usePanic();
  const [code, setCode] = useState('');
  const [shake, setShake] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    // Auto-focus input on mount
    setTimeout(() => inputRef.current?.focus(), 100);
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!code) return;

    if (panicMode) {
      // Already in inspection mode — try to exit
      const ok = deactivatePanic(code);
      if (ok) {
        navigate('/', { replace: true });
      } else {
        triggerShake();
      }
    } else {
      // Try to activate inspection mode
      const ok = activatePanicWithCode(code);
      if (ok) {
        navigate('/invoices', { replace: true });
      } else {
        triggerShake();
      }
    }
    setCode('');
  };

  const triggerShake = () => {
    setShake(true);
    setTimeout(() => setShake(false), 500);
  };

  return (
    <div className="min-h-screen bg-white flex items-center justify-center p-6">
      <form onSubmit={handleSubmit} className="w-full max-w-xs space-y-4">
        <input
          ref={inputRef}
          type="password"
          value={code}
          onChange={e => setCode(e.target.value)}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          className={`w-full border-b-2 border-gray-200 text-center text-2xl tracking-widest py-3 focus:outline-none focus:border-gray-400 bg-transparent transition-all ${shake ? 'animate-pulse border-red-300' : ''}`}
          placeholder="· · · · · · · ·"
          maxLength={32}
        />
        <button
          type="submit"
          className="w-full text-gray-300 text-xs py-2 hover:text-gray-400 transition-colors"
        >
          confirm
        </button>
      </form>
    </div>
  );
}
