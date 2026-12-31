import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { catalogImageSource,catalogImageBackupUrl } from '../src/lib/catalog-image-source.ts';
import { catalogImageKey,collectCatalogImages,changedCatalogImageUrls,readCatalogImageBackup,runCatalogImageAudit } from '../src/lib/catalog-image-audit.ts';
const host='https://www.coloriq.store/wp-content/uploads/2026/12/';
const a=host+'a.jpg',b=host+'b.jpg',c=host+'c.jpg';
const day=86_400_000, now=Date.now();
const fixture=async()=>await sharp({create:{width:512,height:512,channels:3,background:'#253949'}}).jpeg().toBuffer();
const response=(bytes:Buffer)=>new Response(new Uint8Array(bytes),{headers:{'Content-Type':'image/jpeg','Content-Length':String(bytes.length)}});
function mock(fn:(url:string,options:RequestInit)=>Response|Promise<Response>):typeof fetch {return ((url:URL|string,options:RequestInit)=>fn(String(url),options)) as typeof fetch;}

test('allowlist, deduplication and exact distinct URL keys; no public proxy traversal',()=>{
 for(const value of ['https://evil.example/wp-content/uploads/2026/12/a.jpg','http://www.coloriq.store/wp-content/uploads/2026/12/a.jpg','https://www.coloriq.store:444/wp-content/uploads/2026/12/a.jpg','https://foo@www.coloriq.store/wp-content/uploads/2026/12/a.jpg',host+'a.jpg?secret=1',host+'a.svg',host+'%2fetc.jpg','/etc/passwd','https://www.coloriq.store/wp-content/uploads/2026/12/../../a.jpg']) assert.equal(catalogImageSource(value),undefined,value);
 assert.equal(catalogImageSource(a),a);assert.notEqual(catalogImageKey(a),catalogImageKey(b));
 assert.equal(new URL(catalogImageBackupUrl(a),'https://www.tonerymaxim.sk').searchParams.get('url'),a);
 const urls=collectCatalogImages([{image:a,images:[a,b]},{image:b,images:[c],stock_status:'instock',product_type_key:'compatible'}]);
 assert.equal(urls.size,3);assert.equal(urls.get(catalogImageKey(b))?.priority,1);
 assert.deepEqual(changedCatalogImageUrls([{id:1,image:a},{id:2,image:b}],[{id:1,image:a},{id:2,image:c},{id:3,image:b}]),[c,b]);
});
test('worker validates bytes, retains exact verified photo during outage; new image checked separately',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tm-photo-test-'));try {
  const bytes=await fixture(); const input={products:[{id:1,image:a,images:[a,b]}],generatedAt:'first'};
  const calls:string[]=[];
  const first=await runCatalogImageAudit(input,{root,now,fetcher:mock((url,opts)=>{calls.push(url);assert.equal(opts.redirect,'error');assert.ok(opts.signal);return url===a?response(bytes):new Response('not image',{headers:{'Content-Type':'text/html'}});})});
  assert.equal(first.checked,2);assert.equal(first.healthy,1);assert.equal(first.invalid,1);assert.deepEqual((await readCatalogImageBackup(a,root))?.bytes,bytes);assert.equal(await readCatalogImageBackup(b,root),undefined);
  assert.equal(await readCatalogImageBackup('file:///etc/passwd',root),undefined);
  const next=await runCatalogImageAudit({products:[{id:1,image:a,images:[b,c]}],generatedAt:'second'},{root,now:now+8*day,fetcher:mock(url=>url===c?response(bytes):new Response(null,{status:503}))});
  assert.equal(next.checked,3);assert.equal(next.retained,1);assert.equal(next.unavailable,2);assert.deepEqual((await readCatalogImageBackup(a,root))?.bytes,bytes);assert.deepEqual((await readCatalogImageBackup(c,root))?.bytes,bytes);
  const report=JSON.parse(await readFile(path.join(root,'summary.json'),'utf8'));assert.equal(report.generation,'second');assert.equal(report.backups,2);
  const fresh=await runCatalogImageAudit({products:[{image:a,images:[b,c]}],generatedAt:'third'},{root,now:now+8*day+1000,fetcher:mock(()=>{throw Error('fresh photos should not be requested');})});assert.equal(fresh.checked,0);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('invalid, fully white, corrupt and oversized images never enter the backup; timeout circuit breaker',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tm-photo-test-'));try{
  const white=await sharp({create:{width:512,height:512,channels:3,background:'#fff'}}).jpeg().toBuffer();
  const invalid=await runCatalogImageAudit({products:[{image:a,images:[b,c]}],generatedAt:'bad'},{root,now,fetcher:mock(url=>url===a?response(white):url===b?response(Buffer.from([255,216,255,1,2,3,4,5,6,7,8,9])):new Response(null,{headers:{'Content-Type':'image/jpeg','Content-Length':'999999999'}}))});
  assert.equal(invalid.invalid,3);assert.equal(invalid.backups,0);
  const outage=await runCatalogImageAudit({products:Array.from({length:80},(_,i)=>({image:host+`image-${i}.jpg`})),generatedAt:'outage'},{root,now:now+day,fetcher:mock(()=>{throw new Error('timeout');})});
  assert.ok(outage.checked>=6 && outage.checked<=8);assert.equal(outage.circuitOpen,true);assert.ok(outage.deferred>=72);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('backup budget enforced; old photos not overwritten by unrelated URLs; checked report persists',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tm-photo-test-'));try {
  const bytes=await fixture();
  const report=await runCatalogImageAudit({products:[{image:a,images:[b,c]}],generatedAt:'budget'},{root,now,diskBudget:bytes.length,fetcher:mock(()=>response(bytes))});
  assert.equal(report.healthy,3);assert.equal(report.backups,1);assert.equal(report.storedBytes,bytes.length);
  const reads=await Promise.all([a,b,c].map(url=>readCatalogImageBackup(url,root)));assert.equal(reads.filter(Boolean).length,1);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('local catalogue assets and missing/placeholder primaries are counted separately',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tm-photo-test-'));try {
  const input={products:[{id:1,image:'/images/tm-product-placeholder-box.jpg'},{id:2,image:'/images/catalog-corrections/oki-44844469-verified.jpg'},{id:3,image:'/images/no-such-photo.jpg'},{id:4}],generatedAt:'local'};
  const report=await runCatalogImageAudit(input,{root,now,fetcher:mock(()=>{throw Error('local assets must not use external fetch');})});
  assert.equal(report.placeholderProducts,2);assert.equal(report.localProducts,2);assert.equal(report.localPhotoErrors,1);assert.equal(report.unavailablePrimary,1);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('daily check and UI hooks stay on published sync and shared header, not Woo mutations',async()=>{
 const root=new URL('../',import.meta.url);
 const [sync,worker,header,ui]=await Promise.all(['src/lib/tm-products-cache.ts','src/lib/catalog-image-audit.ts','src/components/Header.astro','src/scripts/product-previews.js'].map(file=>readFile(new URL(file,root),'utf8')));
 assert.match(sync,/Successful complete publication only[\s\S]{0,500}queueCatalogImageAudit/);assert.match(worker,/TM_DISABLE_BACKGROUND_WORKERS/);assert.match(header,/product-previews\.js/);assert.match(ui,/MutationObserver/);assert.match(ui,/catalogImageBackupUrl/);
});
