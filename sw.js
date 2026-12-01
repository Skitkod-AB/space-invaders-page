// Star Siege service worker.
// GitHub Pages lets browsers keep every file for 10 minutes and doesn't allow
// changing that, so a fresh deploy could take a while to show up. This worker
// makes every page load ask the server whether index.html changed (a cheap
// check, the file is only downloaded again when it did). Scripts and styles get
// a new ?v=<commit> URL on each deploy, so they never come stale from the cache.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return; // everything else: normal browser caching
  event.respondWith(
    fetch(event.request.url, { cache: 'no-cache', credentials: 'same-origin' })
      .catch(() => fetch(event.request)),
  );
});
