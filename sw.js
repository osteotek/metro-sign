// Service worker: lets the sign load without a connection once it has been opened online.
//
// Requests go to the network first, so a new version is used as soon as it is published; the
// copy kept here is only a fallback for when the network fails. Everything the page can ask
// for is fetched up front, including the parts it only loads on demand (the station chooser).

const CACHE = 'metro-sign-v6';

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
  'src/core/analog-clock.js',
  'src/core/arrival-sim.js',
  'src/core/base64.js',
  'src/core/clock.js',
  'src/core/color.js',
  'src/core/font.js',
  'src/core/framebuffer.js',
  'src/core/layout.js',
  'src/core/led-renderer.js',
  'src/core/options.js',
  'src/core/picture.js',
  'src/core/timetable.js',
  'src/core/utf8.js',
  'src/favicon.js',
  'src/main.js',
  'src/picker.js',
  'src/signs/berlin-ubahn/feed.js',
  'src/signs/berlin-ubahn/fonts/text.js',
  'src/signs/berlin-ubahn/index.js',
  'src/signs/berlin-ubahn/labels.js',
  'src/signs/berlin-ubahn/live.js',
  'src/signs/berlin-ubahn/names.js',
  'src/signs/berlin-ubahn/schedule.js',
  'src/signs/berlin-ubahn/screens.js',
  'src/signs/berlin-ubahn/sim.js',
  'src/signs/berlin-ubahn/stations.js',
  'src/signs/index.js',
  'src/signs/london-tube/feed.js',
  'src/signs/london-tube/fonts/text.js',
  'src/signs/london-tube/index.js',
  'src/signs/london-tube/live.js',
  'src/signs/london-tube/names.js',
  'src/signs/london-tube/schedule.js',
  'src/signs/london-tube/screens.js',
  'src/signs/london-tube/sim.js',
  'src/signs/london-tube/stations.js',
  'src/signs/moscow-bkl/badge.js',
  'src/signs/moscow-bkl/fonts/bold.js',
  'src/signs/moscow-bkl/fonts/digits.js',
  'src/signs/moscow-bkl/fonts/name.js',
  'src/signs/moscow-bkl/fonts/small.js',
  'src/signs/moscow-bkl/hours.js',
  'src/signs/moscow-bkl/index.js',
  'src/signs/moscow-bkl/line-colors.js',
  'src/signs/moscow-bkl/live.js',
  'src/signs/moscow-bkl/screens.js',
  'src/signs/moscow-bkl/service.js',
  'src/signs/moscow-bkl/sim.js',
  'src/signs/moscow-bkl/stations.js',
  'src/signs/moscow-bkl/view.js',
  'src/signs/nyc-irt/feed.js',
  'src/signs/nyc-irt/fonts/text.js',
  'src/signs/nyc-irt/index.js',
  'src/signs/nyc-irt/live.js',
  'src/signs/nyc-irt/schedule.js',
  'src/signs/nyc-irt/screens.js',
  'src/signs/nyc-irt/sim.js',
  'src/signs/nyc-irt/stations.js',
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
