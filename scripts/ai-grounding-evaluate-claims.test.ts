import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateProductClaims } from '../src/lib/ai-grounding/evaluate-product-claims.ts';
import { productFacts } from '../src/lib/ai-grounding/product-facts.ts';

test('structured provider response is independently checked, without live API calls', async()=>{
 const oldFetch=globalThis.fetch;
 const keys=['OPENAI_API_KEY','OPENAI_ASSISTANT_ENABLED','OPENAI_MODEL'] as const;
 const old=keys.map(k=>process.env[k]);
 const facts=productFacts([{sku:'00123',name:'Synthetic toner',price:12.34,stock_status:'outofstock',type:'compatible',compatible_printers:['HP M110w'],supplierCost:1,customerEmail:'private@example.test'}]);
 const correct={sku:'00123',priceEUR:12.34,stockStatus:'outofstock'};
 let calls=0;
 try{
  process.env.OPENAI_API_KEY='synthetic-test-key-not-real-0001';process.env.OPENAI_ASSISTANT_ENABLED='1';process.env.OPENAI_MODEL='test-model';
  for(const [claim,expected] of [[correct,'ok'],[{...correct,priceEUR:1},'rejected'],[{...correct,sku:'123'},'rejected'],[{...correct,stockStatus:'instock'},'rejected'],[{sku:'00123'},'rejected']] as const){
   globalThis.fetch=async(url,init)=>{calls++;assert.equal(String(url),'https://api.openai.com/v1/responses');const req=JSON.parse(String(init?.body));assert.equal(req.store,false);assert.equal(req.model,'test-model');assert.doesNotMatch(req.input,/supplierCost|private@example/);return Response.json({output_text:JSON.stringify({claims:[claim]})});};
   assert.equal(await evaluateProductClaims(facts),expected);
  }
  globalThis.fetch=async()=>Response.json({status:'incomplete',output:[]});
  assert.equal(await evaluateProductClaims(facts),'rejected');
  globalThis.fetch=async()=>{throw new Error('simulated outage');};
  assert.equal(await evaluateProductClaims(facts),'unavailable');
  process.env.OPENAI_ASSISTANT_ENABLED='0';globalThis.fetch=async()=>{calls++;throw new Error('unexpected');};
  assert.equal(await evaluateProductClaims(facts),'unavailable');assert.equal(calls,5);
 }finally{globalThis.fetch=oldFetch;keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];});}
});
