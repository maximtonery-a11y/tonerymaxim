import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleKnowledgeAdmin } from '../src/lib/ai-grounding/knowledge-admin.ts';
const secret='synthetic-admin-fixture-7Qp9vX2m4r8T';
const doc={id:'faq:fixture',title:'Verejná otázka',text:'Verejná odpoveď',url:'/faq',kind:'page' as const};
test('admin requires header, rejects stale revisions, approves and revokes',async()=>{
 const root=await mkdtemp(join(tmpdir(),'tm-knowledge-admin-'));
 const old=process.env.TM_PERSISTENT_DATA_DIR;process.env.TM_PERSISTENT_DATA_DIR=root;
 let sources=[doc];let reads=0;
 const call=(method:string,key:string,body?:unknown)=>handleKnowledgeAdmin(new Request('https://example.test/api/admin/ai-knowledge',{method,headers:{'x-tm-admin-key':key,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),()=>{reads++;return sources;},secret);
 try{
  assert.equal((await call('GET','')).status,401);assert.equal(reads,0);
  assert.equal((await call('POST','wrong',{action:'revoke',id:doc.id})).status,401);assert.equal(reads,0);
  const response=await call('GET',secret);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  const review=await response.json();const candidate=review.candidates[0];assert.equal(candidate.text,doc.text);
  assert.equal((await call('POST',secret,{action:'approve',reviewed:[{id:doc.id,sourceHash:'0'.repeat(64)}]})).status,409);
  assert.equal((await call('POST',secret,{action:'approve',reviewed:[candidate]})).status,200);
  assert.equal((await (await call('GET',secret)).json()).approved.length,1);
  sources=[{...doc,text:'Zmenený obsah'}];
  assert.equal((await call('POST',secret,{action:'approve',reviewed:[candidate]})).status,409);
  const next=(await (await call('GET',secret)).json()).candidates[0];
  assert.equal((await call('POST',secret,{action:'approve',reviewed:[next]})).status,200);
  assert.equal((await call('POST',secret,{action:'revoke',id:doc.id})).status,200);
  assert.equal((await (await call('GET',secret)).json()).approved.length,0);
  assert.equal((await call('POST',secret,{action:'arbitrary'})).status,400);
  assert.equal((await call('POST',secret,{action:'revoke',id:'x'.repeat(33000)})).status,413);
 }finally{if(old===undefined)delete process.env.TM_PERSISTENT_DATA_DIR;else process.env.TM_PERSISTENT_DATA_DIR=old;await rm(root,{recursive:true,force:true});}
});
