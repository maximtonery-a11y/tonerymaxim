import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readApprovedKnowledge, replaceApprovedKnowledge } from '../src/lib/ai-grounding/approved-memory.ts';
const doc={id:'faq:fixture',title:'Verejná otázka',text:'Verejná odpoveď',url:'/faq',kind:'page' as const};
test('approved memory persists, rejects unknown sources, invalidates changed knowledge and fails closed',async()=>{
 const root=await mkdtemp(join(tmpdir(),'tm-approved-'));
 const old=process.env.TM_PERSISTENT_DATA_DIR;
 process.env.TM_PERSISTENT_DATA_DIR=root;
 try{
  assert.deepEqual(await readApprovedKnowledge([doc]),[]);
  await replaceApprovedKnowledge([doc.id],[doc]);
  assert.deepEqual(await readApprovedKnowledge([doc]),[doc]);
  const path=join(root,'ai-tomas-knowledge','approved.json');
  assert.doesNotMatch(await readFile(path,'utf8'),/Verejná odpoveď/);
  assert.deepEqual(await readApprovedKnowledge([{...doc,text:'Zmenený zdroj'}]),[]);
  assert.deepEqual(await readApprovedKnowledge([]),[]);
  await assert.rejects(replaceApprovedKnowledge(['unknown'],[doc]));
  await assert.rejects(replaceApprovedKnowledge([doc.id,doc.id],[doc]));
  assert.deepEqual(await readApprovedKnowledge([doc]),[doc]);
  await writeFile(path,'invalid json');
  assert.deepEqual(await readApprovedKnowledge([doc]),[]);
  await replaceApprovedKnowledge([],[doc]);
  assert.deepEqual(await readApprovedKnowledge([doc]),[]);
 }finally{
  if(old===undefined)delete process.env.TM_PERSISTENT_DATA_DIR;else process.env.TM_PERSISTENT_DATA_DIR=old;
  await rm(root,{recursive:true,force:true});
 }
});
