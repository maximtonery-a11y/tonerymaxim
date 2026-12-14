// Persistent, operator-approved public knowledge only. No chat logs or model writes.
import { readFile, mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { portableStoragePath } from '../runtime-paths.ts';

export type ApprovedKnowledge = {id:string;title:string;text:string;url:string;kind:'page'};
type RecordEntry = {id:string;sourceHash:string;approvedAt:string};
const MAX_ENTRIES=250, MAX_BYTES=128000;
const validId=(v:unknown):v is string=>typeof v==='string' && /^[a-zA-Z0-9:/_-]{1,180}$/.test(v);
const validHash=(v:unknown):v is string=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
import { createHash } from 'node:crypto';
export function knowledgeHash(doc:ApprovedKnowledge) {
 return createHash('sha256').update(JSON.stringify([doc.id,doc.title,doc.text,doc.url])).digest('hex');
}
function root(){const path=portableStoragePath(process.env.TM_PERSISTENT_DATA_DIR);return path?join(resolve(path),'ai-tomas-knowledge'):null;}
function parse(raw:string):RecordEntry[]{
 if(Buffer.byteLength(raw)>MAX_BYTES)return [];
 const value=JSON.parse(raw);
 if(value?.version!==1||!Array.isArray(value.entries)||value.entries.length>MAX_ENTRIES)return [];
 const seen=new Set<string>();
 for(const e of value.entries){
  if(!e||!validId(e.id)||!validHash(e.sourceHash)||typeof e.approvedAt!=='string'||!Number.isFinite(Date.parse(e.approvedAt))||seen.has(e.id))return [];
  seen.add(e.id);
 }
 return value.entries;
}
// Approvals are references to current public facts, never free-form learned text.
// A source edit or deletion invalidates the approval automatically.
export async function readApprovedKnowledge(sources:readonly ApprovedKnowledge[]):Promise<ApprovedKnowledge[]>{
 const dir=root();if(!dir)return [];
 try{
  const entries=parse(await readFile(join(dir,'approved.json'),'utf8'));
  const byId=new Map(sources.map(s=>[s.id,s]));
  return entries.flatMap(e=>{const doc=byId.get(e.id);return doc&&knowledgeHash(doc)===e.sourceHash?[doc]:[];});
 }catch{return [];}
}
// Operator-only helper; not exposed through any HTTP endpoint or model tool.
// Replace full approval set atomically; callers must supply current public sources.
export async function replaceApprovedKnowledge(ids:readonly string[],sources:readonly ApprovedKnowledge[]):Promise<void>{
 const dir=root();if(!dir)throw Error('Persistent knowledge volume not configured');
 if(ids.length>MAX_ENTRIES||new Set(ids).size!==ids.length)throw Error('Invalid approval set');
 const byId=new Map(sources.map(s=>[s.id,s]));
 const entries=ids.map(id=>{const doc=byId.get(id);if(!validId(id)||!doc)throw Error('Unknown public source');return {id,sourceHash:knowledgeHash(doc),approvedAt:new Date().toISOString()};});
 const payload=JSON.stringify({version:1,entries});
 if(Buffer.byteLength(payload)>MAX_BYTES)throw Error('Approval set too large');
 await mkdir(dir,{recursive:true,mode:0o700});
 const temp=join(dir,randomUUID()+'.tmp');
 try{await writeFile(temp,payload,{mode:0o600,flag:'wx'});await rename(temp,join(dir,'approved.json'));}
 finally{await rm(temp,{force:true});}
}
