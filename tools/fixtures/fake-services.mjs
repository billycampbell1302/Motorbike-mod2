// Stand-ins for eBay, postcodes.io, Apify and DVLA, used by scanner.test.mjs (node --import)
import fs from 'node:fs';
const day = n => new Date(Date.now() + n * 864e5).toISOString();
const S = (id, title, price, pc, extra = {}) => ({ itemId: id, title, itemWebUrl: `https://www.ebay.co.uk/itm/${id}`, price: { value: String(price), currency: 'GBP' }, buyingOptions: ['CLASSIFIED_AD'], image: { imageUrl: `https://i.ebayimg.com/${id}.jpg` }, itemCreationDate: day(-5), itemLocation: { city: 'Town', postalCode: pc }, seller: { username: `seller-${id}` }, ...extra });
const comps = [1700, 1800, 1900, 2000, 2100, 2200, 3900].map((p, i) => S(`far${i}`, `Honda CBF1000 200${6 + (i % 3)}`, p, 'NE1***'));
const search = {
  'honda cbf1000': [S('cbf1', 'Honda CBF1000 ABS 2008', 1500, 'CO1***', { seller: { username: 'manybikes' } }), S('dep', 'Honda CBF 1000, ABS, 2007.', 1499, 'CM1***', { seller: { username: 'manybikes' } }), S('parts', 'Exhaust Honda CBF1000 2006-2010', 90, 'CO1***'), ...comps],
  'honda nc750x': [S('nc1', 'honda nc750x 2014', 2150, 'IP1***'), S('ncfar', 'Honda NC750X 2015', 2000, 'NE1***')],
  'suzuki sv650': [S('sv1', 'Suzuki Sv650 Gen1', 1500, 'CO2***'), S('auc', 'Suzuki SV650 2008', 400, 'CO2***', { buyingOptions: ['AUCTION'] })],
};
const detail = {
  cbf1: { description: '<style>a,b{margin:0;padding:0}</style><p>Lovely bike.<br>MOT until July next year</p><p>Call 07123 456789</p>', localizedAspects: [{ name: 'Year', value: '2008' }, { name: 'Mileage', value: '21,350' }, { name: 'Model', value: 'CBF1000' }], itemEndDate: day(20) },
  dep: { description: 'DEPOSIT NOW TAKEN AND PENDING DELIVERY', localizedAspects: [{ name: 'Year', value: '2007' }] },
  nc1: { description: 'Rebuilt front suspension less than 2000 miles ago. MOT expires in December next year', localizedAspects: [{ name: 'Year', value: '2014' }] },
  sv1: { description: 'it was unfortunately a cat D back in 2004. I’ve only done around 400 miles on it. It has done just over 17k miles', localizedAspects: [] },
  auc: { description: '20,000 miles', localizedAspects: [] },
  gone: { itemId: 'gone', title: 'Honda CBF600 2006', price: { value: '1200' }, itemEndDate: day(-1) },
  still: { itemId: 'still', title: 'Honda CBF600 2007', price: { value: '1250' }, itemEndDate: day(9), estimatedAvailabilities: [{ estimatedAvailabilityStatus: 'IN_STOCK' }] },
};
const OUT = { CO1: [51.89, 0.9], CO2: [51.87, 0.92], CO5: [51.81, 0.75], CM1: [51.73, 0.47], IP1: [52.05, 1.15], NE1: [54.97, -1.61] };
const log = []; const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(String(url)); log.push(`${opts.method || 'GET'} ${u.hostname}${u.pathname}${u.searchParams.get('q') ? ' q=' + u.searchParams.get('q') : ''}`);
  if (process.env.FAKE_LOG) fs.writeFileSync(process.env.FAKE_LOG, log.join('\n'));
  if (u.pathname.includes('oauth2/token')) return json({ access_token: 'x' });
  if (u.pathname.includes('rate_limit')) return json({ rateLimits: [{ apiContext: 'buy', apiName: 'browse', resources: [{ name: 'buy.browse', rates: [{ limit: 5000, remaining: process.env.FAKE_QUOTA ?? 4000, reset: day(1), timeWindow: 86400 }] }] }] });
  if (u.pathname.endsWith('/item_summary/search')) { if (u.searchParams.get('q') === process.env.FAKE_BAD_SEARCH) return json({ errors: ['x'] }, 400); const l = search[u.searchParams.get('q')] || []; return json({ total: l.length, itemSummaries: l }); }
  if (u.pathname.includes('/buy/browse/v1/item/')) { const d = detail[decodeURIComponent(u.pathname.split('/').pop())]; return d ? json(d) : json({}, 404); }
  if (u.hostname === 'api.postcodes.io') { const c = u.pathname.split('/').pop(); return OUT[c] ? json({ result: { latitude: OUT[c][0], longitude: OUT[c][1], admin_district: [c] } }) : json({ result: null }, 404); }
  if (u.hostname === 'api.apify.com') return json({ data: { current: { monthlyUsageUsd: 5.01 }, limits: { maxMonthlyUsageUsd: 5 }, monthlyUsageCycle: { startAt: day(-3), endAt: day(28) } } });
  if (u.hostname.includes('driver-vehicle-licensing')) { const r = JSON.parse(opts.body).registrationNumber; return r === 'AB08CDE' ? json({ make: 'HONDA', yearOfManufacture: 2008, engineCapacity: 998, motExpiryDate: day(200).slice(0, 10), motStatus: 'Valid', dateOfLastV5CIssued: day(-30).slice(0, 10) }) : r === 'AB09CDE' ? json({ make: 'FORD', yearOfManufacture: 2009, engineCapacity: 1560 }) : json({}, 404); }
  throw new Error('unexpected request in test: ' + u);
};
