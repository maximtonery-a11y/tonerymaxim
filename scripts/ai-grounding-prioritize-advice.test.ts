import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAdviceOrder, prioritizeDiagnosticAdvice } from '../src/lib/ai-grounding/prioritize-advice.ts';
const lines=['Originálny toner.','Kompatibilný toner.','Renovovaný toner.'];
test('model can reorder but cannot omit, duplicate or invent advice',()=>{
 assert.deepEqual(validateAdviceOrder([2,0,1],lines),[lines[2],lines[0],lines[1]]);
 for(const invalid of [[0,0,1],[0,1],[0,1,3],[0,1,'2'],[0,1,1.5],null,{order:[0,1,2]}]) assert.equal(validateAdviceOrder(invalid,lines),null);
});
test('provider integration keeps customer input private and falls back on invalid output',async()=>{
 const originalFetch=globalThis.fetch;
 const keys=['OPENAI_API_KEY','OPENAI_ASSISTANT_ENABLED','OPENAI_MODEL'] as const;
 const old=keys.map(k=>process.env[k]);
 try{
  process.env.OPENAI_API_KEY='offline-synthetic-advice-test-key';process.env.OPENAI_ASSISTANT_ENABLED='1';process.env.OPENAI_MODEL='test-model';
  globalThis.fetch=async(_url,init)=>{
   const body=JSON.parse(String(init?.body));assert.equal(body.store,false);assert.equal(body.model,'test-model');
   assert.doesNotMatch(JSON.stringify(body),/customer@example/);
   assert.deepEqual(JSON.parse(body.input).map((x:{line:string})=>x.line),lines);
   return Response.json({output_text:JSON.stringify({order:[2,1,0]})});
  };
  assert.deepEqual(await prioritizeDiagnosticAdvice('customer@example.test',lines),[...lines].reverse());
  globalThis.fetch=async()=>Response.json({output_text:JSON.stringify({order:[0,0,1]})});
  assert.equal(await prioritizeDiagnosticAdvice('',lines),null);
  globalThis.fetch=async()=>{throw new Error('offline');};
  assert.equal(await prioritizeDiagnosticAdvice('',lines),null);
  process.env.OPENAI_ASSISTANT_ENABLED='0';let called=false;
  globalThis.fetch=async()=>{called=true;throw new Error('unexpected');};
  assert.equal(await prioritizeDiagnosticAdvice('',lines),null);assert.equal(called,false);
 }finally{globalThis.fetch=originalFetch;keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];});}
});
