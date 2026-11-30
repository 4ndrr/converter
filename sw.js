// Service worker for the converter. Two jobs:
// 1. Cross-origin isolation: adds COOP/COEP headers to same-origin responses, so SharedArrayBuffer
//    (multi-threaded ffmpeg) works on hosts that can't send these headers themselves (GitHub Pages).
// 2. Offline use: network first; every same-origin file that loaded once is kept, so the app — and any
//    engine you've used (video, OCR, archives, …) — still opens without internet.
const CACHE = 'converter-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

function withIsolation(res) {
  if (res.status === 0) return res; // opaque responses can't be changed
  const headers = new Headers(res.headers);
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // cross-origin (GitHub API, OCR language data): untouched
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.status === 200 && !req.headers.has('range')) {
        const copy = res.clone();
        e.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}));
      }
      return withIsolation(res);
    } catch (err) {
      // Offline: serve from the cache. Navigations fall back to the app page itself.
      const cached = await caches.match(req, { ignoreSearch: true })
        ?? (req.mode === 'navigate' ? await caches.match(new URL('./', self.location).href) : undefined);
      if (cached) return withIsolation(cached);
      throw err;
    }
  })());
});
