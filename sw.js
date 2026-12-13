// Mod 2 Ride service worker: app files fresh from the network when there's signal,
// cached copies when there isn't. Voice clips and map tiles are cached as you use them.
const V='mod2-v21';
const SHELL=['./','index.html','routes.js','data/routes.json','manifest.webmanifest','icons/icon-192.png','icons/apple-touch-icon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);if(e.request.method!=='GET')return;
  const same=u.origin===location.origin;
  const tile=/tile\.openstreetmap\.org|unpkg\.com|fonts\.(googleapis|gstatic)\.com/.test(u.host);
  if((same&&/\/audio\//.test(u.pathname))||tile){ // cache first
    e.respondWith(caches.open(V).then(async c=>{const hit=await c.match(e.request,{ignoreSearch:/\/audio\//.test(u.pathname)});if(hit)return hit;const r=await fetch(e.request);if(r.ok||r.type==='opaque')c.put(e.request,r.clone());return r}));return;
  }
  if(same){ // network first, fall back to cache
    e.respondWith(fetch(e.request).then(r=>{if(r.ok){const cp=r.clone();caches.open(V).then(c=>c.put(e.request,cp))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true})));
  }
});
