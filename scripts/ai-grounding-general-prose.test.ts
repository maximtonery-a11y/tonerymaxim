import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAssistantAnswer } from '../src/lib/aiSalesAssistant.ts';

test('general technology prose uses GPT only when enabled and retains the local answer on rejection',async()=>{
 const originalFetch=globalThis.fetch;
 const keys=['OPENAI_API_KEY','OPENAI_ASSISTANT_ENABLED','OPENAI_ADVICE_PRIMARY_ENABLED','OPENAI_WEB_GROUNDING_ENABLED','OPENAI_GENERAL_KNOWLEDGE_ENABLED'] as const;
 const old=keys.map(k=>process.env[k]);
 const question='Aká je tanková tlačiareň?';
 let calls=0;
 const generated=['Tanková tlačiareň používa dopĺňateľné zásobníky atramentu.'];
 try{
  process.env.OPENAI_API_KEY='offline-synthetic-prose-test-key';
  process.env.OPENAI_ASSISTANT_ENABLED='1';
  process.env.OPENAI_WEB_GROUNDING_ENABLED='0';
  process.env.OPENAI_GENERAL_KNOWLEDGE_ENABLED='1';
  process.env.OPENAI_ADVICE_PRIMARY_ENABLED='0';
  globalThis.fetch=async()=>{calls++;throw new Error('unexpected network');};
  const fallback=await buildAssistantAnswer(question);
  assert.equal(fallback.faq,'typy-tlaciarni-prehlad');
  assert.equal(calls,0);
  process.env.OPENAI_ADVICE_PRIMARY_ENABLED='1';
  globalThis.fetch=async(url,init)=>{
   calls++;assert.equal(String(url),'https://api.openai.com/v1/responses');
   const body=JSON.parse(String(init?.body));
   assert.equal(body.store,false);
   assert.match(body.instructions,/Atrament sa dolieva/);
   return Response.json({output_text:JSON.stringify({status:'answer',answer:generated,confidence:0.99})});
  };
  const result=await buildAssistantAnswer(question);
  assert.deepEqual(result.answer,generated);
  assert.deepEqual(result.products,[]);
  assert.equal(calls,1);
  for(const answer of [['Cena je 10 €'],['Pozrite https://example.test'],['Vykonajte reset']]){
   globalThis.fetch=async()=>Response.json({output_text:JSON.stringify({status:'answer',answer,confidence:0.99})});
   assert.deepEqual((await buildAssistantAnswer(question)).answer,fallback.answer);
  }
  globalThis.fetch=async()=>{throw new Error('offline');};
  assert.deepEqual((await buildAssistantAnswer(question)).answer,fallback.answer);
 }finally{globalThis.fetch=originalFetch;keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];});}
});
