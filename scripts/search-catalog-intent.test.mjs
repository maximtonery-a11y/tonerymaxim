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
