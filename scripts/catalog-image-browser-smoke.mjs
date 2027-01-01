// Actual built storefront with synthetic, clearly separated catalogue and media.
// Never contacts Woo or creates an order. Exercises real image decode, the
// persistent exact-byte endpoint, dynamic galleries, listing and purchase UI.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir,mkdtemp,writeFile,rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
const dir=await mkdtemp(join(tmpdir(),'tm-image-browser-'));
const origin='https://www.coloriq.store/wp-content/uploads/2026/12/';
const photos=(prefix)=>Array.from({length:5},(_,i)=>origin+`${prefix}-${i}-v7-${String(i).repeat(32)}.jpg`);
const good=photos('good'),partial=photos('partial'),down=photos('down'),slow=photos('slow'),late=photos('late');
const product=(id,slug,images)=>({id,sku:'PHOTO-FIXTURE-'+id,slug,name:`Xerox Foto ${slug} kompatibilná sada tonerov CMYK (4 ks)`,price:'31.78',regular_price:'31.78',product_type_key:'compatible',product_type_label:'Kompatibilný',product_brand:'Xerox',image:images[0],images,stock_status:'instock',stock_quantity:20,page_yield:'2 000 strán',color:'CMYK',compatible_printers:['Xerox Phaser 6000'],search_text:'xerox photo fixture 6000 kompatibilna sada'});
const products=[product(101,'fixture-photo-good',good),product(102,'fixture-photo-partial',partial),product(103,'fixture-photo-down',down),product(104,'fixture-photo-slow',slow),product(105,'fixture-photo-late',late)];
await writeFile(join(dir,'products.json'),JSON.stringify({ok:true,version:4,total:5,generated_at:new Date().toISOString(),products}));
const bytes=await sharp({create:{width:512,height:512,channels:3,background:'#274663'}}).jpeg().toBuffer();
const hash=url=>createHash('sha256').update(url).digest('hex');
await mkdir(join(dir,'image-audit','photos'),{recursive:true});
await writeFile(join(dir,'image-audit','photos',hash(partial[2])+'.img'),bytes);
const port=Number(process.env.TM_IMAGE_TEST_PORT||4408),base=`http://127.0.0.1:${port}`;
const shim=join(dir,'offline.mjs');await writeFile(shim,`import os from 'node:os'; os.networkInterfaces=()=>({lo:[{address:'127.0.0.1',netmask:'255.0.0.0',family:'IPv4',mac:'00:00:00:00:00:00',internal:true,cidr:'127.0.0.1/8'}]}); globalThis.fetch=async()=>{throw new Error('Offline image fixture blocks external server requests')};`);
const child=spawn(process.execPath,['--import',shim,'./dist/server/entry.mjs'],{env:{PATH:process.env.PATH,HOST:'127.0.0.1',PORT:String(port),NODE_ENV:'production',TM_CACHE_DIR:dir,TM_DISABLE_BACKGROUND_WORKERS:'1',TM_DISABLE_INDEXNOW:'1',OPENAI_ASSISTANT_ENABLED:'0'},stdio:['ignore','pipe','pipe']});
let logs='';child.stdout.on('data',d=>logs+=d);child.stderr.on('data',d=>logs+=d);
try {
 for(let i=0;i<100&&!logs.includes('Server listening');i++){if(child.exitCode!==null)throw Error(logs);await new Promise(r=>setTimeout(r,100));}assert.match(logs,/Server listening/);
 const realBackup=await fetch(base+'/api/catalog-image?url='+encodeURIComponent(partial[2]));assert.equal(realBackup.status,200);assert.equal(realBackup.headers.get('content-type'),'image/jpeg');assert.deepEqual(Buffer.from(await realBackup.arrayBuffer()),bytes);
 for(const source of [down[0], 'https://evil.example/a.jpg','file:///etc/passwd'])assert.equal((await fetch(base+'/api/catalog-image?url='+encodeURIComponent(source))).status,404);
 const engines=await import(process.env.TM_PLAYWRIGHT_MODULE||'playwright');
 const names=process.env.TM_IMAGE_TEST_ENGINE?[process.env.TM_IMAGE_TEST_ENGINE]:['chromium','firefox','webkit'];
 for(const name of names){
  const browser=await engines[name].launch({headless:true,...(process.env.TM_IMAGE_TEST_CHROMIUM_PATH&&name==='chromium'?{executablePath:process.env.TM_IMAGE_TEST_CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}: {})});
  try {for(const width of [393,1440]){
   const context=await browser.newContext({viewport:{width,height:900},hasTouch:width<500,...(name!=='firefox'?{isMobile:width<500}: {})});
   let backupRequests=0;
   await context.route('**/*',async route=>{
    const url=route.request().url();
    // This isolated image fixture has no WooCommerce backend or customer account.
    if(url===base+'/api/cart-benefits' && route.request().method()==='POST'){
     return route.fulfill({status:200,json:{ok:true,customerId:0,loyalty:{ok:false,points:0,discountValue:0,paperReward:null},coupon:null,cartExit:null}});
    }
    if(url.startsWith(base)){if(url.includes('/api/catalog-image?'))backupRequests++;return route.continue();}
    if(url.startsWith(origin)){
     const file=url.replace(origin,'');
     if(file.startsWith('late-')) {await new Promise(r=>setTimeout(r,5400));return route.fulfill({status:200,contentType:'image/jpeg',body:bytes}).catch(()=>undefined);}
     if(file.startsWith('slow-')) {await new Promise(r=>setTimeout(r,15000));return route.fulfill({status:503,body:'Slow fixture'}).catch(()=>undefined);}
     if(file.startsWith('good-') || file.startsWith('partial-0-') || (file.startsWith('partial-4-') && !file.endsWith('-300x300.jpg')))return route.fulfill({status:200,contentType:'image/jpeg',body:bytes});
     return route.fulfill({status:404,contentType:'text/html',body:'Missing fixture'});
    }
    return route.abort();
   });
   const page=await context.newPage();const errors=[];page.on('pageerror',err=>errors.push(err.message));
   const goto=async slug=>{const start=performance.now();assert.equal((await page.goto(base+'/produkt/'+slug,{waitUntil:'domcontentloaded'})).status(),200);await page.locator('.product-gallery .thumbs button').first().waitFor({state:'attached'});return start;};
   const checkCTA=async()=>{assert.match(await page.locator('h1').innerText(),/Xerox Foto/);assert.ok(await page.locator('.add-main').count());assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);};
   const main=page.locator('.main-image img');const visibleThumbs=page.locator('.product-gallery .thumbs button:visible');
   const isDecoded=()=>main.evaluate(img=>img.complete&&img.naturalWidth>0);
   let start=await goto(products[0].slug);
   await page.waitForFunction(()=>document.querySelectorAll('.product-gallery .thumbs button:not([hidden]) img').length===5&&Array.from(document.querySelectorAll('.product-gallery .thumbs img')).every(img=>img.complete&&img.naturalWidth>0));assert.equal(await visibleThumbs.count(),5);assert.ok(await isDecoded());assert.equal(backupRequests,0);await checkCTA();
   console.log(JSON.stringify({name,width,case:'healthy 5 of 5',ms:Math.round(performance.now()-start)}));
   await visibleThumbs.nth(4).click();await page.waitForFunction(()=>document.querySelector('.main-image img')?.naturalWidth>0);await page.locator('[data-zoom-image]').click();await page.locator('[data-image-zoom-modal]').waitFor({state:'visible'});await page.keyboard.press('Escape');
   start=await goto(products[1].slug);
   await page.waitForFunction(()=>{const buttons=[...document.querySelectorAll('.product-gallery .thumbs button')];return buttons.length===5&&buttons[0].dataset.photoReady==='true'&&buttons[2].dataset.photoReady==='true'&&buttons[4].dataset.photoReady==='true'&&buttons[1].hidden&&buttons[3].hidden;});
   assert.equal(await visibleThumbs.count(),3);assert.ok(await isDecoded());await checkCTA();
   await page.locator('.thumbs button').nth(2).click();await page.waitForFunction(()=>{const img=document.querySelector('.main-image img');return img?.naturalWidth>0&&img.getAttribute('src').startsWith('/api/catalog-image?');});
   await page.locator('[data-zoom-image]').click();await page.locator('[data-image-zoom-modal]').waitFor({state:'visible'});await page.waitForFunction(()=>document.querySelector('[data-zoom-modal-image]')?.naturalWidth>0);await page.keyboard.press('Escape');
   console.log(JSON.stringify({name,width,case:'3 working, 2 hidden, cached exact photo and zoom',ms:Math.round(performance.now()-start),backupRequests}));
   start=await goto(products[2].slug);
   await page.waitForFunction(()=>{const m=document.querySelector('.main-image img');return m?.dataset.photoUnavailable==='true'&&m.naturalWidth>0&&document.querySelector('.product-gallery .thumbs')?.hidden;});
   assert.equal(await visibleThumbs.count(),0);assert.match(await main.getAttribute('src'),/tm-photo-unavailable\.svg/);assert.equal(await page.locator('[data-zoom-image]').isVisible(),false);await checkCTA();
   console.log(JSON.stringify({name,width,case:'all unavailable, neutral label and buy action',ms:Math.round(performance.now()-start)}));
   start=await goto(products[4].slug);
   await main.scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>{const m=document.querySelector('.main-image img');return m?.naturalWidth>0&&m.dataset.photoPending!=='true';},{},{timeout:12500});
   assert.notEqual(await main.getAttribute('src'),'/images/tm-photo-unavailable.svg');assert.notEqual(await main.getAttribute('data-photo-unavailable'),'true');
   console.log(JSON.stringify({name,width,case:'slow but valid, cold backup does not cancel origin',ms:Math.round(performance.now()-start)}));
   start=await goto(products[3].slug);
   await main.scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>{const m=document.querySelector('.main-image img');return m?.dataset.photoUnavailable==='true'&&m.naturalWidth>0;},{},{timeout:12500});
   assert.ok(performance.now()-start<11500,'Slow origin must be bounded by fallback');
   console.log(JSON.stringify({name,width,case:'slow origin bounded',ms:Math.round(performance.now()-start)}));
   // The catalogue is a separate SSR/dynamic render and uses the same shared
   // image recovery. Test without a transaction or cart write on production.
   assert.equal((await page.goto(base+'/produkty?s=PHOTO-FIXTURE-103',{waitUntil:'domcontentloaded'})).status(),200);
   const row=page.locator('.tm-product-row').filter({hasText:'fixture-photo-down'}).first();
   await row.waitFor({state:'visible'});await row.scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>Array.from(document.querySelectorAll('.tm-product-row')).some(r=>r.textContent.includes('fixture-photo-down')&&r.querySelector('.tm-row-photo img')?.dataset.photoUnavailable==='true'));
   assert.match(await row.locator('.tm-row-photo img').getAttribute('src'),/tm-photo-unavailable\.svg/);
   // Jumping straight to a new document can cancel the drawer's pending POST
   // in WebKit. Verify the actual response and rendered price before navigation.
   const benefits = page.waitForResponse(r=>r.url()===base+'/api/cart-benefits' && r.request().method()==='POST');
   await row.locator('.tm-row-buy > button').click();
   const response = await benefits;
   assert.equal(response.status(),200);
   assert.equal((await response.json()).ok,true);
   const summary = page.locator('[data-add-cart-summary]');
   await summary.getByText('Spolu za tovar',{exact:true}).waitFor({state:'visible'});
   assert.match(await summary.innerText(),/31,78/);
   assert.equal((await page.goto(base+'/kosik',{waitUntil:'domcontentloaded'})).status(),200);
   const cart=page.locator('.cart-item').filter({hasText:'fixture-photo-down'}).first();await cart.waitFor({state:'visible'});
   await page.waitForFunction(()=>document.querySelector('.cart-item-image img')?.dataset.photoUnavailable==='true');
   assert.match(await cart.locator('.cart-item-image img').getAttribute('src'),/tm-photo-unavailable\.svg/);
   assert.match(await cart.innerText(),/31,78/);
   assert.deepEqual(errors,[]);
   await context.close();
  }}finally{await browser.close();}
 }
 console.log('Catalogue image browser scenarios passed.');
} finally {if(child.exitCode===null){child.kill('SIGTERM');await new Promise(r=>child.once('exit',r));}await rm(dir,{recursive:true,force:true});}
