// MotoScout offline support. The network always comes first, so the app and the bike list stay current.
// The saved copy is used only when you are offline or the connection has stalled.
const CACHE = 'motoscout-v8';
const FILES = ['./', './finder/', './finder/manifest.webmanifest', './finder/analyse.js', './finder/data/listings.json', './finder/data/market.json', './icons/motoscout.svg', './icons/motoscout-app.png', './icons/favicon-32.png'];
const STALLED = 6000; // ms before a saved copy is used instead

// one saved copy per file: only ?v= (the app version) counts, everything else after the ? is there to dodge old caches
const keyOf = url => { const u = new URL(url, location.href), v = u.searchParams.get('v'); u.hash = ''; u.search = v ? `?v=${v}` : ''; if (u.pathname.endsWith('/index.html')) u.pathname = u.pathname.slice(0, -10); return u.href; };
async function save(url, response) {
  const cache = await caches.open(CACHE), key = keyOf(url), path = new URL(key).pathname;
  await cache.put(key, response);
  for (const old of await cache.keys()) if (old.url !== key && new URL(old.url).pathname === path) await cache.delete(old);
}
async function saved(url, navigating) {
  const cache = await caches.open(CACHE);
  return await cache.match(keyOf(url)) || await cache.match(keyOf(url), { ignoreSearch: true }) || (navigating ? await cache.match(keyOf('./finder/')) : undefined);
}

self.addEventListener('install', e => e.waitUntil(
  Promise.all(FILES.map(f => fetch(f, { cache: 'no-cache' }).then(r => r.ok && save(f, r)).catch(() => {}))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(names => Promise.all(names.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), navigating = e.request.mode === 'navigate';
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.searchParams.has('check')) return; // version checks always go to the network
  const response = fetch(u.href, { cache: 'no-cache' });
  e.waitUntil(response.then(r => r.ok && !(r.redirected && navigating) ? save(u.href, r.clone()) : null).catch(() => {}));
  const network = response.then(r => r.redirected && navigating ? Response.redirect(r.url, 302) : r);
  const stalled = u.searchParams.has('update') ? new Promise(() => {}) : new Promise(done => setTimeout(done, STALLED)).then(() => saved(u.href, navigating)).then(copy => copy || network);
  e.respondWith(Promise.race([network, stalled]).catch(async err => { const copy = await saved(u.href, navigating); if (copy) return copy; throw err; }));
});
