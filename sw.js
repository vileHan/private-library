// Service Worker: hält die App-Dateien für die Offline-Nutzung bereit.
// Strategie „Netz zuerst“: Online gibt es immer die neueste Version, offline die gespeicherte.
const CACHE = 'bibliothek-v104';
const SHELL = [
  './',
  'index.html',
  'css/style.css',
  'js/app.js',
  'js/card.js',
  'js/library.js',
  'js/shelves.js',
  'js/random.js',
  'js/nav.js',
  'js/account.js',
  'js/account-name.js',
  'js/account-ui.js',
  'js/sync.js',
  'js/usage.js',
  'js/libname.js',
  'js/install.js',
  'js/theme.js',
  'js/gift.js',
  'js/series.js',
  'js/stats.js',
  'js/util.js',
  'js/catalog.js',
  'js/genres.js',
  'js/classify.js',
  'js/titles.js',
  'js/scan.js',
  'js/settings.js',
  'js/config.js',
  'js/dnb.js',
  'js/isbn.js',
  'js/store.js',
  'js/works.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Nur eigene Dateien behandeln; DNB- und Cover-Anfragen laufen direkt ins Netz.
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    // cache: 'no-cache' = beim Server nachfragen, ob es eine neue Version gibt. Ohne das nimmt der Browser
    // bis zu 10 Minuten lang seine Zwischenkopie (GitHub Pages erlaubt max-age=600) – neue Versionen kämen verspätet.
    // Neue Request statt event.request, weil sich Seitenaufrufe (mode „navigate“) nicht umkonfigurieren lassen.
    fetch(event.request.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true })
        .then((hit) => hit || caches.match('index.html'))),
  );
});
