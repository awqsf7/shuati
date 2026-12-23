const CACHE_NAME = 'quizspark-web-v2.2.0';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './js/icons.js',
  './js/sound.js',
  './js/sample-bank.js',
  './js/storage.js',
  './js/parser.js',
  './js/zip.js',
  './js/ai.js',
  './js/confetti.js',
  './js/state.js',
  './js/app.js',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/apple-touch-icon.png',
  './assets/support_author_qr.jpg',
  './banks/manifest.json',
  './banks/epidemiology/questions.json',
  './banks/pathology-past-exams/questions.json',
  './banks/pathology-lxy/questions.json',
  './banks/pathology-dxy/questions.json',
  './banks/pathophysiology-fhq/questions.json',
  './banks/microbiology/questions.json',
  './banks/parasitology/questions.json',
  './banks/hygiene/questions.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Only cache same-origin requests; let external AI API calls go straight to network
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => {
          if (req.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return new Response('', { status: 504, statusText: 'Offline' });
        });
    })
  );
});
