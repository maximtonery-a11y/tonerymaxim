import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,rm,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {certifiedRelease,v10OrLegacy} from '../src/lib/feed-v10-release.ts';
const H=(b:string)=>createHash('sha256').update(b).digest('hex');
test('private V10 release is exact, fresh, mode-safe, Woo-bound, and fail-closed',async()=>{
 const root=await mkdtemp(join(tmpdir(),'tm-v10-release-'));const woo=join(root,'woo');await mkdir(woo,{mode:0o700});
 const time=Date.now(),g=new Date(time).toISOString(),r=H('review'),w=H('woo'),a=H('abix'),dir=join(root,'release-'+r);await mkdir(dir,{mode:0o700});
 const names=['merchant-feed.xml','heureka.xml','product-feed.xml','chatgpt-product-feed.csv'];
 const q={manifest_sha256:w,generated_at:g},p={schema:2,source_kind:'woo_only',review_sha256:r,directory:'release-'+r,woo_manifest_sha256:w,source_generation:g,woo_generated_at:g,published_at:g,files:Object.fromEntries(names.map(n=>[n,H('test')]))};
 const wp=join(woo,'current-source.json'),rp=join(root,'current-release.json');
 try {
  await writeFile(wp,JSON.stringify(q),{mode:0o600});await writeFile(rp,JSON.stringify(p),{mode:0o600});
  for(const n of names) await writeFile(join(dir,n),'test',{mode:0o600});
  const read=()=>certifiedRelease('merchant-feed.xml',{root,wooRoot:woo,now:time});
  assert.equal((await read())?.toString(),'test');
  await writeFile(wp,JSON.stringify({...q,manifest_sha256:H('new')}));assert.equal(await read(),null);await writeFile(wp,JSON.stringify(q));
  await chmod(dir,0o755);assert.equal(await read(),null);await chmod(dir,0o700);
  await writeFile(join(dir,'merchant-feed.xml'),'corrupt');assert.equal(await read(),null);await writeFile(join(dir,'merchant-feed.xml'),'test');
  await writeFile(rp,JSON.stringify({...p,schema:1,source_kind:'legacy_supplier_assisted'}));assert.equal(await read(),null);
  await writeFile(rp,JSON.stringify({...p,source_generation:new Date(time-37*3600_000).toISOString()}));assert.equal(await read(),null);
  await writeFile(rp,JSON.stringify({...p,directory:'../unsafe'}));assert.equal(await read(),null);
 } finally {await rm(root,{recursive:true,force:true});}
});
test('feature off preserves original output',async()=>{const old=process.env.TM_FEED_V10_PUBLIC_CHANNELS;delete process.env.TM_FEED_V10_PUBLIC_CHANNELS;try{const r=await v10OrLegacy('merchant-feed.xml',()=>new Response('legacy'));assert.equal(await r.text(),'legacy');}finally{if(old!==undefined)process.env.TM_FEED_V10_PUBLIC_CHANNELS=old;}});
