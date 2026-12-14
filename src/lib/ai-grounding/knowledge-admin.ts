import { timingSafeEqual } from 'node:crypto';
import { isStrongSecret } from '../secret-validation.ts';
import { reviewPublicKnowledge, approveReviewedSources, revokeReviewedSource } from './knowledge-operator.ts';
import type { ApprovedKnowledge } from './approved-memory.ts';
import { readKnowledgeScan, runKnowledgeScan } from './knowledge-scan.ts';
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}});
let mutation=Promise.resolve();
export async function handleKnowledgeAdmin(request:Request,loadSources:()=>ApprovedKnowledge[],secret:string):Promise<Response>{
 const supplied=request.headers.get('x-tm-admin-key')||'';
 const a=Buffer.from(secret),b=Buffer.from(supplied);
 if(!isStrongSecret(secret,24)||a.length!==b.length||!timingSafeEqual(a,b))return json({ok:false,error:'Unauthorized'},401);
 if(request.method!=='GET'&&request.method!=='POST')return json({ok:false},405);
 if(request.method==='GET'){
  try{const sources=loadSources();const review=await reviewPublicKnowledge(sources);const byId=new Map(sources.map(s=>[s.id,s]));
   const scan=await readKnowledgeScan();
   return json({ok:true,total:sources.length,approved:review.approved,candidates:review.candidates.map(c=>({...c,text:byId.get(c.id)?.text||''})),scan:scan?{checkedAt:scan.checkedAt,total:scan.total,added:scan.added,changed:scan.changed,removed:scan.removed}:null});
  }catch{return json({ok:false,error:'Knowledge unavailable'},503);}
 }
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return json({ok:false,error:'JSON required'},415);
 let body:any;
 try{
  const reader=request.body?.getReader();if(!reader)return json({ok:false},400);
  const chunks:Uint8Array[]=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>32768){await reader.cancel();return json({ok:false},413);}chunks.push(value);}
  body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }catch{return json({ok:false,error:'Invalid body'},400);}
 if(!body||typeof body!=='object'||Array.isArray(body))return json({ok:false},400);
 if(body.action==='approve'){
  if(!Array.isArray(body.reviewed)||!body.reviewed.length||body.reviewed.length>250||!body.reviewed.every((x:any)=>x&&typeof x.id==='string'&&x.id.length<=180&&typeof x.sourceHash==='string'&&/^[a-f0-9]{64}$/.test(x.sourceHash)))return json({ok:false},400);
 }else if(body.action==='revoke'){if(typeof body.id!=='string'||body.id.length>180)return json({ok:false},400);}
 else if(body.action!=='scan') return json({ok:false},400);
 // Serialize operator mutations inside this server process; no public/model writes.
 const work=mutation.then(async()=>{const sources=loadSources();if(body.action==='approve')await approveReviewedSources(sources,body.reviewed);else if(body.action==='revoke')await revokeReviewedSource(sources,body.id);else await runKnowledgeScan(()=>sources);});
 mutation=work.catch(()=>{});
 try{await work;return json({ok:true});}catch{return json({ok:false,error:'Review conflict or storage unavailable'},409);}
}
