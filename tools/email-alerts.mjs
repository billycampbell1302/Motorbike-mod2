// Reads saved-search alert emails (AutoTrader, Gumtree, MCN Bikes For Sale, Facebook, dealers…)
// from a spare Gmail inbox and turns each bike in them into a listing for Bike Finder.
// Secrets: ALERTS_EMAIL, ALERTS_APP_PASSWORD (a Gmail "app password"), optional ALERTS_IMAP_HOST.
import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import { mileageFrom, identify, isWholeBikeListing, inferAbs, writeOffFrom, findRegs, extrasFrom } from '../finder/analyse.js';

export const PLATFORMS = [
  { key: 'autotrader', name: 'AutoTrader', host: /autotrader\.co\.uk/i, item: /autotrader\.co\.uk\/(bike|motorbike)-details\/\d+|autotrader\.co\.uk\/.*\/\d{12,}/i },
  { key: 'gumtree', name: 'Gumtree', host: /gumtree\.com/i, item: /gumtree\.com\/p\/[^?#]+\/\d+/i },
  { key: 'mcn', name: 'MCN', host: /motorcyclenews\.com/i, item: /motorcyclenews\.com\/bikes-for-sale\/[^?#]+\/\d+/i },
  { key: 'facebook', name: 'Facebook', host: /facebook(mail)?\.com/i, item: /facebook\.com\/marketplace\/item\/\d+/i },
  { key: 'ebay', name: 'eBay', host: /ebay\.co\.uk/i, item: /ebay\.co\.uk\/itm\/\d+/i },
];
const platformOf = (s) => PLATFORMS.find(p => p.host.test(s || '')) || null;
const PRICE = /£\s?(\d{1,3}(?:,\d{3})+|\d{3,6})(?!\s*(?:off|cashback|voucher|deposit|p\/m|pm|per month|a month|\/month))/i;
const JUNK = /unsubscribe|privacy|manage (your )?alerts|terms|cookie|download the app|view in browser|finance from|per month/i;

const hash = s => createHash('sha1').update(s).digest('hex').slice(0, 12);

async function resolve(url) {
  // follow tracking redirects (like a click) to get the real advert link
  let u = url;
  for (let i = 0; i < 6; i++) {
    if (PLATFORMS.some(p => p.item.test(u))) return u.split(/[?#]/)[0];
    try {
      const r = await fetch(u, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (bike-finder alert reader)' }, signal: AbortSignal.timeout(8000) });
      const loc = r.headers.get('location');
      if (!loc) break;
      u = new URL(loc, u).toString();
    } catch { break; }
  }
  return u.split('#')[0];
}

// Pull listings out of one alert email's HTML
export function parseAlertHtml(html, meta = {}) {
  const $ = cheerio.load(String(html || '').replace(/<(br|\/p|\/div|\/td|\/th|\/tr|\/li|\/h\d|\/span|\/b|\/strong|\/a)\b[^>]*>/gi, ' $&'));
  const plat = platformOf(meta.from) || platformOf(html);
  const out = [], seenBlocks = new Set();
  $('a[href]').each((_, a) => {
    const href = $(a).attr('href') || '';
    if (!/^https?:/i.test(href) || JUNK.test($(a).text())) return;
    // climb to the smallest ancestor that looks like one listing (has a price, not the whole email)
    let el = $(a), block = null;
    for (let i = 0; i < 8 && el.length; i++) {
      const t = el.text().replace(/\s+/g, ' ').trim();
      if (t.length > 700 || (t.match(/£\s?\d/g) || []).length > 1) break; // grown past one listing
      if (PRICE.test(t)) { block = el; break; }
      el = el.parent();
    }
    if (!block) return;
    const text = block.text().replace(/\s+/g, ' ').trim();
    if (seenBlocks.has(text)) { // same listing, more links – keep the best (direct item) link
      const prev = out.find(o => o.text === text);
      if (prev && PLATFORMS.some(p => p.item.test(href)) && !PLATFORMS.some(p => p.item.test(prev.link))) prev.link = href;
      return;
    }
    const model = identify($(a).text().trim() || text);
    const year = parseInt((text.match(/\b(19[89]\d|20[0-2]\d)\b/) || [])[1]) || null;
    const mil = text.match(/(\d{1,3}(?:,\d{3})+|\d{2,6})\s*(?:miles|mi\b)(?!\s*(?:away|from|radius))/i);
    if (!model) return; // not a bike block (banners, offers…)
    seenBlocks.add(text);
    const lines = block.find('*').addBack().contents().filter((_, n) => n.type === 'text').map((_, n) => $(n).text().trim()).get().filter(Boolean);
    const titleLine = lines.find(l => identify(l) && l.length < 140) || $(a).text().trim() || lines[0] || text.slice(0, 90);
    const dist = text.match(/(\d+(?:\.\d+)?)\s*(?:miles?|mi)\s*(?:away|from you|from [A-Z]{1,2}\d)/i);
    const img = block.find('img[src]').map((_, i) => $(i).attr('src')).get().find(s => /^https?:/.test(s) && !/logo|icon|spacer|pixel|track/i.test(s)) || null;
    out.push({
      text, link: href, title: titleLine.replace(/\s+/g, ' ').slice(0, 140),
      price: parseInt(String(text.match(PRICE)?.[1] || '').replace(/,/g, '')) || null,
      year, mileage: mil ? parseInt(mil[1].replace(/,/g, '')) : null,
      distance: dist ? Math.round(+dist[1]) : null, image: img, platform: plat?.key || null,
    });
  });
  return out;
}

export async function readAlerts(state, env = process.env, deps = {}) {
  if (!env.ALERTS_EMAIL || !env.ALERTS_APP_PASSWORD) return { items: [], note: null };
  const { ImapFlow } = deps.ImapFlow ? deps : await import('imapflow');
  const { simpleParser } = await import('mailparser');
  state.emailSeen ||= {}; state.emailItems ||= {};
  const client = new ImapFlow({ host: env.ALERTS_IMAP_HOST || 'imap.gmail.com', port: 993, secure: true, auth: { user: env.ALERTS_EMAIL, pass: env.ALERTS_APP_PASSWORD.replace(/\s/g, '') }, logger: false });
  await client.connect();
  let read = 0, found = 0;
  const lock = await client.getMailboxLock('INBOX');
  try {
    const since = new Date(Date.now() - 14 * 864e5);
    const uids = (await client.search({ since }, { uid: true })) || [];
    if (uids.length)     for await (const msg of client.fetch(uids, { envelope: true, source: true }, { uid: true })) {
      const mid = msg.envelope?.messageId || `uid-${msg.uid}`;
      if (state.emailSeen[mid]) continue;
      const mail = await simpleParser(msg.source);
      const from = mail.from?.text || '';
      const html = mail.html || mail.textAsHtml || '';
      const date = (mail.date || new Date()).toISOString();
      const blocks = parseAlertHtml(html, { from });
      read++;
      for (const b of blocks) {
        const url = await resolve(b.link);
        const plat = PLATFORMS.find(p => p.item.test(url) || p.host.test(url)) || PLATFORMS.find(p => p.key === b.platform) || null;
        const id = 'em-' + hash(url.includes('?') && !plat ? b.title + b.price : url);
        if (state.emailItems[id]) { state.emailItems[id].lastSeen = date; continue; }
        const model = identify(b.title);\n        if (!isWholeBikeListing(b.title)) continue;
        const regs = findRegs(b.text);
        state.emailItems[id] = {
          id, source: plat?.key || 'email', sourceName: plat?.name || 'Email alert', url, title: b.title, price: b.price,
          priceKind: 'fixed', image: b.image, images: b.image ? [b.image] : [], location: '', outcode: null, distance: b.distance,
          year: b.year, mileage: b.mileage ?? mileageFrom(b.title, b.text), modelKey: model?.key || null, abs: inferAbs(b.text, model, b.year), writeOff: writeOffFrom(b.text),
          seller: /dealer|motorcycles ltd|trade/i.test(b.text) ? 'dealer' : 'private', sellerName: '', listed: date, firstSeen: date, lastSeen: date,
          reg: regs[0] || null, regSource: regs[0] ? 'alert text' : null, desc: b.text.slice(0, 600), extras: extrasFrom(b.text),
        };
        found++;
      }
      state.emailSeen[mid] = date;
    }
  } finally { lock.release(); await client.logout().catch(() => {}); }
  // forget alerts older than 30 days, and processed-message markers older than 20 days
  for (const [id, it] of Object.entries(state.emailItems)) if (Date.now() - new Date(it.lastSeen || it.firstSeen) > 30 * 864e5) delete state.emailItems[id];
  for (const [k, d] of Object.entries(state.emailSeen)) if (Date.now() - new Date(d) > 20 * 864e5) delete state.emailSeen[k];
  return { items: Object.values(state.emailItems), note: `${read} new alert emails, ${found} new bikes` };
}
