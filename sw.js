const PREFIX = `recall-studio-shell-${encodeURIComponent(self.registration.scope)}-`;
const CACHE = `${PREFIX}v4`;
const SHELL = ['./', './index.html', './style.css', './app.mjs', './core.mjs', './storage.mjs', './offline.mjs', './icon.svg', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-180.png', './icons/maskable-512.png'];
self.addEventListener('install', event => { event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL))); });
self.addEventListener('activate', event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  if (event.request.mode === 'navigate') {
    const scope = new URL(self.registration.scope);
    if (url.pathname !== scope.pathname && url.pathname !== new URL('./index.html', scope).pathname) return;
    // Keep HTML and modules from one complete shell version until activation.
    event.respondWith(caches.open(CACHE).then(cache => cache.match('./index.html')).then(cached => cached || fetch(event.request)));
    return;
  }
  const allowed = SHELL.map(path => new URL(path, self.registration.scope).href);
  if (allowed.includes(url.href)) event.respondWith(caches.open(CACHE).then(cache => cache.match(event.request)).then(cached => cached || fetch(event.request)));
});
