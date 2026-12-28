import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,readFile,rm,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';

test('Woo sync → private validated source, scheduled refresh, failed pagination retains source; no public metadata leak', async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tm-feed-shadow-'));
 const shadow=path.join(root,'shadow');let price='13.47',stock='instock',fail=false,inconsistent=false,mode='initial',requests=0;
 const attrs=(i:number)=>[
  {name:'Typ produktu',options:['toner'],visible:true},
  {name:'Typ spotrebného materiálu',options:[i===1?'originalne':'kompatibilne'],visible:true},
  {name:'Výrobca tlačiarne',options:['HP'],visible:true},
  {name:'OEM',options:[i===1?'CE285A':'CE285X'],visible:true},
  {name:'Farba',options:['Čierna'],visible:true},{name:'Výťažnosť',options:[i===1?'1 600 strán':'3 000 strán'],visible:true},
  {name:'Čip',options:[i===4?'S OEM čipom':'S čipom'],visible:true},
  {name:'Model tlačiarne',options:['HP LaserJet Pro P1102','HP LaserJet Pro P1102w'],visible:true},
  {name:'Značka náplne',options:[i===1?'HP':i===2||i===13?'ORINK':'toneryMAXIM'],visible:true},
  ...(i===1?[{name:'MPN',options:['CE285A'],visible:true}]:i===2||i===13?[{name:'MPN náplne',options:['SYNTHETIC-ORINK-'+i],visible:true}]:[]),
 ];
 const make=(i:number)=>({id:900000+i,status:'publish',sku:'SHADOW-'+i,name:i===1?'HP CE285A čierny originálny toner':'HP CE285X čierny kompatibilný toner '+i,slug:'shadow-product-'+i,price:i===2?price:'13.47',regular_price:i===2?price:'13.47',sale_price:'',stock_quantity:i===2&&stock==='onbackorder'?0:5,stock_status:i===2?stock:'instock',description:'Toner s čipom. Overte model tlačiarne.',short_description:'Čierny toner.',date_modified_gmt:'2026-12-27T06:00:00',date_modified:'2026-12-27T07:00:00',brands:[{name:'HP'}],images:[{src:'https://www.coloriq.store/wp-content/uploads/2026/12/test-shadow-'+i+'.png'}],categories:[{id:1,name:'HP tonery',slug:'hp-tonery'}],attributes:attrs(i),meta_data:[{key:'dodavatel_id',value:'SHADOW-SUP-'+i},{key:'tm_supplier',value:'ABIX'},{key:'tm_supplier_item_id',value:'SHADOW-SUP-'+i},{key:'secret_ignored_metadata',value:'do-not-export-me'}]});
 const server=createServer((req,res)=>{
  assert.equal(req.method,'GET');requests++;
  const u=new URL(req.url!,'http://127.0.0.1'); const page=Number(u.searchParams.get('page'));assert.equal(u.pathname,'/wp-json/wc/v3/products');assert.equal(u.searchParams.get('status'),'publish');
  if(fail&&page===2){res.statusCode=404;res.end('{}');return;}
  const count=mode==='new'?13:12;
  res.setHeader('content-type','application/json');res.setHeader('x-wp-total',String(inconsistent&&page===2?count+1:count));res.setHeader('x-wp-totalpages','2');
  res.end(JSON.stringify(Array.from({length:page===1?10:count-10},(_,i)=>make((page-1)*10+i+1))));
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const address=server.address() as {port:number};
 Object.assign(process.env,{WOO_URL:'http://127.0.0.1:'+address.port,WOO_CONSUMER_KEY:'test-only-key',WOO_CONSUMER_SECRET:'test-only-secret',WOO_SYNC_PER_PAGE:'10',WOO_SYNC_MIN_PRODUCTS:'1',WOO_SYNC_EXPECTED_MIN_PRODUCTS:'1',TM_PERSISTENT_DATA_DIR:path.join(root,'data'),TM_CACHE_DIR:path.join(root,'cache'),TM_FEED_SHADOW_DIR:shadow,WOO_SYNC_PAGE_DELAY_MS:'120'});
 const realFetch=globalThis.fetch;globalThis.fetch=(async(input:any,init:any)=>{const u=new URL(typeof input==='string'?input:input.url);if(u.hostname!=='127.0.0.1'||u.port!==String(address.port))throw new Error('External requests disabled by test.');return realFetch(input,init);}) as typeof fetch;
 try{
  const {syncProductsCache}=await import('../src/lib/tm-products-cache.ts');
  const first=await syncProductsCache({force:true});assert.equal(first.refreshed,true);assert.equal(first.cache.products.length,12);
  async function current(){const pointer=JSON.parse(await readFile(path.join(shadow,'current-source.json'),'utf8'));const dir=path.join(shadow,pointer.generation);const manifestText=await readFile(path.join(dir,'manifest.json'),'utf8');const records=await readFile(path.join(dir,'records.jsonl'),'utf8');assert.equal(createHash('sha256').update(manifestText).digest('hex'),pointer.manifest_sha256);const manifest=JSON.parse(manifestText);assert.equal(createHash('sha256').update(records).digest('hex'),manifest.sha256);return {pointer,manifest,rows:records.trim().split('\n').map(l=>JSON.parse(l)),text:records};}
  const a=await current();assert.equal(a.manifest.record_count,12);assert.ok(!a.text.includes('do-not-export-me'));assert.ok(!JSON.stringify(first.cache).includes('SHADOW-SUP-'));assert.equal(a.rows.find(x=>x.e.id==='900002').record.price,13.47);
  assert.equal(a.rows.find(x=>x.e.id==='900002').e.woo_material,'toner');
  assert.equal(a.rows.find(x=>x.e.id==='900002').record.capacity,'3 000 strán');
  price='19.99';stock='onbackorder';mode='new';
  await new Promise(r=>setTimeout(r,10));
  const second=await syncProductsCache({force:true});assert.equal(second.refreshed,true);assert.equal(second.cache.products.length,13);
  const b=await current();assert.equal(b.manifest.record_count,13);assert.notEqual(b.pointer.generation,a.pointer.generation);assert.equal(b.rows.find(x=>x.e.id==='900002').record.price,19.99);assert.notEqual(b.rows.find(x=>x.e.id==='900002').record.availability,'in_stock');
  fail=true;const bad=await syncProductsCache({force:true});assert.equal(bad.refreshed,false);assert.equal((await current()).pointer.generation,b.pointer.generation);
  fail=false;inconsistent=true;await syncProductsCache({force:true});assert.equal((await current()).pointer.generation,b.pointer.generation);
  // Copy only sanitized replay source for the Python worker tests, not credentials/cache.
  const exportDir=process.env.FEED_TEST_SOURCE_OUTPUT;
  if(exportDir)for(const [label,source] of [['first',a],['second',b]] as const){
   const dir=path.join(exportDir,label);await mkdir(dir,{recursive:true});const gen=path.join(dir,source.pointer.generation);
   await mkdir(gen,{recursive:true});await writeFile(path.join(gen,'records.jsonl'),source.text);await writeFile(path.join(gen,'manifest.json'),JSON.stringify(source.manifest));await writeFile(path.join(dir,'current-source.json'),JSON.stringify(source.pointer));
  }
  assert.ok(requests>=8);
 }finally{globalThis.fetch=realFetch;await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(root,{recursive:true,force:true});}
});
