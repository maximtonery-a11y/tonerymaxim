import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyProductClaims } from '../src/lib/ai-grounding/verify-product-claims.ts';
import { productFacts } from '../src/lib/ai-grounding/product-facts.ts';
const facts=productFacts([{sku:'00123',name:'Test toner',price:12.34,type:'compatible',color:'black',capacity:'1000',stock_status:'outofstock',compatible_printers:['HP M110w']}]);
test('accept exact structured claims',()=>assert.equal(verifyProductClaims([{sku:'00123',priceEUR:12.34,stockStatus:'outofstock',type:'compatible',color:'black',capacity:'1000',printer:'HP M110w'}],facts),true));
for(const [name,claim] of Object.entries({unknown:{sku:'123'},price:{sku:'00123',priceEUR:10},stock:{sku:'00123',stockStatus:'instock'},type:{sku:'00123',type:'original'},color:{sku:'00123',color:'cyan'},capacity:{sku:'00123',capacity:'2000'},printer:{sku:'00123',printer:'HP M110we'},unexpected:{sku:'00123',url:'https://example.test'}})){
 test('reject '+name,()=>assert.equal(verifyProductClaims([claim],facts),false));
}
test('reject malformed and duplicate claims',()=>{for(const claims of [null,[],[null],[{sku:'00123'},{sku:'00123'}]])assert.equal(verifyProductClaims(claims,facts),false);});
