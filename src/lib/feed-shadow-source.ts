import { DISCOVERY_BENEFITS } from "./discovery-benefits.ts";
import { MAXIM_GUARANTEE_ACTIVE } from "./maxim-guarantee.ts";
import { MAXIM_GUARANTEE_CURRENT } from "./maxim-guarantee-copy.ts";
import { createHash, randomUUID } from 'node:crypto';
import { mkdir,open,rename,rm,writeFile,readFile,lstat,readdir } from 'node:fs/promises';
import path from 'node:path';
import type { TmProduct } from './tm-products-cache.ts';
import { masterFeedRecord } from './feed-master.ts';
import { productDelivery } from './product-delivery.ts';
import type { FeedEvidence } from './feed-shadow-evidence.ts';

type SourceInput={products:TmProduct[],hydrate?:(p:TmProduct)=>Promise<TmProduct>,generatedAt:string,reportedTotal:number,consistent:boolean,evidence:Map<string,FeedEvidence>};
// Private, atomic source export. No URL/endpoint, no Woo writes, no child process.
export async function writeFeedShadowSource(root:string,input:SourceInput) {
  if(!path.isAbsolute(root)) throw new Error('Shadow source directory must be absolute.');
  const at=new Date(input.generatedAt);
  if(!Number.isFinite(at.getTime()) || !input.consistent || !input.reportedTotal || input.products.length!==input.reportedTotal || input.evidence.size!==input.reportedTotal) throw new Error('Incomplete or inconsistent Woo generation; keep last source.');
  const ids=new Set<string>(),skus=new Set<string>();
  for(const p of input.products){
    const id=String(p.id??''),sku=String(p.sku??'').trim(),e=input.evidence.get(id);
    if(!id||ids.has(id)||!e||!e.published||e.sku!==sku||!sku||skus.has(sku))throw new Error('Invalid Woo identity in shadow source.');
    ids.add(id);skus.add(sku);
  }
  await mkdir(root,{recursive:true,mode:0o700});
  const rootStat=await lstat(root);
  if(!rootStat.isDirectory() || rootStat.isSymbolicLink() || (rootStat.mode & 0o077)!==0) throw new Error("Feed source must be a private 0700 directory");
  // A second process may see an earlier cache generation; serialize pointer writers.
  const lock=path.join(root,'.source-write-lock');
  await mkdir(lock,{mode:0o700});
  try {
  const oldPointer=path.join(root,'current-source.json');
  try{
    const old=JSON.parse(await readFile(oldPointer,'utf8'));
    if(Date.parse(old.generated_at)>=at.getTime())return {status:'unchanged'};
  }catch(error:any){if(error?.code!=='ENOENT')throw error;}
  const token=at.toISOString().replace(/[^0-9]/g,'')+'-'+randomUUID();
  const staging=path.join(root,'.source-'+token),target=path.join(root,'source-'+token);
  await mkdir(staging,{mode:0o700});
  let stream:Awaited<ReturnType<typeof open>>|undefined;
  const empty:string[]=[];let count=0;const hash=createHash('sha256');
  try{
    stream=await open(path.join(staging,'records.jsonl'),'wx',0o600);
    for(const compact of input.products){
      const p=input.hydrate?await input.hydrate(compact):compact;
      const e=input.evidence.get(String(p.id))!;
      const record=masterFeedRecord(p);
      const delivery=productDelivery(p, undefined, input.generatedAt);
      // A product with no price does not become an offer. Preserve a reason for every ID.
      if(!Number.isFinite(record.price)||record.price<0.01||!record.slug||!record.title){empty.push(e.id+':missing_price_or_identity');continue;}
      // These match the storefront's exclusion of internal renovation services.
      const desc=String(p.name||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
      if(desc.includes('sluzba renovacia')){empty.push(e.id+':internal_renovation_service');continue;}
      const line=JSON.stringify({record,delivery,e,stockStatus:String(p.stock_status||''),rawGtin:String(p.gtin||''),sourceGeneration:input.generatedAt})+'\n';
      hash.update(line);await stream.write(line);count++;
    }
    await stream.sync();await stream.close();stream=undefined;
    const manifest={schema:1,discovery_benefits:DISCOVERY_BENEFITS,maxim_guarantee_version:MAXIM_GUARANTEE_ACTIVE?MAXIM_GUARANTEE_CURRENT.version:'',generated_at:input.generatedAt,woo_total:input.reportedTotal,record_count:count,excluded_woo_ids:empty,sha256:hash.digest('hex'),mode:'shadow_only'};
    await writeFile(path.join(staging,'manifest.json'),JSON.stringify(manifest),{mode:0o600,flag:'wx'});
    await rename(staging,target);
    // Compare again before pointer flip: a delayed older job cannot replace newer.
    try{const before=JSON.parse(await readFile(oldPointer,'utf8'));if(Date.parse(before.generated_at)>=at.getTime())return {status:'newer_source_retained'};}catch(e:any){if(e?.code!=='ENOENT')throw e;}
    const pointer=path.join(root,'.pointer-'+token);
    await writeFile(pointer,JSON.stringify({generation:path.basename(target),generated_at:input.generatedAt,maxim_guarantee_version:manifest.maxim_guarantee_version,manifest_sha256:createHash('sha256').update(JSON.stringify(manifest)).digest('hex')}),{mode:0o600,flag:'wx'});
    await rename(pointer,oldPointer);
    // Bound disk usage; only derived generations older than 48h can expire,
    // keeping the latest three and never touching external/source files.
    try {
    const generations=(await readdir(root)).filter(name=>/^source-\d{17}-[0-9a-f-]{36}$/.test(name)).sort().reverse();
    for(const name of generations.slice(3)){
      const dir=path.join(root,name),info=await lstat(dir);
      if(info.isDirectory()&&!info.isSymbolicLink()&&Date.now()-info.mtimeMs>172800000) await rm(dir,{recursive:true,force:true});
    }
    } catch { /* Cleanup failure must not invalidate a committed source. */ }
    return {status:'written',count,excluded:empty.length};
  }finally{if(stream)await stream.close().catch(()=>{});await rm(staging,{recursive:true,force:true});}
  } finally { await rm(lock,{recursive:true,force:true}); }
}
