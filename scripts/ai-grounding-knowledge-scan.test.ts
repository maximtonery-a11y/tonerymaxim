import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {scanKnowledge,readKnowledgeScan,runKnowledgeScan} from '../src/lib/ai-grounding/knowledge-scan.ts';
import {replaceApprovedKnowledge,readApprovedKnowledge} from '../src/lib/ai-grounding/approved-memory.ts';
const a={id:'faq:a',title:'Verejný zdroj A',text:'Pôvodný text',url:'/faq',kind:'page' as const};
const b={...a,id:'faq:b'};const c={...a,id:'faq:c'};
test('revision scans detect additions edits deletions and never modify approval memory',async()=>{
 const root=await mkdtemp(join(tmpdir(),'tm-knowledge-scan-'));const old=process.env.TM_PERSISTENT_DATA_DIR;process.env.TM_PERSISTENT_DATA_DIR=root;
 try{
  assert.equal(await readKnowledgeScan(),null);
  const first=await scanKnowledge([a,b]);assert.deepEqual(first.added,[a.id,b.id]);
  await replaceApprovedKnowledge([a.id],[a,b]);
  const path=join(root,'ai-tomas-knowledge','approved.json');const before=await readFile(path,'utf8');
  const changed={...a,text:'Aktualizovaný text'};
  const second=await scanKnowledge([changed,c]);
  assert.deepEqual(second.changed,[a.id]);assert.deepEqual(second.added,[c.id]);assert.deepEqual(second.removed,[b.id]);
  assert.deepEqual(await readKnowledgeScan(),second);
  assert.equal(await readFile(path,'utf8'),before);assert.deepEqual(await readApprovedKnowledge([changed,c]),[]);
  await assert.rejects(scanKnowledge([]));await assert.rejects(scanKnowledge([a,a]));
  assert.deepEqual(await readKnowledgeScan(),second);
  let calls=0;const load=()=>{calls++;return [changed,c];};
  const [x,y]=await Promise.all([runKnowledgeScan(load),runKnowledgeScan(load)]);
  assert.deepEqual(x,y);assert.equal(calls,1);assert.deepEqual(x.changed,[]);
  await writeFile(join(root,'ai-tomas-knowledge','scan.json'),'bad json');assert.equal(await readKnowledgeScan(),null);
 }finally{if(old===undefined)delete process.env.TM_PERSISTENT_DATA_DIR;else process.env.TM_PERSISTENT_DATA_DIR=old;await rm(root,{recursive:true,force:true});}
});
