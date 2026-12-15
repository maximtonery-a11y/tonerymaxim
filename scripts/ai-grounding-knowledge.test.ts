import test from 'node:test';
import assert from 'node:assert/strict';
import { retrieveTomasKnowledge } from '../src/lib/ai-grounding/knowledge.ts';

test('Slovak inflections retrieve the same relevant knowledge',()=>{
 const pairs=[['reklamácia','reklamácii'],['toner','tonerov'],['tlačiareň','tlačiarní'],['doprava','dopravou'],['platba','platbou'],['objednávka','objednávku'],['bod','bodov'],['kazeta','kazetami'],['náplň','náplňou']];
 for(const [a,b] of pairs){
  const first=retrieveTomasKnowledge(a,4);
  assert.ok(first.length,a);
  assert.deepEqual(retrieveTomasKnowledge(b,4).map(x=>x.id),first.map(x=>x.id),b);
 }
});
test('public context retrieval is bounded and retains its source',()=>{
 const extra=[{id:'fixture',title:'ZQX77211',text:'ZQX77211 '+ 'x'.repeat(5000),url:'/fixture',kind:'page' as const}];
 const result=retrieveTomasKnowledge('ZQX77211',1,extra);
 assert.equal(result.length,1);
 assert.equal(result[0].id,'fixture');
 assert.equal(result[0].url,'/fixture');
 assert.equal(result[0].text.length,4000);
 assert.deepEqual(retrieveTomasKnowledge('ZQX77212',4,extra),[]);
 assert.deepEqual(retrieveTomasKnowledge('ZQX77211',0,extra),[]);
 assert.ok(retrieveTomasKnowledge('toner',999).length<=8);
});
test('empty and unrelated queries do not invent sources',()=>{
 for(const question of ['', 'ako sa na', 'zzzxxyyqq']) assert.deepEqual(retrieveTomasKnowledge(question),[]);
});
