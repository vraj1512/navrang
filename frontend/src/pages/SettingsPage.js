import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Edit3, AlertTriangle, Info, Bell } from 'lucide-react';
import LoginGeofenceSettings from '../features/admin/LoginGeofenceSettings';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import AIProviderSettings from '../components/AIProviderSettings';
import WhatsAppSettings from '../components/WhatsAppSettings';
import { useAuth } from '../contexts/AuthContext';
import { pushSupported, ensurePushSubscription } from '../utils/push';
import ChangePasswordCard from '../features/settings/ChangePasswordCard';

const isIosDevice = /iphone|ipad|ipod/i.test(typeof navigator !== 'undefined' ? navigator.userAgent : '')
  || (/macintosh/i.test(typeof navigator !== 'undefined' ? navigator.userAgent : '') && (typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0) > 1);

const BILLING_SETTINGS = [
  { label: 'GST Rate', value: '3%', path: null, amber: false, info: 'GST is fixed at 3% for gold jewellery (HSN 7113). CGST 1.5% + SGST 1.5%.' },
  { label: 'Invoice Prefix', value: 'NJ/1/', path: null, amber: false, info: 'Invoice numbers follow format NJ/1/INV/000001. Auto-increments with each bill.' },
  { label: 'Print Settings', value: 'A4 PDF', path: null, amber: false, info: 'Invoices are generated as A4 PDF. Use browser print (Ctrl+P) to print.' },
];

const RATE_SETTINGS = [
  { label: 'Gold Rate Today', value: '', path: '/gold-rates', amber: true },
  { label: 'Silver Rate', value: '', path: '/gold-rates', amber: false },
  { label: 'Making Charges', value: '', path: null, amber: false, info: 'Making charges are set per-item in POS. Use codes like AJ9.5, SK800.' },
];

const ACCOUNT_SETTINGS = [
  { label: 'Staff Members', value: '', path: '/users', amber: false },
  { label: 'Backup Data', value: '', path: '/admin', amber: false },
  { label: 'Export All', value: '', path: '/export-center', amber: false },
];

function SettingsRow({ label, value, amber, onClick, hasInfo }) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center justify-between px-4 py-3.5 bg-card hover:bg-stone-50 border-b border-stone-50 last:border-0 text-left"
    >
      <span className="text-sm font-medium text-stone-800 dark:text-stone-100">{label}</span>
      <div className="flex items-center gap-1.5">
        {value && (
          <span className={`text-sm font-semibold ${amber ? 'text-[hsl(var(--success))]' : 'text-stone-500 dark:text-stone-400'}`}>
            {value}
            {amber && <Edit3 size={12} className="inline ml-1 text-[hsl(var(--success))]" />}
          </span>
        )}
        {hasInfo ? (
          <Info size={14} className="text-[#5C4A3F] dark:text-[#CBBBA9]" />
        ) : (
          <ChevronRight size={14} className="text-stone-500 dark:text-stone-400" />
        )}
      </div>
    </button>
  );
}

function SettingsSection({ title, rows, navigate }) {
  return (
    <div className="mb-4">
      <div className="px-4 py-2 text-xs font-bold text-stone-500 dark:text-stone-400 tracking-wider uppercase">{title}</div>
      <div className="bg-card rounded-card shadow-card border border-stone-100 overflow-hidden">
        {rows.map(row => (
          <SettingsRow
            key={row.label}
            {...row}
            hasInfo={!!row.info}
            onClick={() => {
              if (row.path) {
                navigate(row.path);
              } else if (row.info) {
                toast.info(row.info);
              }
            }}
          />
        ))}
      </div>
    </div>
  );
}

// Device-level notification control. The auto-prompt only appears once and not
// at all on iOS-in-Safari; this gives every user a reliable manual way to turn
// alerts on, plus the right guidance when blocked or needing PWA install.
function NotificationSettings() {
  const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;

  const computeStatus = () => {
    if (!pushSupported()) return 'unsupported';
    if (isIos && !isStandalone) return 'ios-install';
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') return 'on';
    if (typeof Notification !== 'undefined' && Notification.permission === 'denied') return 'blocked';
    return 'off';
  };

  const [status, setStatus] = useState(computeStatus());
  const [busy, setBusy] = useState(false);

  const meta = {
    on:           { text: 'On for this device',                 color: 'text-[hsl(var(--success))]', btn: 'Re-check',  btnCls: 'bg-stone-100 text-stone-700 dark:text-stone-300' },
    off:          { text: 'Off — tap to turn on',               color: 'text-stone-500 dark:text-stone-400',    btn: 'Turn on',   btnCls: 'bg-[#B58A3A] text-white' },
    blocked:      { text: 'Blocked in browser settings',        color: 'text-destructive',     btn: 'How to fix', btnCls: 'bg-stone-100 text-stone-700 dark:text-stone-300' },
    'ios-install':{ text: 'iPhone/iPad: install the app first', color: 'text-[#5C4A3F] dark:text-[#CBBBA9]',    btn: 'How',       btnCls: 'bg-stone-100 text-stone-700 dark:text-stone-300' },
    unsupported:  { text: 'Not supported on this browser',      color: 'text-stone-500 dark:text-stone-400',    btn: '',          btnCls: '' },
  }[status];

  const onClick = async () => {
    if (status === 'unsupported') return;
    if (status === 'ios-install') {
      toast.info('On iPhone/iPad: open the site in Safari → Share → "Add to Home Screen". Open that app icon, then come back here and tap Turn on.');
      return;
    }
    if (status === 'blocked') {
      toast.info('Notifications are blocked. Open your browser/site settings → Notifications → Allow for this site, then tap Turn on again.');
      return;
    }
    setBusy(true);
    try {
      const ok = await ensurePushSubscription({ requestPermission: true });
      try { localStorage.removeItem('nj_push_prompt_dismissed'); } catch { /* ignore */ }
      if (ok) { setStatus('on'); toast.success('Notifications enabled on this device'); }
      else {
        const denied = typeof Notification !== 'undefined' && Notification.permission === 'denied';
        setStatus(denied ? 'blocked' : 'off');
        toast.error(denied ? 'Permission was blocked' : 'Could not enable — permission not granted');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-4">
      <div className="px-4 py-2 text-xs font-bold text-stone-500 dark:text-stone-400 tracking-wider uppercase">Notifications</div>
      <div className="bg-card rounded-card shadow-card border border-stone-100 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bell size={18} className="text-[#7A591D] dark:text-[#C89B4B] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-stone-800 dark:text-stone-100">Alerts on this device</div>
              <div className={`text-xs ${meta.color}`}>{meta.text}</div>
            </div>
          </div>
          {meta.btn && (
            <button
              onClick={onClick}
              disabled={busy}
              className={`text-xs font-semibold px-3 py-1.5 rounded-lg whitespace-nowrap disabled:opacity-50 ${meta.btnCls}`}
            >
              {busy ? '…' : meta.btn}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-center px-4 py-4 bg-card border-b border-stone-100">
        <span className="font-bold text-stone-900 dark:text-stone-100">Settings</span>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-8 py-5 border-b border-stone-100 bg-card">
        <div>
          <div className="font-bold text-stone-900 dark:text-stone-100 text-xl">Settings</div>
          <div className="text-sm text-stone-500 dark:text-stone-400">Manage your store configuration</div>
        </div>
      </div>

      <div className="px-4 md:px-8 py-4 pb-bottom-nav md:pb-8 bg-[#FBF8F1]">
        {/* Profile card */}
        <div className="bg-card rounded-card shadow-card border border-stone-100 p-5 mb-4 text-center">
          <div className="w-16 h-16 rounded-full bg-[hsl(var(--success))] flex items-center justify-center text-white font-bold text-xl mx-auto mb-3">
            NJ
          </div>
          <div className="font-bold text-stone-900 dark:text-stone-100 text-lg">Navrang Jewellers</div>
          <div className="text-sm text-stone-500 dark:text-stone-400">Junagadh, Gujarat</div>
        </div>

        {/* Sections */}
        <NotificationSettings />
        <ChangePasswordCard />
        <SettingsSection title="Billing" rows={BILLING_SETTINGS} navigate={navigate} />
        <SettingsSection title="Rates" rows={isAdmin ? RATE_SETTINGS : RATE_SETTINGS.filter((row) => !row.path)} navigate={navigate} />
        {isAdmin && <SettingsSection title="Account" rows={ACCOUNT_SETTINGS} navigate={navigate} />}
        {isAdmin && <AIProviderSettings />}
        {isAdmin && <WhatsAppSettings />}
        {isAdmin && <LoginGeofenceSettings />}

        {/* Install help — staff keep losing the app after reinstalls */}
        <div className="mb-4">
          <div className="px-4 py-2 text-xs font-bold text-stone-500 dark:text-stone-400 tracking-wider uppercase">Install the app</div>
          <div className="bg-card rounded-card shadow-card border border-stone-100 overflow-hidden px-4 py-3.5 text-sm text-stone-600 dark:text-stone-300">
            {isIosDevice ? (
              <p>
                Open this site in <b>Safari</b> → tap <b>Share</b> → <b>Add to Home Screen</b>.
                It then opens full screen with the NJ icon.
              </p>
            ) : (
              <p>
                Open the browser menu → <b>Install app</b> (or tap the Install banner).
                It then opens full screen with the NJ icon.
              </p>
            )}
            <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">
              Already installed? Delete the old icon on your home screen and install again
              after an update — that clears an old cached copy.
            </p>
          </div>
        </div>

        {/* Danger zone */}
        <div className="mb-6">
          <div className="px-4 py-2 text-xs font-bold text-destructive tracking-wider uppercase">Danger Zone</div>
          <div className="bg-card rounded-card shadow-card border border-[hsl(var(--destructive)/0.3)] overflow-hidden">
            {isAdmin && (
              <button
                className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-[hsl(var(--destructive)/0.08)] border-b border-[hsl(var(--destructive)/0.3)] text-left"
                onClick={() => navigate('/data-management')}
              >
                <span className="text-sm font-semibold text-destructive">Clear All Data</span>
                <ChevronRight size={14} className="text-destructive" />
              </button>
            )}
            <button
              className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-[hsl(var(--destructive)/0.08)] text-left"
              onClick={() => setShowLogoutConfirm(true)}
            >
              <span className="text-sm font-semibold text-destructive">Logout</span>
              <ChevronRight size={14} className="text-destructive" />
            </button>
          </div>
        </div>
      </div>

      {/* Logout confirm modal */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 bg-black/50 z-[60] flex items-end md:items-center justify-center">
          <div className="bg-card rounded-t-3xl md:rounded-card p-6 w-full md:max-w-sm shadow-card">
            <div className="flex items-center gap-2 mb-2">
              <AlertTriangle className="text-[#7A591D] dark:text-[#C89B4B]" size={20} />
              <div className="font-bold text-stone-900 dark:text-stone-100">Logout?</div>
            </div>
            <div className="text-sm text-stone-500 dark:text-stone-400 mb-5">You will need to sign in again to access the app.</div>
            <div className="flex gap-3">
              <button onClick={() => setShowLogoutConfirm(false)} className="flex-1 border border-stone-200 text-stone-700 dark:text-stone-300 font-semibold py-2.5 rounded-xl text-sm">Cancel</button>
              <button disabled={loggingOut} onClick={handleLogout} className="flex-1 bg-destructive text-white font-semibold py-2.5 rounded-xl text-sm disabled:opacity-60">{loggingOut ? 'Signing out…' : 'Logout'}</button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
