// Read-only local integration against an authorized catalogue snapshot.
// TM_SEARCH_CATALOG=/path/products.json node --experimental-strip-types scripts/verify-search-parity.ts
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
const snapshot = process.env.TM_SEARCH_CATALOG;
if (!snapshot) throw new Error('Set TM_SEARCH_CATALOG to a public catalogue snapshot');
const cache = JSON.parse(await readFile(snapshot, 'utf8'));
const manifest = JSON.parse(await readFile(new URL('./search-300-cases.json', import.meta.url), 'utf8'));
(globalThis as any).__TM_PRODUCTS_FILE_CACHE__ = cache;
const { GET: smartGet } = await import('../src/pages/api/smart-search.ts');
const { GET: listGet } = await import('../src/pages/api/products.ts');
const queries = [...new Set<string>([...manifest.cases.map((row:any) => `${row.brand} ${row.oem}`),
  '303x','HP 303X','HP303X','HP 303 X','303-X','303XL','303XXL','303XZ','Canon 303X','CF53','TN2421','CRG075','CRG069H',
  'TN248XL','TN248XLY','TN248XLZ','W2190','HP 973','Epson 104','Canon','Brother HL-L3220CW','HP ENVY Photo 6230','OKI C301',
  'MFP4102','HP 305','atramentové náplne','optický valec','xyz99999'])];
const timings:number[] = [];
let groupChecks = 0, passed = 0;
const failed: {query:string; error:string}[] = [];
for (const query of queries) {
  try {
    const t = performance.now();
    const smart = await (await smartGet({url:new URL('http://localhost/api/smart-search?q='+encodeURIComponent(query))} as any)).json() as any;
    timings.push(performance.now()-t);
    async function list(params: URLSearchParams) {
      params.set('per_page','96');
      const response = await listGet({url:new URL('http://localhost/api/products?'+params)} as any);
      assert.equal(response.status,200);
      const data = await response.json() as any;
      assert.equal(data.ok,true);
      return data;
    }
    const params = new URLSearchParams({s:query});
    const all = await list(params);
    const ids = new Set<number>(all.products.map((p:any)=>p.id));
    for (let page=2;page<=all.total_pages;page++) {
      const next = new URLSearchParams(params); next.set('page',String(page));
      for (const product of (await list(next)).products) ids.add(product.id);
    }
    assert.equal(ids.size,all.total);
    assert.equal(smart.products.length,Math.min(all.total,12),'preview size');
    assert.ok(smart.products.every((p:any)=>ids.has(p.id)),'preview subset');
    assert.equal(smart.productGroups.reduce((sum:number,g:any)=>sum+g.count,0),all.total,'unpaginated group total');
    for (const group of smart.productGroups) {
      const link = new URL(group.url,'http://localhost');
      assert.equal(link.pathname,'/produkty');
      assert.equal(link.searchParams.get('s'),query);
      const filtered = await list(link.searchParams);
      assert.equal(filtered.total,group.count,`type ${group.type}`);
      assert.ok(filtered.products.every((p:any)=>p.product_type_key===group.type));
      groupChecks++;
    }
    if (['303x','HP 303X','HP303X','HP 303 X','303-X'].includes(query)) {
      const actual = smart.products.map((p:any)=>p.id).sort((a:number,b:number)=>a-b);
      assert.deepEqual(actual,[37451,37452,39498,39499]);
      assert.equal(all.type_counts.original,2); assert.equal(all.type_counts.renovated,2);
    }
    passed++;
  } catch (error) { failed.push({query,error:String(error)}); console.log('FAIL',query,String(error)); }
  if ((passed+failed.length)%50===0) console.log('PROGRESS',passed+failed.length,queries.length);
}
const sorted = timings.slice(1).sort((a,b)=>a-b);
console.log('RESULT',JSON.stringify({generation:cache.generated_at,products:cache.products.length,queries:queries.length,passed,failed:failed.length,groupChecks,
  warmUniqueMedianMs:Math.round(sorted[Math.floor(sorted.length/2)]||0),warmUniqueP95Ms:Math.round(sorted[Math.floor(sorted.length*.95)]||0),failedDetails:failed}));
if (failed.length) process.exitCode = 1;
