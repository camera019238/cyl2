const CACHE_NAME = 'cifras-letras-cf-v3';
const ASSETS = [
  "./",
  "./index.html",
  "./assets/app.js",
  "./assets/app.css",
  "./assets/workbox-window.prod.es5-CzJxx9q2.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./pwa-192x192.png",
  "./pwa-512x512.png"
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then((c) => c.addAll(ASSETS))
      .catch(() => {})
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        );
      })
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    caches.match(e.request).then((cached) => cached || fetch(e.request))
  );
});
```[cite: 25]

*(Nota: Asegúrate de guardarlo en tu servidor con el nombre exacto que espera tu `index.html`, probablemente `sw.js` si el `_2` se añadió al descargarlo).*
