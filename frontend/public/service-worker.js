/*
 * Navrang Jewellers — PWA service worker
 *
 * SAFETY-FIRST DESIGN (live financial app, crores of real data):
 *  - Caches ONLY content-hashed, immutable build assets under /static/ (cache-first).
 *    These never change for a given filename, so they can never go stale.
 *  - NEVER caches HTML/navigations — always network — so a new deploy and the
 *    current auth/firm state are always fresh.
 *  - NEVER touches the API. The backend lives on a DIFFERENT origin
 *    (api.nj.zexus.co vs nj.zexus.co), so cross-origin requests fall through
 *    untouched. We also hard-guard against any same-origin /api path.
 *  - NEVER caches non-GET (mutations always hit the network).
 *
 * Net effect: faster PWA reopens on phones (static shell served from cache),
 * with zero risk of serving stale invoices, balances, or gold rates.
 *
 * ROLLBACK: replace this file's body with `self.registration.unregister()` in
 * an `install` handler and bump CACHE_NAME, or delete the file and remove the
 * register() call in src/utils/notifications.js, then redeploy frontend.
 */

const CACHE_NAME = 'navrang-static-v2';  // v2: purges stale caches from devices that held the old SW

self.addEventListener('install', () => {
  // Activate this worker as soon as it finishes installing.
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Drop any older cache versions so a bumped CACHE_NAME fully replaces them.
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Only ever consider GET requests; mutations must always hit the network.
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  // Only same-origin app-shell traffic. Cross-origin (incl. the API host and
  // R2 assets) falls through to the browser's default network handling.
  if (url.origin !== self.location.origin) return;

  // Hard guard: never intercept API traffic even if same-origin.
  if (url.pathname.startsWith('/api')) return;

  // Cache-first ONLY for immutable, content-hashed build assets.
  const isImmutableAsset =
    /^\/static\/(?:js|css|media)\/[^/]+\.[a-f0-9]{8,}\.[^/]+$/i.test(url.pathname);

  if (!isImmutableAsset) return; // HTML/navigations + everything else → network

  event.respondWith(
    (async () => {
      const cached = await caches.match(req);
      if (cached) return cached;
      try {
        const res = await fetch(req);
        // Only cache clean, complete, same-origin responses.
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          const cache = await caches.open(CACHE_NAME);
          cache.put(req, clone);
        }
        return res;
      } catch (err) {
        // Offline and not cached — let the browser surface its normal error.
        return cached || Response.error();
      }
    })()
  );
});

// Web Push → show a WhatsApp-style notification card even when the app is
// fully closed. Payload (JSON) is sent by the backend: {title, body, url, tag}.
// silent:false lets the OS play its default notification sound; vibrate adds
// the buzz. This works closed because the browser wakes this SW on push.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'Navrang Jewellers', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Navrang Jewellers';
  const options = {
    body: data.body || '',
    icon: '/icon-app-192.png',
    badge: '/icon-app-192.png',
    tag: data.tag || 'navrang',
    renotify: true,
    silent: false,
    vibrate: [120, 60, 120],
    data: { url: data.url || '/' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

// Notification click → focus an existing tab or open the target URL.
// (notifications.js shows notifications via this registration.)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client) {
            try {
              await client.navigate(targetUrl);
            } catch (e) {
              /* ignore navigation errors */
            }
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});
