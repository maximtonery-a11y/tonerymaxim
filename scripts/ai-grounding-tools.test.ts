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
const prose=(text:string,source=-1,evidence='')=>Response.json({status:'completed',output_text:JSON.stringify({parts:[{source,evidence,text}]})});
const tool=(query:string,name='search_tonerymaxim')=>Response.json({status:'completed',output:[
  {type:'reasoning',summary:[],encrypted_content:'test-only'},
  {type:'function_call',name,call_id:'abc',arguments:JSON.stringify({query})}
]});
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
  assert.deepEqual(requests[0].tools.map((t:any)=>t.name),['search_tonerymaxim','compare_printing_costs','find_products']);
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
  reply=req=>{
    const row=JSON.parse(req.input).offers[0];
    return prose('Odporúčam '+row.name+' za '+row.price+'.',row.source);
  };
  const d=await ask('Máte TN-2421?');
  assert.equal(requests.length,1);
  const {offers}=JSON.parse(requests[0].input);
  assert.equal(offers.length,2);
  assert.ok(d.advisor.answer[0].includes(offers[0].name));
  assert.ok(d.advisor.answer[0].includes(offers[0].price));
  assert.ok(d.advisor.sources[0].url.startsWith('/produkt/'));
  assert.equal(d.conversation.naturalChat,'answered');
  assert.equal(d.state.selectedProductId,null);
  assert.equal(d.action,null);
  assert.deepEqual(d.state.cart,[]);
  assert.equal(d.commerce.products.length,2);
  assert.equal(d.state.currentProductId,String(d.commerce.products[0].id));
  reply=()=>prose('Ďalšou možnosťou je '+offers[1].name+' za '+offers[1].price+'.',offers[1].source);
  const other=await ask('Máte TN-2421?');
  assert.equal(other.state.currentProductId,String(other.commerce.products[1].id));
  assert.equal(other.state.selectedProductId,null);
  assert.deepEqual(other.state.cart,[]);
});
test('unsupported claims and incorrect product indexes cannot reach a customer',()=>{
  const offer={name:'Overená náplň',priceEUR:9.55,type:'compatible',color:'black',capacity:'',stockStatus:'instock',url:'/produkt/overena'};
  const check=(text:string,source:number)=>verifiedChat({parts:[{text,source,evidence:''}]},[],[offer]);
  for(const text of ['Kuriér je zdarma.','Doprava je vždy bezplatná.','Zrušil som objednávku.','Všetko máme skladom.','Pozrite https://example.sk','{{offer:0}}','Cena je 10 €','Pridal som to do košíka.'])assert.equal(check(text,-1),null,text);
  assert.ok(check('Overená náplň stojí 9,55 €.',100));
  assert.equal(check('Overená náplň stojí 9,55 €.',101),null);
  for(const text of ['Zrušil som objednávku.','Všetko máme skladom.','Pozrite https://example.sk','Cena je 10 €','Pridal som to do košíka.','Overená náplň má výťažnosť 500 strán.'])assert.equal(check(text,100),null,text);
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
  reply=req=>typeof req.input==='string'?productCall('price',4):prose('Za 4 ks zaplatíte spolu 38,67 €.',-3);
  const b=await ask('Vráťme sa k tomu prvému. Na akú sumu sa dostanem pri štyroch kusoch?',a.state);
  assert.equal(requests.length,2);
  assert.ok(requests[0].tools.some((t:any)=>t.name==='read_product'));
  assert.doesNotMatch(requests[0].input,/SKU: TN2421-0/);
  assert.equal(b.quote?.quantity,4);
  assert.equal(b.quote?.goodsTotal,38.67);
  assert.equal(b.quote?.sku,'TN2421-0');
  assert.equal(b.state.selectedProductId,null);
  assert.equal(b.action,null);
  assert.equal(b.state.cart[0].quantity,1);
  reply=req=>typeof req.input==='string'?productCall('delivery'):prose('S kuriérom to vychádza na 38,67 €.',-3);
  const c=await ask('A s kuriérom?',b.state);
  assert.equal(c.quote?.quantity,4);
  assert.equal(c.quote?.options[0].total,38.67);
  assert.equal(c.action,null);
});

test('read-only product tools use current stock, discounts and printer assignments',async()=>{
  for(const [operation,pattern] of [['stock',/skladom/i],['printers',/HL-L2352DW/i],['discounts',/25 %/],['capacity',/výťažnosť/i]] as const){
    reply=req=>{
      if(typeof req.input==='string')return productCall(operation);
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
  reply=req=>typeof req.input==='string'?productCall('price',9):prose('Na aký počet kusov mám cenu vypočítať?',-3);
  const d=await ask('A na akú sumu sa dostanem?',remembered());
  assert.equal(d.quote,null);
  assert.equal(d.action,null);
  assert.equal(d.state.cart.length,1);
});

test('the model can choose a price calculation across payment and discount phrasing',async()=>{
  reply=req=>typeof req.input==='string'?productCall('price',4):prose('Za 4 ks zaplatíte spolu 38,67 €.',-3);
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
  reply=()=>Response.json({status:'completed',output_text:JSON.stringify({parts:[comparison,requestedInfo].map(text=>({text,source:-1,evidence:''}))})});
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
  const input=JSON.parse(request.input);
  assert.equal(input.history[0].content,choosing);
  assert.ok(input.history.at(-1).content.endsWith(requestedInfo));
  assert.equal(input.question,monthly);
  assert.ok(second.messages.at(-1)?.innerHTML.includes(answer));
  assert.equal(second.state.cart.length,0);
  assert.equal(second.presentation.some(x=>x.kind==='products'),false);
  reply=()=>prose('Pri takom objeme by som porovnal náklady na farebné dokumenty.');
  await second.ask('Najmä grafy a ponuky pre klientov.');
  assert.equal(JSON.parse(requests.at(-1).input).history.at(-2).content,monthly);
  assert.deepEqual(second.errors,[]);
});

test('a short response to a follow-up is not a new product or purchase quantity',async()=>{
  const history=[{role:'user',content:choosing},{role:'assistant',content:'Porovnanie. '.repeat(160)+requestedInfo}];
  for(const text of ['2000','farebne okolo 2000','okolo 500 strán','farebne','približne 2 000 strán mesačne','tlačím 1500 strán','iba faktúry']){
    reply=()=>prose(text.endsWith('2000')?'Pri objeme 2000 strán by som zvážil farebný laser.':'V takom prípade by som zvážil farebný laser.');
    const d=await ask(text,{history});
    assert.equal(d.conversation.naturalChat,'answered',text);
    assert.ok(JSON.parse(requests[0].input).history.at(-1).content.endsWith(requestedInfo));
    assert.deepEqual(d.state.cart,[]);
    assert.equal(d.action,null);
  }
  reply=()=>prose('Pozrite si Brother TN2421 za 12,89 €.',100);
  const next=await ask('Máte TN-2421?',{history});
  assert.equal(next.commerce.products.length,2);
});
test('a user page count may be echoed, but never converted to an offer, a yield or an invented volume',async()=>{
  for(const answer of ['Cena je 2000 €','Výťažnosť je 2000 strán.','Vystačí na 4000 strán.','Na 2000 strán je TN2421.']){
    reply=()=>prose(answer);
    const d=await ask(monthly);
    assert.equal(d.conversation.modelStatus,'invalid_response',answer);
    assert.ok(!d.advisor.answer.includes(answer));
  }
});

test('model can resolve the earlier of two items after a public search, without sending private data',async()=>{
  const state=remembered();
  state.history.unshift({role:'user',topic:'order',content:'moja objednávka TM123456',productReference:'SKU: PRIVATE'},{role:'assistant',topic:'order',content:'PRIVATE'});
  state.history.push({role:'user',topic:'product',content:'A originál?',productReference:'SKU: TN2421-1'},
    {role:'assistant',topic:'product',content:'Originál',productReference:'SKU: TN2421-1'});
  reply=req=>typeof req.input==='string'?tool('množstevné zľavy'):req.tool_choice==='none'?prose('Za 4 ks zaplatíte 38,67 €.',-3):productCall('price',4,1);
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
  reply=req=>typeof req.input==='string'?productCall('stock'):prose('Toner je skladom.',-3);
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
test('a catalogue lookup is initiated by the model and restricted to a customer reference',async()=>{
  const state={history:[{role:'user',content:'Používam TN-2421.'},{role:'assistant',content:'Chcete porovnať ponuku?'}]};
  reply=req=>typeof req.input==='string'?tool('TN-2421','find_products'):prose('Odporúčam Brother TN-2421 za 12,89 €.',100);
  const a=await ask('Áno, ukážte mi ju.',state);
  assert.equal(requests.length,2);
  assert.equal(a.commerce.products.length,2);
  assert.match(a.advisor.answer[0],/12,89 €/);
  reply=()=>tool('TN-2421','find_products');
  const b=await ask('Ako si vybrať?');
  assert.equal(b.conversation.modelStatus,'invalid_response');
  assert.equal(b.commerce?.products?.length||0,0);
});
test('live chat retrieves an older quote and composes a response around server totals',async()=>{
  const state=remembered();
  const first={...state.history[0],productQuantity:4};
  const conversationHistory=[first,state.history[1],...Array.from({length:30},(_,i)=>state.history[2+i%2])];
  for(const [operation,question] of [['delivery','A spolu s dopravou?'],['price','Aká je cena za jeden kus?']]){
    reply=req=>typeof req.input==='string'?productCall(operation):Response.json({status:'completed',output_text:JSON.stringify({parts:[
      {text:'Vráťme sa k Vašej pôvodnej ponuke.',source:-1,evidence:''},
      {text:'Za 4 ks zaplatíte spolu 38,67 €.',source:-3,evidence:''}
    ]})});
    const d=await ask(question,{...state,conversationHistory});
    assert.ok(JSON.parse(requests[0].input).history.length>20);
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
    const data=JSON.parse(req.input);
    const ref=shipping(data);
    const parts=[{source:ref.index,text:timing,evidence:''},
      {source:data.offers[0].source,text:'Z čierneho tonera CRG-069HBK máme skladom 3 ks.',evidence:''},
      {source:data.offers[1].source,text:'CRG-069HC je na objednávku, počítajte približne s 3–10 pracovnými dňami.',evidence:''},
      {source:-1,text:follow,evidence:''}];
    return Response.json({status:'completed',output_text:JSON.stringify({parts})});
  };
  const d=await ask(question);
  assert.equal(requests.length,1);
  const input=JSON.parse(requests[0].input);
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

test('unsupported wording cannot overwrite a verified service term or authorize a stock claim',async()=>{
  reply=req=>{
    const data=JSON.parse(req.input);
    const ref=shipping(data);
    if(data.feedback)return prose('Kuriér bežne doručí balík za 1–2 pracovné dni od prevzatia zásielky.',ref.index);
    return prose('Všetky farby sú skladom, garantujeme dodanie do 8 hodín.',ref.index,ref.text.slice(0,60));
  };
  const d=await ask('Ako rýchlo mi viete dodať tonery TN-2421?');
  const term=shipping(JSON.parse(requests[0].input)).text;
  assert.equal(requests.length,2);
  assert.equal(requests[1].tool_choice,'none');
  assert.ok(!JSON.stringify(requests[1]).includes('garantujeme dodanie'));
  assert.deepEqual(d.advisor.answer,['Kuriér bežne doručí balík za 1–2 pracovné dni od prevzatia zásielky.']);
  assert.doesNotMatch(d.advisor.answer.join(' '),/garantujeme|8 hodín|Všetky farby/);
  const check=(text:string,stockStatus:string,stockQuantity:number|null=null)=>
    verifiedChat({parts:[{source:100,text,evidence:''}]},[],[{name:'Toner',priceEUR:2,stockStatus,stockQuantity,type:'compatible',color:'black',capacity:'',url:'/produkt/overeny'}]);
  assert.equal(check('Toner je skladom.','instock',0),null);
  assert.equal(check('Toner je skladom.','unknown'),null);
  assert.equal(check('Toner je skladom.','onbackorder'),null);
  assert.equal(check('Toner doručíme zajtra.','instock'),null);
  assert.equal(check('Toner stojí 1 €.','instock'),null);
  assert.equal(check('Toner je skladom, máme 20 ks.','instock',2),null);
  assert.equal(check('Toner je na objednávku.','instock'),null);
  assert.ok(check('Toner je na objednávku.','onbackorder'));
  assert.equal(verifiedChat({parts:[{source:0,evidence:'',text:'{{policy}}'}]},[{id:'fake',title:'Iný zdroj',text:term}]),null);
});
test('after a product read the model may combine real stock with the public delivery terms',async()=>{
  reply=req=>{
    if(typeof req.input==='string')return productCall('stock');
    const ref=shipping(JSON.parse(req.input[0].content));
    return Response.json({status:'completed',output_text:JSON.stringify({parts:[
      {source:-3,text:'Skladom máme 3 ks.',evidence:''},{source:ref.index,text:'Pri objednaní do 15:00 v pracovný deň ho spravidla odošleme v ten istý deň.',evidence:''}
    ]})});
  };
  const d=await ask('Kedy mi ho môžete dodať?',remembered());
  assert.equal(requests.length,2);
  assert.match(d.advisor.answer.join(' '),/Skladom máme 3 ks/);
  assert.match(d.advisor.answer.join(' '),/15:00/);
  assert.ok(d.advisor.sources.some((s:any)=>s.url==='/doprava-a-platba'));
  assert.equal(d.action,null);
});

test('fresh source values replace previous values without changing dialogue code',()=>{
  const text='Pri objednaní do 15:00 tovar spravidla odošleme ešte v rovnaký pracovný deň.';
  const source={id:'time',title:'Expedícia',text,url:'/doprava-a-platba'};
  const answer='Do 15:00 ešte stíhate bežné odoslanie v ten istý pracovný deň.';
  const part=(text:string,source=0)=>({parts:[{source,text,evidence:''}]});
  const later={...source,text:text.replace('15:00','13:30')};
  assert.deepEqual(verifiedChat(part(answer),[source])?.answer,[answer]);
  assert.equal(verifiedChat(part(answer),[later]),null);
  const updated='Tovar bežne odošleme v deň objednania, ak objednáte v pracovný deň do 13:30.';
  assert.deepEqual(verifiedChat(part(updated),[later])?.answer,[updated]);
  const item={name:'Náplň',priceEUR:2,stockStatus:'instock',stockQuantity:3,type:'compatible',color:'black',capacity:'',url:'/produkt/overeny'};
  const old=part('Máme skladom 3 ks.',100);
  assert.ok(verifiedChat(old,[],[item]));
  assert.equal(verifiedChat(old,[],[{...item,stockQuantity:1}]),null);
  assert.ok(verifiedChat(part('Zostal nám skladom 1 ks.',100),[],[{...item,stockQuantity:1}]));
});
test('after tool use only OpenAI can repair its draft, without a second search or a stock script',async()=>{
  const state={history:[{role:'user',content:'Zaujíma ma TN-2421.'}]};
  reply=req=>{
    if(typeof req.input!=='string')return prose('Dnes ho máte za 1 €.',100);
    const input=JSON.parse(req.input);
    if(!input.feedback)return tool('TN-2421','find_products');
    return prose('Pri kompatibilnej verzii TN-2421 sa dostanete na '+input.offers[0].price+'.',input.offers[0].source);
  };
  const d=await ask('Ako teda vychádza kompatibilná verzia?',state);
  assert.equal(requests.length,3);
  assert.equal(requests[2].tool_choice,'none');
  assert.equal(d.conversation.modelStatus,'ok');
  assert.deepEqual(d.advisor.answer,['Pri kompatibilnej verzii TN-2421 sa dostanete na 12,89 €.']);
  assert.doesNotMatch(requests[2].input,/Dnes ho máte/);
  assert.equal(d.action,null);
});
test('the model rewrites an invalid tool conclusion and never exposes server scripts as its own message',async()=>{
  for(const repair of [true,false]){
    reply=req=>typeof req.input==='string'?productCall('stock'):requests.length===3&&repair
      ?prose('Aktuálne sú skladom 3 ks.',-3):prose('Máme skladom 42 ks.',-3);
    const d=await ask('Ako je na tom s dostupnosťou?',remembered());
    assert.equal(requests.length,3);
    assert.equal(requests[2].tool_choice,'none');
    if(repair)assert.deepEqual(d.advisor.answer,['Aktuálne sú skladom 3 ks.']);
    else assert.equal(d.advisor.source,'ai-unavailable');
    assert.doesNotMatch(d.advisor.answer.join(' '),/42 ks|Myslíte produkt/);
    assert.equal(d.action,null);
  }
});

function liveFormat(parts:{source:number[];text:string}[],clarification?:string,offerHuman=false){
  return Response.json({status:'completed',output_text:JSON.stringify({
    parts,clarification,offerHuman
  })});
}
test('one model paragraph can combine dispatch, stock, family and a second product',async()=>{
  const text='Čierny CRG-069HBK máme skladom (3 kusy). Pri objednaní v pracovný deň do 15:00 ho spravidla odošleme ešte v ten deň a kuriér zvyčajne doručuje za 1–2 pracovné dni. Azúrový CRG-069HC je na objednávku s dodaním približne 3–10 pracovných dní.';
  const clarify='Ktorú farbu CRG069H potrebujete?';
  reply=req=>{
    const d=JSON.parse(req.input);
    return liveFormat([{source:[d.offers[0].source,shipping(d).index,d.offers[1].source],text},{source:[],text:clarify}]);
  };
  const d=await ask('ako rychlo mi viete dodat tonery CRG069H?');
  assert.equal(requests.length,1);
  assert.equal(requests[0].text.format.schema.properties.parts.items.properties.source.type,'array');
  assert.equal(d.conversation.modelStatus,'ok');
  assert.deepEqual(d.advisor.answer,[text,clarify]);
  assert.equal(d.advisor.sources.length,3);
  assert.equal(d.action,null);
  assert.deepEqual(d.state.cart,[]);
});
test('a policy cannot authorize unsupported inventory, dates, prices or external actions',()=>{
  const policy={id:'time',title:'Doručenie',text:'Ak je tovar skladom, kuriér doručuje za 1–2 pracovné dni.'};
  const item={name:'Canon CRG-069HC',priceEUR:2,stockStatus:'onbackorder',type:'compatible',color:'cyan',capacity:'',url:'/produkt/overeny'};
  const check=(text:string,source=[100,0])=>verifiedChat({parts:[{source,text,evidence:''}]},[policy],[item]);
  for(const s of ['CRG-069HC je skladom.','Toner máme skladom.','Toner doručíme zajtra.','Toner stojí 1 €.','Pridal som CRG-069HC do košíka.','Pozrite https://example.sk','CRG-069HC dostanete do 5 dní.','Dodanie trvá 1–3 dni.','CRG-064 je na objednávku.'])assert.equal(check(s),null,s);
  assert.equal(check('Tovar máme skladom.',[0]),null);
  assert.equal(check('Tovar máme skladom.',[]),null);
  assert.ok(check('CRG-069HC je na objednávku.'));
  assert.ok(check('Ak je tovar skladom, kuriér ho obvykle doručí za 1–2 pracovné dni.',[0]));
});
test('a failed revision can return only the independent model question, never its false claim',async()=>{
  const prompt='O ktorú farbu máte záujem?';
  for(const question of [prompt,'Tovar máme skladom?','Chcete ho za 44 €?','Zrušil som objednávku. Čo ďalej?']){
    reply=req=>liveFormat([{source:[100],text:'K dispozícii máme 997 ks.'}],JSON.parse(req.input).feedback?question:undefined);
    const d=await ask('Ako rýchlo mi viete dodať CRG069H?');
    assert.equal(requests.length,2);
    assert.ok(requests[1].text.format.schema.required.includes('clarification'));
    assert.equal(requests[1].tool_choice,'none');
    if(question===prompt)assert.deepEqual(d.advisor.answer,[prompt]);
    else assert.equal(d.advisor.source,'ai-unavailable');
    assert.doesNotMatch(d.advisor.answer.join(' '),/997/);
    assert.equal(d.action,null);
  }
});
test('a single reply can use a product read with public shipping policy',async()=>{
  const text='Máme skladom 3 ks. Pri objednaní do 15:00 v pracovný deň ho spravidla odošleme ešte v ten deň.';
  reply=req=>typeof req.input==='string'?productCall('stock'):liveFormat([{source:[-3,shipping(JSON.parse(req.input[0].content)).index],text}]);
  const d=await ask('Ako rýchlo mi ho teda doručíte?',remembered());
  assert.equal(requests.length,2);
  assert.deepEqual(d.advisor.answer,[text]);
  assert.equal(d.action,null);
});
test('a brand added by the model does not invalidate a code copied from dialogue',async()=>{
  const state={history:[{role:'user',content:'Zaujíma ma CRG069H.'},{role:'assistant',content:'Odpoveď AI sa nepodarilo overiť. Skúste otázku poslať ešte raz.'}]};
  reply=req=>typeof req.input==='string'?tool('Canon CRG-069H','find_products'):liveFormat([{source:[100],text:'Čierny CRG-069HBK máme skladom.'}]);
  const d=await ask('A čo čierny?',state);
  assert.equal(requests.length,2);
  assert.doesNotMatch(requests[0].input,/nepodarilo overiť/);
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
  reply=()=>liveFormat([{source:[],text:uncertainty}],undefined,true);
  await flow.ask('Čiernu. Potrebujem ich presne na otvorenie predajne.');
  assert.ok(JSON.parse(requests.at(-1).input).history.some((t:any)=>t.content===clarification));
  assert.ok(flow.messages.at(-1).innerHTML.includes(uncertainty));
  assert.match(flow.messages.at(-1).innerHTML,/data-ai-ask-human/);
  assert.deepEqual(flow.calls,['/api/ai-tomas','/api/ai-tomas']);
  assert.deepEqual(flow.errors,[]);
  assert.equal(flow.state.cart.length,0);
});
test('unverified output, incomplete answers and network errors offer a person with no retry loop',async()=>{
  const {browserFlow}=await import('./ai-tomas-browser-fixture.ts');
  for(const mode of ['unverified','incomplete','browser']){
    const flow=await browserFlow('/',null,mode==='browser'?async()=>new Response('gateway',{status:502}):undefined);
    reply=()=>mode==='incomplete'?Response.json({status:'incomplete'}):liveFormat([{source:[100],text:'Máme skladom 887 kusov.'}],requests.at(-1).text.format.schema.required.includes('clarification')?'':undefined);
    await flow.ask('ako rychlo mi viete dodat tonery CRG069H?');
    const html=flow.messages.at(-1).innerHTML;
    assert.match(html,/data-ai-ask-human/,mode);
    assert.doesNotMatch(html,/887|gateway|Skúste otázku poslať ešte raz/);
    assert.deepEqual(flow.calls,['/api/ai-tomas']);
  }
});
test('a contact offer may not smuggle a recipient, claim delivery of email or collect a phone',async()=>{
  for(const text of ['Vašu správu som odoslal.','Pošlite mi telefón.','Napíšte na test@example.org.']){
    reply=()=>liveFormat([{source:[],text}],requests.at(-1).text.format.schema.required.includes('clarification')?'':undefined,true);
    const d=await ask('Ako postupovať pri výbere náplne?');
    assert.equal(d.advisor.source,'ai-unavailable',text);
    assert.equal(d.advisor.offerHuman,true);
    assert.equal(d.action,null);
  }
  reply=()=>Response.json({status:'completed',output_text:JSON.stringify({parts:[{source:[],text:'Ktorú farbu?'}],offerHuman:true,to:'nobody@example.org'})});
  const d=await ask('Akú náplň mám vybrať?');
  assert.equal(d.advisor.source,'ai-unavailable');
  assert.equal(d.action,null);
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
