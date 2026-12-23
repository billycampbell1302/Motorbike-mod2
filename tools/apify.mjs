// Apify sweep: runs ready-made scrapers for AutoTrader, Gumtree and Facebook Marketplace,
// turns their results into Bike Finder listings. Needs the APIFY_TOKEN secret.
// Which scrapers run, and their search inputs, live in finder/config.json -> "apify" (swap one there if it breaks).
import { createHash } from 'node:crypto';
import { identifyListing, isBikeAdvert, tidyText, fromMotApi, miles } from '../finder/analyse.js';

const API = 'https://api.apify.com/v2';
const hash = s => createHash('sha1').update(String(s)).digest('hex').slice(0, 12);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = (o, path) => path.split('.').reduce((a, p) => (a == null ? a : a[p]), o);
const pick = (o, keys) => { for (const k of keys) { const v = get(o, k); if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) return v; } return null; };
const toNum = v => { if (v == null) return null; if (typeof v === 'number') return v; const m = String(v).replace(/,/g, '').match(/\d+(\.\d+)?/); return m ? Math.round(+m[0]) : null; };
const fnum = v => { const n = parseFloat(v); return isFinite(n) ? n : null; };
const imgUrl = v => typeof v === 'string' ? v : v?.url || v?.src || v?.href || null;

// Fill {budget} / {keywords} placeholders in the configured inputs
function fill(v, ctx) {
  if (typeof v === 'string') { const m = v.match(/^\{(\w+)\}$/); if (m && m[1] in ctx) return ctx[m[1]]; return v.replace(/\{(\w+)\}/g, (x, k) => k in ctx ? String(ctx[k]) : x); }
  if (Array.isArray(v)) return v.map(x => fill(x, ctx));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, ctx)]));
  return v;
}

async function call(path, token, opts = {}) {
  const r = await fetch(API + path, { ...opts, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  const t = await r.text();
  if (!r.ok) { let m = t; try { const j = JSON.parse(t); m = `${j.error?.type}: ${j.error?.message}`; } catch {} throw new Error(`${r.status} ${m.slice(0, 600)}`); }
  return t ? JSON.parse(t) : null;
}

async function runActor(src, input, token) {
  // limits come from each scraper's own input (maxResults / maxItems / maxListings);
  // a run-level cap made pay-per-event scrapers stop before saving anything
  const qs = new URLSearchParams();
  if (src.maxChargeUsd) qs.set('maxTotalChargeUsd', String(src.maxChargeUsd));
  const run = (await call(`/acts/${src.actor.replace('/', '~')}/runs${qs.toString() ? "?" + qs : ""}`, token, { method: 'POST', body: JSON.stringify(input) })).data;
  const t0 = Date.now();
  let st = run;
  while (!['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'].includes(st.status)) {
    if (Date.now() - t0 > 14 * 60e3) { await call(`/actor-runs/${run.id}/abort`, token, { method: 'POST' }).catch(() => {}); throw new Error('took too long – aborted'); }
    await sleep(10e3);
    st = (await call(`/actor-runs/${run.id}`, token)).data;
  }
  if (st.status !== 'SUCCEEDED') {
    const r = await fetch(`${API}/actor-runs/${run.id}/log`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
    const log = r && r.ok ? await r.text() : '';
    console.log(`[${src.name}] run ${st.status} – end of its log:\n` + log.split('\n').slice(-25).join('\n'));
  }
  // even a failed/aborted run may have saved some results (e.g. hit the spending cap) – keep them
  const items = await call(`/datasets/${st.defaultDatasetId}/items?clean=1&limit=${src.maxItems || 80}`, token).catch(() => []);
  return { items: items || [], status: st.status, message: st.statusMessage || st.errorMessage || null, cost: st.usageTotalUsd ?? st.chargedEventCounts ?? null };
}

// Turn any scraper's record into a Bike Finder listing (field names differ between scrapers)
export function normalise(r, src) {
  const urlRaw = String(pick(r, ['url', 'link', 'listingUrl', 'portalUrl', 'adUrl', 'autotraderWebsiteLink', 'item.autotraderWebsiteLink']) || '');
  // some scrapers only return the link – the advert title is in the Gumtree URL slug
  const slug = (urlRaw.match(/\/p\/[^/]+\/([^/?#]+)\/\d+/) || [])[1];
  const title = String(pick(r, ['title', 'name', 'heading', 'vehicle.title', 'subTitle', 'subtitle']) || (slug ? slug.replace(/[-.]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : '')).trim();
  const attrs = Array.isArray(r.attributes) ? r.attributes : [];
  const attr = re => { const a = attrs.find(x => re.test(String(x?.key || x?.name || ''))); return a ? a.value : null; };
  const descRaw = pick(r, ['description', 'subTitle', 'summary']);
  const desc = (typeof descRaw === 'string' ? descRaw : '') + (attrs.length ? ' ' + attrs.map(a => `${a?.name || a?.key}: ${a?.value}${a?.unit ? ' ' + a.unit : ''}`).join(', ') : '');
  const url = pick(r, ['url', 'link', 'listingUrl', 'portalUrl', 'adUrl', 'autotraderWebsiteLink', 'item.autotraderWebsiteLink']);
  if (!title || !url) return null;
  const imgsRaw = pick(r, ['images', 'galleryUrls', 'imageUrls', 'photos', 'galleryImages', 'media.galleryUrls']) || [];
  const images = (Array.isArray(imgsRaw) ? imgsRaw : [imgsRaw]).map(imgUrl).filter(Boolean);
  const one = imgUrl(pick(r, ['imageUrl', 'primaryImageUrl', 'image', 'thumbnail', 'mainImage', 'generationImageUri']));
  if (one && !images.includes(one)) images.unshift(one);
  // facts the marketplace states itself; everything else is read from the advert text by enrich()
  const y = toNum(pick(r, ['year', 'registrationYear', 'manufactureYear', 'vehicle.year']) ?? attr(/registration_year|^year/i));
  const mi = toNum(pick(r, ['mileage.value', 'odometer.value', 'mileage', 'odometer', 'vehicle.mileage', 'specs.mileage']) ?? attr(/^mileage$/i) ?? attr(/^(?!.*estimat).*mileage/i));
  const given = { ...(y >= 1980 && y <= 2030 ? { year: y } : {}), ...(mi >= 100 ? { mileage: mi } : {}) };
  const sellerRaw = String(pick(r, ['sellerType', 'seller_type', 'seller.type', 'seller.sellerType', 'dealer.type', 'dealer.name']) || '') + (r.is_trade ? ' trade' : '');
  return {
    id: 'ap-' + hash(String(url).split(/[?#]/)[0]),
    source: src.key, sourceName: src.name, url,
    title: title.slice(0, 140), price: toNum(pick(r, ['priceValue', 'price.value', 'price.amount', 'price', 'pricing.mainPrice', 'pricing.price', 'priceFormatted', 'priceText'])),
    priceKind: 'fixed', image: images[0] || null, images: images.slice(0, 8),
    location: String(pick(r, ['vehicleLocation', 'locationText', 'location', 'city', 'area', 'town', 'sellerTown', 'dealer.town', 'dealer.location.town']) || '').slice(0, 80),
    lat: fnum(pick(r, ['latitude', 'lat', 'location.latitude', 'dealer.location.latitude'])), lon: fnum(pick(r, ['longitude', 'lng', 'lon', 'location.longitude', 'dealer.location.longitude'])),
    distance: src.trustDistance ? toNum(pick(r, ['distanceMiles', 'distance', 'dealer.location.distance.value'])) : null, // AutoTrader-provided distance
    given,
    seller: /trade|business|dealer/i.test(sellerRaw) ? 'dealer' : 'private', sellerName: String(pick(r, ['sellerName', 'seller_name', 'seller.name', 'dealer.name']) || ''),
    listed: pick(r, ['publishedAt', 'postedAt', 'datePosted', 'createdAt', 'listedAt']) || null,
    desc: tidyText(desc).slice(0, 3200), modelKey: identifyListing(title, desc, given.year)?.key || null,
  };
}

// place name -> lat/lon (postcodes.io, free), cached
async function placeLatLon(name, cache) {
  const q = String(name || '').split(',')[0].trim();
  if (!q) return null;
  if (cache[q] !== undefined) return cache[q];
  try {
    const r = await fetch(`https://api.postcodes.io/places?q=${encodeURIComponent(q)}&limit=1`);
    const j = await r.json();
    const p = j?.result?.[0];
    cache[q] = p ? { lat: p.latitude, lon: p.longitude } : null;
  } catch { cache[q] = null; }
  return cache[q];
}

export async function sweep(state, cfg, home, env = process.env) {
  const A = cfg.apify;
  state.apifyItems ||= {}; state.placeCache ||= {};
  if (!env.APIFY_TOKEN || !A?.sources?.length) return { items: Object.values(state.apifyItems), note: null };
  state.apifyLastBySource ||= {}; state.apifyLastAttempt ||= {};
  const notes = [];
  // one-off: bring back listings lost when scanner state moved to private storage
  if (!state.seededFromHistory) {
    try {
      const seed = JSON.parse((await import('node:fs')).readFileSync(new URL('../finder/data/seed-apify.json', import.meta.url), 'utf8'));
      let added = 0;
      for (const it of seed.items || []) if (!state.apifyItems[it.id]) { state.apifyItems[it.id] = { ...it, restored: true }; added++; }
      notes.push(`Restored ${added} earlier Gumtree/Facebook listings`);
    } catch {}
    state.seededFromHistory = new Date().toISOString();
  }
  // Spending guard: check this month's Apify usage and pace it across the month
  let usage = null;
  try {
    const lim = (await call('/users/me/limits', env.APIFY_TOKEN)).data;
    const used = Number(lim?.current?.monthlyUsageUsd ?? 0), limit = Number(lim?.limits?.maxMonthlyUsageUsd ?? 5);
    const start = new Date(lim?.monthlyUsageCycle?.startAt || Date.now()), end = new Date(lim?.monthlyUsageCycle?.endAt || Date.now() + 30 * 864e5);
    usage = { used: +used.toFixed(2), limit, resetAt: end.toISOString() };
    state.apifyUsage = usage;
  } catch (e) { console.log('Apify usage check failed:', e.message); }
  const cap = Number(A.monthlyBudgetUsd || 0) || (usage ? usage.limit * 0.9 : 4.5);
  let paused = null;
  if (usage) {
    const startMs = new Date(usage.resetAt) - 30 * 864e5, frac = Math.min(1, Math.max(0, (Date.now() - startMs) / (30 * 864e5)));
    const allowed = Math.min(cap, cap * frac + cap * 0.15); // allowance so far this month, plus a small buffer
    console.log(`Apify usage $${usage.used} of $${usage.limit} (cap $${cap.toFixed(2)}, allowed so far $${allowed.toFixed(2)}), resets ${usage.resetAt}`);
    if (usage.used >= cap) paused = `allowance used ($${usage.used} of $${usage.limit}) – resumes ${usage.resetAt.slice(0, 10)}`;
    else if (usage.used >= allowed && env.APIFY_FORCE !== 'true') paused = `pacing the monthly allowance ($${usage.used} used) – next sweep when more is available`;
  }

  const ctx = { budget: cfg.requirements?.budget || 2500, keywords: A.keywords || [], homeLat: home?.lat ?? 51.8122, homeLon: home?.lon ?? 0.7496, radiusMiles: Number(cfg.searchRadiusMiles || 100) };
  const force = env.APIFY_FORCE === 'true';
  const sinceH = t => t ? (Date.now() - new Date(t)) / 36e5 : Infinity;
  const dueSrc = paused ? [] : A.sources.filter(s => s.enabled !== false && (force || (sinceH(state.apifyLastBySource[s.key]) >= (s.everyHours || A.everyHours || 24) && sinceH(state.apifyLastAttempt[s.key]) >= (A.retryHours || 6))));
  if (paused) { console.log('Apify sweep paused:', paused); notes.push('Apify paused: ' + paused); }
  for (const src of dueSrc) state.apifyLastAttempt[src.key] = new Date().toISOString();
  const results = await Promise.allSettled(dueSrc.map(async src => {
    let r;
    if (src.perKeyword) { // scraper takes one search at a time: run it for each model keyword
      const all = { items: [], status: 'SUCCEEDED' };
      for (const kw of (src.keywords || ctx.keywords)) {
        try { const one = await runActor({ ...src, maxItems: src.maxItemsPerKeyword || 8 }, fill(src.input, { ...ctx, kw, kwUrl: encodeURIComponent(kw), kwSlug: kw.toLowerCase().replace(/[^a-z0-9]+/g, "-") }), env.APIFY_TOKEN); all.items.push(...one.items); if (one.status !== 'SUCCEEDED') all.status = one.status; }
        catch (e) {
          console.log(`[${src.name}] "${kw}" failed: ${e.message}`); all.status = 'FAILED'; all.error = e.message;
          if (/hard limit|platform-feature-disabled|usage limit|insufficient/i.test(e.message)) { all.limitHit = true; break; } // don't try the other models
        }
      }
      r = all; if (all.error && !r.message) r.message = all.error;
    } else r = await runActor(src, fill(src.input, ctx), env.APIFY_TOKEN);
    console.log(`[${src.name}] ${r.status}, ${r.items.length} results. First few:`, r.items.slice(0, 5).map(x => `${pick(x, ['title', 'name'])} | ${pick(x, ['price', 'priceValue', 'priceText'])} | ${pick(x, ['url', 'link'])}`));
    if (r.items[0]) console.log(`[${src.name}] fields:`, Object.keys(r.items[0]).join(', '));
    let kept = 0;
    for (const raw of r.items) {
      const it = normalise(raw, src);
      if (!it || !isBikeAdvert(it)) continue;                   // not a bike on your list (short titles are settled by the text)
      if (it.price && it.price > ctx.budget * 1.3) continue;    // way over budget
      const prev = state.apifyItems[it.id];
      state.apifyItems[it.id] = { ...it, ...(prev?.plateRead ? { plateRead: true, plates: prev.plates } : {}), firstSeen: prev?.firstSeen || new Date().toISOString(), lastSeen: new Date().toISOString() };
      kept++;
    }
    if (r.status === 'SUCCEEDED' || r.items.length) state.apifyLastBySource[src.key] = new Date().toISOString(); // failed ones retry next scan
    return { key: src.key, name: src.name, status: r.status, received: r.items.length, kept, error: r.message || null };
  }));
  state.apifySourceStatus ||= {};
  results.forEach((r, i) => {
    const src = dueSrc[i], checkedAt = new Date().toISOString();
    const diag = r.status === 'fulfilled' ? r.value : { key: src.key, name: src.name, status: 'FAILED', received: 0, kept: 0, error: String(r.reason?.message || r.reason) };
    state.apifySourceStatus[src.key] = { checkedAt, status: diag.status, received: diag.received, kept: diag.kept, error: diag.error };
    const msg = `${diag.name}: ${diag.status} · ${diag.kept} kept / ${diag.received} received${diag.error ? ` · ${diag.error}` : ''}`;
    console.log(msg); notes.push(msg.slice(0, 220));
  });
  if (!dueSrc.length) notes.push(`Apify sweep not due yet (every ${A.everyHours || 24}h)`);
  // distances for anything that doesn't have one
  for (const it of Object.values(state.apifyItems)) {
    if (!home || it.distanceCalc || (it.distance != null && it.source === 'autotrader')) continue;
    it.distance = null; it.distanceCalc = true;
    let ll = it.lat != null && it.lon != null ? { lat: it.lat, lon: it.lon } : await placeLatLon(it.location, state.placeCache);
    if (ll) it.distance = Math.round(miles(home, ll));
  }
  // forget listings not seen for 21 days (sold / removed)
  for (const [id, it] of Object.entries(state.apifyItems)) if (Date.now() - new Date(it.lastSeen) > 21 * 864e5) delete state.apifyItems[id];
  const radius = Number(cfg.searchRadiusMiles || 100);
  const all = Object.values(state.apifyItems);
  const outside = all.filter(it => it.distance != null && it.distance > radius).length;
  const unknownDistance = all.filter(it => it.distance == null).length;
  const inRadius = all.filter(it => it.distance == null || it.distance <= radius);
  notes.push(`Radius ${radius}mi: ${inRadius.length} kept (${outside} outside excluded, ${unknownDistance} distance unknown)`);
  return { items: inRadius, note: notes.join('; '), usage, paused };
}

// Full MOT histories by registration (DVSA data through an Apify actor, about a third of a US cent per bike).
// Only runs inside the free monthly allowance, and never when the spend so far couldn't be checked.
export async function motHistories(regs, state, cfg, env = process.env, run = runActor) {
  const M = cfg.apify?.mot, u = state.apifyUsage, out = {};
  if (!M || M.enabled === false || !env.APIFY_TOKEN || !regs.length || !u) return out;
  const cap = Number(cfg.apify.monthlyBudgetUsd || 4.5), month = new Date().toISOString().slice(0, 7);
  if (u.used >= cap) { console.log(`MOT histories wait for the Apify allowance to reset on ${String(u.resetAt).slice(0, 10)} (${regs.length} bikes queued)`); return out; }
  const spend = state.motSpend?.month === month ? state.motSpend : (state.motSpend = { month, usd: 0 });
  const room = Math.floor((Number(M.monthlyUsd || 0.6) - spend.usd) / 0.003); if (room < 1) return out;
  const batch = regs.slice(0, Math.min(room, Number(M.maxPerRun || 60)));
  const r = await run({ actor: M.actor, name: 'MOT history', maxItems: batch.length, maxChargeUsd: Math.max(0.05, +(batch.length * 0.004).toFixed(2)) }, { registrations: batch }, env.APIFY_TOKEN);
  for (const row of r.items || []) {
    const reg = String(row.registration || row.query || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (!batch.includes(reg)) continue;
    if (row.found === false) { if (row.lookupStatus !== 'failed') out[reg] = null; continue; }
    out[reg] = fromMotApi(row); spend.usd = +(spend.usd + 0.003).toFixed(4);
  }
  console.log(`MOT histories: ${Object.values(out).filter(Boolean).length} of ${batch.length} read ($${spend.usd} this month)`);
  return out;
}
