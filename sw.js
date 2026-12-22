/**
 * Versioned files (anything with ?v=, including the song list) are served from
 * cache as soon as they have been loaded once. The ?v= value changes on deploy,
 * so a new version is a new URL and is fetched again.
 *
 * Pages wait briefly for the network, then fall back to the last cached copy
 * so a slow connection does not leave the loading spinner up for several seconds.
 *
 * After each deploy that changes HTML/CSS/JS, bump CACHE_NAME and the ?v= on
 * asset URLs in index.html so clients drop old cached copies quickly.
 */
const CACHE_NAME = 'karaoke-songbook-v31';

const urlsToCache = [
  './',
  './index.html',
  './host.html',
  './format.html',
  './format/index.html',
  './styles.css?v=31',
  './theme.js?v=26',
  './app-logic.js?v=26',
  './baskets.js?v=14',
  './dialogs.js?v=14',
  './host.js?v=24',
  './host-config.js?v=27',
  './firebase-config.js?v=14',
  './site.webmanifest',
  './manifest.json',
  './icons/icon-192x192.png',
  './icons/icon-512x512.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(urlsToCache).catch(() => {
        /* Precache is best-effort; fetch handler still works online */
      })
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) =>
      Promise.all(
        cacheNames.map((name) => {
          if (name !== CACHE_NAME) return caches.delete(name);
        })
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) {
    /* CDNs, fonts: browser default caching */
    return;
  }

  if (url.searchParams.has('v')) {
    event.respondWith(cacheFirst(event.request));
    return;
  }

  event.respondWith(networkFirstWithTimeout(event.request, 1000));
});

function storeIfCacheable(request, response) {
  if (!response || !response.ok || response.type !== 'basic') return response;
  const copy = response.clone();
  caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
  return response;
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  return storeIfCacheable(request, response);
}

async function networkFirstWithTimeout(request, timeoutMs) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => storeIfCacheable(request, response))
    .catch(() => null);

  if (!cached) {
    const response = await network;
    if (response) return response;
    return new Response('', { status: 503, statusText: 'Offline' });
  }

  const timeout = new Promise((resolve) => {
    setTimeout(() => resolve(null), timeoutMs);
  });
  const raced = await Promise.race([network, timeout]);
  return raced || cached;
}
