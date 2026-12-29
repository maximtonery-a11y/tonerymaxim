import { open } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { decryptPrivateLine, TM_DATA_ROOT } from './secure-persistence.ts';
import { TM_CACHE_ROOT } from './runtime-paths.ts';

const MAX_FILE_BYTES=4*1024*1024;
const MAX_ROWS=25_000;
const dayFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Bratislava'});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Row=Record<string,unknown>;
type Scan={requestedFile:boolean;files:number;readable:number;unreadable:number;limited:boolean;unavailable:boolean};
function dateValid(date:string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T12:00Z'))&&new Date(Date.parse(date+'T12:00Z')).toISOString().slice(0,10)===date;
}
function next(date:string){return new Date(Date.parse(date+'T12:00Z')+86400000).toISOString().slice(0,10);}
async function scan(dir:string,date:string,receive:(row:Row)=>void):Promise<Scan>{
  const coverage:Scan={requestedFile:false,files:0,readable:0,unreadable:0,limited:false,unavailable:false};
  for(const day of [date,next(date)]){
    let file;
    try{file=await open(join(dir,day+'.jsonl'),'r');}
    catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')coverage.unavailable=true;continue;}
    try{
      coverage.files++;if(day===date)coverage.requestedFile=true;
      const size=(await file.stat()).size;
      if(size>MAX_FILE_BYTES){coverage.limited=true;continue;}
      if(size===0)continue;
      const input=file.createReadStream({start:0,end:size-1,autoClose:false,encoding:'utf8'});
      const lines=createInterface({input,crlfDelay:Infinity});
      try{
        for await(const line of lines){
          if(!line)continue;
          if(coverage.readable+coverage.unreadable>=MAX_ROWS){coverage.limited=true;break;}
          try{
            const plain=decryptPrivateLine(line);
            if(!plain||plain===line)throw Error('invalid');
            const row=JSON.parse(plain) as Row;
            if(!row||typeof row.time!=='number'||!Number.isFinite(row.time))throw Error('invalid row');
            receive(row);coverage.readable++;
          }catch{coverage.unreadable++;}
        }
      }finally{lines.close();input.destroy();}
    }catch{coverage.unavailable=true;}
    finally{await file.close().catch(()=>{});}
  }
  return coverage;
}
function status(s:Scan){return s.unavailable?'unavailable':s.limited||s.unreadable?'partial':s.requestedFile?'observed':'no_recorded_file';}
export async function readAuxiliaryAnalytics(date:string,includeOwner=false,root=TM_DATA_ROOT,cacheRoot=TM_CACHE_ROOT){
  if(!dateValid(date))return {status:'invalid_date'};
  // Same existing encrypted sources; no mkdir, cleanup, writes or read-side
  // retention changes. Read only requested day plus next day's late outcomes.
  const starts=new Map<string,number>(), results=new Map<string,number>();
  const photoCoverage=await scan(join(root,'photo-metrics'),date,r=>{
    if(typeof r.id!=='string'||!uuid.test(r.id)||typeof r.time!=='number')return;
    if(r.step==='start'&&dayFormat.format(r.time)===date&&!starts.has(r.id))starts.set(r.id,r.time);
    if(r.step==='offers'&&!results.has(r.id))results.set(r.id,r.time);
  });
  let withResults=0;for(const [id,time] of starts)if(results.has(id)&&Math.abs(results.get(id)!-time)<=31*60_000)withResults++;
  const questions=new Map<string,{time:number;test:boolean}>(),answers=new Map<string,{status:string;test:boolean}>(),feedback=new Map<string,string>(),products=new Set<string>();
  let handoffs=0;
  const aiCoverage=await scan(join(root,'ai','response-audit'),date,r=>{
    if(typeof r.turn!=='string'||!uuid.test(r.turn)||typeof r.time!=='number'||typeof r.test!=='boolean'||(!includeOwner&&r.test))return;
    const inDay=dayFormat.format(r.time)===date;
    if(r.type==='question'&&inDay&&!questions.has(r.turn))questions.set(r.turn,{time:r.time,test:r.test});
    if(r.type==='answer'&&!answers.has(r.turn))answers.set(r.turn,{status:['answered','uncertain','error'].includes(String(r.status))?String(r.status):'unknown',test:r.test});
    if(r.type==='product_results')products.add(r.turn);
    if(r.type==='handoff_sent'&&inDay)handoffs++;
    if(r.type==='feedback'&&inDay&&!feedback.has(r.turn)&&(r.vote==='up'||r.vote==='down'))feedback.set(r.turn,r.vote);
  });
  const ai={questions:questions.size,answered:0,uncertain:0,errors:0,unknownAnswerStatus:0,noRecordedAnswer:0,withProducts:0,helpful:0,unhelpful:0,handoffs};
  for(const [id,q] of questions){const a=answers.get(id);if(!a||a.test!==q.test)ai.noRecordedAnswer++;else if(a.status==='answered')ai.answered++;else if(a.status==='uncertain')ai.uncertain++;else if(a.status==='error')ai.errors++;else ai.unknownAnswerStatus++;if(products.has(id))ai.withProducts++;}
  for(const vote of feedback.values())if(vote==='up')ai.helpful++;else ai.unhelpful++;
  return {
    date,
    checkoutServer:await checkoutServerSummary(date,cacheRoot),
    photo:{status:status(photoCoverage),attempts:starts.size,withResults,withoutRecordedResult:starts.size-withResults,ownerTestsNotSeparated:true,coverage:photoCoverage},
    aiTomas:{status:status(aiCoverage),...ai,includeOwner,coverage:aiCoverage},
  };
}

// Existing profiler contains recent *request* samples, not visit counts. Never
// return IDs, context, extra, raw errors or customer field values.
async function checkoutServerSummary(date:string,cacheRoot:string){
  let file;
  try{file=await open(join(cacheRoot,'checkout-profiler.json'),'r');}
  catch(e){return {status:(e as NodeJS.ErrnoException).code==='ENOENT'?'no_recorded_file':'unavailable',samples:0};}
  try{
    const size=(await file.stat()).size;
    if(size>MAX_FILE_BYTES)return {status:'partial',samples:0,limited:true};
    const buf=Buffer.alloc(size);
    const {bytesRead}=await file.read(buf,0,size,0);
    const parsed:unknown=JSON.parse(buf.subarray(0,bytesRead).toString('utf8'));
    if(!Array.isArray(parsed))return {status:'unavailable',samples:0};
    const durations:number[]=[];let samples=0,successful=0,failed=0;
    for(const row of parsed.slice(0,200)){
      if(!row||typeof row.ts!=='string'||!Number.isFinite(Date.parse(row.ts))||dayFormat.format(new Date(row.ts))!==date)continue;
      samples++;if(row.ok===true)successful++;else if(row.ok===false)failed++;
      if(typeof row.totalMs==='number'&&Number.isFinite(row.totalMs)&&row.totalMs>=0)durations.push(row.totalMs);
    }
    durations.sort((a,b)=>a-b);
    return {status:'observed',samples,successful,failed,p50Ms:durations.length?Math.round(durations[Math.ceil(durations.length*.5)-1]):null,p95Ms:durations.length?Math.round(durations[Math.ceil(durations.length*.95)-1]):null,ownerTestsNotSeparated:true,coverage:'last_200_checkout_profiler_requests'};
  }catch{return {status:'unavailable',samples:0};}
  finally{await file.close().catch(()=>{});}
}
