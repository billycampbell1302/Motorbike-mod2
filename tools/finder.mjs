// Bike Finder scanner – runs on GitHub Actions.
//   node tools/finder.mjs fetch   -> searches eBay, writes finder/data/work/items.json + photos.json
//   python tools/plates.py ...    -> reads number plates from photos (optional)
//   node tools/finder.mjs build   -> MOT lookups (if API keys), scoring, finder/data/listings.json, push alerts
// Secrets (repo Settings -> Secrets and variables -> Actions):
//   EBAY_CLIENT_ID, EBAY_CLIENT_SECRET          (required for eBay)
//   MOT_CLIENT_ID, MOT_CLIENT_SECRET, MOT_API_KEY, MOT_TOKEN_URL, [MOT_SCOPE]   (optional, DVSA MOT History API)
//   NTFY_TOPIC                                   (optional, push alerts via the free ntfy app)
//   APIFY_TOKEN                                  (optional, Apify sweep of AutoTrader/Gumtree/Facebook – see config.json)
//   ALERTS_EMAIL, ALERTS_APP_PASSWORD            (optional, spare Gmail that receives AutoTrader/Gumtree/MCN alert emails)
import fs from 'node:fs';
import path from 'node:path';
import { readAlerts } from './email-alerts.mjs';
import { sweep } from './apify.mjs';
import { MODELS, extrasFrom, identify, isWholeBikeListing, inferAbs, writeOffFrom, findRegs, fromMotApi, reviewMot, scoreListing, miles, mileageFrom, plausibleMileage } from '../finder/analyse.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA = path.join(ROOT, 'finder/data');
const WORK = path.join(DATA, 'work');
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'finder/config.json'), 'utf8'));
const env = process.env;
fs.mkdirSync(WORK, { recursive: true });

const readJSON = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const writeJSON = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 1));
const sleep = ms => new Promise(r => setTimeout(r, ms));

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
const PARTS = /\b(breaking|spares?|parts? only|for parts|wheel|rim|fairing|seat|screen|exhaust|silencer|mirror|tank|engine only|loom|forks?|shock|caliper|radiator|bracket|panel|manual|keys?|pannier rack|panniers?|top ?box(?:es)?|storage box(?:es)?|luggage|side cases?|tank bags?|tail bags?|crash bars?|covers?|phone holders?|mounts?|engine|gearbox)\b/i;
const WHOLE = /\b(mot|miles|v5|logbook|hpi|ride away|abs|registered|clean|reg)\b/i;

async function fetchPhase() {
  const status = { updated: new Date().toISOString(), status: 'ok', message: '' };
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
  const items = [], photos = [];
  const sources = []; // plain-English status for the app: { name, state: ok|paused|error|off, text }
  let sourceFailures = 0;
  if (!hasEbay) sources.push({ name: 'eBay', state: 'off', text: 'not set up' });
  if (hasEbay) { try { const r = await ebaySearch(); items.push(...r.items); photos.push(...r.photos); notes.push(`${r.items.length} on eBay`); sources.push({ name: 'eBay', state: 'ok', text: `${r.items.length} bikes` }); } catch (e) {
    sourceFailures++; console.log('eBay failed:', e.message); notes.push('eBay failed: ' + e.message.slice(0, 80));
    const reset = (e.message.match(/resets ([0-9T:.-]+Z)/) || [])[1];
    sources.push(/quota|429|rate/i.test(e.message) ? { name: 'eBay', state: 'paused', text: `daily limit reached – resumes ${reset ? new Date(reset).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) : 'tomorrow'}` } : { name: 'eBay', state: 'error', text: 'search failed – retrying next scan' });
  } }
  const state = readJSON(path.join(DATA, 'state.json'), { notified: {}, mot: {} });
  if (hasApify) {
    try {
      const r = await sweep(state, CFG, await locate(CFG.home));
      for (const it of r.items) { items.push(it); if (!it.reg && it.images?.length) photos.push({ id: it.id, urls: it.images.slice(0, 4) }); }
      notes.push(`${r.items.length} from AutoTrader/Gumtree/Facebook (${r.note})`); if (!r.items.length && /FAILED/i.test(r.note || '')) sourceFailures++;
      for (const src of (CFG.apify?.sources || []).filter(x => x.enabled !== false)) {
        const n = r.items.filter(i => i.source === src.key).length, st = state.apifySourceStatus?.[src.key];
        if (r.paused) sources.push({ name: src.name, state: 'paused', text: `${n} saved bikes · new searches paused: ${r.paused}` });
        else if (st && st.status !== 'SUCCEEDED' && !st.kept) sources.push({ name: src.name, state: 'error', text: `${n} saved bikes · last search failed${/limit/i.test(st.error || '') ? ' (Apify allowance used up)' : ''} – retrying later` });
        else sources.push({ name: src.name, state: 'ok', text: `${n} bikes${st?.checkedAt ? ` · searched ${new Date(st.checkedAt).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })}` : ''}` });
      }
      if (r.usage) status.apifyUsage = r.usage;
    } catch (e) { sourceFailures++; console.log('Apify failed:', e.message); notes.push('Apify failed: ' + e.message.slice(0, 80)); sources.push({ name: 'Gumtree & Facebook', state: 'error', text: 'sweep failed – retrying later' }); }
  } else sources.push({ name: 'Gumtree & Facebook', state: 'off', text: 'not set up' });
  if (hasMail) {
    try {
      const r = await readAlerts(state);
      for (const it of r.items) { const loc = !it.distance && it.outcode ? await locate(it.outcode) : null; items.push(it); if (!it.reg && it.images?.length) photos.push({ id: it.id, urls: it.images.slice(0, 3) }); }
      notes.push(`${r.items.length} from email alerts (${r.note})`); sources.push({ name: 'Email alerts', state: 'ok', text: `${r.items.length} bikes` });
    } catch (e) { console.log('Email alerts failed:', e.message); notes.push('Email alerts failed: ' + e.message.slice(0, 80)); sources.push({ name: 'Email alerts', state: 'error', text: 'couldn’t read the inbox – check the app password' }); }
  } else sources.push({ name: 'Email alerts', state: 'off', text: 'not set up (optional)' });
  status.sources = sources;
  writeJSON(path.join(DATA, 'state.json'), state);
  writeJSON(path.join(WORK, 'items.json'), items);
  writeJSON(path.join(WORK, 'photos.json'), photos);
  writeJSON(path.join(WORK, 'status.json'), { ...status, status: (!items.length && sourceFailures) ? 'source-failed' : 'ok', message: notes.join(' · ') });
  writeJSON(path.join(DATA, 'outcodes.json'), outcodeCache);
  console.log(notes.join(' · '), `; ${photos.length} need plate reading`);
}

async function ebaySearch() {
  const token = await ebayToken();
  // Read application-level Browse API quota before searching.
  // getRateLimits uses the client-credentials application token.
  let exhaustedQuota = null;
  try {
    const rateUrl = new URL('https://api.ebay.com/developer/analytics/v1_beta/rate_limit/');
    rateUrl.searchParams.set('api_context', 'buy');
    rateUrl.searchParams.set('api_name', 'browse');
    const rr = await fetch(rateUrl, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    const rateText = await rr.text();
    if (rr.ok) {
      let rateData = null;
      try { rateData = rateText ? JSON.parse(rateText) : null; } catch { rateData = rateText; }
      console.log('eBay Browse API rate limits:', JSON.stringify(rateData).slice(0, 6000) || '(empty response)');
      const browse = (rateData?.rateLimits || [])
        .filter(x => String(x.apiContext).toLowerCase() === 'buy' && String(x.apiName).toLowerCase() === 'browse')
        .flatMap(x => x.resources || [])
        .filter(x => x.name === 'buy.browse')
        .flatMap(x => x.rates || [])
        .sort((a, b) => Number(a.timeWindow || 0) - Number(b.timeWindow || 0))[0];
      if (browse && Number(browse.remaining) <= 0) {
        exhaustedQuota = `Browse API daily quota exhausted (0 remaining of ${browse.limit}; resets ${browse.reset}). Skipping searches to avoid repeated 429s.`;
      }
    } else {
      console.log(`eBay rate-limit diagnostic unavailable: ${rr.status} ${rateText.slice(0, 1000)}`);
    }
  } catch (e) {
    console.log('eBay rate-limit diagnostic failed:', e.message);
  }
  if (exhaustedQuota) throw new Error(exhaustedQuota);
  const H = { Authorization: `Bearer ${token}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB', 'Accept-Language': 'en-GB' };
  const home = await locate(CFG.home);
  // eBay leaves classified ads out unless asked – and most UK motorbikes are listed as classified ads
  const filter = `price:[${CFG.minPrice}..${CFG.maxPrice}],priceCurrency:GBP,itemLocationCountry:GB,buyingOptions:{FIXED_PRICE|AUCTION|BEST_OFFER|CLASSIFIED_AD}`;
  let found = new Map();
  // Search across all eBay categories: genuine motorcycles are sometimes miscategorised.
  // Page through each query so we do not silently stop at the first 100 results.
  const pageSize = Math.min(200, Math.max(50, Number(CFG.ebayPageSize || 100)));
  const maxPages = Math.min(10, Math.max(1, Number(CFG.ebayMaxPages || 4)));
  for (const q of CFG.searches) {
    let queryCount = 0, pagesRead = 0, totalAvailable = null;
    for (let page = 0; page < maxPages; page++) {
      const u = new URL('https://api.ebay.com/buy/browse/v1/item_summary/search');
      u.searchParams.set('q', q);
      u.searchParams.set('category_ids', String((CFG.ebayCategories || ['422'])[0]));
      u.searchParams.set('auto_correct', 'KEYWORD');
      u.searchParams.set('filter', filter);
      u.searchParams.set('limit', String(pageSize));
      u.searchParams.set('offset', String(page * pageSize));
      u.searchParams.set('sort', 'newlyListed');
      const payload = await getJSON(u, { headers: H });
      const res = payload?.itemSummaries || [];
      totalAvailable = Number(payload?.total ?? totalAvailable ?? 0);
      queryCount += res.length;
      pagesRead++;
      // Strictly retain complete motorcycles matching one of the configured models.
      // Category is deliberately not used as a gate: eBay category mistakes are common.
      for (const it of res) {
        if (!isWholeBikeListing(it.title || '')) continue;
        if (!found.has(it.itemId)) found.set(it.itemId, it);
      }
      if (res.length < pageSize || (totalAvailable && (page + 1) * pageSize >= totalAvailable)) break;
      await sleep(250);
    }
    console.log(`${q}: ${queryCount} eBay results read over ${pagesRead} page(s) (reported total: ${totalAvailable ?? 'unknown'})`);
  }
  const prev = readJSON(path.join(DATA, 'listings.json'), { items: [] });
  const prevById = Object.fromEntries((prev.items || []).filter(i => i.source === 'ebay').map(i => [i.id, i]));
  // Prioritise summary-only bikes deferred by the per-scan detail cap. This
  // prevents busy searches from permanently pushing them out of page one.
  const pending = Object.values(prevById)
    .filter(i => i.detailComplete === false && !found.has(i.id))
    .map(i => [i.id, {
      itemId: i.id, title: i.title, itemWebUrl: i.url,
      price: i.price == null ? undefined : { value: String(i.price), currency: 'GBP' },
      image: i.image ? { imageUrl: i.image } : undefined,
      itemCreationDate: i.listed,
      itemLocation: { city: i.location, postalCode: i.outcode },
      seller: { username: i.sellerName },
      buyingOptions: i.priceKind === 'auction' ? ['AUCTION'] : ['FIXED_PRICE'],
    }]);
  if (pending.length) found = new Map([...pending, ...found]);
  const items = [], photos = [];
  let detailCalls = 0, reused = 0, deferredDetails = 0;
  const maxNewDetails = Math.max(1, Number(CFG.ebayMaxNewDetailsPerScan || 250));
  for (const [id, s] of found) {
    const previous = prevById[id];
    // Fully enriched known listings need no item-detail request. Incomplete
    // summary-only records are deliberately retried on later scans.
    if (previous && previous.detailComplete !== false) {
      items.push({
        ...previous,
        title: s.title || previous.title,
        url: s.itemWebUrl || previous.url,
        price: parseFloat(s.price?.value || s.currentBidPrice?.value || 0) || previous.price,
        priceKind: (s.buyingOptions || []).includes('AUCTION') ? 'auction' : (s.buyingOptions || []).includes('CLASSIFIED_AD') ? 'classified' : (s.buyingOptions || []).includes('BEST_OFFER') ? 'offers' : previous.priceKind,
        image: s.image?.imageUrl || previous.image,
        listed: s.itemCreationDate || previous.listed,
        lastSeen: new Date().toISOString(),
      });
      reused++;
      continue;
    }
    if (detailCalls >= maxNewDetails) {
      // Preserve the summary so it can be enriched on a later scan rather than
      // repeatedly losing the same new listings at the top of the search results.
      const model = identify(s.title || '');
      const loc = await locate(s.itemLocation?.postalCode);
      const imgs = [s.image?.imageUrl].filter(Boolean);
      items.push({
        id, source: 'ebay', url: s.itemWebUrl, title: s.title,
        price: parseFloat(s.price?.value || s.currentBidPrice?.value || 0) || null,
        priceKind: (s.buyingOptions || []).includes('AUCTION') ? 'auction' : (s.buyingOptions || []).includes('CLASSIFIED_AD') ? 'classified' : (s.buyingOptions || []).includes('BEST_OFFER') ? 'offers' : 'fixed',
        image: imgs[0] || null, images: imgs,
        location: [s.itemLocation?.city, loc?.area].filter(Boolean)[0] || loc?.outcode || '',
        outcode: loc?.outcode || null,
        distance: home && loc ? Math.round(miles(home, loc)) : null,
        year: null, mileage: null, modelKey: model?.key || null,
        abs: 'unknown', writeOff: null, seller: 'private',
        sellerName: s.seller?.username || '',
        listed: s.itemCreationDate || null,
        firstSeen: previous?.firstSeen || new Date().toISOString(),
        lastSeen: new Date().toISOString(), reg: null, regSource: null,
        desc: '', extras: [], detailComplete: false,
      });
      deferredDetails++;
      continue;
    }
    let d = null;
    try {
      detailCalls++;
      d = await getJSON(`https://api.ebay.com/buy/browse/v1/item/${encodeURIComponent(id)}`, { headers: H });
    } catch (e) { console.log('item failed', id, e.message); }
    const aspects = Object.fromEntries((d?.localizedAspects || []).map(a => [a.name.toLowerCase(), a.value]));
    const asp = (re) => Object.entries(aspects).find(([k]) => re.test(k))?.[1];
    const desc = String(d?.description || d?.shortDescription || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
    const text = `${s.title} ${desc} ${Object.entries(aspects).map(([k, v]) => k + ': ' + v).join(' ')}`;
    const year = parseInt(asp(/year/) || (s.title.match(/\b(19[89]\d|20[0-2]\d)\b/) || [])[1]) || null;
    const mileage = plausibleMileage(parseInt(String(asp(/mileage/) || '').replace(/[^\d]/g, '')) || mileageFrom(s.title, desc), year);
    const model = identify(s.title + ' ' + (asp(/model/) || ''), year);
    const loc = await locate(s.itemLocation?.postalCode || d?.itemLocation?.postalCode);
    const regsInText = findRegs(text);
    const imgs = [d?.image?.imageUrl || s.image?.imageUrl, ...((d?.additionalImages || s.additionalImages || []).map(x => x.imageUrl))].filter(Boolean);
    const price = parseFloat(s.price?.value || s.currentBidPrice?.value || 0) || null;
    const item = {
      id, source: 'ebay', url: s.itemWebUrl, title: s.title, price,
      priceKind: (s.buyingOptions || []).includes('AUCTION') ? 'auction' : (s.buyingOptions || []).includes('CLASSIFIED_AD') ? 'classified' : (s.buyingOptions || []).includes('BEST_OFFER') ? 'offers' : 'fixed',
      image: imgs[0] || null, images: imgs.slice(0, 8),
      location: [s.itemLocation?.city, loc?.area].filter(Boolean)[0] || loc?.outcode || '', outcode: loc?.outcode || null,
      distance: home && loc ? Math.round(miles(home, loc)) : null,
      year, mileage, modelKey: model?.key || null,
      abs: inferAbs(text, model, year), writeOff: writeOffFrom(text),
      seller: d?.sellerLegalInfo || d?.seller?.sellerAccountType === 'BUSINESS' ? 'dealer' : 'private', sellerName: s.seller?.username || '',
      listed: s.itemCreationDate || d?.itemCreationDate || null,
      firstSeen: new Date().toISOString(),
      lastSeen: new Date().toISOString(),
      reg: regsInText[0] || null, regSource: regsInText[0] ? 'advert text' : null,
      desc: desc.slice(0, 1200), extras: extrasFrom(text), detailComplete: !!d,
    };
    if (!item.reg && imgs.length) photos.push({ id, urls: imgs.slice(0, 6) });
    items.push(item);
    await sleep(150);
  }
  // Keep previously known bikes for up to 7 days when they fall outside the
  // latest-results window; this avoids making them disappear between scans.
  const retainedCutoff = Date.now() - 7 * 864e5;
  const currentIds = new Set(items.map(i => i.id));
  for (const old of Object.values(prevById)) {
    if (!currentIds.has(old.id) && Date.parse(old.lastSeen || old.listed || old.firstSeen || 0) >= retainedCutoff) {
      items.push(old);
    }
  }
  console.log(`eBay incremental scan: ${found.size} unique results; ${reused} known listings reused; ${detailCalls} detail calls; ${deferredDetails} new listings deferred for later enrichment; ${items.length - found.size} older listings retained`);
  return { items, photos };
}


// ---------- DVSA MOT History API (optional) ----------
let motToken = null;
async function motLookup(reg) {
  if (!env.MOT_CLIENT_ID || !env.MOT_CLIENT_SECRET || !env.MOT_API_KEY || !env.MOT_TOKEN_URL) return null;
  if (!motToken) {
    const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: env.MOT_CLIENT_ID, client_secret: env.MOT_CLIENT_SECRET, scope: env.MOT_SCOPE || 'https://tapi.dvsa.gov.uk/.default' });
    motToken = (await getJSON(env.MOT_TOKEN_URL, { method: 'POST', body })).access_token;
  }
  const j = await getJSON(`https://history.mot.api.gov.uk/v1/trade/vehicles/registration/${encodeURIComponent(reg)}`, { headers: { Authorization: `Bearer ${motToken}`, 'X-API-Key': env.MOT_API_KEY } });
  return j ? fromMotApi(j) : null;
}

// ---------- push alerts (ntfy.sh) ----------
async function notify(it, sc) {
  if (!env.NTFY_TOPIC) return;
  const lines = [`£${it.price?.toLocaleString('en-GB')} · ${it.year || '?'} · ${it.mileage ? it.mileage.toLocaleString('en-GB') + ' mi' : 'mileage ?'} · ${it.distance != null ? it.distance + ' mi away' : ''}`,
    ...sc.reasons.slice(0, 3).map(([p, t]) => `${p >= 0 ? '+' : '−'} ${t}`)];
  await fetch(`https://ntfy.sh/${encodeURIComponent(env.NTFY_TOPIC)}`, {
    method: 'POST', body: lines.join('\n'),
    headers: { Title: `${sc.score}/100 (fit ${sc.fit.score}, deal ${sc.deal.score}) ${it.sourceName || 'eBay'}: ${it.title}`.slice(0, 120).replace(/[^\x20-\x7E]/g, ''), Click: it.url, Tags: 'motorcycle', Priority: sc.score >= 75 ? '4' : '3', ...(it.image ? { Attach: it.image } : {}) },
  }).catch(e => console.log('ntfy failed', e.message));
}

async function buildPhase() {
  let items = readJSON(path.join(WORK, 'items.json'), []);
  const plates = readJSON(path.join(WORK, 'plates.json'), {});
  const searchRadius = Number(CFG.searchRadiusMiles || 100);
  const beforeRadius = items.length;
  items = items.filter(it => isWholeBikeListing(it.title) && (it.distance == null || it.distance <= searchRadius));
  console.log(`Radius filter: ${items.length}/${beforeRadius} listings within ${searchRadius} miles or distance unknown`);
  const status = readJSON(path.join(WORK, 'status.json'), { status: 'ok' });
  const state = readJSON(path.join(DATA, 'state.json'), { notified: {}, mot: {} });
  const prev = readJSON(path.join(DATA, 'listings.json'), { items: [] });
  if (status.status === 'needs-keys') { writeJSON(path.join(DATA, 'listings.json'), { ...status, items: prev.items || [] }); return; }
  if (status.status === 'source-failed' && !(readJSON(path.join(WORK, 'items.json'), []).length)) {
    writeJSON(path.join(DATA, 'listings.json'), { ...prev, status: 'source-failed', message: status.message, sources: status.sources, apifyUsage: status.apifyUsage, lastAttempt: status.updated, items: prev.items || [], count: (prev.items || []).length });
    console.log(`All listing sources failed; retained ${ (prev.items || []).length } previous listings.`);
    return;
  }
  let motCalls = 0;
  // the same bike listed on several sites: keep one, note the others
  const byKey = new Map();
  for (const it of items) {
    const k = it.reg || (it.modelKey && it.price && it.year ? `${it.modelKey}|${it.price}|${it.year}` : it.id);
    const prevIt = byKey.get(k);
    if (prevIt) { (prevIt.alsoOn ||= []).push({ source: it.sourceName || it.source, url: it.url }); it._dupe = true; } else byKey.set(k, it);
  }
  for (let i = items.length - 1; i >= 0; i--) if (items[i]._dupe) items.splice(i, 1);
  for (const it of items) {
    it.mileage = plausibleMileage(it.mileage, it.year);
    if (!it.reg && plates[it.id]) { it.reg = plates[it.id].reg; it.regSource = `photo (${Math.round(plates[it.id].confidence * 100)}% sure)`; }
    if (it.reg) {
      const cached = state.mot[it.reg];
      const fresh = cached && (Date.now() - new Date(cached.at)) < 7 * 864e5;
      if (fresh) it.mot = cached.data;
      else if (motCalls < 200) {
        try { const m = await motLookup(it.reg); motCalls++; if (m) { it.mot = m; state.mot[it.reg] = { at: new Date().toISOString(), data: m }; } } catch (e) { console.log('MOT lookup failed', it.reg, e.message); }
      }
      if (it.mot && it.year == null && it.mot.firstReg) it.year = +it.mot.firstReg.slice(0, 4);
    }
    const rv = it.mot ? reviewMot(it.mot) : null;
    const sc = scoreListing(it, rv, CFG.requirements);
    it.score = sc.score; it.verdict = sc.verdict; it.fit = sc.fit.score; it.deal = sc.deal.score;
    const budget = Number(CFG.requirements?.budget ?? CFG.maxPrice ?? 2500);
    const shortlistReasons = [];
    if (it.price == null) shortlistReasons.push('Price not confirmed');
    else if (it.price > budget) shortlistReasons.push(`Over £${budget.toLocaleString('en-GB')} budget`);
    if (CFG.requirements?.absRequired && it.abs === 'no') shortlistReasons.push('No ABS');
    else if (CFG.requirements?.absRequired && it.abs !== 'yes') shortlistReasons.push(it.abs === 'likely' ? 'ABS likely – verify before purchase' : 'ABS not stated – ask seller');
    if (sc.fit.score < (CFG.requirements?.minFit ?? 65)) shortlistReasons.push('Below minimum fit score');
    if (it.writeOff) shortlistReasons.push('Write-off history flagged');
    it.shortlistEligible = !shortlistReasons.includes('No ABS') && !shortlistReasons.some(x => x.startsWith('Over £')) && !shortlistReasons.includes('Price not confirmed') && !shortlistReasons.includes('Below minimum fit score') && !shortlistReasons.includes('Write-off history flagged');
    it.shortlistReasons = shortlistReasons;
    if (it.shortlistEligible && sc.score >= CFG.notifyMin && !state.notified[it.id]) { await notify(it, sc); state.notified[it.id] = new Date().toISOString(); }
  }
  // tidy state: forget MOT cache entries older than 60 days
  for (const [r, v] of Object.entries(state.mot)) if (Date.now() - new Date(v.at) > 60 * 864e5) delete state.mot[r];
  items.sort((a, b) => {
    const eligible = Number(!!b.shortlistEligible) - Number(!!a.shortlistEligible);
    if (eligible) return eligible;
    const dateA = Date.parse(a.listed || a.firstSeen || 0) || 0;
    const dateB = Date.parse(b.listed || b.firstSeen || 0) || 0;
    return dateB - dateA || b.score - a.score;
  });
  writeJSON(path.join(DATA, 'listings.json'), { ...status, updated: new Date().toISOString(), motApi: !!env.MOT_API_KEY, count: items.length, items });
  writeJSON(path.join(DATA, 'state.json'), state);
  console.log(`Wrote ${items.length} listings (${items.filter(i => i.reg).length} with regs, ${items.filter(i => i.mot).length} with MOT history)`);
}

const phase = process.argv[2];
if (phase === 'fetch') await fetchPhase();
else if (phase === 'build') await buildPhase();
else { console.log('usage: node tools/finder.mjs fetch|build'); process.exit(1); }
