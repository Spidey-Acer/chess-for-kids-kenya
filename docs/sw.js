const prefix = 'kenya-chess-' + self.registration.scope + '-';
const name = prefix + '9eb84ebba1678306';
const assets = ['./index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(name);
    await cache.addAll(assets.map(path => new Request(path, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== name) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  const root = new URL('./', self.registration.scope);
  const index = new URL('index.html', root);
  if (event.request.mode === 'navigate' && (url.pathname === root.pathname || url.pathname === index.pathname)) {
    event.respondWith(caches.open(name).then(cache => cache.match(index)).then(hit => hit || fetch(event.request)));
  } else if (assets.slice(1).some(path => new URL(path, root).href === url.href)) {
    event.respondWith(caches.open(name).then(cache => cache.match(event.request)).then(hit => hit || fetch(event.request)));
  }
});
