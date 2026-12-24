// MotoScout analysis engine – shared by the web app (browser) and the scanner (Node).
// Reads adverts and gov.uk MOT history, works out what is known (and how), and scores a bike.
// Every rule here is covered by tools/engine.test.mjs – run `node --test tools/engine.test.mjs` after changing anything.

// Bump when the advert reader changes: the scanner then re-reads every saved advert.
export const ENGINE = 5;

const RISERS = { comfort:4, cost:90, note:'bar risers with pull-back (~£60–£120)' };
const PEGS = { tall:4, cost:120, note:'a peg-lowering kit (~£60–£150) or a reworked taller seat (~£120–£250)' };

// ins   = MCN insurance group out of 17 (insApprox: MCN gives no figure, so it is an estimate)
// abs   = UK history: never | opt (option from) | likely (usual from) | std (standard from)
// absCode / plainCode = the maker's own code for the version with / without ABS (Honda adds an A; Kawasaki uses B, D, F for ABS and A, C, E without)
// prices= fallback guide only [fromYear, toYear, low, high]; live adverts are used when there are enough
export const MODELS = [
  { key:'vstrom650', make:'Suzuki', from:2004, to:2030, name:'Suzuki V-Strom 650', re:/v[\s-]?strom(?:\s*|.{0,12}\b)650|\bdl\s*-?650/i, fit:10,
    cc:645, hp:67, ins:10, comfort:5, touring:5, reliable:5, tall:5, fun:3,
    abs:{ opt:2007, likely:2011, std:2012 }, absCode:/\bdl\s?-?650\s?x?a[klm]\d\b|\bdl\s?-?650x?a\b/i,
    prices:[[2004,2006,1200,1800],[2007,2011,1600,2600],[2012,2016,2600,3800],[2017,2030,3800,5500]] },
  { key:'versys650', make:'Kawasaki', from:2006, to:2030, name:'Kawasaki Versys 650', re:/versys(?:\s*|.{0,12}\b)650|\bkle\s*-?650|\b650\s*versys/i, fit:9,
    cc:649, hp:64, ins:9, comfort:4, touring:4, reliable:5, tall:4, fun:4,
    abs:{ opt:2007, likely:2015 }, absCode:/\bkle\s?-?650\s?[bdf][0-9a-l]f/i, plainCode:/\bkle\s?-?650\s?[ace][0-9a-l]f/i,
    prices:[[2006,2009,1500,2300],[2010,2014,2000,3100],[2015,2021,3200,4800],[2022,2030,5000,6800]] },
  { key:'deauville', make:'Honda', family:'deauville', code:/\bnt\s*-?7?00|\b700\b|\b680\s*cc/i, from:2006, to:2013, name:'Honda Deauville NT700V', re:/deauville|\bnt\s*-?700/i, fit:8,
    cc:680, hp:65, ins:10, comfort:5, touring:5, reliable:5, tall:4, fun:2,
    abs:{ opt:2006 }, absCode:/\bnt\s?-?700\s?va(?:-?\d{1,2})?\b/i, plainCode:/\bnt\s?-?700\s?v-?\d{1,2}\b/i,
    prices:[[2006,2013,1800,3200]] },
  { key:'nt650v', make:'Honda', family:'deauville', code:/\bnt\s*-?650|\b650\b|\b647\s*cc/i, from:1998, to:2005, name:'Honda Deauville NT650V (old shape)', re:/\bnt\s*-?650\s*v?|deauville/i, fit:5,
    cc:647, hp:55, ins:10, insApprox:true, comfort:5, touring:5, reliable:5, tall:4, fun:2,
    abs:{ never:true },
    prices:[[1998,2005,900,1700]] },
  { key:'ncx', make:'Honda', from:2012, to:2030, name:'Honda NC700X / NC750X', re:/\bnc\s*-?7[05]0\s*x|\bnc\s*-?x\s*7[05]0/i, fit:8,
    cc:745, hp:54, ins:11, comfort:4, touring:4, reliable:5, tall:4, fun:2,
    gens:[{ code:/\bnc\s*-?700/i, to:2013, cc:670, hp:51, name:'Honda NC700X' },{ code:/\bnc\s*-?750/i, from:2014, cc:745, hp:54, name:'Honda NC750X' }],
    abs:{ std:2012 }, watch:'MCN: the suspension gets saggy at around 30,000 miles.',
    prices:[[2012,2013,1900,3000],[2014,2016,2100,3600],[2017,2020,3300,4900],[2021,2030,5000,7500]] },
  { key:'bmwfgs', make:'BMW', family:'bmwf650', code:/twin|800\s*cc|798|\bf\s*-?700/i, from:2008, to:2018, name:'BMW F650GS twin / F700GS', re:/\bf\s*-?(?:650|700)\s*-?\s*gs/i, fit:8,
    cc:798, hp:71, ins:8, comfort:4, touring:4, reliable:3, tall:4, fun:3,
    gens:[{ code:/\bf\s*-?700/i, from:2013, hp:75, name:'BMW F700GS' },{ to:2012, hp:71, name:'BMW F650GS twin' }],
    abs:{ opt:2008, std:2013 },
    prices:[[2008,2012,2200,3300],[2013,2018,3300,4800]] },
  { key:'f650single', make:'BMW', family:'bmwf650', code:/single|652\s*cc|dakar/i, from:1999, to:2007, name:'BMW F650GS (single)', re:/\bf\s*-?650\s*-?\s*gs/i, fit:5,
    cc:652, hp:50, ins:9, comfort:4, touring:3, reliable:3, tall:4, fun:2,
    abs:{ opt:2000 }, watch:'Bennetts: ABS sensors on these older bikes can and do fail.',
    prices:[[1999,2007,1200,2300]] },
  { key:'transalp700', make:'Honda', family:'transalp', code:/\bxl\s*-?700|\b700\b|\b680\s*cc/i, from:2008, to:2013, name:'Honda Transalp XL700V', re:/transalp|\bxl\s*-?700\s*v/i, fit:8,
    cc:680, hp:59, ins:11, comfort:5, touring:4, reliable:5, tall:4, fun:2,
    abs:{ opt:2008 }, absCode:/\bxl\s?-?700\s?va(?:-?\d{1,2})?\b/i, plainCode:/\bxl\s?-?700\s?v-?\d{1,2}\b/i,
    prices:[[2008,2013,2200,3300]] },
  { key:'transalp650', make:'Honda', family:'transalp', code:/\bxl\s*-?6[05]0|\b6[05]0\b|\b647\s*cc/i, from:1987, to:2007, name:'Honda Transalp 600 / 650 (old shape)', re:/\bxl\s*-?6[05]0\s*v|transalp/i, fit:5,
    cc:647, hp:53, ins:10, insApprox:true, comfort:5, touring:4, reliable:5, tall:4, fun:2,
    abs:{ never:true },
    prices:[[1987,1999,1200,2400],[2000,2007,1600,2900]] },
  { key:'cbf1000', make:'Honda', from:2006, to:2018, name:'Honda CBF1000', re:/\bcbf\s*-?1000/i, fit:7,
    cc:998, hp:97, ins:14, comfort:4, touring:4, reliable:5, tall:4, fun:4,
    gens:[{ code:/cbf\s*-?1000\s?f/i, from:2010, hp:106, name:'Honda CBF1000F' }],
    abs:{ opt:2006, likely:2010 }, absCode:/\bcbf\s?-?1000f?a\d?\b|\bcbf\s?-?1000\s?f?a-\d{1,2}\b/i, plainCode:/\bcbf\s?-?1000-\d{1,2}\b/i, absNote:'It was a £300 option on the 2006–09 bikes, and standard on the Deluxe Touring version.',
    prices:[[2006,2009,1800,2800],[2010,2018,2600,4200]] },
  { key:'bandit1250', make:'Suzuki', from:2007, to:2016, name:'Suzuki Bandit 1250', re:/bandit(?:\s*|.{0,10}\b)1250|gsf\s*-?1250/i, fit:6, mod:RISERS, leg:PEGS,
    cc:1255, hp:97, ins:13, comfort:3, touring:3, reliable:5, tall:4, fun:4,
    absCode:/\bgsf\s?-?1250\s?s?a[klm]\d\b|\bgsf\s?-?1250s?a\b/i, absNote:'In the UK the half-faired 1250S had ABS as standard and the unfaired one never had it, so check the photos.',
    absIf:[{ re:/1250\s?s\b|half[- ]?fair|\bfaired\b/i, state:'standard', why:'UK half-faired Bandit 1250S bikes had ABS as standard' },{ re:/\bnaked\b|unfaired|1250\s?n\b/i, state:'no', why:'The unfaired Bandit 1250 never had ABS in the UK' }],
    prices:[[2007,2016,1800,3400]] },
  { key:'gsx1250fa', make:'Suzuki', from:2010, to:2016, name:'Suzuki GSX1250FA', re:/\bgsx\s*-?1250\s*f/i, fit:7, mod:RISERS,
    cc:1255, hp:97, ins:14, comfort:3, touring:4, reliable:5, tall:4, fun:4,
    abs:{ std:2010 }, watch:'Bennetts: check the ABS sensor ring isn’t corroded, and look for rust starting at stone chips on the frame.',
    prices:[[2010,2016,2200,4500]] },
  { key:'gladius', make:'Suzuki', from:2009, to:2017, name:'Suzuki Gladius SFV650', re:/\bgladius\b|\bsfv\s*-?650/i, fit:6, mod:RISERS, leg:PEGS,
    cc:645, hp:72, ins:10, insApprox:true, comfort:3, touring:2, reliable:5, tall:3, fun:4,
    abs:{ opt:2009 }, absCode:/\bsfv\s?-?650a\b/i,
    prices:[[2009,2017,1700,2900]] },
  { key:'sv650', make:'Suzuki', from:1999, to:2030, name:'Suzuki SV650', re:/\bsv[\s-]?650/i, fit:7, leg:PEGS,
    mod:{ ...RISERS, faired:/\bsv\s*-?650\s*s\b|\bsv650s\b|\bfaired\b|\bclip[- ]?ons?\b/i, fairedComfort:4, fairedCost:280, fairedNote:'a handlebar conversion kit, as the SV650S has clip-ons (~£200–£350)' },
    cc:645, hp:72, ins:9, comfort:3, touring:3, reliable:5, tall:3, fun:5,
    abs:{ opt:2007, likely:2010 }, absCode:/\bsv\s?-?650s?a\b|\bsv\s?-?650\s?s?a[klm]\d\b/i, absNote:'ABS was an option from 2007.',
    prices:[[1999,2002,900,1600],[2003,2008,1200,2200],[2009,2015,1800,2800],[2016,2020,2800,3800],[2021,2030,3500,5000]] },
  { key:'bandit650', make:'Suzuki', from:2005, to:2016, name:'Suzuki Bandit 650', re:/\bbandit(?:\s*|.{0,6}\b)650|\bgsf\s*-?650/i, fit:7, mod:{ ...RISERS, comfort:5 }, leg:PEGS,
    cc:656, hp:85, ins:11, insApprox:true, comfort:4, touring:3, reliable:5, tall:4, fun:4,
    abs:{ opt:2005 }, absCode:/\bgsf\s?-?650\s?s?a[klm]\d\b|\bgsf\s?-?650s?a\b/i,
    prices:[[2005,2006,1000,1700],[2007,2010,1300,2200],[2011,2016,1800,2900]] },
  { key:'cbf600', make:'Honda', from:2004, to:2013, name:'Honda CBF600', re:/\bcbf\s*-?600/i, fit:6, mod:{ ...RISERS, note:'bar risers (~£60–£120)' }, leg:PEGS,
    cc:600, hp:76, ins:11, comfort:3, touring:3, reliable:5, tall:3, fun:3,
    abs:{ opt:2004 }, absCode:/\bcbf\s?-?600[sn]?a\d?\b|\bcbf\s?-?600\s?[sn]a-\d{1,2}\b/i, plainCode:/\bcbf\s?-?600\s?[sn]-\d{1,2}\b/i,
    prices:[[2004,2013,1000,2200]] },
  { key:'xj6', make:'Yamaha', from:2009, to:2016, name:'Yamaha XJ6 / Diversion', re:/\bxj\s*-?6(?!\d)|\bdiversion.{0,8}\bxj6/i, fit:6, mod:RISERS, leg:PEGS,
    cc:600, hp:77, ins:12, comfort:3, touring:3, reliable:5, tall:3, fun:3,
    abs:{ opt:2009 },
    prices:[[2009,2016,1500,3000]] },
  { key:'fzs600', make:'Yamaha', family:'fazer600', code:/\bfzs\s*-?600/i, from:1998, to:2003, name:'Yamaha FZS600 Fazer (old shape)', re:/\bfzs\s*-?600|\bfazer\s*-?600|\b600\s*fazer/i, fit:4, mod:RISERS,
    cc:599, hp:95, ins:12, insApprox:true, comfort:3, touring:3, reliable:5, tall:4, fun:4,
    abs:{ never:true },
    prices:[[1998,2003,900,1900]] },
  { key:'fz6', make:'Yamaha', family:'fazer600', code:/\bfz\s*-?6(?!\d)/i, from:2004, to:2010, name:'Yamaha FZ6 / Fazer 600', re:/\bfz\s*-?6(?!\d)|\bfazer\s*-?600|\b600\s*fazer/i, fit:6, mod:RISERS,
    cc:600, hp:97, ins:12, comfort:3, touring:3, reliable:5, tall:4, fun:4,
    abs:{ opt:2006 },
    prices:[[2004,2010,1300,2600]] },
  { key:'er6', make:'Kawasaki', from:2005, to:2017, name:'Kawasaki ER-6n / ER-6f', re:/\ber\s*-?6\s*-?[nf]?\b|\bex\s*-?650|\ber\s*-?650|\bninja\s*650\s*r\b/i, fit:7, mod:RISERS, leg:PEGS,
    cc:649, hp:71, ins:10, comfort:3, touring:3, reliable:5, tall:3, fun:4,
    abs:{ opt:2006 }, absCode:/\be[xr]\s?-?650\s?[bdf][0-9a-l]f/i, plainCode:/\be[xr]\s?-?650\s?[ace][0-9a-l]f/i, watch:'Bennetts: check for sticking brake calipers, worn bearings and suspension leaks.',
    prices:[[2005,2011,1500,2500],[2012,2017,2300,3700]] },
  { key:'cbf500', make:'Honda', from:2004, to:2008, name:'Honda CBF500', re:/\bcbf\s*-?500/i, fit:6,
    cc:499, hp:57, ins:8, insApprox:true, comfort:4, touring:3, reliable:5, tall:4, fun:2,
    abs:{ opt:2004 }, absCode:/\bcbf\s?-?500a\d?\b/i,
    prices:[[2004,2008,1000,1900]] },
  { key:'hornet600', make:'Honda', from:1998, to:2013, name:'Honda Hornet 600', re:/\bhornet\s*600|\b600\s*hornet|\bcb\s*-?600\s*f/i, fit:5, mod:RISERS, leg:PEGS,
    cc:599, hp:100, ins:12, insApprox:true, comfort:3, touring:2, reliable:5, tall:3, fun:5,
    abs:{ opt:2007 }, absCode:/\bcb\s?-?600fa\d?\b/i,
    prices:[[1998,2006,1000,1900],[2007,2013,2000,3400]] },
  { key:'cb500x', make:'Honda', from:2013, to:2023, name:'Honda CB500X', re:/\bcb\s*-?500\s*x/i, fit:7,
    cc:471, hp:47, ins:10, comfort:5, touring:4, reliable:5, tall:4, fun:2,
    abs:{ std:2013 },
    prices:[[2013,2016,2400,3500],[2017,2023,3200,5000]] },
  { key:'cfmoto650', make:'CFMoto', from:2012, to:2022, name:'CFMoto / WK 650 (old shape)', re:/(cf\s*moto|\bwk\b).{0,20}650|\b650\s*(tk|tr|nk)\b/i, fit:5,
    cc:649, hp:60, ins:10, insApprox:true, comfort:4, touring:4, reliable:3, tall:3, fun:2,
    abs:{ opt:2016 },
    prices:[[2012,2022,1200,2600]] },
  { key:'tracer700', make:'Yamaha', from:2016, to:2030, name:'Yamaha Tracer 700', re:/tracer\s*-?7(?:00)?\b|\bmt\s*-?07\s*tracer/i, fit:7,
    cc:689, hp:74, ins:11, comfort:4, touring:3, reliable:4, tall:4, fun:5,
    abs:{ std:2016 },
    prices:[[2016,2019,3500,4800],[2020,2030,4800,6500]] },
  { key:'cfmoto800', make:'CFMoto', from:2021, to:2030, name:'CFMoto 800MT', re:/\b800\s*-?mt\b/i, fit:9,
    cc:799, hp:94, ins:13, insApprox:true, comfort:5, touring:5, reliable:3, tall:5, fun:4,
    abs:{ std:2021 },
    prices:[[2021,2030,4500,7500]] },
];
export const modelByKey = k => MODELS.find(m => m.key === k) || null;

// Billy's requirements – the app lets him change these (saved on his device)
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
    motExpiry: null, tests: [], recall: v.hasOutstandingRecall ?? null, cc: +(v.engineSizeCc || v.engineSize) || null };
  for(const t of (v.motTests||[])){
    const items = (t.defects||t.rfrAndComments||[]).map(d=>{
      const ty = (d.type||'').toUpperCase();
      return { type: d.dangerous||ty==='DANGEROUS' ? 'dangerous' : ty==='MAJOR' ? 'major' : ty==='MINOR' ? 'minor' : ty==='FAIL' ? 'fail' : ty==='PRS' ? 'prs' : 'advisory', text: d.text };
    });
    let miles = num(t.odometerValue); if(miles && /^k/i.test(t.odometerUnit||'')) miles = Math.round(miles*0.621371);
    out.tests.push({ date: (t.completedDate||t.testDate||'').slice(0,10).replace(/\./g,'-'), result: /pass/i.test(t.testResult)?'PASS':'FAIL', mileage: t.odometerResultType==='READ'||!t.odometerResultType ? miles : null, mileageUnit:'mi', expiry: (t.expiryDate||'').slice(0,10).replace(/\./g,'-')||null, items });
  }
  out.tests.sort((a,b)=> (b.date||'').localeCompare(a.date||''));
  out.motExpiry = v.motExpiryDate || out.tests.find(t=>t.result==='PASS')?.expiry || null;
  return out;
}

// ---------- 2. Review the MOT history ----------
// Whole words only ("slightly" is not a light, "coil" is not oil); first match wins, so order matters.
const CATS = [
  { key:'corrosion', label:'Corrosion / rust', re:/\bcorro\w*|\brust\w*/i, cost:'£50–£300+', serious:true },
  { key:'frame', label:'Frame / structure', re:/\b(?:sub-?)?frame\b|\bstructur\w*|\bheadstock\b/i, cost:'walk away if structural', serious:true },
  { key:'lights', label:'Lights / electrics', re:/\b(?:head|tail|stop|brake|position|side|rear|fog|dip\w*)?[ -]?lamps?\b|\blights?\b|\bheadl(?:amp|ight)s?\b|\bindicators?\b|\bhorn\b|\belectric\w*|\bwiring\b|\breflectors?\b|\bbulbs?\b|\bbattery\b/i, cost:'£5–£60' },
  { key:'tyres', label:'Tyres', re:/\bt[yi]res?\b|\btread\b/i, cost:'£250–£320 a pair' },
  { key:'brakes', label:'Brakes', re:/\bbrak\w+|\bdiscs?\b|\bpads?\b|\bcalipers?\b|\bmaster cylinder\b|\babs\b|\banti-?lock/i, cost:'£40–£250' },
  { key:'steering', label:'Steering / head bearings', re:/\bsteering\b|\bhead[ -]?(?:race|bearing)s?\b/i, cost:'£80–£250', serious:true },
  { key:'forks', label:'Forks / suspension', re:/\bforks?\b|\bsuspension\b|\bshock(?:[ -]absorber)?s?\b|\bdamp(?:er|ers|ing)\b|\bstanchions?\b|\bswing(?:ing)?[ -]?arm\b|\blinkage\b/i, cost:'£120–£250 for fork seals', serious:true },
  { key:'wheels', label:'Wheels / wheel bearings', re:/\bwheels?\b|\bspokes?\b|\brims?\b/i, cost:'£30–£200' },
  { key:'chain', label:'Chain / sprockets', re:/\bchains?\b|\bsprockets?\b|\bdrive belt\b|\bfinal drive\b/i, cost:'£120–£220 chain & sprockets' },
  { key:'exhaust', label:'Exhaust / noise', re:/\bexhaust\b|\bsilencer\b|\bnois\w+|\bbaffle\b|\bemissions?\b/i, cost:'£0–£300 (check it\'s road legal)' },
  { key:'oil', label:'Oil / fluid leaks', re:/\boil\b|\bleak\w*|\bcoolant\b|\bfuel\b|\bfluid\b/i, cost:'varies, so find the source' },
  { key:'mirrors', label:'Mirrors / controls', re:/\bmirrors?\b|\bthrottle\b|\bcables?\b|\bfootrests?\b|\bfoot pegs?\b|\bgrips?\b|\bhandlebars?\b|\blevers?\b|\bclutch\b|\bstand\b/i, cost:'£10–£60' },
  { key:'plate', label:'Number plate', re:/\bregistration plate\b|\bnumber plate\b|\bvin\b/i, cost:'£10–£25' },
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
    add('bad','Mileage goes DOWN between tests', drops.map(([a,b])=>`${fmtMiles(a.miles)} (${fmtD(a.date)}) to ${fmtMiles(b.miles)} (${fmtD(b.date)})`).join('; ')+'. Could be a replaced clock/dash (should come with paperwork) or clocking. Ask for proof.');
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
    else if(perYr > 8000) add('info','High recent use',`About ${fmtMiles(perYr)} a year lately. Check the chain, tyres, wheel bearings and service history.`);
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
    add(big.length?'warn':'info', `${gaps.length} gap${gaps.length>1?'s':''} with no MOT`, gaps.map(g=>`${Math.round(g.months)} months (${fmtD(g.from)} to ${fmtD(g.to)})`).join('; ')+'. Usually laid up (SORN). Long lay-ups are hard on seals, brakes, fuel system and tyres.');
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

  if (/^(?:yes|true|unfixed|outstanding)/i.test(String(mot.recall ?? ''))) add('warn','Outstanding safety recall','A dealer fixes recalls for free. Ask the seller if it has been done.');

  // Advisories – latest test and recurring
  const lastPass = tests.find(t=>t.result==='PASS');
  const latestItems = (latest?.items||[]).concat(latest?.result==='FAIL' && lastPass && lastPass!==latest ? lastPass.items : []);
  const fixList = latestItems.filter(i=>i.type!=='prs').map(i=>({ text:i.text, type:i.type, cat:catOf(i.text) }));
  if(fixList.length) add('info', `${fixList.length} item${fixList.length>1?'s':''} on the latest test`, fixList.map(f=>f.text).join('; '));
  else if(latest) add('good','Clean latest MOT','No advisories on the most recent test.');

  const catYears = {};
  for(const t of tests.filter(t=>years(t.date)<=6)) for(const it of t.items){ const c = catOf(it.text); (catYears[c.key] ||= {cat:c, dates:new Set(), texts:[]}).dates.add(t.date); catYears[c.key].texts.push(it.text); }
  const recurring = Object.values(catYears).filter(x=>x.dates.size>=2 && x.cat.key!=='other');
  for(const r of recurring) add(r.cat.serious?'warn':'info', `Keeps coming up: ${r.cat.label}`, `Mentioned on ${r.dates.size} tests in the last 6 years, such as "${r.texts[0]}".`);
  const serious = Object.values(catYears).filter(x=>x.cat.serious && x.dates.size===1);
  for(const s of serious) if(!recurring.includes(s)) add('info', `${s.cat.label} mentioned`, `"${s.texts[0]}" (${fmtD([...s.dates][0])}). Look closely at this on the day.`);

  // Long-ago advisories that never came back are a good sign
  const resolved = Object.values(catYears).length===0 && tests.some(t=>t.items.length && years(t.date)>6);
  if(resolved) add('good','Old advisories haven’t come back');

  // Age
  if(mot.firstReg){ stats.age = Math.floor(years(mot.firstReg)); }

  // Questions to ask the seller
  const q = [];
  if(drops.length) q.push('The MOT history shows the mileage going down. Has the clock or dash been replaced, and do you have the paperwork?');
  if(gaps.some(g=>g.months>=12)) q.push(`It had no MOT for ${Math.round(Math.max(...gaps.map(g=>g.months)))} months at one point. Was it off the road, and was anything done before it went back on?`);
  if(expiry && (new Date(expiry)-now)/864e5 < 60) q.push('The MOT runs out soon. Would you put a fresh 12-month MOT on it?');
  for(const f of fixList){
    const k = f.cat.key;
    if(k==='tyres') q.push('Have the tyres been changed since the last MOT? What are the date codes on them?');
    else if(k==='brakes') q.push(`The last MOT flagged "${f.text}". Has that been done?`);
    else if(k==='exhaust') q.push('Is the exhaust standard? If not, is it road legal (E-marked) and do you have the original?');
    else if(k==='forks') q.push('Have the fork seals been done? Any oil on the fork legs?');
    else if(k==='chain') q.push('When were the chain and sprockets last changed?');
    else if(k==='corrosion') q.push(`The MOT mentions "${f.text}". How bad is it now, and could you send a photo?`);
    else q.push(`The last MOT advised "${f.text}". Has that been sorted?`);
  }
  q.push('Do you have the service history and receipts? When was it last serviced?');
  q.push('Has it ever been dropped, crashed or recorded as an insurance write-off?');

  // MOT component of the score (-30..+10)
  let motScore = 0;
  for(const c of checks){ motScore += c.level==='bad' ? -15 : c.level==='warn' ? -5 : c.level==='good' ? 2 : 0; }
  motScore = Math.max(-30, Math.min(10, motScore));

  return { checks, stats, latest, expiry, fixList, questions:[...new Set(q)], mileageSeries: series, gaps, motScore };
}

// ---------- 3. Which bike is it? ----------
// Sellers paste fancy hyphens, bold letters and invisible characters ("V‑Strom", "𝗩𝗲𝗿𝘀𝘆𝘀"): make them plain first
export const plain = s => String(s ?? '').normalize('NFKC').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u200b-\u200f\ufe0f\u2060]/g, '').replace(/[\u00a0\u2002-\u200a\u202f]/g, ' ');
// Strict marketplace filter: the advert title must identify the actual motorcycle,
// not merely mention a compatible model in an accessories advert.
const HARD_PARTS = /\b(?:engines?|gearboxes?|engine casings?|cylinder heads?|crankcases?|frames?|forks?|shock absorbers?|suspension kits?|radiators?|wheels?|rims?|tyres?|tires?|chains?|sprockets?|brake discs?|calipers?|mirrors?|fairings?|body panels?|windscreens?|windshields?|screens?|crash bars?|engine guards?|hand guards?|phone holders?|phone mounts?|sat nav mounts?|brackets?|manuals?|stickers?|decals?|key fobs?|spares?|parts?|exhausts?|silencers?|mufflers?|stators?|alternators?|fuel pumps?|switches?|instrument clusters?|speedometers?|dash clocks?|fog ?lamps?|air filters?|oil|lubricants?|tools?|balancing tools?|seats?|seat units?|pillion seats?|saddles?|ignition coils?|stick coils?|coils?|spark plugs?|swingarms?|swing arms?|mudguards?|fenders?|headlights?|taillights?|tail lights?|indicators?|induction kits?|carburettors?|carbs?|throttle bodies?|clutches?|clutch kits?|regulators?|rectifiers?|batteries?|wiring looms?|loom|starter motors?|fuel tanks?|petrol tanks?|radiator guards?|chain guards?|belly pans?|bellypans?|number plates?|registration plates?|bolts?|fasteners?)\b/i;
const ACCESSORIES = /\b(?:top ?box(?:es)?|top cases?|hard cases?|case systems?|aluminium cases?|aluminum cases?|pannier sets?|pannier kits?|panniers?|luggage kits?|luggage systems?|luggage|storage box(?:es)?|side cases?|tail ?bags?|tank ?bags?|pannier racks?|luggage racks?|seat covers?|bike covers?)\b/i;
// Trailers, caravans and cars share names with bikes (the Bateson "Deauville" horse trailer, the Jaguar XJ6)
const NOT_BIKE = /\b(?:trailers?|horse ?box(?:es)?|bateson|ifor williams|caravans?|motorhomes?|campervans?|jaguar|daimler)\b/i;
export function isWholeBikeListing(title){
  const t = plain(title).trim();
  const model = t ? identify(t) : null;
  if (!model) return false;
  if (/\b(?:breaking|spares?\s*(?:or|\/|&|and)\s*repairs?|spares|repair project|project bike|non[- ]?(?:runner|starter|running)|not running|parts only|not a complete bike|donor bike|engine only|gearbox only|frame only|salvage)\b/i.test(t)) return false;
  if (NOT_BIKE.test(t)) return false;
  const partHit = HARD_PARTS.exec(t) || ACCESSORIES.exec(t);
  if (!partHit) return true;
  // A whole bike advert often lists its extras in the title ("V-Strom 650, crash bars, heated grips, 12 months MOT").
  // Keep it when the title has clear complete-bike signs and nothing saying the part "fits" a bike.
  const bikeSigns = (t.match(/\b(?:19[89]\d|20[0-2]\d)\b|\bmot\b|\bmiles?\b|\bmileage\b|\b\d{1,3}k\b|\bv5c?\b|\bhpi\b|\babs\b|\bowners?\b|\bride away\b|\bfsh\b|\bservice history\b|\bdct\b|\b(?:motor ?bike|motorcycle)\b|\b[A-Z]{2}\d{2}\s?[A-Z]{3}\b|\b\d{2} ?reg\b/gi) || []).length;
  if (/\b(?:fits?|to fit|compatible|suits?|suitable for|replacement|oem|genuine part|pair of|set of)\b/i.test(t)) return false;
  const modelMatch = model.re.exec(t);
  if (!modelMatch || partHit.index < modelMatch.index) return false; // "Exhaust Suzuki DL650…" is a part
  // the part reads as an included extra: after "with/inc/fitted/comes with", or in a list after a separator
  const lead = t.slice(modelMatch.index + modelMatch[0].length, partHit.index);
  if (/\b(?:with|inc(?:l|luding|ludes)?|fitted|comes with)\b/i.test(lead)) return true;
  if (/\b(?:w\/|plus)\b|[,+&*\-–|\/]/i.test(lead) && bikeSigns >= 1) return true;
  return bikeSigns >= 2;
}

// Two shapes of bike can share a name (Deauville 650/700, Transalp 650/700, Fazer 600, F650GS single/twin).
// A model code in the text decides, then the year, otherwise the newer shape is assumed.
export function identify(text, year){
  const t = plain(text);
  const hits = MODELS.filter(m => m.re.test(t));
  if (!hits.length) return null;
  const first = hits[0];
  if (!first.family) return first;
  const fam = MODELS.filter(m => m.family === first.family);
  const y = year || readYear(t)?.year || null;
  const inRange = m => !y || (y >= m.from - 1 && y <= m.to + 2);
  const coded = fam.filter(m => m.code.test(t));
  if (coded.length === 1 && inRange(coded[0])) return coded[0];
  if (y) { const byYear = fam.filter(m => y >= m.from && y <= m.to); if (byYear.length) return byYear[0]; const near = fam.filter(inRange); if (near.length) return near.sort((a,b) => Math.abs(a.from - y) - Math.abs(b.from - y))[0]; }
  return coded[0] || first;
}
// Facebook titles are often just "2012 Honda NC700" or "2008 Honda CB": the advert text then settles which bike it is
const ALIAS = { vstrom650:'DL|V-?STROM|STROM|VSTROM', versys650:'VERSYS|KLE', deauville:'NT|DEAUVILLE|NTV', nt650v:'NT|DEAUVILLE|NTV', ncx:'NC', bmwfgs:'F|GS', f650single:'F|GS', transalp700:'XL|TRANSALP|XLV', transalp650:'XL|TRANSALP|XLV', cbf1000:'CBF?', cbf600:'CBF?', cbf500:'CBF?', bandit1250:'BANDIT|GSF|GS', bandit650:'BANDIT|GSF|GS', gsx1250fa:'GSX|GS', gladius:'GLADIUS|SFV|SV', sv650:'SV', xj6:'XJ|DIVERSION', fzs600:'FZS|FAZER|FZ', fz6:'FZ|FAZER', er6:'ER|EX|NINJA', hornet600:'CB|HORNET|CBF', cb500x:'CB', cfmoto650:'.*', tracer700:'MT|TRACER', cfmoto800:'.*' };
export function identifyListing(title, desc = '', year = null){
  const t = plain(title), direct = identify(t, year); if (direct) return direct;
  const d = plain(desc).slice(0, 700), make = /\b(suzuki|honda|kawasaki|yamaha|bmw|cf ?moto|wk)\b/i.exec(t); if (!d || !make) return null;
  const mk = make[1].toLowerCase().replace(/ /g, '').replace('wk', 'cfmoto'), word = (t.slice(make.index + make[0].length).match(/^\W*([A-Za-z][A-Za-z-]*)/) || [])[1] || '';
  let best = null;
  for (const m of MODELS) { if (m.make.toLowerCase() !== mk) continue; const k = m.re.exec(d); if (!k) continue;
    if (!(k.index < 80 || !word || new RegExp(`^(?:${ALIAS[m.key] || ''})$`, 'i').test(word))) continue; // "CBR600… I'm buying a CBF600"
    if (!best || k.index < best) best = k.index; }
  return best == null ? null : identify(`${t} ${d.slice(Math.max(0, best - 12), best + 70)}`, year || readYear(t)?.year);
}
// Is this advert for a complete bike of a model on the list? (title first, then the advert text for short titles)
export function isBikeAdvert(l){
  if (identify(l.title)) return isWholeBikeListing(l.title);
  const t = plain(l.title); return !!identifyListing(l.title, l.desc) && !HARD_PARTS.test(t) && !ACCESSORIES.test(t) && !NOT_BIKE.test(`${t} ${plain(l.desc).slice(0, 90)}`);
}
// The exact version (NC700X or NC750X, CBF1000 or CBF1000F…) with its own engine size and power
export function specFor(model, text = '', year = null){
  if (!model?.gens) return model;
  const g = model.gens.find(g => g.code?.test(text)) || (year && model.gens.find(g => year >= (g.from ?? 0) && year <= (g.to ?? 9999)));
  return g ? { ...model, ...g, key: model.key, from: model.from, to: model.to, re: model.re } : model;
}

// ---------- 4. Reading the advert ----------
// "no", "never", "not been"… just before a phrase flips its meaning ("never been crashed")
const NEG_BEFORE = /\b(?:no|not|never|none|zero|without|free (?:of|from)|isn['’]?t|hasn['’]?t|haven['’]?t|doesn['’]?t|don['’]?t|wasn['’]?t|nothing|nor|any)\b([^.!?;\n]{0,30})$/i;
const TURN = /\b(?:but|however|although|except|needs?)\b|[,–-]\s*(?:it|has|have|is|was|does|the|there|some)\b/i; // "not perfect, has been dropped" is not a denial
const negated = (t, i) => { const m = NEG_BEFORE.exec(t.slice(Math.max(0, i - 46), i)); return !!m && !TURN.test(m[1]); };

// Remove style sheets, scripts and tags that dealers paste into eBay descriptions
export function cleanText(html){
  return String(html || '')
    .replace(/<(style|script|head|title|noscript)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h\d)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&').replace(/&pound;/gi, '£').replace(/&(?:rsquo|lsquo|#39|apos);/gi, '’').replace(/&(?:quot|ldquo|rdquo);/gi, '"').replace(/&ndash;|&mdash;/gi, '–').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#?\w{2,8};/g, ' ')
    .replace(/[ \t\r\f\v]+/g, ' ').replace(/ *\n\s*/g, '\n').trim();
}
// Dealers' eBay adverts sit inside eBay's template: a specification table, opening hours, a vehicle-history panel and small print.
// Keep the seller's words and boil the panel down to a line or two. The panel lists every check ("Not Cat S/N"),
// and adds an explanation under a line only when that check has found something.
const PANEL = { 'not stolen': 'recorded as stolen', 'not scrapped': 'recorded as scrapped', 'not exported': 'recorded as exported', 'not cat a/b': 'recorded as Cat A or Cat B', 'not cat c/d': 'recorded as Cat C or Cat D', 'not cat s/n': 'recorded as Cat S or Cat N', 'not imported': 'recorded as imported', 'original number plate': 'it has had a different number plate', 'original colour': 'it has been a different colour' };
export function trimTemplate(text){
  let t = String(text || ''); const at = t.search(/(?:^|\n)\s*Vehicle history\s*\n\s*Not stolen/i);
  if (at >= 0) {
    const rest = t.slice(at), stop = rest.search(/Our vehicle history check|Please check all details with the seller|Visit our eBay Showroom|\n(?:Year|Mileage|Reg\. Mark|Manufacturer): /i), found = []; let line = null;
    for (const s of (stop < 0 ? rest : rest.slice(0, stop)).split('\n').map(x => x.trim().toLowerCase()).filter(Boolean).slice(1)) { if (PANEL[s]) line = s; else if (line && !found.includes(line)) found.push(line); }
    const facts = (rest.match(/\n((?:Year|Mileage|Reg\. Mark|Manufacturer|Colour|Engine Size|Capacity \(cc\)): [^\n]*)\s*$/) || [])[1] || '';
    const complete = /not cat s\/n/i.test(rest), off = found.some(x => /cat|scrapped/.test(x));
    t = [t.slice(0, at), ...found.map(x => `eBay vehicle check: ${PANEL[x]}.`), complete && !off ? 'eBay vehicle check: no write-off recorded.' : '', facts].filter(Boolean).join('\n');
  }
  return t.replace(/(^|\n)Make\n[^\n]{1,40}\nModel\n[^\n]{1,60}\n(?:(?:Year|Engine Size|Mileage|Emission class|Colour|Type|Power|Registration|Fuel type|Body type)\n[^\n]{1,60}\n)*/i, '$1')
    .replace(/\nMonday\n[\s\S]{0,420}?\nSunday\n[^\n]*/i, '').replace(/\n(?:Email|Visit our Website|Visit us for a test drive|Call us[^\n]{0,60})(?=\n|$)/gi, '')
    .replace(/(?:\n\[phone number: see the advert\]){2,}/g, '\n[phone number: see the advert]').replace(/\n{2,}/g, '\n').trim();
}
// Adverts often arrive with their line breaks lost: "MOT exp 05/27Engine damage - non runner52,000 milesNew tyres"
export function tidyText(s){
  let t = trimTemplate(plain(s));
  if ((t.match(/\+/g) || []).length > 15 && (t.match(/\+/g) || []).length > (t.match(/ /g) || []).length) t = t.replace(/\+/g, ' ');
  return t.replace(/undefined: undefined/g, ' ').replace(/(\d)([A-Z][a-z]{2,})/g, '$1. $2').replace(/([a-z]{2})([A-Z][a-z]{2,})/g, '$1. $2').replace(/([a-z]{4,})(\d{1,3},\d{3}|\d{4,})/g, '$1 $2').replace(/[ \t]+/g, ' ');
}
export const looksLikeCode = s => /[\w.#,\s-]{3,}\{[^}]{0,200}:[^}]*[;}]/.test(String(s || '').slice(0, 1500));

export function readYear(title, desc = ''){
  const t = String(title || ''), d = String(desc || '');
  const now = new Date().getUTCFullYear(), ok = y => y >= 1980 && y <= now;
  let m, re = /(£\s?)?\b(19[89]\d|20[0-3]\d)\b(?!\s*(?:miles?|mi\b|cc|ono|£))/gi;
  while ((m = re.exec(t))) if (!m[1] && ok(+m[2]) && !(+m[2] === now && /^\s*mot\b/i.test(t.slice(re.lastIndex))) && !/\b(?:mot|test(?:ed)?|until|till|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\W{0,3}(?:to|until|till|exp\w*|due)?\W{0,3}$/i.test(t.slice(0, m.index))) return { year: +m[2], from: 'title' };
  // Suzuki model codes: K7 = 2007, L1 = 2011, M0 = 2020
  if ((m = (t + ' ' + d.slice(0, 400)).match(/\b(?:dl|sv|gsf|sfv|gsx)\s?-?\d{3,4}\s?[a-z]{0,3}\s?-?a?([klm])(\d)\b/i))) { const y = { k:2000, l:2010, m:2020 }[m[1].toLowerCase()] + +m[2]; if (ok(y) && y >= 2001) return { year: y, from: 'model code' }; }
  if ((m = d.match(/\b(19[89]\d|20[0-2]\d)\s+(?:[\w-]+\s+){0,2}?(?:honda|suzuki|yamaha|kawasaki|bmw|cfmoto|model|reg\b|plate)/i)) && ok(+m[1])) return { year: +m[1], from: 'advert text' };
  if ((m = d.match(/\b(?:registered|first reg\w*|reg(?:istered)? (?:in|on)|year|model year)\D{0,14}(19[89]\d|20[0-2]\d)\b/i)) && ok(+m[1])) return { year: +m[1], from: 'advert text' };
  if ((m = (t + ' ' + d).match(/(?:^|[\s('])(0[1-9]|1\d|2[0-6]|5[1-9]|6\d|7[0-6])\s?-?(?:plate|reg\b)/i))) { const n = +m[1]; return { year: 2000 + (n > 50 ? n - 50 : n), from: 'advert text' }; }
  return null;
}

// No year given, but the advert proves the bike can't be newer than this
export function yearCap(text){
  const t = String(text || ''); let m;
  if (/\bsv\s?-?650/i.test(t) && /\b(?:gen(?:eration)?\s*1|gen\s*one|1st gen|first gen(?:eration)?|curvy)\b/i.test(t)) return 2002;
  if ((m = t.match(/\bcat(?:egory)?\s*[abcdns]\b[^.!?\n]{0,18}?\b(?:in|from|since)\s*((?:19|20)\d\d)\b/i))) return +m[1];
  return null;
}

// --- number plates ---
const AGE = { A:[1983,8,1984,7],B:[1984,8,1985,7],C:[1985,8,1986,7],D:[1986,8,1987,7],E:[1987,8,1988,7],F:[1988,8,1989,7],G:[1989,8,1990,7],H:[1990,8,1991,7],J:[1991,8,1992,7],K:[1992,8,1993,7],L:[1993,8,1994,7],M:[1994,8,1995,7],N:[1995,8,1996,7],P:[1996,8,1997,7],R:[1997,8,1998,7],S:[1998,8,1999,2],T:[1999,3,1999,8],V:[1999,9,2000,2],W:[2000,3,2000,8],X:[2000,9,2001,2],Y:[2001,3,2001,8] };
const NOT_PLATE = /^(?:ABS|DCT|MOT|FSH|HPI|VGC|BHP|MPH|MPG|EFI|KMS|ONO|OVN|OBO|LED|USB|AND|THE|FOR|NOT|NOW|NEW|OLD|OFF|OUT|ALL|ANY|CAN|HAS|HAD|WAS|GOT|TWO|ONE|BUT|WHO|HOW|ITS|HER|HIS|OUR|YOU|MPV|SUV|FUN|BIG|TOP|LOW|CAT|GEN|ADV|TRX|SPL|CBS|REG|SAT|TAX|VAT|FRO|GTS|PRO|MAX|EVO|MID|BOX|KIT|BAG|SET|CAR|VAN|MAN|DAY|AGO|PER|RPM|MOD|FIT|FAB|MIN|HRS|ETC|INC|ALU|RAD|PAD|DOT|LTR|CCM|TWN)$/;
const NOT_PREFIX = /^(?:F650|F700|F800|F600|G650|C600|C650|R850|K75|K100|S50|X350|X750|X500|X700|N700|N600|T595|T509|T100|T120|W650|W800|Z650|Z750|Z800|Z900|V650|V700|V50|V7|E5|E10|A\d{1,3}|M\d{1,3}|B\d{1,3})$/;
export function findRegs(text){
  const t = String(text || '').toUpperCase(), found = [];
  const push = r => { if (!found.includes(r)) found.push(r); };
  let m; const now = new Date(), yy = now.getUTCFullYear() - 2000;
  const cur = /\b([A-HJ-PR-Y][A-HJ-PR-Y])(\d{2})\s?([A-HJ-PR-Z]{3})\b/g;
  while ((m = cur.exec(t))) { const age = +m[2]; if (((age >= 2 && age <= yy) || (age >= 51 && age <= 50 + yy)) && !NOT_PLATE.test(m[3])) push(m[1] + m[2] + m[3]); }
  const pre = /\b([A-HJ-NPR-TV-Y])(\d{1,3})\s?([A-HJ-PR-Z]{3})\b/g;
  while ((m = pre.exec(t))) {
    if (NOT_PLATE.test(m[3]) || NOT_PREFIX.test(m[1] + m[2])) continue;
    const said = /(?:REG|REGISTRATION|PLATE|NUMBER|VRM)\W{0,6}(?:IS|NO|NUMBER)?\W{0,4}$/.test(t.slice(Math.max(0, m.index - 24), m.index));
    if (/^(?:K|L)$/.test(m[1]) && m[2].length < 3 && !said) continue; // Suzuki model codes (K7, L1)
    push(m[1] + m[2] + m[3]);
  }
  return found;
}
const HALF = (a, b) => `${a} to ${b}`;
// When was this plate issued? Returns { year, from:'2010-03', to:'2010-08', text:'Mar to Aug 2010' }
export function plateAge(reg){
  const r = String(reg || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); let m;
  if ((m = r.match(/^[A-Z]{2}(\d{2})[A-Z]{3}$/))) {
    const n = +m[1]; if (n < 2 || n === 50) return null;
    const y = 2000 + (n > 50 ? n - 50 : n);
    return n > 50 ? { year: y, from: `${y}-09`, to: `${y + 1}-02`, text: HALF(`Sep ${y}`, `Feb ${y + 1}`) } : { year: y, from: `${y}-03`, to: `${y}-08`, text: HALF('Mar', `Aug ${y}`) };
  }
  if ((m = r.match(/^([A-Y])\d{1,3}[A-Z]{3}$/)) && AGE[m[1]]) { const [y1, m1, y2, m2] = AGE[m[1]], mo = ['', 'Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']; return { year: y1, from: `${y1}-${String(m1).padStart(2, '0')}`, to: `${y2}-${String(m2).padStart(2, '0')}`, text: HALF(`${mo[m1]} ${y1}`, `${mo[m2]} ${y2}`) }; }
  if ((m = r.match(/^[A-Z]{3}\d{1,3}([A-Y])$/))) { const y = 1962 + 'ABCDEFGHJKLMNPRSTVWXY'.indexOf(m[1]) + 1; return { year: Math.min(y, 1982), from: null, to: null, text: 'before Aug 1983', old: true }; }
  return null; // undated (Northern Ireland, Q plates)
}
// Could this plate be on this bike? A plate can't make a vehicle look newer than it is (gov.uk),
// so a plate newer than the bike belongs to something else in the photo.
export function checkPlate(reg, { year = null, model = null, text = '' } = {}){
  const p = plateAge(reg);
  if (!p) return { ok: true, sure: false, age: null };
  if (year && p.year > year + 1) return { ok: false, age: p, why: `The plate is from ${p.year}, but the bike is ${text && !readYear(text)?.year && yearCap(text) === year ? `no newer than ${year}` : `a ${year}`}` };
  if (model?.to && p.year > model.to + 1) return { ok: false, age: p, why: `The plate is from ${p.year}, but this model stopped in ${model.to}` };
  if (p.old || (year && p.year < year - 2) || (model?.from && p.year < model.from - 1)) return { ok: true, sure: false, age: p, why: `The plate is older than the bike (${p.text}): probably a private plate, but check it matches on gov.uk` };
  return { ok: true, sure: true, age: p };
}

// --- ABS ---
const ABS_FILL = '(?:[\\s-]+(?:have|has|had|got|the|an?|any|come|came|with|fitted|it|is|be|feature|include|equipped|this|one|model|version|type|in|linked|combined|factory|been))*';
const ABS_NO = new RegExp(`\\bnon[\\s-]*abs\\b|\\b(?:no|not|without|hasn['’]?t|haven['’]?t|doesn['’]?t|didn['’]?t|isn['’]?t|wasn['’]?t|lacks?|minus)${ABS_FILL}[\\s-]+abs\\b(?!\\s*(?:fault|issue|problem|light|warning|error))|\\babs\\b\\s*(?:brakes?)?\\s*[:=–-]?\\s*(?:no\\b(?!\\s*(?:issue|problem|fault|warning))|n\\/a\\b|none\\b|not\\s+(?:fitted|present|available|equipped|included|on this))`, 'i');
const ABS_UNSURE = /\b(?:not sure|unsure|don['’]?t know|do not know|no idea|unknown|check whether|optional|as an option|available with)\b[^.!?\n]{0,30}\babs\b|\babs\b\s*(?:\(?optional\)?|was an option)/gi;
export function readAbs(text){
  const t = String(text || '').replace(/\banti[\s-]?lock(?:ing)?(?:\s+brak\w+)?(?:\s+system)?\b/gi, 'ABS').replace(ABS_UNSURE, ' ')
    .replace(/\babs\b\s*[:–-]?\s*(?:is\s+)?(?:available|optional|an option|where fitted|if fitted|depend\w+)\b[^\n]*/gi, ' ').replace(/\b(?:wet|dry|kerb|curb)?\s*weight\b[^\n]{0,60}\babs\b[^\n]*/gi, ' ');
  const qa = t.match(/\babs\b\s*\?\W*(yes|yep|yeah|no|nope)\b/i); if (qa) return /^y/i.test(qa[1]) ? 'yes' : 'no';
  if (ABS_NO.test(t)) return 'no';
  if (/\babs\b(?!\s*(?:\?|plastics?|fairings?|material|panels?|sheet))/i.test(t)) return 'yes';
  return null;
}
// state: yes (the advert says so) | standard (always fitted to this bike) | likely | unknown | no – plus why
export function absInfo(text, model, year){
  const said = readAbs(text), a = model?.abs, first = a && Math.min(...[a.opt, a.likely, a.std].filter(Boolean));
  if (said === 'no') return { state: 'no', why: 'The advert says it has no ABS' };
  if (a?.never) return { state: 'no', why: `The ${model.name} was never sold with ABS` + (said === 'yes' ? ' (the advert mentions ABS, so check which model it is)' : '') };
  if (said === 'yes') return { state: 'yes', why: 'The advert says it has ABS' + (year && first && year < first ? `, although it wasn’t offered on this model until ${first}: check it` : '') };
  if (model?.absCode?.test(String(text || ''))) return { state: 'yes', why: 'The advert gives the model code of the ABS version' };
  const plainAt = model?.plainCode?.exec(String(text || ''));
  if (plainAt) return { state: 'unlikely', why: `The model code in the advert (${plainAt[0].toUpperCase().replace(/\s+/g, ' ')}) is the version without ABS, so ask` };
  const special = model?.absIf?.find(x => x.re.test(String(text || '')));
  if (special) return { state: special.state, why: special.why };
  if (year && year >= 2017) return { state: 'standard', why: 'New bikes this size have had to have ABS since 2017' };
  if (a) {
    if (a.std && (year ? year >= a.std : a.std <= model.from)) return { state: 'standard', why: `ABS was standard on the ${model.name}${a.std > model.from ? ` from ${a.std}` : ''}` };
    if (year && first && year < first) return { state: 'no', why: `ABS wasn’t offered on the ${model.name} until ${first}` };
    if (a.likely && year && year >= a.likely) return { state: 'likely', why: `Most ${year} bikes of this model have ABS. ${model.absNote || ''}`.trim() };
  }
  return { state: 'unknown', why: `Not mentioned in the advert. ${model?.absNote || (a?.opt ? 'It was an option on this model.' : '')}`.trim() };
}
export const inferAbs = (text, model, year) => absInfo(text, model, year).state;
export const hasAbs = s => s === 'yes' || s === 'standard';

// --- write-off category ---
const WO_NEG = /\b(?:no|not|never|non|isn['’]?t|hasn['’]?t|wasn['’]?t|without|nor|neither|free (?:of|from)|clear of)(?:[\s,/]+(?:been|be|an?|any|is|was|were|it|has|have|had|got|ever|recorded|registered|as|or|nor|and|of|the|on|in|insurance|write[- ]?offs?|written[- ]?off|cat(?:egory)?\.?|[abcdnsx]|marker|markers|damaged?|accident|hpi))*[\s,/]*$/i;
export function writeOffFrom(text){
  const panel = String(text || '').match(/eBay vehicle check: recorded as Cat ([A-Z]) or Cat ([A-Z])/), t = String(text || '').replace(/eBay vehicle check:[^\n]*/g, ' ');
  const official = t.match(/MIAFTR\s+Damage:\s*([ABCDNS])\b/i); // Gumtree's own vehicle-history check
  if (official) return official[1].toUpperCase();
  const re = /\bcat(?:egory)?\.?\s*[-:'"“(]?\s*([abcdns])\b(?!['’])/gi; let m;
  while ((m = re.exec(t))) {
    const before = t.slice(Math.max(0, m.index - 70), m.index);
    if (/\b(?:my|our|her|his|pet|house|the)\s+$/i.test(before) || WO_NEG.test(before)) continue;
    return m[1].toUpperCase();
  }
  if (/Not written-off:\s*false/i.test(t)) return 'X';
  const w = /\b(?:insurance write[- ]?off|written[- ]off|insurance loss|total loss)\b(?!:)/i.exec(t);
  if (panel) return panel[1] + panel[2]; // "SN" = eBay says S or N, but not which
  if (w && !WO_NEG.test(t.slice(Math.max(0, w.index - 70), w.index)) && !/\bnot\s*$/i.test(t.slice(0, w.index))) return 'X';
  return null;
}
export const writeOffLabel = w => !w ? '' : w === 'X' ? 'Write-off (category not given)' : `Cat ${w.split('').join(' or ')}`;
// Did Gumtree's history check, or the seller, say it is clear?
export function historyClaim(text){
  const t = String(text || '');
  if (/eBay vehicle check: no write-off recorded/.test(t)) return { level: 'checked', text: 'eBay’s vehicle check shows no write-off' };
  if (/Vehicle history checked:\s*true/i.test(t) && /Not written-off:\s*true/i.test(t)) return { level: 'checked', text: 'Gumtree’s history check shows no write-off or theft record' };
  if (/\bhpi\s*(?:is\s*)?clear\b|\bclear\s*hpi\b|\bnever (?:been )?(?:written|crashed)/i.test(t)) return { level: 'said', text: 'The seller says it is HPI clear' };
  return null;
}

// --- mileage ---
const NUM = '(\\d{1,3}(?:[ ,]\\d{3})+|\\d{1,3}(?:\\.\\d{1,2})?\\s?k|\\d{3,6})';
const toMiles = s => /k\s*$/i.test(s) ? Math.round(parseFloat(s) * 1000) : +s.replace(/[ ,]/g, '');
const M_BEFORE = /(?:every|ever|each|per|within|last|next|past|another|further|for|additional|first|after|since|by|due|due at|at|until|till|up to|less than|about every|range|tank|£|trip of|service|serviced)\s*(?:only|around|about|the|a|of|approx\.?)?\s*$/i;
const M_AFTER = /^\s*(?:ago|since|away|from (?:me|here|you|home)|from (?:19|20)\d\d|per\b|a (?:year|month|week|day)|each|p\.?\/?a\b|to (?:the|a) (?:tank|gallon)|on (?:a|one) tank|range|service|interval|trip|round trip|tour\b|radius|between|old|or so ago|in (?:the|my|a|\d)|done on|on (?:them|these|those|the (?:tyres?|chain|pads|engine|new))|left\b|service history)/i;
export function readMileage(title = '', desc = ''){
  const t = String(title), full = t + ' \n ' + String(desc), c = [];
  const add = (n, w, how) => { if (n >= 300 && n <= 200000) c.push({ n, w, how }); };
  let m;
  // "27k" in the title
  if ((m = t.match(/\b(\d{1,3}(?:\.\d)?)\s?k\b(?!\s*(?:w|kw|cc|bhp|g\b))/i))) add(Math.round(parseFloat(m[1]) * 1000), 5, 'title');
  // "mileage 46000", "clock shows 21,400", "Mileage: 19733 miles"
  const lab = new RegExp(`(estimated\\s+)?\\b(?:mileage|odometer|odo|clocks?|speedo)\\b(?:\\s|:|=|~|-|–|\\(|is|at|of|on|it|reads?|reading|shows?|showing|currently|now|approx(?:imately)?\\.?|around|about|only|just|under|over|genuine|low|a){0,8}?${NUM}(?![\\d/])(?!\\s*(?:cc|mpg|mph|months?))`, 'gi');
  while ((m = lab.exec(full))) { const n = toMiles(m[2]); if (!(n >= 1980 && n <= 2030 && !/miles/i.test(full.substr(m.index + m[0].length, 8)))) add(n, m[1] ? 3 : 7, 'mileage stated'); }
  // "38360 miles", "17k miles"
  const unit = new RegExp(`${NUM}\\s*\\+?\\s*(?:(?:genuine|actual|original|warranted|low|documented|honest|careful|dry|easy|k)\\s+){0,2}(miles?|mls?\\b|mi\\b|kms?\\b|kilomet\\w+)`, 'gi');
  while ((m = unit.exec(full))) {
    const before = full.slice(Math.max(0, m.index - 34), m.index), after = full.slice(m.index + m[0].length, m.index + m[0].length + 26);
    if (M_BEFORE.test(before) || M_AFTER.test(after) || /\b(?:t[yi]res?|pads?|chain|sprockets?|engine)\b[^.!?\n]{0,24}$/i.test(before)) continue; // "tyres have done 4000 miles"
    let n = toMiles(m[1]), w = 3; if (/^k/i.test(m[2])) { n = Math.round(n * 0.621371); w = 2; }
    if (/\b(?:only|done|covered|just|genuine|low|showing|has|with|now|currently|it['’]?s)\W*(?:\w+\W+){0,2}$/i.test(before)) w += 1;
    if (/^\s*on (?:the )?(?:clock|odo)/i.test(after)) w += 3;
    if (/\bI(?:['’]?ve| have)?\s+(?:\w+\s+){0,3}(?:done|ridden|put|covered)\b/i.test(before)) w -= 3; // the owner's own miles
    if (m.index < t.length) w += 1;
    add(n, w, 'advert text');
  }
  // "31k on the clock", "done 22k"
  const kay = /\b(\d{1,3}(?:\.\d{1,2})?)\s?k\b(?!\s*(?:miles?|mls|w\b|cc|bhp|service))/gi;
  while ((m = kay.exec(full))) { const before = full.slice(Math.max(0, m.index - 24), m.index), after = full.slice(m.index + m[0].length, m.index + m[0].length + 20);
    if (/£\s?$/.test(before) || M_BEFORE.test(before)) continue;
    if (/^\s*(?:on (?:the )?clock|only|genuine|from new)/i.test(after) || /\b(?:done|covered|only|just|showing|on|with|has|got|at)\W*(?:\w+\W+){0,1}$/i.test(before)) add(Math.round(parseFloat(m[1]) * 1000), 2, 'advert text'); }
  // "it's done 23,000", "showing 12,900"
  const bare = /\b(?:done|covered|showing|shows|reads)\s+(?:only\s+|just\s+|about\s+|around\s+|approx\.?\s+|over\s+|under\s+){0,2}(\d{1,3}(?:,\d{3})+|\d{4,6})\b(?!\s*(?:miles?|mls|mi\b|km|rpm|cc))/gi;
  while ((m = bare.exec(full))) { const n = toMiles(m[1]); if (!(n >= 1980 && n <= 2030)) add(n, 2, 'advert text'); }
  if (!c.length) return null;
  c.sort((a, b) => b.w - a.w || b.n - a.n); // the total is always the bigger of two equal claims
  return c[0].w > 0 ? { miles: c[0].n, how: c[0].how } : null;
}
export const mileageFrom = (title, desc) => readMileage(title, desc)?.miles ?? null;
// Reject mileages that can't be right ("400 miles" on a 2008 bike is usually "I've done 400 miles since…")
export function plausibleMileage(m, year, now = new Date()){
  if (m == null || !isFinite(m) || m < 50 || m > 200000) return null;
  const age = year ? now.getUTCFullYear() - year : null;
  if (age != null && age >= 4 && m < 1000) return null;
  return Math.round(m);
}

// --- MOT claims in the advert ---
const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*';
const LINK = '(?:\\W+(?:till?|until|untill|to|expir\\w*|exp|ends?|ending|runs?|out|valid|due|is|on|in|the|end|of|up|current|has|good|for|lasts|long|test|next|renewal|date|through|into|it|new|fresh|full|just|now|with))*\\W*';
const iso = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const endOf = (y, m) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
const yr = s => s.length === 2 ? 2000 + +s : +s;
const PASSED = /\bMOT\b[^\n.]{0,14}\bpassed\b|\bpassed\b[^\n.]{0,18}\bMOT\b/i;
export function readMot(text, listed, now = new Date()){
  const t = String(text || '').replace(/m\s?\.\s?o\s?\.\s?t\b\.?/gi, 'MOT').replace(/\bmot['’]?d?\b/gi, 'MOT');
  const base = listed && !isNaN(Date.parse(listed)) ? new Date(listed) : now, max = new Date(+base + 410 * 864e5);
  const mi = s => MONTHS[s.slice(0, 3).toLowerCase()] + 1;
  const tries = [
    [`(\\d{1,2})[./-](\\d{1,2})[./-](\\d{4}|\\d{2})`, m => iso(yr(m[3]), +m[2], +m[1])],
    [`(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+${MON}\\.?,?\\s*['’]?(\\d{4}|\\d{2})\\b`, m => iso(yr(m[3]), mi(m[2]), +m[1])],
    [`${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, m => iso(+m[3], mi(m[1]), +m[2])],
    [`${MON}\\.?,?\\s*['’]?(\\d{4}|\\d{2})\\b(?!\\s*(?:st|nd|rd|th)\\b)`, m => endOf(yr(m[2]), mi(m[1]))],
    [`(\\d{1,2})[./-](\\d{4}|\\d{2})(?![\\d/-]|\\.\\d)`, m => +m[1] <= 12 ? endOf(yr(m[2]), +m[1]) : null],
  ];
  // "MOT passed all OK 21/12/2026": good for a year from that day
  const DATE = '(\\d{1,2})[./-](\\d{1,2})[./-](\\d{4}|\\d{2})\\b', pass = t.match(new RegExp(`\\bMOT\\b[^\\n]{0,14}\\bpass(?:ed)?\\b[^\\n\\d]{0,18}${DATE}`, 'i')) || t.match(new RegExp(`\\bpassed\\b[^\\n\\d]{0,18}\\bMOT\\b[^\\n\\d]{0,12}${DATE}`, 'i'));
  if (pass) { const on = iso(yr(pass[3]), +pass[2], +pass[1]); if (on && new Date(on) <= new Date(+now + 2 * 864e5) && +now - +new Date(on) < 366 * 864e5) { const until = addMonths(on, 12); return { until, passed: on, days: Math.round((new Date(until) - now) / 864e5) }; } }
  let best = null;
  for (const mm of t.matchAll(/\bMOT\b/g)) {
    const rest = t.slice(mm.index + 3, mm.index + 75), before = t.slice(Math.max(0, mm.index - 14), mm.index);
    for (const [src, fn] of tries) {
      const m = rest.match(new RegExp('^' + LINK + src, 'i')); if (!m) continue;
      let d; try { d = fn(m); } catch { continue; }
      if (!d) continue;
      const when = new Date(d), link = m[0];
      if (when < base && +base - +when < 366 * 864e5 && !/expir|exp\b|ends?|runs? out|till?|until/i.test(link) && /\b(?:last|passed|new|fresh|just|recent)\s*$/i.test(before)) d = new Date(Date.UTC(when.getUTCFullYear() + 1, when.getUTCMonth(), when.getUTCDate())).toISOString().slice(0, 10); // "last MOT Nov 2026" = the test date
      if (new Date(d) > max || new Date(d) < new Date(+base - 3 * 365 * 864e5)) continue;
      if (!best) best = { until: d };
      break;
    }
    if (best) break;
    // "MOT till May" – the next May
    const only = rest.match(new RegExp(`^${LINK}(?:till?|until|to|expires?(?: in)?|exp|ends?|runs? out|due|through)\\W+(?:the\\W+)?(?:end\\W+)?(?:of\\W+)?${MON}\\b`, 'i'));
    if (only) { const mo = mi(only[1]); let y = base.getUTCFullYear(); if (mo - 1 < base.getUTCMonth()) y++; best = { until: endOf(y, mo) }; break; }
  }
  if (!best && /\bMOT\b[^\n.]{0,16}\b(?:passed|done|completed|just done)\b[^\n.]{0,10}\b(?:just|today|yesterday|(?:this|last) (?:week|month)|(?:a|one|two|1|2) weeks? ago)\b|\bMOT\s+(?:is |was |has )?(?:just|recently)\s+(?:been\s+)?(?:done|passed|completed)\b|\b(?:just|recently|freshly)\s+(?:been\s+)?(?:MOT(?:['’]?d)?|(?:had|passed) (?:a |an |its |the )?(?:new |fresh )?MOT)\b/i.test(t)) best = { until: addMonths(base.toISOString(), 12), months: 12 };
  if (!best) {
    const n = t.match(/(\d{1,2})\s*\+?\s*months?['’]?\s*(?:of\s*|new\s*|full\s*|fresh\s*|worth of\s*)*MOT\b/i) || t.match(/\bMOT\b\s*(?:for\s*|of\s*|[-:]\s*|has\s*|with\s*)?(\d{1,2})\s*months?\b/i);
    if (n && +n[1] >= 1 && +n[1] <= 13) best = { until: addMonths(base.toISOString(), Math.min(12, +n[1])), months: +n[1] };
    else if (/\b(?:(?:full|1|one|a|new|fresh)\s*)?years?['’]?s?\s*(?:of\s*|new\s*|full\s*)?MOT\b|\b(?:new|fresh|full)\s+MOT\b(?!\s*(?:needed|required))|\bMOT\s+(?:for\s+)?(?:a|one|1|full)\s+year\b/i.test(t) && !/\b(?:needs?|requires?|will need)\s+(?:a\s+)?(?:new|fresh|full)\s+MOT\b/i.test(t)) best = { until: addMonths(base.toISOString(), 12), months: 12 };
  }
  if (best) {
    best.promised = /\b(?:will (?:come|be sold|have|get)|comes? (?:fully serviced (?:and|with)|with)|supplied with|sold with|before sale|on sale)\b[^.!?\n]{0,40}\bMOT\b/i.test(t) && !PASSED.test(t) || undefined;
    if (best.promised && best.months) best.until = addMonths(now.toISOString(), 12);
    best.days = Math.round((new Date(best.until) - now) / 864e5); return best.days < 0 ? { ...best, none: true } : best;
  }
  const none = /\b(?:no|without|needs?(?:\s+an?)?|out of|expired|requires?(?:\s+an?)?|hasn['’]?t got(?:\s+an)?|not got(?:\s+an)?|will need(?:\s+an?)?)\s+(?:current\s+|valid\s+|new\s+|fresh\s+)?MOT\b(?!\s*(?:issues?|advisor\w*|problems?|worr\w+|fail\w*|history))|\bMOT\s+(?:has\s+|is\s+|just\s+)?(?:expired|ran out|run out|lapsed|needed|required)\b|\b(?:on|currently)\s+sorn\b|\bsorn(?:ed|'d)?\b/i;
  return none.test(t) ? { none: true } : null;
}

// --- things the advert gives away ---
// level: stop (don't bother) | bad | warn | info | good. pts goes on the deal score, cost on the offer.
const FLAGS = [
  { k:'stolen', lvl:'stop', t:'eBay’s vehicle check has it recorded as stolen', re:/eBay vehicle check: recorded as stolen/i },
  { k:'scrapped', lvl:'stop', t:'eBay’s vehicle check has it recorded as scrapped', re:/eBay vehicle check: recorded as scrapped/i },
  { k:'exported', lvl:'bad', pts:-10, t:'eBay’s vehicle check has it recorded as exported: the logbook may be a problem', re:/eBay vehicle check: recorded as exported/i },
  { k:'replated', lvl:'info', t:'It has had a different number plate. Check its MOT history under the one on the V5C', re:/eBay vehicle check: it has had a different number plate/i },
  { k:'recoloured', lvl:'info', t:'It has been a different colour, so ask why it was resprayed', re:/eBay vehicle check: it has been a different colour/i },
  { k:'reserved', lvl:'stop', t:'Deposit already taken or sale agreed', re:/\bdeposit\s+(?:has\s+|have\s+)?(?:now\s+|already\s+|been\s+)*(?:taken|paid|received|placed)\b|\bsale agreed\b|\b(?:now|already|has been)\s+sold\b|^\s*\**\s*sold\b(?!\s+(?:as|with|by|on|via|for))|\bpending (?:delivery|collection|sale)\b/i },
  { k:'spares', lvl:'stop', t:'Being sold as spares or repair', re:/\bspares?\s*(?:or|\/|&|and)\s*repairs?\b|\b(?:sold|selling|sale)\s+(?:as|for)\s+(?:spares|parts)\b|\bfor (?:spares|parts)\b|\bdonor bike\b|\bbreaking\b(?!\s+(?:the bank|in\b|down))/i, neg:true },
  { k:'nonrunner', lvl:'stop', t:'Not running', re:/\bnon[- ]?(?:runner|starter|running)\b|\bnot running\b|\b(?:won['’]?t|doesn['’]?t|does not|will not|wouldn['’]?t)\s+(?:start|run|turn over|fire)\b|\bengine\s+(?:is\s+|has\s+)?(?:damaged?|seized|blown|gone|knock(?:s|ing)?|failure|failed)\b|\bseized\b|\bneeds?\s+(?:a\s+)?(?:new\s+|replacement\s+)?engine\b/i, neg:true },
  { k:'project', lvl:'bad', pts:-14, t:'Described as a project or needing work', re:/\b(?:project|barn find|restoration)\b(?!\s+(?:bike\s+)?(?:last|when i))|\bneeds?\s+(?:some\s+|a bit of\s+|a little\s+)?(?:work|tlc|attention|recommissioning)\b/i, neg:true, skip:/\bas a (?:bit of a )?project (?:as|last|when)\b|\blooking for a project\b/i },
  { k:'unproven', lvl:'bad', pts:-12, t:'Seller isn’t sure it runs', re:/\b(?:believe|think|assume|should|sure)\b[^.!?\n]{0,18}\b(?:will|would|it['’]?ll|should)?\s*(?:run|start)\b|\b(?:run|start)\s+with a (?:service|battery|new battery)\b/i },
  { k:'nokey', lvl:'bad', pts:-12, cost:250, t:'Key missing: it needs a new key coded', re:/\b(?:no|lost|missing|without)\s+(?:the\s+|any\s+)?keys?\b|\bnew key\b[^.!?\n]{0,30}\b(?:cut|coded?|programmed)\b|\bkeys? (?:cut and |cut & )?(?:needs?|coded)\b|\bauto (?:electrician|locksmith)\b/i },
  { k:'nov5', lvl:'bad', pts:-14, t:'No V5C logbook', re:/\b(?:no|lost|without|missing)\s+(?:the\s+)?(?:v5c?|log ?book)\b|\b(?:v5c?|log ?book)\s+(?:is\s+|has been\s+)?(?:lost|missing|applied for|on its way)\b|\bv5c?(?: registration)?(?: document)?:?\s*not present\b/i },
  { k:'finance', lvl:'bad', pts:-15, t:'Outstanding finance mentioned', re:/\boutstanding finance\b|\bstill on finance\b|\bfinance (?:owing|outstanding|to clear)\b/i, neg:true },
  { k:'crash', lvl:'bad', pts:-10, t:'Mentions a crash or being knocked over', re:/\bcrashed\b|\bcrash damage\b|\baccident\b(?!\s*(?:-|\s)?(?:damage\s*)?free)|\bknocked over\b|\bbeen dropped\b|\b(?:front|rear) end (?:is\s+)?damaged?\b|\bbent (?:forks?|frame|bars?|yoke)\b|\bwent down\b/i, neg:true },
  { k:'absfault', lvl:'bad', pts:-10, cost:200, t:'ABS fault or warning light mentioned', re:/\babs\b[^.!?\n]{0,22}\b(?:fault\w*|not working|(?:is|does)n['’]?t work\w*|disconnected|disabled|removed|playing up|intermittent)\b|\babs\s+(?:warning\s+|dash(?:board)?\s+)?(?:light|lamp)\s+(?:(?:is|are|was|stays?|comes?|keeps? coming|has come|has been)\s+)?(?:(?:currently|now|still|permanently|always|constantly|intermittently|sometimes|just)\s+)*on\b(?!\s*,?\s*(?:with|when|at|then|start|ignition|and (?:then )?(?:goes|off)))|\babs\s+(?:warning\s+)?(?:light|lamp)\s+(?:is\s+)?(?:lit|illuminated|flashing|coming on)\b/i, neg:true },
  { k:'warnlight', lvl:'bad', pts:-8, cost:150, t:'Warning light on', re:/\b(?:engine(?: management)?|eml|fi|management|oil|warning|traction control)\s+(?:warning\s+)?(?:light|lamp)\s+(?:(?:(?:is|are|was|stays?|comes?|keeps? coming|has come|has been)\s+)?(?:(?:currently|now|still|permanently|always|constantly|intermittently|sometimes|just)\s+)*on\b(?!\s*,?\s*(?:with|when|at|then|start|ignition|and (?:then )?(?:goes|off)))|(?:is\s+)?(?:lit|illuminated|flashing|coming on)\b)/i, neg:true },
  { k:'motfail', lvl:'warn', pts:-4, t:'It failed a recent MOT: make sure it has passed before you pay', re:/\bfailed\s+(?:the|its|it['’]?s|an|on|for|mot)\b|\bmot\s+fail(?:ed|ure)\b/i, neg:true },
  { k:'broken', lvl:'warn', pts:-4, cost:60, t:'Something isn’t working', re:/\b(?:indicators?|horn|(?:head|brake|tail|rear|front)?\s?lights?|speedo(?:meter)?|clocks?|dash(?:board)?|display|rev counter|fuel gauge|starter(?: button| motor)?|heated grips?|electrics?|switch(?:gear|es)?|immobiliser|alarm)\b[^.!?\n]{0,20}\b(?:(?:not|(?:is|are|do|does|did|has|have)n['’]?t)\s+(?:currently\s+|always\s+|been\s+)?(?:work\w*|function\w*)|faulty|broken|intermittent|playing up|stopped working)\b|\bbroken\s+(?:indicators?|mirrors?|levers?|foot ?pegs?|fairings?|clips?|screen|speedo\w*|lights?|switch|mounts?)\b/i },
  { k:'needstyres', lvl:'warn', pts:-6, cost:280, t:'Needs new tyres', re:/\bt[yi]res\b[^.!?\n,]{0,20}\b(?:needs?|needing|require|will need|due|could do with|bald|worn out|past their best|perished)\b|\bneeds?\s+(?:(?:two|2|both|new|a|set|pair|of)\s+)+t[yi]res\b/i, neg:true },
  { k:'needstyre', lvl:'warn', pts:-3, cost:140, t:'A tyre needs replacing', re:/\b(?:front|rear|back)\s+t[yi]re\b[^.!?\n,]{0,20}\b(?:needs?|needing|requires?|will need|due|could do with|bald|worn|perished|on (?:its|the) limit)\b|\bneeds?\s+(?:a\s+)?(?:new\s+)?(?:front|rear|back)\s+t[yi]re\b/i, neg:true },
  { k:'forks', lvl:'warn', pts:-4, cost:180, t:'Fork seals may need doing', re:/\bfork\s+seals?\b[^.!?\n,]{0,20}\b(?:needs?|needing|requires?|leak\w*|weep\w*|misting|attention|gone|due)\b|\b(?:needs?|requires?)\s+(?:new\s+)?fork\s+seals?\b/i, neg:true },
  { k:'needschain', lvl:'warn', pts:-3, cost:170, t:'Needs a chain and sprockets', re:/\bchain\b(?:\s*(?:and|&|\+)\s*sprockets?)?[^.!?\n,]{0,16}\b(?:needs?|needing|will need|due|worn|stretched|tight spots?)\b|\bneeds?\s+(?:a\s+)?(?:new\s+)?chain\b/i, neg:true },
  { k:'needsbrakes', lvl:'warn', pts:-3, cost:100, t:'Brakes need attention', re:/\b(?:pads|discs|brakes|callipers?|calipers?)\b[^.!?\n,]{0,16}\b(?:needs?|needing|will need|due|worn|binding|sticking|seized)\b|\bneeds?\s+(?:new\s+)?(?:(?:front|rear|brake)\s+)*(?:pads|discs)\b/i, neg:true },
  { k:'battery', lvl:'warn', pts:-2, cost:60, t:'Needs a battery', re:/\bbattery\b[^.!?\n,]{0,16}\b(?:needs?|needing|will need|dead|flat|weak|won['’]?t hold)\b|\bneeds?\s+(?:a\s+)?(?:new\s+)?battery\b/i, neg:true },
  { k:'dent', lvl:'warn', pts:-2, t:'Has a dent: look closely at the photos', re:/\bdent(?:s|ed)?\b/i, neg:true },
  { k:'noride', lvl:'info', t:'No test ride on the road, so take someone who knows bikes', re:/\bno\s+(?:public\s+)?(?:road\s+)?(?:test\s+(?:rides?|drives?)|road\s+tests?)\b(?!\s+(?:unless|without|until|if)\b)/i },
  { k:'noise', lvl:'bad', pts:-8, t:'Mentions a noise, smoke or overheating', re:/\b(?:misfir\w+|overheat\w*|smok(?:es|ing)|rattl(?:e|es|ing)|clunk\w*|jumps? out of gear|slipping clutch|clutch slip\w*)\b(?!\s*-?\s*free)/i, neg:true },
  { k:'leak', lvl:'warn', pts:-5, cost:150, t:'Mentions a leak', re:/\bleak(?:s|ing|y)?\b(?!\s*-?\s*free)|\bweep(?:s|ing)\b/i, neg:true },
  { k:'blow', lvl:'warn', pts:-4, cost:100, t:'Exhaust is blowing', re:/\bblow(?:ing|s)?\b[^.!?\n]{0,14}\bexhaust\b|\bexhaust\b[^.!?\n]{0,14}\bblow(?:ing|s)?\b/i, neg:true },
  { k:'engineswap', lvl:'warn', pts:-6, t:'Engine has been replaced: ask for proof of its mileage', re:/\b(?:replaced|swapped|changed)\s+the engine\b|\b(?:replacement|donor|different|second[- ]?hand) engine\b|\bengine (?:swap|has been (?:replaced|swapped|changed))\b/i, neg:true },
  { k:'clockswap', lvl:'warn', pts:-6, t:'Speedo or clocks replaced: only the MOT history shows the real mileage', re:/\b(?:speedo(?:meter)?|clocks?|dash(?:board)?|odometer)\b[^.!?\n]{0,16}\b(?:replaced|changed|swapped)\b|\b(?:replaced|new|replacement)\s+(?:speedo(?:meter)?|clocks|dash)\b/i, neg:true },
  { k:'rust', lvl:'warn', pts:-4, t:'Mentions rust or corrosion', re:/\brust(?:y|ed|ing)?\b(?!\s*-?free)|\bcorro(?:sion|ded)\b/i, neg:true },
  { k:'laidup', lvl:'warn', pts:-3, t:'Has been standing: seals, brakes, battery and fuel suffer', re:/\b(?:off the road|laid up|stood|sat|been sitting|sitting)\b[^.!?\n]{0,26}\b(?:years?|months?|while|garage|workshop)\b|\bnot (?:been )?(?:used|ridden)\b[^.!?\n]{0,22}\b(?:years?|months?|while)\b|\bdry stored\b/i },
  { k:'lowered', lvl:'warn', pts:-2, t:'Has been lowered: at 6ft you’d want the original links or springs back', re:/\b(?:been|is|it['’]?s|professionally|currently|bike)\s+(?:\w+ly\s+|slightly\s+)?lowered\b|\blowered\s+(?:by|about|approx|around|\d)|\blowering (?:links?|kit) (?:is |are |already )?fitted\b/i, neg:true },
  { k:'import', lvl:'warn', pts:-4, t:'Import or Q plate: some insurers refuse them', re:/\b(?:grey |uk |parallel )?import(?:ed)?\b|\bq[- ]plate\b/i, neg:true },
  { k:'onekey', lvl:'info', cost:120, t:'Only one key', re:/\b(?:only\s+)?(?:one|1|single)\s+key\b(?!s)/i },
  { k:'deposit', lvl:'warn', pts:-6, t:'Asks for a deposit up front: never send one before seeing the bike', re:/\bdeposit\b[^.!?\n]{0,22}\b(?:secures?|to hold|to secure|required|reserves?|will hold)\b|\bfirst (?:to see )?(?:deposit|with deposit)\b/i, neg:true },
  { k:'fsh', lvl:'good', pts:3, t:'Full service history', re:/\bfull (?:service |dealer |honda |suzuki |yamaha |kawasaki |bmw )*history\b|\bf\.?s\.?h\b/i, neg:true },
  { k:'serviced', lvl:'good', pts:1, t:'Recently serviced', re:/\b(?:just|recently|freshly|fully|been|will be)\s+(?:been\s+|had (?:a |its )?)?(?:full(?:y)?\s+)?serviced?\b|\bfresh (?:oil|service)\b|\blast service\b/i, neg:true },
  { k:'owners', lvl:'good', pts:2, t:'One or two owners', re:/\b(?:one|1|two|2)\s+(?:(?:previous|former|careful|prev|lady)\s+)*(?:owners?|keepers?)\b/i },
  { k:'cleanmot', lvl:'good', pts:2, t:'Seller says the MOTs had no advisories', re:/\bno advisor\w+\b|\bzero advisor\w+\b|\bclean mot\b|\badvisory free\b/i },
  { k:'newtyres', lvl:'good', pts:2, t:'New tyres', re:/\b(?:brand )?new\s+(?:set of\s+|pair of\s+)?t[yi]res\b|\b2 new t[yi]res\b/i, neg:true },
  { k:'chain', lvl:'good', pts:1, t:'New chain and sprockets', re:/\bnew chain\b|\bchain (?:and|&|\+) sprockets?\s*(?:has |have |was |were |all )?(?:been )?(?:replaced|changed|new|done)\b|\b(?:chain|sprockets?) (?:and (?:chain|sprockets?) )?changed\b/i, neg:true },
  { k:'warranty', lvl:'good', pts:1, t:'Comes with a warranty', re:/\b\d+\s*months?['’]?\s*(?:parts? (?:and|&) labour\s*)?warranty\b/i, neg:true },
];
export function readFlags(text){
  const t = String(text || ''), out = [];
  for (const f of FLAGS) {
    const re = new RegExp(f.re.source, 'gi'); let m, hit = null;
    while ((m = re.exec(t))) { if (!m[0]) { re.lastIndex++; continue; }
      if (f.neg && negated(t, m.index)) continue;
      if (f.skip?.test(t.slice(Math.max(0, m.index - 26), m.index + m[0].length + 18))) continue;
      hit = m; break; }
    if (hit) out.push({ k: f.k, lvl: f.lvl, t: f.t, ...(f.pts ? { pts: f.pts } : {}), ...(f.cost ? { cost: f.cost } : {}), q: t.slice(Math.max(0, hit.index - 22), hit.index + hit[0].length + 26).replace(/\s+/g, ' ').trim() });
  }
  const has = k => out.some(f => f.k === k), drop = new Set([has('fsh') && 'serviced', PASSED.test(t) && 'motfail', has('needstyres') && 'needstyre', (has('needstyres') || has('needstyre')) && 'newtyres', has('needschain') && 'chain', out.some(f => f.k === 'warnlight' && /\babs\b/i.test(f.q)) && has('absfault') && 'warnlight', out.some(f => f.k === 'leak' && /fork/i.test(f.q)) && has('forks') && 'leak']);
  return out.filter(f => !drop.has(f.k));
}
export const stopFlag = l => (l?.flags || []).find(f => f.lvl === 'stop') || null;

// Read everything the advert gives us, from scratch, and say where each fact came from.
// Facts supplied by the marketplace itself (l.given) win over anything guessed from the text.
export function enrich(l, { now = new Date(), plates = null } = {}){
  const o = { ...l }, title = plain(l.title), desc = looksLikeCode(l.desc) ? '' : tidyText(l.desc), text = `${title}\n${desc}`, g = l.given || {};
  const ty = readYear(title, desc), cap = yearCap(text);
  o.year = g.year || ty?.year || null; o.yearFrom = g.year ? 'advert details' : ty?.from || null;
  let model = identify(`${title} ${g.model || ''}`, o.year) || identifyListing(title, desc, o.year);
  // registration: text first, then the plate in the photos – but only if it can belong to this bike
  if (!o.year && cap) o.yearCap = cap; else delete o.yearCap;
  const ctx = () => ({ year: o.year || cap, model, text });
  const cands = [...(g.reg ? [{ reg: g.reg, src: 'advert details' }] : []), ...findRegs(text).map(reg => ({ reg, src: 'advert text' })), ...(plates || l.plates || []).map(p => ({ reg: p.reg, src: 'photo', conf: p.confidence, n: p.n })), ...(l.reg && !g.reg ? [{ reg: l.reg, src: /photo/i.test(l.regSource || '') ? 'photo' : l.regSource || 'advert text', conf: +((l.regSource || '').match(/(\d+)%/) || [])[1] / 100 || undefined }] : [])];
  o.reg = null; o.regSource = null; o.regNote = null; o.regAge = null; let rejected = null;
  const hint = (text.match(/Reg\.? Mark:\s*\*\*(\d{2})\s*\*{3}/i) || [])[1]; if (hint) o.regHint = hint; else delete o.regHint;
  for (const c of cands) {
    if (hint && c.src === 'photo' && !(/^[A-Z]{2}\d{2}/.test(c.reg) && c.reg.slice(2, 4) === hint)) { rejected ||= { why: `eBay shows this bike has a “${hint}” plate, not ${c.reg}`, src: c.src }; continue; }
    const chk = checkPlate(c.reg, ctx());
    if (c.src === 'advert text' && /^[A-Y]\d/.test(c.reg) && chk.age && o.year && chk.age.year < o.year - 2) continue; // "Givi V47 box" is not a plate
    if (!chk.ok) { rejected ||= { ...chk, src: c.src }; if (c.src === 'photo') continue; if (c.src !== 'photo') { o.reg = c.reg; o.regSource = c.src; o.regNote = chk.why + '. Ask the seller which is right.'; o.regAge = chk.age?.text || null; break; } }
    o.reg = c.reg; o.regSource = c.src === 'photo' ? `photo${c.conf ? ` (${Math.round(c.conf * 100)}% sure)` : ''}` : c.src; o.regAge = chk.age?.text || null; if (!chk.sure && chk.why) o.regNote = chk.why; if (chk.sure) o.regFits = true;
    if (!o.year && chk.sure && chk.age) { o.year = chk.age.year; o.yearFrom = 'number plate'; model = identify(`${title} ${g.model || ''}`, o.year) || identifyListing(title, desc, o.year) || model; }
    break;
  }
  if (!o.reg && rejected) o.regNote = `${rejected.why}, so it belongs to another vehicle in the photo. Ask for this bike’s reg.`;
  o.modelKey = model?.key || l.modelKey || null; model = modelByKey(o.modelKey);
  // mileage
  const tm = readMileage(title, desc), gm = plausibleMileage(g.mileage, o.year, now), rm = plausibleMileage(tm?.miles, o.year, now);
  o.mileage = gm ?? rm; o.mileageFrom = gm != null ? 'advert details' : rm != null ? tm.how : null;
  if (gm != null && rm != null && rm > gm * 1.5 && tm.how === 'mileage stated') { o.mileage = rm; o.mileageFrom = tm.how; }
  const abs = absInfo(text + ' ' + (g.model || ''), model, o.year || cap); o.abs = abs.state; o.absWhy = abs.why;
  o.writeOff = writeOffFrom(text); o.history = historyClaim(text);
  const keepers = +(desc.match(/Previous (?:Keepers|owners \(excl\. current\)):\s*(\d+)/i) || [])[1]; if (keepers >= 0) o.keepers = keepers;
  o.motAd = readMot(text, l.listed || l.firstSeen, now); o.flags = readFlags(text);
  if (o.writeOff) o.flags = o.flags.filter(f => f.k !== 'crash'); // already counted as a write-off
  if (l.seller === 'dealer') o.flags = o.flags.filter(f => f.k !== 'deposit'); // a holding deposit is normal at a dealer
  o.extras = extrasFrom(text); o.ev = ENGINE;
  return o;
}

export function fmtMiles(n){ return n==null ? '?' : Math.round(n).toLocaleString('en-GB')+' mi'; }
export function fmtD(iso){ if(!iso) return '?'; const d=new Date(iso); return d.toLocaleDateString('en-GB',{month:'short',year:'numeric',timeZone:'UTC'}); }
function addMonths(iso,m){ const d=new Date(iso); d.setUTCMonth(d.getUTCMonth()+m); return d.toISOString().slice(0,10); }
function monthsBetween(a,b){ return (new Date(b)-new Date(a))/(30.44*864e5); }

// Haversine miles
export function miles(a,b){ if(!a||!b) return null; const R=3958.8,toR=x=>x*Math.PI/180; const dLat=toR(b.lat-a.lat), dLon=toR(b.lon-a.lon); const h=Math.sin(dLat/2)**2+Math.cos(toR(a.lat))*Math.cos(toR(b.lat))*Math.sin(dLon/2)**2; return 2*R*Math.asin(Math.sqrt(h)); }

// ---------- 5. What is it worth? Live adverts first, a rough guide only as a fallback ----------
const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return !n ? null : n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); if (!s.length) return null; const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };
const near = (n, step) => Math.round(n / step) * step;
export const MIN_COMPS = 6; // fewer similar adverts than this and we don't quote a market price
export function priceGuide(model, year){
  if (!model || !year) return null;
  const band = model.prices.find(([a, b]) => year >= a && year <= b);
  return band ? { low: band[2], high: band[3], mid: Math.round((band[2] + band[3]) / 2) } : null;
}
// comps: [{ k:model key, y:year, m:miles, p:price, id, t:1 if that site was only searched up to the budget, s:1 dealer / 2 private }]
// – sound bikes only (no auctions, write-offs or non-runners)
// Three rates measured on our own adverts (523 of them, 23 December 2026). Measure them again when there are more.
const PER_YEAR = 1.06; // the same model asks about 6% more for each year newer
export const PRIVATE = 0.85; // private sellers ask about 15% less than dealers for the same model and age
export const milesCut = m => m > 60000 ? 0.65 : m > 50000 ? 0.75 : m > 40000 ? 0.9 : 1; // what a lot of miles takes off
// The answer is what a dealer asks for one with ordinary miles. valueOf() below turns that into a price for the bike in front of you.
export function marketPrice(l, comps){
  if (!l?.modelKey || !comps?.length) return null;
  const pool = [], seen = new Set();
  for (const c of comps) {
    if (c.k !== l.modelKey || !(c.p >= 300) || (l.id && c.id === l.id)) continue;
    const key = `${c.p}|${c.y}|${c.m}`; if (c.m && seen.has(key)) continue; seen.add(key); pool.push(c);
  }
  const make = list => { // drop the wild ones, then take the middle
    const adj = list.map(c => ({ y: c.y, p: c.p * (l.year ? PER_YEAR ** (l.year - c.y) : 1) / (c.s === 2 ? PRIVATE : 1) / milesCut(c.m) })), m = median(adj.map(c => c.p)), ok = adj.filter(c => c.p >= m * 0.4 && c.p <= m * 2.2), p = ok.map(c => c.p), ys = ok.map(c => c.y).filter(Boolean);
    return { n: p.length, mid: near(median(p), 5), low: near(pct(p, .25), 5), high: near(pct(p, .75), 5), years: [Math.min(...ys), Math.max(...ys)] };
  };
  if (!l.year) { const ys = pool.map(c => c.y).filter(Boolean); return pool.length >= MIN_COMPS + 2 && ys.length && Math.max(...ys) - Math.min(...ys) <= 8 ? make(pool) : null; }
  // Gumtree and Facebook are only searched up to the budget (t), so they read low: use them only when the other sites aren't enough
  for (const all of [false, true]) for (const w of [2, 3, 4]) { const out = pool.filter(c => (all || !c.t) && c.y && Math.abs(c.y - l.year) <= w); if (out.length >= MIN_COMPS) { const r = make(out); if (r.n >= MIN_COMPS) return r; } }
  return null;
}
// What a recorded write-off is worth next to a clean one
export const writeOffCut = w => !w ? 1 : { S: .7, C: .7, SN: .75, CD: .75 }[w] ?? .8;
// One answer for "what do these usually go for?" and how good that answer is.
// mid/low/high: clean bikes with ordinary miles from the same kind of seller. fair: the same for this one, allowing for its miles and any write-off.
export function valueOf(l, comps, review){
  const dealer = l.seller === 'dealer', cut = writeOffCut(l.writeOff), mcut = milesCut(l.mileage ?? review?.stats?.lastMiles ?? 0);
  const out = (v, k, src, text) => ({ ...v, low: near(v.low * k, 5), mid: near(v.mid * k, 5), high: near(v.high * k, 5), src, text, cut, mcut, priv: src === 'market' && !dealer, fair: near(v.mid * k * cut * mcut, 5) });
  const mk = l.market || marketPrice(l, comps); if (mk) return out(mk, dealer ? 1 : PRIVATE, 'market', `${mk.n} similar adverts`);
  const g = priceGuide(modelByKey(l.modelKey), l.year); return g ? out(g, dealer ? 1.15 : 1, 'guide', 'rough guide') : null; // the fixed guide sits at private-sale level
}

// ---------- 6. Deal & condition score ----------
export const CHEAP = -0.3; // this far under the usual price is a warning, not a bargain
// …unless something we already know explains it
const explained = (l, miles) => !!(l.writeOff || miles > 60000 || (l.flags || []).some(f => f.lvl === 'stop' || f.lvl === 'bad'));
export const tooCheap = (l, v, review) => !!(v && l.price && l.price / v.fair - 1 <= CHEAP && !explained(l, l.mileage ?? review?.stats?.lastMiles));
export function dealScore(l, review, cfg = {}){
  const reasons = [], r = (p, t) => reasons.push([p, t]), gbp = n => '£' + Math.round(n).toLocaleString('en-GB');
  let s = 65;
  const model = l.modelKey ? modelByKey(l.modelKey) : identify((l.title || '') + ' ' + (l.makeModel || ''), l.year);
  const v = l.price ? valueOf({ ...l, modelKey: l.modelKey || model?.key }, cfg.comps, review) : null;
  if (v) {
    const allow = [v.priv && 'a private sale', v.mcut < 1 && 'its mileage', v.cut < 1 && (l.writeOff === 'X' ? 'the write-off' : writeOffLabel(l.writeOff))].filter(Boolean), but = allow.length ? `allowing for ${allow.length > 1 ? `${allow.slice(0, -1).join(', ')} and ${allow.at(-1)}` : allow[0]}` : '';
    const d = (l.price - v.fair) / v.fair, by = gbp(near(Math.abs(l.price - v.fair), 5)), of = v.src === 'market' ? `${gbp(v.fair)} usually asked (${[v.text, but].filter(Boolean).join(', ')})` : `rough guide price of ${gbp(v.fair)} for a ${l.year}${but ? `, ${but}` : ''}`;
    if (d <= CHEAP) !tooCheap(l, v, review) ? r(2, `${by} under the ${of}. It is cheap for a reason, so read the warnings`) : r(v.src === 'guide' ? -4 : -6, `${by} under the ${of}. That is suspiciously cheap, so find out why`);
    else if (d <= -0.12) r(10, `${by} under the ${of}`);
    else if (d <= -0.04) r(6, `A little under the ${of}`);
    else if (d <= 0.06) r(2, `About the ${of}`);
    else if (d <= 0.18) r(-4, `${by} over the ${of}`);
    else r(-9, `${by} over the ${of}`);
  }
  if (l.priceKind === 'auction') r(-2, 'Auction: this is only the current bid');
  if (l.priceDrop) r(2, `Reduced by ${gbp(l.priceDrop)}`);
  const miles = l.mileage ?? review?.stats?.lastMiles;
  if (miles != null) {
    // the price check already allows for the miles; this is for the wear that's left to come
    if (miles > 60000) r(-9, `Very high mileage (${fmtMiles(miles)}): more wear to come`);
    else if (miles > 40000) r(-5, `High mileage (${fmtMiles(miles)}): more wear to come`);
    else if (miles > 30000) r(-2, `Fairly high mileage (${fmtMiles(miles)})`);
    else if (miles < 15000) r(4, `Low mileage (${fmtMiles(miles)})`);
  } else r(-3, 'Mileage not stated');
  if (l.mileage && review?.stats?.lastMiles && l.mileage + 200 < review.stats.lastMiles) r(-15, `Advert says ${fmtMiles(l.mileage)} but the last MOT recorded ${fmtMiles(review.stats.lastMiles)}`);
  const wo = l.writeOff;
  if (wo === 'A' || wo === 'B' || wo === 'AB') r(-60, `${writeOffLabel(wo)}: should never be on the road`);
  else if (wo === 'S' || wo === 'C') r(-13, `Cat ${wo} write-off (${wo === 'S' ? 'structural damage' : 'expensive repair'}): harder to insure and to sell on`);
  else if (wo === 'N' || wo === 'D') r(-6, `Cat ${wo} write-off: harder to sell on, and you must tell the insurer`);
  else if (wo) r(-9, wo === 'X' ? 'Recorded as a write-off, category not given: ask' : `eBay’s vehicle check has it as ${writeOffLabel(wo)}: ask which, and what was damaged`);
  else if (l.history?.level === 'checked') r(3, l.history.text);
  for (const f of l.flags || []) if (f.pts) r(f.pts, f.t);
  if (l.distance != null) { if (l.distance > 100) r(-10, `${Math.round(l.distance)} miles away`); else if (l.distance > 50) r(-4, `${Math.round(l.distance)} miles away`); else if (l.distance <= 25) r(3, `Local (${Math.round(l.distance)} miles)`); }
  const wrong = review && l.mot ? motMismatch(l, l.mot) : null;
  if (wrong) r(-20, wrong);
  else if (review) r(review.motScore, review.motScore >= 4 ? 'MOT history looks good' : review.motScore >= -5 ? 'MOT history: a few things to check' : 'MOT history has red flags');
  else {
    r(-3, 'MOT history not checked yet');
    const m = l.motAd;
    if (m?.none) r(-9, 'No MOT: you can’t test ride it on the road, and it may need work to pass');
    else if (m && m.promised) r(1, 'A new MOT is promised with the sale: see the pass before you pay');
    else if (m && m.days >= 240) r(4, `Advert says MOT until ${fmtD(m.until)}`);
    else if (m && m.days >= 90) r(2, `Advert says MOT until ${fmtD(m.until)}`);
    else if (m && m.days < 60) r(-3, `MOT runs out soon (${fmtD(m.until)})`);
  }
  if (l.viewing) { const v2 = viewingResult(l.viewing); if (v2.bad.length) r(-Math.min(30, v2.pts), `You found ${v2.bad.length} problem${v2.bad.length > 1 ? 's' : ''} when viewing it`); else if (v2.done >= VIEW_ITEMS.length * 0.8) r(6, 'Your viewing found no problems'); }
  if (l.seller === 'dealer') r(3, 'Dealer: 30-day right to reject and 6 months’ cover under the Consumer Rights Act');
  else if (l.sellerBikes > 1) r(-4, `This “private” seller has ${l.sellerBikes} bikes listed: ask if they are a trader`);
  if (l.replyReview?.scoreAdj) r(l.replyReview.scoreAdj, `Seller replies: ${l.replyReview.verdictText}`);
  for (const [p] of reasons) s += p;
  s = Math.max(0, Math.min(100, Math.round(s)));
  const verdict = s >= 75 ? 'Strong' : s >= 60 ? 'Worth a look' : s >= 45 ? 'Caution' : 'Avoid';
  return { score: s, verdict, reasons: reasons.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0])), model, value: v };
}
// Is this MOT history really for this bike?
export function motMismatch(l, mot){
  if (!mot) return null;
  if (l.reg && mot.reg && l.reg !== mot.reg) return `This MOT history is for ${mot.reg}, but the bike is ${l.reg}`;
  const model = modelByKey(l.modelKey), mm = String(mot.makeModel || '').toUpperCase();
  const MAKES = ['SUZUKI','HONDA','KAWASAKI','YAMAHA','BMW','CFMOTO','TRIUMPH','DUCATI','APRILIA','KTM','HARLEY','ROYAL ENFIELD','PIAGGIO','PEUGEOT','FORD','VAUXHALL','VOLKSWAGEN','TOYOTA','AUDI','MERCEDES'];
  const make = MAKES.find(x => mm.startsWith(x));
  if (model && make && make !== model.make.toUpperCase() && !(model.key === 'cfmoto650' && /WK|CF/.test(mm))) return `This MOT history is for a ${mot.makeModel}, not a ${model.make}`;
  const y = mot.firstReg ? +mot.firstReg.slice(0, 4) : null;
  if (y && l.year && Math.abs(y - l.year) > 3) return `This MOT history is for a ${y} bike, but the advert says ${l.year}`;
  return null;
}

// ---------- 7. Requirement fit: how well this bike matches what Billy wants ----------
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
export function extrasFrom(text){ return EXTRAS.filter(([, re]) => re.test(text || '')).map(([k, , label]) => ({ key: k, label })); }

// Can this bike be made upright with handlebar risers (or a bar conversion)? Returns the improved comfort and the cost.
export function riserMod(model, text = ''){
  const m = model?.mod; if (!m) return null;
  if (m.faired && m.faired.test(text)) return { comfort: m.fairedComfort, cost: m.fairedCost, note: m.fairedNote };
  return { comfort: m.comfort, cost: m.cost, note: m.note };
}
// Extra legroom for a tall rider: lowered footpegs or a taller seat
export function legroomMod(model){ const g = model?.leg; return g ? { tall: g.tall, cost: g.cost, note: g.note } : null; }

export function fitScore(l, req = {}){
  const R = { ...DEFAULTS, ...req }, text = (l.title || '') + ' ' + (l.desc || '');
  const base = l.modelKey ? modelByKey(l.modelKey) : identify((l.title || '') + ' ' + (l.makeModel || ''), l.year), model = specFor(base, text, l.year);
  const ex = l.extras || extrasFrom(text), has = k => ex.some(e => e.key === k);
  const items = []; // {label, max, pts, met:'yes'|'part'|'no', note}
  const add = (label, max, pts, note) => items.push({ label, max, pts: Math.max(0, Math.min(max, Math.round(pts))), met: pts >= max * 0.85 ? 'yes' : pts <= max * 0.25 ? 'no' : 'part', note });
  const unknownModel = !model;
  const m = model || { comfort: 3, touring: 3, reliable: 3, tall: 3, fun: 3, cc: null, hp: null, ins: null };

  const POS = ['', 'Sporty: leans you onto your wrists', 'Slight lean forward', 'Neutral, a little lean', 'Upright', 'Very upright, relaxed'];
  // Bikes that can be made to fit (bar risers, lowered pegs / taller seat) count as fitting; the parts go on the price.
  const rmodRaw = R.allowRisers ? riserMod(model, text) : null, rmod = rmodRaw && rmodRaw.comfort > m.comfort ? rmodRaw : null;
  const lmodRaw = R.allowLegroom ? legroomMod(model) : null, lmod = lmodRaw && lmodRaw.tall > m.tall ? lmodRaw : null;
  const modParts = [rmod && { what: rmod.note.replace(/\s*\(.*\)$/, '').replace(/, as the.*$/, ''), cost: rmod.cost }, lmod && { what: 'lowered pegs or a taller seat', cost: lmod.cost }].filter(Boolean);
  const modCost = modParts.reduce((a, x) => a + x.cost, 0);
  if (rmod) add('Upright, back-friendly riding position', 20, 20, `Upright once you add ${rmod.note}. That cost is added to the price (as standard: ${POS[m.comfort].toLowerCase()})`);
  else add('Upright, back-friendly riding position', 20, m.comfort / 5 * 20, unknownModel ? 'Unknown model, so sit on it first' : POS[m.comfort] + (model?.mod && !R.allowRisers ? ' (bar risers would help, but they’re switched off in Your wants)' : ''));
  const abs = l.abs || 'unknown';
  add('ABS', 15, { yes: 15, standard: 15, likely: 12, unknown: 6, unlikely: 2, no: 0 }[abs] ?? 6,
    { yes: 'The advert says it has ABS. Check the warning light goes out', standard: `${l.absWhy || 'Standard on this model'}. Check the warning light goes out`, likely: l.absWhy || 'Likely for this model and year, so ask the seller', unlikely: l.absWhy || 'Probably not fitted', no: (l.absWhy || 'Not fitted') + (R.absRequired ? ', and it’s your must-have' : ''), unknown: l.absWhy || 'Not stated, so ask the seller' }[abs]);
  const price = l.price == null ? null : l.price + modCost; // bike + any parts needed to make it fit you
  const priceTxt = modCost && l.price != null ? ` (£${l.price.toLocaleString('en-GB')} + £${modCost} for ${modParts.map(x => x.what).join(' and ')})` : '';
  add(`Within £${R.budget.toLocaleString('en-GB')} budget`, 15, price == null ? 8 : price <= R.budget ? 15 : price <= R.budget * 1.1 ? 8 : price <= R.budget * 1.25 ? 3 : 0,
    price == null ? 'No price' : (price <= R.budget ? `£${(R.budget - price).toLocaleString('en-GB')} under, which leaves money for tyres, kit and insurance` : `£${(price - R.budget).toLocaleString('en-GB')} over`) + priceTxt);
  const g = m.ins, q = l.quote;
  if (q) {
    const mo = q / 12, tgt = R.insMonthly;
    add(`Cheap to insure (~£${tgt}/month)`, 10, mo <= tgt ? 10 : mo <= tgt * 1.33 ? 7 : mo <= tgt * 1.67 ? 4 : mo <= tgt * 2.2 ? 2 : 0, `Your quote: £${Math.round(q).toLocaleString('en-GB')}/yr (£${Math.round(mo)}/month)`);
  } else add(`Cheap to insure (~£${R.insMonthly}/month)`, 10, g == null ? 5 : g <= R.maxInsGroup - 1 ? 10 : g <= R.maxInsGroup ? 8 : g <= R.maxInsGroup + 2 ? 4 : 0,
    g == null ? 'Insurance group unknown, so get a quote' : `Group ${g} of 17${m.insApprox ? ' (estimated)' : ''}${g > R.maxInsGroup ? ', likely over budget' : ''}. Add a quote to be sure`);
  const tourPts = m.touring / 5 * 7 + (has('luggage') ? 2 : 0) + ((has('screen') || has('grips')) ? 1 : 0);
  add('Touring ready', 10, tourPts, [has('luggage') && 'luggage included', has('screen') && 'taller screen', has('grips') && 'heated grips'].filter(Boolean).join(', ') || (m.touring >= 4 ? 'Good tourer. Add luggage' : 'Basic for touring'));
  add('Reliable & cheap to run', 10, m.reliable / 5 * 10 + (has('history') ? 0.5 : 0), ['', 'Known issues', 'Average', 'Decent', 'Very reliable', 'Bulletproof reputation'][m.reliable] + (has('history') ? ', and it has service history' : ''));
  const hpPts = m.hp == null ? 2 : m.hp >= 65 ? 4 : m.hp >= 55 ? 2.5 : 1, tallEff = lmod ? 5 : m.tall;
  const roomWord = t => t >= 5 ? 'roomy' : t >= 4 ? 'good legroom' : 'a bit cramped';
  add('Room & power for 6ft, 115kg', 10, tallEff / 5 * 6 + hpPts, (m.hp ? `${m.hp}bhp${m.hp < 60 ? ', which may feel stretched two-up' : ''}; ` : '') +
    (lmod ? `fits once you add ${lmod.note}. That cost is added to the price (as standard: ${roomWord(m.tall)})` : (unknownModel ? 'Check legroom when you sit on it' : roomWord(m.tall) + (model?.leg && !R.allowLegroom ? ' (lowered pegs or a taller seat would help, but they’re switched off in Your wants)' : ''))));
  const cc = m.cc;
  add(`${R.preferCc}cc+ (nice to have)`, 5, cc == null ? 2 : cc >= R.preferCc ? 5 : cc >= R.preferCc * 0.8 ? 3.5 : cc >= 600 ? 2 : 0.5, cc ? `${cc}cc` : 'Unknown');
  add('Weekend fun', 5, m.fun, ['', 'Plain', 'Steady', 'Fun enough', 'Fun', 'Great fun'][m.fun]);

  let score = items.reduce((a, i) => a + i.pts, 0);
  const dealbreakers = [];
  if (R.absRequired && abs === 'no') { dealbreakers.push('No ABS'); score = Math.min(score, 35); }
  if (price != null && price > R.budget) dealbreakers.push('Over budget');
  return { score: Math.round(score), items, extras: ex, model, dealbreakers, modCost, modParts, totalPrice: price };
}

// Overall = 50% fits-you + 50% deal & condition, held down when there is a reason not to bother
export function scoreListing(l, review, req = {}, comps = null){
  const fit = fitScore(l, req), deal = dealScore(l, review, { ...req, comps }), stop = stopFlag(l);
  let overall = Math.round(fit.score * 0.5 + deal.score * 0.5);
  if (fit.dealbreakers.length) overall = Math.min(overall, 40);
  if (l.abs === 'unlikely' && ({ ...DEFAULTS, ...req }).absRequired) overall = Math.min(overall, 55);
  if (stop) overall = Math.min(overall, 25);
  const verdict = stop ? { reserved: 'Deposit taken', spares: 'Spares or repair', nonrunner: 'Not running' }[stop.k] || 'Avoid'
    : fit.dealbreakers.includes('No ABS') ? 'No ABS' : fit.dealbreakers.includes('Over budget') ? 'Over budget' : l.abs === 'unlikely' ? 'Probably no ABS' : (l.abs || 'unknown') === 'unknown' ? 'Check ABS' : l.abs === 'likely' ? 'Verify ABS' : overall >= 75 ? 'Strong' : overall >= 62 ? 'Worth a look' : overall >= 48 ? 'Caution' : 'Avoid';
  return { score: overall, verdict, fit, deal, reasons: deal.reasons, model: fit.model, value: deal.value, stop };
}
// Can the app pick this one for the shortlist by itself? If not, say why (used by the scanner and the app).
export const absFault = l => (l?.flags || []).some(f => f.k === 'absfault');
export function shortlistCheck(l, sc, req = {}){
  const R = { ...DEFAULTS, ...req }, no = [], ask = [];
  if (sc.stop) no.push(sc.stop.t);
  if (l.price == null) no.push('Price not confirmed');
  else if (l.price > Math.min(R.budget, 2500)) no.push(`Over your £${Math.min(R.budget, 2500).toLocaleString('en-GB')} budget`);
  else if (sc.fit.dealbreakers.includes('Over budget')) no.push('Over budget once it’s made to fit you');
  if (R.absRequired && l.abs === 'no') no.push('No ABS');
  else if (R.absRequired && l.abs === 'unlikely') no.push('Probably no ABS');
  else if (R.absRequired && l.abs === 'likely') ask.push('ABS likely: verify before buying');
  else if (R.absRequired && !hasAbs(l.abs)) ask.push('ABS not stated: ask the seller');
  if (R.absRequired && absFault(l)) no.push('ABS fault');
  if (sc.fit.score < R.minFit) no.push('Below your minimum fit score');
  if (l.writeOff) no.push(writeOffLabel(l.writeOff));
  return { ok: !no.length, no, ask };
}

// ---------- 8. How much of this is actually confirmed? ----------
export function evidence(l, review){
  const wrong = review && l.mot ? motMismatch(l, l.mot) : null;
  const f = [
    { k: 'abs', label: 'ABS', ok: absFault(l) ? .5 : hasAbs(l.abs) || l.abs === 'no' ? 1 : l.abs === 'likely' ? .5 : 0, note: absFault(l) ? 'It has ABS, but the advert mentions a fault or a warning light. Ask for it to be fixed first, or allow for the repair' : l.absWhy || '', ask: absFault(l) ? 'Ask about the ABS fault' : 'Ask if it has ABS' },
    { k: 'reg', label: 'Registration', ok: l.reg ? (l.regNote ? .5 : 1) : 0, note: l.reg ? `${l.reg}${l.regSource ? (l.regSource === 'you' ? ', typed in by you' : `, from the ${l.regSource}`) : ''}${l.regAge ? `. Issued ${l.regAge}` : ''}${l.regNote ? `. ${l.regNote}` : ''}` : l.regNote || `Not in the advert${l.regHint ? `, but eBay shows it has a “${l.regHint}” plate` : ''}`, ask: 'Ask for the reg' },
    { k: 'mot', label: 'MOT history', ok: review && !wrong ? 1 : l.motAd?.until && !l.motAd.none ? .5 : 0, note: wrong || (review ? `${review.stats.tests} tests checked${review.expiry ? `, valid until ${fmtD(review.expiry)}` : ''}` : l.motAd?.none ? 'Advert says it has no MOT' : l.motAd?.promised ? 'A new MOT is promised with the sale, so see the pass before you pay' : l.motAd?.until ? `Advert says until ${fmtD(l.motAd.until)}, history not checked` : 'Not checked'), ask: 'Add the MOT history' },
    { k: 'miles', label: 'Mileage', ok: l.mileage != null && review?.stats?.lastMiles != null && !wrong ? (l.mileage + 200 >= review.stats.lastMiles ? 1 : 0) : (l.mileage ?? review?.stats?.lastMiles) != null ? .5 : 0, note: l.mileage != null ? `${fmtMiles(l.mileage)}${review?.stats?.lastMiles != null && !wrong ? (l.mileage + 200 >= review.stats.lastMiles ? ', agrees with the MOT history' : `, but the MOT history says ${fmtMiles(review.stats.lastMiles)}`) : ', the seller’s figure'}` : review?.stats?.lastMiles != null ? `${fmtMiles(review.stats.lastMiles)} at the last MOT` : 'Not stated', ask: 'Ask for the mileage' },
    { k: 'history', label: 'Write-off check', ok: l.writeOff ? (l.writeOff.length > 1 || l.writeOff === 'X' ? .5 : 1) : l.history?.level === 'checked' || l.hpi ? 1 : l.history ? .5 : 0, note: l.hpi ? 'You checked it: clear' : l.writeOff ? `Recorded as a ${l.writeOff === 'X' ? 'write-off, category not given' : writeOffLabel(l.writeOff)}. Ask for photos or receipts of the repair` : l.history?.text || 'Not checked', ask: 'Do a history check before paying' },
    { k: 'quote', label: 'Insurance', ok: l.quote ? 1 : 0, note: l.quote ? `Your quote: £${Math.round(l.quote).toLocaleString('en-GB')} a year` : 'No quote yet', ask: 'Get a quote' },
  ];
  const got = f.reduce((a, x) => a + x.ok, 0);
  return { facts: f, got, of: f.length, level: got >= 4.5 ? 'high' : got >= 2.5 ? 'medium' : 'low', next: f.find(x => x.ok < 1 && x.k === 'reg') || f.find(x => x.ok < 1) || null };
}

// ---------- 9. Likely spend in the first year ----------
const FIX_COST = { tyres:280, chain:170, brakes:80, forks:180, corrosion:100, steering:150, wheels:80, lights:20, mirrors:30, oil:80, exhaust:0, frame:0, plate:15, other:50 };
const knownWork = (l, review) => { // [label, £] for things we already know need doing
  const out = [], seen = new Set();
  if (review && !(l.mot && motMismatch(l, l.mot))) for (const f of review.fixList) { const k = f.cat.key; if (seen.has(k)) continue; seen.add(k); const c = FIX_COST[k] ?? 50; if (c) out.push([`${f.cat.label} (from the MOT)`, c]); }
  for (const f of l.flags || []) if (f.cost && f.lvl !== 'info') out.push([f.t.split(':')[0], f.cost]);
  if (l.viewing) for (const b of viewingResult(l.viewing).bad) if (b.cost && !(b.cat && seen.has(b.cat))) out.push([`${b.label} (your viewing)`, b.cost]);
  return out;
};
export function firstYearCost(l, review, req = {}){
  const lines = [], fit = fitScore(l, req);
  if (l.price) lines.push(['Bike', l.price]);
  if (l.delivery) lines.push(['Delivery', l.delivery]);
  for (const x of fit.modParts) lines.push([x.what[0].toUpperCase() + x.what.slice(1), x.cost]);
  lines.push(...knownWork(l, review));
  if ((review?.stats?.motDaysLeft ?? l.motAd?.days ?? 999) < 60 || l.motAd?.none) lines.push(['MOT test', 30]);
  const cc = fit.model?.cc; if (cc) lines.push(['Road tax (about)', cc > 600 ? 121 : cc > 400 ? 87 : 57]);
  if (l.quote) lines.push(['Insurance (your quote)', Math.round(l.quote)]);
  lines.push(['Security (disc lock, chain, cover)', 150]);
  return { lines, total: lines.reduce((a, [, v]) => a + v, 0), complete: !!(l.price && l.quote && review) };
}

// ---------- 10. What to offer: the usual price, less what is wrong with this one ----------
export function offerGuide(l, review, comps){
  const v = valueOf(l, comps, review); if (!v || !l.price || stopFlag(l)) return null;
  const lines = [[v.src === 'market' ? `Usually asked${v.priv ? ' by private sellers' : ''} (${v.text})` : 'Rough guide price', v.mid]]; let fair = v.mid;
  const less = (label, n) => { n = near(n, 5); if (n) { lines.push([label, -n]); fair -= n; } };
  if (l.writeOff) less(`${writeOffLabel(l.writeOff)}: worth about ${Math.round((1 - v.cut) * 100)}% less`, v.mid * (1 - v.cut));
  const miles = l.mileage ?? review?.stats?.lastMiles;
  if (v.mcut < 1) less(`${fmtMiles(miles)}: worth about ${Math.round((1 - v.mcut) * 100)}% less`, fair * (1 - v.mcut));
  for (const [t, c] of knownWork(l, review)) less(t, c);
  if (l.motAd?.none && !review) less('No MOT (test, plus whatever it fails on)', 130);
  const max = Math.min(l.price, near(Math.max(100, Math.min(l.price, fair)), 25)), open = near(max * (l.price <= fair ? .93 : .88), 25);
  return { lines, fair: near(fair, 5), max, open, src: v.src, over: l.price > fair ? near(l.price - fair, 5) : 0,
    note: l.price <= v.fair * (1 + CHEAP) ? 'It is priced far below the usual, so find out why before you talk money.' : l.price <= fair ? 'It is already priced fairly, so don’t lose a good one over £50.' : `At £${l.price.toLocaleString('en-GB')} it is about £${near(l.price - fair, 5).toLocaleString('en-GB')} more than it looks worth.` };
}

// ---------- 11. Viewing checklist ----------
// bad = what a "no" costs you: pts off the deal score, and £ off your offer
export const VIEW_ITEMS = [
  { k:'v5', g:'Paperwork', label:'V5C logbook is there, with a DVL watermark', tip:'The seller’s name and address should be on it. gov.uk says serial numbers BG8229501–BG9999030 and BI2305501–BI2800000 may be stolen.', pts:30, stop:true },
  { k:'vin', g:'Paperwork', label:'Frame (VIN) and engine numbers match the V5C', tip:'Usually stamped on the headstock. Walk away if they look ground down or the rivets look disturbed.', pts:30, stop:true },
  { k:'service', g:'Paperwork', label:'Service history or receipts match what they told you', pts:5, cost:150 },
  { k:'keys', g:'Paperwork', label:'Both keys are there', pts:3, cost:120 },
  { k:'cold', g:'Start it', label:'Engine is cold when you arrive, and it starts first time', tip:'Ask them not to warm it up. Feel the engine casing before it starts.', pts:12 },
  { k:'noise', g:'Start it', label:'No rattles, knocks or blue smoke as it warms up', pts:15 },
  { k:'charge', g:'Start it', label:'Battery charges: about 14V with the engine revved', tip:'Take a cheap multimeter. Below about 13.5V at 4,000rpm points to a stator or regulator fault.', pts:8, cost:200 },
  { k:'abs', g:'Start it', label:'ABS light comes on with the ignition and goes out once you ride off', pts:12, cost:200 },
  { k:'lights', g:'Start it', label:'All lights, indicators, horn and switches work', pts:4, cost:40, cat:'lights' },
  { k:'forks', g:'Around the bike', label:'Fork legs are dry and smooth', tip:'Bounce the front, then look for an oily ring or pitting.', pts:8, cost:180, cat:'forks' },
  { k:'head', g:'Around the bike', label:'Steering turns smoothly, no notch or knock', tip:'Hold the front brake and rock it: a knock means worn head bearings.', pts:6, cost:150, cat:'steering' },
  { k:'brakes', g:'Around the bike', label:'Brake discs and pads have life left', pts:5, cost:120, cat:'brakes' },
  { k:'tyres', g:'Around the bike', label:'Tyres have tread and are under six years old', tip:'The last four digits of the DOT code are the week and year: 2319 is June 2019.', pts:6, cost:280, cat:'tyres' },
  { k:'chain', g:'Around the bike', label:'Chain runs evenly and sprocket teeth aren’t hooked', pts:5, cost:170, cat:'chain' },
  { k:'leaks', g:'Around the bike', label:'No oil or coolant leaks underneath', pts:8, cost:150, cat:'oil' },
  { k:'crash', g:'Around the bike', label:'No crash signs: levers, bar ends, engine cases, lock stops', pts:12 },
  { k:'fit', g:'You on it', label:'Comfortable for ten minutes: back, wrists and knees', tip:'Sit on it with your feet up, not just at a standstill.', pts:10 },
  { k:'ride', g:'You on it', label:'Pulls straight, all gears engage, brakes feel firm', tip:'You need your own insurance to test ride. Expect to leave the money or your keys with the seller.', pts:12 },
];
export function viewingResult(v = {}){
  const bad = VIEW_ITEMS.filter(i => v[i.k] === 'bad'), good = VIEW_ITEMS.filter(i => v[i.k] === 'ok');
  return { bad, good, done: bad.length + good.length, of: VIEW_ITEMS.length, pts: bad.reduce((a, i) => a + i.pts, 0), stop: bad.some(i => i.stop), cost: bad.reduce((a, i) => a + (i.cost || 0), 0) };
}

// ---------- 12. The same bike on several sites ----------
export function sameBike(a, b){
  if (a.id === b.id) return true;
  if (a.reg && b.reg && !/photo/.test((a.regSource || '') + (b.regSource || ''))) return a.reg === b.reg;
  if (a.reg && b.reg && a.reg === b.reg) return true;
  if (!a.modelKey || a.modelKey !== b.modelKey || !a.price || a.price !== b.price || !a.year || a.year !== b.year) return false;
  if (a.reg && b.reg) return false;
  if (a.distance != null && b.distance != null && Math.abs(a.distance - b.distance) > 15) return false;
  if (a.mileage && b.mileage && Math.abs(a.mileage - b.mileage) > Math.max(300, a.mileage * .05)) return false;
  return a.source !== b.source || (a.mileage && a.mileage === b.mileage);
}
// Keep the advert that tells us most, and fill its gaps from the others
export function mergeDuplicates(items){
  const rank = l => (l.reg ? 3 : 0) + (l.mileage ? 2 : 0) + (hasAbs(l.abs) ? 2 : 0) + Math.min(2, String(l.desc || '').length / 400) + (l.images?.length > 1 ? 1 : 0) + (l.source === 'ebay' ? 1 : 0);
  const out = [];
  for (const it of [...items].sort((a, b) => rank(b) - rank(a))) {
    const hit = out.find(o => sameBike(o, it));
    if (!hit) { out.push({ ...it, alsoOn: undefined }); continue; }
    (hit.alsoOn ||= []).push({ source: it.sourceName || it.source, url: it.url });
    for (const k of ['reg', 'mileage', 'writeOff', 'history', 'motAd', 'keepers', 'mot']) if (hit[k] == null && it[k] != null) { hit[k] = it[k]; if (k === 'reg') { hit.regSource = it.regSource; hit.regAge = it.regAge; hit.regNote = it.regNote; } if (k === 'mileage') hit.mileageFrom = it.mileageFrom; }
    if (!hasAbs(hit.abs) && (hasAbs(it.abs) || it.abs === 'no') && hit.abs !== 'no') { hit.abs = it.abs; hit.absWhy = it.absWhy; }
    if (!(hit.images?.length)) { hit.images = it.images; hit.image = it.image; }
    for (const f of it.flags || []) if (!hit.flags?.some(x => x.k === f.k)) (hit.flags ||= []).push(f);
    for (const e of it.extras || []) if (!hit.extras?.some(x => x.key === e.key)) (hit.extras ||= []).push(e);
  }
  return out;
}

// ---------- 13. Seller replies: pull facts out of what the seller wrote, flag risks, re-judge the bike ----------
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

export function analyseReply(text, l = {}){
  const t = tidyText(text).replace(/\s+/g,' ').trim();
  const lo = t.toLowerCase();
  const facts = {}, good = [], warn = [], red = [];
  const has = re => re.test(t);
  // --- availability
  if (has(/\b(?:sold|sale agreed|gone now|no longer (?:available|for sale)|been sold|has gone|deposit taken|it'?s gone)\b/i) && !has(/\bnot sold\b|\bstill (?:available|for sale)\b/i)) facts.sold = true;
  if (has(/\bstill (?:available|for sale|got it)\b|\byes,? (?:it'?s )?(?:still )?available\b/i)) facts.available = true;
  // --- reg
  const reg = findRegs(t)[0]; if (reg) { facts.reg = reg; good.push(`Gave the reg (${reg}), so check the MOT history`); }
  // --- ABS
  const abs = readAbs(t);
  if (abs === 'no') { facts.abs = 'no'; red.push('No ABS, and it’s your must-have'); }
  else if (abs === 'yes') { facts.abs = 'yes'; good.push('Confirmed ABS'); }
  // --- mileage
  const mmVal = readMileage('', t)?.miles ?? null;
  if (mmVal) { const n = mmVal; facts.mileage = n;
    if (l.mileage && Math.abs(n - l.mileage) > Math.max(1500, l.mileage*0.1)) red.push(`Mileage doesn't match the advert (advert ${l.mileage.toLocaleString('en-GB')}, reply ${n.toLocaleString('en-GB')})`); }
  // --- write-off
  const cat = writeOffFrom(t);
  if (cat) { facts.writeOff = cat; (/[SCABX]/.test(cat) ? red : warn).push(`${writeOffLabel(cat)}${cat === 'X' ? '' : ' write-off'}. The price should reflect it, and some insurers won’t cover it`); }
  else if (has(/\b(?:not|never|no)\b[^.]{0,25}\b(?:cat|write[- ]?off|written off|insurance claim)|\bclear hpi\b|hpi (?:is )?clear/i)) good.push('Says it has never been written off / HPI clear');
  // --- damage
  if (has(/\b(?:never|not been|no)\b[^.]{0,20}\b(?:dropped|crashed|damage|accident|down)\b/i)) good.push('Says it has never been dropped or crashed');
  else if (has(/\b(?:drop|dropped|crashed|crash|accident|tipped over|fell over|went down|low[- ]?side|slid|damage[d]?|bent|cracked|knocked over)\b/i)) warn.push('Mentions a drop, crash or damage. Ask exactly what was damaged and what was replaced');
  if (has(/\bscratch|\bscuff|\bmarks?\b|\bchips?\b|\bcosmetic/i) && !has(/\bno (?:scratches|scuffs|marks)\b/i)) warn.push('Cosmetic marks mentioned, which is fine if the price allows for them');
  // --- service / MOT / consumables
  if (has(/full service history|\bfsh\b|service book|stamped|all (?:the )?receipts|dealer serviced|main dealer/i)) { facts.history = true; good.push('Service history with paperwork'); }
  else if (has(/\b(?:no|not much|don'?t have|lost the|without)\b[^.]{0,20}\b(?:history|receipts|service book|paperwork)\b/i)) warn.push('Little or no service history, so budget for a full service (£150–£250)');
  else if (has(/\bserviced|\bnew oil|oil (?:and filter )?change/i)) good.push('Recently serviced (ask for the receipt)');
  if (has(/\bvalve(?:s| clearances?)\b[^.]{0,30}\b(?:done|checked|adjusted|shimmed)\b/i)) good.push('Valve clearances done');
  const motM = t.match(/(\d{1,2})\s*months?\s*(?:mot|left|of mot)|mot\D{0,15}(?:till|until|to|expires?|runs? out)\s*([a-z]{3,9}(?:\s*\d{2,4})?)/i);
  const mot = readMot(t);
  if (mot?.until && !mot.none) { facts.motAd = mot; good.push(`MOT until ${fmtD(mot.until)}`); } else if (motM) good.push(`MOT: ${motM[0].trim()}`);
  if (has(/\b(?:no|without|expired|out of)\s*(?:an\s*)?mot\b|\bmot (?:has )?(?:expired|ran out|run out)/i)) warn.push('No current MOT, so allow for a test and whatever it fails on');
  if (has(/\bnew (?:front |rear )?tyres?\b|tyres? (?:are|were) (?:new|fitted|replaced)|fresh tyres/i)) { good.push('New tyres'); facts.extras = [...(facts.extras||[]), 'tyres']; }
  if (has(/\btyres?\b[^.]{0,30}\b(?:need|due|old|worn|cracking|perished)/i)) warn.push('Tyres need replacing soon (£250–£320 a pair)');
  if (has(/\bnew chain|chain (?:and|&) sprockets? (?:done|replaced|new)|new sprockets/i)) good.push('Chain and sprockets done');
  if (has(/\bchain\b[^.]{0,30}\b(?:need|due|worn|stretched|tight spot)/i)) warn.push('Chain and sprockets due (£120–£220)');
  // --- faults
  if (has(/\b(?:no|never any|zero)\b[^.]{0,15}\b(?:issues|problems|faults|warning lights|leaks)\b|runs? (?:perfect(?:ly)?|great|well|lovely|fine)|starts? (?:first time|every time|on the button)|faultless/i)) good.push('Says it runs well with no faults');
  if (has(/\b(?:warning light|engine light|eml|abs light (?:on|stays|comes)|fi light|leak(?:s|ing)?|misfire|rough idle|won'?t start|hard to start|smok|knock|rattle|clunk|slips|overheat)/i) && !has(/\bno (?:warning light|leaks?)/i)) red.push('Mentions a fault (warning light, leak, starting or engine noise). Get it diagnosed or walk away');
  // --- paperwork, ownership, finance
  if (has(/\b(?:no|lost|without|don'?t have|waiting for|applied for)\b[^.]{0,15}\b(?:v5c?|log ?book)\b|\bnew v5\b.*\b(?:on its way|applied)/i)) red.push('No V5C in hand. Don’t pay until you’ve seen it and it matches the seller and the bike');
  else if (has(/\bv5c?\b|\blog ?book\b|in my name|registered keeper/i)) good.push('V5C/logbook confirmed');
  if (has(/\b(?:only|just)\s*(?:bought|had)\b[^.]{0,25}\b(?:weeks?|month|recently)|\bbought it (?:recently|last month|a few weeks)/i)) warn.push('Seller has only owned it a short time. Ask why it’s being sold so soon: some traders pose as private sellers');
  if (has(/\boutstanding finance|still on finance|finance (?:on it|left|to clear|outstanding)/i)) red.push('Outstanding finance: the lender owns it until it’s settled');
  else if (has(/\bno (?:outstanding )?finance\b|finance (?:free|clear|paid off)/i)) good.push('No outstanding finance');
  const keys = t.match(/\b(one|1|two|2|both)\s*keys?\b|\b(?:only|just)\s*(?:the\s*)?one\s*key\b/i);
  if (keys) { if (/one|1|only/i.test(keys[0])) warn.push('Only one key: a spare costs £100–£200'); else good.push('Two keys'); }
  // --- price
  const priceM = t.match(/(?:take|accept|do it for|lowest(?: i['’]?(?:d|ll) go)?(?: is)?|let it go for|come down to|knock (?:it )?(?:down )?to)\s*£?\s*(\d{1,2},\d{3}|\d(?:\.\d{1,2})?\s?k\b|\d{3,5})(?!\s*(?:miles|mi\b))/i);
  if (priceM) { const p = /k$/i.test(priceM[1]) ? Math.round(parseFloat(priceM[1]) * 1000) : +priceM[1].replace(',', ''); if (p >= 300 && (!l.price || p < l.price)) { facts.price = p; good.push(`Would take £${p.toLocaleString('en-GB')}${l.price ? ` (£${(l.price - p).toLocaleString('en-GB')} off)` : ''}`); } }
  else if (has(/\bno offers\b|\bprice is firm\b|\bfirm price\b|\bnot negotiable\b|\bno silly offers\b/i)) warn.push('Price is firm');
  else if (has(/\bopen to (?:sensible )?offers\b|\bono\b|\bnegotiable\b|\bcan do a deal\b/i)) good.push('Open to offers');
  // --- scam / pressure signals
  if (has(/\bdeposit\b[^.]{0,30}\b(?:hold|secure|reserve)|\bsend (?:a )?deposit|\bpay(?:ment)? (?:up ?front|before (?:viewing|collection))/i)) red.push('Wants a deposit before you’ve seen the bike: a classic scam sign');
  if (has(/\bcourier\b|\bshipping\b|\bdelivery (?:company|agent|service)\b|\bpaypal\b[^.]{0,20}\bfriends|\bgift card|\bcrypto|\bwestern union|\bbank transfer only\b/i)) red.push('Courier or unusual payment method. Only pay when you’re with the bike and the V5C');
  if (has(/\b(?:abroad|overseas|working away|offshore|deployed|military|army|in storage)\b/i)) red.push('Seller says they’re away and can’t meet: a very common scam story');
  if (has(/\bmeet (?:you )?(?:half ?way|somewhere|at a|in a car park)|\bbring it to you\b|\bcan'?t view (?:at|from) (?:home|my address)/i)) warn.push('Wants to meet away from their home. Insist on seeing it where the V5C is registered');
  if (has(/\bcash only\b/i)) warn.push('Cash only. That’s fine, but get a written receipt with both names, the reg and the VIN');
  if (has(/\b(?:other|lots of|loads of|someone)\b[^.]{0,20}\b(?:interest|viewing|coming|people)\b|\bfirst to see\b|\bfirst come\b/i)) warn.push('Pressure to be quick. Don’t skip the checks because of it');
  if (has(/\bsold as seen\b/i) && l.seller==='dealer') warn.push('“Sold as seen” from a dealer. That doesn’t remove your Consumer Rights Act protection');
  if (has(/\b(?:spares|repair|project|non[- ]?runner)\b/i)) red.push('Described as spares/repair or a project');
  // --- unanswered questions
  const asked = (l.askedTopics && l.askedTopics.length) ? l.askedTopics : ['reg','abs','damage','writeoff','service','mot','faults','v5'];
  let unanswered = Q_TOPICS.filter(q => asked.includes(q.key) && !q.re.test(t) && !(q.key==='reg' && (facts.reg||l.reg)) && !(q.key==='abs' && l.abs==='yes') && !(q.key==='mileage' && l.mileage));
  if (facts.sold) unanswered.length = 0;
  if (unanswered.length >= 4 && t.length > 20) warn.push(`Didn’t answer ${unanswered.length} of your questions`);
  // --- verdict
  const scoreAdj = Math.max(-40, Math.min(12, good.length*2 - warn.length*4 - red.length*14));
  const verdict = facts.sold ? 'sold' : red.length ? 'walk' : (warn.length >= 3 || unanswered.length >= 4) ? 'caution' : 'good';
  const verdictText = { sold:'Sold / no longer available', walk:'Walk away unless the red flags are cleared up', caution:'Go with caution and get answers first', good:'Still looks a good buy' }[verdict];
  const followUp = verdict==='sold' ? '' : unanswered.length || red.length || warn.length
    ? `Thanks for getting back to me. ${unanswered.length?'A couple more questions:\n' + unanswered.map((q,i)=>`${i+1}. ${q.q}`).join('\n'):''}${red.some(x=>/deposit|courier|they’re away/i.test(x))?'\n\nI’d like to see the bike in person at the address on the V5C before paying anything. Is that OK?':''}\n\nThanks`
    : `Thanks, that all sounds good. When could I come and see it? I’d like to see it started from cold, and check the V5C and the frame number.`;
  return { facts, good, warn, red, unanswered: unanswered.map(q=>q.q), verdict, verdictText, scoreAdj, followUp: followUp.trim() };
}
