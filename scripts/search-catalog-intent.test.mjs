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

import {groupName, keywordRoute, searchAd} from './search-catalog-plan.mjs';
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
