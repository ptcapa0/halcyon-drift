const RELEASE_TOKEN = '__HALCYON_RELEASE__';
const RELEASE = typeof RELEASE_TOKEN === 'object' ? RELEASE_TOKEN : null;
const CACHE_NAME = RELEASE ? `halcyon-drift-${RELEASE.releaseId.slice(0, 12)}` : 'halcyon-drift-dev';

self.addEventListener('install', (event) => {
  if (!RELEASE || !Array.isArray(RELEASE.resources)) {
    self.skipWaiting();
    return;
  }
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const urls = RELEASE.resources
      .map((item) => new URL(item.path, self.registration.scope).href);
    const rootUrl = new URL('./', self.registration.scope).href;
    if (!urls.includes(rootUrl)) urls.push(rootUrl);
    await Promise.allSettled(
      urls.map((url) => cache.add(new Request(url, { cache: 'reload' })))
    );
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith('halcyon-drift-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        if (fresh && fresh.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put(request, fresh.clone()).catch(() => {});
        }
        return fresh;
      } catch {
        const cached = await caches.match(request) || await caches.match(new URL('./index.html', self.registration.scope).href);
        return cached || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response && response.ok && RELEASE) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  })());
});
