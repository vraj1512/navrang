import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useViewMode } from '../contexts/PanicContext';
import AppLayout from '../components/AppLayout';

/**
 * System verification page — looks completely blank/boring.
 * /v — enter code to toggle restricted view.
 * If restricted is off → activates it → redirects to /invoices
 * If restricted is on → deactivates it → redirects to /
 * Wrong code → silent redirect to / (no error, no shake, nothing)
 * After action → /v is scrubbed from browser history
 */
export default function SystemVerify() {
  const navigate = useNavigate();
  const { restricted, activateViewMode, deactivateViewMode } = useViewMode();
  const [code, setCode] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 100);
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!code) return;

    if (restricted) {
      const ok = deactivateViewMode(code);
      if (ok) {
        // Scrub /v from history, go home
        window.history.replaceState(null, '', '/');
        navigate('/', { replace: true });
      } else {
        // Wrong code — silently go home, no error
        window.history.replaceState(null, '', '/');
        navigate('/', { replace: true });
      }
    } else {
      const ok = activateViewMode(code);
      if (ok) {
        // activateViewMode already replaces history with /invoices
        navigate('/invoices', { replace: true });
      } else {
        // Wrong code — silently go home
        window.history.replaceState(null, '', '/');
        navigate('/', { replace: true });
      }
    }
    setCode('');
  };

  return (
    <AppLayout>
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
          className="w-full border-b-2 border-gray-200 text-center text-2xl tracking-widest py-3 focus:outline-none focus:border-gray-400 bg-transparent transition-all"
          placeholder="· · · · · · · ·"
          maxLength={32}
        />
        <button
          type="submit"
          className="w-full text-gray-300 text-xs py-2 hover:text-gray-400 transition-colors"
        >
          verify
        </button>
      </form>
      </div>
    </AppLayout>
  );
}
