// Service worker: installable app, offline start, and never a stale bundle.
//
// Rules:
//  - anything belonging to Supabase (or any cross-origin request) is never
//    touched: the database and the auth API must always hit the network
//  - a page navigation is network-first, so a new deploy is picked up on the
//    next open; the cached shell is only a fallback for being offline
//  - built assets carry a content hash in their filename, so caching them by
//    URL can never mix two builds
const VERSION = 'hasr-shamel-v1';
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;
const SHELL_URL = './index.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL).then((cache) => cache.add(new Request(SHELL_URL, { cache: 'reload' }))).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

function isSupabase(url) {
  return /supabase\.(co|in)$/.test(url.hostname) || url.pathname.startsWith('/auth/v1') || url.pathname.startsWith('/rest/v1');
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (isSupabase(url)) return; // straight to the network, untouched

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(SHELL).then((cache) => cache.put(SHELL_URL, copy)).catch(() => {});
          return response;
        })
        .catch(() => caches.match(SHELL_URL).then((cached) => cached || Response.error())),
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // hashed build assets: serve from cache, refresh in the background
  event.respondWith(
    caches.open(ASSETS).then(async (cache) => {
      const cached = await cache.match(request);
      const network = fetch(request)
        .then((response) => {
          if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
          return response;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
