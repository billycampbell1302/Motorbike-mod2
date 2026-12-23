// MotoScout scanner – runs on GitHub Actions.
//   node tools/finder.mjs fetch   -> searches eBay, writes finder/data/work/items.json + photos.json
//   python tools/plates.py ...    -> reads number plates from photos (optional)
//   node tools/finder.mjs build   -> plate checks, MOT lookups, market prices, scores, listings.json, push alerts
// Secrets (repo Settings -> Secrets and variables -> Actions):
//   EBAY_CLIENT_ID, EBAY_CLIENT_SECRET          (required for eBay)
//   DVLA_API_KEY                                 (optional, free: confirms each plate's make, year and MOT expiry)
//   MOT_CLIENT_ID, MOT_CLIENT_SECRET, MOT_API_KEY, MOT_TOKEN_URL, [MOT_SCOPE]   (optional, DVSA MOT History API)
//   NTFY_TOPIC                                   (optional, push alerts via the free ntfy app)
//   APIFY_TOKEN                                  (optional, Apify sweep of Gumtree/Facebook and MOT histories – see config.json)
//   ALERTS_EMAIL, ALERTS_APP_PASSWORD            (optional, spare Gmail that receives AutoTrader/Gumtree/MCN alert emails)
import fs from 'node:fs';
import path from 'node:path';
import { readAlerts } from './email-alerts.mjs';
import { sweep, motHistories } from './apify.mjs';
import { ENGINE, modelByKey, identify, isBikeAdvert, isWholeBikeListing, readYear, cleanText, trimTemplate, looksLikeCode, enrich, fromMotApi, motMismatch, reviewMot, scoreListing, shortlistCheck, marketPrice, mergeDuplicates, readFlags, writeOffFrom, miles } from '../finder/analyse.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA = process.env.MOTOSCOUT_DATA || path.join(ROOT, 'finder/data');
const WORK = path.join(DATA, 'work');
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'finder/config.json'), 'utf8'));
const env = process.env;
fs.mkdirSync(WORK, { recursive: true });

const readJSON = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const writeJSON = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 1));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const DAY = 864e5, nowISO = () => new Date().toISOString();
const readState = () => ({ notified: {}, mot: {}, market: {}, prices: {}, dvla: {}, ...readJSON(path.join(DATA, 'state.json'), {}) });

async function getJSON(url, opts = {}, tries = 3) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, opts);
    const txt = await r.text();
    if (r.ok) return txt ? JSON.parse(txt) : null;
    if (r.status === 404) return null;
    if (i >= tries - 1 || ![500, 502, 503, 504].includes(r.status)) throw new Error(`${r.status} ${String(url).slice(0, 120)} ${txt.slice(0, 500)}`);
    await sleep(1500 * (i + 1));
  }
}

// ---------- postcode -> lat/lon (postcodes.io, free) ----------
const outcodeCache = readJSON(path.join(DATA, 'outcodes.json'), {});
async function locate(code) {
  const oc = String(code || '').toUpperCase().replace(/\s+/g, '').match(/^[A-Z]{1,2}\d[A-Z\d]?/)?.[0];
  if (!oc) return null;
  if (outcodeCache[oc] !== undefined) return outcodeCache[oc] && { ...outcodeCache[oc], outcode: oc };
  try {
    const j = await getJSON(`https://api.postcodes.io/outcodes/${oc}`);
    outcodeCache[oc] = j?.result ? { lat: j.result.latitude, lon: j.result.longitude, area: (j.result.admin_district || [])[0] || '' } : null;
  } catch { outcodeCache[oc] = null; }
  return outcodeCache[oc] && { ...outcodeCache[oc], outcode: oc };
}

// ---------- eBay ----------
async function ebayToken() {
  const basic = Buffer.from(`${env.EBAY_CLIENT_ID}:${env.EBAY_CLIENT_SECRET}`).toString('base64');
  const j = await getJSON('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope'),
  });
  return j.access_token;
}

async function fetchPhase() {
  const status = { updated: nowISO(), status: 'ok', message: '' };
  const notes = [];
  const hasEbay = env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET, hasMail = env.ALERTS_EMAIL && env.ALERTS_APP_PASSWORD, hasApify = !!env.APIFY_TOKEN;
  if (!hasEbay) notes.push('eBay skipped: EBAY_CLIENT_ID / EBAY_CLIENT_SECRET not configured');
  if (!hasMail) notes.push('Email alerts skipped: ALERTS_EMAIL / ALERTS_APP_PASSWORD not configured');
  if (!hasApify) notes.push('Apify skipped: APIFY_TOKEN not configured');
  if (!hasEbay && !hasMail && !hasApify) {
    writeJSON(path.join(WORK, 'items.json'), []); writeJSON(path.join(WORK, 'photos.json'), []);
    writeJSON(path.join(WORK, 'status.json'), { ...status, status: 'needs-keys', message: 'Add eBay keys, the Apify token and/or the alerts Gmail to start scanning (see "Set up alerts" in Your wants).' });
    console.log('No eBay keys or alert inbox – skipping.'); return;
  }
  const items = [], photos = [], state = readState();
  const sources = []; // plain-English status for the app: { name, state: ok|paused|error|off, text }
  let sourceFailures = 0;
  if (!hasEbay) sources.push({ name: 'eBay', state: 'off', text: 'not set up' });
  if (hasEbay) { try { const r = await ebaySearch(state); items.push(...r.items); photos.push(...r.photos); notes.push(`${r.items.length} on eBay within range (${r.seen} seen UK-wide for prices)`); sources.push({ name: 'eBay', state: 'ok', text: `${r.items.length} bikes in range`, checkedAt: nowISO() }); } catch (e) {
    sourceFailures++; console.log('eBay failed:', e.message); notes.push('eBay failed: ' + e.message.slice(0, 80));
    // keep the last good eBay results instead of letting them vanish until the next scan
    const kept = (readJSON(path.join(DATA, 'listings.json'), { items: [] }).items || []).filter(i => i.source === 'ebay' && Date.now() - Date.parse(i.lastSeen || 0) < 7 * DAY);
    items.push(...kept);
    const reset = (e.message.match(/resets ([0-9T:.-]+Z)/) || [])[1];
    sources.push(/quota|429|rate/i.test(e.message) ? { name: 'eBay', state: 'paused', text: `${kept.length} saved bikes · daily limit reached, resumes ${reset ? new Date(reset).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) : 'tomorrow'}` } : { name: 'eBay', state: 'error', text: `${kept.length} saved bikes · search failed, retrying next scan` });
  } }
  if (hasApify) {
    try {
      const r = await sweep(state, CFG, await locate(CFG.home));
      for (const it of r.items) { items.push(it); if (!it.plateRead && !it.reg && it.images?.length) photos.push({ id: it.id, urls: it.images.slice(0, 4) }); }
      notes.push(`${r.items.length} from Gumtree/Facebook (${r.note})`); if (!r.items.length && /FAILED/i.test(r.note || '')) sourceFailures++;
      for (const src of (CFG.apify?.sources || []).filter(x => x.enabled !== false)) {
        const mine = r.items.filter(i => i.source === src.key), n = mine.length, st = state.apifySourceStatus?.[src.key], checkedAt = mine.map(i => i.lastSeen).sort().pop() || st?.checkedAt || null;
        if (r.paused) sources.push({ name: src.name, state: 'paused', text: `${n} saved bikes · new searches paused: ${r.paused}`, checkedAt, resumes: r.usage?.resetAt });
        else if (st && st.status !== 'SUCCEEDED' && !st.kept) sources.push({ name: src.name, state: 'error', text: `${n} saved bikes · last search failed${/limit/i.test(st.error || '') ? ' (Apify allowance used up)' : ''}, retrying later`, checkedAt });
        else sources.push({ name: src.name, state: 'ok', text: `${n} bikes`, checkedAt });
      }
      if (r.usage) status.apifyUsage = r.usage;
    } catch (e) { sourceFailures++; console.log('Apify failed:', e.message); notes.push('Apify failed: ' + e.message.slice(0, 80)); sources.push({ name: 'Gumtree & Facebook', state: 'error', text: 'sweep failed, retrying later' }); items.push(...Object.values(state.apifyItems || {})); }
  } else sources.push({ name: 'Gumtree & Facebook', state: 'off', text: 'not set up' });
  if (hasMail) {
    try {
      const r = await readAlerts(state);
      for (const it of r.items) { items.push(it); if (!it.plateRead && !it.reg && it.images?.length) photos.push({ id: it.id, urls: it.images.slice(0, 3) }); }
      notes.push(`${r.items.length} from email alerts (${r.note})`); sources.push({ name: 'Email alerts', state: 'ok', text: `${r.items.length} bikes`, checkedAt: nowISO() });
    } catch (e) { console.log('Email alerts failed:', e.message); notes.push('Email alerts failed: ' + e.message.slice(0, 80)); sources.push({ name: 'Email alerts', state: 'error', text: 'couldn’t read the inbox: check the app password' }); }
  } else sources.push({ name: 'Email alerts', state: 'off', text: 'not set up (optional)' });
  status.sources = sources;
  writeJSON(path.join(DATA, 'state.json'), state);
  writeJSON(path.join(WORK, 'items.json'), items);
  writeJSON(path.join(WORK, 'photos.json'), photos);
  writeJSON(path.join(WORK, 'status.json'), { ...status, status: (!items.length && sourceFailures) ? 'source-failed' : 'ok', message: notes.join(' · ') });
  writeJSON(path.join(DATA, 'outcodes.json'), outcodeCache);
  console.log(notes.join(' · '), `; ${photos.length} need plate reading`);
}

const priceOf = s => parseFloat(s.price?.value || s.currentBidPrice?.value || 0) || null;
const kindOf = (s, d) => { const o = s.buyingOptions || []; return o.includes('AUCTION') ? 'auction' : o.includes('CLASSIFIED_AD') ? 'classified' : o.includes('BEST_OFFER') ? 'offers' : d || 'fixed'; };
// eBay keeps answering for an advert after it ends, so "still there" has to be read from the reply itself
export function ebayEnded(d, now = Date.now()) {
  if (!d) return true;
  if (d.itemEndDate && Date.parse(d.itemEndDate) <= now) return true;
  const a = d.estimatedAvailabilities || [];
  return a.length > 0 && a.every(x => x.estimatedAvailabilityStatus === 'OUT_OF_STOCK' || x.estimatedAvailableQuantity === 0);
}
export function ebayItem(s, d, extra = {}) {
  const aspects = Object.entries(Object.fromEntries((d?.localizedAspects || []).map(a => [a.name, a.value])));
  const asp = re => aspects.find(([k]) => re.test(k))?.[1];
  const year = parseInt(asp(/^(?:model )?year|year of/i)) || parseInt((String(asp(/registration date|first reg|1st reg/i) || '').match(/(19|20)\d\d/) || [])[0]) || null;
  const mileage = parseInt(String(asp(/mileage|odometer/i) || '').replace(/[^\d]/g, '')) || null;
  const mot = String(asp(/mot exp|mot until|mot due/i) || '').match(/^(20\d\d)-?(\d\d)/);
  const facts = aspects.filter(([k]) => !/brand|manufacturer part|custom bundle|unit quantity/i.test(k)).map(([k, v]) => `${k}: ${v}`).join('. ') + (mot ? `. MOT until ${mot[2]}/${mot[1]}` : '');
  const desc = [trimTemplate(cleanText(d?.description || d?.shortDescription || s.shortDescription || '')), d?.conditionDescription].filter(Boolean).join('\n').slice(0, 3200);
  const imgs = [d?.image?.imageUrl || s.image?.imageUrl, ...((d?.additionalImages || s.additionalImages || []).map(x => x.imageUrl))].filter(Boolean);
  const given = Object.fromEntries(Object.entries({ year: year >= 1980 && year <= new Date().getUTCFullYear() + 1 ? year : null, mileage: mileage >= 100 ? mileage : null, model: asp(/^model$/i) }).filter(([, v]) => v));
  return { id: s.itemId, source: 'ebay', url: s.itemWebUrl || d?.itemWebUrl, title: s.title || d?.title, price: priceOf(s), priceKind: kindOf(s), image: imgs[0] || null, images: imgs.slice(0, 10),
    seller: d?.sellerLegalInfo || d?.seller?.sellerAccountType === 'BUSINESS' ? 'dealer' : 'private', sellerName: s.seller?.username || d?.seller?.username || '',
    listed: s.itemCreationDate || d?.itemCreationDate || null, given, desc: (desc + (facts ? `\n${facts}` : '')).slice(0, 3600), detailComplete: !!d, ...extra };
}

async function ebaySearch(state) {
  const token = await ebayToken();
  // Check what is left of today's allowance before searching
  let left = null;
  try {
    const u = new URL('https://api.ebay.com/developer/analytics/v1_beta/rate_limit/');
    u.searchParams.set('api_context', 'buy'); u.searchParams.set('api_name', 'browse');
    const rr = await fetch(u, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }), text = await rr.text();
    if (rr.ok) {
      const browse = (JSON.parse(text || '{}').rateLimits || []).filter(x => /^buy$/i.test(x.apiContext) && /^browse$/i.test(x.apiName)).flatMap(x => x.resources || []).filter(x => x.name === 'buy.browse').flatMap(x => x.rates || []).sort((a, b) => Number(a.timeWindow || 0) - Number(b.timeWindow || 0))[0];
      if (browse) { left = Number(browse.remaining); console.log(`eBay allowance: ${browse.remaining} of ${browse.limit} calls left, resets ${browse.reset}`); if (left <= 0) throw new Error(`Browse API daily quota exhausted (0 remaining of ${browse.limit}; resets ${browse.reset}). Skipping searches to avoid repeated 429s.`); }
    } else console.log(`eBay rate-limit diagnostic unavailable: ${rr.status}`);
  } catch (e) { if (/quota exhausted/.test(e.message)) throw e; console.log('eBay rate-limit diagnostic failed:', e.message); }

  const H = { Authorization: `Bearer ${token}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB', 'Accept-Language': 'en-GB' };
  const home = await locate(CFG.home), radius = Number(CFG.searchRadiusMiles || 100), maxPrice = Number(CFG.maxPrice || 2500);
  // Dearer bikes are never shown, but they are needed to know what each model really goes for
  const ceiling = Math.max(maxPrice, Number(CFG.marketMaxPrice || 6000));
  // eBay leaves classified ads out unless asked – and most UK motorbikes are listed as classified ads
  const filter = `price:[${CFG.minPrice}..${ceiling}],priceCurrency:GBP,itemLocationCountry:GB,buyingOptions:{FIXED_PRICE|AUCTION|BEST_OFFER|CLASSIFIED_AD}`;
  const found = new Map(), pageSize = Math.min(200, Math.max(50, Number(CFG.ebayPageSize || 200))), maxPages = Math.min(10, Math.max(1, Number(CFG.ebayMaxPages || 1)));
  let failed = 0;
  for (const q of CFG.searches) {
    let n = 0, total = null;
    try {
      for (let page = 0; page < maxPages; page++) {
        const u = new URL('https://api.ebay.com/buy/browse/v1/item_summary/search');
        for (const [k, v] of Object.entries({ q, category_ids: String((CFG.ebayCategories || ['422'])[0]), auto_correct: 'KEYWORD', filter, limit: pageSize, offset: page * pageSize, sort: 'newlyListed' })) u.searchParams.set(k, String(v));
        const res = await getJSON(u, { headers: H }), list = res?.itemSummaries || [];
        total = Number(res?.total ?? total ?? 0); n += list.length;
        for (const it of list) if (isWholeBikeListing(it.title || '') && !found.has(it.itemId)) found.set(it.itemId, it);
        if (list.length < pageSize || (page + 1) * pageSize >= total) break;
        await sleep(250);
      }
    } catch (e) { if (/\b429\b/.test(e.message)) throw e; failed++; console.log(`${q}: search failed (${e.message.slice(0, 120)})`); continue; } // one bad search shouldn't lose the rest
    console.log(`${q}: ${n} read of ${total ?? '?'}`); await sleep(120);
  }
  if (failed && failed === CFG.searches.length) throw new Error('every eBay search failed');

  // how many bikes each seller has up, UK-wide ("private" sellers with several are usually traders)
  const kinds = { dealer: 0, private: 0, unknown: 0 }; for (const s of found.values()) kinds[{ BUSINESS: 'dealer', INDIVIDUAL: 'private' }[s.seller?.sellerAccountType] || 'unknown']++;
  console.log(`eBay sellers: ${kinds.dealer} dealers, ${kinds.private} private, ${kinds.unknown} not stated`);
  const bySeller = {}; for (const s of found.values()) if (s.seller?.username) bySeller[s.seller.username] = (bySeller[s.seller.username] || 0) + 1;
  // every sound advert, near or far, is a price point
  for (const s of found.values()) {
    const p = priceOf(s), title = s.title || '', y = readYear(title)?.year || null, m = identify(title, y);
    if (!p || !m || kindOf(s) === 'auction' || writeOffFrom(title) || readFlags(title).some(f => f.lvl === 'stop' || f.lvl === 'bad')) continue;
    const old = state.market[s.itemId]; state.market[s.itemId] = { ...old, s: { BUSINESS: 1, INDIVIDUAL: 2 }[s.seller?.sellerAccountType] || old?.s || 0, k: m.key, y: y || old?.y || null, m: old?.m || null, p, d: nowISO().slice(0, 10) };
  }

  const prevById = Object.fromEntries((readJSON(path.join(DATA, 'listings.json'), { items: [] }).items || []).filter(i => i.source === 'ebay').map(i => [i.id, i]));
  const items = [], photos = [], detailCap = Math.max(1, Math.min(Number(CFG.ebayMaxNewDetailsPerScan || 250), left == null ? 250 : Math.max(0, left - 400))), aspectNames = {};
  let details = 0, reused = 0, waiting = 0, far = 0;
  const detail = async id => { details++; const d = await getJSON(`https://api.ebay.com/buy/browse/v1/item/${encodeURIComponent(id)}`, { headers: H }); for (const a of d?.localizedAspects || []) aspectNames[a.name] = (aspectNames[a.name] || 0) + 1; await sleep(120); return d; };
  for (const [id, s] of found) {
    const price = priceOf(s); if (price == null || price > maxPrice) continue;
    const loc = await locate(s.itemLocation?.postalCode), distance = home && loc ? Math.round(miles(home, loc)) : null;
    if (distance != null && distance > radius) { far++; continue; }
    const prev = prevById[id], place = { location: [s.itemLocation?.city, loc?.area].filter(Boolean)[0] || loc?.outcode || prev?.location || '', outcode: loc?.outcode || prev?.outcode || null, distance: distance ?? prev?.distance ?? null, sellerBikes: bySeller[s.seller?.username] || 1, firstSeen: prev?.firstSeen || nowISO(), lastSeen: nowISO() };
    if (prev && prev.detailComplete && prev.ev === ENGINE && !looksLikeCode(prev.desc)) { items.push({ ...prev, title: s.title || prev.title, url: s.itemWebUrl || prev.url, price, priceKind: kindOf(s, prev.priceKind), image: s.image?.imageUrl || prev.image, listed: s.itemCreationDate || prev.listed, ...place }); reused++; continue; }
    if (details >= detailCap) { waiting++; items.push(prev ? { ...prev, price, ...place } : ebayItem(s, null, place)); continue; }
    let d = null; try { d = await detail(id); } catch (e) { console.log('item failed', id, e.message.slice(0, 120)); }
    const item = d || !prev ? ebayItem(s, d, place) : { ...prev, price, ...place };
    if (item.images?.length) photos.push({ id, urls: item.images.slice(0, 6) });
    items.push(item);
  }
  // A bike that has dropped out of the search may be sold, or just missing from the page: ask eBay, don't guess
  let ended = 0, rechecked = 0; const live = new Set(items.map(i => i.id));
  for (const old of Object.values(prevById)) {
    if (live.has(old.id)) continue;
    if (rechecked >= Number(CFG.ebayMaxRechecks || 60) || details >= detailCap + 60) { items.push(old); continue; }
    try { rechecked++; const d = await detail(old.id); if (ebayEnded(d)) { ended++; continue; } items.push({ ...old, price: priceOf(d) || old.price, lastSeen: nowISO() }); } catch { items.push(old); }
  }
  console.log(`eBay: ${found.size} bikes seen UK-wide; ${items.length} within ${radius} miles and budget (${reused} already known, ${far} too far); ${details} detail calls; ${waiting} waiting for details; ${ended} of ${rechecked} missing bikes have ended`);
  console.log('eBay advert fields seen:', Object.entries(aspectNames).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, n]) => `${k} (${n})`).join(', '));
  return { items, photos, seen: found.size };
}

// ---------- official lookups by registration ----------
let motToken = null;
async function motLookup(reg) { // DVSA MOT History API
  if (!env.MOT_CLIENT_ID || !env.MOT_CLIENT_SECRET || !env.MOT_API_KEY || !env.MOT_TOKEN_URL) return null;
  if (!motToken) {
    const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: env.MOT_CLIENT_ID, client_secret: env.MOT_CLIENT_SECRET, scope: env.MOT_SCOPE || 'https://tapi.dvsa.gov.uk/.default' });
    motToken = (await getJSON(env.MOT_TOKEN_URL, { method: 'POST', body })).access_token;
  }
  const j = await getJSON(`https://history.mot.api.gov.uk/v1/trade/vehicles/registration/${encodeURIComponent(reg)}`, { headers: { Authorization: `Bearer ${motToken}`, 'X-API-Key': env.MOT_API_KEY } });
  return j ? fromMotApi(j) : null;
}
async function dvlaLookup(reg) { // DVLA Vehicle Enquiry Service: make, year, colour, MOT expiry, last logbook issue
  const r = await fetch('https://driver-vehicle-licensing.api.gov.uk/vehicle-enquiry/v1/vehicles', { method: 'POST', headers: { 'x-api-key': env.DVLA_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ registrationNumber: reg }) });
  if (r.status === 404 || r.status === 400) return { notFound: true };
  if (!r.ok) throw new Error(`DVLA ${r.status}`);
  const v = await r.json();
  return { make: v.make || null, year: v.yearOfManufacture || null, cc: v.engineCapacity || null, colour: v.colour || null, mot: v.motExpiryDate || null, motStatus: v.motStatus || null, tax: v.taxStatus || null, v5: v.dateOfLastV5CIssued || null };
}
// Does what DVLA holds for this plate match the bike in the advert?
export function applyDvla(it, v, now = Date.now()) {
  if (!v || v.notFound) return it;
  const m = modelByKey(it.modelKey), wrong = (m && v.make && !v.make.toUpperCase().startsWith(m.make.toUpperCase().slice(0, 5))) ? `a ${v.make}` : (m?.cc && v.cc && Math.abs(v.cc - m.cc) > Math.max(120, m.cc * .15)) ? `a ${v.cc}cc ${v.make}` : null;
  if (wrong && /photo/.test(it.regSource || '')) return { ...it, reg: null, regSource: null, regAge: null, regFits: undefined, regNote: `DVLA says the plate in the photos is on ${wrong}, so it belongs to another vehicle. Ask for this bike’s reg.` };
  const out = { ...it, dvla: v, regNote: wrong ? `DVLA says this plate is on ${wrong}. Ask the seller to explain.` : null, regOk: !wrong };
  if (wrong) return out;
  if (!out.year && v.year) { out.year = v.year; out.yearFrom = 'DVLA'; }
  if (v.mot) { const days = Math.round((Date.parse(v.mot) - now) / DAY); out.motAd = { until: v.mot, days, official: true, ...(days < 0 ? { none: true } : {}) }; }
  if (v.v5 && it.seller !== 'dealer' && now - Date.parse(v.v5) < 100 * DAY) out.flags = [...(it.flags || []).filter(f => f.k !== 'newv5'), { k: 'newv5', lvl: 'warn', pts: -4, t: `New logbook issued ${new Date(v.v5).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}: they may have only just bought it, so ask why it’s for sale` }];
  return out;
}

// ---------- push alerts (ntfy.sh) ----------
const APP = 'https://billycampbell1302.github.io/Motorbike-mod2/finder/';
async function notify(it, sc, why) {
  if (!env.NTFY_TOPIC) return;
  const lines = [`£${it.price?.toLocaleString('en-GB')} · ${it.year || '?'} · ${it.mileage ? it.mileage.toLocaleString('en-GB') + ' mi' : 'mileage ?'}${it.distance != null ? ' · ' + it.distance + ' mi away' : ''}`, ...sc.reasons.slice(0, 3).map(([p, t]) => `${p >= 0 ? '+' : '−'} ${t}`)];
  await fetch(`https://ntfy.sh/${encodeURIComponent(env.NTFY_TOPIC)}`, {
    method: 'POST', body: lines.join('\n'),
    headers: { Title: `${why ? why + ': ' : ''}${sc.score}/100 (fit ${sc.fit.score}, deal ${sc.deal.score}) ${it.sourceName || 'eBay'}: ${it.title}`.slice(0, 120).replace(/[^\x20-\x7E]/g, ''), Click: it.url, Actions: `view, See the score, ${APP}#bike=${encodeURIComponent(it.id)}`, Tags: 'motorcycle', Priority: sc.score >= 75 ? '4' : '3', ...(it.image ? { Attach: it.image } : {}) },
  }).catch(e => console.log('ntfy failed', e.message));
}

// ---------- what goes into the public file ----------
const PHONE = /(?:\+44\s?\(?0?\)?|\b0)(?:[\s().-]?\d){9,10}\b/g, EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/g;
export function publicListing(it) {
  const { plates, lat, lon, latLon, mileageV2, mileageStructured, distanceCalc, restored, plateRead, history, ...o } = it;
  o.history = history || undefined;
  // This repository is public: no names of private sellers, no phone numbers or email addresses.
  // (eBay usernames stay: they are already public, and the account-deletion service matches on them.)
  if (it.source !== 'ebay' && it.seller !== 'dealer') delete o.sellerName;
  o.desc = String(it.desc || '').replace(PHONE, '[phone number: see the advert]').replace(EMAIL, '[email: see the advert]');
  o.title = String(it.title || '').replace(PHONE, '').trim();
  for (const k of Object.keys(o)) if (o[k] == null || (Array.isArray(o[k]) && !o[k].length && k !== 'images')) delete o[k];
  return o;
}

async function buildPhase() {
  const raw = readJSON(path.join(WORK, 'items.json'), []), plates = readJSON(path.join(WORK, 'plates.json'), null) || {}, platesRan = fs.existsSync(path.join(WORK, 'plates.json'));
  const status = readJSON(path.join(WORK, 'status.json'), { status: 'ok' }), state = readState(), prev = readJSON(path.join(DATA, 'listings.json'), { items: [] });
  if (status.status === 'needs-keys') { writeJSON(path.join(DATA, 'listings.json'), { ...status, items: prev.items || [] }); return; }
  if (status.status === 'source-failed' && !raw.length) {
    writeJSON(path.join(DATA, 'listings.json'), { ...prev, status: 'source-failed', message: status.message, sources: status.sources, apifyUsage: status.apifyUsage, lastAttempt: status.updated, items: prev.items || [], count: (prev.items || []).length });
    console.log(`All listing sources failed; retained ${(prev.items || []).length} previous listings.`); return;
  }
  const radius = Number(CFG.searchRadiusMiles || 100), today = nowISO().slice(0, 10);
  // photos only need reading once, whether or not a plate was found
  if (platesRan) for (const job of readJSON(path.join(WORK, 'photos.json'), [])) for (const box of [state.apifyItems, state.emailItems]) if (box?.[job.id]) { box[job.id].plateRead = true; const p = plates[job.id]; if (p) box[job.id].plates = Array.isArray(p) ? p : [p]; }
  // 1. keep real bikes in range, and read each advert from scratch with today's rules
  let items = raw.filter(it => isBikeAdvert(it) && (it.distance == null || it.distance <= radius)).map(it => {
    const p = plates[it.id], list = !p ? null : Array.isArray(p) ? p : [p];
    // Gumtree/Facebook adverts saved by earlier versions carry their facts in other fields
    const given = it.given || (it.source === 'facebook' && it.mileageStructured && it.mileage ? { mileage: it.mileage } : undefined);
    return enrich({ ...it, given }, { plates: list || it.plates || null });
  });
  console.log(`${items.length} of ${raw.length} adverts are bikes on the list within ${radius} miles (or distance unknown)`);

  // 2. check the plates against DVLA (free key), if set up
  if (env.DVLA_API_KEY) { let calls = 0;
    for (let i = 0; i < items.length; i++) { const r = items[i].reg; if (!r) continue;
      let c = state.dvla[r]; if (!c || Date.now() - Date.parse(c.at) > 14 * DAY) { if (calls >= 80) continue; try { calls++; c = state.dvla[r] = { at: nowISO(), v: await dvlaLookup(r) }; await sleep(600); } catch (e) { console.log('DVLA lookup failed:', e.message); if (/40[13]|429/.test(e.message)) break; continue; } }
      items[i] = applyDvla(items[i], c.v); }
    console.log(`DVLA: ${calls} plates looked up`); }
  items = mergeDuplicates(items);

  // 3. MOT histories: the official API if there is a key, otherwise the low-cost Apify lookup within the free allowance
  const stale = r => !state.mot[r] || Date.now() - Date.parse(state.mot[r].at) > 14 * DAY;
  if (env.MOT_API_KEY) { let calls = 0; for (const r of [...new Set(items.map(i => i.reg).filter(Boolean))]) { if (!stale(r) || calls >= 200) continue; try { calls++; state.mot[r] = { at: nowISO(), data: await motLookup(r) }; } catch (e) { console.log('MOT lookup failed:', e.message.slice(0, 160)); } } }
  else { const want = [...new Set(items.filter(i => i.reg && !i.flags?.some(f => f.lvl === 'stop')).map(i => i.reg))].filter(stale); try { const got = await motHistories(want, state, CFG); for (const [r, data] of Object.entries(got)) state.mot[r] = { at: nowISO(), data }; } catch (e) { console.log('Apify MOT lookup failed:', e.message.slice(0, 200)); } }
  for (const it of items) { const m = it.reg && state.mot[it.reg]?.data; if (!m) continue;
    const wrong = motMismatch({ ...it, reg: null }, m);
    if (wrong && /photo/.test(it.regSource || '') && !it.regOk) { it.reg = null; it.regSource = null; it.regNote = `The plate in the photos is on a ${m.makeModel}, so it belongs to another vehicle. Ask for this bike’s reg.`; continue; }
    it.mot = m; if (it.year == null && m.firstReg) { it.year = +m.firstReg.slice(0, 4); it.yearFrom = 'MOT history'; } }

  // 4. price history, and sellers with several bikes
  const names = {}; for (const it of raw) if (it.source !== 'ebay' && it.sellerName) { const k = `${it.source}|${it.sellerName.toLowerCase()}`; (names[k] ||= new Set()).add(it.id); }
  for (const it of items) {
    if (it.source !== 'ebay' && it.sellerName) it.sellerBikes = names[`${it.source}|${it.sellerName.toLowerCase()}`]?.size || 1;
    if (it.price && it.priceKind !== 'auction') { const h = state.prices[it.id] ||= []; if (!h.length || h[h.length - 1].p !== it.price) h.push({ d: today, p: it.price });
      const top = Math.max(...h.map(x => x.p)); if (h.length > 1) { it.prices = h.map(({ d, p }) => ({ d, p })); if (top - it.price >= 20) it.priceDrop = top - it.price; } }
  }

  // 5. what these bikes go for: every sound advert seen in the last 90 days
  const sound = it => it.price && it.modelKey && it.priceKind !== 'auction' && !it.writeOff && !(it.flags || []).some(f => f.lvl === 'stop' || f.lvl === 'bad') && !(it.mileage > 75000);
  for (const it of raw.filter(isBikeAdvert)) { const e = it.ev === ENGINE && it.modelKey ? it : enrich(it); if (sound(e)) state.market[it.id] = { k: e.modelKey, y: e.year, m: e.mileage, p: e.price, d: (it.lastSeen || nowISO()).slice(0, 10), s: e.seller === 'dealer' ? 1 : 2, ...(it.source === 'ebay' ? {} : { t: 1 }) }; else delete state.market[it.id]; }
  for (const [id, c] of Object.entries(state.market)) if (Date.now() - Date.parse(c.d) > 90 * DAY) delete state.market[id];
  const comps = Object.entries(state.market).map(([id, c]) => ({ id, ...c }));
  for (const it of items) { it.market = marketPrice({ ...it, market: null }, comps) || undefined; }

  // 6. score, pick, alert
  for (const it of items) {
    const rv = it.mot ? reviewMot(it.mot) : null, sc = scoreListing(it, rv, CFG.requirements, comps), pick = shortlistCheck(it, sc, CFG.requirements);
    Object.assign(it, { score: sc.score, verdict: sc.verdict, fit: sc.fit.score, deal: sc.deal.score, shortlistEligible: pick.ok, shortlistReasons: [...pick.no, ...pick.ask] });
    const told = state.notified[it.id], was = typeof told === 'object' ? told : told ? { at: told, p: null } : null;
    if (pick.ok && sc.score >= CFG.notifyMin && (!was || (was.p && it.price && was.p - it.price >= Math.max(40, was.p * .04)))) { await notify(it, sc, was ? 'Price drop' : ''); state.notified[it.id] = { at: nowISO(), p: it.price }; }
  }
  items.sort((a, b) => Number(!!b.shortlistEligible) - Number(!!a.shortlistEligible) || b.score - a.score);

  // tidy the private state
  const ids = new Set(raw.map(i => i.id));
  for (const [r, v] of Object.entries(state.mot)) if (Date.now() - Date.parse(v.at) > 60 * DAY) delete state.mot[r];
  for (const [r, v] of Object.entries(state.dvla)) if (Date.now() - Date.parse(v.at) > 60 * DAY) delete state.dvla[r];
  for (const [id, h] of Object.entries(state.prices)) if (!ids.has(id) && Date.now() - Date.parse(h[h.length - 1]?.d || 0) > 60 * DAY) delete state.prices[id];
  for (const [id, v] of Object.entries(state.notified)) if (!ids.has(id) && Date.now() - Date.parse(v.at || v) > 90 * DAY) delete state.notified[id];

  const old = (prev.items || []).length;
  if (old >= 10 && items.length < old * .3) console.log(`::warning::Only ${items.length} bikes this time, down from ${old}. Check the source messages above.`);
  writeJSON(path.join(DATA, 'listings.json'), { ...status, updated: nowISO(), engine: ENGINE, motApi: !!env.MOT_API_KEY, dvla: !!env.DVLA_API_KEY, count: items.length, items: items.map(publicListing) });
  // price points only: model, year, mileage, price, 1 if that site was only searched up to the budget, and 1 for a dealer or 2 for a private seller. No links, places or names.
  const rows = comps.map(c => [c.k, c.y || 0, c.m || 0, c.p, c.t || 0, c.s || 0]).sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1] || a[3] - b[3] || a[2] - b[2]);
  fs.writeFileSync(path.join(DATA, 'market.json'), `{"updated":"${nowISO()}","days":90,"rows":[\n${rows.map(r => JSON.stringify(r)).join(',\n')}\n]}\n`);
  writeJSON(path.join(DATA, 'state.json'), state);
  console.log(`Wrote ${items.length} listings (${items.filter(i => i.reg).length} with regs, ${items.filter(i => i.mot).length} with MOT history, ${items.filter(i => i.market).length} with a market price from ${comps.length} price points)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const phase = process.argv[2];
  if (phase === 'fetch') await fetchPhase();
  else if (phase === 'build') await buildPhase();
  else { console.log('usage: node tools/finder.mjs fetch|build'); process.exit(1); }
}
