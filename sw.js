'use strict';

// Offline support, so a lesson keeps working on patchy mobile data.
// - The app (HTML, CSS, JS, the course) comes from the network first, so updates show at once, and from the
//   cache when offline. It always asks the server (no-cache), so the browser's own cache cannot hold back an update.
// - Audio clips and font files come from the cache first: a clip's address changes when the clip does (?v=<hash>).
//   Opening a unit downloads its clips in the background (js/audioManager.js, prefetch).
// Bump VERSION to drop the old caches. Keep SHELL in step with the files the page loads.
const VERSION = 'v1';
const SHELL_CACHE = `words-shell-${VERSION}`;
const MEDIA_CACHE = `words-media-${VERSION}`;
const SHELL = [
  './', './index.html', './styles.css', './tailwind.css', './manifest.webmanifest', './curriculum.json?v=3.1.0',
  './audio/manifest.json',
  './js/main.js', './js/themeManager.js', './js/effectsManager.js', './js/soundManager.js', './js/dataManager.js',
  './js/stateManager.js', './js/audioManager.js', './js/uiManager.js', './js/teacherDashboard.js',
  './js/gameEngine.js', './js/questionRenderer.js', './js/textUtils.js', './js/soundOut.js', './js/dialogs.js',
  './js/router.js',
  './icons/icon-192.png',
  './img/units/u2_digraphs.svg',
  './img/units/u4_endings.svg', './img/units/u5_silent_e.svg', './img/units/u6_teams.svg',
  './img/units/u8_more_vowels.svg', './img/units/u9_longer.svg'
];

self.addEventListener('install', event => {
  // One missing file must not stop the rest from being kept.
  event.waitUntil(caches.open(SHELL_CACHE).then(cache => Promise.all(SHELL.map(url => cache.add(url).catch(() => {})))));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('words-') && k !== SHELL_CACHE && k !== MEDIA_CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    const isClip = url.pathname.includes('/audio/') && url.pathname.endsWith('.mp3');
    event.respondWith(isClip ? cacheFirst(event, MEDIA_CACHE) : networkFirst(event, SHELL_CACHE));
  } else if (url.hostname === 'fonts.gstatic.com') {
    event.respondWith(cacheFirst(event, MEDIA_CACHE));
  } else if (url.hostname === 'fonts.googleapis.com') {
    event.respondWith(networkFirst(event, MEDIA_CACHE));
  }
});

// Keep the worker alive until the response is stored, even if the learner leaves the page.
function remember(event, cache, response) {
  if (response.ok) event.waitUntil(cache.put(event.request, response.clone()).catch(() => {}));
}

async function cacheFirst(event, cacheName) {
  const request = event.request;
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  remember(event, cache, response);
  return response;
}

async function networkFirst(event, cacheName) {
  const request = event.request;
  const cache = await caches.open(cacheName);
  let response;
  try {
    // An unchanged file costs only a short "not modified" answer.
    response = await fetch(request, { cache: 'no-cache' });
    remember(event, cache, response);
    if (response.status < 500 && response.status !== 408 && response.status !== 429) return response;
  } catch {
    // A dropped connection and a temporary server error can both use the offline copy.
  }
  const versionedCourse = new URL(request.url).pathname.endsWith('/curriculum.json');
  return await cache.match(request) || (!versionedCourse && await cache.match(request, { ignoreSearch: true }))
    || (request.mode === 'navigate' && await cache.match('./index.html'))
    || response || Response.error();
}
