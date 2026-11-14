import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { shouldRegisterErpServiceWorker } from '../utils/serviceWorkerPolicy';

const DISMISS_KEY = 'nj_install_prompt_v1';

function isStandalone() {
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches
    || window.navigator.standalone === true
  );
}

function isIos() {
  const ua = window.navigator.userAgent || '';
  const iPhoneOrPad = /iphone|ipad|ipod/i.test(ua);
  // iPadOS 13+ reports as Mac; a touch-capable "Mac" is an iPad.
  const iPadOs = /macintosh/i.test(ua) && (window.navigator.maxTouchPoints || 0) > 1;
  return iPhoneOrPad || iPadOs;
}

/**
 * One-time install helper for staff. Android gets a real install button
 * (beforeinstallprompt); iPhone gets Share → Add to Home Screen steps, because
 * Safari exposes no install API. Hidden once installed or dismissed.
 */
export default function InstallAppPrompt() {
  const [promptEvent, setPromptEvent] = useState(null);
  const [visible, setVisible] = useState(false);
  const [showIosSteps, setShowIosSteps] = useState(false);
  // The push prompt (NotificationsRuntime) floats at bottom+4.5rem with an
  // enormous z-index; both on screen at once on a fresh profile. The install
  // sheet waits its turn instead of colliding.
  const [pushPromptVisible, setPushPromptVisible] = useState(
    () => Boolean(window.__njPushPromptVisible)
  );
  const [pendingShow, setPendingShow] = useState(false);

  useEffect(() => {
    if (!shouldRegisterErpServiceWorker(window.location.hostname)) return undefined;
    if (isStandalone()) return undefined;
    try {
      if (localStorage.getItem(DISMISS_KEY) === 'hidden') return undefined;
    } catch { /* private mode */ }

    const requestShow = () => {
      if (window.__njPushPromptVisible) setPendingShow(true);
      else setVisible(true);
    };

    const onPushPrompt = (event) => {
      const showing = Boolean(event.detail);
      setPushPromptVisible(showing);
      if (!showing) {
        setPendingShow((was) => {
          if (was) setVisible(true);
          return false;
        });
      }
    };
    window.addEventListener('nj-push-prompt', onPushPrompt);

    // Chrome fires beforeinstallprompt during page load, usually before this
    // component mounts. index.html catches it first and dispatches this event,
    // so read the already-captured one as well as listening for a later one.
    const adopt = (event) => {
      if (!event) return;
      setPromptEvent(event);
      requestShow();
    };
    adopt(window.__njInstallPrompt);
    const onAvailable = () => adopt(window.__njInstallPrompt);
    window.addEventListener('nj-install-available', onAvailable);

    const onInstalled = () => {
      window.__njInstallPrompt = null;
      setPromptEvent(null);
      setVisible(false);
    };
    window.addEventListener('appinstalled', onInstalled);

    // iOS has no install event — offer instructions instead.
    if (isIos()) setShowIosSteps(true);

    const timer = window.setTimeout(requestShow, 4000);
    return () => {
      window.removeEventListener('nj-install-available', onAvailable);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener('nj-push-prompt', onPushPrompt);
      window.clearTimeout(timer);
    };
  }, []);

  const dismiss = () => {
    setVisible(false);
    try { localStorage.setItem(DISMISS_KEY, 'hidden'); } catch { /* private mode */ }
  };

  const install = async () => {
    if (!promptEvent) return;
    promptEvent.prompt();
    try {
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === 'accepted') dismiss();
    } catch { /* user dismissed */ }
    setPromptEvent(null);
    window.__njInstallPrompt = null;
  };

  if (!visible || pushPromptVisible) return null;

  return (
    // z-55: above the bottom nav (z-50), below every modal (z-60+) so the
    // install pitch never covers an open billing sheet.
    <div
      className="fixed inset-x-0 bottom-0 z-[55] px-3"
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      <div className="m-sheet mx-auto max-w-lg rounded-card border border-border bg-card p-4 shadow-card-lg">
        <div className="flex items-start gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border bg-muted">
            <img src="/nj-icon-192.png" alt="" className="h-9 w-9 rounded-lg" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-foreground">Install NJ app</div>
            {showIosSteps ? (
              <div className="mt-0.5 text-xs leading-5 text-muted-foreground">
                Tap <Share size={12} className="mx-0.5 inline -mt-0.5" /><b>Share</b> in Safari, then
                <b> Add to Home Screen</b>. It then opens full screen like a normal app.
              </div>
            ) : (
              <div className="mt-0.5 text-xs leading-5 text-muted-foreground">
                Add it to your home screen for full-screen use and faster opens.
              </div>
            )}
            {promptEvent && (
              <button
                type="button"
                onClick={install}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition-colors hover:bg-[#7A1F2E]"
              >
                <Download size={14} /> Install
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss install prompt"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
