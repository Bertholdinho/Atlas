/* Atlas v6 — stale-while-revalidate: abre rápido offline e atualiza em segundo plano. */
const CACHE_NAME = 'atlas-v7';
const ASSETS = [
  './', './index.html', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png',
  './css/tokens.css?v=ios9', './css/surfaces.css?v=ios9', './css/layout.css?v=ios6',
  './css/components.css?v=ios6', './css/settings.css?v=ios8', './css/access.css?v=1', './css/polish.css?v=7',
  './js/db/indexeddb.js', './js/db/seed.js', './js/core/theme.js', './js/core/onboarding.js',
  './js/core/router.js', './js/ui/charts.js', './js/modules/exercises.js', './js/modules/workouts.js',
  './js/modules/session.js', './js/modules/history.js', './js/modules/body.js', './js/modules/nutrition.js',
  './js/modules/hydration.js', './js/modules/analytics.js', './js/ui/dashboard.js',
  './js/modules/backup.js', './js/modules/notifications.js', './js/modules/settings.js',
  './js/core/app.js?v=7'
];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then(async (cache) => {
    // addAll é atômico: um 404 derrubaria tudo. Cacheia item a item.
    await Promise.allSettled(ASSETS.map((url) => cache.add(url)));
  }));
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(event.request, { ignoreSearch: false });
    const network = fetch(event.request).then((response) => {
      if (response && response.ok) cache.put(event.request, response.clone());
      return response;
    }).catch(() => null);
    if (cached) { event.waitUntil(network); return cached; }
    const fresh = await network;
    if (fresh) return fresh;
    // Offline e sem cache: só navegação cai para o shell (nunca HTML no lugar de JS/CSS).
    if (event.request.mode === 'navigate') return cache.match('./index.html');
    return new Response('', { status: 504, statusText: 'Offline' });
  })());
});
