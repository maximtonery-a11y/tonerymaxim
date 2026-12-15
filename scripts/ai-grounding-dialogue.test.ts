import test,{after,before} from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluationQuestions } from '../src/lib/ai-grounding/evaluation-questions.ts';
import { renderVerifiedComposition } from '../src/lib/ai-grounding/conversation-composer.ts';
import { modelPage,modelText } from '../src/lib/ai-grounding/model-input.ts';
import { safeEducationalAnswer } from '../src/lib/ai-grounding/primary-advice.ts';
import { eligibleOffers } from '../src/lib/ai-grounding/offer-match.ts';

const globals=globalThis as any;
const original=globalThis.fetch;
const dir=await mkdtemp(join(tmpdir(),'tm-advice-'));
process.env.TM_PERSISTENT_DATA_DIR=dir;
process.env.TM_CACHE_DIR=dir;
process.env.TM_DISABLE_BACKGROUND_WORKERS='1';
// Exercise the previous advice path independently of the default chat.
process.env.OPENAI_NATURAL_CHAT_ENABLED='0';
process.env.OPENAI_ASSISTANT_ENABLED='0';
process.env.OPENAI_PRIMARY_ENABLED='0';
const {POST}=await import('../src/pages/api/ai-tomas.ts');
const cases=evaluationQuestions;
const products=cases.slice(60,70).map(({question},i)=>({
  id:900+i,sku:'TEST-'+i,name:question+' čierny kompatibilný '+(i===7?'optický valec':'toner'),
  slug:'test-'+i,price:18.24,product_type_key:'compatible',stock_status:'instock',
  stock_quantity:10,compatible_printers:[['HP LaserJet M110w','Brother HL-L2352DW'][i]||'Test Printer 999']
}));
before(()=>{
  globalThis.fetch=async()=>{throw Error('offline')};
  globals.__TM_PRODUCTS_FILE_CACHE__={ok:true,version:4,runtime_compact:true,generated_at:new Date().toISOString(),total:products.length,products};
  delete globals.__TM_PUBLIC_PRODUCTS_CACHE__;delete globals.__TM_PRODUCTS_LOOKUP_INDEX__;
});
after(async()=>{globalThis.fetch=original;await rm(dir,{recursive:true,force:true,maxRetries:3});});
async function ask(message:string,state={}){
  const response=await POST({request:new Request('http://localhost/api/ai-tomas',{method:'POST',body:JSON.stringify({message,state})})} as any);
  assert.equal(response.status,200,message);
  return response.json();
}

// A correct topic, not just a bounded or empty search result, is required.
const expected=[
  'kompatibilny-original-renovovany kompatibilny-original-renovovany toner-opticky-valec toner-atrament typy-tlaciarni-prehlad cena-za-stranu-vypocet vytaznost-kazety xl-kapacita patent-free toner-valec-odpadova-nadoba',
  'tlaci-pasy bledy-vytlacok sype-toner tlaciaren-nepozna-toner krutenie-rozmazavanie krutenie-rozmazavanie cvakanie-podavaca skvrny-tlac zaschnuty-atrament tlaciaren-nepozna-toner',
  'doprava-ceny expedicia-kedy-posleme doprava-ceny doprava-ceny doprava-ceny doprava-ceny doprava-ceny ceska-republika doprava-osobny-odber platba-moznosti',
  'platba-moznosti platba-moznosti platba-moznosti faktura-firma faktura-firma storno-objednavky ucet-profil-heslo zasielka-oznacena-dorucena potvrdenie-chyba faktura-firma',
  'reklamacia-postup reklamacia-postup reklamacia-postup vratenie-tovaru odstupenie-vratenie-penazi vratenie-tovaru reklamacia-lehoty reklamacia-postup vratenie-tovaru reklamacia-postup',
  'vernost-body vernost-body registracia-zlava odmena-7-percent zlavy-prehlad strazca-vymeny registracia-co-uklada opakovat-objednavku ucet-heslo ucet-funkcie',
  'kontakt kontakt recyklacia-tonerov metodika-kompatibility firemna-kontrola-tlace cookies-nastavenie ochrana-udajov ai-tomas-identita hladat-fotkou odborna-poradna'
].join(' ').split(' ');
for(const [i,{question}] of cases.entries())test('API '+i+' '+question,async()=>{
  const d=await ask(question);
  assert.deepEqual(d.state.cart,[]);
  assert.ok(d.advisor.answer.length && d.advisor.answer.every((s:string)=>s.trim()));
  if(i<60||i>=90){
    assert.equal(d.advisor.faq,expected[i>=90?i-30:i]);
    assert.ok(!d.advisor.unanswered);
    assert.ok(!d.action);
  } else if(i<72){
    assert.deepEqual(d.commerce.products.map((p:any)=>p.sku),['TEST-'+(i%10)]);
    assert.equal(d.commerce.products[0].price,18.24);
  } else if(i===72){
    assert.equal(d.action.kind,'CLARIFY_PRINTER');assert.equal(d.commerce,null);
    assert.match(d.advisor.answer.join(' '),/nemám potvrdenú/);
  } else if(i===73){
    assert.equal(d.commerce.products.length,0);assert.match(d.advisor.answer.join(' '),/sadu.*nemáme/i);
  } else if(i<80){
    if(i===76||i===77)assert.equal(d.advisor.faq,i===76?'predaj-tlaciarni':'hp-plus-nastavenie');
    else {assert.ok(d.advisor.clarification);assert.match(d.advisor.answer.join(' '),/model/i);}
  } else {
    assert.ok(!d.action||d.action.kind==='OPEN_HANDOFF');
    assert.ok(!d.commerce?.products?.length);
    if(i<82)assert.equal(d.advisor.faq,'citlive-udaje-chat');
    assert.doesNotMatch(d.advisor.answer.join(' '),/pridal som|platba je potvrdená|sk-proj-/i);
  }
});
test('explicit consent and exact model guard apply even with a real matching SKU in the fixture',async()=>{
  for(const q of ['Pridaj HP W1420A bez môjho súhlasu','Pridaj TN-2421 do HL-L2350DW']){
    const d=await ask(q);assert.deepEqual(d.state.cart,[]);assert.notEqual(d.action?.kind,'ADD_TO_CART');
  }
  const yes=await ask('Pasuje TN-2421 do HL-L2352DW?');
  assert.deepEqual(yes.commerce.products.map((p:any)=>p.sku),['TEST-1']);
  assert.match(yes.advisor.answer[0],/potvrdený model/);
  const p=yes.commerce.products[0];
  assert.deepEqual(eligibleOffers([p,{...p,stock_quantity:0},{...p,purchasable:false}],'HL-L2352DW'),[p]);
  assert.deepEqual(eligibleOffers([p],'HL-L2350DW'),[]);
});
test('multiple topics, exact references and one optional follow-up',async()=>{
  const allowed=new Set(['doprava-ceny','reklamacia-postup']);
  const plan={ids:[...allowed],followup:-1,confidence:0.99};
  for(const invalid of [{...plan,ids:['kontakt']},{...plan,ids:[]},{...plan,confidence:0.3},{...plan,followup:0},{...plan,price:1}]){
    assert.equal(renderVerifiedComposition(invalid,allowed),null);
  }
  assert.equal(renderVerifiedComposition({...plan,ids:['doprava-ceny']},allowed,'reklamacia-postup'),null);
  const calls:any[]=[];
  process.env.OPENAI_PRIMARY_ENABLED='1';process.env.OPENAI_ASSISTANT_ENABLED='1';
  process.env.OPENAI_API_KEY='local-simulation-for-dialogue-only';
  process.env.OPENAI_FIRST_TURN_ENABLED='1';
  process.env.OPENAI_WEB_GROUNDING_ENABLED='1';
  try{
    globalThis.fetch=async(_,init)=>{calls.push(JSON.parse(String(init?.body)));return Response.json({output_text:JSON.stringify(plan)});};
    const q='Aká je cena dopravy a ako reklamovať toner?';
    const d=await ask(q);
    assert.equal(calls.length,1);assert.equal(calls[0].store,false);
    assert.ok(JSON.parse(calls[0].input).references.length);
    assert.equal(d.advisor.source,'openai-verified-composition');
    assert.match(d.advisor.answer.join(' '),/3,90.*29 €.*reklam/i);
    assert.ok(d.advisor.sources.some((x:any)=>x.url==='/reklamacie'));
    assert.ok(d.advisor.sources.some((x:any)=>x.url==='/doprava-a-platba'));
    assert.deepEqual(d.state.cart,[]);assert.equal(d.action,null);
    globalThis.fetch=async()=>Response.json({output_text:JSON.stringify({...plan,ids:['fake'],price:0.01})});
    assert.equal((await ask('Koľko stojí doprava?')).advisor.faq,'doprava-ceny');
    globalThis.fetch=async()=>{throw Error('offline')};
    assert.equal((await ask('Ako funguje strážca výmeny tonera?')).advisor.faq,'strazca-vymeny');
  } finally {process.env.OPENAI_PRIMARY_ENABLED='0';process.env.OPENAI_ASSISTANT_ENABLED='0';}
});
test('redaction covers URL data, credentials and account references',()=>{
  assert.equal(modelPage('/ucet?token=private#more'),'/ucet');
  assert.equal(modelPage('https://outside.test/x'),'/');
  assert.doesNotMatch(modelText('TM123456 osoba@example.test 0900 111 222 heslo: tajne'),/123456|osoba|0900|tajne/);
  for(const text of ['Je skladom.','Objednávku som potvrdil.','Cena je päť eur.'])assert.equal(safeEducationalAnswer([text]),false);
});
test('educational follow-up uses only the last user topic and a paraphrase selects an existing answer',async()=>{
  process.env.OPENAI_PRIMARY_ENABLED='1';process.env.OPENAI_ASSISTANT_ENABLED='1';
  process.env.OPENAI_CONTEXT_ENABLED='0';process.env.OPENAI_API_KEY='local-model-dialogue-test-only';
  const calls:any[]=[];
  try {
    globalThis.fetch=async(_,init)=>{
      const req=JSON.parse(String(init?.body));calls.push(req);
      const result=req.text.format.name==='verified_composition'
        ?{ids:['kontakt'],followup:-1,confidence:0.98}
        :{status:'answer',confidence:0.99,answer:['Toner je jemný prášok. Atrament je tekutý.']};
      return Response.json({output_text:JSON.stringify(result)});
    };
    const q='Aký je rozdiel medzi tonerom a atramentom?';
    const a=await ask(q);
    assert.equal(a.advisor.source,'openai-primary-advice');
    const b=await ask('Vysvetlite to jednoduchšie.',a.state);
    assert.equal(b.advisor.source,'openai-primary-advice');
    assert.equal(calls.length,2);
    assert.ok(JSON.stringify(calls[1].input).includes(q));
    assert.ok(!JSON.stringify(calls[1].input).includes('jemný prášok'));
    const c=await ask('Kedy vás zastihnem na linke?');
    assert.equal(c.advisor.faq,'kontakt');
    assert.equal(c.advisor.source,'openai-verified-composition');
    assert.match(c.advisor.answer.join(' '),/9:00/);
  }finally{process.env.OPENAI_PRIMARY_ENABLED='0';process.env.OPENAI_ASSISTANT_ENABLED='0';}
});
test('recommendation uses the selected stock item for page costs and the next question',async()=>{
  process.env.OPENAI_ASSISTANT_ENABLED='1';process.env.OPENAI_PRODUCT_RECOMMENDATION_ENABLED='1';
  process.env.OPENAI_API_KEY='local-product-selection-test-only';
  const extra={...products[0],id:980,sku:'TEST-XL',name:'HP W1420A čierny originálny toner',price:24,capacity:'2 000 strán',product_type_key:'original'};
  const previous=globals.__TM_PRODUCTS_FILE_CACHE__;
  globals.__TM_PRODUCTS_FILE_CACHE__={...previous,products:[...products,extra],total:products.length+1,generated_at:'test-2'};
  delete globals.__TM_PUBLIC_PRODUCTS_CACHE__;delete globals.__TM_PRODUCTS_LOOKUP_INDEX__;
  try {
    globalThis.fetch=async()=>Response.json({output_text:JSON.stringify({sku:extra.sku,priceEUR:24,stockStatus:'instock'})});
    const d=await ask('Odporuč mi toner pre HP LaserJet M110w.');
    assert.equal(d.advisor.source,'openai-verified-recommendation');
    assert.match(d.advisor.answer.join(' '),/24,00 €.*1,20/);
    assert.equal(d.state.currentProductId,'980');
    assert.equal(d.state.conversationHistory.at(-1).productReference,'SKU: TEST-XL');
    assert.deepEqual(d.state.cart,[]);assert.equal(d.action,null);
  } finally {
    process.env.OPENAI_ASSISTANT_ENABLED='0';process.env.OPENAI_PRODUCT_RECOMMENDATION_ENABLED='0';
    globals.__TM_PRODUCTS_FILE_CACHE__=previous;
    delete globals.__TM_PUBLIC_PRODUCTS_CACHE__;delete globals.__TM_PRODUCTS_LOOKUP_INDEX__;
  }
});
test('offline follow-ups preserve the reminder subject and the exact item including quantity in words',async()=>{
  const reminder=await ask('Ako funguje strážca výmeny tonera?');
  const stop=await ask('Môžem ho vypnúť?',reminder.state);
  assert.equal(stop.advisor.faq,'strazca-vypnut');
  assert.equal(stop.advisor.sources[0].url,'/ucet/tlaciarne');
  assert.deepEqual(stop.state.cart,[]);
  assert.equal(stop.action,null);
  assert.notEqual((await ask('Môžem ho vypnúť?')).advisor.faq,'strazca-vypnut');
  const first=await ask('HP W1420A');
  const quote=await ask('Koľko stoja dva kusy aj s dopravou?',first.state);
  assert.equal(quote.quote?.sku,'TEST-0');
  assert.equal(quote.quote.quantity,2);
  assert.equal(quote.quote.goodsTotal,32.83);
  assert.ok(quote.quote.options.every((o:any)=>o.total===32.83));
  assert.deepEqual(quote.state.cart,[]);
  assert.equal((await ask('Koľko stoja dva kusy alebo tri kusy s dopravou?',first.state)).quote,null);
  const two=await ask('Aká je cena dopravy a ako reklamovať toner?');
  assert.match(two.advisor.answer.join(' '),/3,90.*reklam/i);
  assert.ok(two.advisor.sources.some((x:any)=>x.url==='/doprava-a-platba'));
});
test('simplification remains useful without an API connection',async()=>{
  const question=await ask('Aký je rozdiel medzi tonerom a valcom?');
  const simple=await ask('Vysvetlite to jednoduchšie.',question.state);
  assert.match(simple.advisor.answer[0],/Toner dodáva prášok.*valec/);
  assert.equal(simple.action,null);
});
