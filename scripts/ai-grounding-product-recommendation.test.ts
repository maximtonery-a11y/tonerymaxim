import test from 'node:test';
import assert from 'node:assert/strict';
import { productFacts } from '../src/lib/ai-grounding/product-facts.ts';
import { verifiedRecommendation, recommendVerifiedProduct } from '../src/lib/ai-grounding/product-recommendation.ts';
const facts=productFacts([{sku:'001',name:'Fixture A',price:12.34,stock_status:'instock',type:'compatible',compatible_printers:['Fixture Printer']},{sku:'002',name:'Fixture B',price:25,stock_status:'instock',type:'original'}]);
const good={sku:'001',priceEUR:12.34,stockStatus:'instock'};
test('recommendation is limited to exact public claims',()=>{
 assert.equal(verifiedRecommendation(good,facts),'001');
 for(const bad of [{...good,sku:'unknown'},{...good,priceEUR:1},{...good,stockStatus:'outofstock'},{...good,text:'invented'},null])assert.equal(verifiedRecommendation(bad,facts),null);
});
test('recommendation provider is optional and rejects invented output',async()=>{
 const fetchBefore=globalThis.fetch;const key=process.env.OPENAI_API_KEY;const enabled=process.env.OPENAI_ASSISTANT_ENABLED;
 try{
  process.env.OPENAI_ASSISTANT_ENABLED='1';process.env.OPENAI_API_KEY='offline-recommendation-fixture-key';
  globalThis.fetch=async()=>Response.json({output_text:JSON.stringify(good)});
  assert.equal(await recommendVerifiedProduct(facts),'001');
  globalThis.fetch=async()=>Response.json({output_text:JSON.stringify({...good,priceEUR:0.01})});
  assert.equal(await recommendVerifiedProduct(facts),null);
  globalThis.fetch=async()=>{throw Error('offline')};
  assert.equal(await recommendVerifiedProduct(facts),null);
  process.env.OPENAI_ASSISTANT_ENABLED='0';
  assert.equal(await recommendVerifiedProduct(facts),null);
 }finally{globalThis.fetch=fetchBefore;if(key===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=key;if(enabled===undefined)delete process.env.OPENAI_ASSISTANT_ENABLED;else process.env.OPENAI_ASSISTANT_ENABLED=enabled;}
});
