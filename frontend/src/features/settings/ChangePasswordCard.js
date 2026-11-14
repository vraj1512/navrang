import React, { useState } from 'react';
import { KeyRound, Eye, EyeOff } from 'lucide-react';
import { toast } from 'sonner';
import { post, getApiErrorMessage } from '../../utils/api';

/**
 * Change own password — wires POST /users/change-password (existed on the
 * backend with no UI). Backend invalidates old JWTs on success, so we tell
 * the user other devices will need to sign in again.
 */
export default function ChangePasswordCard() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  const rules = [
    { ok: next.length >= 8, label: '8+ characters' },
    { ok: /[A-Z]/.test(next), label: 'uppercase' },
    { ok: /[a-z]/.test(next), label: 'lowercase' },
    { ok: /[0-9]/.test(next), label: 'digit' },
    { ok: /[!@#$%^&*()_+\-=[\]{}|;:,.<>?]/.test(next), label: 'symbol' },
  ];
  const allOk = rules.every(r => r.ok);

  const submit = async () => {
    if (busy) return;
    if (!current) { toast.error('Enter your current password'); return; }
    if (!allOk) { toast.error('New password does not meet all requirements'); return; }
    if (next !== confirm) { toast.error('New passwords do not match'); return; }
    setBusy(true);
    try {
      await post('/users/change-password', { current_password: current, new_password: next });
      toast.success('Password changed. Other devices will need to sign in again.');
      setCurrent(''); setNext(''); setConfirm(''); setOpen(false);
    } catch (e) {
      toast.error(getApiErrorMessage(e, 'Could not change password'));
    } finally {
      setBusy(false);
    }
  };

  const inputCls = 'w-full rounded-xl border border-[#E7DCC6] dark:border-[#3A2F26] bg-white dark:bg-[#241C18] px-3 py-2.5 text-sm text-[#1F1612] dark:text-[#F3E6CC] focus:outline-none focus:ring-2 focus:ring-[#B58A3A]';

  return (
    <div className="mb-4">
      <div className="px-4 py-2 text-xs font-bold text-stone-500 dark:text-stone-400 tracking-wider uppercase">Security</div>
      <div className="bg-card rounded-card shadow-card border border-[#E7DCC6] dark:border-[#3A2F26] overflow-hidden">
        <button
          className="w-full flex items-center justify-between px-4 py-3.5 text-left hover:bg-[#F7F4EF] dark:hover:bg-[#2A231D] transition-colors"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
        >
          <span className="flex items-center gap-2.5">
            <KeyRound size={18} className="text-[#7A591D] dark:text-[#C89B4B] shrink-0" />
            <span className="text-sm font-medium text-stone-800 dark:text-stone-100">Change password</span>
          </span>
          <span className="text-xs font-semibold text-[#7A591D] dark:text-[#C89B4B]">{open ? 'Close' : 'Open'}</span>
        </button>
        {open && (
          <div className="px-4 pb-4 space-y-3 border-t border-[#F1ECE3] dark:border-[#3A2F26] pt-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]" htmlFor="cp-current">Current password</label>
              <input id="cp-current" type={show ? 'text' : 'password'} autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]" htmlFor="cp-new">New password</label>
              <input id="cp-new" type={show ? 'text' : 'password'} autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} className={inputCls} />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {rules.map(r => (
                  <span key={r.label} className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${r.ok ? 'bg-[#E4EFE8] text-[#1F6A3F] dark:bg-[#123F26] dark:text-[#9FD4B2]' : 'bg-[#F1ECE3] text-[#8A7565] dark:bg-[#2A231D] dark:text-[#8A7060]'}`}>
                    {r.ok ? '✓ ' : ''}{r.label}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#5C4A3F] dark:text-[#CBBBA9]" htmlFor="cp-confirm">Repeat new password</label>
              <input id="cp-confirm" type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} className={inputCls} />
            </div>
            <div className="flex items-center justify-between pt-1">
              <button type="button" onClick={() => setShow(s => !s)} className="flex items-center gap-1.5 text-xs font-medium text-[#5C4A3F] dark:text-[#CBBBA9]">
                {show ? <EyeOff size={14} /> : <Eye size={14} />} {show ? 'Hide' : 'Show'} passwords
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={busy || !allOk || !current || next !== confirm}
                className="rounded-xl bg-[#5C0E1B] px-4 py-2 text-sm font-semibold text-[#F7F0E2] hover:bg-[#7A1F2E] disabled:opacity-50 transition-colors"
              >
                {busy ? 'Changing…' : 'Change password'}
              </button>
            </div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">After changing, other devices are signed out automatically.</p>
          </div>
        )}
      </div>
    </div>
  );
}