import './ai-grounding-public-pages-loader.mjs';
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifiedChat,conversationalQuestion,chatSources } from '../src/lib/ai-grounding/natural-chat.ts';

const dir=await mkdtemp(join(tmpdir(),'tm-natural-'));
Object.assign(process.env,{TM_PERSISTENT_DATA_DIR:dir,TM_CACHE_DIR:dir,TM_DISABLE_BACKGROUND_WORKERS:'1',
  OPENAI_NATURAL_CHAT_ENABLED:'1',OPENAI_ASSISTANT_ENABLED:'1',OPENAI_PRIMARY_ENABLED:'1',
  OPENAI_WEB_GROUNDING_ENABLED:'1',OPENAI_API_KEY:'synthetic-local-only-test',OPENAI_CONTEXT_ENABLED:'1'});
const {POST}=await import('../src/pages/api/ai-tomas.ts');
const original=globalThis.fetch;
const requests:any[]=[];
let generate:(input:any)=>any=()=>({parts:[]});
globalThis.fetch=async(url,opt)=>{
  if(String(url)!=='https://api.openai.com/v1/responses')throw Error('offline');
  const req=JSON.parse(String(opt?.body));
  requests.push(req);
  return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(generate(JSON.parse(req.input)))}]}]});
};
after(async()=>{globalThis.fetch=original;await rm(dir,{recursive:true,force:true,maxRetries:3});});
async function ask(message:string,state:any={},page='/'){
  const r=await POST({request:new Request('http://localhost/api/ai-tomas',{method:'POST',body:JSON.stringify({message,state,page})})} as any);
  assert.equal(r.status,200);return r.json();
}
test('real website templates and public FAQ load without network',async()=>{
  const {publicPageKnowledge}=await import('../src/lib/ai-grounding/public-pages.ts');
  const docs=publicPageKnowledge();
  assert.equal(new Set(docs.map(x=>x.url)).size,18);
  assert.ok(docs.some(x=>x.url==='/toner-bez-starosti'&&x.text.includes('Vypnúť strážcu')));
  assert.ok(docs.every(x=>!/[{}]|<script/i.test(x.text)));
});
test('original prose follows a new customer preference, with one request per turn',async()=>{
  requests.length=0;
  let input:any;
  const first='Pri dlhších prestávkach by som zvolil laser, pretože atrament môže zasychať.';
  const second='Ak uprednostňujete fotografie, skôr Vám odporúčam atramentovú tlačiareň.';
  generate=d=>{
    input=d;
    const evidence=d.history.length?'Na fotografie je atramentová technológia spravidla vhodnejšia než laser.':'atrament v tlačovej hlave môže pri dlhom nepoužívaní zasychať';
    return {parts:[{source:d.references.findIndex((r:any)=>r.text.includes(evidence)),evidence,text:d.history.length?second:first}]};
  };
  const a=await ask('Tlačím iba občas, čo sa mi oplatí, laser alebo atrament?');
  assert.deepEqual(a.advisor.answer,[first]);
  const b=await ask('A ak budem tlačiť hlavne fotografie?',a.state);
  assert.deepEqual(b.advisor.answer,[second]);
  assert.equal(b.advisor.source,'openai-natural-chat');
  assert.equal(input.history[1].content,first);
  assert.equal(requests.length,2);
  assert.ok(requests.every(x=>x.store===false && x.text.format.name==='tomas_chat'));
  assert.ok(input.references.length<=8 && b.advisor.sources.length);
  assert.equal(b.action,null);assert.deepEqual(b.state.cart,[]);
});
test('model sees public prose but not query string, private turns or checkout data',async()=>{
  requests.length=0;
  generate=d=>{
    const evidence='Tlačidlom „Vypnúť strážcu“ ho môžete ukončiť aj skôr bez odstránenia tlačiarne.';
    return {parts:[{source:d.references.findIndex((r:any)=>r.text.includes(evidence)),evidence,text:'Strážcu môžete vypnúť aj skôr. Tlačiareň Vám zostane uložená.'}]};
  };
  const a=await ask('Ako si vypnem Strážcu výmeny tonera?',{history:[{role:'user',content:'Moje heslo: NIKDY123'},{role:'assistant',content:'Meno: NIKDY321'}],checkoutDraft:{note:'NIKDY999'}},'/toner-bez-starosti?key=NIKDY444');
  assert.equal(a.advisor.source,'openai-natural-chat');
  assert.equal(a.advisor.sources[0].url,'/toner-bez-starosti');
  assert.equal(requests.length,1);assert.doesNotMatch(JSON.stringify(requests),/NIKDY/);
});
test('unsupported references, extra actions, prices and made-up links are rejected',()=>{
  const evidence='Doprava kuriérom GLS alebo DPD stojí 3,90 € s DPH.';
  const refs=[{id:'one',title:'Kuriér',text:evidence,url:'/doprava-a-platba'}];
  const check=(text:string,extra={})=>verifiedChat({parts:[{source:0,evidence,text,...extra}]},refs);
  assert.ok(check('Za kuriéra GLS zaplatíte 3,90 €.'));
  for(const text of ['Za kuriéra zaplatíte 1,90 €.','Kuriér je zdarma.','Kuriér na www.example.sk','Kuriéra som pridal do košíka.','Toner je skladom.','Kuriér <a>','Toner má vyššiu kapacitu.'])assert.equal(check(text),null,text);
  for(const extra of [{action:'ADD_TO_CART'},{source:4},{evidence:'Neexistujúce tvrdenie'}])assert.equal(check(evidence,extra),null);
  for(const q of ['Pridaj TN-2421','Moje heslo je abc','Platba kartou na účet SK12 1234 5678 9012 3456 7890','Potvrď platbu','Môj email je klient@example.org'])assert.equal(conversationalQuestion(q),false);
});
test('rejected content is disclosed and an outage can still show a verified FAQ without a cart action',async()=>{
  for(const fn of [()=>({parts:[{source:90,evidence:'Zlý zdroj',text:'Doprava zdarma.'}]}),()=>{throw Error('offline')}]){
    requests.length=0;generate=fn;
    const d=await ask('Ako funguje strážca výmeny tonera?');
    if(d.conversation.modelStatus==='invalid_response'){
      assert.equal(d.advisor.source,'ai-unavailable');
      assert.doesNotMatch(d.advisor.answer.join(' '),/Doprava zdarma/);
    }else{
      assert.equal(d.conversation.modelStatus,'network_error');
      assert.equal(d.advisor.faq,'strazca-vymeny');
    }
    assert.equal(requests.length,1);assert.equal(d.action,null);assert.deepEqual(d.state.cart,[]);
  }
});
test('inflected phrases find the public procedure, not only the generic printer term',async()=>{
  for(const q of ['Ako uložiť tlačiareň?','Ako si uložím svoju tlačiareň?','Ako si ulozim svoju tlaciaren?']){
    const docs=await chatSources(q,[],'/');
    assert.equal(docs[0].url,'/toner-bez-starosti');
    assert.match(docs[0].text,/Moje tlačiarne/);
    assert.ok(docs.some(x=>x.faq==='registracia-co-uklada'));
  }
  const sources=await chatSources('Ako porovnáte náklady na firemnú tlač?',[],'/');
  assert.ok(sources.some(x=>x.faq==='firemna-kontrola-tlace'));
  assert.ok(sources.some(x=>x.url==='/firemna-tlac'));
});
test('a follow-up on an article can cite the current article, but not a user-supplied path',async()=>{
  const path='/poradna/co-znamena-vytaznost-tonera';
  const docs=await chatSources('Čo to pre mňa znamená?',[],path+'?email=test@example.org');
  assert.equal(docs[0].url,path);
  assert.ok(docs.every(x=>!x.url?.includes('?')));
  const other=await chatSources('Čo to pre mňa znamená?',[],'https://example.org/');
  assert.ok(other.every(x=>!x.url?.includes('example.org')));
});
