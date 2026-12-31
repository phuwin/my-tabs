// Serves the app from cache, so it opens with no network. Fetches a fresh copy for the next start.
const CACHE = 'my-tab';
const FILES = ['./', 'index.html', 'style.css', 'print.css', 'app.js', 'music.js', 'sheet.js', 'manifest.webmanifest', 'icon.png',
  ...['latin', 'latin-ext', 'vietnamese'].map((name) => `fonts/nunito-sans-${name}.woff2`)];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request, { cache: 'no-cache' }).then(async (r) => {
      if (r.ok) await cache.put(e.request, r.clone());
      return r;
    });
    if (!cached) return fresh;
    e.waitUntil(fresh.catch(() => {}));
    return cached;
  })());
});
