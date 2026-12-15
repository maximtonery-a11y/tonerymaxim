import './ai-grounding-public-pages-loader.mjs';
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifiedChat} from '../src/lib/ai-grounding/natural-chat.ts';

import {naturalEnabled} from '../src/lib/ai-grounding/chat-config.ts';

const flags=['OPENAI_NATURAL_CHAT_ENABLED','OPENAI_WEB_GROUNDING_ENABLED','OPENAI_PRIMARY_ENABLED'];
for(const key of [...flags,'OPENAI_MODEL'])delete process.env[key];
const temp=await mkdtemp(join(tmpdir(),'tm-chat-tools-'));
Object.assign(process.env,{TM_PERSISTENT_DATA_DIR:temp,TM_CACHE_DIR:temp,TM_DISABLE_BACKGROUND_WORKERS:'1',
  TM_DISABLE_INDEXNOW:'1',OPENAI_ASSISTANT_ENABLED:'1',OPENAI_CONTEXT_ENABLED:'1',
  OPENAI_API_KEY:'synthetic-local-only-tool-test'});
const catalog=[12.89,80.47].map((price,i)=>({
  id:i+1,sku:'TN2421-'+i,name:'Brother TN2421 '+(i?'originálny':'kompatibilný')+' toner',
  slug:'brother-tn2421-'+i,price,stock_status:'instock',stock_quantity:3,
  product_type_key:i?'original':'compatible',product_type_label:'Toner',compatible_printers:['Brother HL-L2352DW']
}));
(globalThis as any).__TM_PRODUCTS_FILE_CACHE__={ok:true,version:4,generated_at:new Date().toISOString(),total:2,products:catalog};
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
after(async()=>{globalThis.fetch=original;await rm(temp,{recursive:true,force:true,maxRetries:3});});
const prose=(text:string,source=-1,evidence='')=>Response.json({status:'completed',output_text:JSON.stringify({parts:[{source,evidence,text}]})});
const tool=(query:string,name='search_tonerymaxim')=>Response.json({status:'completed',output:[
  {type:'reasoning',summary:[],encrypted_content:'test-only'},
  {type:'function_call',name,call_id:'abc',arguments:JSON.stringify({query})}
]});
async function ask(message:string,state:any={}){
  requests.length=0;
  const r=await POST({request:new Request('http://localhost/api/ai-tomas',{method:'POST',body:JSON.stringify({message,state})})} as any);
  assert.equal(r.status,200);
  return r.json();
}

test('existing assistant configuration enables chat, honors explicit opt-outs and model overrides',async()=>{
  assert.equal(naturalEnabled(),true);
  for(const key of [...flags,'OPENAI_ASSISTANT_ENABLED','OPENAI_API_KEY']){
    const old=process.env[key];
    try{
      process.env[key]='0';
      assert.equal(naturalEnabled(),false,key);
    }finally{if(old===undefined)delete process.env[key];else process.env[key]=old;}
  }
  try{
    process.env.OPENAI_MODEL=' custom-test-model ';
    reply=()=>prose('Ako Vám môžem pomôcť?');
    const d=await ask('Ahoj');
    assert.equal(d.conversation.naturalChat,'answered');
    assert.equal(requests.length,1);
    assert.equal(requests[0].model,'custom-test-model');
  }finally{delete process.env.OPENAI_MODEL;}
});

test('unscripted chat works without a matching article and retains the actual dialogue',async()=>{
  const questions=['Ahoj','Tlačím doma len pár čiernobielych strán mesačne. Čo sa mi viac oplatí, laser alebo atrament a prečo?', 'A čo ak budem tlačiť hlavne farebné fotografie?'];
  let state:any={};
  for(const [i,q] of questions.entries()){
    const output='Samostatná formulácia '+String.fromCharCode(65+i)+'.';
    reply=()=>prose(output);
    const d=await ask(q,state);
    assert.equal(requests.length,1);
    assert.equal(requests[0].model,'gpt-6.2-sol');
    const input=JSON.parse(requests[0].input);
    assert.equal(input.question,q);
    assert.equal(input.history.length,i*2);
    if(i)assert.equal(input.history.at(-1).content,state.history.at(-1).content);
    else assert.deepEqual(input.references,[]);
    assert.deepEqual(d.advisor.answer,[output]);
    assert.deepEqual(d.advisor.sources,[]);
    assert.equal(d.conversation.modelStatus,'ok');
    assert.equal(d.conversation.engine,'model');
    assert.equal(d.action,null);
    state=d.state;
  }
});
test('model chooses its own search terms and cites the store result',async()=>{
  const evidence='Tlačidlom „Vypnúť strážcu“ ho môžete ukončiť aj skôr bez odstránenia tlačiarne.';
  reply=req=>{
    if(req.tool_choice==='auto')return tool('ako vypnúť strážcu výmeny tonera');
    const result=JSON.parse(req.input.at(-1).output);
    const ref=result.references.find((d:any)=>d.text.includes(evidence));
    return prose('Strážcu môžete vypnúť aj bez odstránenia tlačiarne.',ref.index,evidence);
  };
  const d=await ask('Ako je to s tým upozornením?');
  assert.equal(requests.length,2);
  assert.deepEqual(requests[0].tools.map((t:any)=>t.name),['search_tonerymaxim']);
  assert.ok(requests.every(r=>!r.store&&!r.parallel_tool_calls));
  assert.equal(requests[1].tool_choice,'none');
  assert.equal(requests[1].input.at(-1).call_id,'abc');
  assert.equal(requests[1].input.at(-1).type,'function_call_output');
  assert.equal(requests[1].input[1].type,'reasoning');
  assert.equal(d.conversation.naturalChat,'answered');
  assert.equal(d.advisor.sources[0].url,'/toner-bez-starosti');
  assert.equal(d.action,null);
  assert.doesNotMatch(JSON.stringify(d),/test-only|function_call/);
});
test('no external URLs, arbitrary actions, private lookups or recursive tool chains',async()=>{
  for(const [q,name,max] of [['https://example.org','search_tonerymaxim',1],['toner','update_cart',1],['user@example.org','search_tonerymaxim',1],['papier','search_tonerymaxim',2]] as const){
    reply=()=>tool(q,name);
    const d=await ask('Ako funguje strážca výmeny tonera?',{cart:[{id:8,quantity:1}]});
    assert.equal(requests.length,max);
    assert.equal(d.conversation.modelStatus,'invalid_response');
    assert.equal(d.conversation.naturalChat,'fallback');
    assert.equal(d.action,null);
    assert.equal(d.state.cart[0].quantity,1);
  }
});
test('model references a verified catalogue row without setting price, selection or quantity',async()=>{
  reply=()=>prose('Z ponuky by som Vám odporučil {{offer:0}}.',-2);
  const d=await ask('Máte TN-2421?');
  assert.equal(requests.length,1);
  const {offers}=JSON.parse(requests[0].input);
  assert.equal(offers.length,2);
  assert.ok(d.advisor.answer[0].includes(offers[0].name));
  assert.ok(d.advisor.answer[0].includes(offers[0].priceEUR.toFixed(2).replace('.',',')+' €'));
  assert.ok(d.advisor.sources[0].url.startsWith('/produkt/'));
  assert.equal(d.conversation.naturalChat,'answered');
  assert.equal(d.state.selectedProductId,null);
  assert.equal(d.action,null);
  assert.deepEqual(d.state.cart,[]);
  assert.equal(d.commerce.products.length,2);
  assert.equal(d.state.currentProductId,String(d.commerce.products[0].id));
  reply=()=>prose('Ďalšou možnosťou je {{offer:1}}.',-2);
  const other=await ask('Máte TN-2421?');
  assert.equal(other.state.currentProductId,String(other.commerce.products[1].id));
  assert.equal(other.state.selectedProductId,null);
  assert.deepEqual(other.state.cart,[]);
});
test('unsupported claims and incorrect product indexes cannot reach a customer',()=>{
  const offer={name:'Overená náplň',priceEUR:9.55,type:'compatible',color:'black',capacity:'',stockStatus:'instock',url:'/produkt/overena'};
  const check=(text:string,source:number)=>verifiedChat({parts:[{text,source,evidence:''}]},[],source===-2?[offer]:[]);
  for(const text of ['Kuriér je zdarma.','Doprava je vždy bezplatná.','Zrušil som objednávku.','Všetko máme skladom.','Pozrite https://example.sk','{{offer:0}}','Cena je 10 €','Pridal som to do košíka.'])assert.equal(check(text,-1),null,text);
  for(const text of ['{{offer:9}}','{{offer:0}} za 1 €','{{offer:0}} je skladom.','{{offer:0}} {{offer:3}}','{{offer:0}}<a>'])assert.equal(check(text,-2),null,text);
});
test('unavailable API is diagnosed without retries or leaking an error payload',async()=>{
  reply=()=>Response.json({error:{message:'do-not-display'}},{status:503});
  const d=await ask('Ako funguje strážca výmeny tonera?');
  assert.equal(requests.length,1);
  assert.equal(d.conversation.modelStatus,'provider_unavailable');
  assert.equal(d.conversation.engine,'rules');
  assert.equal(d.advisor.faq,'strazca-vymeny');
  assert.doesNotMatch(JSON.stringify(d),/do-not-display/);
});
