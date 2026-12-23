// End-to-end test of the scanner against stand-in services. Run: node --test tools/scanner.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ENGINE } from '../finder/analyse.js';
import { normalise, motHistories } from './apify.mjs';
import { ebayEnded, applyDvla, publicListing } from './finder.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const run = (dir, phase, env = {}) => { const r = spawnSync(process.execPath, ['--import', path.join(HERE, 'fixtures/fake-services.mjs'), path.join(HERE, 'finder.mjs'), phase], { encoding: 'utf8', env: { PATH: process.env.PATH, MOTOSCOUT_DATA: dir, FAKE_LOG: path.join(dir, 'log.txt'), EBAY_CLIENT_ID: 'a', EBAY_CLIENT_SECRET: 'b', APIFY_TOKEN: 'c', ...env } }); assert.equal(r.status, 0, r.stderr + r.stdout); return r.stdout; };
const read = (dir, f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const fresh = (listings = [], state = {}) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'moto-')); fs.writeFileSync(path.join(d, 'listings.json'), JSON.stringify({ items: listings })); fs.writeFileSync(path.join(d, 'state.json'), JSON.stringify({ seededFromHistory: 'x', ...state })); return d; };
const now = new Date().toISOString();
const old = (id, extra = {}) => ({ id, source: 'ebay', title: 'Honda CBF600 2006', price: 1200, desc: '20,000 miles', detailComplete: true, ev: ENGINE, lastSeen: now, firstSeen: now, distance: 20, ...extra });
const fb = (id, o) => ({ id, source: 'facebook', sourceName: 'Facebook', url: 'https://facebook.com/' + id, seller: 'private', sellerName: 'Jane Private', firstSeen: now, lastSeen: now, distance: 20, distanceCalc: true, plateRead: true, images: [], ...o });

test('a full scan: finds, reads, prices and scores', () => {
  const dir = fresh([old('gone'), old('still', { title: 'Honda CBF600 2007', price: 1300 })], { apifyItems: { f1: fb('f1', { title: '2012 Honda NC700', desc: '2012 Honda NC700X, 43,921 miles, call me on 07123 456 789 or jane@example.com', price: 2350 }), f2: fb('f2', { title: '2000 Bateson deauville', desc: 'trailer', price: 900 }), f3: fb('f3', { title: '2008 Honda CBF600', desc: 'nice', price: 1500, plates: [{ reg: 'AB09CDE', confidence: .95 }], distance: 300 }) } });
  const out = run(dir, 'fetch'); run(dir, 'build');
  const j = read(dir, 'listings.json'), by = Object.fromEntries(j.items.map(i => [i.id, i]));
  assert.deepEqual(Object.keys(by).sort(), ['auc', 'cbf1', 'dep', 'f1', 'nc1', 'still', 'sv1'], out);
  // read from the real page, not the style sheet
  assert.equal(by.cbf1.mileage, 21350); assert.equal(by.cbf1.abs, 'yes'); assert.ok(by.cbf1.motAd.until); assert.match(by.cbf1.desc, /^Lovely bike/);
  // compared with six similar adverts from the whole country, itself and the outlier left out
  assert.equal(by.cbf1.market.n >= 6, true); assert.ok(by.cbf1.market.mid >= 1800 && by.cbf1.market.mid <= 2100, JSON.stringify(by.cbf1.market));
  assert.equal(by.cbf1.sellerBikes, 2);
  assert.equal(by.dep.verdict, 'Deposit taken'); assert.equal(by.dep.shortlistEligible, false);
  assert.equal(by.nc1.mileage, undefined); assert.equal(by.nc1.abs, 'standard');
  assert.equal(by.sv1.mileage, 17000); assert.equal(by.sv1.writeOff, 'D'); assert.equal(by.sv1.abs, 'no');
  assert.equal(by.f1.modelKey, 'ncx', 'a short Facebook title is no longer thrown away');
  assert.equal(by.still.price, 1250, 'missing from the search but still live: kept and updated');
  assert.equal(by.still.priceDrop, undefined);
  // nothing private is published
  const text = JSON.stringify(j); assert.ok(!/Jane Private|07123|example\.com/.test(text));
  const market = read(dir, 'market.json'); assert.ok(market.rows.length >= 9); assert.ok(!JSON.stringify(market).includes('auc'));
  const calls = fs.readFileSync(path.join(dir, 'log.txt'), 'utf8');
  assert.ok(!calls.includes('item/far'), 'no detail calls are spent on far-away bikes');
});

test('a second scan reuses what it knows and spots price drops', () => {
  const dir = fresh(); run(dir, 'fetch'); run(dir, 'build');
  const s = read(dir, 'state.json'); s.prices.cbf1 = [{ d: '2026-12-01', p: 1700 }]; fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(s)); fs.rmSync(path.join(dir, 'work'), { recursive: true });
  run(dir, 'fetch'); const log = fs.readFileSync(path.join(dir, 'log.txt'), 'utf8'); run(dir, 'build');
  assert.ok(!/item\/(cbf1|nc1|sv1)/.test(log), 'known bikes cost no extra calls');
  const b = read(dir, 'listings.json').items.find(i => i.id === 'cbf1');
  assert.equal(b.priceDrop, 200); assert.equal(b.mileage, 21350); assert.equal(b.year, 2008);
});

test('eBay trouble never empties the list', () => {
  const dir = fresh([old('still')]); run(dir, 'fetch', { FAKE_QUOTA: '0' }); run(dir, 'build');
  const j = read(dir, 'listings.json'); assert.equal(j.items.length, 1); assert.equal(j.sources.find(s => s.name === 'eBay').state, 'paused');
  const d2 = fresh(); run(d2, 'fetch', { FAKE_BAD_SEARCH: 'suzuki sv650' }); run(d2, 'build');
  assert.ok(read(d2, 'listings.json').items.some(i => i.id === 'cbf1'), 'one failed search doesn’t lose the others');
});

test('ended adverts are recognised although eBay still answers', () => {
  assert.equal(ebayEnded(null), true);
  assert.equal(ebayEnded({ itemEndDate: '2020-01-01T00:00:00Z' }), true);
  assert.equal(ebayEnded({ estimatedAvailabilities: [{ estimatedAvailabilityStatus: 'OUT_OF_STOCK' }] }), true);
  assert.equal(ebayEnded({ estimatedAvailabilities: [{ estimatedAvailabilityStatus: 'IN_STOCK' }] }), false);
  assert.equal(ebayEnded({}), false, 'not known to have ended: keep it');
});

test('DVLA: confirms a plate, or throws out another vehicle’s', () => {
  const it = { modelKey: 'cbf1000', reg: 'AB08CDE', regSource: 'photo (99% sure)', seller: 'private', flags: [] };
  const ok = applyDvla(it, { make: 'HONDA', year: 2008, cc: 998, mot: new Date(Date.now() + 2e10).toISOString().slice(0, 10), v5: new Date(Date.now() - 2e9).toISOString().slice(0, 10) });
  assert.equal(ok.regOk, true); assert.equal(ok.motAd.official, true); assert.ok(ok.flags.some(f => f.k === 'newv5'));
  const no = applyDvla(it, { make: 'FORD', year: 2009, cc: 1560 }); assert.equal(no.reg, null); assert.match(no.regNote, /another vehicle/);
  const dir = fresh([], { apifyItems: { a: fb('a', { title: '2008 Honda CBF1000 ABS', desc: '20,000 miles', price: 1500, plates: [{ reg: 'AB08CDE', confidence: .97, n: 2 }] }) } });
  run(dir, 'fetch', { DVLA_API_KEY: 'k' }); run(dir, 'build', { DVLA_API_KEY: 'k' });
  const a = read(dir, 'listings.json').items.find(i => i.id === 'a'); assert.equal(a.reg, 'AB08CDE'); assert.equal(a.regOk, true);
});

test('MOT histories: only inside the free allowance, and read into the app’s format', async () => {
  const cfg = { apify: { monthlyBudgetUsd: 4.5, mot: { enabled: true, actor: 'x/y', monthlyUsd: 0.6 } } }, env = { APIFY_TOKEN: 't' }; let ran = 0;
  const fake = async (src, input) => { ran++; assert.deepEqual(input.registrations, ['AB08CDE', 'ZZ08ZZZ']); return { items: [
    { registration: 'AB08CDE', found: true, make: 'HONDA', model: 'CBF1000', firstUsedDate: '2008-04-01', engineSizeCc: 998, motExpiryDate: '2027-07-31', hasOutstandingRecall: 'No', motTests: [{ completedDate: '2026-07-30', testResult: 'PASSED', expiryDate: '2027-07-31', odometerValue: '21000', odometerUnit: 'MI', odometerResultType: 'READ', defects: [{ type: 'ADVISORY', text: 'Rear tyre worn close to the legal limit', dangerous: false }] }] },
    { registration: 'ZZ08ZZZ', found: false, lookupStatus: 'not-found' }] }; };
  assert.deepEqual(await motHistories(['AB08CDE'], { apifyUsage: { used: 5.01, resetAt: '2027-01-20' } }, cfg, env, fake), {}, 'allowance used up: nothing runs');
  assert.deepEqual(await motHistories(['AB08CDE'], {}, cfg, env, fake), {}, 'spend unknown: nothing runs');
  assert.equal(ran, 0);
  const state = { apifyUsage: { used: 1, resetAt: '2027-02-20' } }, got = await motHistories(['AB08CDE', 'ZZ08ZZZ'], state, cfg, env, fake);
  assert.equal(got.ZZ08ZZZ, null); assert.equal(got.AB08CDE.tests[0].mileage, 21000); assert.equal(got.AB08CDE.tests[0].result, 'PASS'); assert.equal(got.AB08CDE.motExpiry, '2027-07-31'); assert.equal(got.AB08CDE.tests[0].items[0].type, 'advisory');
  assert.equal(state.motSpend.usd, 0.003);
});

test('Gumtree’s own figures: the real mileage, not its estimate', () => {
  const it = normalise({ url: 'https://www.gumtree.com/p/motorbikes/suzuki/123', title: 'Suzuki DL650 2007', price: '£1,795', attributes: [{ name: 'Estimated Mileage', value: '20198' }, { name: 'Mileage', value: '19733', unit: 'miles' }, { name: 'Year', value: '2007' }, { name: 'MIAFTR Damage', value: 'D' }] }, { key: 'gumtree', name: 'Gumtree' });
  assert.deepEqual(it.given, { year: 2007, mileage: 19733 }); assert.match(it.desc, /MIAFTR Damage: D/); assert.equal(it.modelKey, 'vstrom650');
});

test('names, phone numbers and emails of private sellers stay out of the public file', () => {
  const p = publicListing({ id: 'a', source: 'facebook', seller: 'private', sellerName: 'Jane', title: 'Bike 07123 456789', desc: 'ring +44 7123 456789 or 07123-456-789, a@b.co', plates: [1], lat: 1, lon: 2, images: [] });
  assert.ok(!/Jane|7123|a@b/.test(JSON.stringify(p))); assert.equal(p.plates, undefined); assert.equal(p.lat, undefined);
  assert.equal(publicListing({ source: 'ebay', seller: 'private', sellerName: 'user1' }).sellerName, 'user1', 'needed by the eBay account-deletion service');
});
