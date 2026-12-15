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

test('review candidates are current public source references, not learned customer messages',async()=>{
 const root=await mkdtemp(join(tmpdir(),'tm-knowledge-review-'));
 const old=process.env.TM_PERSISTENT_DATA_DIR;
 process.env.TM_PERSISTENT_DATA_DIR=root;
 try{
  const {proposeKnowledgeReview}=await import('../src/lib/ai-grounding/knowledge-review.ts');
  const changed={...doc,text:'Aktualizovaná verejná odpoveď'};
  const other={...doc,id:'faq:other',title:'Ďalšia otázka'};
  const candidates=await proposeKnowledgeReview([doc,doc,other,{...doc,id:'empty',text:''},{...doc,id:'external',url:'https://example.test'},{...doc,id:'protocol',url:'//example.test'}]);
  assert.deepEqual(candidates.map(x=>x.id),[doc.id,other.id]);
  assert.ok(candidates.every(x=>/^[a-f0-9]{64}$/.test(x.sourceHash)));
  assert.ok(candidates.every(x=>!('text' in x)));
  assert.equal((await proposeKnowledgeReview([doc,other],1)).length,1);
  assert.deepEqual(await proposeKnowledgeReview([doc],0),[]);
  assert.deepEqual(await readApprovedKnowledge([doc]),[]);
  await replaceApprovedKnowledge([doc.id],[doc]);
  assert.deepEqual((await proposeKnowledgeReview([doc,other])).map(x=>x.id),[other.id]);
  assert.deepEqual((await proposeKnowledgeReview([changed])).map(x=>x.id),[doc.id]);
  assert.notEqual((await proposeKnowledgeReview([changed]))[0].sourceHash,candidates[0].sourceHash);
  assert.deepEqual(await readApprovedKnowledge([changed]),[]);
 }finally{
  if(old===undefined)delete process.env.TM_PERSISTENT_DATA_DIR;else process.env.TM_PERSISTENT_DATA_DIR=old;
  await rm(root,{recursive:true,force:true});
 }
});

test('operator approval checks reviewed version and preserves other approvals',async()=>{
 const root=await mkdtemp(join(tmpdir(),'tm-operator-'));const old=process.env.TM_PERSISTENT_DATA_DIR;process.env.TM_PERSISTENT_DATA_DIR=root;
 try{
  const {reviewPublicKnowledge,approveReviewedSources,revokeReviewedSource}=await import('../src/lib/ai-grounding/knowledge-operator.ts');
  const other={...doc,id:'faq:other'};const sources=[doc,other];
  const review=await reviewPublicKnowledge(sources);
  assert.equal(review.candidates.length,2);
  await approveReviewedSources(sources,[review.candidates[0]]);
  await assert.rejects(approveReviewedSources([{...doc,text:'changed'},other],[review.candidates[0]]));
  await approveReviewedSources(sources,[review.candidates[1]]);
  assert.equal((await reviewPublicKnowledge(sources)).approved.length,2);
  await revokeReviewedSource(sources,doc.id);
  assert.deepEqual((await readApprovedKnowledge(sources)).map(x=>x.id),[other.id]);
 }finally{if(old===undefined)delete process.env.TM_PERSISTENT_DATA_DIR;else process.env.TM_PERSISTENT_DATA_DIR=old;await rm(root,{recursive:true,force:true});}
});
