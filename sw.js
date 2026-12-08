'use strict';

// The registration URL identifies the Pages deployment. Keep downloaded audio across app releases.
const release = new URL(self.location.href).searchParams.get('release');
const SHELL_CACHE = `words-shell-${release || 'v2'}`;
const MEDIA_CACHE = 'words-media-v1';
const SHELL = [
  './', './index.html', './styles.css', './tailwind.css', './manifest.webmanifest', './curriculum.json?v=3.1.0',
  './audio/manifest.json',
  './js/main.js?v=3.1.1', './js/themeManager.js', './js/effectsManager.js', './js/soundManager.js', './js/dataManager.js',
  './js/stateManager.js', './js/audioManager.js', './js/uiManager.js', './js/teacherDashboard.js',
  './js/gameEngine.js', './js/questionRenderer.js', './js/textUtils.js', './js/soundOut.js', './js/dialogs.js',
  './js/router.js',
  './icons/icon-192.png',
  './img/units/u2_digraphs.svg',
  './img/units/u4_endings.svg', './img/units/u5_silent_e.svg', './img/units/u6_teams.svg',
  './img/units/u8_more_vowels.svg', './img/units/u9_longer.svg'
];
const shellURLs = new Set(SHELL.map(path => new URL(path, self.registration.scope).href));
const releasePath = new URL('release.txt', self.registration.scope).pathname;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // A browser can also recheck an old worker URL on its own. Keep its live cache intact
    // until the page registers the new deployment's URL.
    if (release && self.registration.active?.scriptURL === self.location.href) {
      throw new Error('This release is already installed');
    }
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all([...shellURLs].map(async key => {
      const url = new URL(key);
      if (release) url.searchParams.set('release', release);
      const response = await fetch(url, { cache: 'reload' });
      if (!response.ok) throw new Error(`Could not install ${url.pathname}`);
      await cache.put(key, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('words-shell-') && k !== SHELL_CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    // The release probe must reach the server, even while the old course is in use.
    if (url.pathname === releasePath) return;
    const key = request.mode === 'navigate' ? url.origin + url.pathname : url.href;
    if (release && shellURLs.has(key)) {
      event.respondWith(caches.match(key, { cacheName: SHELL_CACHE }).then(hit => hit || networkFirst(event, SHELL_CACHE)));
      return;
    }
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
