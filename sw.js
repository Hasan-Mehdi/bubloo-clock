/* ============================================
   Bubloo Clock — Service Worker
   Cache-first for offline kiosk operation.
   Bump CACHE_NAME below to force a refresh after edits.
   ============================================ */

const CACHE_NAME = 'bubloo-v12';

const CORE_ASSETS = [
  './',
  'index.html',
  'manifest.json',
  'photos.json',
  'css/style.css',
  'fonts/fonts.css',
  'fonts/dm-serif-display-latin.woff2',
  'fonts/dm-serif-display-latin-ext.woff2',
  'fonts/nunito-latin.woff2',
  'fonts/nunito-latin-ext.woff2',
  'fonts/nunito-cyrillic.woff2',
  'fonts/nunito-cyrillic-ext.woff2',
  'fonts/nunito-vietnamese.woff2',
  'js/storage.js',
  'js/alarm.js',
  'js/clock.js',
  'js/schedule.js',
  'js/slideshow.js',
  'js/app.js',
  'icons/bubloo-192.png',
  'icons/bubloo-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(CORE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  // Only handle GET requests; let everything else fall through.
  if (event.request.method !== 'GET') return;

  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;
      return fetch(event.request).then(resp => {
        // Cache new same-origin responses for next time.
        if (resp && resp.status === 200 && resp.type === 'basic') {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
        }
        return resp;
      }).catch(() => cached);
    })
  );
});
