import { mkdir, readFile, writeFile, rename, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { portableStoragePath } from '../runtime-paths.ts';
import { knowledgeHash, type ApprovedKnowledge } from './approved-memory.ts';
const MAX=2000, MAX_BYTES=512000;
type Entry={id:string;hash:string};
export type KnowledgeScan={version:1;checkedAt:string;total:number;added:string[];changed:string[];removed:string[];entries:Entry[]};
function directory(){const root=portableStoragePath(process.env.TM_PERSISTENT_DATA_DIR);return root?join(resolve(root),'ai-tomas-knowledge'):null;}
export async function readKnowledgeScan():Promise<KnowledgeScan|null>{
 const dir=directory();if(!dir)return null;
 try{const file=join(dir,'scan.json');if((await stat(file)).size>MAX_BYTES)return null;const p=JSON.parse(await readFile(file,'utf8'));
 if(p?.version!==1||!Number.isFinite(Date.parse(p.checkedAt))||!Array.isArray(p.entries)||p.entries.length>MAX||p.total!==p.entries.length||!p.entries.every((e:any)=>typeof e.id==='string'&&e.id.length<=180&&/^[a-f0-9]{64}$/.test(e.hash))||new Set(p.entries.map((e:Entry)=>e.id)).size!==p.entries.length||!['added','changed','removed'].every(k=>Array.isArray(p[k])&&p[k].length<=MAX&&p[k].every((v:unknown)=>typeof v==='string'&&v.length<=180)))return null;
 return p as KnowledgeScan;}catch{return null;}
}
export async function scanKnowledge(sources:readonly ApprovedKnowledge[],now=new Date()):Promise<KnowledgeScan>{
 const dir=directory();if(!dir)throw Error('Persistent knowledge volume not configured');
 if(!sources.length||sources.length>MAX||new Set(sources.map(s=>s.id)).size!==sources.length||sources.some(s=>!s.id||s.id.length>180||!s.text.trim()))throw Error('Invalid public source registry');
 const previous=await readKnowledgeScan();
 const before=new Map(previous?.entries.map(e=>[e.id,e.hash])||[]);
 const entries=sources.map(s=>({id:s.id,hash:knowledgeHash(s)})).sort((a,b)=>a.id.localeCompare(b.id));
 const current=new Set(entries.map(e=>e.id));
 const scan:KnowledgeScan={version:1,checkedAt:now.toISOString(),total:entries.length,added:entries.filter(e=>!before.has(e.id)).map(e=>e.id),changed:entries.filter(e=>before.has(e.id)&&before.get(e.id)!==e.hash).map(e=>e.id),removed:[...before.keys()].filter(id=>!current.has(id)),entries};
 const payload=JSON.stringify(scan);if(Buffer.byteLength(payload)>MAX_BYTES)throw Error('Registry exceeds limit');
 await mkdir(dir,{recursive:true,mode:0o700});const tmp=join(dir,randomUUID()+'.tmp');
 try{await writeFile(tmp,payload,{mode:0o600,flag:'wx'});await rename(tmp,join(dir,'scan.json'));}finally{await rm(tmp,{force:true});}
 return scan;
}
let running:Promise<KnowledgeScan>|null=null;
export function runKnowledgeScan(load:()=>ApprovedKnowledge[]){
 if(!running)running=Promise.resolve().then(()=>scanKnowledge(load())).finally(()=>{running=null;});
 return running;
}
let started=false;
export function startKnowledgeScanner(load:()=>ApprovedKnowledge[]){
 if(started||process.env.TM_DISABLE_BACKGROUND_WORKERS==='1'||process.env.OPENAI_KNOWLEDGE_SCAN_ENABLED!=='1'||!directory())return;
 started=true;
 const tick=()=>{void runKnowledgeScan(load).catch(()=>console.warn('[AI knowledge] source scan failed'));};
 tick();setInterval(tick,24*60*60*1000).unref();
}
