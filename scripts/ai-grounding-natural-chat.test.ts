import './ai-grounding-public-pages-loader.mjs';
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chatReply,conversationalQuestion,chatSources } from '../src/lib/ai-grounding/natural-chat.ts';

const dir=await mkdtemp(join(tmpdir(),'tm-natural-'));
Object.assign(process.env,{TM_PERSISTENT_DATA_DIR:dir,TM_CACHE_DIR:dir,TM_DISABLE_BACKGROUND_WORKERS:'1',
  OPENAI_NATURAL_CHAT_ENABLED:'1',OPENAI_ASSISTANT_ENABLED:'1',OPENAI_PRIMARY_ENABLED:'1',
  OPENAI_WEB_GROUNDING_ENABLED:'1',OPENAI_API_KEY:'synthetic-local-only-test',OPENAI_CONTEXT_ENABLED:'1'});
const {POST}=await import('../src/pages/api/ai-tomas.ts');
const original=globalThis.fetch;
const requests:any[]=[];
let generate:(input:any)=>any=()=>({answer:''});
globalThis.fetch=async(url,opt)=>{
  if(String(url)!=='https://api.openai.com/v1/responses')throw Error('offline');
  const req=JSON.parse(String(opt?.body));
  requests.push(req);
  return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(generate({...JSON.parse(req.input.at(-1).content[0].text),question:req.input.at(-1).content[1].text,history:req.input.slice(0,-1)}))}]}]});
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
    return {links:[d.references.findIndex((r:any)=>r.text.includes(evidence))],answer:d.history.length?second:first,offerHuman:false};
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
    return {links:[d.references.findIndex((r:any)=>r.text.includes(evidence))],answer:'Strážcu môžete vypnúť aj skôr. Tlačiareň Vám zostane uložená.',offerHuman:false};
  };
  const a=await ask('Ako si vypnem Strážcu výmeny tonera?',{history:[{role:'user',content:'Moje heslo: NIKDY123'},{role:'assistant',content:'Meno: NIKDY321'}],checkoutDraft:{note:'NIKDY999'}},'/toner-bez-starosti?key=NIKDY444');
  assert.equal(a.advisor.source,'openai-natural-chat');
  assert.equal(a.advisor.sources[0].url,'/toner-bez-starosti');
  assert.equal(requests.length,1);assert.doesNotMatch(JSON.stringify(requests),/NIKDY/);
});
test('only site links are clickable and sensitive or transactional requests stay separate',()=>{
  const refs=[{id:'one',title:'Kuriér',text:'Doprava kuriérom GLS alebo DPD stojí 3,90 € s DPH.',url:'/doprava-a-platba'}];
  const answer='Za kuriéra GLS zaplatíte 3,90 €.';
  for(const links of [null,[],[1234],['https://example.org'],[0]]){
    const d=chatReply(JSON.stringify({answer,links}),refs);
    assert.deepEqual(d?.answer,[answer]);
    assert.deepEqual(d?.sources,links?.[0]===0?[{url:refs[0].url,label:refs[0].title}]:[]);
  }
  for(const q of ['Pridaj TN-2421','Moje heslo je abc','Platba kartou na účet SK12 1234 5678 9012 3456 7890','Potvrď platbu','Môj email je klient@example.org'])assert.equal(conversationalQuestion(q),false);
});
test('missing answer offers support, a disconnected provider can return labelled site information',async()=>{
  for(const fn of [()=>({parts:[{source:90,evidence:'Zlý zdroj',text:'Doprava zdarma.'}]}),()=>{throw Error('offline')}]){
    requests.length=0;generate=fn;
    const d=await ask('Ako funguje strážca výmeny tonera?');
    if(d.conversation.modelStatus==='invalid_response'){
      assert.equal(d.advisor.source,'ai-unavailable');
      assert.doesNotMatch(d.advisor.answer.join(' '),/Doprava zdarma/);
    }else{
      assert.equal(d.conversation.modelStatus,'network_error');
      assert.equal(d.advisor.faq,'strazca-vymeny');assert.equal(d.conversation.naturalChat,'fallback');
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

test('Tomáš reads published delivery terms and support commitments without template code', async () => {
  const {publicPageKnowledge} = await import('../src/lib/ai-grounding/public-pages.ts');
  const docs = publicPageKnowledge();
  const copy = (url:string) => docs.filter(d => d.url === url).map(d => d.text).join(' ');
  const dispatch = docs.find(d => d.url === '/doprava-a-platba' && d.title.endsWith(' – Expedícia a doručenie'));
  assert.match(dispatch?.text || '', /15:00/);
  assert.match(dispatch?.text || '', /1–2 pracovných dní/);
  assert.match(copy('/doprava-a-platba'), /AlzaBox/);
  assert.match(copy('/kontakt'), /najneskôr do 24 hodín/);
  assert.match(copy('/o-nas'), /AI Tomáš/);
  assert.match(copy('/o-nas'), /Po dohode o výmene/);
  assert.doesNotMatch(copy('/o-nas'), /\{service\./);
});

test('combined delivery and email question keeps the response deadline separate from phone hours', async () => {
  const refs = await chatSources('Ak objednám v pracovný deň o 10.00 skladový toner HP W2190X a zaplatím kartou, kedy ho odošlete? Môžem si ho dať do AlzaBoxu a dokedy odpoviete na e-mail?', [], '/', true);
  assert.ok(refs.some(r => r.text.includes('AlzaBox')));
  assert.ok(refs.some(r => r.text.includes('15:00') && r.text.includes('odoslaní')));
  const contact = refs.find(r => r.faq === 'kontakt');
  assert.match(contact?.text || '', /Telefonicky.*9:00 do 15:00/);
  assert.match(contact?.text || '', /info@tonerymaxim.sk.*najneskôr do 24 hodín/);
});
