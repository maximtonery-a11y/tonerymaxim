import { MAXIM_GUARANTEE_ACTIVE } from "./maxim-guarantee.ts";
import { MAXIM_GUARANTEE_CURRENT } from "./maxim-guarantee-copy.ts";
import { createHash } from 'node:crypto';
import { lstat, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute, join } from 'node:path';

// A release is private, not served from the webroot. Never read arbitrary paths.
const NAMES = ['merchant-feed.xml','heureka.xml','product-feed.xml','chatgpt-product-feed.csv'] as const;
const EXTRA_NAMES = ['chatgpt-product-feed-full.csv','meta-feed.csv','microsoft-feed.txt','dsa-page-feed.csv'] as const;
export type ReleaseFeed = typeof NAMES[number] | typeof EXTRA_NAMES[number];
const CORE: readonly string[]=NAMES;
const EXTRA: readonly string[]=EXTRA_NAMES;
function group(feed:ReleaseFeed):readonly string[] {return EXTRA.includes(feed)?EXTRA:CORE;}
const HEX = /^[0-9a-f]{64}$/;
const MAX_BYTES = 64 * 1024 * 1024;
const MAX_AGE = 36 * 3600_000;

async function privateDir(path:string) {
  const s = await lstat(path);
  if (!s.isDirectory() || s.isSymbolicLink() || (s.mode & 0o077)!==0) throw new Error('private release directory invalid');
}
async function read(path:string,max=MAX_BYTES) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const s = await handle.stat();
    if (!s.isFile() || (s.mode & 0o077)!==0 || s.size<1 || s.size>max) throw new Error('invalid private release file');
    const b = await handle.readFile();
    if (b.length!==s.size) throw new Error('release changed during read');
    return b;
  } finally { await handle.close(); }
}
async function obj(path:string) { return JSON.parse((await read(path,65536)).toString('utf8')); }
function fresh(value:unknown,now:number) {
  const t = Date.parse(String(value||''));
  return Number.isFinite(t) && now-t>=-300_000 && now-t<=MAX_AGE;
}
function hash(b:Buffer) {return createHash('sha256').update(b).digest('hex');}

export async function certifiedRelease(feed:ReleaseFeed,options:{root:string,wooRoot:string,now?:number,maximVersion?:string}):Promise<Buffer|null> {
  const names=group(feed);
  if (!names.includes(feed) || !isAbsolute(options.root) || !isAbsolute(options.wooRoot)) return null;
  try {
    const now=options.now??Date.now();
    await privateDir(options.root);await privateDir(options.wooRoot);
    const p=await obj(join(options.root,'current-release.json'));
    const q=await obj(join(options.wooRoot,'current-source.json'));
    if(options.maximVersion!==undefined && String(q.maxim_guarantee_version||'')!==options.maximVersion)return null;
    if(p.schema!==2 || p.source_kind!=='woo_only' || !HEX.test(p.review_sha256) || p.directory!=='release-'+p.review_sha256 || !HEX.test(p.woo_manifest_sha256) || !fresh(p.source_generation,now) || !fresh(p.published_at,now)) return null;
    // Never serve last-good V10 with today's changed Woo price/stock. The original
    // live feed is the availability fallback until a matching V10 release exists.
    if(p.woo_manifest_sha256!==q.manifest_sha256 || Date.parse(p.woo_generated_at)!==Date.parse(q.generated_at)) return null;
    const dir=join(options.root,p.directory);await privateDir(dir);
    if(!p.files || Object.keys(p.files).length!==names.length || !names.every(n=>HEX.test(p.files[n])))return null;
    const bytes=await read(join(dir,feed));if(hash(bytes)!==p.files[feed])return null;
    // A concurrent release pointer or Woo refresh may have appeared while reading.
    const [p2,q2]=await Promise.all([obj(join(options.root,'current-release.json')),obj(join(options.wooRoot,'current-source.json'))]);
    if(p2.review_sha256!==p.review_sha256||q2.manifest_sha256!==q.manifest_sha256)return null;
    return bytes;
  } catch { return null; }
}

export async function v10OrLegacy(feed:ReleaseFeed,legacy:()=>Response|Promise<Response>,alias?:'ai-product-feed.xml'):Promise<Response> {
  // Default is OFF. Each channel is opt-in; missing, stale or damaged releases
  // keep existing dynamic public outputs intact. No new public endpoint.
  const enabled=(process.env.TM_FEED_V10_PUBLIC_CHANNELS||'').split(',').map(s=>s.trim());
  const data=process.env.TM_PERSISTENT_DATA_DIR||'';
  if(!enabled.includes(feed)||(alias&&!enabled.includes(alias))||!isAbsolute(data))return legacy();
  const root=join(data,'feed-v10-release',EXTRA.includes(feed)?'extra-releases':'releases');
  const wooRoot=join(data,'feed-v10-source');
  // If the live cache has advanced but the shadow writer failed, the Woo pointer
  // alone can be stale. Require exact timestamp of the active product cache too.
  try {
    const {readProductsCache}=await import('./tm-products-cache.ts');
    const cache=await readProductsCache();
    const q=await obj(join(wooRoot,'current-source.json'));
    if(!cache||Date.parse(cache.generated_at)!==Date.parse(q.generated_at))return legacy();
    const bytes=await certifiedRelease(feed,{root,wooRoot,maximVersion:MAXIM_GUARANTEE_ACTIVE?MAXIM_GUARANTEE_CURRENT.version:''});
    if(bytes) {
      const headers=new Headers({'Content-Type':feed.endsWith('.csv')?'text/csv; charset=utf-8':feed.endsWith('.txt')?'text/plain; charset=utf-8':'application/xml; charset=utf-8','Cache-Control':'public, max-age=60','X-Content-Type-Options':'nosniff'});
      if(feed==='chatgpt-product-feed-full.csv'||alias){
        headers.set('X-Robots-Tag','noindex, nofollow');
        headers.set('Cache-Control','public, no-cache, must-revalidate');
      }
      if(feed==='chatgpt-product-feed-full.csv')headers.set('Content-Disposition','attachment; filename="ToneryMAXIM-katalog-GPT.csv"');
      if(feed==='dsa-page-feed.csv')headers.set('Content-Disposition','inline; filename="tonerymaxim-dsa-page-feed.csv"');
      return new Response(new Uint8Array(bytes),{headers});
    }
  } catch { /* use existing live generator */ }
  return legacy();
}


// New channels must never return an empty catalogue as HTTP 200 on a hold.
export function unavailableChannel():Response {return new Response('Feed not enabled or no current certified release',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Retry-After':'900'}});}
