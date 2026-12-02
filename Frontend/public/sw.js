// Service Worker for Bongabong Manpower Development Center (BMDC) PWA
const CACHE_NAME = 'bmdc-pwa-static-v8';
const DATA_CACHE_NAME = 'bmdc-pwa-data-v8';

// Sensitive or live endpoints that must NEVER be cached in DATA_CACHE_NAME
const NON_CACHEABLE_API_PREFIXES = [
  '/api/auth/',
  '/api/messages',
  '/api/notifications',
  '/api/push-subscriptions',
  '/api/csrf',
];

const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/offline',
  '/manifest.json',
  '/favicon.svg',
  '/favicon.ico',
  '/icons/bmdc-logo-72x72.png',
  '/icons/bmdc-logo-96x96.png',
  '/icons/bmdc-logo-128x128.png',
  '/icons/bmdc-logo-144x144.png',
  '/icons/bmdc-logo-152x152.png',
  '/icons/bmdc-logo-180x180.png',
  '/icons/bmdc-logo-192x192.png',
  '/icons/bmdc-logo-maskable-192x192.png',
  '/icons/bmdc-logo-384x384.png',
  '/icons/bmdc-logo-512x512.png',
  '/icons/bmdc-logo-maskable-512x512.png'
];

// Install Event
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Precache what is available without failing install if a single asset 404s
      await Promise.allSettled(
        STATIC_ASSETS.map((asset) => cache.add(asset).catch(() => {}))
      );
    }).then(() => self.skipWaiting())
  );
});

// Activate Event
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME && cacheName !== DATA_CACHE_NAME) {
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Bypass non-GET requests, non-http(s) schemes, cross-origin requests, and Vite dev/HMR modules
  if (
    request.method !== 'GET' ||
    !url.protocol.startsWith('http') ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/')
  ) {
    return;
  }

  // Handle SPA navigation requests
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cachedNavigate = await caches.match(request);
          if (cachedNavigate) return cachedNavigate;
          const fallbackIndex = await caches.match('/index.html');
          if (fallbackIndex) return fallbackIndex;
          const fallbackOffline = await caches.match('/offline');
          if (fallbackOffline) return fallbackOffline;
          return new Response('Offline - BMDC PWA', {
            headers: { 'Content-Type': 'text/html' }
          });
        })
    );
    return;
  }

  // Handle API requests
  if (url.pathname.startsWith('/api/')) {
    const isSensitiveApi = NON_CACHEABLE_API_PREFIXES.some((prefix) =>
      url.pathname.startsWith(prefix)
    );
    if (isSensitiveApi) {
      event.respondWith(
        fetch(request).catch(() =>
          new Response(JSON.stringify({ offline: true, error: 'Network unavailable' }), {
            headers: { 'Content-Type': 'application/json' },
            status: 503
          })
        )
      );
      return;
    }

    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.status === 200) {
            const copy = response.clone();
            caches.open(DATA_CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cachedData = await caches.match(request);
          if (cachedData) return cachedData;
          return new Response(JSON.stringify({ offline: true, error: 'Network unavailable' }), {
            headers: { 'Content-Type': 'application/json' },
            status: 503
          });
        })
    );
    return;
  }

  // Cache-first for local Computer Vision model weights (/models/) so offline check-ins stay fast
  if (url.pathname.startsWith('/models/')) {
    event.respondWith(
      caches.match(request).then((cachedModel) => {
        if (cachedModel) return cachedModel;
        return fetch(request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return networkResponse;
        });
      })
    );
    return;
  }

  // Network-first for JS/CSS bundles, PWA manifest, and app icons so updates take effect immediately
  const isNetworkFirstAsset =
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.json' ||
    url.pathname === '/favicon.ico' ||
    url.pathname === '/favicon.svg' ||
    /\.(?:m?js|css)$/i.test(url.pathname);

  if (isNetworkFirstAsset) {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return networkResponse;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          return Response.error();
        })
    );
    return;
  }

  // Handle remaining static assets (Stale-While-Revalidate)
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return networkResponse;
        })
        .catch(() => cachedResponse || Response.error());

      return cachedResponse || fetchPromise;
    })
  );
});

// Push Notifications
self.addEventListener('push', (event) => {
  let data = { title: 'BMDC Notification', body: 'New update from BMDC', url: '/' };
  try {
    if (event.data) {
      data = event.data.json();
    }
  } catch (e) {
    if (event.data) {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body || 'You have a new update from BMDC',
    icon: data.icon || '/icons/bmdc-logo-192x192.png',
    badge: data.badge || '/icons/bmdc-logo-72x72.png',
    tag: data.tag || 'bmdc-notification',
    renotify: Boolean(data.tag),
    vibrate: [200, 100, 200],
    silent: false,
    requireInteraction: false,
    data: {
      url: data.url || '/'
    }
  };

  event.waitUntil(
    self.registration.showNotification(data.title || 'BMDC Training Portal', options)
  );
});

// Recover when the push service rotates a device endpoint in the background
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const applicationServerKey = event.oldSubscription?.options?.applicationServerKey;
        if (applicationServerKey && self.registration?.pushManager) {
          await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey,
          });
        }
      } catch {
        // Fallback: next foreground open will re-subscribe via syncPushSubscriptions()
      }

      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      clients.forEach((client) => {
        try {
          client.postMessage({ type: 'PUSH_SUBSCRIPTION_CHANGED' });
        } catch {
          // Ignore unreachable clients
        }
      });
    })()
  );
});

// Notification Click Event
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';
  const resolved = new URL(targetUrl, self.location.origin);
  const resolvedUrl = resolved.href;
  const relativeTarget = `${resolved.pathname}${resolved.search}${resolved.hash}`;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          await client.focus();
          if (client.url !== resolvedUrl) {
            // Post SPA navigation message first, then fall back to client.navigate
            try {
              client.postMessage({ type: 'NOTIFICATION_NAVIGATE', url: relativeTarget });
            } catch {
              if ('navigate' in client) {
                await client.navigate(resolvedUrl).catch(() => {});
              }
            }
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(resolvedUrl);
      }
    })
  );
});

// Background Sync
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-data') {
    event.waitUntil(
      self.clients.matchAll().then((clients) => {
        clients.forEach((client) => {
          client.postMessage({ type: 'SYNC_COMPLETED', tag: event.tag });
        });
      })
    );
  }
});

// Message Event (SKIP_WAITING, CACHE_URLS, CLEAR_USER_CACHE)
self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }

  if (event.data.type === 'CLEAR_USER_CACHE') {
    event.waitUntil(caches.delete(DATA_CACHE_NAME));
  }

  if (event.data.type === 'CACHE_URLS' && Array.isArray(event.data.urls)) {
    event.waitUntil(
      caches.open(CACHE_NAME).then((cache) => cache.addAll(event.data.urls))
    );
  }
});
