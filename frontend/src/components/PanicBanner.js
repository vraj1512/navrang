import React, { useState } from 'react';
import { Shield, X } from 'lucide-react';
import { usePanic } from '../contexts/PanicContext';

export default function PanicBanner() {
  const { panicMode, deactivatePanic } = usePanic();
  const [showDialog, setShowDialog] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  if (!panicMode) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    const success = deactivatePanic(code);
    if (success) {
      setShowDialog(false);
      setCode('');
      setError('');
    } else {
      setError('Incorrect code. Please try again.');
      setCode('');
    }
  };

  const handleClose = () => {
    setShowDialog(false);
    setError('');
    setCode('');
  };

  return (
    <>
      {/* Fixed top banner — always visible in inspection mode */}
      <div className="fixed top-0 left-0 right-0 z-[9999] bg-amber-600 text-white px-4 py-2 flex items-center justify-between shadow-lg">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Shield size={15} />
          <span>Inspection Mode Active</span>
        </div>
        <button
          onClick={() => setShowDialog(true)}
          className="bg-white/20 hover:bg-white/30 px-3 py-1 rounded-lg text-xs font-semibold transition-colors"
        >
          Exit
        </button>
      </div>

      {/* Spacer so page content doesn't hide under banner */}
      <div className="h-9" />

      {/* Exit code dialog */}
      {showDialog && (
        <div className="fixed inset-0 z-[10000] bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-6 w-full max-w-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-900">Exit Inspection Mode</h3>
              <button onClick={handleClose} className="text-gray-400 hover:text-gray-600 transition-colors">
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="text-sm text-gray-500 block mb-2">Enter your exit code to restore full access</label>
                <input
                  type="password"
                  value={code}
                  onChange={e => setCode(e.target.value)}
                  className="w-full border-2 border-gray-200 rounded-xl px-4 py-3 text-base tracking-widest focus:outline-none focus:border-amber-500 text-center"
                  placeholder="••••••••"
                  autoFocus
                  autoComplete="off"
                />
                {error && <p className="text-red-500 text-sm mt-1 text-center">{error}</p>}
              </div>
              <button
                type="submit"
                disabled={!code}
                className="w-full bg-amber-600 text-white py-3 rounded-xl font-semibold hover:bg-amber-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                Confirm & Exit
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
