import './ai-grounding-public-pages-loader.mjs';
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chatReply} from '../src/lib/ai-grounding/natural-chat.ts';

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
const canon=['069HBK','069HC','069BK'].map((code,i)=>({...catalog[0],id:501+i,sku:'TEST-CRG-'+code,
    name:'Canon CRG-'+code+(i===1?' azúrový':' čierny')+' kompatibilný toner',slug:'test-crg-'+code,compatible_printers:['Canon LBP673Cdw'],
    stock_status:i===1?'outofstock':'instock',stock_quantity:i===1?0:3}));
(globalThis as any).__TM_PRODUCTS_FILE_CACHE__={ok:true,version:4,generated_at:new Date().toISOString(),total:catalog.length+canon.length,products:[...catalog,...canon]};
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
function respond(answer:string,links:number[]=[],offerHuman=false){
  return Response.json({status:'completed',output:[{type:'message',role:'assistant',
    content:[{type:'output_text',text:JSON.stringify({answer,links,offerHuman})}]}]});
}
const prose=(text:string,source=-1)=>respond(text,source>=0?[source]:[]);
const tool=(query:string,name='search_tonerymaxim')=>Response.json({status:'completed',output:[
  {type:'reasoning',summary:[],encrypted_content:'test-only'},
  {type:'function_call',name,call_id:'abc',arguments:JSON.stringify({query})}
]});
function firstRequest(req:any){return req.input.at(-1)?.role==='user';}
function inputData(req:any){
  const i=req.input.findLastIndex((item:any)=>item.role==='user'&&Array.isArray(item.content));
  const [context,current]=req.input[i].content;
  return {...JSON.parse(context.text),question:current.text,history:req.input.slice(0,i)};
}
async function ask(message:string,state:any={},page='/'){
  requests.length=0;
  const r=await POST({request:new Request('http://localhost/api/ai-tomas',{method:'POST',body:JSON.stringify({message,state,page})})} as any);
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
    const input=inputData(requests[0]);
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
    if(firstRequest(req))return tool('ako vypnúť strážcu výmeny tonera');
    const result=JSON.parse(req.input.at(-1).output);
    const ref=result.references.find((d:any)=>d.text.includes(evidence));
    return prose('Strážcu môžete vypnúť aj bez odstránenia tlačiarne.',ref.index);
  };
  const d=await ask('Ako je to s tým upozornením?');
  assert.equal(requests.length,2);
  assert.deepEqual(requests[0].tools.map((t:any)=>t.name),['search_tonerymaxim','compare_printing_costs','find_products']);
  assert.ok(requests.every(r=>!r.store&&!r.parallel_tool_calls));
  assert.equal(requests[1].tool_choice,'auto');
  assert.equal(requests[1].input.at(-1).call_id,'abc');
  assert.equal(requests[1].input.at(-1).type,'function_call_output');
  assert.equal(requests[1].input[1].type,'reasoning');
  assert.equal(d.conversation.naturalChat,'answered');
  assert.equal(d.advisor.sources[0].url,'/toner-bez-starosti');
  assert.equal(d.action,null);
  assert.doesNotMatch(JSON.stringify(d),/test-only|function_call/);
});
test('no external URLs, arbitrary actions, private lookups or recursive tool chains',async()=>{
  for(const [q,name,max] of [['https://example.org','search_tonerymaxim',1],['toner','update_cart',1],['user@example.org','search_tonerymaxim',1],['papier','search_tonerymaxim',3]] as const){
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
  reply=req=>{
    const row=inputData(req).offers[0];
    return prose('Odporúčam '+row.name+' za '+row.price+'.',row.source);
  };
  const d=await ask('Máte TN-2421?');
  assert.equal(requests.length,1);
  const {offers}=inputData(requests[0]);
  assert.equal(offers.length,2);
  assert.ok(d.advisor.answer[0].includes(offers[0].name));
  assert.ok(d.advisor.answer[0].includes(offers[0].price));
  assert.ok(d.advisor.sources[0].url.startsWith('/produkt/'));
  assert.equal(d.conversation.naturalChat,'answered');
  assert.equal(d.state.selectedProductId,null);
  assert.equal(d.action,null);
  assert.deepEqual(d.state.cart,[]);
  assert.equal(d.commerce.products.length,1);
  assert.equal(d.state.currentProductId,String(d.commerce.products[0].id));
  reply=()=>prose('Ďalšou možnosťou je '+offers[1].name+' za '+offers[1].price+'.',offers[1].source);
  const other=await ask('Máte TN-2421?');
  assert.equal(other.state.currentProductId,String(other.commerce.products[0].id));
  assert.equal(other.commerce.products[0].name,offers[1].name);
  assert.equal(other.state.selectedProductId,null);
  assert.deepEqual(other.state.cart,[]);
});
test('bad optional metadata cannot censor the text or create a card, URL or action',async()=>{
  const text='Môžete mi povedať, koľko strán chcete tlačiť?';
  const invalid={answer:text,links:[999,-5,'https://example.org',{url:'javascript:alert(1)'}],
    action:'ADD_TO_CART',price:1,offerHuman:'true'};
  reply=()=>Response.json({status:'completed',output_text:JSON.stringify(invalid)});
  const d=await ask('Máte TN-2421?');
  assert.equal(requests.length,1);
  assert.deepEqual(d.advisor.answer,[text]);
  assert.deepEqual(d.advisor.sources,[]);
  assert.equal(d.advisor.offerHuman,false);
  assert.equal(d.commerce,null);
  assert.equal(d.action,null);
  assert.deepEqual(d.state.cart,[]);
  assert.equal(chatReply(JSON.stringify({action:'ADD_TO_CART'}),[]),null);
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

const productCall=(operation:string,quantity:number|null=null,index=0,extra={})=>Response.json({
  status:'completed',output:[{type:'function_call',name:'read_product',call_id:'abc',
    arguments:JSON.stringify({index,operation,quantity,...extra})}]
});
function remembered(){
  return {
    cart:[{id:8,quantity:1}],currentProductId:'1',selectedProductId:'1',lastProductQuery:'TN2421-0',
    history:[
      {role:'user',topic:'product',content:'Máte čierny kompatibilný toner Brother TN-2421?',productReference:'SKU: TN2421-0'},
      {role:'assistant',topic:'product',content:'Ponuka',productReference:'SKU: TN2421-0'},
      {role:'user',topic:'shipping',content:'Ako posielate balík?'},
      {role:'assistant',topic:'shipping',content:'Kuriérom.'}
    ]
  };
}

test('model can interrupt a product discussion, ask back and resume by a verified catalogue index',async()=>{
  reply=()=>prose('Akú tlačiareň používate na fotografie?');
  const a=await ask('A čo keby som fotky predsa len tlačil doma?',remembered());
  assert.equal(a.advisor.source,'openai-natural-chat');
  assert.match(a.advisor.answer[0],/fotografie/);
  assert.equal(a.action,null);
  reply=req=>firstRequest(req)?productCall('price',4):prose('Za 4 ks zaplatíte spolu 38,67 €.',-3);
  const b=await ask('Vráťme sa k tomu prvému. Na akú sumu sa dostanem pri štyroch kusoch?',a.state);
  assert.equal(requests.length,2);
  assert.ok(requests[0].tools.some((t:any)=>t.name==='read_product'));
  assert.doesNotMatch(JSON.stringify(requests[0].input),/SKU: TN2421-0/);
  assert.equal(b.quote?.quantity,4);
  assert.equal(b.quote?.goodsTotal,38.67);
  assert.equal(b.quote?.sku,'TN2421-0');
  assert.equal(b.state.selectedProductId,null);
  assert.equal(b.action,null);
  assert.equal(b.state.cart[0].quantity,1);
  reply=req=>firstRequest(req)?productCall('delivery'):prose('S kuriérom to vychádza na 38,67 €.',-3);
  const c=await ask('A s kuriérom?',b.state);
  assert.equal(c.quote?.quantity,4);
  assert.equal(c.quote?.options[0].total,38.67);
  assert.equal(c.action,null);
});

test('read-only product tools use current stock, discounts and printer assignments',async()=>{
  for(const [operation,pattern] of [['stock',/skladom/i],['printers',/HL-L2352DW/i],['discounts',/25 %/],['capacity',/výťažnosť/i]] as const){
    reply=req=>{
      if(firstRequest(req))return productCall(operation);
      const values=JSON.parse(req.input.at(-1).output).result;
      return prose(values.find((v:string)=>pattern.test(v)),-3);
    };
    const d=await ask('Priblížite mi ešte tento údaj?',remembered());
    assert.match(d.advisor.answer.join(' '),pattern);
    assert.equal(d.conversation.naturalChat,'product');
    assert.equal(d.action,null);
    assert.equal(d.state.cart[0].quantity,1);
    assert.equal(d.state.selectedProductId,null);
  }
});

test('model cannot supply SKU, invent amounts, select another index, or turn a lookup into a purchase',async()=>{
  for(const args of [productCall('price',4,0,{sku:'TN2421-1'}),productCall('price',4,8),
    productCall('price',0),productCall('add_to_cart',1),productCall('price',100),productCall('price',2.4)]){
    reply=()=>args;
    const d=await ask('Ako sa to počíta?',remembered());
    assert.equal(d.conversation.modelStatus,'invalid_response');
    assert.equal(d.quote,undefined);
    assert.equal(d.state.cart[0].quantity,1);
    assert.equal(d.action,null);
  }
  reply=req=>firstRequest(req)?productCall('price',9):prose('Na aký počet kusov mám cenu vypočítať?',-3);
  const d=await ask('A na akú sumu sa dostanem?',remembered());
  assert.equal(d.quote,null);
  assert.equal(d.action,null);
  assert.equal(d.state.cart.length,1);
});

test('the model can choose a price calculation across payment and discount phrasing',async()=>{
  reply=req=>firstRequest(req)?productCall('price',4):prose('Za 4 ks zaplatíte spolu 38,67 €.',-3);
  let state:any=remembered();
  for(const question of ['Koľko by ma vyšli štyri kusy toho kompatibilného tonera po množstevnej zľave?', 'Koľko teda zaplatím za 4 ks?']){
    const d=await ask(question,state);
    assert.equal(d.conversation.naturalChat,'product');
    assert.equal(d.quote?.sku,'TN2421-0');
    assert.equal(d.quote?.quantity,4);
    assert.equal(d.quote?.goodsTotal,38.67);
    assert.equal(d.action,null);
    assert.equal(d.state.cart[0].quantity,1);
    state=d.state;
  }
});

test('asking about a possible purchase does not start one, even with an item in context',async()=>{
  reply=()=>prose('Pre dlhé prestávky by som zvolil laser, pretože toner nevysychá.');
  for(const state of [{},remembered()]){
    const d=await ask('Na chate tlačím iba čiernobiele faktúry a cez leto dva mesiace nič. Mám si kúpiť laserovú alebo atramentovú tlačiareň? Poraďte mi jednou vetou.',state);
    assert.equal(d.advisor.source,'openai-natural-chat');
    assert.equal(d.action,null);
    assert.equal(d.state.cart.length,'cart' in state?1:0);
  }
});

const choosing='hladam tonery na laserovu tlačiareň kde vychádza najlacnejšia tlač';
const requestedInfo='Ak mi napíšete približný počet strán mesačne, či tlačíte čiernobielo alebo farebne a čo najčastejšie tlačíte, poradím vhodnejší typ tlačiarne.';
const monthly='tlačím farebne okolo 2000 strán mesačne';
test('the browser keeps a long adviser question and a print-volume reply after reloading the session',async()=>{
  const {browserFlow}=await import('./ai-tomas-browser-fixture.ts');
  const first=await browserFlow('/',{});
  const comparison='Pri rôznych tlačiarňach sa líšia aj prevádzkové náklady. '.repeat(8).trim();
  reply=()=>respond(comparison+'\n'+requestedInfo);
  await first.ask(choosing);
  assert.deepEqual(first.errors,[]);
  assert.ok(first.persisted());
  const second=await browserFlow('/',first.persisted());
  const answer='Pri objeme okolo 2 000 farebných strán mesačne by som pri laserovej tlačiarni porovnal cenu za stranu vrátane všetkých farieb aj valcov a zohľadnil výťažnosť.';
  reply=()=>prose(answer);
  await second.ask(monthly);
  assert.deepEqual(second.errors,[]);
  const request=requests.at(-1);
  assert.equal(request.text.format.name,'tomas_chat');
  const input=inputData(request);
  assert.equal(input.history[0].content,choosing);
  assert.ok(input.history.at(-1).content.endsWith(requestedInfo));
  assert.equal(input.question,monthly);
  assert.ok(second.messages.at(-1)?.innerHTML.includes(answer));
  assert.equal(second.state.cart.length,0);
  assert.equal(second.presentation.some(x=>x.kind==='products'),false);
  reply=()=>prose('Pri takom objeme by som porovnal náklady na farebné dokumenty.');
  await second.ask('Najmä grafy a ponuky pre klientov.');
  assert.equal(inputData(requests.at(-1)).history.at(-2).content,monthly);
  assert.deepEqual(second.errors,[]);
});

test('a short response to a follow-up is not a new product or purchase quantity',async()=>{
  const history=[{role:'user',content:choosing},{role:'assistant',content:'Porovnanie. '.repeat(160)+requestedInfo}];
  for(const text of ['2000','farebne okolo 2000','okolo 500 strán','farebne','približne 2 000 strán mesačne','tlačím 1500 strán','iba faktúry']){
    reply=()=>prose(text.endsWith('2000')?'Pri objeme 2000 strán by som zvážil farebný laser.':'V takom prípade by som zvážil farebný laser.');
    const d=await ask(text,{history});
    assert.equal(d.conversation.naturalChat,'answered',text);
    assert.ok(inputData(requests[0]).history.at(-1).content.endsWith(requestedInfo));
    assert.deepEqual(d.state.cart,[]);
    assert.equal(d.action,null);
  }
  reply=()=>prose('Pozrite si Brother TN2421 za 12,89 €.',100);
  const next=await ask('Máte TN-2421?',{history});
  assert.equal(next.commerce.products.length,1);
});
test('a volume in the conversation cannot become a price, cart item or quantity through model metadata',async()=>{
  const answer='Pri 2 000 stranách mesačne by som si porovnal náklady na jeden výtlačok.';
  reply=()=>Response.json({status:'completed',output_text:JSON.stringify({answer,price:2000,quantity:2000,links:[2000]})});
  const d=await ask(monthly);
  assert.deepEqual(d.advisor.answer,[answer]);
  assert.equal(d.quote,undefined);assert.equal(d.commerce,null);
  assert.deepEqual(d.state.cart,[]);assert.equal(d.action,null);
});

test('model can resolve the earlier of two items after a public search, without sending private data',async()=>{
  const state=remembered();
  state.history.unshift({role:'user',topic:'order',content:'moja objednávka TM123456',productReference:'SKU: PRIVATE'},{role:'assistant',topic:'order',content:'PRIVATE'});
  state.history.push({role:'user',topic:'product',content:'A originál?',productReference:'SKU: TN2421-1'},
    {role:'assistant',topic:'product',content:'Originál',productReference:'SKU: TN2421-1'});
  reply=req=>firstRequest(req)?tool('množstevné zľavy'):req.tool_choice==='none'?prose('Za 4 ks zaplatíte 38,67 €.',-3):productCall('price',4,1);
  const d=await ask('Ako by to dopadlo pri štyroch kusoch z prvej ponuky?',state);
  assert.equal(requests.length,3);
  assert.equal(d.advisor.answer[0],'Za 4 ks zaplatíte 38,67 €.');
  assert.doesNotMatch(JSON.stringify(requests),/PRIVATE|TM123456/);
  assert.equal(d.quote?.quantity,4);
  assert.equal(d.state.currentProductId,'1');
  assert.equal(d.state.selectedProductId,null);
  assert.equal(d.action,null);
});
test('a product detail is a public read target even without a previous item',async()=>{
  reply=req=>firstRequest(req)?productCall('stock'):prose('Toner je skladom.',-3);
  const d=await ask('Viete mi to ešte overiť?',{},'/produkt/brother-tn2421-0?extra=private-query');
  assert.doesNotMatch(JSON.stringify(requests),/private-query/);
  assert.equal(d.conversation.naturalChat,'product');
  assert.match(d.advisor.answer.join(' '),/skladom/i);
  assert.equal(d.state.selectedProductId,null);
  assert.equal(d.action,null);
});

test('OpenAI may ignore a product match, reuse customer values and continue an unrelated discussion',async()=>{
  for(const q of ['TN-2421 je len príklad. Ako mám porovnať dva rôzne spôsoby tlače?', 'Tak radšej 800, striedame sa v kancelárii.', 'Iba cez víkendy.']){
    reply=()=>prose('Zvážte aj to, ako dlho bude tlačiareň bez práce.');
    const d=await ask(q,remembered());
    assert.equal(d.conversation.naturalChat,'answered',q);
    assert.equal(d.commerce,null);
    assert.equal(d.action,null);
  }
});
test('the model can suggest its own public catalogue search without changing the cart',async()=>{
  const state={history:[{role:'user',content:'Používam TN-2421.'},{role:'assistant',content:'Chcete porovnať ponuku?'}]};
  reply=req=>firstRequest(req)?tool('TN-2421','find_products'):prose('Odporúčam Brother TN-2421 za 12,89 €.',100);
  const a=await ask('Áno, ukážte mi ju.',state);
  assert.equal(requests.length,2);
  assert.equal(a.commerce.products.length,1);
  assert.match(a.advisor.answer[0],/12,89 €/);
  const b=await ask('Ako si vybrať?');
  assert.equal(b.conversation.modelStatus,'ok');
  assert.equal(b.commerce.products.length,1);
  assert.equal(b.action,null);
  assert.deepEqual(b.state.cart,[]);
});
test('live chat retrieves an older quote and composes a response around server totals',async()=>{
  const state=remembered();
  const first={...state.history[0],productQuantity:4};
  const conversationHistory=[first,state.history[1],...Array.from({length:30},(_,i)=>state.history[2+i%2])];
  for(const [operation,question] of [['delivery','A spolu s dopravou?'],['price','Aká je cena za jeden kus?']]){
    reply=req=>firstRequest(req)?productCall(operation):respond('Vráťme sa k Vašej pôvodnej ponuke.\nZa 4 ks zaplatíte spolu 38,67 €.');
    const d=await ask(question,{...state,conversationHistory});
    assert.ok(inputData(requests[0]).history.length>20);
    assert.equal(requests.length,2);
    assert.equal(requests[1].tool_choice,'none');
    assert.equal(d.advisor.answer[0],'Vráťme sa k Vašej pôvodnej ponuke.');
    assert.equal(d.quote.sku,'TN2421-0');
    assert.equal(d.quote.quantity,4);
    assert.equal(d.quote.goodsTotal,38.67);
    assert.equal(d.action,null);
  }
});

const shipping=(data:any)=>data.references.find((r:any)=>r.title.includes('Expedícia a doručenie'));
test('delivery uses model wording, exact variant data and public shop facts',async()=>{
  const question='ako rychlo mi viete dodat tonery CRG069H?';
  const follow='Potrebujete konkrétnu farbu alebo celú sadu?';
  const timing='Ak je tovar skladom a objednáte do 15:00 v pracovný deň, zvyčajne ho odošleme ešte v ten deň. Doručenie potom bežne trvá 1–2 pracovné dni.';
  reply=req=>{
    const data=inputData(req);
    const ref=shipping(data);
    return respond([timing,'Z čierneho tonera CRG-069HBK máme skladom 3 ks.',
      'CRG-069HC je na objednávku, počítajte približne s 3–10 pracovnými dňami.',follow].join('\n'),
      [ref.index,data.offers[0].source,data.offers[1].source]);
  };
  const d=await ask(question);
  assert.equal(requests.length,1);
  const input=inputData(requests[0]);
  assert.equal(input.offers.length,2);
  assert.deepEqual(input.offers.map((o:any)=>o.availability).sort(),['Na objednávku · Predpokladané dodanie 3–10 pracovných dní','Skladom 3 ks']);
  const ref=shipping(input);
  assert.match(ref.text,/15:00/);
  assert.match(ref.text,/1–2 pracovných dní/);
  assert.equal(d.conversation.naturalChat,'answered');
  assert.equal(d.advisor.answer[0],timing);
  assert.ok(!ref.text.includes(timing));
  assert.equal(d.advisor.answer.at(-1),follow);
  assert.match(d.advisor.answer.join(' '),/069HBK .*skladom 3 ks/);
  assert.match(d.advisor.answer.join(' '),/069HC .*na objednávku/);
  assert.doesNotMatch(JSON.stringify(d),/069BK|\{\{stock|\{\{policy/);
  assert.ok(d.advisor.sources.some((s:any)=>s.url==='/doprava-a-platba'));
  assert.equal(d.action,null);assert.deepEqual(d.state.cart,[]);
});

test('the site retains control of inventory and prices, not the wording',async()=>{
  reply=()=>Response.json({status:'completed',output_text:JSON.stringify({
    answer:'Pri výbere si pozrite aj dostupnosť konkrétnej farby.',links:[100,101],
    offers:[{price:1,stockQuantity:999}],action:{kind:'ADD_TO_CART'}})});
  const d=await ask('Ako rýchlo mi viete dodať tonery CRG069H?');
  assert.equal(d.commerce.products[0].price,12.89);
  assert.equal(d.commerce.products[0].stock_quantity,3);
  assert.equal(d.commerce.products[1].stock_quantity,0);
  assert.equal(d.action,null);
  assert.deepEqual(d.state.cart,[]);
});
test('after a product read the model may combine real stock with the public delivery terms',async()=>{
  reply=req=>{
    if(firstRequest(req))return productCall('stock');
    const ref=shipping(inputData(req));
    return respond('Skladom máme 3 ks.\nPri objednaní do 15:00 v pracovný deň ho spravidla odošleme v ten istý deň.',[ref.index]);
  };
  const d=await ask('Kedy mi ho môžete dodať?',remembered());
  assert.equal(requests.length,2);
  assert.match(d.advisor.answer.join(' '),/Skladom máme 3 ks/);
  assert.match(d.advisor.answer.join(' '),/15:00/);
  assert.ok(d.advisor.sources.some((s:any)=>s.url==='/doprava-a-platba'));
  assert.equal(d.action,null);
});

test('no product-specific gate, even with no link ids, many paragraphs and a time span',async()=>{
  const text=['Tonery CRG064 aj CRG064H sa líšia výťažnosťou.',
    'Pokiaľ vám ide o náklady, porovnajme aj sadu CMYK.','Záleží aj na tom, či tlačíte všetkými farbami.',
    'Ak ide o skladový tovar, kuriér zvyčajne doručuje za jeden až dva pracovné dni.',
    'Čo konkrétne potrebujete?'];
  for(const q of ['HLADAM TONERY CRG064','ako rychlo mi viete dodat tonery CRG069H?','ako rychlo mi viete dodat tobery crg064?']){
    reply=()=>respond(text.join('\n\n'));
    const d=await ask(q);
    assert.deepEqual(d.advisor.answer,text);
    assert.equal(requests.length,1);
    assert.equal(d.conversation.naturalChat,'answered');
    assert.equal(d.action,null);assert.deepEqual(d.state.cart,[]);
    const schema=requests[0].text.format.schema;
    assert.deepEqual(schema.properties.answer,{type:'string'});
    assert.ok(!schema.properties.parts);
  }
});
test('independent tool calls keep previous outputs and end with free wording',async()=>{
  reply=req=>requests.length===1?tool('TN-2421','find_products'):
    requests.length===2?Response.json({status:'completed',output:[{type:'function_call',name:'search_tonerymaxim',call_id:'abc2',arguments:JSON.stringify({query:'expedícia kuriér'})}]}):
    respond('Mám pozrieť aj podmienky pre iný spôsob platby?',[100]);
  const d=await ask('A aké sú podmienky pri dobierke?');
  assert.equal(requests.length,3);
  assert.equal(requests[2].tool_choice,'none');
  assert.deepEqual(requests[2].input.filter((v:any)=>v.type==='function_call_output').map((v:any)=>v.call_id),['abc','abc2']);
  assert.ok(requests[2].input.some((v:any)=>v.output?.includes('12,89')));
  assert.equal(d.conversation.modelStatus,'ok');
  assert.equal(d.action,null);
});
test('a second catalogue search keeps earlier links bound to the correct items',async()=>{
  reply=req=>{
    if(requests.length===1)return tool('TN-2421','find_products');
    if(requests.length===2)return Response.json({status:'completed',output:[{type:'function_call',name:'find_products',call_id:'def',arguments:JSON.stringify({query:'CRG069H'})}]});
    const rows=req.input.filter((m:any)=>m.type==='function_call_output').map((m:any)=>JSON.parse(m.output).offers);
    return respond('Mám porovnať tieto možnosti?',[rows[0][0].source,rows[1][0].source]);
  };
  const d=await ask('Ako mám vybrať správny typ?');
  assert.match(d.advisor.sources[0].label,/Brother/);
  assert.match(d.advisor.sources[1].label,/Canon/);
  assert.deepEqual(d.commerce.products.map((p:any)=>p.url),d.advisor.sources.map((s:any)=>s.url));
  assert.equal(d.state.currentProductId,null);
  assert.equal(d.state.lastProductQuery,'TN-2421');
  assert.equal(d.action,null);
});
test('plain text in a Responses message is delivered even without metadata after product read',async()=>{
  const answer='Stačí Vám jeden kus z troch dostupných, či mám porovnať cenu pri viacerých?';
  reply=req=>firstRequest(req)?productCall('stock'):Response.json({status:'completed',output_text:answer});
  const d=await ask('Ako je na tom s dostupnosťou?',remembered());
  assert.equal(requests.length,2);
  assert.equal(requests[1].tool_choice,'none');
  assert.deepEqual(d.advisor.answer,[answer]);
  assert.equal(d.action,null);
});
function liveFormat(parts:{source:number[];text:string}[],offerHuman=false){
  return respond(parts.map(p=>p.text).join('\n'),parts.flatMap(p=>p.source).filter(i=>i>=0),offerHuman);
}
test('one model paragraph can combine dispatch, stock, family and a second product',async()=>{
  const text='Čierny CRG-069HBK máme skladom (3 kusy). Pri objednaní v pracovný deň do 15:00 ho spravidla odošleme ešte v ten deň a kuriér zvyčajne doručuje za 1–2 pracovné dni. Azúrový CRG-069HC je na objednávku s dodaním približne 3–10 pracovných dní.';
  const clarify='Ktorú farbu CRG069H potrebujete?';
  reply=req=>{
    const d=inputData(req);
    return liveFormat([{source:[d.offers[0].source,shipping(d).index,d.offers[1].source],text},{source:[],text:clarify}]);
  };
  const d=await ask('ako rychlo mi viete dodat tonery CRG069H?');
  assert.equal(requests.length,1);
  assert.equal(requests[0].text.format.schema.properties.links.type,'array');
  assert.equal(d.conversation.modelStatus,'ok');
  assert.deepEqual(d.advisor.answer,[text,clarify]);
  assert.equal(d.advisor.sources.length,3);
  assert.equal(d.action,null);
  assert.deepEqual(d.state.cart,[]);
});
test('stale or foreign links cannot override a current product URL',()=>{
  const item={name:'Canon CRG-069HC',priceEUR:2,stockStatus:'onbackorder',type:'compatible',color:'cyan',capacity:'',url:'/produkt/overeny'};
  const d=chatReply(JSON.stringify({answer:'Tu je toner.',links:[0,1,100,101,102,100]}),
    [{id:'x',title:'x',text:'',url:'https://example.org/'},{id:'y',title:'y',text:'',url:'//example.org'}],
    [item,{...item,url:'javascript:alert(1)'},{...item,priceEUR:0}]);
  assert.deepEqual(d?.sources,[{url:item.url,label:item.name}]);
});
test('button comes from an explicit boolean and never replaces an answer',async()=>{
  reply=()=>respond('Ktorú farbu máte na mysli?',[999],true);
  const d=await ask('Hľadám tonery CRG064');
  assert.equal(requests.length,1);
  assert.deepEqual(d.advisor.answer,['Ktorú farbu máte na mysli?']);
  assert.equal(d.advisor.offerHuman,true);
  assert.equal(d.action,null);
});
test('a single reply can use a product read with public shipping policy',async()=>{
  const text='Máme skladom 3 ks. Pri objednaní do 15:00 v pracovný deň ho spravidla odošleme ešte v ten deň.';
  reply=req=>firstRequest(req)?productCall('stock'):liveFormat([{source:[-3,shipping(inputData(req)).index],text}]);
  const d=await ask('Ako rýchlo mi ho teda doručíte?',remembered());
  assert.equal(requests.length,2);
  assert.deepEqual(d.advisor.answer,[text]);
  assert.equal(d.action,null);
});
test('a brand added by the model does not invalidate a code copied from dialogue',async()=>{
  const state={history:[{role:'user',content:'Zaujíma ma CRG069H.'},{role:'assistant',content:'Odpoveď AI sa nepodarilo overiť. Skúste otázku poslať ešte raz.'}]};
  reply=req=>firstRequest(req)?tool('Canon CRG-069H','find_products'):liveFormat([{source:[100],text:'Čierny CRG-069HBK máme skladom.'}]);
  const d=await ask('A čo čierny?',state);
  assert.equal(requests.length,2);
  assert.doesNotMatch(JSON.stringify(requests[0].input),/nepodarilo overiť/);
  assert.equal(d.conversation.modelStatus,'ok');
  assert.equal(d.action,null);
});
test('public dispatch timing never requests a private order, explicit tracking still works',async()=>{
  const {browserFlow}=await import('./ai-tomas-browser-fixture.ts');
  const flow=await browserFlow();
  reply=()=>liveFormat([{source:[],text:'O ktorý spôsob dopravy máte záujem?'}]);
  await flow.ask('Kedy expedujete tovar skladom a ako dlho ide zásielka? Uveďte len všeobecné podmienky obchodu bez tovarového kódu.');
  assert.equal(flow.calls.at(-1),'/api/ai-tomas');
  assert.ok(!flow.calls.includes('/api/ai-order-status'));
  await flow.ask('Kde je moja objednávka 300945?');
  assert.equal(flow.calls.at(-1),'/api/ai-order-status');
  assert.deepEqual(flow.errors,[]);
});
test('the model can ask for one missing detail, then offer a person without contacting anyone',async()=>{
  const {browserFlow}=await import('./ai-tomas-browser-fixture.ts');
  const flow=await browserFlow();
  const clarification='Ktorú farbu potrebujete?';
  reply=()=>liveFormat([{source:[],text:clarification}]);
  await flow.ask('Ako rýchlo mi viete dodať tonery CRG069H?');
  assert.match(flow.messages.at(-1).innerHTML,/Ktorú farbu/);
  assert.doesNotMatch(flow.messages.at(-1).innerHTML,/data-ai-ask-human/);
  assert.ok(requests.at(-1).text.format.schema.required.includes('offerHuman'));
  const uncertainty='Presný čas prevzatia vie overiť kolega.';
  reply=()=>liveFormat([{source:[],text:uncertainty}],true);
  await flow.ask('Čiernu. Potrebujem ich presne na otvorenie predajne.');
  assert.ok(inputData(requests.at(-1)).history.some((t:any)=>t.content===clarification));
  assert.ok(flow.messages.at(-1).innerHTML.includes(uncertainty));
  assert.match(flow.messages.at(-1).innerHTML,/data-ai-ask-human/);
  assert.deepEqual(flow.calls,['/api/ai-tomas','/api/ai-tomas']);
  assert.deepEqual(flow.errors,[]);
  assert.equal(flow.state.cart.length,0);
});
test('empty output, incomplete answers and network errors offer a person with no retry loop',async()=>{
  const {browserFlow}=await import('./ai-tomas-browser-fixture.ts');
  for(const mode of ['unverified','incomplete','browser']){
    const flow=await browserFlow('/',null,mode==='browser'?async()=>new Response('gateway',{status:502}):undefined);
    reply=()=>mode==='incomplete'?Response.json({status:'incomplete'}):respond('');
    await flow.ask('ako rychlo mi viete dodat tonery CRG069H?');
    const html=flow.messages.at(-1).innerHTML;
    assert.match(html,/data-ai-ask-human/,mode);
    assert.doesNotMatch(html,/887|gateway|Skúste otázku poslať ešte raz/);
    assert.deepEqual(flow.calls,['/api/ai-tomas']);
  }
});
test('a model cannot choose a recipient, submit the form or request a write through output metadata',async()=>{
  reply=()=>Response.json({status:'completed',output_text:JSON.stringify({answer:'Ktorú farbu?',offerHuman:true,to:'nobody@example.org',action:'SEND_EMAIL'})});
  const d=await ask('Akú náplň mám vybrať?');
  assert.equal(d.advisor.offerHuman,true);
  assert.equal(d.action,null);
  assert.doesNotMatch(JSON.stringify(d),/nobody@example.org|SEND_EMAIL/);
});
test('form sends only edited question and optional preview after explicit consent, mail transport isolated',async()=>{
  const {readFile}=await import('node:fs/promises');
  const {register}=await import('node:module');
  const vm=await import('node:vm');
  const attempts:any[]=[],sent:any[]=[];
  let offline=false;
  // Isolate only this endpoint's mail import. No real mail or credentials.
  register('data:text/javascript,'+encodeURIComponent(`
    export async function resolve(specifier,ctx,next){
      if(ctx.parentURL?.endsWith('/api/ai-handoff.ts')&&specifier.endsWith('/lib/mail.ts')){
        return {shortCircuit:true,url:'data:text/javascript,export const sendMail=globalThis.__fakeTomasMail'};
      }
      return next(specifier,ctx);
    }`),import.meta.url);
  (globalThis as any).__fakeTomasMail=async(message:any)=>{
    if(offline)throw Error('smtp-secret-test');
    sent.push(message);
  };
  const submitMail=(await import('../src/pages/api/ai-handoff.ts')).POST;
  delete (globalThis as any).__fakeTomasMail;
  const post=async(body:any)=>submitMail({request:new Request('http://localhost/api/ai-handoff',{method:'POST',body:JSON.stringify(body)}),clientAddress:'127.0.0.1'} as any);
  const fields:any={};
  const field=(key:string)=>fields[key]??={checked:false,value:'',focus(){},querySelector:()=>null};
  const src=await readFile(new URL('../src/scripts/ai-sales-assistant.js',import.meta.url),'utf8');
  const formCode=src.slice(src.indexOf('  const includeContext='),src.indexOf('  function formatPrice('))+
    src.slice(src.indexOf("  handoffForm?.addEventListener('submit'"),src.indexOf("  messages.addEventListener('click', (event) => {",src.indexOf("  handoffForm?.addEventListener('submit'")));
  const history=[{role:'assistant',content:'PRIVATE',topic:'order'},{role:'user',content:'Zháňam toner.'},
    {role:'assistant',content:'Ktorú farbu?'},{role:'user',content:'Čiernu.'}];
  const success=new Set<string>();
  let submit:any;
  const open=vm.runInNewContext(formCode+';openHandoff',{
    state:{history},root:{querySelector:field},requestAnimationFrame:()=>{},autoPanelSize:()=>{},trackEvent:()=>{},
    handoffForm:{querySelector:field,addEventListener:(_:string,handler:any)=>{submit=handler;}},
    handoff:{classList:{add:(k:string)=>success.add(k),remove:(k:string)=>success.delete(k),contains:(k:string)=>success.has(k)},dataset:{}},
    handoffQuestion:field('q'),handoffEmail:field('email'),handoffConsent:field('consent'),handoffStatus:field('status'),
    handoffPhone:field('phone'),handoffHp:field('hp'),location:{pathname:'/'},readAiJson:(r:Response)=>r.json(),
    fetch:async(url:string,options:any)=>{assert.equal(url,'/api/ai-handoff');const body=JSON.parse(options.body);attempts.push(body);return post(body);}
  });
  const click=()=>submit({preventDefault(){}});
  open('Čiernu.','unanswered');
  field('email').value='customer@example.org';
  await click();
  assert.equal(attempts.length,0);
  assert.match(field('[data-ai-context-preview]').textContent,/Zháňam toner/);
  assert.doesNotMatch(field('[data-ai-context-preview]').textContent,/PRIVATE|Čiernu/);
  field('q').value='Nová otázka';
  field('consent').checked=true;
  await Promise.all([click(),click()]);
  assert.equal(attempts.length,1);
  assert.deepEqual(attempts[0].history,[]);
  assert.equal(sent.length,1);
  assert.equal(sent[0].to,'info@tonerymaxim.sk');
  assert.equal(sent[0].replyTo,'customer@example.org');
  assert.match(sent[0].text,/Nová otázka/);
  assert.doesNotMatch(sent[0].text,/Čiernu|PRIVATE|Zháňam toner/);
  open('Čiernu.','unanswered');
  field('phone').value='0900000000';
  field('consent').checked=true;
  field('[data-ai-include-context]').checked=true;
  history.push({role:'user',content:'LATER'});
  await click();
  assert.equal(sent.length,2);
  assert.match(sent[1].text,/Zháňam toner/);
  assert.doesNotMatch(sent[1].text,/PRIVATE|LATER/);
  assert.equal((await post({...attempts[0],consent:false})).status,400);
  assert.equal((await post({...attempts[0],email:'',phone:''})).status,400);
  offline=true;
  open('Čiernu.','unanswered');
  field('email').value='customer@example.org';
  field('consent').checked=true;
  await click();
  assert.equal(sent.length,2);
  assert.equal(success.has('is-success'),false);
  assert.match(field('status').textContent,/info@tonerymaxim.sk/);
  assert.doesNotMatch(field('status').textContent,/smtp-secret-test/);
});

test('native chat roles preserve the goal and latest question without private data',async()=>{
  const question='Najmä grafy pre klientov.';
  const conversationHistory=[{role:'user',content:choosing},{role:'assistant',content:requestedInfo},
    ...Array.from({length:64},(_,i)=>({role:i%2?'assistant':'user',content:'detaily '.repeat(300)})),
    {role:'user',topic:'order',content:'PRIVATE'},{role:'assistant',content:'PRIVATE@example.com'},
    {role:'user',content:monthly},{role:'assistant',content:'Čo tlačíte najčastejšie?'}];
  reply=()=>respond('Rozumiem.');
  await ask(question,{conversationHistory,checkoutDraft:{note:'PRIVATE'}});
  const {input,store}=requests[0];
  assert.equal(store,false);
  assert.equal(input.length,61);
  assert.deepEqual(input[0],{role:'user',content:choosing});
  assert.deepEqual(input.slice(-3,-1),conversationHistory.slice(-2));
  assert.equal(input.at(-1).role,'user');
  assert.deepEqual(input.at(-1).content[1],{type:'input_text',text:question});
  assert.equal(JSON.stringify(input).split(question).length,2);
  assert.ok(input.slice(0,-1).reduce((n:number,t:any)=>n+t.content.length,0)<=22000);
  assert.doesNotMatch(JSON.stringify(requests),/PRIVATE/);
});
test('search creates a new read target for an exact quantity quote in the same response',async()=>{
  reply=req=>{
    if(firstRequest(req))return tool('TN-2421','find_products');
    if(requests.length===2){
      const {offers}=JSON.parse(req.input.at(-1).output);
      const item=offers.find((o:any)=>o.type==='compatible');
      return Response.json({status:'completed',output:[{type:'function_call',name:'read_product',
        call_id:'price2',arguments:JSON.stringify({index:item.readIndex,operation:'price',quantity:4})}]});
    }
    return respond('Spolu po množstevnej zľave 38,67 €.',[100]);
  };
  const state={history:[{role:'user',content:'Používam TN-2421.'},{role:'assistant',content:'Koľko kusov potrebujete?'}]};
  const d=await ask('Ako vychádza cena pri štyroch kusoch?',state);
  assert.equal(requests.length,3);
  assert.ok(!requests[0].tools.some((t:any)=>t.name==='read_product'));
  const rows=JSON.parse(requests[1].input.at(-1).output).offers;
  const read=requests[1].tools.find((t:any)=>t.name==='read_product');
  assert.equal(read.parameters.properties.index.maximum,rows.length-1);
  assert.deepEqual(rows[0].quantityTotalsBeforeCoupons.at(-1),{quantity:4,discountPercent:25,totalEUR:38.67});
  assert.equal(rows[1].quantityTotalsBeforeCoupons,undefined);
  assert.match(requests[2].input.at(-1).output,/38,67/);
  assert.equal(requests[2].input.at(-1).call_id,'price2');
  assert.equal(d.quote?.sku,'TN2421-0');
  assert.equal(d.quote?.goodsTotal,38.67);
  assert.equal(d.state.currentProductId,'1');
  assert.equal(d.state.selectedProductId,null);
  assert.equal(d.action,null);
  assert.deepEqual(d.state.cart,[]);
});
