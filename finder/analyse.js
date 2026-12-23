// Bike Finder analysis engine – shared by the web app (browser) and the scanner (Node).
// Reads gov.uk MOT history (PDF text, pasted text or API JSON), reviews it, and scores a listing.

export const MODELS = [
  // key, name, match regex, fit (0-10 for Billy: upright, ABS, comfort, reliability, cheap to run)
  // abs: how to infer ABS. prices: [fromYear, toYear, low, high] rough UK private/dealer used values (2026)
  { key:'vstrom650', cc:645, hp:67, ins:10, comfort:5, touring:5, reliable:5, tall:5, fun:3, name:'Suzuki V-Strom 650', re:/v[\s-]?strom\s*650|\bdl\s*-?650/i, fit:10,
    absCode:/dl\s*-?650\s*a|\bdl650.?xt/i, absFrom:2012,
    prices:[[2004,2006,1200,1800],[2007,2011,1600,2600],[2012,2016,2600,3800],[2017,2023,3800,5500]] },
  { key:'versys650', cc:649, hp:64, ins:9, comfort:4, touring:4, reliable:5, tall:4, fun:4, name:'Kawasaki Versys 650', re:/versys\s*650|\bkle\s*650/i, fit:9, absFrom:2015,
    prices:[[2007,2009,1500,2300],[2010,2014,2000,3100],[2015,2021,3200,4800],[2022,2026,5000,6800]] },
  { key:'deauville', cc:680, hp:65, ins:10, comfort:5, touring:5, reliable:5, tall:4, fun:2, name:'Honda Deauville', re:/deauville|\bnt\s*-?7?00\s*v|\bnt\s*-?650\s*v/i, fit:8,
    absCode:/nt\s*-?700\s*va/i,
    prices:[[1998,2005,1000,1800],[2006,2013,1800,3200]] },
  { key:'ncx', cc:745, hp:54, ins:9, insApprox:true, comfort:4, touring:4, reliable:5, tall:4, fun:2, name:'Honda NC700X / NC750X', re:/\bnc\s*-?7[05]0\s*x/i, fit:8, absFrom:2016,
    prices:[[2012,2013,2300,3200],[2014,2020,3000,4800],[2021,2026,5000,7500]] },
  { key:'bmwfgs', cc:798, hp:71, ins:8, comfort:4, touring:4, reliable:3, tall:4, fun:3, name:'BMW F650GS / F700GS (twin)', re:/\bf\s*-?[67]00\s*gs|\bf\s*-?650\s*gs.*(twin|800cc|798)/i, fit:8,
    prices:[[2008,2012,2200,3300],[2013,2017,3300,4800]] },
  { key:'transalp700', cc:680, hp:59, ins:11, comfort:5, touring:4, reliable:5, tall:4, fun:2, name:'Honda Transalp XL700V', re:/transalp|\bxl\s*-?700\s*v/i, fit:8, absCode:/xl\s*-?700\s*va/i,
    prices:[[2008,2012,2200,3300]] },
  { key:'cbf1000', cc:998, hp:97, ins:13, insApprox:true, comfort:4, touring:4, reliable:5, tall:4, fun:4, name:'Honda CBF1000', re:/\bcbf\s*-?1000/i, fit:7, absCode:/cbf\s*-?1000\s*a|cbf1000f/i,
    prices:[[2006,2009,1800,2800],[2010,2013,2600,3800]] },
  { key:'bandit1250', leg:{ tall:4, cost:120, note:'a peg-lowering kit (~£60–£150) or a reworked taller seat (~£120–£250)' }, mod:{ comfort:4, cost:90, note:'bar risers with pull-back (~£60–£120)' }, cc:1255, hp:97, ins:13, comfort:3, touring:3, reliable:5, tall:4, fun:4, name:'Suzuki Bandit 1250', re:/bandit\s*1250|gsf\s*-?1250/i, fit:6, absCode:/gsf\s*-?1250\s*s?a/i,
    prices:[[2007,2016,1800,3200]] },
  { key:'sv650', leg:{ tall:4, cost:120, note:'a peg-lowering kit (~£60–£150) or a reworked taller seat (~£120–£250)' }, mod:{ comfort:4, cost:90, note:'bar risers with pull-back (~£60–£120)', faired:/\bsv\s*-?650\s*s\b|\bsv650s\b|\bfaired\b|\bclip[- ]?ons?\b/i, fairedComfort:4, fairedCost:280, fairedNote:'a handlebar conversion kit, as the SV650S has clip-ons (~£200–£350)' }, cc:645, hp:73, ins:10, comfort:3, touring:3, reliable:5, tall:3, fun:5, name:'Suzuki SV650', re:/\bsv[\s-]?650s?\b/i, fit:7, absFrom:2007,
    prices:[[1999,2002,900,1600],[2003,2008,1200,2200],[2009,2015,1800,2800],[2016,2020,2800,3800],[2021,2026,3500,5000]] },
  { key:'bandit650', leg:{ tall:4, cost:120, note:'a peg-lowering kit (~£60–£150) or a reworked taller seat (~£120–£250)' }, mod:{ comfort:5, cost:90, note:'bar risers with pull-back (~£60–£120)' }, cc:656, hp:85, ins:11, comfort:4, touring:3, reliable:5, tall:4, fun:4, name:'Suzuki Bandit 650', re:/\b(?:bandit\s*650|gsf\s*-?650)\b/i, fit:7, absCode:/gsf\s*-?650\s*s?a/i, absFrom:2007,
    prices:[[2005,2006,1000,1700],[2007,2010,1300,2200],[2011,2016,1800,2900]] },
  { key:'cbf600', leg:{ tall:4, cost:120, note:'a peg-lowering kit (~£60–£150) or a reworked taller seat (~£120–£250)' }, mod:{ comfort:4, cost:90, note:'bar risers (~£60–£120)' }, cc:600, hp:77, ins:11, comfort:3, touring:3, reliable:5, tall:3, fun:3, name:'Honda CBF600', re:/\bcbf\s*-?600/i, fit:6, absCode:/cbf\s*-?600\s*[sn]?a/i,
    prices:[[2004,2012,1000,2200]] },
  { key:'xj6', mod:{ comfort:4, cost:90, note:'bar risers with pull-back (~£60–£120)' }, leg:{ tall:4, cost:120, note:'a peg-lowering kit (~£60–£150) or a reworked taller seat (~£120–£250)' }, cc:600, hp:77, ins:10, insApprox:true, comfort:3, touring:3, reliable:5, tall:3, fun:3, name:'Yamaha XJ6 / Diversion', re:/\bxj\s*-?6\b|\bxj6[nfs]\b|\bxj6\s*diversion\b/i, fit:6, absCode:/xj\s*-?6.{0,15}\babs\b|\bxj6[nfs]?a\b/i,
    prices:[[2009,2016,1500,3000]] },
  { key:'fz6', mod:{ comfort:4, cost:90, note:'bar risers with pull-back (~£60–£120)' }, cc:600, hp:98, ins:12, insApprox:true, comfort:3, touring:3, reliable:5, tall:4, fun:4, name:'Yamaha FZ6 / Fazer 600', re:/\bfz\s*-?6\b|\bfazer\s*600\b|\bfz6\s*fazer\b/i, fit:6, absCode:/fz\s*-?6.{0,20}\babs\b|fazer.{0,15}\babs\b/i,
    prices:[[2004,2010,1300,2500]] },
  { key:'er6', mod:{ comfort:4, cost:90, note:'bar risers with pull-back (~£60–£120)' }, leg:{ tall:4, cost:120, note:'a peg-lowering kit (~£60–£150) or a reworked taller seat (~£120–£250)' }, cc:649, hp:71, ins:10, insApprox:true, comfort:3, touring:3, reliable:5, tall:3, fun:4, name:'Kawasaki ER-6n / ER-6f', re:/\ber\s*-?6\s*[nf]?\b|\bninja\s*650r\b/i, fit:7, absCode:/er\s*-?6.{0,15}\babs\b/i,
    prices:[[2006,2011,1500,2500],[2012,2016,2300,3500]] },
  { key:'cbf500', cc:499, hp:57, ins:8, insApprox:true, comfort:4, touring:3, reliable:5, tall:4, fun:2, name:'Honda CBF500', re:/\bcbf\s*-?500\b/i, fit:6, absCode:/cbf\s*-?500\s*a\b|cbf\s*-?500.{0,15}\babs\b/i,
    prices:[[2004,2008,1000,1900]] },
  { key:'gladius', mod:{ comfort:4, cost:90, note:'bar risers with pull-back (~£60–£120)' }, leg:{ tall:4, cost:120, note:'a peg-lowering kit (~£60–£150) or a reworked taller seat (~£120–£250)' }, cc:645, hp:72, ins:10, insApprox:true, comfort:3, touring:2, reliable:5, tall:3, fun:4, name:'Suzuki Gladius SFV650', re:/\bgladius\b|\bsfv\s*-?650\b/i, fit:6, absCode:/sfv\s*-?650\s*a\b|gladius.{0,15}\babs\b/i,
    prices:[[2009,2015,1700,2800]] },
  { key:'hornet600', mod:{ comfort:4, cost:90, note:'bar risers with pull-back (~£60–£120)' }, leg:{ tall:4, cost:120, note:'a peg-lowering kit (~£60–£150) or a reworked taller seat (~£120–£250)' }, cc:599, hp:101, ins:12, insApprox:true, comfort:3, touring:2, reliable:5, tall:3, fun:5, name:'Honda Hornet 600', re:/\bhornet\s*600\b|\bcb\s*-?600\s*fa?\b/i, fit:5, absCode:/cb\s*-?600\s*fa\b|hornet.{0,15}\babs\b/i,
    prices:[[2007,2013,2000,3200]] },
  { key:'cb500x', cc:471, hp:47, ins:7, insApprox:true, comfort:5, touring:4, reliable:5, tall:4, fun:2, name:'Honda CB500X', re:/\bcb\s*-?500\s*x\b/i, fit:7, absCode:/cb\s*-?500\s*xa\b/i, absFrom:2016,
    prices:[[2013,2016,2500,3500],[2017,2018,3200,4200]] },
  { key:'cfmoto650', cc:649, hp:60, ins:10, insApprox:true, comfort:4, touring:4, reliable:3, tall:3, fun:2, name:'CFMoto / WK 650 (old shape)', re:/(cf\s*moto|\bwk\b).{0,20}650|650\s*(tk|tr|nk|mt)\b/i, fit:5,
    prices:[[2013,2019,1200,2200]] },
  { key:'tracer700', cc:689, hp:74, ins:12, insApprox:true, comfort:4, touring:3, reliable:4, tall:4, fun:5, name:'Yamaha Tracer 700', re:/tracer\s*7|tracer\s*700|mt-?07\s*tracer/i, fit:7, absFrom:2016,
    prices:[[2016,2019,3500,4800],[2020,2026,4800,6500]] },
  { key:'cfmoto800', cc:799, hp:94, ins:13, insApprox:true, comfort:5, touring:5, reliable:3, tall:5, fun:4, name:'CFMoto 800MT', re:/800\s*mt/i, fit:9, absFrom:2021,
    prices:[[2021,2026,4500,7500]] },
];

// Billy's requirements – the app lets him change these (saved on his phone)
export const DEFAULTS = { allowRisers: true, allowLegroom: true, budget: 2500, absRequired: true, preferCc: 800, maxInsGroup: 11, insMonthly: 30, picks: 5, minFit: 65, touring: true, milesPerYear: 3000, home: 'CO5' };

const MONTHS = {jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11};
function parseDate(s){
  const m = String(s).trim().match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if(m){ const mo = MONTHS[m[2].slice(0,3).toLowerCase()]; if(mo!=null) return new Date(Date.UTC(+m[3], mo, +m[1])); }
  const iso = String(s).match(/^(\d{4})[-.](\d{2})[-.](\d{2})/);
  if(iso) return new Date(Date.UTC(+iso[1], +iso[2]-1, +iso[3]));
  return null;
}
const toISO = d => d ? d.toISOString().slice(0,10) : null;
const num = s => { const n = parseInt(String(s).replace(/[^\d]/g,''),10); return isNaN(n)?null:n; };

// ---------- 1. Parse gov.uk MOT history text (from the PDF or copied from the page) ----------
const SECTION = [
  [/^(repair immediately|do not drive).*dangerous/i, 'dangerous'],
  [/^repair immediately.*major/i, 'major'],
  [/^repair as soon as possible.*minor/i, 'minor'],
  [/^(reason\(s\) for failure|reasons? for (refusal|failure))/i, 'fail'],
  [/^(monitor and repair|advisory notice|advisories)/i, 'advisory'],
  [/^(prs|pass after rectification)/i, 'prs'],
];
const NOISE = /^(test location|view test location|what are advisories\??|mot test number|\d{4} \d{4} \d{4}|hide|show|back|the mot test changed on|defects are now categorised|severity|more\.?|find out|check another vehicle|download test certificates|cookies|accessibility|built by the driver|all content is available|licence v3|© crown|help us make|give us your feedback|hide all sections|show all sections)/i;

export function parseMotText(raw){
  const lines = String(raw).replace(/\r/g,'').split('\n').map(l=>l.replace(/\s+/g,' ').trim()).filter(Boolean);
  const out = { reg:null, makeModel:null, colour:null, fuel:null, firstReg:null, motExpiry:null, tests:[] };
  const val = (label) => { const i = lines.findIndex(l=>l.toLowerCase()===label); return i>=0 && lines[i+1] ? lines[i+1] : null; };
  out.colour = val('colour'); out.fuel = val('fuel type');
  const fr = val('date registered') || val('date of first registration') || val('date first used'); out.firstReg = toISO(parseDate(fr||''));
  const me = val('mot valid until') || val('mot expired on'); out.motExpiry = toISO(parseDate(me||''));
  // reg + make/model: the first line that looks like a UK reg, then the next line
  const regRe = /^([A-Z]{2}\d{2} ?[A-Z]{3}|[A-Z]\d{1,3} ?[A-Z]{3}|[A-Z]{3} ?\d{1,3}[A-Z]|[A-Z]{1,3} ?\d{1,4}|\d{1,4} ?[A-Z]{1,3})$/;
  // GOV.UK overview PDFs can include feedback/navigation text before the vehicle header.
  // Search the complete document rather than assuming the registration appears in its first 15 lines.
  for(let i=0;i<lines.length;i++){
    const candidate = lines[i].toUpperCase().replace(/\s+/g,' ').trim();
    if(regRe.test(candidate) && !/^\d+$/.test(candidate)){
      out.reg = candidate.replace(/\s/g,'');
      const next = lines[i+1] || '';
      if(/^(KAWASAKI|HONDA|YAMAHA|SUZUKI|BMW|TRIUMPH|DUCATI|APRILIA|KTM|ROYAL ENFIELD|HARLEY|CFMOTO|PIAGGIO|SYM|PEUGEOT)\b/i.test(next)) out.makeModel = next;
      else out.makeModel = next || null;
      break;
    }
  }
  // tests
  let cur = null, section = null, lastItem = null;
  const flush = () => { if(cur) out.tests.push(cur); cur = null; };
  for(let i=0;i<lines.length;i++){
    const l = lines[i], lo = l.toLowerCase();
    if(/^(safety recalls|we do not have recall|contact your local|check the mot history of a vehicle$|cookies)/i.test(l)){ flush(); cur=null; section=null; break; }
    if(lo === 'date tested'){
      flush(); cur = { date:null, result:null, mileage:null, mileageUnit:'mi', expiry:null, items:[] }; section=null; lastItem=null;
      cur.date = toISO(parseDate(lines[i+1]||'')); i++; continue;
    }
    if(!cur) continue;
    if(/^(pass|fail|passed|failed)$/i.test(l)){ cur.result = /^p/i.test(l)?'PASS':'FAIL'; continue; }
    if(lo === 'mileage' || lo==='odometer reading'){
      const n = lines[i+1]||''; i++;
      if(/not recorded|unreadable|unknown/i.test(n)) cur.mileage = null;
      else { cur.mileage = num(n); if(/km/i.test(n)) cur.mileageUnit='km'; }
      continue;
    }
    if(lo === 'expiry date'){ cur.expiry = toISO(parseDate(lines[i+1]||'')); i++; continue; }
    const sec = SECTION.find(([re])=>re.test(l));
    if(sec){ section = sec[1]; lastItem=null; continue; }
    if(NOISE.test(l)) { lastItem=null; continue; }
    if(section){
      // continuation of a wrapped line: previous item has an unclosed "(" or this line starts lower-case / with "("
      if(lastItem && ((lastItem.text.split('(').length > lastItem.text.split(')').length) || /^[a-z(]/.test(l))){
        lastItem.text += ' ' + l;
      } else {
        lastItem = { type: section, text: l }; cur.items.push(lastItem);
      }
    }
  }
  flush();
  for(const t of out.tests){ if(t.mileageUnit==='km' && t.mileage) t.mileage = Math.round(t.mileage*0.621371); for(const it of t.items) it.text = it.text.replace(/\s*\(\d+\.[^()]*(\([^()]*\)[^()]*)*\)/g,'').replace(/\s+/g,' ').trim(); }
  out.tests.sort((a,b)=> (b.date||'').localeCompare(a.date||''));
  return out;
}

// Convert DVSA MOT History API JSON into the same shape
export function fromMotApi(j){
  const v = Array.isArray(j) ? j[0] : j;
  const out = { reg: v.registration, makeModel: [v.make, v.model].filter(Boolean).join(' '), colour: v.primaryColour, fuel: v.fuelType,
    firstReg: (v.firstUsedDate||v.registrationDate||'').slice(0,10).replace(/\./g,'-')||null,
    motExpiry: null, tests: [] };
  for(const t of (v.motTests||[])){
    const items = (t.defects||t.rfrAndComments||[]).map(d=>{
      const ty = (d.type||'').toUpperCase();
      return { type: d.dangerous||ty==='DANGEROUS' ? 'dangerous' : ty==='MAJOR' ? 'major' : ty==='MINOR' ? 'minor' : ty==='FAIL' ? 'fail' : ty==='PRS' ? 'prs' : 'advisory', text: d.text };
    });
    let miles = num(t.odometerValue); if(miles && /^k/i.test(t.odometerUnit||'')) miles = Math.round(miles*0.621371);
    out.tests.push({ date: (t.completedDate||'').slice(0,10).replace(/\./g,'-'), result: /pass/i.test(t.testResult)?'PASS':'FAIL', mileage: t.odometerResultType==='READ'||!t.odometerResultType ? miles : null, mileageUnit:'mi', expiry: (t.expiryDate||'').slice(0,10).replace(/\./g,'-')||null, items });
  }
  out.tests.sort((a,b)=> (b.date||'').localeCompare(a.date||''));
  out.motExpiry = out.tests.find(t=>t.result==='PASS')?.expiry || null;
  return out;
}

// ---------- 2. Review the MOT history ----------
const CATS = [
  { key:'corrosion', label:'Corrosion / rust', re:/corro|rust/i, cost:'£50–£300+', serious:true },
  { key:'forks', label:'Forks / suspension', re:/fork|suspension|shock|damper|stanchion|seal.*leak|oil leak.*(fork|suspension)/i, cost:'£120–£250 for fork seals', serious:true },
  { key:'steering', label:'Steering / head bearings / play', re:/steering|head ?(race|bearing)|play|swinging arm|swingarm|bearing/i, cost:'£80–£250', serious:true },
  { key:'brakes', label:'Brakes', re:/brake|disc|pad|caliper|lever/i, cost:'£40–£250' },
  { key:'tyres', label:'Tyres', re:/tyre|tire|tread/i, cost:'£250–£320 a pair' },
  { key:'chain', label:'Chain / sprockets', re:/chain|sprocket|drive/i, cost:'£120–£220 chain & sprockets' },
  { key:'exhaust', label:'Exhaust / noise', re:/exhaust|silencer|noise|noisy/i, cost:'£0–£300 (check it\'s road legal)' },
  { key:'oil', label:'Oil / fluid leaks', re:/oil|leak|fluid/i, cost:'varies – find the source' },
  { key:'lights', label:'Lights / electrics', re:/lamp|light|indicator|headlamp|horn|electric|wiring|reflector/i, cost:'£5–£60' },
  { key:'frame', label:'Frame / structure', re:/frame|structure|subframe|weld|crack/i, cost:'walk away if structural', serious:true },
  { key:'wheels', label:'Wheels', re:/wheel|spoke|rim/i, cost:'£30–£200' },
  { key:'mirrors', label:'Mirrors / controls', re:/mirror|throttle|cable|footrest|grip/i, cost:'£10–£60' },
];
export const catOf = text => CATS.find(c=>c.re.test(text)) || { key:'other', label:'Other', cost:'' };

export function reviewMot(mot, opts={}){
  const now = opts.now ? new Date(opts.now) : new Date();
  const checks = []; // {level:'good'|'info'|'warn'|'bad', title, detail}
  const add = (level,title,detail='') => checks.push({level,title,detail});
  const tests = (mot.tests||[]).filter(t=>t.date);
  const asc = [...tests].sort((a,b)=>a.date.localeCompare(b.date));
  const stats = { tests: tests.length, passes: tests.filter(t=>t.result==='PASS').length, fails: tests.filter(t=>t.result==='FAIL').length };
  const years = d => (now - new Date(d))/ (365.25*864e5);

  if(!tests.length){ add('warn','No MOT tests found','Either the bike is under 3 years old, or the history didn\'t read properly. Check you uploaded the gov.uk "MOT history" page.'); return { checks, stats, latest:null, questions:[], fixList:[], mileageSeries:[], motScore:-10 }; }

  // Mileage
  const series = asc.filter(t=>t.mileage!=null).map(t=>({date:t.date, miles:t.mileage, result:t.result}));
  stats.lastMiles = series.length ? series[series.length-1].miles : null;
  let drops = [];
  for(let i=1;i<series.length;i++){ if(series[i].miles < series[i-1].miles - 50) drops.push([series[i-1],series[i]]); }
  if(drops.length){
    add('bad','Mileage goes DOWN between tests', drops.map(([a,b])=>`${fmtMiles(a.miles)} (${fmtD(a.date)}) → ${fmtMiles(b.miles)} (${fmtD(b.date)})`).join('; ')+'. Could be a replaced clock/dash (should come with paperwork) or clocking. Ask for proof.');
  } else if(series.length>=2) add('good','Mileage goes up steadily','No signs of clocking across '+series.length+' readings.');
  const missing = tests.filter(t=>t.mileage==null).length; if(missing) add('info', `${missing} test${missing>1?'s':''} without a mileage reading`, 'Not unusual on older records, but note it.');

  // Recent use
  if(series.length>=2 && !drops.length){
    const a = series[Math.max(0, series.length-3)], b = series[series.length-1];
    const yrs = Math.max(0.5,(new Date(b.date)-new Date(a.date))/(365.25*864e5));
    const perYr = Math.round((b.miles-a.miles)/yrs); stats.recentPerYear = perYr;
    const first = mot.firstReg ? years(mot.firstReg) : null;
    stats.avgPerYear = first ? Math.round(b.miles/Math.max(1,first)) : null;
    if(perYr < 300) add('warn','Barely used recently',`About ${fmtMiles(perYr)} a year lately. Bikes that sit get perished seals, sticky brakes, old fuel and flat batteries.`);
    else if(perYr > 8000) add('info','High recent use',`About ${fmtMiles(perYr)} a year lately – check chain, tyres, wheel bearings and service history.`);
    else add('good','Regular use',`About ${fmtMiles(perYr)} a year over the last few tests.`);
  }

  // Gaps in MOT cover
  const gaps = [];
  let coverEnd = null; // end of the last MOT cover (pass expiry, or the date of a failed test)
  for(const t of asc){
    if(coverEnd){ const gapM = monthsBetween(coverEnd, t.date); if(gapM >= 3) gaps.push({from:coverEnd, to:t.date, months:gapM}); }
    if(t.result==='PASS') coverEnd = t.expiry || addMonths(t.date,12);
    else if(!coverEnd || t.date > coverEnd) coverEnd = t.date;
  }
  if(gaps.length){
    const big = gaps.filter(g=>g.months>=12);
    add(big.length?'warn':'info', `${gaps.length} gap${gaps.length>1?'s':''} with no MOT`, gaps.map(g=>`${Math.round(g.months)} months (${fmtD(g.from)} → ${fmtD(g.to)})`).join('; ')+'. Usually laid up (SORN). Long lay-ups are hard on seals, brakes, fuel system and tyres.');
  } else if(asc.length>=3) add('good','MOT’d every year without gaps');

  // Fails
  const recentFails = tests.filter(t=>t.result==='FAIL' && years(t.date) <= 4);
  if(recentFails.length >= 2) add('warn', `${recentFails.length} failed MOTs in the last 4 years`, recentFails.map(t=>fmtD(t.date)+': '+(t.items.filter(i=>i.type!=='advisory').map(i=>i.text).join('; ')||'reasons not listed')).join(' | '));
  else if(recentFails.length === 1) add('info','1 failed MOT in the last 4 years', fmtD(recentFails[0].date)+': '+(recentFails[0].items.filter(i=>i.type!=='advisory').map(i=>i.text).join('; ')||'reasons not listed')+'. Normal if it was fixed and retested.');
  else if(stats.fails===0 && tests.length>=3) add('good','Never failed an MOT', `${stats.passes} passes in a row.`);
  const dangerous = tests.filter(t=>years(t.date)<=5).flatMap(t=>t.items.filter(i=>i.type==='dangerous').map(i=>({...i,date:t.date})));
  if(dangerous.length) add('warn','Dangerous defects in the last 5 years', dangerous.map(d=>fmtD(d.date)+': '+d.text).join(' | '));

  // Current MOT
  const latest = tests[0];
  const expiry = mot.motExpiry || tests.find(t=>t.result==='PASS')?.expiry;
  if(expiry){
    const daysLeft = Math.round((new Date(expiry)-now)/864e5);
    stats.motDaysLeft = daysLeft;
    if(daysLeft < 0) add('bad','MOT has expired', `Expired ${fmtD(expiry)}. It can only be ridden to a pre-booked MOT. Price it as "needs MOT + whatever it fails on".`);
    else if(daysLeft < 60) add('warn','MOT runs out soon', `Expires ${fmtD(expiry)} (${daysLeft} days). Ask the seller to put a fresh MOT on it, or knock the price down.`);
    else add('good','MOT has time left', `Valid until ${fmtD(expiry)}.`);
  }

  // Advisories – latest test and recurring
  const lastPass = tests.find(t=>t.result==='PASS');
  const latestItems = (latest?.items||[]).concat(latest?.result==='FAIL' && lastPass && lastPass!==latest ? lastPass.items : []);
  const fixList = latestItems.filter(i=>i.type!=='prs').map(i=>({ text:i.text, type:i.type, cat:catOf(i.text) }));
  if(fixList.length) add('info', `${fixList.length} item${fixList.length>1?'s':''} on the latest test`, fixList.map(f=>f.text).join('; '));
  else if(latest) add('good','Clean latest MOT','No advisories on the most recent test.');

  const catYears = {};
  for(const t of tests.filter(t=>years(t.date)<=6)) for(const it of t.items){ const c = catOf(it.text); (catYears[c.key] ||= {cat:c, dates:new Set(), texts:[]}).dates.add(t.date); catYears[c.key].texts.push(it.text); }
  const recurring = Object.values(catYears).filter(x=>x.dates.size>=2 && x.cat.key!=='other');
  for(const r of recurring) add(r.cat.serious?'warn':'info', `Keeps coming up: ${r.cat.label}`, `Mentioned on ${r.dates.size} tests in the last 6 years – e.g. "${r.texts[0]}".`);
  const serious = Object.values(catYears).filter(x=>x.cat.serious && x.dates.size===1);
  for(const s of serious) if(!recurring.includes(s)) add('info', `${s.cat.label} mentioned`, `"${s.texts[0]}" (${fmtD([...s.dates][0])}). Look closely at this on the day.`);

  // Long-ago advisories that never came back are a good sign
  const resolved = Object.values(catYears).length===0 && tests.some(t=>t.items.length && years(t.date)>6);
  if(resolved) add('good','Old advisories haven’t come back');

  // Age
  if(mot.firstReg){ stats.age = Math.floor(years(mot.firstReg)); }

  // Questions to ask the seller
  const q = [];
  if(drops.length) q.push('The MOT history shows the mileage going down – has the clock or dash been replaced? Do you have the paperwork?');
  if(gaps.some(g=>g.months>=12)) q.push(`It had no MOT for ${Math.round(Math.max(...gaps.map(g=>g.months)))} months at one point – was it off the road, and was anything done before it went back on?`);
  if(expiry && (new Date(expiry)-now)/864e5 < 60) q.push('The MOT runs out soon – will you put a fresh 12-month MOT on it?');
  for(const f of fixList){
    const k = f.cat.key;
    if(k==='tyres') q.push('Have the tyres been changed since the last MOT? What are the date codes on them?');
    else if(k==='brakes') q.push(`The last MOT flagged "${f.text}" – has that been done?`);
    else if(k==='exhaust') q.push('Is the exhaust standard? If not, is it road legal (E-marked) and do you have the original?');
    else if(k==='forks') q.push('Have the fork seals been done? Any oil on the fork legs?');
    else if(k==='chain') q.push('When were the chain and sprockets last changed?');
    else if(k==='corrosion') q.push(`The MOT mentions "${f.text}" – how bad is it now? Can you send a photo?`);
    else q.push(`The last MOT advised "${f.text}" – has that been sorted?`);
  }
  q.push('Do you have the service history and receipts? When was it last serviced?');
  q.push('Has it ever been dropped, crashed or recorded as an insurance write-off?');

  // MOT component of the score (-30..+10)
  let motScore = 0;
  for(const c of checks){ motScore += c.level==='bad' ? -15 : c.level==='warn' ? -5 : c.level==='good' ? 2 : 0; }
  motScore = Math.max(-30, Math.min(10, motScore));

  return { checks, stats, latest, expiry, fixList, questions:[...new Set(q)], mileageSeries: series, gaps, motScore };
}

// ---------- 3. Identify the model, ABS and price fit, and score the whole listing ----------
// Strict marketplace filter: the advert title must identify the actual motorcycle,
// not merely mention a compatible model in an accessories advert.
export function isWholeBikeListing(title){
  const t = String(title || '').trim();
  if (!t || !identify(t)) return false;
  // Reject component/part adverts even when the bike model is mentioned for compatibility.
  const hardParts = /\b(?:engines?|gearboxes?|engine casings?|cylinder heads?|crankcases?|frames?|forks?|shock absorbers?|suspension kits?|radiators?|wheels?|rims?|tyres?|tires?|chains?|sprockets?|brake discs?|calipers?|mirrors?|fairings?|body panels?|windscreens?|windshields?|screens?|crash bars?|engine guards?|hand guards?|phone holders?|phone mounts?|sat nav mounts?|brackets?|manuals?|stickers?|decals?|key fobs?|spares?|parts?|exhausts?|silencers?|mufflers?|stators?|alternators?|fuel pumps?|switches?|instrument clusters?|speedometers?|dash clocks?|fog ?lamps?|air filters?|oil|lubricants?|tools?|balancing tools?|seats?|seat units?|pillion seats?|saddles?|ignition coils?|stick coils?|coils?|spark plugs?|swingarms?|swing arms?|mudguards?|fenders?|headlights?|taillights?|tail lights?|indicators?|induction kits?|carburettors?|carbs?|throttle bodies?|clutches?|clutch kits?|regulators?|rectifiers?|batteries?|wiring looms?|loom|starter motors?|fuel tanks?|petrol tanks?|radiator guards?|chain guards?|belly pans?|bellypans?|number plates?|registration plates?|bolts?|fasteners?)\b/i;
  const accessories = /\b(?:top ?box(?:es)?|top cases?|hard cases?|case systems?|aluminium cases?|aluminum cases?|pannier sets?|pannier kits?|panniers?|luggage kits?|luggage systems?|luggage|storage box(?:es)?|side cases?|tail ?bags?|tank ?bags?|pannier racks?|luggage racks?|seat covers?|bike covers?)\b/i;
  if (/\b(?:breaking|spares?\s*(?:or|\/|&|and)\s*repairs?|spares|repair project|project bike|non[- ]?(?:runner|starter|running)|not running|parts only|not a complete bike|donor bike|engine only|gearbox only|frame only|salvage)\b/i.test(t)) return false;
  // Trailers, horseboxes and caravans share names with bikes (e.g. the Bateson "Deauville" horse trailer)
  if (/\b(?:trailers?|horse ?box(?:es)?|bateson|ifor williams|caravans?|motorhomes?|campervans?)\b/i.test(t)) return false;
  const partHit = hardParts.exec(t) || accessories.exec(t);
  if (!partHit) return true;
  // A whole bike advert often lists its extras in the title ("V-Strom 650, crash bars, heated grips, 12 months MOT").
  // Keep it when the title has clear complete-bike signs and nothing saying the part "fits" a bike.
  const bikeSigns = (t.match(/\b(?:19[89]\d|20[0-2]\d)\b|\bmot\b|\bmiles?\b|\bmileage\b|\b\d{1,3}k\b|\bv5c?\b|\bhpi\b|\babs\b|\bowners?\b|\bride away\b|\bfsh\b|\bservice history\b|\bdct\b|\b(?:motor ?bike|motorcycle)\b|\b[A-Z]{2}\d{2}\s?[A-Z]{3}\b|\b\d{2} ?reg\b/gi) || []).length;
  const fitsPart = /\b(?:fits?|to fit|compatible|suits?|suitable for|replacement|oem|genuine part|pair of|set of)\b/i.test(t);
  if (fitsPart) return false;
  const modelMatch = identify(t)?.re.exec(t);
  if (!modelMatch || partHit.index < modelMatch.index) return false; // "Exhaust Suzuki DL650…" is a part
  // the part reads as an included extra: after "with/inc/fitted/comes with", or in a list after a separator
  const lead = t.slice(modelMatch.index + modelMatch[0].length, partHit.index);
  const asExtra = /\b(?:with|w\/|inc(?:l|luding|ludes)?|fitted|comes with|plus)\b|[,+&*\-–|\/]/i.test(lead);
  if (asExtra && bikeSigns >= 1) return true;
  if (/\b(?:with|inc(?:l|luding|ludes)?|fitted|comes with)\b/i.test(lead)) return true;
  if (bikeSigns >= 2) return true;
  return false;
  return true;
}
export function identify(text, year){
  const m = MODELS.find(m=>m.re.test(text||''));
  return m || null;
}
export function inferAbs(text, model, year){
  const t = String(text||'');
  if(/\b(non|no|without)[\s-]?abs\b|abs\s*(not fitted|n\/a)/i.test(t)) return 'no';
  if(/\babs\b/i.test(t)) return 'yes';
  if(model?.absCode && model.absCode.test(t)) return 'yes';
  if(model?.absFrom && year && year >= model.absFrom) return 'likely';
  return 'unknown';
}
export function priceGuide(model, year){
  if(!model || !year) return null;
  const band = model.prices.find(([a,b])=>year>=a && year<=b);
  return band ? { low: band[2], high: band[3], mid: Math.round((band[2]+band[3])/2) } : null;
}
export function writeOffFrom(text){
  const m = String(text||'').match(/\bcat(?:egory)?\.?\s*([abcdns])\b/i);
  return m ? m[1].toUpperCase() : null;
}

export function dealScore(l, review, cfg={}){
  const budget = cfg.budget ?? DEFAULTS.budget;
  const reasons = []; // [points, text]
  const r = (p,t) => reasons.push([p,t]);
  let s = 65;
  const model = l.modelKey ? MODELS.find(m=>m.key===l.modelKey) : identify(l.title+' '+(l.makeModel||''), l.year);


  if(l.price){
    const g = priceGuide(model, l.year);
    if(g){
      const diff = (l.price - g.mid)/g.mid;
      if(diff < -0.35) r(-4, `Very cheap for a ${l.year} (guide £${g.low.toLocaleString()}–£${g.high.toLocaleString()}) – find out why`);
      else if(diff < -0.1) r(8, `Below the usual £${g.low.toLocaleString()}–£${g.high.toLocaleString()} for a ${l.year}`);
      else if(diff <= 0.15) r(3, `Fair price (guide £${g.low.toLocaleString()}–£${g.high.toLocaleString()})`);
      else r(-6, `Above the usual £${g.low.toLocaleString()}–£${g.high.toLocaleString()} for a ${l.year}`);
    }
  }
  const miles = l.mileage ?? review?.stats?.lastMiles;
  if(miles!=null){
    if(miles > 45000) r(-10, `High mileage (${fmtMiles(miles)})`);
    else if(miles > 30000) r(-4, `Fairly high mileage (${fmtMiles(miles)})`);
    else if(miles < 15000) r(4, `Low mileage (${fmtMiles(miles)})`);
  }
  if(l.mileage && review?.stats?.lastMiles && l.mileage + 200 < review.stats.lastMiles) r(-15, `Advert says ${fmtMiles(l.mileage)} but the last MOT recorded ${fmtMiles(review.stats.lastMiles)}`);
  const wo = l.writeOff;
  if(wo==='S'||wo==='C') r(-15, `Cat ${wo} write-off (structural / expensive repair) – cheaper insurance is harder`);
  else if(wo==='N'||wo==='D') r(-5, `Cat ${wo} write-off (non-structural) – should be cheaper`);
  else if(wo==='A'||wo==='B') r(-60, `Cat ${wo} – should never be on the road`);
  if(l.distance!=null){ if(l.distance > 100) r(-10, `${Math.round(l.distance)} miles away`); else if(l.distance > 50) r(-4, `${Math.round(l.distance)} miles away`); else if(l.distance <= 25) r(3, `Local (${Math.round(l.distance)} miles)`); }
  if(review){ r(review.motScore, review.motScore>=4 ? 'MOT history looks good' : review.motScore>=-5 ? 'MOT history: a few things to check' : 'MOT history has red flags'); }
  else r(-3, 'No MOT history checked yet');
  if(l.seller==='dealer') r(3, 'Dealer – 30-day right to reject & 6 months’ cover under the Consumer Rights Act');
  if(l.replyReview){ const rr = l.replyReview; if(rr.scoreAdj) r(rr.scoreAdj, `Seller replies: ${rr.verdictText}`); }
  for(const [p] of reasons) s += p;
  s = Math.max(0, Math.min(100, Math.round(s)));
  const verdict = s>=75 ? 'Strong' : s>=60 ? 'Worth a look' : s>=45 ? 'Caution' : 'Avoid';
  return { score:s, verdict, reasons: reasons.sort((a,b)=>Math.abs(b[0])-Math.abs(a[0])), model };
}

// ---------- helpers ----------
export function findRegs(text){
  const t = String(text||'').toUpperCase();
  const found = new Set();
  const re = /\b([A-Z]{2}(?:0[2-9]|[1-9]\d)\s?[A-Z]{3})\b/g; let m;
  while((m = re.exec(t))){ const r = m[1].replace(/\s/g,''); const age = +r.slice(2,4); if(age<=26 || (age>=51 && age<=76)) found.add(r); }
  const pre = /\b([A-HJ-NP-Y]\d{1,3}\s?[A-Z]{3})\b/g;
  while((m = pre.exec(t))){ const r = m[1].replace(/\s/g,''); if(!/^(V\d|K\d{3})/.test(r)) found.add(r); }
  return [...found].filter(r=>!/^(ABS|CAT|MOT)/.test(r));
}
export function fmtMiles(n){ return n==null ? '?' : Math.round(n).toLocaleString('en-GB')+' mi'; }
export function fmtD(iso){ if(!iso) return '?'; const d=new Date(iso); return d.toLocaleDateString('en-GB',{month:'short',year:'numeric',timeZone:'UTC'}); }
function addMonths(iso,m){ const d=new Date(iso); d.setUTCMonth(d.getUTCMonth()+m); return d.toISOString().slice(0,10); }
function monthsBetween(a,b){ return (new Date(b)-new Date(a))/(30.44*864e5); }

// Haversine miles
export function miles(a,b){ if(!a||!b) return null; const R=3958.8,toR=x=>x*Math.PI/180; const dLat=toR(b.lat-a.lat), dLon=toR(b.lon-a.lon); const h=Math.sin(dLat/2)**2+Math.cos(toR(a.lat))*Math.cos(toR(b.lat))*Math.sin(dLon/2)**2; return 2*R*Math.asin(Math.sqrt(h)); }

// ---------- 4. Requirement fit: how well this bike matches what Billy wants ----------
export const EXTRAS = [
  ['luggage', /pannier|top ?box|side ?(case|box)|luggage|shad|givi|hepco|kappa|topcase/i, 'Luggage'],
  ['grips', /heated grips?/i, 'Heated grips'],
  ['screen', /(touring|tall|higher|taller|larger|bigger)[\s-]*(screen|windscreen)|screen extender|wind deflector/i, 'Taller screen'],
  ['bars', /crash bars?|engine bars?|engine guards?|heed/i, 'Crash bars'],
  ['guards', /hand ?guards?/i, 'Hand guards'],
  ['stand', /centre ?stand|center ?stand/i, 'Centre stand'],
  ['history', /full (service )?history|fsh|service history|stamped/i, 'Service history'],
  ['tyres', /new tyres?|fresh tyres?/i, 'New tyres'],
];
export function extrasFrom(text){ return EXTRAS.filter(([,re])=>re.test(text||'')).map(([k,,label])=>({key:k,label})); }

export function fitScore(l, req={}){
  const R = { ...DEFAULTS, ...req };
  const model = l.modelKey ? MODELS.find(m=>m.key===l.modelKey) : identify((l.title||'')+' '+(l.makeModel||''));
  const ex = l.extras || extrasFrom((l.title||'')+' '+(l.desc||''));
  const has = k => ex.some(e=>e.key===k);
  const items = []; // {label, max, pts, met:'yes'|'part'|'no'|'unknown', note}
  const add = (label,max,pts,note) => items.push({label,max,pts:Math.max(0,Math.min(max,Math.round(pts))),met: pts>=max*0.85?'yes':pts<=max*0.25?'no':'part', note});
  const unknownModel = !model;
  const m = model || { comfort:3, touring:3, reliable:3, tall:3, fun:3, cc:null, hp:null, ins:null };

  const POS = ['','Sporty – leans you onto your wrists','Slight lean forward','Neutral, a little lean','Upright','Very upright, relaxed'];
  // Bikes that can be made to fit (bar risers, lowered pegs / taller seat) count as fitting; the parts go on the price.
  const rmodRaw = R.allowRisers ? riserMod(model, (l.title||'')+' '+(l.desc||'')) : null;
  const rmod = rmodRaw && rmodRaw.comfort > m.comfort ? rmodRaw : null;
  const lmodRaw = R.allowLegroom ? legroomMod(model) : null;
  const lmod = lmodRaw && lmodRaw.tall > m.tall ? lmodRaw : null;
  const modParts = [rmod && { what: rmod.note.replace(/\s*\(.*\)$/,'').replace(/, as the.*$/,''), cost: rmod.cost }, lmod && { what: 'lowered pegs or a taller seat', cost: lmod.cost }].filter(Boolean);
  const modCost = modParts.reduce((a,x)=>a+x.cost,0);
  if(rmod) add('Upright, back-friendly riding position', 20, 20, `Fits once you fit ${rmod.note} – cost added to the price (standard: ${POS[m.comfort].toLowerCase()})`);
  else add('Upright, back-friendly riding position', 20, m.comfort/5*20, unknownModel ? 'Unknown model – sit on it first' : POS[m.comfort] + (model?.mod && !R.allowRisers ? ' (bar risers would help – turned off in Your wants)' : ''));
  const abs = l.abs || 'unknown';
  add('ABS', 15, abs==='yes'?15:abs==='likely'?13:abs==='unknown'?9:0, abs==='yes'?'Advert states ABS – verify the warning light goes out':abs==='likely'?'Likely for this model/year – verify on the bike':abs==='no'?'Not fitted'+(R.absRequired?' – your must-have':''):'Not stated – potential match; ask the seller');
  const price = l.price == null ? null : l.price + modCost; // bike + any parts needed to make it fit you
  const priceTxt = modCost && l.price != null ? ` (£${l.price.toLocaleString()} + £${modCost} for ${modParts.map(x=>x.what).join(' and ')})` : '';
  add(`Within £${R.budget.toLocaleString()} budget`, 15, price==null?8: price<=R.budget?15: price<=R.budget*1.1?8: price<=R.budget*1.25?3:0,
      price==null?'No price':(price<=R.budget?`£${(R.budget-price).toLocaleString()} under – spare for tyres, kit, insurance`:`£${(price-R.budget).toLocaleString()} over`) + priceTxt);
  const g = m.ins, q = l.quote;
  if(q){
    const mo = q/12, tgt = R.insMonthly;
    add(`Cheap to insure (~£${tgt}/month)`, 10, mo<=tgt?10: mo<=tgt*1.33?7: mo<=tgt*1.67?4: mo<=tgt*2.2?2:0, `Your quote: £${Math.round(q).toLocaleString('en-GB')}/yr (£${Math.round(mo)}/month)`);
  } else add(`Cheap to insure (~£${R.insMonthly}/month)`, 10, g==null?5: g<=R.maxInsGroup-1?10: g<=R.maxInsGroup?8: g<=R.maxInsGroup+2?4:0,
      g==null?'Insurance group unknown – get a quote':`Group ${g}${m.insApprox?' (approx.)':''} of 17${g>R.maxInsGroup?' – likely over budget':''} · estimate until you add a quote`);
  const tourPts = m.touring/5*7 + (has('luggage')?2:0) + ((has('screen')||has('grips'))?1:0);
  add('Touring ready', 10, tourPts, [has('luggage')&&'luggage included', has('screen')&&'taller screen', has('grips')&&'heated grips'].filter(Boolean).join(', ') || (m.touring>=4?'Good tourer – add luggage':'Basic for touring'));
  add('Reliable & cheap to run', 10, m.reliable/5*10 + (has('history')?0.5:0), ['','Known issues','Average','Decent','Very reliable','Bulletproof reputation'][m.reliable] + (has('history')?' · service history mentioned':''));
  const hpPts = m.hp==null?2: m.hp>=65?4: m.hp>=55?2.5: 1;
  const tallEff = lmod ? 5 : m.tall;
  const roomWord = t => t>=5?'roomy':t>=4?'good legroom':'a bit cramped';
  add('Room & power for 6ft, 115kg', 10, tallEff/5*6 + hpPts, (m.hp ? `${m.hp}bhp${m.hp<60?' – may feel stretched two-up':''}; ` : '') +
    (lmod ? `fits once you fit ${lmod.note} – cost added to the price (standard: ${roomWord(m.tall)})` : (unknownModel ? 'Check legroom when you sit on it' : roomWord(m.tall) + (model?.leg && !R.allowLegroom ? ' (lowered pegs or a taller seat would help – turned off in Your wants)' : ''))));
  const cc = m.cc;
  add(`${R.preferCc}cc+ (nice to have)`, 5, cc==null?2: cc>=R.preferCc?5: cc>=R.preferCc*0.8?3.5: cc>=600?2:0.5, cc?`${cc}cc`:'Unknown');
  add('Weekend fun', 5, m.fun, ['','Plain','Steady','Fun enough','Fun','Great fun'][m.fun]);

  let score = items.reduce((a,i)=>a+i.pts,0);
  const dealbreakers = [];
  if(R.absRequired && abs==='no'){ dealbreakers.push('No ABS'); score = Math.min(score, 35); }
  if(price!=null && price > R.budget){ dealbreakers.push('Over budget'); }
  return { score: Math.round(score), items, extras: ex, model, dealbreakers, modCost, modParts, totalPrice: price };
}

// Overall = 50% fits-you + 50% deal & condition
export function scoreListing(l, review, req={}){
  const fit = fitScore(l, req);
  const deal = dealScore(l, review, req);
  let overall = Math.round(fit.score*0.5 + deal.score*0.5);
  if(fit.dealbreakers.length) overall = Math.min(overall, 40);
  const verdict = fit.dealbreakers.includes('No ABS') ? 'No ABS' : fit.dealbreakers.includes('Over budget') ? 'Over budget' : l.abs==='unknown' ? 'Check ABS' : l.abs==='likely' ? 'Verify ABS' : overall>=75 ? 'Strong' : overall>=62 ? 'Worth a look' : overall>=48 ? 'Caution' : 'Avoid';
  return { score: overall, verdict, fit, deal, reasons: deal.reasons, model: fit.model };
}

// ---------- 5. Likely spend in the first year ----------
const FIX_COST = { tyres:280, chain:170, brakes:80, forks:180, corrosion:100, steering:150, wheels:80, lights:20, mirrors:30, oil:80, exhaust:0, frame:0, other:50 };
export function firstYearCost(l, review, req = {}){
  const lines = [];
  if(l.price) lines.push(['Bike', l.price]);
  if(l.delivery) lines.push(['Delivery', l.delivery]);
  if(review){
    const seen = new Set();
    for(const f of review.fixList){ const k=f.cat.key; if(seen.has(k)) continue; seen.add(k); const c = FIX_COST[k] ?? 50; if(c) lines.push([`${f.cat.label} (MOT ${f.type})`, c]); }
    if(review.stats?.motDaysLeft != null && review.stats.motDaysLeft < 60) lines.push(['MOT due soon', 30]);
  }
  if(l.quote) lines.push(['Insurance (your quote)', Math.round(l.quote)]);
  { const mdl = l.modelKey ? MODELS.find(m=>m.key===l.modelKey) : identify(l.title||''); const rm = (req.allowRisers ?? l.allowRisers ?? true) ? riserMod(mdl, (l.title||'')+' '+(l.desc||'')) : null;
    if(rm && mdl && rm.comfort > mdl.comfort) lines.push([`Riding position: ${rm.note.replace(/\s*\(.*\)$/,'').replace(/, as the.*$/,'')}`, rm.cost]); }
  { const mdl = l.modelKey ? MODELS.find(m=>m.key===l.modelKey) : identify(l.title||''); const lg = (req.allowLegroom ?? true) ? legroomMod(mdl) : null;
    if(lg && mdl && lg.tall > mdl.tall) lines.push(['Legroom: lowered pegs or a taller seat', lg.cost]); }
  lines.push(['Security (disc lock, chain, cover)', 150]);
  const total = lines.reduce((a,[,v])=>a+v,0);
  return { lines, total, complete: !!(l.price && l.quote && review) };
}

// ---------- mileage from advert text (title first; ignores "every 3,000 miles" service intervals) ----------
export function mileageFrom(title='', desc=''){
  const t = String(title), d = String(desc);
  const k = t.match(/\b(\d{1,3}(?:\.\d)?)\s?k\b(?!\s*(?:w|kw|cc|bhp))/i); if(k){ const n = Math.round(parseFloat(k[1])*1000); if(n>=500 && n<=150000) return n; }
  const tm = t.match(/(\d{1,3}(?:,\d{3})+|\d{4,6})\s*(?:miles|mi\b|mls)/i); if(tm) return +tm[1].replace(/,/g,'');
  const text = t + ' \n ' + d;
  const BAD = /(every|ever|each|per|interval|service[ds]?|oil|annual|a year|p\/a|pa\b|range|tank|warranty|delivery|within|radius|away|from)\W*(?:\w+\W+){0,2}$/i;
  const cands = [];
  const re = /(\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d)?\s?k|\d{3,6})(\s*(?:miles|mi\b|mls|k miles))?/gi; let m;
  while((m = re.exec(text))){
    let raw = m[1], n = /k$/i.test(raw.trim()) ? Math.round(parseFloat(raw)*1000) : +raw.replace(/,/g,'');
    if(m[2] && /k miles/i.test(m[2])) n = n < 1000 ? n*1000 : n;
    if(n < 300 || n > 150000 || (n >= 1980 && n <= 2030 && !m[2])) continue;
    const before = text.slice(Math.max(0, m.index-28), m.index);
    if(BAD.test(before)) continue;
    let score = 0;
    if(m[2]) score += 2;
    if(/(only|done|covered|mileage|odometer|odo|clock|showing|genuine|low)\W*(?:\w+\W+){0,2}$/i.test(before)) score += 3;
    if(!m[2] && score === 0) continue;
    cands.push([score, n]);
  }
  cands.sort((a,b)=>b[0]-a[0]);
  return cands.length ? cands[0][1] : null;
}

// Reject mileages that can't be right ("400 miles" on a 2008 bike usually comes from "done 400 miles since…")
export function plausibleMileage(m, year, now = new Date()){
  if(m == null || !isFinite(m)) return null;
  if(m < 50 || m > 200000) return null;
  const age = year ? now.getUTCFullYear() - year : null;
  if(age != null && age >= 4 && m < 1000) return null;
  return Math.round(m);
}

// ---------- 6. Seller replies: pull facts out of what the seller wrote, flag risks, re-judge the bike ----------
const Q_TOPICS = [
  { key:'reg',      q:'What is the registration, so I can check the MOT history?', re:/\b[A-Z]{2}\d{2}\s?[A-Z]{3}\b|\breg(?:istration)?\b/i },
  { key:'abs',      q:'Does it have ABS (does the ABS light come on and go out)?', re:/\babs\b|anti[- ]?lock/i },
  { key:'mileage',  q:'What is the exact mileage?', re:/\b\d{1,3}(?:,\d{3})+\b|\b\d{1,3}k\b|\bmiles?\b|\bmileage\b|\bclock\b/i },
  { key:'damage',   q:'Has it been dropped, crashed or had any damage?', re:/\bdrop(?:ped)?\b|\bcrash|\bdamage|\bscratch|\bscuff|\bdent|\bdown\b|\boff\b.*\b(?:road|bike)\b|\btipped|\bfell/i },
  { key:'writeoff', q:'Has it ever been an insurance write-off (Cat N/S/C/D)?', re:/\bcat(?:egory)?\s*[abcdns]\b|write[- ]?off|written off|insurance (?:loss|claim)|\bhpi\b/i },
  { key:'service',  q:'Is there service history, and when was it last serviced?', re:/servic|\bfsh\b|history|stamp|receipts?|oil change/i },
  { key:'mot',      q:'How long is left on the MOT?', re:/\bmot\b/i },
  { key:'tyres',    q:'How old are the tyres, and when were the chain and sprockets done?', re:/tyres?|tires?|chain|sprocket/i },
  { key:'faults',   q:'Any warning lights, leaks or starting problems?', re:/warning|light|leak|start(?:s|ing)?|runs?|faults?|issues?|problems?|perfect/i },
  { key:'v5',       q:'Is the V5C (logbook) in your name?', re:/\bv5c?\b|log ?book|in my name|registered keeper/i },
  { key:'keys',     q:'How many keys come with it?', re:/\bkeys?\b/i },
];
const num2 = s => { const k = String(s).match(/^(\d{1,3}(?:\.\d)?)k$/i); return k ? Math.round(parseFloat(k[1])*1000) : parseInt(String(s).replace(/[^\d]/g,''),10); };

export function analyseReply(text, l = {}){
  const t = String(text||'').replace(/\s+/g,' ').trim();
  const lo = t.toLowerCase();
  const facts = {}, good = [], warn = [], red = [];
  const has = re => re.test(t);
  // --- availability
  if (has(/\b(?:sold|sale agreed|gone now|no longer (?:available|for sale)|been sold|has gone|deposit taken|it'?s gone)\b/i) && !has(/\bnot sold\b|\bstill (?:available|for sale)\b/i)) facts.sold = true;
  if (has(/\bstill (?:available|for sale|got it)\b|\byes,? (?:it'?s )?(?:still )?available\b/i)) facts.available = true;
  // --- reg
  const reg = findRegs(t)[0]; if (reg) { facts.reg = reg; good.push(`Gave the reg (${reg}) – check the MOT history`); }
  // --- ABS
  if (has(/\b(?:no|not|without|doesn'?t have|hasn'?t got|isn'?t)\b[^.]{0,20}\babs\b|\bnon[- ]?abs\b/i)) { facts.abs = 'no'; red.push('No ABS – fails your must-have'); }
  else if (has(/\babs\b/i)) { facts.abs = 'yes'; good.push('Confirmed ABS'); }
  // --- mileage
  let mmVal = null;
  { const re = /(\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d)?k|\d{4,6})\s*(?:miles|mi\b|on the clock)?/gi; let m;
    while ((m = re.exec(t))) {
      const before = t.slice(Math.max(0, m.index - 30), m.index), after = t.slice(m.index + m[0].length, m.index + m[0].length + 12);
      if (/\b(?:at|every|each|per|since|in|by|interval|valves?|service[ds]?|oil|£)\W*$/i.test(before)) continue; // "valves done at 32k", "serviced every 3000 miles"
      const strong = /miles|mi\b|on the clock/i.test(m[0]) || /(?:mileage|clock(?:ed)?|clock shows|shows|showing|reads|covered|odometer|odo)\W*(?:is|of|=|:)?\W*$/i.test(before);
      if (!strong) continue;
      const n = num2(m[1]); if (n >= 100 && n < 200000 && !/^\s*(?:a year|per year|pa\b)/i.test(after)) { mmVal = n; break; }
    } }
  if (mmVal) { const n = mmVal; facts.mileage = n;
    if (l.mileage && Math.abs(n - l.mileage) > Math.max(1500, l.mileage*0.1)) red.push(`Mileage doesn't match the advert (advert ${l.mileage.toLocaleString('en-GB')}, reply ${n.toLocaleString('en-GB')})`); }
  // --- write-off
  const cat = t.match(/\bcat(?:egory)?\.?\s*([abcdns])\b/i);
  if (cat && !has(/\b(?:not|never|no)\b[^.]{0,25}\bcat/i)) { facts.writeOff = cat[1].toUpperCase(); (/[SCAB]/.test(facts.writeOff) ? red : warn).push(`Cat ${facts.writeOff} write-off – price should reflect it, and some insurers won't cover it`); }
  else if (has(/\b(?:not|never|no)\b[^.]{0,25}\b(?:cat|write[- ]?off|written off|insurance claim)|\bclear hpi\b|hpi clear/i)) good.push('Says it has never been written off / HPI clear');
  // --- damage
  if (has(/\b(?:never|not been|no)\b[^.]{0,20}\b(?:dropped|crashed|damage|accident|down)\b/i)) good.push('Says it has never been dropped or crashed');
  else if (has(/\b(?:drop|dropped|crashed|crash|accident|tipped over|fell over|went down|low[- ]?side|slid|damage[d]?|bent|cracked|knocked over)\b/i)) warn.push('Mentions a drop, crash or damage – ask exactly what was damaged and what was replaced');
  if (has(/\bscratch|\bscuff|\bmarks?\b|\bchips?\b|\bcosmetic/i) && !has(/\bno (?:scratches|scuffs|marks)\b/i)) warn.push('Cosmetic marks mentioned – fine if priced in');
  // --- service / MOT / consumables
  if (has(/full service history|\bfsh\b|service book|stamped|all (?:the )?receipts|dealer serviced|main dealer/i)) { facts.history = true; good.push('Service history with paperwork'); }
  else if (has(/\b(?:no|not much|don'?t have|lost the|without)\b[^.]{0,20}\b(?:history|receipts|service book|paperwork)\b/i)) warn.push('Little or no service history – budget for a full service (£150–£250)');
  else if (has(/\bserviced|\bnew oil|oil (?:and filter )?change/i)) good.push('Recently serviced (ask for the receipt)');
  if (has(/\bvalve(?:s| clearances?)\b[^.]{0,30}\b(?:done|checked|adjusted|shimmed)\b/i)) good.push('Valve clearances done');
  const motM = t.match(/(\d{1,2})\s*months?\s*(?:mot|left|of mot)|mot\D{0,15}(?:till|until|to|expires?|runs? out)\s*([a-z]{3,9}(?:\s*\d{2,4})?)/i);
  if (motM) good.push(`MOT: ${motM[0].trim()}`);
  if (has(/\b(?:no|without|expired|out of)\s*(?:an\s*)?mot\b|\bmot (?:has )?(?:expired|ran out|run out)/i)) warn.push('No current MOT – price as "needs MOT + whatever it fails on"');
  if (has(/\bnew (?:front |rear )?tyres?\b|tyres? (?:are|were) (?:new|fitted|replaced)|fresh tyres/i)) { good.push('New tyres'); facts.extras = [...(facts.extras||[]), 'tyres']; }
  if (has(/\btyres?\b[^.]{0,30}\b(?:need|due|old|worn|cracking|perished)/i)) warn.push('Tyres need replacing soon (£250–£320 a pair)');
  if (has(/\bnew chain|chain (?:and|&) sprockets? (?:done|replaced|new)|new sprockets/i)) good.push('Chain and sprockets done');
  if (has(/\bchain\b[^.]{0,30}\b(?:need|due|worn|stretched|tight spot)/i)) warn.push('Chain and sprockets due (£120–£220)');
  // --- faults
  if (has(/\b(?:no|never any|zero)\b[^.]{0,15}\b(?:issues|problems|faults|warning lights|leaks)\b|runs? (?:perfect(?:ly)?|great|well|lovely|fine)|starts? (?:first time|every time|on the button)|faultless/i)) good.push('Says it runs well with no faults');
  if (has(/\b(?:warning light|engine light|eml|abs light (?:on|stays|comes)|fi light|leak(?:s|ing)?|misfire|rough idle|won'?t start|hard to start|smok|knock|rattle|clunk|slips|overheat)/i) && !has(/\bno (?:warning light|leaks?)/i)) red.push('Mentions a fault (warning light, leak, starting or engine noise) – get it diagnosed or walk away');
  // --- paperwork, ownership, finance
  if (has(/\b(?:no|lost|without|don'?t have|waiting for|applied for)\b[^.]{0,15}\b(?:v5c?|log ?book)\b|\bnew v5\b.*\b(?:on its way|applied)/i)) red.push('No V5C in hand – don’t pay until you’ve seen it and it matches the seller and the bike');
  else if (has(/\bv5c?\b|\blog ?book\b|in my name|registered keeper/i)) good.push('V5C/logbook confirmed');
  if (has(/\b(?:only|just)\s*(?:bought|had)\b[^.]{0,25}\b(?:weeks?|month|recently)|\bbought it (?:recently|last month|a few weeks)/i)) warn.push('Seller has only owned it a short time – ask why it’s being sold on (common with traders posing as private sellers)');
  if (has(/\boutstanding finance|still on finance|finance (?:on it|left|to clear|outstanding)/i)) red.push('Outstanding finance – the lender owns it until it’s settled');
  else if (has(/\bno (?:outstanding )?finance\b|finance (?:free|clear|paid off)/i)) good.push('No outstanding finance');
  const keys = t.match(/\b(one|1|two|2|both)\s*keys?\b|\b(?:only|just)\s*(?:the\s*)?one\s*key\b/i);
  if (keys) { if (/one|1|only/i.test(keys[0])) warn.push('Only one key – a spare costs £100–£200'); else good.push('Two keys'); }
  // --- price
  const priceM = t.match(/(?:take|accept|do it for|lowest(?: i'?(?:d|ll) go)?(?: is)?|knock (?:it )?(?:down )?to|£)\s*£?\s*(\d{3,5})/i);
  if (priceM && has(/take|accept|lowest|do it for|knock/i)) { const p = +priceM[1]; if (p >= 300 && (!l.price || p < l.price)) { facts.price = p; good.push(`Would take £${p.toLocaleString('en-GB')}${l.price?` (£${(l.price-p).toLocaleString('en-GB')} off)`:''}`); } }
  else if (has(/\bno offers\b|\bprice is firm\b|\bfirm price\b|\bnot negotiable\b|\bno silly offers\b/i)) warn.push('Price is firm');
  else if (has(/\bopen to (?:sensible )?offers\b|\bono\b|\bnegotiable\b|\bcan do a deal\b/i)) good.push('Open to offers');
  // --- scam / pressure signals
  if (has(/\bdeposit\b[^.]{0,30}\b(?:hold|secure|reserve)|\bsend (?:a )?deposit|\bpay(?:ment)? (?:up ?front|before (?:viewing|collection))/i)) red.push('Wants a deposit before you’ve seen the bike – a classic scam sign');
  if (has(/\bcourier\b|\bshipping\b|\bdelivery (?:company|agent|service)\b|\bpaypal\b[^.]{0,20}\bfriends|\bgift card|\bcrypto|\bwestern union|\bbank transfer only\b/i)) red.push('Courier / unusual payment method – only pay when you’re with the bike and the V5C');
  if (has(/\b(?:abroad|overseas|working away|offshore|deployed|military|army|in storage)\b/i)) red.push('Seller says they’re away and can’t meet – very common scam story');
  if (has(/\bmeet (?:you )?(?:half ?way|somewhere|at a|in a car park)|\bbring it to you\b|\bcan'?t view (?:at|from) (?:home|my address)/i)) warn.push('Wants to meet away from their home – insist on seeing it where the V5C is registered');
  if (has(/\bcash only\b/i)) warn.push('Cash only – fine, but get a written receipt with both names, the reg and the VIN');
  if (has(/\b(?:other|lots of|loads of|someone)\b[^.]{0,20}\b(?:interest|viewing|coming|people)\b|\bfirst to see\b|\bfirst come\b/i)) warn.push('Pressure to be quick – don’t skip the checks because of it');
  if (has(/\bsold as seen\b/i) && l.seller==='dealer') warn.push('“Sold as seen” from a dealer – that doesn’t remove your Consumer Rights Act protection');
  if (has(/\b(?:spares|repair|project|non[- ]?runner)\b/i)) red.push('Described as spares/repair or a project');
  // --- unanswered questions
  const asked = (l.askedTopics && l.askedTopics.length) ? l.askedTopics : ['reg','abs','damage','writeoff','service','mot','faults','v5'];
  let unanswered = Q_TOPICS.filter(q => asked.includes(q.key) && !q.re.test(t) && !(q.key==='reg' && (facts.reg||l.reg)) && !(q.key==='abs' && l.abs==='yes') && !(q.key==='mileage' && l.mileage));
  if (facts.sold) unanswered.length = 0;
  if (unanswered.length >= 4 && t.length > 20) warn.push(`Didn’t answer ${unanswered.length} of your questions`);
  // --- verdict
  const scoreAdj = Math.max(-40, Math.min(12, good.length*2 - warn.length*4 - red.length*14));
  const verdict = facts.sold ? 'sold' : red.length ? 'walk' : (warn.length >= 3 || unanswered.length >= 4) ? 'caution' : 'good';
  const verdictText = { sold:'Sold / no longer available', walk:'Walk away unless the red flags are cleared up', caution:'Go with caution – get answers first', good:'Still looks a good buy' }[verdict];
  const followUp = verdict==='sold' ? '' : unanswered.length || red.length || warn.length
    ? `Thanks for getting back to me. ${unanswered.length?'A couple more questions:\n' + unanswered.map((q,i)=>`${i+1}. ${q.q}`).join('\n'):''}${red.some(x=>/deposit|courier|away/.test(x))?'\n\nI’d like to see the bike in person at the address on the V5C before paying anything – is that ok?':''}\n\nThanks`
    : `Thanks, that all sounds good. When could I come and see it? I’d like to see it started from cold, and check the V5C and the frame number.`;
  return { facts, good, warn, red, unanswered: unanswered.map(q=>q.q), verdict, verdictText, scoreAdj, followUp: followUp.trim() };
}

// Can this bike be made upright with handlebar risers (or a bar conversion)? Returns the improved comfort and the cost.
export function riserMod(model, text=''){
  const m = model?.mod; if(!m) return null;
  if(m.faired && m.faired.test(text)) return { comfort: m.fairedComfort, cost: m.fairedCost, note: m.fairedNote };
  return { comfort: m.comfort, cost: m.cost, note: m.note };
}

// Extra legroom for a tall rider: lowered footpegs or a taller seat
export function legroomMod(model){ const g = model?.leg; return g ? { tall: g.tall, cost: g.cost, note: g.note } : null; }
