import React from "react";
import ReactDOM from "react-dom/client";
import "@/index.css";
import "@/styles/motion.css";
import App from "@/App";
import { shouldRegisterErpServiceWorker } from "@/utils/serviceWorkerPolicy";
import { requestPersistentStorage } from "@/utils/pwaEnhancements";
import {
  acknowledgePwaBoot,
  clearPwaStaticCaches,
  ensurePwaServiceWorkerRegistration,
  evaluatePwaBootSafety,
  resetPwaRecovery,
} from "@/utils/pwaRuntimeSafety";

const isStandalone =
  window.matchMedia?.("(display-mode: standalone)").matches
  || window.navigator.standalone === true;
let localStore = null;
try { localStore = window.localStorage; } catch { /* Safari storage may be unavailable. */ }

const bootSafety = evaluatePwaBootSafety({
  storage: localStore,
  now: Date.now(),
  isStandalone,
});
const root = ReactDOM.createRoot(document.getElementById("root"));

const PwaBootAcknowledger = () => {
  React.useEffect(() => {
    const timer = window.setTimeout(() => acknowledgePwaBoot(localStore), 2000);
    return () => window.clearTimeout(timer);
  }, []);
  return null;
};

const renderApp = () => {
  root.render(
    <React.StrictMode>
      <PwaBootAcknowledger />
      <App />
    </React.StrictMode>,
  );
};

const renderRecoveryScreen = () => {
  root.render(
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#f8fafc', fontFamily: 'system-ui, sans-serif' }}>
      <section style={{ width: 'min(420px, 100%)', padding: 24, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8 }}>
        <h1 style={{ margin: '0 0 10px', fontSize: 22, color: '#0f172a' }}>App recovery</h1>
        <p style={{ margin: '0 0 18px', lineHeight: 1.5, color: '#475569' }}>Safari repeatedly restarted the app. Cached files have been disabled to stop the loop.</p>
        <button
          type="button"
          onClick={() => {
            resetPwaRecovery(localStore);
            window.location.replace('/login?recovery=retry');
          }}
          style={{ width: '100%', minHeight: 44, border: 0, borderRadius: 6, background: '#166534', color: '#fff', fontWeight: 700 }}
        >
          Retry securely
        </button>
      </section>
    </main>,
  );
};

const registerServiceWorker = () => {
  if (!("serviceWorker" in navigator) || !shouldRegisterErpServiceWorker(window.location.hostname)) return;
  ensurePwaServiceWorkerRegistration({
    serviceWorker: navigator.serviceWorker,
    windowObject: window,
    documentObject: document,
  });
};

const boot = async () => {
  if (bootSafety.action === 'block') {
    renderRecoveryScreen();
    return;
  }

  // Register before asynchronous cache recovery so Web Push cannot miss window.load.
  registerServiceWorker();
  if (bootSafety.action === 'recover') await clearPwaStaticCaches();
  // Ask the browser to keep our caches instead of evicting them under pressure.
  requestPersistentStorage();
  renderApp();
};

boot();
