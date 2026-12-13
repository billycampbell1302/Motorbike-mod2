// Runs on GitHub Actions: works out every junction, route line and speed limit once
// and saves them to data/routes.json, so the phone never has to call the map servers.
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('routes.js', 'utf8'), ctx);
const ROUTES = ctx.ROUTES;

const BB = '51.98,1.05,52.11,1.33';
const OVER = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const OSRM = 'https://router.project-osrm.org/route/v1/driving/';
const UA = { 'User-Agent': 'Motorbike-mod2 route builder (github.com/billycampbell1302/Motorbike-mod2)' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R2 = Math.PI / 180;
const dist = (a, b) => { const x = (b[1] - a[1]) * R2 * Math.cos((a[0] + b[0]) / 2 * R2), y = (b[0] - a[0]) * R2; return Math.hypot(x, y) * 6371000; };
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const r5 = x => Math.round(x * 1e5) / 1e5;
const isRef = n => /^[AM]\d+$/.test(n);

async function overpass(q) {
  for (let t = 0; t < 3; t++) for (const u of OVER) {
    try {
      const r = await fetch(u, { method: 'POST', headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
      const txt = await r.text();
      if (r.ok) { try { return JSON.parse(txt); } catch { console.log('non-JSON from', u); } }
      else console.log(u, r.status);
    } catch (e) { console.log(u, e.message); }
    await sleep(3000);
  }
  throw new Error('Overpass failed');
}

// 1. every named road in the area, in one request, then match the route list's names (fuzzy – spellings differ)
const names = new Set();
for (const J of Object.values(ROUTES)) for (const p of J) for (const n of p) names.add(n);
console.log('Fetching all roads in the area…');
const roads = await overpass('[out:json][timeout:180];way["highway"]["highway"!~"footway|path|cycleway|steps|service|track|bridleway|pedestrian"](' + BB + ');out geom tags;');
const raw = {};
for (const e of roads.elements) {
  if (!e.geometry) continue; const t = e.tags || {}; const g = e.geometry.map(x => [x.lat, x.lon]);
  const keys = new Set([t.name, ...(t.ref || '').split(';')].filter(Boolean));
  for (const k of keys) (raw[k] = raw[k] || []).push(g);
}
const norm = x => x.toLowerCase().replace(/\bst\b\.?/g, 'saint').replace(/['’.]/g, '').replace(/\s+/g, ' ').trim();
function lev(a, b) { const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]); for (let j = 1; j <= n; j++) d[0][j] = j; for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[m][n]; }
const rawKeys = Object.keys(raw), rawNorm = rawKeys.map(norm);
const byRoad = {}, renamed = {};
for (const n of names) {
  if (raw[n]) { byRoad[n] = raw[n]; continue; }
  const nn = norm(n.replace(/ Street$/, ' Street')); let best = -1, bd = 3;
  rawNorm.forEach((r, i) => { if (r === nn) { best = i; bd = -1; } else if (bd >= 0 && Math.abs(r.length - nn.length) <= 2 && r[0] === nn[0]) { const d = lev(r, nn); if (d < bd) { bd = d; best = i; } } });
  if (best >= 0) { byRoad[n] = raw[rawKeys[best]]; renamed[n] = rawKeys[best]; }
}
console.log('Name fixes:', JSON.stringify(renamed));
console.log('Not on the map:', [...names].filter(n => !byRoad[n]).join(', '));

// all places where road A meets road B (clustered), so roads that cross twice are handled
function meetings(a, b) {
  const A = (byRoad[a] || []).flat(), B = (byRoad[b] || []).flat(), hits = [];
  for (const p of A) for (const r of B) { const m = dist(p, r); if (m < 30) hits.push({ ll: lerp(p, r, .5), m }); }
  hits.sort((x, y) => x.m - y.m);
  const out = [];
  for (const h of hits) if (!out.some(o => dist(o, h.ll) < 120)) out.push(h.ll);
  if (!out.length) { // fallback: nearest approach within 250 m
    let best = 1e9, ll = null; for (const p of A) for (const r of B) { const m = dist(p, r); if (m < best) { best = m; ll = lerp(p, r, .5); } }
    if (best <= 250) out.push(ll);
  }
  return out;
}
function mid(a) { const L = (byRoad[a] || []).flat(); return L.length ? L[Math.floor(L.length / 2)] : null; }

// the test centre itself (DVSA building / car park on Wentworth Road)
let START = mid('Wentworth Road');
try {
  const tc = await overpass('[out:json][timeout:60];nwr["name"~"driving test|DVSA|Driver and Vehicle Standards",i](' + BB + ');out center tags;');
  const hits = tc.elements.map(e => ({ ll: e.center ? [e.center.lat, e.center.lon] : [e.lat, e.lon], name: e.tags && e.tags.name, type: e.type, tags: e.tags }));
  console.log('Test centre candidates:', JSON.stringify(hits));
  const w = START;
  const best = hits.filter(h => h.ll[0] && dist(h.ll, w) < 1500).sort((a, b) => dist(a.ll, w) - dist(b.ll, w))[0];
  if (best) START = best.ll;
  // nearest car park / service road to the centre = where you start
  const cp = await overpass('[out:json][timeout:60];(way["amenity"="parking"](around:120,' + START[0] + ',' + START[1] + ');way["highway"="service"](around:80,' + START[0] + ',' + START[1] + '););out center tags;');
  const c = cp.elements.filter(e => e.center).map(e => ({ ll: [e.center.lat, e.center.lon], t: e.tags })).sort((a, b) => dist(a.ll, START) - dist(b.ll, START))[0];
  console.log('Test centre:', JSON.stringify(best), 'car park:', JSON.stringify(c));
  if (c) START = c.ll;
} catch (e) { console.log('test centre lookup failed', e.message); }
console.log('START', START);
const result = { built: new Date().toISOString(), start: START, routes: {} };
const allLimitsBox = [90, 180, -90, -180];

for (const [key, J] of Object.entries(ROUTES)) {
  const ok = [], miss = [];
  let prev = START;
  for (let i = 0; i < J.length; i++) {
    const p = J[i]; let ll = null;
    if (p.length === 1) ll = p[0] === 'Wentworth Road' ? START : mid(p[0]);
    else {
      const c = meetings(p[0], p[1]);
      if (c.length) { // the meeting point nearest to where we just were, but not the same spot
        const far = c.filter(x => !prev || dist(x, prev) > 60);
        const pool = far.length ? far : c;
        ll = prev ? pool.reduce((m, x) => dist(x, prev) < dist(m, prev) ? x : m) : pool[0];
      }
    }
    if (ll) { ok.push(ll); prev = ll; } else miss.push(p.join(' & '));
  }
  // drop consecutive duplicates
  const pts = ok.filter((x, i) => !i || dist(x, ok[i - 1]) > 15);
  let route = null;
  for (let t = 0; t < 4 && !route; t++) {
    try {
      const url = OSRM + pts.map(c => c[1].toFixed(6) + ',' + c[0].toFixed(6)).join(';') + '?overview=full&geometries=geojson&steps=true&continue_straight=true';
      const r = await fetch(url, { headers: UA });
      if (r.ok) { const d = await r.json(); if (d.routes && d.routes[0]) route = d.routes[0]; else { console.log(key, d.code); break; } }
      else console.log(key, 'OSRM', r.status);
    } catch (e) { console.log(key, e.message); }
    if (!route) await sleep(3000);
  }
  await sleep(1200);
  if (!route) { console.log('NO ROUTE', key); continue; }
  const geo = route.geometry.coordinates.map(c => [r5(c[1]), r5(c[0])]);
  for (const g of geo) { allLimitsBox[0] = Math.min(allLimitsBox[0], g[0]); allLimitsBox[1] = Math.min(allLimitsBox[1], g[1]); allLimitsBox[2] = Math.max(allLimitsBox[2], g[0]); allLimitsBox[3] = Math.max(allLimitsBox[3], g[1]); }
  result.routes[key] = {
    distance: Math.round(route.distance), geo, miss,
    legs: route.legs.map(l => ({ steps: l.steps.map(s => ({ distance: Math.round(s.distance * 10) / 10, name: s.name || '', ref: s.ref || '', maneuver: { type: s.maneuver.type, modifier: s.maneuver.modifier || '', exit: s.maneuver.exit || null, location: [r5(s.maneuver.location[0]), r5(s.maneuver.location[1])] } })) }))
  };
  console.log('ok', key, (route.distance / 1609).toFixed(1) + ' mi', miss.length ? 'missed: ' + miss.join(', ') : '');
}

// 2. speed limits for the whole area in one request, kept only where a route passes
const bb = [allLimitsBox[0] - .003, allLimitsBox[1] - .003, allLimitsBox[2] + .003, allLimitsBox[3] + .003].map(x => x.toFixed(5)).join(',');
console.log('Fetching speed limits…');
const lim = await overpass('[out:json][timeout:180];way["highway"]["maxspeed"](' + bb + ');out geom tags;');
const grid = new Set(); const cell = ll => Math.round(ll[0] / .0008) + ':' + Math.round(ll[1] / .0012);
for (const r of Object.values(result.routes)) for (const g of r.geo) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) grid.add((Math.round(g[0] / .0008) + dy) + ':' + (Math.round(g[1] / .0012) + dx));
const segs = [];
for (const w of lim.elements) {
  if (!w.geometry) continue; const g = w.geometry.map(x => [r5(x.lat), r5(x.lon)]);
  for (let i = 1; i < g.length; i++) if (grid.has(cell(g[i])) || grid.has(cell(g[i - 1]))) segs.push([g[i - 1][0], g[i - 1][1], g[i][0], g[i][1], w.tags.maxspeed, w.tags.name || '']);
}
result.limits = segs;
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/routes.json', JSON.stringify(result));
console.log('Saved', Object.keys(result.routes).length, 'routes,', segs.length, 'speed-limit segments');
