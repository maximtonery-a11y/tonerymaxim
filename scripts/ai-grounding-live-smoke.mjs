// Run only in an isolated server process with its own configured OpenAI key.
// No Woo credentials, customer messages, account access or external orders.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (!process.argv.includes('--live') || !process.env.OPENAI_API_KEY?.trim() || !process.env.OPENAI_MODEL?.trim()) {
  console.error('Vyžaduje sa --live, OPENAI_MODEL a serverový OPENAI_API_KEY. Žiadne volania sa neuskutočnili.');
  process.exit(2);
}
await import('./ai-grounding-public-pages-loader.mjs');
const temp = await mkdtemp(join(tmpdir(),'tm-advice-live-'));
const realFetch=globalThis.fetch;
let calls=0,searches=0,inputTokens=0,outputTokens=0;
try {
  Object.assign(process.env,{
    TM_PERSISTENT_DATA_DIR:temp,TM_CACHE_DIR:temp,TM_DISABLE_BACKGROUND_WORKERS:'1',TM_DISABLE_INDEXNOW:'1',
    OPENAI_NATURAL_CHAT_ENABLED:'1',OPENAI_ASSISTANT_ENABLED:'1',OPENAI_PRIMARY_ENABLED:'1',OPENAI_WEB_GROUNDING_ENABLED:'1',
    OPENAI_GENERAL_KNOWLEDGE_ENABLED:'1',OPENAI_APPROVED_MEMORY_ENABLED:'0',OPENAI_CONTEXT_ENABLED:'0',
    OPENAI_PRODUCT_SHADOW_ENABLED:'0',OPENAI_PRODUCT_RECOMMENDATION_ENABLED:'0'
  });
  globalThis.fetch=async (url,options)=>{
    assert.equal(String(url),'https://api.openai.com/v1/responses');
    assert.equal(JSON.parse(options.body).store,false);
    const request=JSON.parse(options.body);
    assert.equal(request.text.format.name,'tomas_chat');
    assert.ok(++calls<=6);
    const response=await realFetch(url,options);
    const data=await response.clone().json().catch(()=>({}));
    searches+=(data.output||[]).filter(x=>x.type==='function_call').length;
    inputTokens+=data.usage?.input_tokens||0;
    outputTokens+=data.usage?.output_tokens||0;
    console.log('OpenAI HTTP',response.status);
    return response;
  };
  const {POST}=await import('../src/pages/api/ai-tomas.ts');
  let state={};
  for(const [question,patterns] of [
    ['Tlačím doma len pár čiernobielych strán mesačne. Čo sa mi viac oplatí, laser alebo atrament a prečo?',[/laser/i]],
    ['A ak budem tlačiť hlavne fotografie?',[/fotograf/i,/atrament/i]],
    ['Ako si vypnem Strážcu výmeny tonera?',[/vyp/i,/stráž/i]],
  ]) {
    const start=performance.now(),before=calls;
    const res=await POST({request:new Request('http://localhost/api/ai-tomas',{method:'POST',body:JSON.stringify({message:question,state})})});
    const result=await res.json();
    assert.equal(res.status,200);
    assert.equal(result.advisor.source,'openai-natural-chat');
    state=result.state;
    assert.ok(calls-before>=1&&calls-before<=2);
    assert.equal(result.conversation.modelStatus,'ok');
    if(/Strážcu/.test(question))assert.ok(result.advisor.sources.some(source=>source.url==='/toner-bez-starosti'));
    if(!before)assert.doesNotMatch(result.advisor.answer.join(' '),/koľko strán|ako často tlačíte|čiernobielo alebo farebne/i);
    assert.equal(result.action,null);
    assert.deepEqual(result.state.cart,[]);
    for(const pattern of patterns)assert.match(result.advisor.answer.join(' '),pattern);
    console.log('OK',question,Math.round(performance.now()-start),'ms');
  }
  assert.equal(calls,3+searches);
  console.log({calls,searches,inputTokens,outputTokens});
} catch {
  console.error('Test neprešiel. Skontrolujte dostupnosť modelu, rozpočet, časový limit a overenie odpovede.');
  process.exitCode=1;
} finally {
  globalThis.fetch=realFetch;
  await rm(temp,{recursive:true,force:true,maxRetries:3});
}
