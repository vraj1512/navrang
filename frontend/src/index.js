import React from "react";
import ReactDOM from "react-dom/client";
import "@/index.css";
import App from "@/App";
import { shouldRegisterErpServiceWorker } from "@/utils/serviceWorkerPolicy";

// Register the service worker at app BOOT — independent of login — so static-asset
// caching + fast reopen works for ALL users (web browser or installed PWA), on every
// page, for every role, from the very first load. Previously the SW only registered
// after the /auth/me round-trip (inside NotificationManager), so logged-out / first
// visit / plain-web users got no file caching at all. Registering the same URL+scope
// again later (for push) is idempotent — the browser returns this registration.
if (
  "serviceWorker" in navigator
  && shouldRegisterErpServiceWorker(window.location.hostname)
) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/service-worker.js")
      .catch(() => {
        /* non-fatal — the app works fine without the SW */
      });
  });
}

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
