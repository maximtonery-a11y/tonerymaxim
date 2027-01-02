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
// Three real catalogue types for the same synthetic SKU family. The data is
// disposable and never touches Woo or the real catalogue.
const brother = products[brands.indexOf('Brother')];
Object.assign(brother, {
  name:'Brother TN-2421 čierny originálny toner', sku:'FIXTURE-TN2421-O', slug:'fixture-tn2421-o',
  price:58.71, color:'Čierna', capacity:'3000 strán', page_yield:'3000', oem_codes:'TN-2421', mpn:'TN-2421',
  cartridge_brand:'Brother', product_type_key:'original'
});
products.push(
  {...brother, id:1001, sku:'FIXTURE-TN2421-C', slug:'fixture-tn2421-c',
    name:'Brother TN-2421 čierny kompatibilný toner', price:12.39, product_type_key:'compatible', cartridge_brand:'toneryMAXIM'},
  {...brother, id:1002, sku:'FIXTURE-TN2421-R', slug:'fixture-tn2421-r',
    name:'Brother TN-2421 čierny renovovaný toner Patent Free', price:32.60, product_type_key:'renovated', cartridge_brand:'Abix'}
);
// Dedicated optický valec fixture, separate model and OEM codes; includes
// multiple rows in a single type group and no chip on the drum.
const b2445 = {...brother, id:1090, sku:'FIXTURE-TN2510-C',slug:'fixture-tn2510-c',
  name:'Brother TN-2510 čierny kompatibilný toner',price:12.39,product_type_key:'compatible',
  cartridge_brand:'toneryMAXIM',oem_codes:'TN-2510',mpn:'TN-2510',
  compatible_printers:['Brother HL-L2445DW'],description:'S čipom',capacity:'1200 strán',page_yield:'1200'};
products.push(b2445,{...b2445,id:1091,sku:'FIXTURE-DR2510-C',slug:'fixture-dr2510-c',
  name:'Brother DR-2510 čierny kompatibilný optický valec',price:14.76,
  description:'Samostatný optický valec',oem_codes:'DR-2510',mpn:'DR-2510',
  capacity:'15000 strán',page_yield:'15000'});
// Priority-guide printer, matching the actual problematic Canon model, has
// all three types plus separately sold hardware (never counted as a supply).
const canonModel={...brother,id:1100,sku:'FIXTURE-CRG067-O',slug:'fixture-crg067-o',
  name:'Canon CRG-067BK čierny originálny toner',price:80.54,product_brand:'Canon',
  cartridge_brand:'Canon',compatible_printers:['Canon i-SENSYS MF655CDW'],
  oem_codes:'CRG-067',mpn:'CRG-067',capacity:'1350 strán',page_yield:'1350'};
products.push(canonModel,
  {...canonModel,id:1101,sku:'FIXTURE-CRG067-C',slug:'fixture-crg067-c',name:'Canon CRG-067BK čierny kompatibilný toner',price:19.90,product_type_key:'compatible',cartridge_brand:'toneryMAXIM'},
  {...canonModel,id:1102,sku:'FIXTURE-CRG067-R',slug:'fixture-crg067-r',name:'Canon CRG-067BK čierny renovovaný toner Patent Free',price:32.90,product_type_key:'renovated',cartridge_brand:'Abix'},
  {...canonModel,id:1103,sku:'FIXTURE-CANON-MF655CDW',slug:'fixture-canon-mf655cdw',name:'Canon i-SENSYS MF655CDW farebná laserová tlačiareň',price:299,product_type_key:'product',oem_codes:'',mpn:'MF655CDW'});
// Independently scoped CRG-069 fixture to exercise Variant C without modifying the
// existing three-type model fixture or its exact product counts.
const c69=(id,code,color,capacity,price,stock=true,pack=false)=>({
  ...canonModel,id,sku:'FIXTURE-C69-'+id,slug:'fixture-c69-'+id,
  name:'Canon CRG-069'+code+' '+color+' '+(pack?'kompatibilná sada tonerov (4 ks)':'kompatibilný toner'),
  color,capacity,page_yield:pack?'':capacity,yield_pages:pack?'':capacity,
  price,stock_status:stock?'instock':'outofstock',stock_quantity:stock?10:0,
  product_type_key:'compatible',cartridge_brand:'toneryMAXIM',
  compatible_printers:['Canon i-SENSYS LBP673Cdw','Canon i-SENSYS MF754Cdw'],
  oem_codes:'CRG-069'+code,mpn:'CRG-069'+code,description:'S čipom',
});
const c69set=(id,high,price,stock)=>c69(id,high?'H':'','CMYK',
  'Čierna: '+(high?3130:1350)+' strán; Azúrová: '+(high?2350:1250)+' strán; Purpurová: '+(high?2350:1250)+' strán; Žltá: '+(high?2350:1250)+' strán',price,stock,true);
products.push(c69set(1200,false,94.53,false),c69set(1201,true,95.26,true),
  c69(1202,'BK','Čierna','1350 strán',26.19),c69(1203,'HBK','Čierna','3130 strán',26.46),
  c69(1204,'C','Azúrová','1250 strán',26.22),c69(1205,'HC','Azúrová','2350 strán',26.46));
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
    const picker = id => page.locator(`[data-printer-brand-picker="${id}"]`);
    const tiles = () => picker(mobile ? 'printer-index-mobile' : 'printer-index-desktop').locator('[data-brand-tile]');
    const dialog = page.locator('[data-brand-modal]');
    const expectedMain = ['HP','Brother','Canon','Epson','Samsung','Xerox','Lexmark','Kyocera','OKI','Ricoh','Toshiba','Dell'];
    const expectedOther = expected.filter(name=>!expectedMain.includes(name)).sort((a,b)=>a.localeCompare(b,'sk',{sensitivity:'base'}));
    const checkPicker = async (container, {images=false}={}) => {
      await container.waitFor({state:'visible'});
      const links=container.locator('[data-brand-tile]');
      assert.deepEqual((await links.allTextContents()).map(s=>s.trim()).sort(),expected);
      const groups=container.locator('[data-brand-group]');
      assert.equal(await groups.count(),2);
      assert.deepEqual((await groups.nth(0).locator('[data-brand-tile]').allTextContents()).map(s=>s.trim()),expectedMain);
      assert.deepEqual((await groups.nth(1).locator('[data-brand-tile]').allTextContents()).map(s=>s.trim()),expectedOther);
      assert.equal(await groups.nth(0).locator('.tm-brand-picker-grid').evaluate(grid=>getComputedStyle(grid).gridTemplateColumns.split(' ').length),mobile?3:6);
      for(const tile of await links.all()){
        assert.equal(await tile.isVisible(),true);
        assert.equal(await tile.evaluate(a=>a.scrollWidth <= a.clientWidth+1),true,await tile.textContent());
      }
      assert.equal(await container.evaluate(el=>el.scrollWidth <= el.clientWidth+1),true);
      assert.equal(await links.locator('img').count(),27);
      if(images) {
        for(const img of await links.locator('img').all()){
          await img.scrollIntoViewIfNeeded();
          await img.evaluate(im=>im.decode());
          assert.equal(await img.evaluate(im=>im.naturalWidth>0),true);
        }
      }
      const search=container.locator('[data-brand-search]');
      await search.waitFor({state:'visible'});
      await search.fill('konica');
      assert.equal(await links.filter({visible:true}).count(),1);
      assert.equal(await links.filter({visible:true}).innerText(),'Konica Minolta');
      await search.fill('no-such-brand');
      assert.equal(await links.filter({visible:true}).count(),0);
      assert.match(await container.locator('[data-brand-search-status]').innerText(),/Žiadna/);
      await search.fill('');
      assert.equal(await links.filter({visible:true}).count(),28);
    };
    const start=performance.now();
    assert.equal((await page.goto(origin+'/',{waitUntil:'domcontentloaded'})).status(),200);
    const home=page.locator(mobile?'.tm-home-brands':'.brand-grid');
    await home.waitFor({state:'visible'});
    assert.equal(await page.locator('[data-printer-brand-picker="home-mobile"], [data-printer-brand-picker="home-desktop"]').count(),0);
    const homeLinks=await home.locator('a').evaluateAll(links=>links.map(a=>a.getAttribute('href')));
    assert.deepEqual(homeLinks,mobile?['/tlaciarne/hp','/tlaciarne/canon','/tlaciarne/brother','/tlaciarne/epson','/tlaciarne']:['/tlaciarne/hp','/tlaciarne/canon','/tlaciarne/brother','/tlaciarne/epson','/tlaciarne/xerox','/tlaciarne/samsung']);
    assert.equal(await home.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),mobile?5:7);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth+1),true);
    console.log(`Restored homepage ${viewport.width}px: ${homeLinks.length} original links, ${Math.round(performance.now()-start)}ms to visible grid in local fixture`);
    let homeUrls;
    if(mobile){
      // Original mobile shortcut navigates straight to the full printer index.
      await home.locator('a[href="/tlaciarne"]').click();
      await page.waitForURL(/\/tlaciarne$/);
      await checkPicker(picker('printer-index-mobile'),{images:true});
      homeUrls=await tiles().evaluateAll(links=>links.map(a=>a.getAttribute('href')));
      await tiles().filter({hasText:'Samsung'}).click();
      await page.waitForURL(/\/tlaciarne\/samsung$/);
    }else{
      const open=home.locator('button[data-open-brand-modal]');
      assert.match(await open.innerText(),/Ďalšie značky/);
      await open.click();
      await dialog.waitFor({state:'visible'});
      await checkPicker(picker('brand-dialog'),{images:true});
      homeUrls=await dialog.locator('[data-brand-tile]').evaluateAll(links=>links.map(a=>a.getAttribute('href')));
      assert.equal(await dialog.evaluate(el=>el.getBoundingClientRect().width <= window.innerWidth && el.getBoundingClientRect().height <= window.innerHeight+1),true);
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      assert.equal(await open.evaluate(el=>document.activeElement===el),true);
      await open.click();
      await dialog.locator('[data-brand-tile="samsung"]').click();
      await page.waitForURL(/\/tlaciarne\/samsung$/);
    }
    // The full chooser must already be rendered before model API results are available.
    const allOnBrand=page.locator('[data-open-brand-list]:visible');
    await allOnBrand.click();
    await checkPicker(picker('brand-dialog'));
    assert.deepEqual(await dialog.locator('[data-brand-tile]').evaluateAll(links=>links.map(a=>a.getAttribute('href'))),homeUrls);
    await dialog.locator('[data-brand-tile="brother"]').click();
    await page.waitForURL(/\/tlaciarne\/brother$/);
    assert.equal((await page.goto(origin+'/tlaciarne',{waitUntil:'domcontentloaded'})).status(),200);
    await checkPicker(picker(mobile?'printer-index-mobile':'printer-index-desktop'));
    assert.deepEqual(await tiles().evaluateAll(links=>links.map(a=>a.getAttribute('href'))),homeUrls);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth+1),true);
    if(!mobile){
      for(const href of homeUrls){
        const response=await context.request.get(origin+href);
        assert.equal(response.status(),200,href);
      }
    }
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
    console.log(`Printer brand directory: ${viewport.width}px, original homepage shortcut and complete selectors match 28 brands, 27 decoded logo assets, search, dialog, 5 model journeys, exact Dymo fallback passed`);
    // Exercise the new catalogue presentation in the built SSR app, including
    // both actual routes, the client filter renderer, semantic content and cart.
    const expectedTypes=['compatible','original','renovated'];
    const expectedColors=['rgb(237, 249, 242)','rgb(237, 245, 255)','rgb(255, 246, 233)'];
    // Guard against the desktop stock control consuming the entire row, collapsing
    // both the result count and sort to zero / native arrow width only.
    const checkToolbar=async()=>{
      if(mobile && await page.locator('[data-model-filters-open]').count())await page.locator('[data-model-filters-open]').waitFor({state:'visible'});
      const toolbar=await page.locator('.tm-list-actions').evaluate(el=>{
        const box=x=>{const r=x.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom};};
        const count=el.querySelector('.tm-list-count'),stock=el.querySelector('.tm-list-stock'),sort=el.querySelector('select'),filter=el.querySelector('.tm-list-more > button');
        const sr=getComputedStyle(sort),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
        ctx.font=sr.fontWeight+' '+sr.fontSize+' '+sr.fontFamily;
        const longest=Math.max(...Array.from(sort.options,o=>ctx.measureText(o.textContent).width));
        return {outer:box(el),count:box(count),stock:box(stock),sort:box(sort),filter:filter?box(filter):null,longest,innerWidth:innerWidth,stockLabel:stock.textContent.trim(),sortText:sort.options[sort.selectedIndex].textContent};
      });
      const {outer,count,stock,sort,filter,longest}=toolbar;
      if(mobile){
        assert.ok(count.w===0 && stock.w===0, 'old count and stock rows must be hidden on phones');
        assert.ok(await page.locator('.tm-list-types').isHidden(),'old type grid hidden');
        assert.ok(filter && filter.w>=115 && filter.h>=44 && sort.w>=115 && sort.h>=44, `compact controls ${viewport.width}px: ${JSON.stringify(toolbar)}`);
        assert.ok(Math.abs(filter.y-sort.y)<=2 && Math.abs(filter.bottom-sort.bottom)<=2 && filter.right<=sort.x+1, 'one row without overlap');
        assert.ok(sort.w>=longest+18,'sort option fits');
        assert.ok(filter.x>=outer.x-1&&sort.right<=outer.right+1,'compact toolbar fits');
        assert.ok(await page.locator('.tm-filter-phone-label small').isVisible(),'product count inside filter trigger');
        const expectedCount=await page.locator('.tm-list-count').textContent();
        assert.equal(await page.locator('.tm-filter-phone-label small').innerText(),expectedCount);
        return;
      }
      assert.ok(count.w>=80 && stock.w>=80 && sort.w>=115 && sort.h>=44,`toolbar control collapsed at ${viewport.width}: ${JSON.stringify(toolbar)}`);
      assert.ok(sort.w>=longest+24,`sort text clipped at ${viewport.width}: ${JSON.stringify(toolbar)}`);
      assert.equal(toolbar.stockLabel,'Iba skladom');
      for(const r of [count,stock,sort,filter].filter(r=>r&&r.w>0))assert.ok(r.x>=outer.x-1&&r.right<=outer.right+1,`toolbar overflow at ${viewport.width}: ${JSON.stringify(toolbar)}`);
      const controls=[count,stock,sort,filter].filter(r=>r&&r.w>0);
      for(let i=0;i<controls.length;i++)for(let j=i+1;j<controls.length;j++){
        const a=controls[i],b=controls[j];
        assert.ok(a.right<=b.x+1||b.right<=a.x+1||a.bottom<=b.y+1||b.bottom<=a.y+1,`toolbar overlaps at ${viewport.width}: ${JSON.stringify(toolbar)}`);
      }
      if(viewport.width>=1024){assert.ok(sort.w>=185&&stock.w<=200&&count.w>=100);assert.ok(Math.abs(stock.y-sort.y)<=1);}
    };
    const checkDispatchTypography=async row=>{
      const style=await row.evaluate(el=>{
        const values=s=>{const node=el.querySelector(s);if(!node)return null;const c=getComputedStyle(node);return {size:parseFloat(c.fontSize),weight:Number(c.fontWeight),font:c.fontFamily,color:c.color};};
        return {dispatch:values('.tm-dispatch-copy strong'),date:values('.tm-dispatch-copy small'),estimate:values('.tm-catalog-eta small'),window:values('.tm-catalog-eta b')};
      });
      const {dispatch,date,estimate,window}=style;
      if(!mobile){
        assert.ok(estimate&&window,'delivery facts present');
        assert.equal(estimate.font,window.font,'one typeface');assert.equal(estimate.size,13);assert.equal(window.size,14);
        assert.equal(window.weight,650);assert.equal(estimate.weight,500);
        const back=await row.locator('.is-backorder').count();
        if(back){
          assert.ok(await row.locator('.tm-dispatch').isHidden(),'no duplicate backorder dispatch');
          assert.equal(await row.locator('.tm-catalog-eta b').innerText(),'3–10 pracovných dní');
        }else{
          assert.ok(await row.locator('.tm-dispatch').isVisible(),'stocked dispatch visible');
          assert.equal(dispatch.font,window.font);assert.equal(dispatch.size,window.size);assert.equal(dispatch.weight,window.weight);
          if(date)assert.deepEqual(date,dispatch,'same date typography');
        }
        return;
      }
      assert.ok(dispatch&&estimate&&window,'shipping text visible in both listing routes');
      assert.ok(dispatch.size>estimate.size&&dispatch.weight>estimate.weight,'dispatch is the primary information');
      assert.equal(dispatch.weight,700);
      if(date)assert.deepEqual(date,dispatch,'dispatch date uses the same typography as the primary title');
      assert.deepEqual(window,estimate,'delivery estimate and date use matching secondary typography');
      assert.equal(dispatch.font,estimate.font,'one typeface');
      assert.equal(estimate.size,12);
      assert.equal(estimate.weight,500);
    };
    const checkParameterBlocks=async (row,hasCost=true)=>{
      if(!mobile){
        const specs=row.locator('.tm-pc-specs');
        assert.ok(await specs.isVisible());
        assert.match(await specs.innerText(),/Farba/);assert.match(await specs.innerText(),/Výťažnosť/);
        assert.ok(await row.locator('.tm-row-meta').isHidden(),'old mobile panel removed on PC');
        const values=await specs.locator('b').evaluateAll(nodes=>nodes.map(el=>{const c=getComputedStyle(el);return [c.fontFamily,c.fontSize,c.fontWeight]}));
        assert.ok(values.every(x=>JSON.stringify(x)===JSON.stringify(values[0])),'one specification style');
        assert.equal(await specs.locator('[data-pc-thousand-cost]').count(),hasCost?1:0,'only verified single capacity cost');
        assert.equal(await specs.locator('[data-pc-page-cost]').count(),0);
        const bounds=await specs.boundingBox(),buy=await row.locator('.tm-row-buy').boundingBox();
        assert.ok(bounds&&buy&&bounds.x+bounds.width<=buy.x+1,'parameters do not overlap purchase');
        return;
      }
      const meta=row.locator('.tm-row-meta'),color=row.locator('.tm-meta-color'),capacity=row.locator('.tm-yield');
      assert.ok(await meta.isVisible()&&await color.isVisible()&&await capacity.isVisible(),'both specifications visible');
      assert.equal(await meta.evaluate(el=>getComputedStyle(el).display),'grid');
      const [m,c,y]=await Promise.all([meta.boundingBox(),color.boundingBox(),capacity.boundingBox()]);
      for(const b of [c,y])assert.ok(b&&m&&b.x>=m.x-1&&b.x+b.width<=m.x+m.width+1&&b.y>=m.y-1&&b.y+b.height<=m.y+m.height+1,'specification inside block');
      if(c.x<y.x-3)assert.ok(Math.abs((c.y+c.height/2)-(y.y+y.height/2))<=2,'aligned specification centers');
      const cost=row.locator('.tm-cost-per-page');
      if(hasCost){
        assert.ok(await cost.isVisible(),'unit price visible on mobile and desktop');
        assert.equal(await cost.locator('.tm-page-cents').count(),0);
        assert.match(await cost.innerText(),/1\s000 strán/);
        const metrics=await cost.evaluate(el=>({background:getComputedStyle(el).backgroundColor,unit:parseFloat(getComputedStyle(el).fontSize)}));
        assert.ok(metrics.unit>=13,'legible price per thousand pages');
        assert.notEqual(metrics.background,'rgba(0, 0, 0, 0)');
        const b=await cost.boundingBox(),cta=await row.locator('.tm-row-buy > button').boundingBox();
        assert.ok(b&&cta&&!(Math.min(b.x+b.width,cta.x+cta.width)-Math.max(b.x,cta.x)>2&&Math.min(b.y+b.height,cta.y+cta.height)-Math.max(b.y,cta.y)>2),'unit cost does not overlap CTA');
      }else assert.equal(await cost.count(),0,'no invented price per page for mixed CMYK capacity');
    };
    // Measure rendered text (not just grid item boxes, which can hide label overflow).
    const checkDesktopPolish=async (row,label)=>{
      const layout=await row.evaluate(el=>{
        const box=n=>{const b=n.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height};};
        const textBox=n=>{const r=document.createRange();r.selectNodeContents(n);const b=r.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom};};
        const specs=el.querySelector('.tm-pc-specs');
        const pairs=[...specs.children].filter(n=>n.tagName==='SPAN').map(n=>({label:n.textContent,caption:textBox(n),value:textBox(n.nextElementSibling)}));
        const qty=el.querySelector('.tm-pc-quantity[data-pc-bulk="1"]');
        const options=qty?.querySelector('.tm-pc-quantity-options');
        const color=specs.querySelector('.tm-pc-color');
        return {pairs,specs:box(specs),wide:specs.hasAttribute('data-pc-wide-capacity'),color:{text:color.textContent.trim(),height:box(color).height,lineHeight:parseFloat(getComputedStyle(color).lineHeight)},bulk:options?{cta:box(el.querySelector('.tm-row-buy > button')),options:box(options),buttons:[...options.children].map(box),overflow:[options,...options.querySelectorAll('.tm-pc-stepper,output,.tm-pc-tier')].some(n=>n.scrollWidth>n.clientWidth+1)}:null};
      });
      for(const {label:caption,caption:a,value:b} of layout.pairs){
        assert.ok(a.right+6<=b.left || a.bottom+3<=b.top,label+' overlapping specification '+caption+' '+JSON.stringify(layout));
        for(const r of [a,b])assert.ok(r.left>=layout.specs.left-1&&r.right<=layout.specs.right+1,label+' specification text outside column '+caption);
      }
      if(layout.wide){const {caption,value}=layout.pairs.find(p=>p.label==='Výťažnosť');assert.ok(value.top>=caption.bottom+3,label+' mixed capacity must use its own line');}
      if(layout.color.text==='CMYK')assert.ok(layout.color.height<=layout.color.lineHeight+1,label+' CMYK swatch label must stay on one line '+JSON.stringify(layout.color));
      if(layout.bulk){
        const {cta,options,buttons,overflow}=layout.bulk;
        assert.equal(buttons.length,3,label+' stepper and both tiers');
        assert.ok(buttons[0].right+4<=cta.left && Math.abs(buttons[0].top-cta.top)<=1,label+' stepper next to cart');
        assert.ok(buttons[1].top>=Math.max(buttons[0].bottom,cta.bottom)-1,label+' tiers below controls');
        assert.ok(!overflow,label+' quantity control text overflow '+JSON.stringify(layout.bulk));
        for(const [i,b] of buttons.entries()){
          if(i)assert.ok(Math.abs(b.top-buttons[1].top)<=1&&Math.abs(b.bottom-buttons[1].bottom)<=1,label+' quantity tiers must stay aligned');
          assert.ok(b.height>=44&&b.width>=44,label+' usable quantity targets');
          if(i>1)assert.ok(b.left>=buttons[i-1].right+4,label+' quantity controls overlap');
        }
        assert.ok(buttons.at(-1).right<=options.right+1,label+' all controls within purchase column');
      }
    };
    // Toggle only the new CSS class in the same built app, same data, browser,
    // viewport and fonts. This reproduces the previous class-independent layout;
    // no mutation of live pages, product data, or cart logic.
    const checkCompactCard=async (row, label, first=false)=>{
      const result=await row.evaluate(el=>{
        const active=el.classList.contains('tm-compact-mobile-card');
        const grouped=el.classList.contains('tm-grouped-type');
        const measure=()=>{
          const origin=el.getBoundingClientRect();
          const rect=sel=>{
            const node=el.querySelector(sel);
            if(!node || !node.getClientRects().length)return null;
            const r=node.getBoundingClientRect();
            if(r.width===0||r.height===0)return null;
            return {x:Math.round(r.left-origin.left),y:Math.round(r.top-origin.top),w:Math.round(r.width),h:Math.round(r.height),right:Math.round(r.right-origin.left),bottom:Math.round(r.bottom-origin.top)};
          };
          return {height:Math.round(origin.height),top:Math.round(origin.top+scrollY),
            cta:rect('.tm-row-buy > button'),price:rect('.tm-row-buy > strong'),
            compat:rect('.tm-row-compat > :is(button,a)'),eta:rect('.tm-catalog-eta'),
            dispatch:rect('.tm-dispatch'),stock:rect('.tm-stock-dot'),title:rect('.tm-row-main h2'),
            badge:rect('.tm-type-badge'),chip:rect('.tm-chip-variant'),photo:rect('.tm-row-photo'),
            vat:rect('.tm-row-buy > small:first-of-type'),cost:rect('.tm-cost-per-page'),
            reason:rect('.tm-variant-c-reason'),lowest:rect('.tm-lowest-price'),
            width:Math.round(origin.width),overflow:el.scrollWidth>el.clientWidth+2};
        };
        const after=measure();
        el.classList.remove('tm-compact-mobile-card');
        const before=measure();
        if(active)el.classList.add('tm-compact-mobile-card');
        return {active,grouped,before,after};
      });
      const {active,grouped,before,after}=result;
      assert.ok(active,'shared compact class missing: '+label);
      for(const field of ['title','photo','stock','price','vat','cta','compat','eta',...(mobile?['dispatch']:[])])assert.ok(after[field],label+' missing '+field);
      assert.ok(after.cta.w>=44&&after.cta.h>=44,label+' touch target');
      assert.ok(!after.overflow,label+' card overflow');
      if(!mobile){
        assert.deepEqual(after,before,label+' desktop is independent of mobile class');
        const desktop=await row.evaluate(el=>{
          const rect=n=>{const b=n.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height}};
          const cols=['.tm-row-identity','.tm-pc-specs','.tm-row-delivery','.tm-row-buy'].map(sel=>rect(el.querySelector(sel)));
          const control=el.querySelector('.tm-pc-stepper');
          const btn=el.querySelector('.tm-row-buy > button');
          const qty=control?rect(control):null;
          return {cols,qty,cta:rect(btn),price:rect(el.querySelector('.tm-row-buy > strong')),old:el.querySelector('.tm-row-quantity')?.getClientRects().length,overflow:Array.from(el.querySelectorAll('.tm-pc-specs,.tm-row-buy,.tm-row-delivery,.tm-row-identity')).some(n=>n.scrollWidth>n.clientWidth+2)};
        });
        assert.ok(desktop.cols.every((c,i)=>!i||c.left>=desktop.cols[i-1].right-2),label+' aligned four columns');
        assert.ok(!desktop.overflow,label+' desktop column overflow '+JSON.stringify(desktop));
        assert.ok(desktop.price.bottom<=desktop.cta.top+1,label+' price CTA overlap');
        assert.ok(desktop.qty&&desktop.qty.right<=desktop.cta.left-4&&Math.abs(desktop.qty.top-desktop.cta.top)<=1,label+' quantity adjacent to purchase');
        assert.ok(!desktop.old,label+' mobile full-width promo hidden');
        await checkDesktopPolish(row,label);
        return;
      }
      const debug=JSON.stringify({label,before,after});
      assert.ok(after.cta.bottom<=before.cta.bottom-12,debug+' CTA did not move up');
      assert.ok(after.price.bottom<=after.compat.y+2 && after.cta.bottom<=Math.min(after.compat.y,after.eta.y)+2,debug+' buy before footer');
      assert.ok(after.stock.bottom<=after.price.y+3&&after.dispatch.bottom<=after.cta.y+3,debug+' availability before buy');
      assert.ok(after.price.right<=after.cta.x+2,debug+' price overlaps CTA');
      assert.ok(after.compat.right<=after.eta.x+2,debug+' footer overlap');
      assert.ok(after.compat.h>=44,debug+' compatibility touch target');
      assert.equal(Boolean(after.badge),!grouped,debug+' type shown only when not grouped');
      assert.equal(Boolean(after.chip),Boolean(before.chip),debug+' chip retained');
      if(before.reason)assert.ok(after.reason&&after.reason.y>=after.cta.bottom-2,debug+' recommendation retained after buy');
      if(before.lowest)assert.ok(after.lowest&&after.lowest.y>=after.cta.bottom-2,debug+' lowest-price retained');
      if(first)assert.ok(after.top+after.cta.bottom<=Math.min(viewport.height,700),debug+' first CTA below usable 700px phone viewport');
      console.log(`Compact card ${viewport.width}px ${label}: CTA y within card ${before.cta.bottom}→${after.cta.bottom}px; card height ${before.height}→${after.height}px; absolute CTA bottom ${after.top+after.cta.bottom}px`);
    };
    async function checkQuantityShortcut(row, quantity) {
      if(!mobile){
        const control=row.locator('.tm-pc-quantity');
        assert.ok(await control.isVisible());
        assert.equal(await row.locator('[data-pc-qty-value]').innerText(),'1 ks');
        assert.match(await control.innerText(),/2–3 ks.*−10 %/s);
        assert.match(await control.innerText(),/4\+ ks.*−25 %/s);
        await control.locator('[data-pc-qty="2"]').click();
        assert.match(await row.locator('[data-pc-total]').innerText(),/22,30/);
        assert.match(await row.locator('[data-pc-thousand-cost]').innerText(),/3,72/);
        await control.locator('[data-pc-step="1"]').click();
        assert.equal(await control.locator('[data-pc-qty-value]').innerText(),'3 ks');
        await control.locator('[data-pc-qty="4"]').click();
        assert.match(await row.locator('[data-pc-total]').innerText(),/37,17/);
        assert.match(await row.locator('[data-pc-thousand-cost]').innerText(),/3,10/);
        assert.match(await control.locator('[data-pc-saving]').innerText(),/12,39/);
        await control.locator('[data-pc-step="1"]').click();
        assert.equal(await control.locator('[data-pc-qty-value]').innerText(),'5 ks');
        assert.ok(await control.locator('[data-pc-step="1"]').isDisabled());
        assert.equal(await control.locator('[data-pc-qty-value]').innerText(),'5 ks','existing stock limit retained');
        await control.locator('[data-pc-qty="'+quantity+'"]').click();
        await row.locator('.tm-row-buy > button').click();
        await page.waitForFunction(q=>JSON.parse(localStorage.getItem('tm_cart_v1')||'[]').some(p=>p.sku==='FIXTURE-TN2421-C' && Number(p.price)===12.39 && Number(p.qty)===q),quantity);
        const close=page.locator('.add-cart-close');if(await close.isVisible())await close.click();
        return;
      }
      const shortcut=row.locator('.tm-row-quantity');
      await shortcut.waitFor({state:'visible'});
      const tiers = await shortcut.locator('summary > span').evaluateAll(nodes => nodes.map(n => ({
        text:n.textContent, bg:getComputedStyle(n).backgroundColor, x:n.getBoundingClientRect().x,
        right:n.getBoundingClientRect().right, fits:n.scrollWidth<=n.clientWidth+1
      })));
      assert.deepEqual(tiers.map(t=>t.text), ['2–3 ks −10 %','4+ ks −25 %']);
      assert.ok(tiers.every(t=>t.fits) && tiers[0].right+4<=tiers[1].x);
      assert.notEqual(tiers[0].bg, tiers[1].bg);
      assert.equal(await shortcut.evaluate(el=>el.open),false);
      const geometry=await row.evaluate(el=>{
        const buy=el.querySelector('.tm-row-buy > button'), promo=el.querySelector('.tm-row-quantity');
        const origin=el.getBoundingClientRect().top;
        const before=buy.getBoundingClientRect().bottom-origin;
        promo.style.display='none';
        const without=buy.getBoundingClientRect().bottom-el.getBoundingClientRect().top;
        promo.style.removeProperty('display');
        return {before,without,promo:promo.getBoundingClientRect().top-origin};
      });
      assert.ok(geometry.promo>=geometry.before-2 && geometry.before<=geometry.without+2,'quantity shortcut must not move existing CTA '+JSON.stringify(geometry));
      await shortcut.locator('summary').click();
      assert.equal(await shortcut.locator('select').inputValue(),'1');
      assert.match(await shortcut.locator('option[value="2"]').textContent(),/22,30/);
      assert.match(await shortcut.locator('option[value="4"]').textContent(),/37,17/);
      await shortcut.locator('select').selectOption(String(quantity));
      await shortcut.locator('[data-catalog-bulk-add]').click();
      await page.waitForFunction(q=>JSON.parse(localStorage.getItem('tm_cart_v1')||'[]').some(p=>p.sku==='FIXTURE-TN2421-C' && Number(p.price)===12.39 && Number(p.qty)===q),quantity);
      const close=page.locator('.add-cart-close');
      if(await close.isVisible())await close.click();
      assert.equal(await shortcut.evaluate(el=>el.open),false);
    }
    const checkGroups=async (types=expectedTypes)=>{
      await checkToolbar();
      const groups=page.locator('.catalog-list > .tm-mobile-product-group');
      const rows=page.locator('.catalog-list > .tm-product-row:not(.tm-product-row--skeleton)');
      await rows.first().waitFor({state:'visible'});
      assert.equal(await groups.count(),types.length);
      assert.equal(await rows.count(),types.length);
      for(const [index,type] of types.entries()){
        const group=groups.nth(index);
        assert.equal(await group.isVisible(),true,`${viewport.width}px group ${type}`);
        assert.equal(await group.evaluate(el=>getComputedStyle(el).backgroundColor),expectedColors[expectedTypes.indexOf(type)]);
        assert.equal(await rows.nth(index).evaluate((el, key)=>el.classList.contains('tm-product-row--'+key),type),true);
        await checkDispatchTypography(rows.nth(index));
        await checkParameterBlocks(rows.nth(index));
        const quantityControl=rows.nth(index).locator('.tm-pc-quantity');
        if(mobile) assert.ok(await quantityControl.isHidden(),'PC quantity controls do not appear on mobile');
        else {
          assert.ok(await quantityControl.isVisible(),'PC quantity control available for every product type');
          assert.equal(await quantityControl.locator('[data-pc-qty]').count(),type==='compatible'?2:0,'only compatible products advertise their quantity discounts');
        }
        const button=rows.nth(index).locator('.tm-row-buy > button');
        assert.equal(await button.isEnabled(),true);
        const bounds=await button.boundingBox();
        assert.ok(bounds && bounds.width >= 44 && bounds.height >= 40,`Purchase target ${viewport.width}px`);
        assert.equal(await rows.nth(index).evaluate(el=>el.scrollWidth <= el.clientWidth+2),true,`row overflow ${viewport.width}px`);
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth+1),true);
    };
    const modelUrl=origin+'/tlaciarne/brother/brother-dcp-l2532dw';
    assert.equal((await page.goto(modelUrl,{waitUntil:'domcontentloaded'})).status(),200);
    await checkGroups();
    for(const [i,row] of (await page.locator('.catalog-list > .tm-product-row').all()).entries())await checkCompactCard(row,'Brother model '+i,i===0);
    assert.match(await page.locator(mobile?'.catalog-list .tm-product-row--compatible .tm-cost-per-page':'.catalog-list .tm-product-row--compatible [data-pc-thousand-cost]').innerText(),/4,13 €/);
    assert.equal(await page.locator('.seo-model-facts').isVisible(),true);
    assert.match(await page.locator('.seo-model-facts').innerText(),/TN.?2421/);
    const ref=page.locator('#informacie-o-naplniach .seo-catalog-lead');
    assert.equal(await ref.isVisible(),true);
    assert.match(await ref.innerText(),/Brother DCP-L2532DW používa/);
    assert.ok(await page.locator('link[rel="canonical"]').getAttribute('href'));
    assert.equal(await page.locator('script[type="application/ld+json"]').count()>0,true);
    await page.locator('.catalog-list .tm-product-row--compatible .tm-row-buy > button').click();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('tm_cart_v1')||'[]').some(p=>p.sku==='FIXTURE-TN2421-C' && Number(p.price)===12.39 && Number(p.qty)===1));
    await page.evaluate(()=>{localStorage.removeItem('tm_cart_v1');});
    const drawerClose=page.locator('.add-cart-close');
    if(await drawerClose.isVisible())await drawerClose.click();
    assert.equal(await page.locator('.tm-product-row--original .tm-row-quantity,.tm-product-row--renovated .tm-row-quantity').count(),0);
    await checkQuantityShortcut(page.locator('.catalog-list .tm-product-row--compatible'),4);
    await page.goto(origin+'/kosik',{waitUntil:'domcontentloaded'});
    const cartTier=page.locator('.cart-item[data-sku="FIXTURE-TN2421-C"] [data-bulk-tier="4"]');
    await cartTier.waitFor({state:'visible'});
    const breakdown=page.locator('.cart-item[data-sku="FIXTURE-TN2421-C"] [data-bulk-breakdown]');
    assert.equal(await breakdown.getAttribute('aria-expanded'),'false');
    assert.ok(await cartTier.locator('.cart-bulk-tier-total').isHidden());
    await breakdown.click();
    assert.equal(await breakdown.getAttribute('aria-expanded'),'true');
    assert.ok(await cartTier.locator('.cart-bulk-tier-total').isVisible());
    assert.match(await cartTier.locator('.cart-bulk-tier-total').innerText(),/4 ks spolu 37,17.*Úspora 12,39/s);
    await page.evaluate(()=>localStorage.removeItem('tm_cart_v1'));
    await page.goto(modelUrl,{waitUntil:'domcontentloaded'});
    await checkGroups();
    // Real navigation (not just synthetic clicks) must preserve the shared
    // top geometry, complete filter labels, product count and SEO reference.
    const checkModelTransitions=async (url, {guide=false, device=false}={})=>{
      assert.equal((await page.goto(url,{waitUntil:'domcontentloaded'})).status(),200);
      const canonical=await page.locator('link[rel="canonical"]').getAttribute('href');
      let baseline;
      for(const type of ['all','compatible','original','renovated','all']){
        const filter=page.locator(`[data-seo-type-filter="${type}"]`);
        if(mobile){
          const open=page.locator('[data-model-filters-open]');
          await open.waitFor({state:'visible'});
          await open.click();
          const panel=page.locator('#choice-panel');
          assert.ok(await panel.isVisible());
          const radio=panel.locator(`input[name="typ"][value="${type==='all'?'':type}"]`);
          assert.ok(await radio.isVisible());
          const checked=await radio.isChecked();
          await radio.check();
          assert.match(await panel.locator('[data-confirm]').innerText(),type==='all'?/^Zobraziť 3 produkty$/:/^Zobraziť 1 produkt$/);
          if(!checked){
            await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),panel.locator('[data-confirm]').click()]);
            await open.waitFor({state:'visible'});
          }else {
            await panel.locator('[data-model-filter-dismiss]').click();
            assert.ok(await panel.isHidden());
          }
        }else{
          assert.equal(await filter.isVisible(),true);
          if(await filter.getAttribute('aria-current')!=='true'){
            await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),filter.click()]);
          }
          await page.locator('.tm-list-types').waitFor({state:'visible'});
        }
        await page.evaluate(()=>document.fonts.ready);
        await checkGroups(type==='all'?expectedTypes:[type]);
        assert.equal(await page.locator('[data-seo-type-filter][aria-current="true"]').count(),1);
        assert.equal(await page.locator(`[data-seo-type-filter="${type}"]`).getAttribute('aria-current'),'true');
        assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'),canonical);
        assert.equal(new URL(page.url()).hash,'');
        assert.match(await page.locator(mobile?'.tm-filter-phone-label small':'.tm-list-count').innerText(),type==='all'?/^3 produkty$/:/^1 produkt$/);
        const tabs=page.locator('.tm-list-types a');
        assert.equal(await tabs.count(),4);
        for(const tab of await tabs.all()){
          if(mobile){assert.ok(await tab.isHidden());continue;}
          assert.equal(await tab.isVisible(),true);
          const rect=await tab.boundingBox();
          assert.ok(rect && rect.width>=44 && rect.height>=44,`filter touch target ${viewport.width}px`);
          assert.ok(await tab.evaluate(a=>a.scrollWidth <= a.clientWidth+1 && a.scrollHeight <= a.clientHeight+1),await tab.innerText());
        }
        const summary=page.locator('.seo-model-service-disclosure');
        assert.equal(await summary.locator('summary').isVisible(),true);
        assert.equal(await summary.evaluate(el=>el.open),false);
        if(type==='compatible'){
          assert.equal(await summary.locator('[data-model-service-evidence]').count(),1);
          await summary.locator('summary').click();
          assert.equal(await summary.locator('[data-model-service-evidence]').isVisible(),true);
          assert.match(await summary.locator('[data-model-service-evidence]').innerText(),/ToneryMAXIM: Pomoc/);
          await summary.locator('summary').click();
        }else if(type!=='all'){
          assert.equal(await summary.locator('[data-model-service-evidence]').count(),0,'no compatible-only claim on other types');
        }
        const geometry=await page.evaluate(()=>{
          const top=sel=>{const el=document.querySelector(sel); return el.getClientRects().length ? Math.round(el.getBoundingClientRect().top + scrollY) : 0;};
          const h=sel=>Math.round(document.querySelector(sel).getBoundingClientRect().height);
          return {
            heading:top('.seo-catalog-hero h1'), tabs:top('.tm-list-types'),
            tabHeight:h('.tm-list-types'), facts:top('.seo-model-facts'),
            summary:top('.seo-model-service-disclosure summary'), count:top('.tm-list-count'),
            benefits:top('.seo-catalog-products .catalog-perks'),
            firstGroup:top('.seo-catalog-list > .tm-mobile-product-group')
          };
        });
        if(!baseline)baseline=geometry;
        for(const field of Object.keys(baseline)){
          if(mobile && field==='facts')continue; // now intentionally below the variable-length offer list
          assert.ok(Math.abs(geometry[field]-baseline[field])<=2,`${viewport.width}px ${type} ${field}: ${JSON.stringify({baseline,geometry})}`);
        }
        const listBottom=await page.locator('.seo-catalog-list').evaluate(el=>el.getBoundingClientRect().bottom+scrollY);
        if(mobile){
          assert.ok(geometry.facts>=listBottom-1,'model facts accessible below offers');
          assert.ok(geometry.summary<geometry.firstGroup,'compact support remains before offers');
          const jump=page.locator('.seo-model-compact-jump');
          assert.ok(await jump.isHidden());
          await summary.locator('summary').click();
          assert.ok(await jump.isVisible());assert.equal(await jump.getAttribute('href'),'#tm-model-facts');
          await summary.locator('summary').click();
          const firstRow=await page.locator('.catalog-list .tm-product-row').first().evaluate(el=>el.getBoundingClientRect().top+scrollY);
          assert.ok(firstRow < viewport.height-230,`First product should be well above the fold: ${firstRow}`);
        }
        const reference=page.locator('#informacie-o-naplniach');
        assert.equal(await reference.isVisible(),true);
        assert.ok(await reference.evaluate(el=>el.getBoundingClientRect().top+scrollY)>=listBottom-1);
        if(guide)assert.equal(await reference.locator('[data-purchase-guide]').isVisible(),true);
        if(device){
          const devicePanel=page.locator('.printer-devices');
          assert.equal(await devicePanel.isVisible(),true);
          assert.ok(await devicePanel.evaluate(el=>el.getBoundingClientRect().top+scrollY)>=listBottom-1);
        }
      }
      console.log(`Stable model filters ${viewport.width}px ${url}: all/compatible/original/renovated/all, first group y=${baseline.firstGroup}, accessible unclipped tabs and retained reference content`);
    };
    await checkModelTransitions(modelUrl);
    await checkModelTransitions(origin+'/tlaciarne/canon/canon-i-sensys-mf655cdw',{guide:true,device:true});
    if(mobile){
      // A real model with one backorder: stock and type count must update before
      // applying; sorting is independent; clearing includes the all/backorder offer.
      const cm=origin+'/tlaciarne/canon/canon-i-sensys-lbp673cdw';
      assert.equal((await page.goto(cm,{waitUntil:'domcontentloaded'})).status(),200);
      const modelBackorder=page.locator('.seo-catalog-list .tm-product-row:has(.is-backorder)');
      await modelBackorder.first().waitFor({state:'visible'});
      for(const row of await modelBackorder.all()){
        assert.equal(await row.locator('.tm-dispatch-copy strong').innerText(),'3–10 pracovných dní');
        assert.equal(await row.locator('.tm-catalog-eta b').innerText(),'3–10 pracovných dní');
      }

      const open=page.locator('[data-model-filters-open]');
      await open.waitFor({state:'visible'});
      await open.click();
      const f=page.locator('#choice-panel');
      await f.locator('input[name="typ"][value="compatible"]').check();
      await f.locator('input[name="skladom"]').check();
      assert.match(await f.locator('[data-confirm]').innerText(),/Zobraziť 5 produktov/);
      await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),f.locator('[data-confirm]').click()]);
      await open.waitFor({state:'visible'});
      assert.equal(await page.locator('.tm-filter-active').innerText(),'2');
      assert.equal(await page.locator('.seo-catalog-list .tm-product-row').count(),5);
      assert.equal(new URL(page.url()).searchParams.get('skladom'),'1');
      assert.equal(new URL(page.url()).searchParams.get('typ'),'compatible');
      await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),page.locator('[data-model-sort]').selectOption('cheap')]);
      await open.waitFor({state:'visible'});
      assert.equal(new URL(page.url()).searchParams.get('sort'),'cheap');
      assert.equal(new URL(page.url()).searchParams.get('skladom'),'1');
      await open.click();
      await f.locator('[data-model-filter-reset]').click();
      assert.match(await f.locator('[data-confirm]').innerText(),/Zobraziť 6 produktov/);
      await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),f.locator('[data-confirm]').click()]);
      await open.waitFor({state:'visible'});
      assert.equal(await page.locator('.seo-catalog-list .tm-product-row').count(),6);
      assert.ok(await page.locator('.tm-filter-active').isHidden());
      assert.equal(new URL(page.url()).searchParams.get('sort'),'cheap');
      console.log(`Compact model ${viewport.width}px: combined type + stock, live counts, sorting and clear filters passed`);
    }
    // Same compact presentation for a toner followed by a drum within the
    // compatible group. No cost-per-page assumption for the drum.
    assert.equal((await page.goto(origin+'/tlaciarne/brother/brother-hl-l2445dw',{waitUntil:'domcontentloaded'})).status(),200);
    await checkToolbar();
    const drumRows=page.locator('.seo-catalog-list > .tm-product-row');
    assert.equal(await drumRows.count(),2);
    assert.equal(await page.locator('.seo-catalog-list > .tm-mobile-product-group').count(),1);
    const drum=drumRows.filter({hasText:'optický valec'});
    assert.equal(await drum.count(),1);
    assert.ok(await drum.locator('.part-note').isVisible(),'drum warning remains visible');
    await checkCompactCard(drum,'model optical drum');
    await checkCompactCard(drumRows.filter({hasText:'TN-2510'}),'model second same-type toner');
    // The fixture has one printer for TN-2421, so pin the brand to exercise /produkty
    // instead of the existing exact-printer redirect.
    const searchUrl=origin+'/produkty?s=TN-2421&brand=Brother';
    assert.equal((await page.goto(searchUrl,{waitUntil:'domcontentloaded'})).status(),200);
    assert.equal(new URL(page.url()).pathname,'/produkty',page.url());
    await checkGroups();
    for(const [i,row] of (await page.locator('.catalog-list > .tm-product-row').all()).entries())await checkCompactCard(row,'TN-2421 search '+i,i===0);
    const searchTop=await page.locator('.catalog-list .tm-product-row').first().evaluate(el=>Math.round(el.getBoundingClientRect().top+scrollY));
    console.log(`Compact search ${viewport.width}px: first product y=${searchTop}`);
    if(mobile)assert.ok(searchTop<viewport.height-230,`Search must reach the first product: ${searchTop}`);
    const perks=page.locator('.tm-list-perks-details');
    if(mobile){
      assert.ok(await perks.locator('summary').isVisible());
      assert.equal(await perks.evaluate(el=>el.open),false);
      await perks.locator('summary').click();
      assert.match(await perks.locator('.tm-list-perks-expanded').innerText(),/5 % za registráciu/);
      await perks.locator('summary').click();
      assert.equal(await perks.evaluate(el=>el.open),false);
    }else assert.ok(await perks.isHidden());
    assert.equal(await page.locator('.catalog-mobile-help-area').isVisible(),true,'search help panel');
    const helpLinks=page.locator('.catalog-mobile-help-card > a');
    assert.equal(await helpLinks.count(),3);
    assert.ok(await helpLinks.first().evaluate(a=>a.hasAttribute('data-ask-tomas')));
    assert.equal(await helpLinks.nth(1).innerText(),'info@tonerymaxim.sk');
    assert.match(await helpLinks.nth(2).innerText(),/Pracovné dni 9:00–15:00/);
    const helpBoxes=await helpLinks.evaluateAll(links=>links.map(a=>{
      const {x,y,right,bottom,height}=a.getBoundingClientRect();
      return {x,y,right,bottom,height,overflow:a.scrollWidth>a.clientWidth+1};
    }));
    for(const [i,box] of helpBoxes.entries()){
      assert.ok(!box.overflow && box.height>=44 && box.x>=0 && box.right<=viewport.width+1,JSON.stringify(helpBoxes));
      if(i)assert.ok(mobile ? box.y>=helpBoxes[i-1].bottom : box.x>=helpBoxes[i-1].right && Math.abs(box.y-helpBoxes[0].y)<1,JSON.stringify(helpBoxes));
    }
    assert.equal(await page.locator('.shop-foot .reach:visible').count(),0,'no consecutive duplicate support panels');
    assert.ok(await page.locator('.shop-foot details').count()>0,'mobile footer navigation retained');
    const changeSearchFilter=async (name,value,selected)=>{
      if(!mobile){
        const filter=page.locator(`.tm-list-controls [data-filter="${name}"][data-filter-value="${value}"]`);
        assert.ok(await filter.isVisible());await filter.click();return;
      }
      await page.locator('[data-more-filters]').click();
      const panel=page.locator('#choice-panel');
      const input=panel.locator(`input[name="${name}"][value="${value}"]`);
      await input.waitFor({state:'visible'});
      await input.setChecked(selected);
      assert.ok(await panel.locator('[data-confirm]').isEnabled());
      await panel.locator('[data-confirm]').click();
      assert.ok(await panel.isHidden());
    };
    await changeSearchFilter('type','renovated',true);
    await page.locator('.catalog-list .tm-product-row--renovated').waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelectorAll('.catalog-list .tm-product-row').length===1 && document.querySelectorAll('.catalog-list .tm-product-row--renovated').length===1);
    await checkGroups(['renovated']);
    assert.equal(new URL(page.url()).searchParams.get('brand'),'Brother','type filter retains the original brand scope');
    await checkCompactCard(page.locator('.catalog-list > .tm-product-row').first(),'hydrated renovated');
    const printerLink=page.locator('.catalog-list > .tm-product-row [data-open-printers]').first();
    await printerLink.click();
    const compatDialog=page.locator('.tm-printer-modal');
    assert.ok(await compatDialog.isVisible(),'compatibility dialog still opens from moved footer');
    await compatDialog.locator('.tm-modal-close').click();
    assert.ok(await compatDialog.isHidden());
    if(mobile){
      assert.equal(await page.locator('[data-filter-active]').innerText(),'2','brand and renovated type are both active');
      await changeSearchFilter('type','',true);
      await page.waitForFunction(()=>document.querySelectorAll('.catalog-list .tm-product-row').length===3);
      await checkGroups();
      assert.equal(await page.locator('[data-filter-active]').innerText(),'1','clearing the type keeps the brand scope');
      assert.equal(new URL(page.url()).searchParams.get('brand'),'Brother');
      await checkQuantityShortcut(page.locator('.catalog-list .tm-product-row--compatible'),2);
      await page.evaluate(()=>localStorage.removeItem('tm_cart_v1'));

    }
    console.log(`Catalogue evolution ${viewport.width}px: model + search, 3 type groups, palette, filters, visible SEO copy/canonical/JSON-LD, product buttons and synthetic cart passed`);
    // Variant C: actual SSR and hydrated listing, complete groups, filter parity,
    // target sizes and cart identity (disposable browser storage only).
    const vurl=origin+'/produkty?s=CRG-069&brand=Canon&category=tonery';
    const startC=performance.now();
    assert.equal((await page.goto(vurl,{waitUntil:'domcontentloaded'})).status(),200);
    assert.equal(new URL(page.url()).pathname,'/produkty');
    await checkToolbar();
    const vrows=page.locator('.catalog-list > .tm-product-row.tm-variant-c-layout');
    await vrows.first().waitFor({state:'visible'});
    assert.equal(await vrows.count(),6);
    const vname=async i=>vrows.nth(i).locator('.tm-row-main h2 a').first().textContent();
    assert.match(await vname(0),/CRG-069H CMYK/);
    assert.match(await vname(1),/CRG-069 CMYK/);
    assert.match(await vname(2),/CRG-069HBK/);
    assert.match(await vname(3),/CRG-069BK/);
    assert.match(await vname(4),/CRG-069HC/);
    assert.match(await vname(5),/CRG-069C/);
    assert.match(await vrows.first().locator('.tm-variant-c-badge').innerText(),/NAJVÝHODNEJŠIA SADA/);
    await page.waitForFunction(mobile=>{const row=document.querySelector('.catalog-list > .tm-variant-c-layout');const badge=row?.querySelector('.tm-variant-c-badge'),reason=row?.querySelector('.tm-variant-c-reason');return badge&&reason&&getComputedStyle(badge).backgroundColor===(mobile?'rgb(255, 211, 78)':'rgb(255, 243, 206)')&&getComputedStyle(reason).backgroundColor===(mobile?'rgb(255, 246, 214)':'rgba(0, 0, 0, 0)')},mobile);
    assert.match(await vrows.first().locator('.tm-variant-c-reason').innerText(),/0,73/);
    assert.equal(await page.locator('.tm-variant-c-subgroup').count(),3);
    assert.equal(await vrows.nth(1).locator('.tm-variant-c-badge').count(),0);
    for(const row of await vrows.all()){
      await checkCompactCard(row,'Canon variant '+(await row.locator('.tm-row-main h2 a').first().textContent()));
      await checkDispatchTypography(row);
      await checkParameterBlocks(row,!(await row.locator(mobile?'.tm-meta-color':'.tm-pc-color').innerText()).includes('CMYK'));
      assert.ok(await row.evaluate(el=>el.scrollWidth<=el.clientWidth+2),'variant C row overflow');
      const rect=await row.locator('.tm-row-buy > button').boundingBox();
      assert.ok(rect&&rect.height>=44&&rect.width>=44,'variant C CTA');
      assert.ok(await row.locator('.tm-stock-dot').isVisible());
      assert.ok(await row.locator('.tm-row-buy > strong').isVisible());
      assert.ok(await row.locator('.tm-net-price').isVisible(),'net price visible');
      assert.ok(await row.locator('.tm-catalog-eta').isVisible(),'delivery ETA visible');
      assert.match(await row.locator('.tm-net-price').innerText(),/bez DPH/);
      if(await row.locator('.tm-variant-c-reason').isVisible()) {
        const reason=await row.locator('.tm-variant-c-reason').boundingBox();
        const title=await row.locator('.tm-row-main h2').boundingBox();
        assert.ok(reason && title && reason.y>=title.y+title.height-1,'reason must not overlap title');
      }
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
    console.log(`Variant C ${viewport.width}px: ${Math.round(performance.now()-startC)}ms to visible and checked listing (offline fixture)`);
    await vrows.first().locator('.tm-row-buy > button').click();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('tm_cart_v1')||'[]').some(p=>p.sku==='FIXTURE-C69-1201'&&Number(p.price)===95.26&&Number(p.qty)===1));
    await page.evaluate(()=>localStorage.removeItem('tm_cart_v1'));
    await changeSearchFilter('stock','instock',true);
    await page.waitForFunction(()=>document.querySelectorAll('.catalog-list > .tm-variant-c-layout').length===5);
    assert.match(await vname(0),/CRG-069H CMYK/);
    assert.equal(new URL(page.url()).searchParams.get('brand'),'Canon');
    assert.equal(new URL(page.url()).searchParams.get('category'),'tonery');
    assert.equal(await page.locator('.catalog-list .is-backorder').count(),0);
    await changeSearchFilter('stock','instock',false);
    await page.waitForFunction(()=>document.querySelectorAll('.catalog-list > .tm-variant-c-layout').length===6);
    const searchBackorder=page.locator('.catalog-list .tm-product-row:has(.is-backorder)');
    assert.ok(await searchBackorder.count()>0);
    for(const row of await searchBackorder.all()){
      assert.equal(await row.locator('.tm-dispatch-copy strong').innerText(),'3–10 pracovných dní');
      assert.equal(await row.locator('.tm-catalog-eta b').innerText(),'3–10 pracovných dní');
    }

    if(!mobile){
      const back=searchBackorder.first();
      const control=back.locator('.tm-pc-quantity');
      assert.ok(await control.locator('[data-pc-qty="4"]').isEnabled());
      await control.locator('[data-pc-qty="4"]').click();
      assert.equal(await control.locator('[data-pc-qty-value]').innerText(),'4 sady');
      assert.match(await back.locator('[data-pc-total]').innerText(),/283,59/);
      await control.locator('[data-pc-step="1"]').click();
      assert.equal(await control.locator('[data-pc-qty-value]').innerText(),'5 sád');
      await back.locator('.tm-row-buy > button').click();
      await page.waitForFunction(()=>JSON.parse(localStorage.getItem('tm_cart_v1')||'[]').some(p=>p.sku==='FIXTURE-C69-1200'&&Number(p.price)===94.53&&Number(p.qty)===5));
      await page.evaluate(()=>localStorage.removeItem('tm_cart_v1'));
      const close=page.locator('.add-cart-close');if(await close.isVisible())await close.click();
      for(const width of [761,900,961,1000,1023,1024,1280,1363,1760,1920]){
        await page.setViewportSize({width,height:1000});
        for(const row of await vrows.all()){
          if(width>=1024)await checkCompactCard(row,'desktop variant '+width);
          else await checkDesktopPolish(row,'desktop variant '+width);
        }
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'desktop page overflow '+width);
      }
      await page.setViewportSize(viewport);
      await page.goto(origin+'/tlaciarne/canon/canon-i-sensys-lbp673cdw',{waitUntil:'domcontentloaded'});
      const modelBack=page.locator('.seo-catalog-list .tm-product-row:has(.is-backorder)').first();
      await modelBack.waitFor({state:'visible'});
      assert.ok(await modelBack.locator('[data-pc-qty="4"]').isEnabled());
      await modelBack.locator('[data-pc-qty="4"]').click();
      assert.match(await modelBack.locator('[data-pc-total]').innerText(),/283,59/);
      await modelBack.locator('.tm-row-buy > button').click();
      await page.waitForFunction(()=>JSON.parse(localStorage.getItem('tm_cart_v1')||'[]').some(p=>p.sku==='FIXTURE-C69-1200'&&Number(p.price)===94.53&&Number(p.qty)===4));
      await page.evaluate(()=>localStorage.removeItem('tm_cart_v1'));
      await page.goto(vurl,{waitUntil:'domcontentloaded'});
      await vrows.first().waitFor({state:'visible'});
      console.log('PC variant: backorder quantity 4 and 5, SSR model + hydrated search, 1280/1440/1760/1920 CSS px');
    }
    await page.locator('[data-sort]').selectOption('cheap');
    await checkToolbar();
    await page.waitForFunction(()=>document.querySelector('.catalog-list > .tm-product-row .tm-row-main h2 a')?.textContent.includes('CRG-069BK'));
    assert.equal(await page.locator('.tm-variant-c-badge').count(),0,'explicit price sort is not overridden');
    assert.equal(new URL(page.url()).searchParams.get('category'),'tonery','sort retains original category scope');
    assert.equal(new URL(page.url()).searchParams.get('brand'),'Canon','sort retains original brand scope');
    await checkCompactCard(vrows.first(),'explicit sort keeps type badge');

    await page.locator('[data-sort]').selectOption('');
    await page.waitForFunction(()=>document.querySelector('.catalog-list > .tm-product-row .tm-row-main h2 a')?.textContent.includes('069H CMYK'));
    assert.match(await vrows.first().locator('.tm-variant-c-badge').innerText(),/NAJVÝHODNEJŠIA SADA/);
    await page.waitForFunction(mobile=>{const row=document.querySelector('.catalog-list > .tm-variant-c-layout');const badge=row?.querySelector('.tm-variant-c-badge'),reason=row?.querySelector('.tm-variant-c-reason');return badge&&reason&&getComputedStyle(badge).backgroundColor===(mobile?'rgb(255, 211, 78)':'rgb(255, 243, 206)')&&getComputedStyle(reason).backgroundColor===(mobile?'rgb(255, 246, 214)':'rgba(0, 0, 0, 0)')},mobile);
    console.log(`Variant C ${viewport.width}px: ordering, stock filter, cheapest sort, recommendation and cart identity passed`);
    if(viewport.width===390){
      await page.setViewportSize({width:844,height:390});
      await page.evaluate(()=>document.fonts.ready);
      for(const row of await vrows.all()){
        const geometry=await row.evaluate(el=>{
          const rect=n=>{const {x,y,right,bottom,width,height}=n.getBoundingClientRect();return {x,y,right,bottom,width,height}};
          return {row:rect(el),name:rect(el.querySelector('.tm-row-main h2')),price:rect(el.querySelector('.tm-row-buy > strong')),button:rect(el.querySelector('.tm-row-buy > button'))};
        });
        const {row:card,name,price,button}=geometry;
        assert.ok(name.width>=160 && button.y-card.y<380 && button.height>=44 && price.right<=button.x+1,JSON.stringify(geometry));
      }
      const buttons=await helpLinks.evaluateAll(links=>links.map(a=>a.getBoundingClientRect().toJSON()));
      assert.equal(buttons.length,3);
      assert.ok(buttons.every((b,i)=>b.width>=200 && (!i||b.top>=buttons[i-1].bottom)),'landscape support links must not overlap');
      assert.equal(await page.locator('.shop-foot:visible').count(),1,'landscape search keeps footer navigation');
      assert.equal(await page.locator('.shop-foot .reach:visible, .site-footer:visible').count(),0,'no duplicate search contacts or copyright');
      await page.goto(modelUrl,{waitUntil:'domcontentloaded'});
      const support=page.locator('.shop-foot .reach:visible > a');
      assert.equal(await support.count(),3,'landscape model keeps contact options');
      assert.ok(await support.first().evaluate(a=>a.hasAttribute('data-ask-tomas')));
      assert.equal(await support.nth(1).innerText(),'info@tonerymaxim.sk');
      assert.match(await support.nth(2).innerText(),/Pracovné dni 9:00–15:00/);
      assert.equal(await page.locator('.site-footer:visible').count(),0);
    }
    await context.close();
  }
}finally{
  await browser?.close();
  child.kill('SIGTERM');await new Promise(resolve=>{if(child.exitCode!==null)resolve();else child.once('exit',resolve)});
  await rm(dir,{recursive:true,force:true});
}

