// Service worker: lets the sign load without a connection once it has been opened online.
//
// Requests go to the network first, so a new version is used as soon as it is published; the
// copy kept here is only a fallback for when the network fails. Everything the page can ask
// for is fetched up front, including the parts it only loads on demand (the station chooser).

const CACHE = 'metro-sign-v2';

// Every file the page uses. tests/sign.test.mjs checks this list against the repository.
const FILES = [
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'icons/favicon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'src/favicon.js',
  'src/fonts/bold.js',
  'src/fonts/digits.js',
  'src/fonts/font.js',
  'src/fonts/name.js',
  'src/fonts/small.js',
  'src/framebuffer.js',
  'src/hours.js',
  'src/layout.js',
  'src/led-renderer.js',
  'src/line-colors.js',
  'src/live.js',
  'src/main.js',
  'src/picker.js',
  'src/screens.js',
  'src/service.js',
  'src/sim.js',
  'src/stations.js',
  'src/view.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  // Only this site's own files; never the live-arrivals API, which must not be answered from a copy.
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      // Offline: the kept copy, ignoring the address's ?settings so any launch finds the page.
      .catch(() => caches.match(request, { ignoreSearch: true }).then((kept) => kept ?? Response.error())),
  );
});
