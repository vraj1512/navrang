import React, { useState, useEffect, useRef } from 'react';
import { useSecondFirm } from '../contexts/SecondFirmContext';

export default function SecondFirmModal({ onClose }) {
  const { isSecondFirmMode, activateSecondFirm, deactivateSecondFirm } = useSecondFirm();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const [checking, setChecking] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setChecking(true);
    const ok = isSecondFirmMode
      ? await deactivateSecondFirm(code)
      : await activateSecondFirm(code);
    setChecking(false);
    if (ok) {
      onClose();
    } else {
      setError('Wrong passcode');
      setCode('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60" onClick={onClose}>
      <div
        className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl p-6 w-full max-w-sm mx-4 sm:mx-auto sm:w-80"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-sm font-bold text-slate-800 mb-1">
          {isSecondFirmMode ? 'Currently in IE1 Mode' : 'Enter IE1 Firm'}
        </h2>
        <p className="text-xs text-slate-500 mb-4">
          {isSecondFirmMode
            ? 'Enter passcode to exit IE1 mode and return to Navrang Jewellers.'
            : 'Enter passcode to switch to the IE1 firm. Invoices and orders will use a separate series.'}
        </p>
        <form onSubmit={handleSubmit}>
          <input
            ref={inputRef}
            type="password"
            value={code}
            onChange={(e) => { setCode(e.target.value); setError(''); }}
            placeholder="Passcode"
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 mb-2"
          />
          {error && <p className="text-xs text-red-500 mb-2">{error}</p>}
          <div className="flex gap-2 mt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2 rounded-lg text-sm text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={checking}
              className={`flex-1 py-2 rounded-lg text-sm font-semibold text-white transition-colors disabled:opacity-50 ${
                isSecondFirmMode
                  ? 'bg-slate-700 hover:bg-slate-800'
                  : 'bg-amber-500 hover:bg-amber-600'
              }`}
            >
              {checking ? '...' : isSecondFirmMode ? 'Exit IE1' : 'Activate IE1'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
