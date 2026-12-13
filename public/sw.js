// Cache potongan film HLS (.ts / .m4s / .aac, dll) supaya seek, tonton ulang, dan refresh tidak mengunduh ulang.
// Permintaan Range (MP4 biasa), halaman, dan API tidak disentuh.
const CACHE = 'nobar-segments-v1';
const MAX_ENTRIES = 600;
const SEGMENT = /\.(ts|m4s|m4a|m4v|aac|cmfv|cmfa|mp3)(?:$|\?)/i;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('nobar-segments-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range') || !SEGMENT.test(request.url)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request);
    if (hit) return hit;
    const response = await fetch(request);
    if (response.status === 200 && (response.type === 'basic' || response.type === 'cors')) {
      cache.put(request, response.clone()).then(() => trim(cache)).catch(() => {});
    }
    return response;
  })());
});
