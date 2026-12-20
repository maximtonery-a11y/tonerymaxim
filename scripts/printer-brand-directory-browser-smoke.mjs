// Exercise the actual built SSR catalogue and responsive brand selector against
// a disposable fixture. No production writes, credentials or outside requests.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const withModels = {
  HP: 'HP LaserJet M110w', Brother: 'Brother DCP-L2532DW', Canon: 'Canon PIXMA TS3350',
  Epson: 'Epson EcoTank L3250', Samsung: 'Samsung ML-2165', Xerox: 'Xerox Phaser 3020',
  Lexmark: 'Lexmark C530', Kyocera: 'Kyocera FS-1035', OKI: 'OKI B431', Ricoh: 'Ricoh SP 3400',
  Toshiba: 'Toshiba e-STUDIO 163', Dell: 'Dell 1100', 'Konica Minolta': 'Konica Minolta bizhub C227',
  Develop: 'DEVELOP ineo+ 227', Sharp: 'Sharp MX-2610N', Pantum: 'Pantum P2500', Utax: 'Utax P-4030',
};
const withoutModels = ['Dymo','STAR','Panasonic','IBM','Philips','Citizen','Fujitsu','Olivetti','Seikosha','Casio','Selex'];
const brands = [...Object.keys(withModels), ...withoutModels];
const products = brands.map((brand, i) => ({
  id:i+1, sku:`BRAND-FIXTURE-${i+1}`, slug:`fixture-brand-${i+1}`, name:`${brand} test toner`,
  price:10, product_type_key:'original', product_brand:brand, cartridge_brand:'ORINK',
  stock_status:'instock', stock_quantity:5, compatible_printers:withModels[brand] ? [withModels[brand]] : [],
}));
const expected = brands.map(brand => brand === 'Develop' ? 'DEVELOP' : brand).sort();
const dir = await mkdtemp(join(tmpdir(), 'tm-brand-browser-'));
await writeFile(join(dir,'products.json'), JSON.stringify({ ok:true, version:4, generated_at:new Date().toISOString(), total:products.length, products }));
const shim = join(dir,'offline.mjs');
await writeFile(shim, `import os from 'node:os'; os.networkInterfaces=()=>({lo:[{address:'127.0.0.1',netmask:'255.0.0.0',family:'IPv4',mac:'00:00:00:00:00:00',internal:true,cidr:'127.0.0.1/8'}]}); globalThis.fetch=async()=>{throw new Error('Offline brand fixture blocks external requests')};`);
const port = Number(process.env.TM_BRAND_TEST_PORT || 4399);
const origin = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath,['--import',shim,'./dist/server/entry.mjs'],{env:{PATH:process.env.PATH, NODE_ENV:'production', HOST:'127.0.0.1', PORT:String(port), TM_CACHE_DIR:dir, TM_DISABLE_BACKGROUND_WORKERS:'1', TM_DISABLE_INDEXNOW:'1', OPENAI_ASSISTANT_ENABLED:'0'},stdio:['ignore','pipe','pipe']});
let logs='';child.stdout.on('data',x=>logs+=x);child.stderr.on('data',x=>logs+=x);
let browser;
try {
  for(let i=0;i<100&&!logs.includes('Server listening');i++){if(child.exitCode!==null)throw new Error(logs);await new Promise(r=>setTimeout(r,100));}
  assert.match(logs,/Server listening/);
  const { chromium } = await import(process.env.TM_PLAYWRIGHT_MODULE || 'playwright');
  browser=await chromium.launch({headless:true});
  for(const viewport of [{width:320,height:800},{width:390,height:844},{width:1440,height:1000}]){
    const mobile=viewport.width<500;
    const context=await browser.newContext({viewport, isMobile:mobile, hasTouch:mobile, deviceScaleFactor:1});
    await context.route('**/*',route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
    const page=await context.newPage();
    const tiles=()=>page.locator(mobile?'.tm-printer-brand-logo-grid a':'.printer-brand-grid--desktop a');
    assert.equal((await page.goto(origin+'/tlaciarne',{waitUntil:'domcontentloaded'})).status(),200);
    await tiles().first().waitFor({state:'visible'});
    assert.deepEqual((await tiles().allTextContents()).map(s=>s.trim()).sort(),expected);
    for(const tile of await tiles().all())assert.equal(await tile.isVisible(),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth+1),true);
    const itemList=await page.evaluate(()=>Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map(node=>JSON.parse(node.textContent)).flat().find(item=>item['@type']==='CollectionPage').mainEntity);
    assert.equal(itemList.numberOfItems,28);assert.equal(new Set(itemList.itemListElement.map(item=>item.url)).size,28);
    for(const brand of ['Konica Minolta','DEVELOP','Sharp','Pantum','Utax']){
      await page.goto(origin+'/tlaciarne',{waitUntil:'domcontentloaded'});
      const tile=tiles().filter({hasText:brand});
      assert.equal(await tile.evaluate(a=>a.scrollWidth <= a.clientWidth+1),true,brand);
      await tile.click();
      await page.waitForURL(/\/tlaciarne\/[^/]+$/);
      const root=page.locator(mobile?'.tm-printer-mobile[data-printer-finder]':'.printer-desktop-fallback[data-printer-finder]');
      const model=root.locator('.printer-popular-grid a').first();
      await model.waitFor({state:'visible'});
      await model.click();
      await page.waitForURL(/\/tlaciarne\/[^/]+\/[^/]+$/);
      assert.notEqual(await page.title(),'Model tlačiarne sa nenašiel | ToneryMaxim.sk');
    }
    await page.goto(origin+'/tlaciarne',{waitUntil:'domcontentloaded'});
    await tiles().filter({hasText:'Dymo'}).click();
    await page.waitForURL(/\/produkty\?/);
    assert.equal(new URL(page.url()).searchParams.get('brand'),'Dymo');
    const response=await context.request.get(origin+'/api/products?refine=1&brand=Dymo');
    assert.equal(response.status(),200);assert.equal((await response.json()).total,1);
    console.log(`Printer brand directory: ${viewport.width}px, 28 brands, 5 model journeys, exact Dymo fallback passed`);
    await context.close();
  }
}finally{
  await browser?.close();
  child.kill('SIGTERM');await new Promise(resolve=>{if(child.exitCode!==null)resolve();else child.once('exit',resolve)});
  await rm(dir,{recursive:true,force:true});
}
