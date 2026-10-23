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

const CACHE_NAME = 'navrang-static-v6';  // v6: offline card fits the phone width

// Precache ONLY the offline shell. Real HTML is never cached (see fetch below).
const OFFLINE_URL = '/offline.html';

// How long a navigation may hang before we show the offline card. Long
// enough for a slow-but-working mobile connection, short enough that a
// dead one does not look like a frozen white screen.
const NAVIGATION_TIMEOUT_MS = 12000;

self.addEventListener('install', (event) => {
  // Activate this worker as soon as it finishes installing.
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.add(new Request(OFFLINE_URL, { cache: 'reload' }));
        // The offline card shows this icon; without it the one page a
        // user sees when offline has a broken image.
        await cache.add(new Request('/nj-icon-192.png', { cache: 'reload' }));
      } catch (e) {
        /* offline shell is a nicety; never block install */
      }
    })()
  );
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

  // Navigations stay network-first (never stale HTML). If the network is gone,
  // show the cached offline card instead of the browser's error page.
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        // A bare fetch on a weak mobile connection can hang for a minute or more
        // and the user just stares at a white screen. Give the network a short
        // budget, then show the offline card that explains what is happening.
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), NAVIGATION_TIMEOUT_MS);
        try {
          return await fetch(req, { signal: controller.signal });
        } catch (err) {
          const cache = await caches.open(CACHE_NAME);
          const offline = await cache.match(OFFLINE_URL);
          return offline || Response.error();
        } finally {
          clearTimeout(timer);
        }
      })()
    );
    return;
  }

  if (!isImmutableAsset) return; // everything else → network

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
          // Await the write: an unawaited put can be cut short when the worker
          // is torn down, so the asset silently never gets cached.
          await cache.put(req, clone);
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
