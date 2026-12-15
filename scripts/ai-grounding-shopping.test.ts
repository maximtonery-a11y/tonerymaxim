import './ai-grounding-public-pages-loader.mjs';
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import vm from 'node:vm';
import {compareQuantities,priceRows} from '../src/lib/ai-grounding/chat-prices.ts';
import {readAiJson,aiRequestErrorMessage} from '../src/lib/ai-http-response.ts';
import {conversationArchive} from '../src/lib/ai-conversation-context.ts';

const dir=await mkdtemp(join(tmpdir(),'tm-shopping-'));
Object.assign(process.env,{TM_PERSISTENT_DATA_DIR:dir,TM_CACHE_DIR:dir,TM_DISABLE_BACKGROUND_WORKERS:'1',
  TM_DISABLE_INDEXNOW:'1',OPENAI_API_KEY:'synthetic-local-only-shopping',OPENAI_ASSISTANT_ENABLED:'1'});
for(const key of ['OPENAI_PRIMARY_ENABLED','OPENAI_NATURAL_CHAT_ENABLED','OPENAI_WEB_GROUNDING_ENABLED'])delete process.env[key];
const make=(id:number,code:string,type:string,label:string,price:number,pages:number,printer='Brother HL-L2352DW')=>({
  id,sku:'TEST-'+id,name:'Brother '+code+' čierny '+label,slug:'brother-'+id,price,capacity:pages+' strán',
  stock_status:'instock',stock_quantity:40,product_type_key:type,compatible_printers:[printer]
});
const products=[make(1,'TN-2411','renovated','renovovaný toner',32.60,1200),
  make(2,'TN-2421','compatible','kompatibilný toner',12.39,3000),
  make(3,'TN-2421','renovated','renovovaný toner',41.27,3000),
  make(4,'DR-2401','compatible','optický valec',9.50,12000),
  make(5,'TN-2420','compatible','kompatibilný toner',11,3000,'Brother HL-L2350DW')];
function install(rows:typeof products){
  (globalThis as any).__TM_PRODUCTS_FILE_CACHE__={ok:true,version:4,generated_at:new Date().toISOString(),total:rows.length,products:rows};
}
install(products);
const {POST}=await import('../src/pages/api/ai-tomas.ts');
const original=globalThis.fetch;
const requests:any[]=[];
let reply:(req:any)=>Response;
globalThis.fetch=async(url,opt)=>{
  assert.equal(String(url),'https://api.openai.com/v1/responses');
  const req=JSON.parse(String(opt?.body));
  requests.push(req);
  return reply(req);
};
after(async()=>{globalThis.fetch=original;await rm(dir,{recursive:true,force:true,maxRetries:3});});
const respond=(links:number[]=[],answer='Porovnanie.')=>Response.json({status:'completed',output_text:JSON.stringify({answer,links,offerHuman:false})});
const call=(name:string,args:unknown)=>Response.json({status:'completed',output:[{type:'function_call',name,call_id:'test-'+requests.length,arguments:JSON.stringify(args)}]});
const context=(r:any)=>JSON.parse(r.input.at(-1).content[0].text);
const result=(r:any)=>JSON.parse(r.input.at(-1).output);
async function ask(message:string,state:any={},page='/'){
  requests.length=0;
  const r=await POST({request:new Request('http://localhost/api/ai-tomas',{method:'POST',body:JSON.stringify({message,state,page})})} as any);
  assert.equal(r.status,200);
  const d=await r.json();
  assert.equal(d.conversation.modelStatus,'ok');
  assert.equal(d.action,null);
  assert.deepEqual(d.state.cart,[]);
  assert.equal(d.state.selectedProductId,null);
  return d;
}
test('a follow-up with the unbranded printer model resolves both families before the model replies',async()=>{
  reply=()=>respond();
  await ask('HL L2352DW. Aký je rozdiel medzi tonerom a valcom a čo stojí lacnejší toner?',{history:[
    {role:'user',content:'Mám Brother.'},{role:'assistant',content:'Aký model?'}]});
  const rows=context(requests[0]).offers;
  assert.equal(rows.length,3);
  assert.equal(rows[0].price,'12,39 €');
  assert.equal(rows[0].eurPer1000Pages,4.13);
  assert.equal(rows[1].eurPer1000Pages,27.17);
  assert.ok(rows.every((r:any)=>r.matchedPrinter==='HL L2352DW'));
});
test('multi-code tool search retains the second family, drum and exact assignments, independent of order',async()=>{
  for(const query of ['Brother HL-L2352DW TN-2411 TN-2421 DR-2401 kompatibilný','DR‑2401 TN2421 TN2411 TN-2420 HL L2352DW']){
    reply=req=>requests.length===1?call('find_products',{query}):respond(result(req).offers.map((o:any)=>o.source));
    const d=await ask('Ako mám porovnať ponuku?');
    assert.deepEqual(d.commerce.products.map((p:any)=>p.id).sort(),[1,2,3,4]);
    assert.equal(new Set(d.advisor.sources.map((s:any)=>s.url)).size,4);
  }
});
test('multiple products from the last reply survive reload by ID and refresh from the current snapshot',async()=>{
  reply=req=>respond(context(req).offers.filter((o:any)=>o.name.includes('TN-2411')||o.type==='compatible').map((o:any)=>o.source));
  const first=await ask('Porovnajte TN-2411 a TN-2421.');
  const saved=JSON.parse(JSON.stringify(first.state));
  const shown=saved.conversationHistory.at(-1).shownProducts;
  assert.deepEqual(shown.slice().sort(),['1','2']);
  install(products.map(p=>p.id===1?{...p,price:31.99}:p));
  try{
    reply=req=>respond([context(req).offers.find((o:any)=>o.name.includes('TN-2411')).source]);
    const d=await ask('Porovnajte TN2421 s tým pôvodným renovovaným.',saved);
    const rows=context(requests[0]).offers;
    assert.equal(rows.find((o:any)=>o.name.includes('TN-2411')).price,'31,99 €');
    assert.equal(rows.find((o:any)=>o.name.includes('TN-2411')).previous,1);
    assert.equal(rows.find((o:any)=>o.name.includes('TN-2421')&&o.type==='renovated').previous,undefined);
    assert.equal(d.advisor.sources[0].url,'/produkt/brother-1');
    assert.equal(rows.filter((o:any)=>o.type==='compatible').length,1);
    assert.ok(!JSON.stringify(requests).includes('TEST-1'));
  }finally{install(products);}
});
test('archive accepts only bounded numeric product identities attached to assistant turns',()=>{
  const shownProducts=['1','http://example.org','BAD','5',-1,{},'0'];
  const turns=conversationArchive([{role:'user',content:'a',shownProducts},{role:'assistant',content:'b',shownProducts}]);
  assert.equal(turns[0].shownProducts,undefined);
  assert.deepEqual(turns[1].shownProducts,['1','5']);
});
test('read_product never implicitly links to the product inspected for incompatibility',async()=>{
  for(const keep of [true,false]){
    let good:number|undefined;
    reply=req=>{
      if(requests.length===1){
        const {offers}=context(req);
        good=offers.find((o:any)=>o.onPage).source;
        const checked=offers.find((o:any)=>o.name.includes('TN-2420'));
        return call('read_product',{index:checked.readIndex,operation:'printers',quantity:null});
      }
      return respond(keep?[good!]:[],'Túto alternatívu neodporúčam.');
    };
    const d=await ask('Pasuje aj TN-2420?',{},'/produkt/brother-2');
    assert.equal(d.conversation.naturalChat,'product');
    assert.deepEqual(d.advisor.sources.map((s:any)=>s.url),keep?['/produkt/brother-2']:[]);
    assert.equal(d.commerce,null);
    assert.equal(d.state.currentProductId,keep?'2':null);
    assert.notEqual(d.state.conversationHistory.at(-1).productReference,'SKU: TEST-5');
    assert.deepEqual(d.advisor.answer,['Túto alternatívu neodporúčam.']);
  }
});
test('a single read still returns all checkout totals for a mixed quantity question',async()=>{
  reply=req=>requests.length===1?call('read_product',{index:0,operation:'delivery',quantity:1}):respond();
  await ask('Koľko stojí jeden kus do DPD boxu vopred a koľko dva?',{},'/produkt/brother-2');
  const rows=result(requests[1]).offer.totalsSK;
  assert.deepEqual(rows.map((r:any)=>r.pickupOrBox.prepaid),[15.29,25.20,33.45,37.17]);
  assert.equal(rows[1].discountPercent,10);
  assert.equal(rows[1].goods,22.30);
  assert.equal(rows[3].courier.cod,38.37);
});
test('the model can compare nonstandard quantities after its own search without a cart operation',async()=>{
  reply=req=>{
    if(requests.length===1)return call('find_products',{query:'TN-2421'});
    if(requests.length===2)return call('compare_quantities',{source:result(req).offers[0].source,country:'SK',quantities:[1,2,4,7]});
    return respond([result(req).source]);
  };
  await ask('Porovnajte jeden, dva, štyri a sedem kusov.');
  assert.equal(requests.length,3);
  assert.ok(requests[1].tools.some((t:any)=>t.name==='compare_quantities'));
  assert.deepEqual(result(requests[2]).totals.map((r:any)=>r.pickupOrBox.prepaid),[15.29,25.20,37.17,65.05]);
});
test('only available public rows, allowed countries and valid quantities can be priced',()=>{
  const args={source:100,country:'SK',quantities:[2]};
  const p={priceEUR:18.33,type:'compatible',capacity:'950 strán'};
  assert.equal(priceRows(p,[2])[0].pickupOrBox?.cod,34.19);
  assert.equal(priceRows(p,[2],'CZ')[0].pickupOrBox,null);
  for(const bad of [{source:99},{source:101},{country:'ZZ'},{quantities:[]},{quantities:[1.5]},{quantities:[0]},{quantities:[100]},{quantities:Array(11).fill(2)},{sku:'other'},{price:1},{action:'buy'}])
    assert.equal(compareQuantities({...args,...bad},[p]),null);
});
test('widget renders paired bold markers but never interprets untrusted tags or links',async()=>{
  const source=await readFile(new URL('../src/scripts/ai-sales-assistant.js',import.meta.url),'utf8');
  const render=vm.runInNewContext(source.slice(source.indexOf('  function escapeHtml('),source.indexOf('  function addMessage('))+';textToHtml');
  assert.equal(render(['**12,39 €** za kus']),'<p><strong>12,39 €</strong> za kus</p>');
  const text=render(['**<img src=x>** & [test](javascript:void(0))','2 * 4','**nedokončené']);
  assert.doesNotMatch(text,/<img|<a /);
  assert.match(text,/&lt;img src=x&gt;/);
  assert.match(text,/2 \* 4/);
  assert.match(text,/\*\*nedokončené/);
});
test('HTTP cooldown uses the shop retry duration without reissuing a request',async()=>{
  for(const [retry,pattern] of [['75',/1 min 15 s/],['bad',/počkajte/],['0',/počkajte/]] as const){
    await assert.rejects(readAiJson(new Response('',{status:429,headers:{'Retry-After':retry}})),(e:unknown)=>pattern.test(aiRequestErrorMessage(e)));
  }
});
