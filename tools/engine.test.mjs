// Regression tests for the advert reader and scoring engine. Run: node --test tools/engine.test.mjs
// Most cases are taken from real adverts (names, phone numbers and full plates of private sellers left out).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../finder/analyse.js';

const NOW = new Date('2026-12-23T12:00:00Z');
const read = (l) => A.enrich({ id: 't', source: 'test', price: 1800, ...l }, { now: NOW });
const each = (rows, fn) => { for (const r of rows) fn(...r); };

test('whole bikes are kept, parts and trailers are not', () => {
  each([
    ['2007 HONDA CBF1000 ** GRAB RAIL - ABS - CRASH BUNGS - 12 MONTH MOT **', true],
    ['Suzuki V-Strom 650 2009, crash bars, heated grips, 12 months MOT', true],
    ['Suzuki DL650 V-Strom GT with Givi panniers and top box', true],
    ['Honda NC700X DCT ABS ** 12 Months MOT - Spot Lights - HISS **', true],
    ['Kawasaki Versys 650 2012 low miles', true],
    ['Honda Deauville.Nt700 2011 47k only 2 owners', true],
    ['2007 Suzuki DL650 AK7 GT V-Strom', true],
    ['Honda Deauville 700 ABS 2009 panniers', true],
    ['Honda CBF 1000, ABS, 2007.', true],
    ['2011 Suzuki Vstrom650', true],
    ['2000 Bateson deauville', false],
    ['Jaguar XJ6 1996', false],
    ['Givi panniers fits Suzuki DL650 V-Strom', false],
    ['Exhaust Suzuki DL650 V-Strom 2004-2011', false],
    ['Honda Deauville NT700V top box', false],
    ['Suzuki V-Strom DL650 crash bars', false],
    ['Suzuki DL650 front forks 2008', false],
    ['Suzuki V-Strom 650 seat 2012', false],
    ['Lot#71507 2006 Suzuki Bandit 650 -SPARES/REPAIR (NON-STARTER)', false],
    ['Kawasaki ER6n exhaust', false],
  ], (t, want) => assert.equal(A.isWholeBikeListing(t), want, t));
});

test('short Facebook titles are settled by the advert text', () => {
  each([
    ['2012 Honda NC700', '2012 Honda NC700X – A2 Compliant – 43,921 Miles', 'ncx'],
    ['2013 Suzuki DL', 'For Sale – SUZUKI DL650 V‑STROM (2013) – £1950', 'vstrom650'],
    ['2009 Kawasaki Versys', 'Kawasaki Versys 650 ABS – 2009 | 24,400 Miles', 'versys650'],
    ['2008 Honda CB', '2008 Honda CBF1000 – Sports Tourer', 'cbf1000'],
    ['2009 Suzuki Bandit', 'Suzuki bandit 1250cc 26111miles', 'bandit1250'],
    ['2008 BMW F 650', 'Hi for sale is my bmw f650gs 800twin 800cc', 'bmwfgs'],
    ['2006 Honda XL', '2006 (56 plate) Honda Transalp 650 for sale', 'transalp650'],
    ['2009 Honda CBR', 'Lovely CBR600RR, very quick, one owner, never been dropped and always garaged in the dry. Selling as I have bought a CBF600', null],
    ['2005 Honda', 'Honda generator', null],
  ], (title, desc, want) => {
    assert.equal(A.identifyListing(title, desc)?.key ?? null, want, title);
    assert.equal(A.isBikeAdvert({ title, desc }), !!want, title);
  });
  assert.equal(A.isBikeAdvert({ title: '2005 Honda deauville', desc: 'Bateson Deauville trailer. Both sides replaced' }), true, 'title names the bike');
  assert.equal(A.isBikeAdvert({ title: '2009 Suzuki DL panniers', desc: 'Suzuki DL650 panniers' }), false);
});

test('two shapes with the same name are told apart', () => {
  each([
    ['2000 Honda nt650v', 'nt650v'], ['2000 Honda deauville', 'nt650v'], ['Honda NT700 Deauville', 'deauville'], ['Honda Deauville 2009', 'deauville'],
    ['Honda XL transalp 650 2005', 'transalp650'], ['Honda XL TRANSALP 700', 'transalp700'], ['Honda Transalp 2010', 'transalp700'],
    ['Yamaha FZS600 Fazer 600 2002', 'fzs600'], ['Yamaha fazer fz6 s1 motorcycle', 'fz6'], ['Yamaha Fazer 600 2006', 'fz6'], ['Yamaha Fazer 600 2001', 'fzs600'],
    ['BMW F650GS 2009 798cc', 'bmwfgs'], ['BMW F650GS 2004', 'f650single'], ['BMW F 700 GS', 'bmwfgs'], ['Suzuki SV650 Gladius', 'gladius'], ['Suzuki GSX1250FA 2011', 'gsx1250fa'],
    ['𝗛𝗼𝗻𝗱𝗮 𝗖𝗕𝗙𝟭𝟬𝟬𝟬', 'cbf1000'],
  ], (t, want) => assert.equal(A.identify(t)?.key, want, t));
  assert.equal(A.specFor(A.modelByKey('ncx'), 'Honda NC700X 2013', 2013).cc, 670);
  assert.equal(A.specFor(A.modelByKey('ncx'), 'Honda NC750X', 2016).cc, 745);
});

test('ABS: a “no” is never read as a “yes”', () => {
  each([
    ['does not have ABS', 'no'], ["doesn't have ABS", 'no'], ['not the ABS model', 'no'], ["hasn't got ABS", 'no'], ['No abs on this one', 'no'], ['non-ABS model', 'no'], ['NON ABS', 'no'], ['ABS: No', 'no'], ['ABS not fitted', 'no'], ['without ABS', 'no'], ['no anti-lock brakes', 'no'], ['ABS? No sorry', 'no'],
    ['This is the ABS model', 'yes'], ['ABS works fine', 'yes'], ['No ABS light on the dash, all good', 'yes'], ['ABS no problems', 'yes'], ['C-ABS brakes', 'yes'], ['ABS? Yes it does', 'yes'], ['No MOT, ABS, heated grips', 'yes'],
    ['not sure if it has ABS', null], ['ABS was an option', null], ['ABS plastic fairing', null], ['lovely bike', null], ['ABS?', null],
  ], (t, want) => assert.equal(A.readAbs(t), want, t));
});

test('ABS: UK model history fills the gap, and says so', () => {
  const st = (title, year, desc = '') => read({ title, desc, given: year ? { year } : {} }).abs;
  assert.equal(st('Honda NC750X', 2014), 'standard');
  assert.equal(st('Honda CB500X', 2014), 'standard');
  assert.equal(st('Suzuki GSX1250FA', 2010), 'standard');
  assert.equal(st('Suzuki V-Strom 650', 2013), 'standard');
  assert.equal(st('Suzuki V-Strom 650', 2008), 'unknown');
  assert.equal(st('Suzuki V-Strom 650', 2005), 'no');
  assert.equal(st('Suzuki DL650 AK7 V-Strom', 2007), 'yes', 'AK7 is the ABS model code');
  assert.equal(st('Suzuki DL650 all original', 2008), 'unknown', '“DL650 a…” is not a model code');
  assert.equal(st('Honda CBF1000 and spares', 2007), 'unknown');
  assert.equal(st('Honda NT 700 VA Deauville', 2008), 'yes');
  // the makers' own codes: Honda adds an A for ABS; Kawasaki uses B, D and F for ABS, A, C and E without
  assert.equal(st('2009 HONDA NT700V-8 DEAUVILLE', 2009), 'unlikely'); assert.equal(st('HONDA NT700VA-8 DEAUVILLE', 2009), 'yes');
  assert.equal(st('HONDA CBF 1000 A-7 2007 RUNNING', 2007), 'yes'); assert.equal(st('Honda CBF1000 a 7 year old bike', 2008), 'unknown'); assert.equal(st('Honda CBF1000-7', 2007), 'unlikely');
  assert.equal(st('Kawasaki ER-6F 2010', 2010, 'Model: EX 650 C9F'), 'unlikely'); assert.equal(st('Kawasaki ER-6F 2010', 2010, 'Model: EX650D9F'), 'yes'); assert.equal(st('Kawasaki KLE650 B8F Versys', 2008), 'yes'); assert.equal(st('Kawasaki EX650 C9F with ABS', 2010), 'yes', 'the advert still wins');
  assert.equal(st('Honda Deauville', 2002), 'no');
  assert.equal(st('Suzuki GSF1250S Bandit', 2008), 'standard');
  assert.equal(st('Suzuki Bandit 1250 naked', 2008), 'no');
  assert.equal(st('Kawasaki Versys 650', 2018), 'standard', 'law since 2017');
  assert.equal(st('Honda NC750X', 2014, 'non ABS'), 'no', 'the advert wins');
});

test('write-off categories', () => {
  each([
    ['Cat D 2007', 'D'], ['category N recorded', 'N'], ['unfortunately a cat D back in 2004', 'D'], ['got a cat N ( N', 'N'], ['PLEASE NOTE – CATEGORY D:', 'D'], ['Not written-off: false, UK model: true, MIAFTR Damage: D', 'D'], ['Not written-off: false, UK model: true', 'X'], ['It was written off in 2012', 'X'],
    ['This bike is not perfect, it is a cat N', 'N'],
    ['Never been cat N or anything', null], ['Not a Cat D or cat C', null], ['HPI clear, no cat n/s', null], ['my cat s sleeping on it', null], ['never been written off', null], ['Not written-off: true', null], ['not been written off', null],
  ], (t, want) => assert.equal(A.writeOffFrom(t), want, t));
});

test('mileage: the odometer, not the owner’s trips or service intervals', () => {
  each([
    ['Honda Deauville 47k only 2 owners', 'oil changed ever 3000 miles', 47000],
    ['V-Strom', 'Mileage 24,350. Tank range 200 miles', 24350],
    ['CBF600', '3000 miles a year, last service at 18000 miles, clock shows 21,400', 21400],
    ['Versys 650 2013', '12 months MOT, 650cc, 2013', null],
    ['Suzuki DL650', 'Estimated Mileage: 20198, Cap Id: 6699, Mileage: 19733 miles', 19733],
    ['honda nc750x 2014', 'Rebuilt front suspension less than 2000 miles ago. less than 100 miles in the last 5 months', null],
    ['SV650', 'I’ve only actually done around 400 miles on it. It has only done just over 17k miles.', 17000],
    ['2007 Honda cbf1000', 'only 22000 genuine miles years mot. only done 1000 miles from 2019', 22000],
    ['XJ6F', 'ONE PREVIOUS KEEPER. MILEAGE 46000. MOT’D TILL 15/02/2027', 46000],
    ['CBF600', '38360 miles on clock. MOT till 11th December, 2027', 38360],
    ['V-Strom', 'The bikes mileage is 81000 but I have replaced the engine with a 31000.', 81000],
    ['CBF1000', 'around 36,700 miles on it. oil services every 3000 miles or so. tyres - maybe 2500 miles done on them', 36700],
    ['Transalp', 'This year done almost 5000 trouble free miles, both metzler tyres will have done 4000 miles approx', null],
    ['BMW F700GS', '800cc, 2013 with 48k. On a recent 100 mile trip', 48000],
    ['CBF600', 'I completed a 400-mile trip to Wales. 35,000 miles', 35000],
  ], (t, d, want) => assert.equal(A.mileageFrom(t, d), want, d));
  assert.equal(A.mileageFrom('', 'valves done at 32k, 47,000 miles'), 47000);
  assert.equal(A.mileageFrom('', 'the odometer reads 12,900'), 12900);
  assert.equal(A.plausibleMileage(400, 2008, NOW), null);
});

test('number plates: age, false matches and other people’s vehicles', () => {
  each([['BMW F650 ABS', []], ['X750 DCT', []], ['Givi V47 box', []], ['MT07 ABS', []], ['reg CY07 OTB', ['CY07OTB']], ['T719 ABC', ['T719ABC']]], (t, want) => assert.deepEqual(A.findRegs(t), want, t));
  assert.equal(A.plateAge('LM11ABC').year, 2011);
  assert.equal(A.plateAge('WJ59ABC').from, '2009-09');
  assert.equal(A.plateAge('T719ABC').year, 1999);
  assert.equal(A.checkPlate('AB18CDE', { year: 2000 }).ok, false, 'a 2018 plate can’t be on a 2000 bike');
  assert.equal(A.checkPlate('AB69CDE', { year: 2018 }).ok, true, 'registered the year after is fine');
  const gen1 = read({ title: 'Suzuki Sv650 Gen1', desc: 'it was a cat D back in 2004', plates: [{ reg: 'AB23CDE', confidence: 1 }] });
  assert.equal(gen1.reg, null); assert.match(gen1.regNote, /belongs to another vehicle/); assert.equal(gen1.abs, 'no'); assert.equal(gen1.writeOff, 'D');
  const ok = read({ title: 'For Sale Honda NT700 Deauville', plates: [{ reg: 'AB11CDE', confidence: .99 }] });
  assert.equal(ok.reg, 'AB11CDE'); assert.equal(ok.year, 2011); assert.equal(ok.yearFrom, 'number plate');
  const two = read({ title: '2007 Honda CBF600', plates: [{ reg: 'AB13CDE', confidence: .99 }, { reg: 'AB07CDE', confidence: .85 }] });
  assert.equal(two.reg, 'AB07CDE', 'skips the plate that can’t fit and uses the one that can');
});

test('MOT claims in adverts', () => {
  each([
    ['MOT till 11th December, 2027', '2027-12-11'], ['MOT expires in December 2027', '2027-12-31'], ['MOT valid until 31 August 2027', '2027-08-31'], ['MOT’D TILL 15/02/2027', '2027-02-15'], ['MOT exp 05/27', '2027-05-31'], ['MOT EXPIRED MARCH 27 NO PX', '2027-03-31'], ['MOT till October 10th 2027', '2027-10-10'], ['MOT to May 27. Located', '2027-05-31'], ['MOT until July 2027', '2027-07-31'], ['Mot April 27 Currently on sorn', '2027-04-30'], ['12 MONTH MOT', '2027-12-23'], ['8 months M.O.T', '2027-08-23'], ['genuine miles years mot good condition', '2027-12-23'],
  ], (t, want) => assert.equal(A.readMot(t, null, NOW)?.until, want, t));
  for (const t of ['No Mot I believe it will run', 'no mot. but all will run', 'needs an MOT', 'MOT has expired', 'MOT until 04/12/26']) assert.equal(A.readMot(t, null, NOW)?.none, true, t);
  for (const t of ['no MOT advisories', 'great bike, mot. Sensible offers', 'New tyres done for MOT in May', 'never failed an MOT']) assert.equal(A.readMot(t, null, NOW)?.none, undefined, t);
});

test('warning signs in adverts', () => {
  const keys = t => A.readFlags(A.tidyText(t)).map(f => f.k);
  each([
    ['MOT exp 05/27Engine damage - non runner52,000 miles', 'nonrunner'], ['DEPOSIT NOW TAKEN AND PENDING DELIVERY', 'reserved'], ['Spares or repair. Definitely repairable', 'spares'], ['selling as spares or repair', 'spares'],
    ['it was involved in an accident', 'crash'], ['Only Drama is bike was knocked over', 'crash'], ['not perfect, has been dropped', 'crash'], ['needs an auto electrician/Locksmith to cut and code a new key', 'nokey'], ['I have replaced the engine with a 31000', 'engineswap'], ['speedometer has been replaced', 'clockswap'], ['SLIGHT BLOW ON EXHAUST', 'blow'], ['The bike has been lowered by 25mm', 'lowered'], ['ABS light stays on', 'absfault'], ['I believe it will run with a service', 'unproven'], ['no V5', 'nov5'], ['V5 Registration Document: Not Present', 'nov5'], ['log book has been lost', 'nov5'], ['Very minor oil leak', 'leak'],
  ], (t, k) => assert.ok(keys(t).includes(k), `${t} → ${keys(t)}`));
  each([
    ['never been crashed or dropped', 'crash'], ['accident free', 'crash'], ['comes with crash bungs', 'crash'], ['touring without breaking the bank', 'spares'], ['rattle-free clutch', 'noise'], ['Clutch has no rattle', 'noise'], ['no oil leaks', 'leak'], ['no rust', 'rust'], ['rust free', 'rust'], ['price lowered', 'lowered'], ['No ABS light on', 'absfault'], ['sold as seen', 'reserved'], ['sold with 12 months MOT', 'reserved'], ['important info', 'import'],
  ], (t, k) => assert.ok(!keys(t).includes(k), `${t} → ${keys(t)}`));
});

// eBay lists every check it makes. An explanation under a line means that check found something.
const PANEL = (after = {}) => ['Vehicle history', ...['Not stolen', 'Not scrapped', 'Not exported', 'Not Cat A/B', 'Not Cat C/D', 'Not Cat S/N', 'Not imported', 'Original number plate', 'Original colour'].flatMap(x => [x, ...(after[x] || [])]), 'Our vehicle history check is provided for guidance only.', 'Visit our eBay Showroom', 'About us', 'We sell projects. Used bikes come with 3 months warranty. All bikes have ABS where fitted.'].join('\n');
const SN = ['Category S', 'The vehicle is repairable but has been structurally damaged. Can re-appear on road.', 'Category N', 'The vehicle is repairable and has not been structurally damaged. Can re-appear on road.'];
test('eBay dealers’ template: the history panel is understood and the small print is ignored', () => {
  const head = 'Trade in bike, any inspection welcome.\nMake\nSuzuki\nModel\nV-Strom\nYear\n2011\nMileage\n65,432 Miles\nMonday\nClosed\nSunday\nClosed\n', facts = '\nYear: 2011. Mileage: 65432. Reg. Mark: **11 ***. Manufacturer: Suzuki', t = 'Suzuki V-Strom DL650 2011';
  const clean = read({ title: t, desc: head + PANEL() + facts }), sn = read({ title: t, desc: head + PANEL({ 'Not Cat S/N': SN }) + facts });
  assert.equal(clean.writeOff, null, 'the words “Category N” are eBay explaining itself'); assert.equal(clean.history.level, 'checked');
  assert.equal(sn.writeOff, 'SN'); assert.equal(A.writeOffLabel('SN'), 'Cat S or N'); assert.equal(sn.history, null);
  assert.equal(read({ title: t, desc: 'It is registered as a Cat N\n' + PANEL({ 'Not Cat S/N': SN }) }).writeOff, 'N', 'the seller says which');
  assert.equal(read({ title: t, desc: 'It was a Cat C in 2016.\n' + PANEL({ 'Not Cat C/D': ['Category C', 'The vehicle is repairable but the costs exceed its value.', 'Category D', 'The vehicle is repairable.'] }) }).writeOff, 'C');
  assert.ok(!clean.flags.some(f => ['project', 'warranty'].includes(f.k)), 'nothing is read from the small print'); assert.equal(clean.abs, 'likely');
  assert.ok(read({ title: t, desc: PANEL({ 'Not stolen': ['This vehicle has been reported stolen.'] }) }).flags.some(f => f.k === 'stolen' && f.lvl === 'stop'));
  assert.ok(read({ title: t, desc: PANEL({ 'Original number plate': ['Different number plates are commonplace.'] }) }).flags.some(f => f.k === 'replated'));
  const shown = A.trimTemplate(head + PANEL() + facts); assert.ok(!/Monday|About us|Emission|Not scrapped/.test(shown)); assert.match(shown, /any inspection welcome/); assert.match(shown, /Reg\. Mark: \*\*11/);
});
test('eBay’s part-hidden plate settles whose plate is in the photo', () => {
  const l = plates => A.enrich({ id: 't', source: 'ebay', title: 'Honda CBF1000 2009', desc: 'Year: 2009. Reg. Mark: **09 ***. Manufacturer: Honda', price: 2000 }, { now: NOW, plates });
  assert.equal(l([{ reg: 'SH09BFJ', confidence: .99 }]).reg, 'SH09BFJ');
  const other = l([{ reg: 'LM59XYZ', confidence: .99 }]); assert.equal(other.reg, null); assert.match(other.regNote, /“09” plate, not LM59XYZ/); assert.equal(other.regHint, '09');
});
test('specification sheets do not count as saying it has ABS', () => {
  const l = (d, year) => read({ title: 'Suzuki SV650', desc: d, given: { year } });
  assert.equal(l('ABS: Available depending on model\nWet weight: Approximately 197kg (ABS version)', 2012).abs, 'likely'); assert.equal(l('ABS: Available depending on model\nWet weight: Approximately 197kg (ABS version)', 2017).abs, 'standard');
  assert.equal(l('ABS optional on this model', 2008).abs, 'unknown'); assert.equal(l('This is the ABS version', 2008).abs, 'yes');
});
test('an MOT that failed and then passed', () => {
  const l = read({ title: 'Honda NT700VA Deauville 2008', desc: 'I took it for an MOT last week, and she only failed on the brake light switch. So the bike will come with a full years MOT.\nUpdate: MOT Passed all Ok. 21/12/2026' });
  assert.equal(l.motAd.until, '2027-12-21'); assert.equal(l.motAd.promised, undefined); assert.ok(!l.flags.some(f => f.k === 'motfail'));
  assert.equal(read({ title: 'Honda CBF600', desc: 'will come with a full years MOT' }).motAd.promised, true);
  // an old advert that promises a year's MOT means a year from the sale
  const old = read({ title: 'Suzuki GSF 650', desc: 'It will come fully serviced and 1 years mot', listed: '2025-09-22T10:00:00Z' }); assert.equal(old.motAd.promised, true); assert.equal(old.motAd.none, undefined); assert.equal(old.motAd.until, '2027-12-23');
  assert.equal(read({ title: 'Suzuki Gladius', desc: 'MOT exp 05/27Engine damage - non runner52,000 miles' }).motAd.until, '2027-05-31');
  assert.equal(read({ title: 'Honda CBF600', desc: '- MOT passed just one week ago', listed: '2026-11-20T10:00:00Z' }).motAd.until, '2027-11-20');
  assert.equal(read({ title: 'Honda CBF600', desc: 'MOT just done', listed: '2026-12-01T10:00:00Z' }).motAd.until, '2027-12-01');
});
test('problems sellers own up to, in their own words', () => {
  const kinds = d => read({ title: 'Honda NC700X 2012', desc: d }).flags.map(f => f.k);
  each([
    ['For full transparency, the ABS warning light is currently on.', 'absfault'], ['abs light stays on', 'absfault'], ['ABS light is flashing', 'absfault'], ['engine management light has come on', 'warnlight'],
    ['I took it for an MOT yesterday, and she only failed on the brake light switch.', 'motfail'], ['* Indicators currently not working', 'broken'], ['heated grips don’t work', 'broken'], ['has a broken mirror', 'broken'],
    ['the rear tyre will need replacing and the fork seals may need attention', 'needstyre'], ['the rear tyre will need replacing and the fork seals may need attention', 'forks'], ['Needs new tyres', 'needstyres'], ['chain and sprockets need replacing', 'needschain'],
    ['Battery has gone flat', 'battery'], ['minor tank dent', 'dent'], ['no public road test at this stage', 'noride'],
  ], (d, k) => assert.ok(kinds(d).includes(k), `${k}: ${d} -> ${kinds(d)}`));
  // and the same words when there is nothing wrong
  each(['ABS light comes on with the ignition and goes off as it should', 'no warning lights on the dash', 'No dents or scratches', 'never failed an MOT', 'all lights working, heated grips work well', 'new front tyre, new fork seals', 'brand new battery', 'chain and sprockets replaced', 'new rear tyre fitted', 'No test rides unless I have the full amount in my hand', 'fork seals replaced last year'],
    d => assert.deepEqual(kinds(d).filter(k => ['absfault', 'warnlight', 'motfail', 'broken', 'needstyre', 'needstyres', 'forks', 'needschain', 'needsbrakes', 'battery', 'dent', 'noride'].includes(k)), [], d));
  assert.ok(!kinds('Needs new tyres').includes('newtyres'), 'needing tyres is not a good point'); assert.deepEqual(kinds('the ABS warning light is on').filter(k => k === 'warnlight'), [], 'one light, one warning');
  // a bike whose ABS isn’t working is not put forward
  const l = read({ title: 'Honda NC700X 2012 ABS', desc: 'the ABS warning light is currently on', price: 2350 }), sc = A.scoreListing(l, null, {}, null);
  assert.ok(A.shortlistCheck(l, sc, {}).no.includes('ABS fault')); assert.match(A.evidence(l, null).facts[0].note, /fault or a warning light/);
});

test('sales patter is not a warning, and MOT dates are not the bike’s age', () => {
  assert.ok(!read({ title: 'Yamaha FZ6 2007', desc: 'Whether you’re looking for a project or gearing up for the road, talk to us' }).flags.some(f => f.k === 'project'));
  assert.ok(!read({ title: 'Yamaha FZ6 2007', desc: '£200 deposit will secure a bike for you', seller: 'dealer' }).flags.some(f => f.k === 'deposit'));
  assert.ok(read({ title: 'Yamaha FZ6 2007', desc: '£200 deposit will secure it', seller: 'private' }).flags.some(f => f.k === 'deposit'));
  each([['SUZUKI GSF650 BANDIT ** Ready To Go - Nov 2027 MOT', undefined], ['Honda CBF600 MOT until 2026', undefined], ['Honda CBF600 2008 MOT Nov 2026', 2008], ['2019 Honda CB500X', 2019]], (t, y) => assert.equal(A.readYear(t)?.year, y, t));
});

test('style sheets pasted into eBay adverts are removed', () => {
  const html = '<style>a,abbr{font:inherit;margin:0}</style><p>Lovely bike</p><script>x()</script>27,000 miles&nbsp;&amp; MOT';
  assert.equal(A.cleanText(html), 'Lovely bike\n27,000 miles & MOT');
  assert.equal(A.looksLikeCode('a,abbr,acronym{font:inherit;margin:0;padding:0}article{display:block}'), true);
  assert.equal(A.looksLikeCode('Lovely bike with panniers (black): 27,000 miles'), false);
});

const row = (p, y = 2008, k = 'cbf1000', m = null) => ({ k, y, m, p });
test('market price: refuses to guess from too few adverts', () => {
  assert.equal(A.marketPrice({ modelKey: 'cbf1000', year: 2008 }, [row(1800), row(1900), row(2000)]), null);
  const comps = [1700, 1800, 1900, 2000, 2100, 2200, 9000].map(p => row(p));
  const m = A.marketPrice({ modelKey: 'cbf1000', year: 2008 }, comps);
  assert.equal(m.mid, 1950); assert.equal(m.n, 6, 'the £9,000 outlier is dropped');
  assert.equal(A.marketPrice({ modelKey: 'cbf1000', year: 2008, id: 'x' }, comps.map((c, i) => ({ ...c, id: i ? i : 'x' })))?.n ?? 0, 0, 'a bike is never compared with itself');
  assert.equal(A.marketPrice({ modelKey: 'sv650', year: 2008 }, comps), null);
});

test('scores: problem bikes can’t reach the top, unknowns are marked', () => {
  const score = l => { const e = read(l); return A.scoreListing(e, null, A.DEFAULTS); };
  const good = score({ title: 'Suzuki V-Strom 650 ABS 2010', desc: 'full service history, 21,000 miles, MOT until July 2027', distance: 20 });
  assert.ok(good.score >= 80, `good bike ${good.score}`);
  const dep = score({ title: 'Honda CBF 1000, ABS, 2007', desc: 'DEPOSIT NOW TAKEN AND PENDING DELIVERY. 21,000 miles', price: 1499 });
  assert.equal(dep.verdict, 'Deposit taken'); assert.ok(dep.score <= 25);
  assert.equal(score({ title: 'Suzuki Gladius 2013', desc: 'non runner' }).verdict, 'Not running');
  assert.equal(score({ title: 'Honda Deauville 2002', desc: '20,000 miles' }).verdict, 'No ABS');
  assert.equal(score({ title: 'Suzuki V-Strom 650 2008', desc: '20,000 miles' }).verdict, 'Check ABS');
  assert.ok(['Strong', 'Worth a look'].includes(score({ title: 'Honda NC750X 2014', desc: '20,000 miles', price: 2400 }).verdict), 'ABS was standard, so there is nothing to query');
  const over = score({ title: 'Suzuki SV650 ABS 2008', desc: '20,000 miles', price: 2400 });
  assert.ok(over.fit.dealbreakers.includes('Over budget'), 'risers and pegs count towards the budget');
  assert.equal(over.fit.items[0].pts, 20, 'but a bike that can be made to fit keeps full marks for fit');
});

test('shortlist rules give reasons', () => {
  const chk = l => { const e = read(l); return A.shortlistCheck(e, A.scoreListing(e, null, A.DEFAULTS), A.DEFAULTS); };
  assert.equal(chk({ title: 'Honda NC750X 2014', desc: '20,000 miles', price: 2400 }).ok, true);
  assert.deepEqual(chk({ title: 'Suzuki V-Strom 650 2008', desc: '20,000 miles' }).ask, ['ABS not stated: ask the seller']);
  assert.match(chk({ title: 'Honda CBF1000 ABS 2008', desc: 'cat D' }).no.join(), /Cat D/);
  assert.match(chk({ title: 'Honda NC750X 2014', price: 2700 }).no.join(), /Over your £2,500/);
});

test('offer guide takes known faults off the usual price', () => {
  const comps = [1700, 1800, 1900, 2000, 2100, 2200].map(p => row(p));
  const e = read({ title: 'Honda CBF1000 ABS 2008', desc: 'Cat D. 21,000 miles. Very minor oil leak', price: 1900 });
  const o = A.offerGuide(e, null, comps);
  assert.equal(o.src, 'market'); assert.ok(o.max < 1900 && o.max > 1000, `max £${o.max}`); assert.ok(o.open < o.max);
  assert.ok(o.lines.some(([t]) => /Cat D/.test(t)) && o.lines.some(([t]) => /leak/i.test(t)));
  assert.equal(A.offerGuide(read({ title: 'Honda CBF1000 2008', desc: 'non runner' }), null, comps), null);
});

test('prices: allows for who is selling, the miles and a write-off; far too cheap is a warning', () => {
  const T = '2007 Suzuki V-Strom 650 ABS', comps = Array.from({ length: 8 }, (_, i) => ({ k: 'vstrom650', y: 2007, m: 20000 + i * 900, p: 2000, s: 1, id: 'c' + i }));
  const at = (price, desc = '', seller = 'dealer', mileage) => A.scoreListing(read({ title: T, desc, price, seller, given: mileage ? { mileage } : {} }), null, {}, comps), says = (x, re) => x.reasons.some(([, t]) => re.test(t));
  // a dealer against dealers, then the same bike sold privately, with high miles, and written off
  assert.equal(at(1950).value.fair, 2000); assert.equal(at(1950, '', 'private').value.fair, 1700); assert.equal(at(1950, '', 'dealer', 65000).value.fair, 1300);
  assert.equal(at(1600, 'Cat D 2015').value.fair, 1600); assert.equal(at(1600, 'Cat D 2015').value.mid, 2000); assert.equal(at(1000, 'Cat D 2015', 'private', 55000).value.fair, 1020);
  assert.ok(says(at(1500, 'Cat D 2015', 'private', 55000), /£1,020 usually asked \(8 similar adverts, allowing for a private sale, its mileage and Cat D\)/));
  // private sellers' own adverts are brought up to the same level before comparing
  assert.equal(A.marketPrice({ modelKey: 'vstrom650', year: 2007 }, comps.map(c => ({ ...c, s: 2, p: 1700 }))).mid, 2000);
  assert.equal(A.marketPrice({ modelKey: 'vstrom650', year: 2009 }, comps).mid, 2245, 'two years newer: about 6% a year more');
  assert.ok(at(900).reasons.some(([p, t]) => p < 0 && /suspiciously cheap/.test(t)), 'too cheap counts against it');
  assert.ok(!says(at(900, 'needs work'), /suspiciously cheap/), 'unless the advert says why');
  assert.ok(!says(at(1400, '', 'private'), /suspiciously cheap/), 'an ordinary private price is not suspicious');
  assert.ok(A.offerGuide(read({ title: T, price: 1995, seller: 'dealer' }), null, comps).max <= 1995, 'never offer more than they are asking');
  assert.ok(A.offerGuide(read({ title: T, price: 1795, desc: 'Cat D', seller: 'dealer' }), null, comps).max <= 1600);
});

test('the same bike on two sites is shown once, with everything known about it', () => {
  const a = read({ id: 'g', source: 'gumtree', title: "Suzuki DL650 AK7 GT VStrom '2007'", desc: 'Vehicle Registration Number: AB07CDE, Mileage: 19733 miles, Not written-off: false, MIAFTR Damage: D', price: 1795, distance: 100 });
  const b = read({ id: 'f', source: 'facebook', title: '2007 Suzuki DL650 AK7 GT V-Strom', desc: 'PLEASE NOTE – CATEGORY D', price: 1795, distance: 100 });
  const out = A.mergeDuplicates([b, a]);
  assert.equal(out.length, 1); assert.equal(out[0].reg, 'AB07CDE'); assert.equal(out[0].alsoOn.length, 1);
  const c = read({ id: 'h', source: 'facebook', title: '2007 Suzuki DL650 V-Strom', desc: '41,000 miles', price: 1795, distance: 30 });
  assert.equal(A.mergeDuplicates([a, c]).length, 2, 'different place and mileage: a different bike');
});

test('MOT advisories are filed by whole words', () => {
  each([['Front tyre slightly perished', 'tyres'], ['Nearside front fork slight oil leak', 'forks'], ['Headlamp aim too high', 'lights'], ['Front brake lever excessive play', 'brakes'], ['Steering head bearing notchy', 'steering'], ['Rear wheel bearing has slight play', 'wheels'], ['Ignition coil bracket', 'other'], ['Instrument display dim', 'other'], ['Stop lamp not working', 'lights'], ['Drive chain worn', 'chain'], ['Rear registration plate insecure', 'plate']], (t, want) => assert.equal(A.catOf(t).key, want, t));
});

test('an MOT history for another vehicle is caught', () => {
  const l = read({ title: 'Suzuki SV650 2008' });
  assert.match(A.motMismatch({ ...l, reg: 'AB08CDE' }, { reg: 'AB23CDE', makeModel: 'TRIUMPH STREET TRIPLE', tests: [] }), /is for AB23CDE/);
  assert.match(A.motMismatch({ ...l, reg: null }, { reg: 'AB23CDE', makeModel: 'TRIUMPH STREET TRIPLE', tests: [] }), /TRIUMPH/);
  assert.equal(A.motMismatch({ ...l, reg: 'AB08CDE' }, { reg: 'AB08CDE', makeModel: 'SUZUKI SV 650', firstReg: '2008-04-01', tests: [] }), null);
});

test('MOT history review still works end to end', () => {
  const mot = { reg: 'AB07CDE', makeModel: 'SUZUKI DL650', firstReg: '2007-08-24', tests: [
    { date: '2026-01-26', result: 'PASS', mileage: 18480, expiry: '2027-01-25', items: [{ type: 'advisory', text: 'Rear brake pads wearing thin' }] },
    { date: '2025-01-20', result: 'PASS', mileage: 17900, expiry: '2026-01-25', items: [] }, { date: '2024-01-20', result: 'PASS', mileage: 17000, expiry: '2025-01-25', items: [] }] };
  const r = A.reviewMot(mot, { now: NOW });
  assert.equal(r.stats.lastMiles, 18480); assert.equal(r.fixList[0].cat.key, 'brakes'); assert.ok(r.checks.some(c => /runs out soon/.test(c.title)));
  const clocked = A.reviewMot({ ...mot, tests: [{ ...mot.tests[0], mileage: 9000 }, ...mot.tests.slice(1)] }, { now: NOW });
  assert.ok(clocked.checks.some(c => c.level === 'bad' && /DOWN/.test(c.title)));
});

test('seller replies', () => {
  const l = read({ title: 'Suzuki V-Strom 650 2008', desc: '21,000 miles' });
  const good = A.analyseReply('Hi yes still available. Reg is AB08 CDE, it is the ABS model, 21,400 miles, full service history, MOT until July 2027, never been dropped, V5 in my name, 2 keys, runs perfectly', l);
  assert.equal(good.verdict, 'good'); assert.equal(good.facts.abs, 'yes'); assert.equal(good.facts.reg, 'AB08CDE'); assert.equal(good.facts.mileage, 21400); assert.equal(good.facts.motAd.until, '2027-07-31');
  assert.equal(A.analyseReply("It doesn't have ABS mate", l).facts.abs, 'no');
  assert.equal(A.analyseReply('valves done at 32k, 47,000 miles', {}).facts.mileage, 47000);
  assert.equal(A.analyseReply('I am working away so the bike will come by courier, please send a deposit to secure it', l).verdict, 'walk');
  assert.equal(A.analyseReply('Sorry its sold', l).verdict, 'sold');
});

test('seller replies: the price they would take, however they write it', () => {
  each([['Would take £2,000', 2000], ['I’d accept 1800 cash', 1800], ['lowest I’d go is £1,950', 1950], ['can do it for 2.2k today', 2200], ['Done 2,000 miles since the service', undefined], ['£2,300 no offers', undefined], ['I take it you want to view', undefined]],
    (t, want) => assert.equal(A.analyseReply(t, { price: 2300 }).facts.price, want, t));
});

test('evidence: says how much is confirmed and what to ask next', () => {
  const bare = A.evidence(read({ title: 'Suzuki V-Strom 650 2008' }), null);
  assert.equal(bare.level, 'low'); assert.equal(bare.next.k, 'reg');
  const l = { ...read({ title: 'Honda NC750X 2014', desc: 'reg AB14 CDE. Mileage 20,000', given: {} }), quote: 380 };
  assert.ok(A.evidence(l, null).got > bare.got);
});

test('viewing checklist feeds the score', () => {
  const l = read({ title: 'Honda NC750X 2014', desc: '20,000 miles', price: 2400 });
  const before = A.scoreListing(l, null, A.DEFAULTS).score, after = A.scoreListing({ ...l, viewing: { tyres: 'bad', noise: 'bad' } }, null, A.DEFAULTS).score;
  assert.ok(after < before); assert.equal(A.viewingResult({ v5: 'bad' }).stop, true);
});

test('every model is complete', () => {
  for (const m of A.MODELS) {
    for (const k of ['key', 'make', 'name', 'cc', 'hp', 'ins', 'comfort', 'touring', 'reliable', 'tall', 'fun', 'from', 'to']) assert.ok(m[k] != null, `${m.key}.${k}`);
    assert.ok(m.re.test(m.name.split(' /')[0]) || A.identify(m.name), `${m.key} recognises its own name`);
    assert.ok(m.abs || m.absIf, `${m.key} has an ABS rule`);
    for (const [a, b, lo, hi] of m.prices) assert.ok(a <= b && lo < hi, `${m.key} prices`);
  }
});
