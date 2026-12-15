import './ai-grounding-public-pages-loader.mjs';
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compareCosts,validComparison} from '../src/lib/ai-grounding/compare-costs.ts';
import {chatReply} from '../src/lib/ai-grounding/natural-chat.ts';
const temp=await mkdtemp(join(tmpdir(),'tm-compare-'));
const original=globalThis.fetch;
Object.assign(process.env,{TM_PERSISTENT_DATA_DIR:temp,TM_CACHE_DIR:temp,TM_DISABLE_BACKGROUND_WORKERS:'1',
  TM_DISABLE_INDEXNOW:'1',OPENAI_ASSISTANT_ENABLED:'1',OPENAI_CONTEXT_ENABLED:'1',OPENAI_API_KEY:'synthetic-local-only-compare-test'});
const base={name:'Brother ABC CMYK kompatibilná sada tonerov',sku:'TEST-SET',slug:'test-set',price:80,capacity:'BK 5000 strán, C/M/Y 4000 strán',
  stock_status:'instock',stock_quantity:null,product_type_key:'compatible',compatible_printers:['Brother Model-100']};
const products=[base,{...base,sku:'TEST-OTHER',slug:'other',price:60,capacity:'2000 strán',compatible_printers:['Canon Model-200']},
  ...[{stock_status:'outofstock'},{stock_quantity:0},{price:0},{capacity:'50 ml'},{compatible_printers:[]},{name:'Sada CMYK valcov'},
    {name:'Samostatný toner čierny'},{product_type_key:'original'},{name:'CMYK sada tonerov bez čipu'}]
    .map((item,i)=>({...base,price:1,sku:'BAD'+i,compatible_printers:['Brand Model-'+i],...item}))].map((p,id)=>({...p,id:id+1}));
(globalThis as any).__TM_PRODUCTS_FILE_CACHE__={ok:true,version:4,generated_at:new Date().toISOString(),total:products.length,products};
const {browserFlow}=await import('./ai-tomas-browser-fixture.ts');
after(async()=>{globalThis.fetch=original;await rm(temp,{recursive:true,force:true,maxRetries:3});});
const args={material:'toner',format:'color',type:'compatible',brand:null} as const;
test('public comparison uses complete packs, lowest published yield and real printer assignments',async()=>{
  for(const opt of [{...args,price:1},{...args,brand:'http://wrong.test'},null,{...args,format:'drum'}])assert.equal(validComparison(opt),false);
  assert.ok(validComparison(args));
  const rows=await compareCosts(args);
  assert.deepEqual(rows.map(r=>r.product.sku),['TEST-SET','TEST-OTHER']);
  assert.equal(rows[0].cost.pages,4000);
  assert.equal(rows[0].cost.cents,2);
  assert.equal(rows[1].cost.cents,3);
  assert.equal((await compareCosts({...args,brand:'Canon'})).length,1);
});
const part=(text:string,source=-1)=>({source,evidence:'',text});
const respond=(...parts:any[])=>Response.json({status:'completed',output_text:JSON.stringify({
  answer:parts.map(p=>p.text).join('\n'),links:parts.map(p=>p.source).filter(s=>s>=0),offerHuman:false
})});
test('a shopper choosing a printer gets costed options without already owning a printer',async()=>{
  const flow=await browserFlow();
  const requests:any[]=[];
  globalThis.fetch=async(url,opt)=>{
    assert.equal(String(url),'https://api.openai.com/v1/responses');
    const req=JSON.parse(String(opt?.body));
    requests.push(req);
    if(requests.length===1)return respond(part('Čo a ako často tlačíte?'));
    if(requests.length===2)return respond(part('Na takýto objem má zmysel porovnať náklady na farebnú tlač.'));
    if(requests.length===3)return Response.json({status:'completed',output:[{type:'function_call',name:'compare_printing_costs',call_id:'abc',arguments:JSON.stringify(args)}]});
    const {offers}=JSON.parse(req.input.at(-1).output);
    return respond(part('Pre Vás by som porovnal dve možnosti.'),...offers.map((o:any)=>
      part('Pre '+o.printer+' stojí sada '+o.price+'. Pri výťažnosti '+o.yield+' vychádza toner na '+o.costPerPage+' za stranu.',o.source)));
  };
  await flow.ask('hladam tonery na laserovu tlačiareň kde vychádza najlacnejšia tlač');
  await flow.ask('tlačím farebne okolo 2000 strán mesačne');
  await flow.ask('ale ja hladam vhodnu tlačiareň, potrebujem aby si mi napisal konkretne lacne tonery, lacnu tlac');
  assert.equal(requests.length,4);
  assert.ok(requests[2].tools.some((t:any)=>t.name==='compare_printing_costs'));
  assert.match(JSON.stringify(requests[2].input),/2000 strán/);
  const items=JSON.parse(requests[3].input.at(-1).output).offers;
  assert.equal(items[0].costPerPage,'2,00 centa');
  assert.equal(items[0].printer,'Brother Model-100');
  assert.equal(requests[3].store,false);
  const text=flow.messages.at(-1)?.innerHTML;
  assert.match(text,/Brother Model-100/);
  assert.match(text,/Canon Model-200/);
  assert.match(text,/2,00 cent/);
  assert.match(text,/80,00 €/);
  assert.match(text,/OpenAI/);
  assert.doesNotMatch(text,/napíšte prosím presný model|\{\{offer/);
  assert.equal(flow.state.cart.length,0);
  assert.deepEqual(flow.errors,[]);
});
test('a page volume and a calculated cost are ordinary text and never a quote',()=>{
  for(const text of ['Polovica je 1 000 strán mesačne.','Výťažnosť je 4000 strán.','Za stranu dáte 1,20 centa.']){
    const d=chatReply(text,[]);
    assert.deepEqual(d?.answer,[text]);
    assert.deepEqual(d?.products,[]);
    assert.ok(d&&!('quote' in d));
  }
});
test('a continuation reaches the UI in one response, with no prose repair or sales script',async()=>{
  const flow=await browserFlow();
  let calls=0;
  globalThis.fetch=async()=>{calls++;return respond(part('Porovnajme cenu sady CMYK a výťažnosť jednotlivých farieb.'));};
  await flow.ask('Zatiaľ iba vyberám tlačiareň.');
  await flow.ask('ale ja hladam vhodnu tlačiareň, potrebujem aby si mi napisal konkretne lacne tonery, lacnu tlac');
  assert.equal(calls,2);
  const text=flow.messages.at(-1)?.innerHTML;
  assert.match(text,/Porovnajme cenu/);
  assert.match(text,/OpenAI/);
  assert.doesNotMatch(text,/Áno, tonery|presný model|nepodarilo overiť/);
  assert.equal(flow.state.cart.length,0);
});
