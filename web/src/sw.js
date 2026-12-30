// Service worker: keeps the whole game in the browser, so the installed app
// opens (and plays against robots) without a connection.
//
// The build (vite.config.js) fills in the list of files and a version made
// from their contents. Each version has its own cache, filled at once, so a
// page never mixes files of two versions. A new version waits until the page
// asks for it (src/pwa.js), never in the middle of a game.

const VERSION = '__VERSION__';
const FILES = __FILES__;
const PREFIX = 'teg-files-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (e) => {
  // past the browser's own cache: right after a deploy it may hold old files
  e.waitUntil(caches.open(CACHE).then((cache) =>
    cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))));
});

self.addEventListener('message', (e) => {
  if (e.data !== 'update') return;
  // another tab may be playing with the files of the old version
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => {
    if (tabs.length <= 1) return self.skipWaiting();
  }));
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  // What Chrome shows to install the app: the published one, or an old version
  // still in use would offer its own old icon and name
  if (/\/(manifest\.webmanifest|icons\/(?!logo)[^/]+)$/.test(new URL(request.url).pathname)) {
    e.respondWith(fetch(request.url, { cache: 'no-cache' })
      .then((r) => (r.ok ? r : Promise.reject(new Error(String(r.status)))))
      .catch(() => caches.open(CACHE).then((cache) => cache.match(request.url, { ignoreSearch: true })))
      .then((r) => r ?? Response.error()));
    return;
  }
  const key = request.mode === 'navigate' ? './' : request;
  e.respondWith(caches.open(CACHE)
    .then((cache) => cache.match(key, { ignoreSearch: true }))
    .then((hit) => hit ?? fetch(request)));
});
