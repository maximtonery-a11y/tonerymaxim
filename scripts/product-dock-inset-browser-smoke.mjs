// Actual built product page, disposable catalogue; no production traffic or order writes.
// A desktop engine cannot animate Android browser chrome, so inject the measured
// fluctuating inset through the same custom property consumed by the real CSS.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = await mkdtemp(join(tmpdir(), 'tm-dock-inset-'));
const product = {
  id: 401, sku: 'DOCK-FIXTURE-404', slug: 'fixture-samsung-clt-404s-cmyk',
  name: 'Samsung CLT-404S CMYK kompatibilná sada tonerov (4 ks)', price: 62.45,
  product_type_key: 'compatible', product_type_label: 'Kompatibilný', product_brand: 'Samsung',
  image: '/images/tm-product-placeholder-box.jpg', stock_status: 'instock', stock_quantity: 20,
  page_yield: '1 500 strán', color: 'CMYK', compatible_printers: ['Samsung Xpress C430'],
};
const detailProducts = ['compatible','original','renovated'].map((type, i) => ({
  ...product, id: 501+i, sku: 'DETAIL-FIXTURE-'+i, slug: 'fixture-canon-067h-'+type,
  name: 'Canon CRG-067HBK čierny '+['kompatibilný','originálny','renovovaný'][i]+' toner',
  product_brand: 'Canon', product_type_key:type, product_type_label:['Kompatibilný','Originálny','Renovovaný'][i],
  price:[26.46,113.22,50.41][i], color:'Čierna', page_yield:'3 130 strán', stock_quantity:70,
  compatible_printers:['Canon i-SENSYS MF655CDW','Canon i-SENSYS MF657CDW'],
}));
await writeFile(join(dir, 'products.json'), JSON.stringify({ ok: true, version: 4, total: 4, generated_at: new Date().toISOString(), products: [product,...detailProducts] }));
const shim = join(dir, 'offline.mjs');
await writeFile(shim, `import os from 'node:os'; os.networkInterfaces=()=>({lo:[{address:'127.0.0.1',netmask:'255.0.0.0',family:'IPv4',mac:'00:00:00:00:00:00',internal:true,cidr:'127.0.0.1/8'}]}); globalThis.fetch=async()=>{throw new Error('Offline dock fixture blocks external requests')};`);
const port = Number(process.env.TM_DOCK_TEST_PORT || 4400);
const origin = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ['--import', shim, './dist/server/entry.mjs'], {
  env: { PATH: process.env.PATH, NODE_ENV:'production', HOST:'127.0.0.1', PORT:String(port), TM_CACHE_DIR:dir, TM_DISABLE_BACKGROUND_WORKERS:'1', TM_DISABLE_INDEXNOW:'1', OPENAI_ASSISTANT_ENABLED:'0' }, stdio:['ignore','pipe','pipe'],
});
let logs = '';
child.stdout.on('data', data => logs += data);
child.stderr.on('data', data => logs += data);
const close = async () => { if (child.exitCode === null) { child.kill('SIGTERM'); await new Promise(resolve => child.once('exit', resolve)); } await rm(dir, {recursive:true,force:true}); };
const closeTo = (actual, expected, label) => assert.ok(Math.abs(actual - expected) <= 1, `${label}: got ${actual}, expected ${expected}`);
try {
  for (let i=0; i<100 && !logs.includes('Server listening'); i++) { if (child.exitCode !== null) throw new Error(logs); await new Promise(r=>setTimeout(r,100)); }
  assert.match(logs, /Server listening/);
  const engines = await import(process.env.TM_PLAYWRIGHT_MODULE || 'playwright');
  const engineNames = process.env.TM_DOCK_TEST_ENGINE ? [process.env.TM_DOCK_TEST_ENGINE] : ['firefox','chromium','webkit'];
  for (const name of engineNames) {
    const browser = await engines[name].launch({headless:true});
    try {
      for (const width of [320,390,430]) {
        const context = await browser.newContext({viewport:{width,height:844},hasTouch:true,...(name==='firefox'?{}:{isMobile:true}),deviceScaleFactor:1});
        await context.route('**/*', route => new URL(route.request().url()).origin === origin && !['/api/order-create','/api/gopay-create'].includes(new URL(route.request().url()).pathname) ? route.continue() : route.abort());
        const page = await context.newPage();
        try {
          const start = performance.now();
          assert.equal((await page.goto(origin+'/produkt/'+product.slug,{waitUntil:'domcontentloaded'})).status(),200);
          const reject = page.locator('#tm-cookie-reject');
          if (await reject.isVisible()) await reject.click();
          const dock = page.locator('[data-mobile-sticky-cart].is-visible');
          const add = dock.locator('[data-mobile-sticky-add]');
          await add.waitFor({state:'visible'});
          const usableMs=Math.round(performance.now()-start);
          assert.equal(await page.evaluate(()=>CSS.supports('-moz-appearance','none')),name==='firefox');
          assert.equal(await page.evaluate(()=>matchMedia('(display-mode: browser)').matches),true);
          assert.doesNotMatch(await page.locator('meta[name=viewport]').getAttribute('content'), /viewport-fit\s*=\s*cover/);
          const metrics = () => dock.evaluate(el=>{
            const r=el.getBoundingClientRect(), button=el.querySelector('[data-mobile-sticky-add]'), b=button.getBoundingClientRect();
            const hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
            return {height:r.height,width:r.width,bottom:r.bottom,view:innerHeight,padding:parseFloat(getComputedStyle(el).paddingBottom),buttonHeight:b.height,buttonWidth:b.width,gap:r.bottom-b.bottom,hit:button.contains(hit)};
          });
          await dock.evaluate(el=>el.style.setProperty('--tm-product-dock-safe-bottom','0px'));
          const initial=await metrics(), observations=[];
          for (const [inset,height,y] of [[0,844,0],[46,786,80],[24,810,220],[46,786,160],[0,844,0]]) {
            await page.setViewportSize({width,height});
            await page.evaluate(top=>window.scrollTo({top,behavior:'instant'}),y);
            await dock.evaluate((el,v)=>el.style.setProperty('--tm-product-dock-safe-bottom',v+'px'), inset);
            await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
            const m=await metrics();
            const extra=name==='firefox'?0:inset;
            closeTo(m.height,initial.height+extra,'dock height');
            closeTo(m.padding,10+extra,'bottom padding');
            closeTo(m.gap,10+extra,'button-to-bottom gap');
            closeTo(m.bottom,m.view,'fixed bottom');
            closeTo(m.width,initial.width,'dock width');
            closeTo(m.buttonWidth,initial.buttonWidth,'button width');
            closeTo(m.buttonHeight,initial.buttonHeight,'button height');
            assert.ok(m.hit,'buy action tappable');
            observations.push({inset,height:Math.round(m.height),padding:m.padding});
          }
          await dock.evaluate(el=>el.style.removeProperty('--tm-product-dock-safe-bottom'));
          await dock.locator('[data-dock-plus]').click();
          assert.equal(await dock.locator('[data-dock-count]').innerText(),'2');
          assert.equal(await page.locator('[data-qty]').inputValue(),'2');
          const value=Number((await dock.locator('[data-dock-total]').innerText()).replace(/[^0-9,]/g,'').replace(',','.'));
          assert.equal(value,112.41,'same 10% bulk discount as inline controls');
          await dock.locator('[data-dock-minus]').click();
          assert.equal(await dock.locator('[data-dock-count]').innerText(),'1');
          assert.match(await dock.locator('[data-dock-total]').innerText(),/62,45/);
          await add.click();
          const drawer=page.locator('[data-add-cart-drawer]');
          await drawer.waitFor({state:'visible'});
          assert.match(await drawer.locator('h2').innerText(),/Samsung CLT-404S/);
          assert.equal(await page.locator('[data-mobile-sticky-cart]').isVisible(),false,'purchase confirmation takes precedence');
          console.log(JSON.stringify({engine:name,width,usable_ms:usableMs,observations,quantityAndCart:true}));
        } finally { await context.close(); }
      }
      if (name==='chromium') {
        // Check the three product identities plus quantities on the same real built page.
        const parsePrice = value => Number(value.replace(/[^0-9,]/g,'').replace(',','.'));
        for (const width of [320,390,1440]) {
          const mobile = width<761;
          const context = await browser.newContext({viewport:{width,height:844},hasTouch:mobile,isMobile:mobile,deviceScaleFactor:1});
          await context.route('**/*', route => new URL(route.request().url()).origin === origin && !['/api/order-create','/api/gopay-create'].includes(new URL(route.request().url()).pathname) ? route.continue() : route.abort());
          const page = await context.newPage();
          try {
            for (const item of detailProducts) {
              await page.goto(origin+'/produkt/'+item.slug,{waitUntil:'domcontentloaded'});
              const reject = page.locator('#tm-cookie-reject');
              if (await reject.isVisible()) await reject.click();
              const price = page.locator('.purchase-panel .price-row > strong');
              await price.waitFor({state:'visible'});
              const quantityGroup = page.locator('.tm-detail-quantities');
              await quantityGroup.waitFor({state:'attached'});
              assert.equal(await quantityGroup.isVisible(), item.product_type_key === 'compatible', 'only show tiers for eligible products');
              assert.ok(await quantityGroup.locator('.pc-total').isHidden(), 'do not repeat single item price');
              assert.equal(await page.locator('[data-delivery-total],[data-dock-shipped]').count(),0);
              const value = page.locator('.tm-variant-wrap > :is(.jump-to-alternatives,.tm-variant-static):visible');
              await value.waitFor({state:'visible'});
              assert.match(await value.innerText(),item.product_type_key==='original'?/Originál je originál/:item.product_type_key==='renovated'?/Druhý život kazety|lacnejší oproti originálu|Ušetríte/:/kompatibiln|Odporúčame|lacnejší oproti originálu|Ušetríte/i);
              assert.equal(parsePrice(await price.innerText()),item.price);
              assert.equal(await page.locator('[data-qty]').inputValue(),'1','never preselect a larger quantity');
              const compactSaving = page.locator('.tm-compact-original-saving');
              if (await compactSaving.count()) {
                const expected = Math.floor((113.22 - item.price) * 100 / 113.22);
                if (mobile) {
                  assert.match(await compactSaving.innerText(),new RegExp('O '+expected+' % lacnejší oproti originálu'));
                  assert.equal(await compactSaving.locator('.pc-saving-detail').isVisible(),false);
                } else {
                  const cents = 11322 - Math.round(item.price * 100);
                  const text = (await compactSaving.innerText()).replace(/\s+/g,' ');
                  assert.ok(text.includes('Ušetríte '+(cents/100).toFixed(2).replace('.',',')+' € ('+expected+' %)'));
                  assert.ok(text.includes('Oproti originálu za 113,22 €'));
                  assert.equal(await page.locator('.product-info .tm-compact-original-saving').count(),1);
                }
                assert.equal(await compactSaving.getAttribute('href'),'#alternativy');
              }
              if (mobile) {
                const order=await page.locator('.detail-hero-card').evaluate(el=>{
                  const box=s=>el.querySelector(s).getBoundingClientRect();
                  return {price:box('.price-row').bottom,dispatch:box('.purchase-status').top,
                    dispatchEnd:box('.purchase-status').bottom,image:box('.main-image').top,
                    imageEnd:box('.main-image').bottom,quantity:box('.tm-detail-quantities').top,
                    quantityEnd:box('.tm-detail-quantities').bottom,links:box('.tm-detail-quick-links').top};
                });
                assert.ok(order.price<=order.dispatch && order.dispatchEnd<=order.image && (item.product_type_key==='compatible' ? order.imageEnd<=order.quantity && order.quantityEnd<=order.links : order.imageEnd<=order.links), 'mobile purchase hierarchy '+JSON.stringify(order));
                const models=page.locator('.tm-quick-compatible');
                if(await models.count()){
                  await models.click();
                  await page.locator('[data-compat-modal]').waitFor({state:'visible'});
                  await page.locator('[data-close-compatible]').click();
                  await page.locator('[data-compat-modal]').waitFor({state:'hidden'});
                }
              }

              assert.equal(await page.locator('.tm-product-benefits').count(),1);
              assert.equal(await page.locator('.product-info .pc-benefits').count(),0);
              assert.deepEqual(await page.locator('[data-compat-modal] .compat-grid a').allTextContents(), item.compatible_printers);
              assert.equal(await page.locator('.printer-check-actions [data-show-compatible]').first().getAttribute('aria-label'),'Všetky modely (2)');
              await page.evaluate(()=>window.scrollTo(0,0));
              if (mobile) {
                const dock = page.locator('[data-mobile-sticky-cart].is-visible');
                await dock.waitFor({state:'visible'});
                assert.equal(parsePrice(await dock.locator('[data-dock-total]').innerText()),item.price);
                assert.ok(await price.evaluate(el=>el.getBoundingClientRect().bottom < document.querySelector('[data-mobile-sticky-cart]').getBoundingClientRect().top),'price above the dock, without scrolling');
              }
              if (!mobile) {
                for (const [w,h] of [[1440,844],[1920,920],[1280,650]]) {
                  await page.setViewportSize({width:w,height:h});
                  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
                  const g=await page.locator('.detail-hero-card').evaluate(el=>{
                    const rect=selector=>{const node=el.querySelector(selector);if(!node?.offsetHeight)return null;
                      const r=node.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height};};
                    return {gallery:rect('.product-gallery'),info:rect('.gallery-info'),badges:rect('.badge-row'),
                      image:rect('.main-image'),meta:rect('.pc-meta'),seals:rect('.tm-maxim-benefits'),
                      value:rect('.tm-variant-wrap'),center:rect('.product-info'),spec:rect('.decision'),buy:rect('.purchase-panel')};
                  });
                  const msg=w+' '+JSON.stringify(g);
                  assert.ok(g.info.top-g.gallery.top<=6 && g.info.bottom<=g.badges.top+1 && g.badges.bottom<=g.image.top+1,msg);
                  assert.ok(g.image.height>=100 && g.image.bottom<=g.gallery.bottom+1,msg);
                  assert.equal(await page.locator('.product-info .pc-color').innerText(),item.color);
                  assert.ok(Math.abs(g.gallery.bottom-g.center.bottom)<=1 && Math.abs(g.buy.bottom-g.center.bottom)<=1,msg);
                  if(g.seals) assert.ok(g.seals.top>=g.image.bottom-1 && g.seals.bottom<=g.gallery.bottom+1,msg);
                  if(g.meta) assert.ok(g.image.bottom<=g.meta.top+1,msg);
                  if(await compactSaving.count()){
                    assert.ok(g.value.top>=g.spec.bottom-1 && g.value.bottom<=g.center.bottom+1 && g.center.bottom-g.value.bottom<=32,msg);
                  }else{
                    assert.ok((g.meta||g.image).bottom<=g.value.top+1 && g.value.bottom<=g.gallery.bottom+1,msg);
                  }
                }
                await page.setViewportSize({width,height:844});
              }
              const presets = page.locator('.tm-detail-quantities .pc-presets');
              if (item.product_type_key==='compatible') {
                assert.equal(await presets.count(),1);
                const tiles=presets.locator('button');
                const rate=page.locator(mobile?'.tm-mobile-facts [data-thousand-pages]':'.pc-spec [data-thousand-pages]');
                assert.equal(parsePrice(await rate.innerText()),8.45);
                assert.deepEqual(await tiles.locator('.tm-tier-unit').allInnerTexts().then(xs=>xs.map(parsePrice)),[26.46,23.82,19.85]);
                await presets.locator('[data-count="2"]').click();
                assert.equal(await page.locator('[data-qty]').inputValue(),'2');
                assert.equal(parsePrice(await rate.innerText()),7.61);
                assert.equal(parsePrice(await page.locator('.tm-detail-quantities .pc-total strong').innerText()),47.63);
                assert.match(await page.locator('.tm-line-savings').innerText(),/23,82.*Ušetríte 5,29/);
                await presets.locator('[data-count="4"]').click();
                assert.equal(await page.locator('[data-qty]').inputValue(),'4');
                assert.equal(parsePrice(await rate.innerText()),6.34);
                assert.equal(parsePrice(await page.locator('.tm-detail-quantities .pc-total strong').innerText()),79.38);
                assert.match(await page.locator('.tm-line-savings').innerText(),/19,85.*Ušetríte 26,46/);
                if (mobile) assert.equal(parsePrice(await page.locator('[data-dock-total]').innerText()),79.38);
                await page.locator('[data-qty-plus]').click();
                assert.equal(await presets.locator('[data-count="4"]').getAttribute('aria-pressed'),'true');
              } else {
                assert.equal(await presets.count(),0);
                await page.locator('[data-qty-plus]').click();
                const goods = quantityGroup.locator('.pc-total strong');
                assert.ok(await goods.isVisible(), 'show merchandise subtotal when buying two');
                assert.equal(parsePrice(await goods.innerText()), Math.round(item.price * 200) / 100);
                await page.locator('[data-qty-minus]').click();
                assert.ok(await goods.isHidden());
              }
              assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= document.documentElement.clientWidth+2),'no horizontal page overflow');
              console.log(JSON.stringify({detail:item.product_type_key,width,priceAndLayout:true,unitPricing:item.product_type_key==='compatible'}));
            }
          } finally { await context.close(); }
        }
      }
      const desktop=await browser.newContext({viewport:{width:1440,height:900}});
      try{const p=await desktop.newPage();await desktop.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());await p.goto(origin+'/produkt/'+product.slug);await p.locator('[data-add-main]').waitFor();assert.equal(await p.locator('[data-mobile-sticky-cart]').isVisible(),false);}
      finally{await desktop.close();}
    } finally { await browser.close(); }
  }
} finally { await close(); }
