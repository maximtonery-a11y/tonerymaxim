import test from 'node:test';
import assert from 'node:assert/strict';
import {selectKeywords} from './search-catalog-plan.mjs';

const term = 'toner hp cf283a';
const specific = 'toner hp cf283a hatona';
const hp = {id:'37609', brand:'HP', kind:'toner', color:'Čierna', isSet:false, refurbished:false, terms:['hp cf283a', term]};
const other = {...hp, id:'43534', refurbished:true, terms:[term, specific]};
test('route to a reviewed alternative without losing refurbished coverage', () => {
  const result = selectKeywords([hp, other]);
  assert.equal(result.get(term), hp);
  assert.equal(result.get(specific), other);
  assert.equal(selectKeywords([hp, other], [specific]).get(term), other);
  assert.equal(selectKeywords([hp, other], ['toner hp-cf283a']).has(term), false);
  assert.equal(selectKeywords([other]).get(term), other);
  assert.equal(selectKeywords([hp, other, {...hp,id:'duplicate',terms:['other code',term]}]).get(term), other);
});
test('distinguish sets by count and never target the bare ink series', () => {
  const base = 'sada canon pgi 570xl cli 571xl';
  const sets = [5,6].map(n => ({id:String(n),brand:'Canon',kind:'ink',isSet:true,refurbished:false,
    url:'https://www.tonerymaxim.sk/produkt/test-'+n+'-ks',color:n===5?'BK+CMYK':'BK+CMYK+GY',terms:[base, base+' '+n]}));
  const result = selectKeywords(sets);
  assert.equal(result.has(base), false);
  for (const p of sets) assert.equal(result.get('sada náplní canon pgi 570xl cli 571xl '+p.id+' ks'),p);
  assert.ok([...result.keys()].every(t=>t.includes('sada')));
});
test('choose the unique part over an ambiguous family and protect external keywords', () => {
  const a = {...hp,id:'37618',terms:['čierny toner hp 410a','toner hp 410a','toner hp cf410a']};
  const b = {...hp,id:'37619',color:'Azúrová',terms:['azúrový toner hp 410a','toner hp 410a','toner hp cf411a']};
  const result = selectKeywords([a,b],['toner hp cf411a']);
  assert.equal(result.has('toner hp 410a'),false);
  assert.equal(result.get('toner hp cf410a'),a);
  assert.equal(result.has('toner hp cf411a'),false);
  assert.equal(result.get('hp cf411a'),b);
});

import {groupName, keywordRoute, sameProductAd, searchAd} from './search-catalog-plan.mjs';

test('preserves the reviewed Epson 26XL ad and its verified product destination', () => {
  const product = {
    id: '53008', brand: 'Epson', kind: 'ink', color: 'CMYK', isSet: true, refurbished: false,
    url: 'https://www.tonerymaxim.sk/produkt/epson-26xl-5-farebna-kompatibilna-sada-atramentovych-naplni-5-ks',
  };
  const group = groupName(product);
  const {ad} = searchAd(product, group);
  const {headlines, descriptions} = ad.responsiveSearchAd;
  assert.deepEqual(ad.finalUrls, [product.url]);
  assert.equal(headlines.length, 15);
  assert.deepEqual(headlines.filter(item => item.pinnedField === 'HEADLINE_1').map(item => item.text), [
    'Sada náplní Epson 26XL', 'Epson 26XL – sada 5 náplní', '5 náplní pre Epson 26XL',
  ]);
  assert.equal(descriptions.length, 4);
  assert.deepEqual(descriptions[0], {
    text: 'Kompatibilná sada Epson 26XL obsahuje päť náplní s čipom.', pinnedField: 'DESCRIPTION_1',
  });
  assert.equal(sameProductAd({...ad, finalUrls: [product.url + '-ina']}, ad), false);
  assert.notEqual(groupName({...product, url: product.url + '-ina'}), group);
});
for (const [id, code, short, slug, model, pages, plus] of [
  ['37617','CF226A','26A','cf226a','M402dn','3 100',false],
  ['37717','W1350A','135A','w1350a-135a','M207dw','1 100',true],
  ['39951','W1420A','142A','w1420a-no-142a','M110w','950',true],
]) {
  test('stage ' + code + ' without dropping existing exact searches during review', () => {
    const term = 'hp ' + (plus ? short : code).toLowerCase();
    const p = {...hp, id, terms:[term], url:'https://www.tonerymaxim.sk/produkt/hp-'+slug+'-kompatibilny-toner'};
    const name = groupName(p);
    const original = 'SK | Katalóg | HP | Kompatibilné tonery';
    assert.ok(name.includes(code));
    for (const change of [{color:'Azúrová'}, {refurbished:true}, {isSet:true}, {url:p.url+'-x'}]) {
      assert.notEqual(groupName({...p,...change}),name);
    }
    const selected = selectKeywords([p]);
    const fresh = [...selected.keys()].filter(k=>k!==term);
    assert.equal(fresh.length,2);
    assert.equal(selectKeywords([p],fresh).size,1);
    const owned = [{adGroup:{name:original}, adGroupCriterion:{keyword:{text:term}}}];
    const {ad} = searchAd(p,name);
    assert.deepEqual(ad.finalUrls,[p.url]);
    const {headlines,descriptions} = ad.responsiveSearchAd;
    assert.equal(headlines[0].pinnedField,'HEADLINE_1');
    assert.ok(headlines[0].text.toLowerCase().includes(term));
    assert.ok(descriptions[0].text.includes(code) && descriptions[0].text.includes(pages));
    assert.ok(descriptions[1].text.includes(model));
    assert.equal(descriptions[0].text.includes('HP+'),plus);
    if (plus) assert.equal(descriptions[0].pinnedField,'DESCRIPTION_1');
    const before = keywordRoute(selected,owned,[]);
    assert.equal(before(term,p),original);
    for (const t of fresh) assert.equal(before(t,p),name);
    const approved = {ad,status:'ENABLED',primaryStatus:'ELIGIBLE',policySummary:{approvalStatus:'APPROVED'}};
    const route = delta => keywordRoute(selected,owned,[{adGroup:{name},adGroupAd:{...approved,...delta}}])(term,p);
    assert.equal(route({}),name);
    assert.equal(route({primaryStatus:'PENDING'}),original);
    assert.equal(route({policySummary:{approvalStatus:'DISAPPROVED'}}),original);
    assert.equal(route({ad:{...ad, finalUrls:[p.url+'-x']}}),original);
    assert.equal(route({ad:{...ad,responsiveSearchAd:{headlines,descriptions:[]}}}),original);
    assert.equal(keywordRoute(selected,[],[])(term,p),name);
  });
}

const inks = ['Čierna','Azúrová','Purpurová','Žltá'].map((color,i) => {
  const part = 'c490' + (i+6) + 'ae';
  return {id:String(36724+i),color,brand:'HP',isSet:false,kind:'ink',refurbished:false,
    url:'https://www.tonerymaxim.sk/produkt/hp-'+part+'-no-940xl-kompatibilna-atramentova-napln',
    terms:['hp 940xl',color.toLowerCase()+' náplň hp 940xl','hp '+part,'náplň hp '+part]};
});
const bundle = {id:'52639',brand:'HP',isSet:true,kind:'ink',color:'CMYK',refurbished:false,
  terms:['sada hp 940xl','cmyk sada hp 940xl'],url:'https://www.tonerymaxim.sk/produkt/hp-940xl-cmyk-kompatibilna-sada-atramentovych-naplni'};
function checkReviewedInkSet(product, series) {
  const ad = searchAd(product, groupName(product)).ad;
  const { headlines, descriptions } = ad.responsiveSearchAd;
  assert.equal(headlines.length, 15);
  assert.equal(descriptions.length, 4);
  const pinned = headlines.filter(part => part.pinnedField === 'HEADLINE_1');
  assert.equal(pinned.length, 2);
  assert.ok(pinned.every(part => part.text.toLowerCase().includes(series)));
  assert.ok(descriptions.every(part => !part.pinnedField));
  assert.deepEqual(ad.finalUrls, [product.url]);
}

test('940XL routes codes, colours, sets and the family to distinct destinations', () => {
  const premium = {...bundle,id:'52706',refurbished:true,terms:[...bundle.terms,'renovovaná sada hp 940xl cmyk'],
    url:'https://www.tonerymaxim.sk/produkt/hp-940xl-cmyk-renovovana-sada-atramentovych-naplni-premium'};
  checkReviewedInkSet(bundle, '940xl');
  const products = [...inks,bundle,premium];
  const selection = selectKeywords(products);
  assert.equal(selection.get('sada hp 940xl'),bundle);
  assert.equal(selection.get('renovovaná sada hp 940xl cmyk'),premium);
  assert.equal(selection.get('hp 940xl multipack'),bundle);
  assert.equal(selection.get('hp 940xl').url,'https://www.tonerymaxim.sk/produkty?s=940XL&type=compatible');
  for (const [i,p] of inks.entries()) {
    assert.equal(selection.get('c490'+(6+i)+'ae'),p);
    assert.equal(selection.get('hp 940xl '+p.color.toLowerCase()),p);
    const ad = searchAd(p,groupName(p)).ad;
    assert.deepEqual(ad.finalUrls,[p.url]);
    assert.ok(ad.responsiveSearchAd.headlines[0].text.includes(p.color.toLowerCase()));
  }
  assert.equal(selectKeywords(products,['hp 940xl','c4906ae']).has('hp 940xl'),false);
  assert.equal(selectKeywords(products,['c4906ae']).has('c4906ae'),false);
  assert.equal(selectKeywords(products.slice(1)).has('hp 940xl'),false);
  assert.equal(selectKeywords([inks[0]]).has('hp 940xl'),false);
  const depleted = selectKeywords([{...inks[0],terms:['hp 940xl','čierna náplň hp 940xl','náplň hp 940xl']}]);
  assert.ok(!depleted.has('hp 940xl') && !depleted.has('náplň hp 940xl'));
  const mismatch = [{...inks[0],color:'Žltá'},...products.slice(1)];
  assert.equal(selectKeywords(mismatch).has('c4906ae'),false);
  assert.equal(selectKeywords(mismatch).has('hp 940xl'),false);
});
test('924e uses a pinned HP+ warning and does not displace a pending ink keyword', () => {
  const term = 'čierna náplň hp 924e';
  const p = {...inks[0],id:'51536',terms:[term,'hp 4k0v0ne'],
    url:'https://www.tonerymaxim.sk/produkt/kompatibilna-kazeta-pre-hp-924e-4k0v0ne-black-nefunkcne-v-programe-hp-1000-stran'};
  const selected = selectKeywords([p]);
  const name = groupName(p);
  const old = 'SK | Katalóg | HP | Kompatibilné atramentové náplne';
  const owned = [{adGroup:{name:old},adGroupCriterion:{keyword:{text:term}}}];
  const {ad} = searchAd(p,name);
  assert.equal(selected.get('4k0v0ne'),p);
  const first = ad.responsiveSearchAd.descriptions[0];
  assert.equal(first.pinnedField,'DESCRIPTION_1');
  assert.match(first.text,/Nefunguje v HP\+/);
  const before = keywordRoute(selected,owned,[]);
  assert.equal(before(term,p),old);
  assert.equal(before('4k0v0ne',p),name);
  const approved = {ad,status:'ENABLED',primaryStatus:'ELIGIBLE',policySummary:{approvalStatus:'APPROVED'}};
  assert.equal(keywordRoute(selected,owned,[{adGroup:{name},adGroupAd:approved}])(term,p),name);
});
test('364XL and T1285 multipacks keep the previously assigned set keywords while pending', () => {
  for (const [id,brand,series] of [['36740','HP','364xl'],['36582','Epson','t1285']]) {
    const base = brand.toLowerCase()+' '+series;
    const p = {...bundle,id,brand,terms:['sada '+base],
      url:'https://www.tonerymaxim.sk/produkt/'+base.replace(' ','-')+'-multipack-kompatibilne-atramentove-naplne'};
    const selection = selectKeywords([p]);
    const old = 'SK | Katalóg | '+brand+' | Kompatibilné sady – atramentové náplne';
    const route = keywordRoute(selection,[{adGroup:{name:old},adGroupCriterion:{keyword:{text:p.terms[0]}}}],[]);
    assert.equal(route(p.terms[0],p),old);
    assert.equal(selection.get(base+' multipack'),p);
    assert.equal(selection.has(base),brand==='Epson');
    checkReviewedInkSet(p, series);
    assert.equal(searchAd(p,groupName(p)).ad.finalUrls[0],p.url);
  }
});

const cfA = {...hp, id:'37635', reviewedYield:'1 600', reviewedModels:['M102a','M102w','M130fw'],
  terms:['hp cf217a','čierny toner hp cf217a','toner hp cf217a'],
  url:'https://www.tonerymaxim.sk/produkt/hp-cf217a-17a-kompatibilny-toner'};
const cfXXL = {...cfA, id:'37650', reviewedYield:'5 000', terms:['hp cf217xxl','toner hp cf217xxl'],
  url:'https://www.tonerymaxim.sk/produkt/hp-cf217xxl-kompatibilny-toner'};

test('CF217 capacity, common models and safe migration of existing exact terms', () => {
  const pair = [cfA,cfXXL];
  const selection = selectKeywords(pair, ['toner hp-m102a']);
  assert.ok(!selection.has('toner hp m102a'));
  assert.ok(!selection.has('toner hp m130nw'));
  assert.equal(selection.get('hp 17a'), cfA);
  assert.equal(selection.get('cf217xxl'), cfXXL);
  const own = 'SK | Katalóg | HP | Kompatibilné tonery';
  for (const p of pair) {
    const term = p.terms[0];
    const group = groupName(p);
    const ad = searchAd(p, group).ad;
    assert.equal(ad.finalUrls[0],p.url);
    assert.ok(ad.responsiveSearchAd.descriptions[0].text.includes(p.reviewedYield));
    const owned = [{adGroup:{name:own},adGroupCriterion:{keyword:{text:term}}}];
    assert.equal(keywordRoute(selection,owned,[])(term,p),own);
    const ads = [{adGroup:{name:group},adGroupAd:{ad,status:'ENABLED',primaryStatus:'ELIGIBLE',policySummary:{approvalStatus:'APPROVED'}}}];
    assert.equal(keywordRoute(selection,owned,ads)(term,p),group);
  }
  const pick = selection.get('toner hp m130fw');
  assert.equal(pick.url,'https://www.tonerymaxim.sk/produkty?s=CF217&type=compatible');
  assert.ok(searchAd(pick,groupName(pick)).ad.responsiveSearchAd.headlines[0].text.includes('M130fw'));
  for (const change of [{reviewedYield:''}, {url:cfXXL.url+'-x'}, {refurbished:true}, {color:'Žltá'}, {terms:['hp cf217a']}]) {
    assert.ok(!selectKeywords([cfA,{...cfXXL,...change}]).has('hp cf217'));
  }
  assert.ok(!selectKeywords([cfA]).has('toner hp m102w'));
  assert.ok(!selectKeywords([cfA,{...cfXXL,reviewedModels:['M102a','M102w']}]).has('toner hp m130fw'));
});

test('DR-2300 goes to a single compatible drum, never a toner or a set', () => {
  const drum = {...hp,kind:'drum',brand:'Brother',id:'37507',terms:['optický valec brother dr 2300'],
    url:'https://www.tonerymaxim.sk/produkt/brother-dr-2300-cierny-kompatibilny-opticky-valec'};
  const selection = selectKeywords([drum],['brother dr-2300']);
  assert.equal(selection.get('dr2300'),drum);
  assert.ok(!selection.has('brother dr 2300'));
  assert.ok([...selection.keys()].every(q=>!q.includes('toner')));
  const ad = searchAd(drum,groupName(drum)).ad;
  assert.equal(ad.finalUrls[0],drum.url);
  assert.equal(ad.responsiveSearchAd.headlines.length, 15);
  assert.ok(ad.responsiveSearchAd.headlines[0].text.includes('valec DR-2300'));
  assert.ok(ad.responsiveSearchAd.descriptions[0].text.includes('Toner sa predáva samostatne'));
  for (const change of [{isSet:true},{refurbished:true},{id:'37508'},{url:drum.url+'-x'}]) {
    assert.ok(!selectKeywords([{...drum,...change}]).has('dr2300'));
  }
});

test('CF217 comparison keeps the printer in headline one and both capacities available', () => {
  const models = ['M102a', 'M102w', 'M130a', 'M130fn', 'M130nw'];
  const pair = [cfA, cfXXL].map(p => ({...p, reviewedModels:models}));
  const selection = selectKeywords(pair);
  for (const model of [...models, '']) {
    const pick = selection.get(model ? 'toner hp ' + model.toLowerCase() : 'hp cf217');
    const ad = searchAd(pick, groupName(pick)).ad;
    assert.deepEqual(ad.finalUrls, ['https://www.tonerymaxim.sk/produkty?s=CF217&type=compatible']);
    const {headlines, descriptions} = ad.responsiveSearchAd;
    assert.equal(headlines.length, 15);
    const first = headlines.filter(h => h.pinnedField === 'HEADLINE_1');
    assert.equal(first.length, 2);
    assert.ok(first.every(h => h.text.includes(model || 'CF217')));
    assert.equal(new Set(headlines.map(h => h.text)).size, 15);
    assert.ok(headlines.every(h => h.text.length <= 30));
    assert.ok(descriptions.every(d => d.text.length <= 90));
    assert.equal(descriptions.length, 4);
    assert.ok(descriptions.every(d => !d.pinnedField));
    const text = descriptions.map(d => d.text).join(' ');
    assert.match(text, /CF217A.*1 600/);
    assert.match(text, /CF217XXL.*5 000/);
  }
});

test('Canon and Brother ink bundles keep the set filter and product headlines', () => {
  for (const brand of ['Canon', 'Brother']) {
    const product = {...bundle, brand, id: 'standard', terms: []};
    const ad = searchAd(product, groupName(product)).ad;
    const url = new URL(ad.finalUrls[0]);
    assert.equal(url.searchParams.get('s'), 'sada');
    assert.equal(url.searchParams.get('brand'), brand);
    const {headlines, descriptions} = ad.responsiveSearchAd;
    assert.equal(headlines.length, 15);
    const first = headlines.filter(part => part.pinnedField === 'HEADLINE_1');
    assert.equal(first.length, 2);
    assert.ok(first.every(part => part.text.includes(brand) && /sady/i.test(part.text)));
    assert.equal(descriptions[0].pinnedField, 'DESCRIPTION_1');
    assert.match(descriptions[0].text, /kompatibilnú sadu/);
  }
});

test('924e bundle keeps the HP+ restriction visible with every headline', () => {
  const product = {...bundle, id: '52783', terms: ['sada hp 924e'],
    url: 'https://www.tonerymaxim.sk/produkt/hp-924e-cmyk-kompatibilna-sada-atramentovych-naplni-nefunguje-v-hp'};
  const ad = searchAd(product, groupName(product)).ad;
  const {headlines, descriptions} = ad.responsiveSearchAd;
  assert.deepEqual(ad.finalUrls, [product.url]);
  assert.equal(headlines.length, 15);
  assert.equal(headlines.filter(part => part.pinnedField === 'HEADLINE_1').length, 3);
  assert.equal(descriptions[0].pinnedField, 'DESCRIPTION_1');
  assert.match(descriptions[0].text, /Nefunguje v HP\+/);
  assert.ok(headlines.slice(0, 3).every(part => part.text.includes('HP 924e')));
});

test('Kyocera, Canon and Lexmark set ads preserve the offer type and filter out single cartridges', () => {
  for (const [brand, kind, refurbished] of [
    ['Kyocera', 'toner', true],
    ['Kyocera', 'toner', false],
    ['Lexmark', 'ink', false],
    ['Canon', 'ink', false],
  ]) {
    const product = {...bundle, id: 'standard', brand, kind, refurbished, terms: []};
    const ad = searchAd(product, groupName(product)).ad;
    const url = new URL(ad.finalUrls[0]);
    assert.equal(url.searchParams.get('brand'), brand);
    assert.equal(url.searchParams.get('category'), kind === 'ink' ? 'atramentove-naplne' : 'tonery');
    assert.equal(url.searchParams.get('type'), refurbished ? 'renovated' : 'compatible');
    assert.equal(url.searchParams.get('s'), 'sada');
    const {headlines, descriptions} = ad.responsiveSearchAd;
    const first = headlines.filter(part => part.pinnedField === 'HEADLINE_1');
    assert.equal(first.length, 2);
    assert.ok(first.every(part => part.text.includes(brand) && /sad[ay]/i.test(part.text)));
    assert.equal(new Set(headlines.map(h => h.text)).size, 15);
    assert.ok(headlines.every(part => part.text.length <= 30));
    assert.equal(descriptions.length, 4);
    assert.ok(descriptions.every(part => part.text.length <= 90));
    assert.equal(descriptions[0].pinnedField, 'DESCRIPTION_1');
    assert.match(descriptions[0].text, refurbished ? /renovovan/i : /kompatibiln/i);
    if (brand === 'Kyocera') {
      const codes = refurbished ? ['TK-5220', 'TK-5230', 'TK-5240', 'TK-590'] : ['TK-5230', 'TK-5430', 'TK-5270', 'TK-5280'];
      for (const code of codes) assert.ok(headlines.some(h => h.text.includes(code)), code);
    }
    if (brand === 'Canon') {
      assert.ok(headlines.some(h => h.text.includes('GI-41')));
      assert.ok(descriptions.some(d => d.text.includes('PGI-1500XL')));
    }
    if (brand === 'Lexmark') assert.ok(first.every(part => part.text.includes('100XL')));
  }
});

test('Single refurbished toners keep their brand, category and product headlines without a set filter', () => {
  for (const brand of ['Kyocera', 'Lexmark', 'Konica Minolta', 'Canon', 'OKI']) {
    const product = {...hp, id: 'standard', brand, refurbished: true, terms: []};
    const ad = searchAd(product, groupName(product)).ad;
    const url = new URL(ad.finalUrls[0]);
    assert.equal(url.searchParams.get('brand'), brand);
    assert.equal(url.searchParams.get('type'), 'renovated');
    assert.equal(url.searchParams.get('category'), 'tonery');
    assert.equal(url.searchParams.has('s'), false);
    const {headlines, descriptions} = ad.responsiveSearchAd;
    assert.equal(new Set(headlines.map(h => h.text)).size, 15);
    const first = headlines.filter(h => h.pinnedField === 'HEADLINE_1');
    if (brand === 'Lexmark') {
      for (const code of ['60F2H00', '50F2U00', '51B2000', 'X203A11G']) {
        assert.ok(headlines.some(h => h.text.includes(code)), code);
      }
    }
    assert.equal(first.length, 2);
    assert.ok(first.every(h => h.text.includes(brand) && /toner/i.test(h.text)));
    assert.equal(descriptions.length, 4);
    assert.equal(descriptions[0].pinnedField, 'DESCRIPTION_1');
    assert.match(descriptions[0].text, /renovovan/i);
  }
});

test('HP Laser MFP 135a is a printer for W1106A, distinct from the 135A cartridge', () => {
  const model = 'hp laser mfp 135a toner';
  const toner = {...hp, id:'37662', terms:['hp 106a'],
    url:'https://www.tonerymaxim.sk/produkt/hp-w1106a-106a-kompatibilny-toner'};
  const otherToner = {...hp, id:'37717', terms:['hp 135a'],
    url:'https://www.tonerymaxim.sk/produkt/hp-w1350a-135a-kompatibilny-toner'};
  const selection = selectKeywords([otherToner, toner]);
  assert.equal(selection.get(model), toner);
  assert.equal(selection.get('hp 135a'), otherToner);
  assert.ok(!selectKeywords([toner], ['HP Laser MFP-135a toner']).has(model));
  for (const change of [{refurbished:true}, {isSet:true}, {url:otherToner.url}, {brand:'Canon'}]) {
    assert.ok(!selectKeywords([{...toner, ...change}]).has(model));
  }
  for (const product of [toner, otherToner]) {
    const ad = searchAd(product, groupName(product)).ad;
    assert.deepEqual(ad.finalUrls, [product.url]);
    const {headlines, descriptions} = ad.responsiveSearchAd;
    assert.equal(headlines.length, 15);
    assert.equal(headlines.filter(h => h.pinnedField === 'HEADLINE_1').length, 1);
    assert.equal(descriptions[0].pinnedField, 'DESCRIPTION_1');
    assert.equal(descriptions.some(d => d.text.includes('MFP 135a')), product === toner);
    assert.equal(descriptions[0].text.includes('HP+'), product === otherToner);
  }
});
