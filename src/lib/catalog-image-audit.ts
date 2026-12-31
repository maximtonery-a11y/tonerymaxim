import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { catalogImageSource } from './catalog-image-source.ts';
import { TM_PRODUCT_CACHE_ROOT } from './runtime-paths.ts';

// Audits run only in the background, after successful catalogue publication.
// Exact, decoded original bytes are retained under the same persistent volume.
const ROOT = path.join(TM_PRODUCT_CACHE_ROOT, 'image-audit');
const MAX_BYTES = 6 * 1024 * 1024;
const DISK_BUDGET = 1536 * 1024 * 1024;
const MIN_FREE = 1024 * 1024 * 1024;
const DAY = 86_400_000;
const MAX_PER_RUN = 500;
const MAX_PER_DAY = 800;
const WORKERS = 3;
const MAX_RUN_MS = 8 * 60_000;

type Product = { id?: unknown; sku?: unknown; image?: unknown; images?: unknown; stock_status?: unknown; product_type_key?: unknown };
type Entry = { url: string; attemptedAt: number; lastSeen: number; status: 'ok'|'unavailable'|'invalid'; backupBytes: number; width?: number; height?: number; reason?: string };
type Manifest = { version: 1; day: string; attemptedToday: number; entries: Record<string, Entry> };
type AuditInput = { products: Product[]; generatedAt: string; priorityUrls?: string[] };
type AuditOptions = { root?: string; fetcher?: typeof fetch; now?: number; maxChecks?: number; maxRunMs?: number; diskBudget?: number };

export function catalogImageKey(url: string) { return createHash('sha256').update(url).digest('hex'); }
function backupPath(root: string, key: string) { return path.join(root, 'photos', `${key}.img`); }
function mimeFromBytes(bytes: Buffer): string | undefined {
  if (bytes.length < 12) return;
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') return 'image/webp';
  if (/^GIF8[79]a$/.test(bytes.toString('ascii',0,6))) return 'image/gif';
  if (bytes.toString('ascii',4,8)==='ftyp' && /^(avif|avis)$/.test(bytes.toString('ascii',8,12))) return 'image/avif';
}
async function atomicWrite(file: string, bytes: Buffer|string) {
  const tmp = `${file}.${randomUUID()}.tmp`;
  try { await writeFile(tmp, bytes, { mode: 0o600 }); await rename(tmp, file); }
  finally { await rm(tmp, { force: true }).catch(() => undefined); }
}
async function loadManifest(root: string): Promise<Manifest> {
  try {
    const data = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
    if (data.version===1 && data.entries && typeof data.entries==='object' && !Array.isArray(data.entries)) return data;
  } catch { /* a first run starts empty; backups remain untouched */ }
  return {version:1,day:'',attemptedToday:0,entries:{}};
}

// The public endpoint reads only a previous verified file; it never fetches a
// caller-supplied URL, follows redirects, or exposes paths/manifest entries.
export async function readCatalogImageBackup(value: unknown, root = ROOT) {
  const url = catalogImageSource(value);
  if (!url) return;
  try {
    const file = backupPath(root, catalogImageKey(url));
    const info = await stat(file);
    if (!info.isFile() || info.size <= 0 || info.size > MAX_BYTES) return;
    const bytes = await readFile(file);
    const mime = mimeFromBytes(bytes);
    if (mime) return { bytes, mime };
  } catch { return; }
}

export function collectCatalogImages(products: Product[]) {
  const map = new Map<string,{url:string; priority:number}>();
  for (const product of products) {
    const values = [product.image, ...(Array.isArray(product.images) ? product.images : [])];
    // Existing verified problem families and in-stock products first. Every
    // unique URL still enters the rotating queue, including gallery images.
    const knownIssue = /^SET-XEROX-6000-(?:EEU|WEU)-KOMP-4PK$|^2000[1-4]$|^2001[1-4]$/i.test(String(product.sku||''));
    const priority = knownIssue ? 0 : product.stock_status==='instock' ? (product.product_type_key==='compatible' ? 1 : 2) : 3;
    for (const value of values) {
      const url = catalogImageSource(value);
      if (!url) continue;
      const key = catalogImageKey(url);
      const prior = map.get(key);
      if (!prior || priority<prior.priority) map.set(key,{url,priority});
    }
  }
  return map;
}

// Compare published generations by stable product identity, rather than treating
// every hourly price refresh as a new image. Reassigned/new URLs lead the queue.
export function changedCatalogImageUrls(previous:Product[], next:Product[]):string[] {
  const urls=(p:Product)=>[...new Set([p.image,...(Array.isArray(p.images)?p.images:[])].map(catalogImageSource).filter((value):value is string=>!!value))];
  const old=new Map(previous.map(p=>[String(p.id||p.sku||''),urls(p).join('\n')]));
  return [...new Set(next.flatMap(p=>{const current=urls(p);return old.get(String(p.id||p.sku||''))===current.join('\n')?[]:current;}))];
}

async function checkImage(url: string, fetcher: typeof fetch): Promise<{ bytes?: Buffer; width?: number; height?: number; status: Entry['status']; reason?: string; transient?: boolean }> {
  let response: Response;
  try {
    response = await fetcher(url, { redirect:'error', signal: AbortSignal.timeout(7000), headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif', 'User-Agent':'ToneryMAXIM-CatalogImageCheck/1.0' } });
  } catch { return {status:'unavailable',reason:'network-or-timeout',transient:true}; }
  if (!response.ok) {
    await response.body?.cancel().catch(()=>undefined);
    return {status:'unavailable',reason:`http-${response.status}`,transient:response.status===429||response.status>=500};
  }
  if (!/^image\//i.test(response.headers.get('content-type')||'') || Number(response.headers.get('content-length')||0)>MAX_BYTES) {
    await response.body?.cancel().catch(()=>undefined);
    return {status:'invalid',reason:'type-or-size'};
  }
  if (!response.body) return {status:'invalid',reason:'empty'};
  const reader = response.body.getReader();
  const chunks: Buffer[]=[]; let size=0;
  try {
    while (true) {
      const {done,value}=await reader.read(); if(done) break;
      size+=value.byteLength;
      if (size>MAX_BYTES) { await reader.cancel(); return {status:'invalid',reason:'too-large'}; }
      chunks.push(Buffer.from(value));
    }
  } catch { return {status:'unavailable',reason:'body-interrupted',transient:true}; }
  finally { reader.releaseLock(); }
  const bytes=Buffer.concat(chunks,size);
  if (!mimeFromBytes(bytes)) return {status:'invalid',reason:'unsupported-or-corrupt'};
  try {
    const image=sharp(bytes,{limitInputPixels:24_000_000,failOn:'warning'});
    const meta=await image.metadata();
    if (!meta.width || !meta.height || meta.width<10 || meta.height<10) return {status:'invalid',reason:'invalid-dimensions'};
    // Decode, not just HEAD/metadata. Catch HTML/empty/fully white images and
    // truncated files; never modify the original or its IPTC information.
    const pixels=await image.resize(64,64,{fit:'inside'}).flatten({background:'#ffffff'}).removeAlpha().raw().toBuffer();
    if (!pixels.some(value=>value<245)) return {status:'invalid',reason:'blank-white'};
    return {status:'ok',bytes,width:meta.width,height:meta.height};
  } catch { return {status:'invalid',reason:'decode-failed'}; }
}

// Local catalogue corrections are already on our own server. Check their
// actual files as well, and report placeholders separately, never as photos.
function localCatalogPath(value:unknown):string|undefined {
  if(typeof value!=='string')return;
  try {
    const u=new URL(value,'https://www.tonerymaxim.sk');
    if(!['www.tonerymaxim.sk','tonerymaxim.sk'].includes(u.hostname)||u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash)return;
    if(!/^\/images\/[a-z0-9._/-]+\.(?:jpe?g|png|webp|gif|avif)$/i.test(u.pathname)||/\/\.\.?\//.test(u.pathname))return;
    return u.pathname.slice(1);
  }catch{return;}
}
async function verifyLocalCatalogPhoto(value:string) {
  for(const root of [path.join(process.cwd(),'dist','client'),path.join(process.cwd(),'public')]) {
    try {
      const file=path.join(root,value),info=await stat(file);
      if(!info.isFile()||info.size>MAX_BYTES||info.size<=0)continue;
      const bytes=await readFile(file);if(!mimeFromBytes(bytes))continue;
      const meta=await sharp(bytes,{limitInputPixels:24_000_000,failOn:'warning'}).metadata();
      if(meta.width&&meta.height&&meta.width>=10&&meta.height>=10)return true;
    } catch { /* try alternative asset root */ }
  }
  return false;
}

export async function runCatalogImageAudit(input: AuditInput, options: AuditOptions = {}) {
  const root=options.root||ROOT;
  await mkdir(path.join(root,'photos'),{recursive:true});
  const lock=path.join(root,'audit.lock');
  let handle;
  try {handle=await open(lock,'wx',0o600);}
  catch(error) {
    if((error as NodeJS.ErrnoException).code!=='EEXIST') throw error;
    const info=await stat(lock).catch(()=>undefined);
    if(info && Date.now()-info.mtimeMs>30*60_000) {await rm(lock,{force:true});handle=await open(lock,'wx',0o600);}
    else throw new Error('audit already running');
  }
  try {return await auditLocked(input,options,root);}
  finally {await handle.close();await rm(lock,{force:true});}
}

async function auditLocked(input:AuditInput,options:AuditOptions,root:string) {
  const now=options.now??Date.now(), started=Date.now();
  const day=new Date(now).toISOString().slice(0,10);
  await mkdir(path.join(root,'photos'),{recursive:true});
  const manifest=await loadManifest(root);
  if (manifest.day!==day) {manifest.day=day; manifest.attemptedToday=0;}
  const candidates=collectCatalogImages(input.products);
  const changed=new Set((input.priorityUrls||[]).map(catalogImageSource).filter(Boolean).map(url=>catalogImageKey(url!)));
  for (const [key,entry] of Object.entries(manifest.entries)) {
    if (!/^[a-f0-9]{64}$/.test(key) || !entry || catalogImageKey(entry.url||'')!==key) {delete manifest.entries[key];continue;}
    if (candidates.has(key)) entry.lastSeen=now;
    else if (now-entry.lastSeen>30*DAY) {await rm(backupPath(root,key),{force:true});delete manifest.entries[key];}
  }
  // New URLs, retry of unavailable URLs, then oldest healthy URLs. The queue
  // rotates; old/failed entries cannot keep thousands of new URLs unchecked.
  const pending=[...candidates].filter(([key])=>{
    const e=manifest.entries[key]; return !e || now-e.attemptedAt >= (changed.has(key)?60*60_000:e.status==='ok'?7*DAY:DAY/2);
  }).sort(([a,x],[b,y])=>{
    const ea=manifest.entries[a],eb=manifest.entries[b];
    const rank=(e:Entry|undefined)=>!e?0:e.status!=='ok'?1:2;
    return (changed.has(a)?0:x.priority===0?1:2)-(changed.has(b)?0:y.priority===0?1:2) || rank(ea)-rank(eb) ||
      (ea?.attemptedAt||0)-(eb?.attemptedAt||0) || x.priority-y.priority || a.localeCompare(b);
  });
  const cap=Math.max(0,Math.min(options.maxChecks??MAX_PER_RUN,MAX_PER_DAY-manifest.attemptedToday,pending.length));
  // Count actual files too (a prior process may have stopped before its
  // manifest was committed). This cap remains valid after restarts.
  const photos=path.join(root,'photos');
  const existing=new Map<string,number>();
  for(const name of await readdir(photos)) if(/^[a-f0-9]{64}\.img$/.test(name)) {
    const info=await stat(path.join(photos,name)).catch(()=>undefined);
    const key=name.slice(0,-4);
    if(info && !candidates.has(key) && !manifest.entries[key] && now-info.mtimeMs>30*DAY) {await rm(path.join(photos,name),{force:true});continue;}
    if(info && info.size>0)existing.set(key,info.size);
  }
  for(const [key,entry] of Object.entries(manifest.entries))entry.backupBytes=existing.get(key)||0;
  let stored=[...existing.values()].reduce((sum,size)=>sum+size,0);
  const free=await statfs(root).then(s=>s.bavail*s.bsize).catch(()=>0);
  let storageLeft=Math.max(0,Math.min((options.diskBudget??DISK_BUDGET)-stored,free-MIN_FREE));
  let cursor=0,checked=0,healthy=0,unavailable=0,invalid=0,retained=0,transient=0;
  const fetcher=options.fetcher||fetch;
  async function worker() {
    while (cursor<cap && transient<6 && Date.now()-started<(options.maxRunMs??MAX_RUN_MS)) {
      const [key,candidate]=pending[cursor++];
      const previous=manifest.entries[key];
      const result=await checkImage(candidate.url,fetcher);
      transient=result.transient?transient+1:0;
      const entry:Entry={url:candidate.url,attemptedAt:now,lastSeen:now,status:result.status,backupBytes:existing.get(key)||0,width:result.width||previous?.width,height:result.height||previous?.height,reason:result.reason};
      if (result.status==='ok') {
        healthy++;
        if (result.bytes) {
          const extra=result.bytes.length-entry.backupBytes;
          if (extra<=storageLeft) {
            // Reserve before awaiting to enforce the shared cap across workers.
            storageLeft-=extra;
            try { await atomicWrite(backupPath(root,key),result.bytes); stored+=extra; entry.backupBytes=result.bytes.length;existing.set(key,result.bytes.length); }
            catch { storageLeft+=extra;entry.reason='backup-write-failed'; }
          } else entry.reason='backup-budget';
        }
      } else {
        if(result.status==='invalid') invalid++; else unavailable++;
        if(entry.backupBytes>0) retained++;
      }
      manifest.entries[key]=entry; checked++;manifest.attemptedToday++;
    }
  }
  await Promise.all(Array.from({length:Math.min(WORKERS,cap)},worker));
  const local=new Map<string,boolean>();
  let placeholderProducts=0,localProducts=0,unknownPrimary=0,unavailablePrimary=0;
  const missingPrimaryProducts:Array<{id:string;sku:string;reason:string}>=[];
  for(const p of input.products) {
    const primary=p.image||(Array.isArray(p.images)?p.images[0]:undefined);
    const remote=catalogImageSource(primary), asset=localCatalogPath(primary);
    let reason='';
    if(!primary || /placeholder|no-image|image-coming-soon/i.test(String(primary))) {placeholderProducts++;reason='no-verified-primary';}
    else if(remote) {
      const key=catalogImageKey(remote),entry=manifest.entries[key];
      if(!entry)unknownPrimary++;
      else if(entry.status!=='ok'&&!existing.has(key)){unavailablePrimary++;reason=entry.reason||entry.status;}
    } else if(asset) {
      localProducts++;
      if(!local.has(asset))local.set(asset,await verifyLocalCatalogPhoto(asset));
      if(!local.get(asset)){unavailablePrimary++;reason='local-file-missing-or-invalid';}
    } else {unknownPrimary++;reason='unverified-source';}
    if(reason&&missingPrimaryProducts.length<200)missingPrimaryProducts.push({id:String(p.id||''),sku:String(p.sku||''),reason});
  }
  const summary={generation:input.generatedAt,completedAt:new Date().toISOString(),uniqueUrls:candidates.size,products:input.products.length,placeholderProducts,localProducts,localPhotoErrors:[...local.values()].filter(ok=>!ok).length,unknownPrimary,unavailablePrimary,missingPrimaryProducts,checked,healthy,unavailable,invalid,retained,storedBytes:stored,attemptedToday:manifest.attemptedToday,pending:candidates.size-[...candidates.keys()].filter(k=>!!manifest.entries[k]).length,deferred:Math.max(0,pending.length-checked),circuitOpen:transient>=6,backups:[...candidates.keys()].filter(k=>(existing.get(k)||0)>0).length,unavailableWithoutBackup:[...candidates.keys()].filter(k=>manifest.entries[k]&&manifest.entries[k].status!=='ok'&&!existing.has(k)).length};
  await atomicWrite(path.join(root,'manifest.json'),JSON.stringify(manifest));
  await atomicWrite(path.join(root,'summary.json'),JSON.stringify(summary));
  return summary;
}

export async function catalogImageAuditSummary(root=ROOT) {
  try { return JSON.parse(await readFile(path.join(root,'summary.json'),'utf8')); } catch { return null; }
}

// Single-flight; a new successful import received while a scan is running is
// retained as the next input. No customer request waits for the image host.
let active=false, queued:AuditInput|undefined, lastGeneration='';
export function queueCatalogImageAudit(input:AuditInput) {
  if (process.env.TM_DISABLE_BACKGROUND_WORKERS==='1' || process.env.NODE_ENV!=='production' || input.generatedAt<=lastGeneration || (queued&&input.generatedAt<=queued.generatedAt)) return;
  queued=input;
  if(active) return;
  active=true;
  void (async()=>{
    while(queued) {
      const next=queued;queued=undefined;lastGeneration=next.generatedAt;
      try { const {missingPrimaryProducts: _details,...summary}=await runCatalogImageAudit(next);console.info('[TM image audit]',JSON.stringify(summary)); }
      catch(error) { console.error('[TM image audit] retained previous evidence:',String(error instanceof Error?error.message:error).slice(0,200)); }
    }
  })().finally(()=>{active=false;});
}
