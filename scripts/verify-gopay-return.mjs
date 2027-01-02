// Real built checkout/cart/receipt scripts with isolated payment transports.
// Every mutation is intercepted. No production order, payment or email is made.
import assert from 'node:assert/strict';
import http from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
Object.assign(process.env, { TM_PRODUCT_REVIEW_CHOICE: '1', ASTRO_NODE_AUTOSTART: 'disabled', TM_DISABLE_BACKGROUND_WORKERS: '1', TM_DISABLE_INDEXNOW: '1', OPENAI_ASSISTANT_ENABLED: '0' });
const savedFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error('Payment browser fixture prohibits external server traffic'); };
const { handler } = await import(pathToFileURL(resolve('dist/server/entry.mjs')));
const server = http.createServer(handler); await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const { chromium, webkit, firefox } = await import(process.env.TM_PLAYWRIGHT_MODULE || 'playwright');
const product = { id: '123', sku: 'FIXTURE-123', name: 'Testovací kompatibilný toner', qty: 1, price: 20, product_type_key: 'compatible', product_type_label: 'KOMPATIBILNÝ', source: '', stock_status: 'instock', stock_quantity: 99, image: '/images/tm-product-placeholder-box.jpg', url: '/produkt/fixture' };
const extra = { ...product, id: '124', sku: 'NEW-PURCHASE', name: 'Nový nákup', price: 12 };
const reports = [];
const money = text => Math.round(Number(text.replace(/[^0-9,.-]/g, '').replace(',', '.')) * 100);
async function fixture(browser, width, options = {}) {
 const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch:options.hasTouch || false, serviceWorkers: 'block' });
 /** @type {Record<string, any>} */
 const state = { create: 0, offline: 0, change: 0, benefits: 0, requests: [], status: 'CANCELED', last: null, preview: null, storedState: 'CREATED', errors: [], ...options };
 const cartItems=options.cartItems||[product];
 await context.addInitScript(({cartItems,empty,cartPreview,applePay}) => {
   if(applePay !== undefined) Object.defineProperty(window,"ApplePaySession",{configurable:true,value:{canMakePayments:()=>applePay}});
   if(!localStorage.getItem('tm_fixture_seeded')){localStorage.clear();localStorage.setItem('tm_cart_v1',JSON.stringify(empty?[]:cartItems));localStorage.setItem('tm_fixture_seeded','1');}
   sessionStorage.setItem('tm_header_account_v1', JSON.stringify({ customer: { id:7 }, expiresAt:Date.now()+300000, ...(cartPreview ? {cartPreview:{...cartPreview,expiresAt:Date.now()+300000,welcome:cartPreview.welcome?{...cartPreview.welcome,expiresAt:Date.now()+300000}:null}} : {}) }));
 }, { cartItems, empty: options.empty, cartPreview:options.cartPreview, applePay:options.applePay });
 const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
 await context.route('**/*', async route => {
   const req=route.request(), url=new URL(req.url());
   if(url.hostname==='gateway.example.invalid') return route.fulfill({contentType:'text/html',body:`<h1>Testovacia brána</h1><a id="return" href="${origin}/platba-dokoncena?id=1001">Vrátiť sa</a>`});
   if(url.origin!==origin) return route.fulfill({contentType:req.resourceType()==='script'?'application/javascript':'text/plain',body:''});
   if(!url.pathname.startsWith('/api/')) return route.continue();
   // Mirror the real warmup contract so each checkout navigation can reuse
   // the completed search warmup rather than starting it again.
   if(url.pathname==='/api/smart-search' && url.searchParams.get('q')==='__tm_warm__')
     return json(route,{ok:true,warmed:true,query:'',printers:[],productGroups:[],products:[],brands:[],categories:[]});
   if(url.pathname==='/api/dpd-pickup-points'){
     const mode=url.searchParams.get("mode");
     state.dpdMode=mode;
     if(state.dpdFailure)return json(route,{ok:false},503);
     const type=mode==="box"?"locker":"parcelshop";
     const points=Array.from({length:18},(_,i)=>({id:"SKFIX"+i,name:type==="locker"?"Testovací box "+i:"Testovacie miesto "+i,type,location:{address:{street:"Test "+i,zip:"97401",city:"Test",country:"SK"},coordinates:{latitude:48.7,longitude:19.1}},paymentOptions:{codAllowed:true},pickupPointResult:"SKFIX"+i+", Test "+i+", 97401 Test SK"}));
     return json(route,{ok:true,points,count:points.length});
   }
   if(url.pathname==='/api/gopay-methods')return json(route,{wallets:options.wallets||[]},options.walletError?503:200);
   if(url.pathname==='/api/cart-benefits'){
     state.benefits++;if(state.benefitsGate)await state.benefitsGate;
     if(state.benefitsError)return json(route,{ok:false,error:'Fixture unavailable'},503);
     const body=req.postDataJSON();
     return json(route,{ok:true,customerId:7,cartExit:state.exitArm ? {cartId:body.cartId,arm:state.exitArm,ticket:'fixture',until:Math.floor(Date.now()/1000)+604800} : null,loyalty:{ok:true,points:state.points||0,discountValue:(state.points||0)/100,paperReward:null},coupon:state.discount&&!body.couponDisabled?{ok:true,code:'TEST5',percent:5,scope:'compatible'}:null});
   }
   if(url.pathname==='/api/gopay-create'){
     state.create++;state.last=req.postDataJSON();
     state.requests.push(state.last);
     if(state.couponRace&&state.create===1){state.discount=false;return json(route,{ok:false,code:'COUPON_UNAVAILABLE',orderCreated:false,error:'Kupón už bol použitý.'},400);}
     if(state.failCreate)return json(route,{ok:false,error:'Testovacia chyba pred prijatím objednávky.'},503);
     state.preview={...state.last,orderNumber:String(301000+state.create),total:23.9};
     return json(route,{ok:true,paymentId:String(1000+state.create),orderNumber:String(301000+state.create),gwUrl:'https://gateway.example.invalid/pay'});
   }
   if(url.pathname==='/api/gopay-status')return json(route,{ok:true,state:state.status,storedState:state.storedState,pending:{orderNumber:'301001',paymentCode:state.preview.payment},payment:{order_number:'301001'},preview:state.preview});
   if(url.pathname==='/api/gopay-change-payment'){
     state.change++;const body=req.postDataJSON();assert.equal(body.paymentId,'1001');
     const paymentPrice=body.payment==='cod'?1.2:0;
     state.preview={...state.preview,payment:body.payment,paymentPrice,total:23.9+paymentPrice};state.storedState='CONVERTED_TO_OFFLINE';
     return json(route,{ok:true,orderId:999,orderNumber:'301001',payment:body.payment,preview:state.preview});
   }
   if(url.pathname==='/api/order-create'){
     assert(state.allowNewOfflineOrder,'Changing an accepted order attempted a new order');
     state.offline++;state.last=req.postDataJSON();state.requests.push(state.last);
     return json(route,{ok:true,orderId:999,orderNumber:'301002'});
   }
   if(url.pathname==='/api/products')return json(route,{ok:true,products:[...cartItems,extra,...(options.paper?[{...product,id:'991',sku:'9999999999999',slug:'kancelarsky-papier-a4-80g-500-harkov',name:'Kancelársky papier A4 (500 hárkov)',product_type_key:'accessory',price:6.88,stock_quantity:99}]:[])]});
   if(url.pathname==='/api/auth/me'||url.pathname==='/api/account/me')return json(route,{ok:true,customer:{id:7,email:'test@example.invalid'}});
   return json(route,{ok:true});
 });
 const page=await context.newPage();page.on('pageerror',error=>state.errors.push(error.message));page.setDefaultTimeout(10000);
 return {context,page,state};
}
async function openCheckout(page){
 await page.goto(origin+'/pokladna');await page.waitForFunction(()=>window.__TM_CHECKOUT_INIT__);
 await page.evaluate(()=>{
   for(const [name,value] of Object.entries({email:'test@example.invalid',phone:'+421900000000',first_name:'Test',last_name:'Zákazník',address:'Test 1',city:'Test',zip:'97401'})){
     const el=document.querySelector(`[name="${name}"]`);el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
   }
   if(!document.querySelector('[name=shipping]:checked'))document.querySelector('[name=shipping][value=dpd_courier]').click();
   document.querySelector('#terms').checked=true;document.querySelector('#tm-cookie-reject')?.click();
 });
}
async function submit(page){await page.evaluate(()=>document.querySelector('[data-submit-order]').click());}
try {
 for(const name of (process.env.TM_BROWSER_ENGINES||'chromium,webkit,firefox').split(',')){
  const engine={chromium,webkit,firefox}[name];
  const browser=await engine.launch(name==='chromium'?{executablePath:process.env.TM_CHROMIUM_PATH,args:process.env.TM_CHROMIUM_ARGS?JSON.parse(process.env.TM_CHROMIUM_ARGS):['--no-sandbox']}:{});
  try{
   // Same delivery promise at both steps, including the narrow-phone case.
   // Freeze a Friday after cutoff so both dates contain two-digit parts.
   {
     const {context,page,state}=await fixture(browser,360);
     try{
       await page.clock.setFixedTime(new Date('2026-12-11T18:00:00Z'));
       for(const path of ['/kosik','/pokladna']){
         await page.goto(origin+path);
         await page.evaluate(()=>document.querySelector('#tm-cookie-reject')?.click());
         if(path==='/pokladna'){
           await page.waitForFunction(()=>window.__TM_CHECKOUT_INIT__);
           await page.fill('#email','test@example.invalid');await page.fill('#phone','+421900000000');
           assert.ok(await page.locator('#heureka-opt-out').isHidden());
           await page.locator('[data-checkout-next="delivery"]').click();
           assert.ok(await page.locator('#heureka-opt-out').isHidden());
         }
         const panel=page.locator('[data-order-perks]');
         await panel.locator('[data-arrival] .order-date').waitFor({state:'visible'});
         await page.evaluate(()=>document.fonts.ready);
         for(const width of [320,360,412,1366]){
           await page.setViewportSize({width,height:820});
           const result=await panel.evaluate(el=>{
             const tiles=[...el.querySelectorAll(':scope > div')];
             const freight=el.querySelector('[data-freight]');
             const lines=[...el.querySelectorAll('.order-date')].map(node=>{
               const range=document.createRange();range.selectNodeContents(node);
               return {text:node.textContent.replace(/\s+/g,' '),lines:range.getClientRects().length};
             });
             return {lines,fit:tiles.every(t=>t.scrollWidth<=t.clientWidth+1),
               separated:!freight||tiles.every(t=>t.getBoundingClientRect().bottom<=freight.getBoundingClientRect().top+1),
               stacked:tiles[1].getBoundingClientRect().top>=tiles[0].getBoundingClientRect().bottom-1};
           });
           assert.deepEqual(result.lines,[{text:'v pondelok 14. 12.',lines:1},{text:'15. 12. – 16. 12.',lines:1}],name+path+width);
           assert.ok(result.fit&&result.separated&&(width>412||result.stacked),name+path+width);
           reports.push(name+': delivery '+path+' '+width);
         }
         await page.setViewportSize({width:360,height:820});
       }
       assert.equal(state.create+state.offline,0);
       assert.deepEqual(state.errors,[]);
     }finally{await context.close();}
   }
   if(name==='firefox')continue;
   // A2: run the real built cart and checkout at phone and PC widths, using only
   // isolated fixture responses. Verify prices, visible controls and delivery estimates.
   for(const width of (name==='chromium'?[320,390,768,1024,1280,1440]:[390,1280])){
     const {context,page,state}=await fixture(browser,width,{hasTouch:width<768,discount:true});
     try{
       const start=Date.now();
       await page.goto(origin+'/kosik',{waitUntil:'domcontentloaded'});
       await page.evaluate(()=>document.querySelector('#tm-cookie-reject')?.click());
       const mobile=width<768;
       const summary=page.locator(mobile?'[data-cart-a2-mobile-summary]':'[data-cart-summary]');
       const goods=summary.locator(width<768?'[data-cart-a2-mobile-goods]':'[data-cart-total]');
       assert.equal(await page.locator('[data-cart-a2-estimate]').count(),0,'No order estimate before delivery selection');
       await page.locator('[data-cart-a2-progress]').waitFor({state:'visible'});
       await goods.waitFor({state:'visible'});
       await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready') && document.querySelector('[data-cart-a2-progress-current]')?.textContent.includes('19,00'));
       const readyMs=Date.now()-start;
       assert.equal(money(await goods.textContent()),1900);
       assert.equal(money(await page.locator('[data-cart-a2-progress-current]').textContent()),1900);
       assert.equal(await page.locator('[data-cart-a2-progress-value]').evaluate(el=>el.value),19);
       assert.match(await page.locator('[data-cart-a2-progress-title]').textContent(),/10,00/);
       assert.match(await page.locator('[data-cart-a2-options]').textContent(),/2,90.*3,90/);
       for(const selector of ['[data-dispatch]','[data-arrival]','.cart-a2-type.compatible']){
         const element=page.locator(selector).first();await element.waitFor({state:'visible'});assert.ok((await element.textContent()).trim());
       }
       const item=page.locator('[data-cart-list] article').first();
       const quantity=item.locator('[data-cart-action="input"]');
       const qtyBox=await item.locator('.cart-item-quantity').boundingBox();
       const priceBox=await item.locator('.cart-item-total').boundingBox();
       assert.ok(qtyBox&&priceBox);
       const cardBox=await item.boundingBox();
       const deliveryBox=await page.locator('[data-cart-a2-fulfilment]').boundingBox();
       assert.ok(cardBox&&deliveryBox&&deliveryBox.y+deliveryBox.height<=cardBox.y+1,'Hybrid delivery panel precedes products');
       assert.equal(await page.locator('[data-cart-a2-fulfilment] [data-cart-a2-progress]').count(),1);
       assert.ok(cardBox.x+cardBox.width-priceBox.x-priceBox.width<=25,'Hybrid price aligns to the right edge');
       assert.ok(qtyBox.x+qtyBox.width<=priceBox.x+2,'Hybrid quantity and price are side by side');
       const unit=await item.locator('.cart-a2-unit').textContent();
       assert.match(unit,/20,00/);
       // Variant B: keep the H1 in the accessibility tree, but remove its
       // visual row and all excess grid space above the delivery card.
       const toolbar=await page.locator('.cart-toolbar').boundingBox();
       const heading=await page.locator('.cart-toolbar h1').boundingBox();
       const progress=await page.locator('.cart-toolbar .pc-cart-progress').boundingBox();
       assert.ok(heading&&heading.width<=1&&heading.height<=1,'Cart H1 is visually hidden, not removed');
       assert.equal(await page.locator('.cart-toolbar h1').textContent(),'Váš košík');
       assert.equal(await page.locator('.cart-toolbar [aria-current="step"]').textContent(),'1. Košík');
       assert.equal(await page.locator('.cart-toolbar .cart-a2-back').getAttribute('href'),'/produkty');
       assert.ok(toolbar&&progress&&deliveryBox.y>=toolbar.y+toolbar.height-1&&deliveryBox.y-(toolbar.y+toolbar.height)<=20,'Cart starts directly after the progress toolbar');
       if(width>=1101) {
         const summaryBox=await summary.boundingBox();
         assert.ok(summaryBox&&Math.abs(summaryBox.y-deliveryBox.y)<=3,'Variant B desktop summary aligns with delivery block');
       }
       const date=page.locator('[data-arrival] .order-date');
       await date.waitFor({state:'visible'});
       assert.match((await date.textContent()).replace(/\u00a0/g,' '),/\d+\. \d+\. – \d+\. \d+\./);
       const help=page.locator('#pomoc-s-vyberom');
       assert.equal(await page.locator('.site-footer,.footer-support-strip,.mobile-newsletter,.order-help,#heureka-opt-out').count(),0);
       assert.ok(await help.locator('[data-ask-tomas]').isVisible());
       assert.ok(await help.locator('[href^="tel:"]').isHidden());
       assert.equal(await help.locator('[data-open-cookie-settings]').count(),1);
       await help.locator('summary').click();
       for(const selector of ['[data-ask-tomas]','a[href^="mailto:"]','a[href^="tel:"]','a[href="/reklamacia-online"]','a[href*="heureka.sk"]']) {
         const control=help.locator(selector);assert.ok(await control.isVisible(),'Visible support control '+selector);
       }
       const supportOrder=await help.evaluate(el=>Array.from(el.querySelectorAll('[data-ask-tomas],a[href^="mailto:"],a[href^="tel:"]')).map(a=>a.hasAttribute('data-ask-tomas')?'ai':a.href.startsWith('mailto:')?'email':'phone'));
       assert.deepEqual(supportOrder,['ai','email','phone']);
       assert.match(await help.locator('a[href^="mailto:"]').textContent(),/info@tonerymaxim\.sk/);
       assert.match(await help.locator('a[href^="tel:"]').textContent(),/Pracovné dni 9:00–15:00/);
       await help.locator('summary').click();
       // B+: test the real built styles and dynamically derived money, not a mockup.
       const style=(locator,prop)=>locator.evaluate((el,p)=>getComputedStyle(el)[p],prop);
       const offer=item.locator('.order-bulk-tiers');
       const two=offer.locator('[data-bulk-tier="2"]'), gold=offer.locator('[data-bulk-tier="4"]');
       assert.match(await two.locator('.cart-bulk-tier-heading').textContent(),/2–3 ks.*−10 %/);
       assert.match(await gold.locator('.cart-bulk-tier-heading').textContent(),/4\+ ks.*−25 %/);
       assert.equal(money(await two.locator('.cart-bplus-unit-price').textContent()),1800);
       assert.equal(money(await gold.locator('.cart-bplus-unit-price').textContent()),1500);
       assert.equal(await style(two.locator('.cart-bulk-tier-heading strong'),'backgroundColor'),'rgb(220, 246, 233)');
       assert.equal(await style(gold.locator('.cart-bulk-tier-heading strong'),'backgroundColor'),'rgb(255, 237, 171)');
       assert.equal(await style(gold.locator('button'),'backgroundColor'),'rgb(255, 255, 255)');
       assert.ok(await gold.locator('.cart-bulk-tier-total').isHidden());
       assert.ok(await offer.locator('.cart-bulk-note').isHidden());
       const compact=await offer.boundingBox();
       assert.ok(compact && compact.height<190,'Cart offers stay compact at default text size');
       const tierBoxes=await offer.locator('.cart-bulk-tier').evaluateAll(nodes=>nodes.map(el=>{const b=el.getBoundingClientRect();const button=el.querySelector('button').getBoundingClientRect();return {x:b.x,y:b.y,right:b.right,bottom:b.bottom,scroll:el.scrollWidth,client:el.clientWidth,buttonHeight:button.height}}));
       assert.ok(tierBoxes.every(b=>b.scroll<=b.client+2&&b.right<=width+1&&b.buttonHeight>=44),'both tier prices and actions must fit');
       if(compact.width<700){
         assert.ok(tierBoxes[0].bottom<=tierBoxes[1].y+1 && Math.abs(tierBoxes[0].x-tierBoxes[1].x)<=1,'stacked tiers on narrow carts');
       }else{
         assert.ok(Math.abs(tierBoxes[0].y-tierBoxes[1].y)<=2&&tierBoxes[0].right<=tierBoxes[1].x,'two tiers side by side');
       }
       const saving=summary.locator('[data-order-saving]');
       assert.equal(money(await saving.locator('strong').textContent()),100);
       assert.equal(await style(saving,'backgroundColor'),'rgb(255, 244, 207)');
       assert.equal(await help.locator('.purchase-rating [data-shop-score]').count(),1);
       assert.equal(await help.locator('.purchase-rating [data-shop-detail]').count(),1);
       assert.equal(await style(page.locator('.order-perks > div').first(),'borderLeftColor'),'rgb(0, 122, 77)');
       const helpMetrics=await help.evaluate(el=>[...el.children].map(c=>({scroll:c.scrollWidth,client:c.clientWidth,right:c.getBoundingClientRect().right})));
       assert.ok(helpMetrics.every(c=>c.scroll<=c.client+2&&c.right<=width+1),'Support tiles must fit');
       if(mobile){
         const control=await item.locator('.qty-control').boundingBox();
         const unitBox=await item.locator('.cart-a2-unit').boundingBox();
         assert.ok(control&&unitBox&&control.width>=111&&control.height>=44,'Mobile quantity controls are large and tappable');
         assert.ok(Math.abs((control.x+control.width/2)-(unitBox.x+unitBox.width/2))<=3,'Unit price centered immediately under the quantity control '+JSON.stringify({name,width,control,unitBox}));
         assert.ok(unitBox.y>=control.y+control.height-1&&unitBox.y-control.y-control.height<=10,'Unit price stays with quantity '+JSON.stringify({name,width,control,unitBox}));
       }
       assert.ok(qtyBox.x+qtyBox.width<=priceBox.x+1||qtyBox.y>=priceBox.y+priceBox.height-1||priceBox.y>=qtyBox.y+qtyBox.height-1,'A2 quantity and price must not overlap');
       const action=page.locator(mobile?'[data-cart-mobile-sticky] .cart-mobile-sticky-checkout':'[data-cart-summary] .checkout-button');
       await action.waitFor({state:'visible'});
       assert.equal(await style(mobile?action.locator(':scope > strong'):action,'backgroundColor'),'rgb(0, 122, 77)');
       const ctaBox=await action.boundingBox();
       assert.ok(ctaBox&&ctaBox.x>=-1&&ctaBox.x+ctaBox.width<=width+1&&ctaBox.height>=44,'A2 CTA must fit and be tappable');
       if(mobile){
         assert.ok(ctaBox.y+ctaBox.height<=901,'mobile sticky checkout is initially within the viewport');
         // When the keyboard hides the bar, the sticky wrapper must not intercept taps.
         if(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches)){
           await quantity.focus();
           await page.waitForFunction(()=>{
             const bar=document.querySelector('[data-cart-mobile-sticky]');
             const rect=bar.getBoundingClientRect();
             const hit=document.elementFromPoint(innerWidth/2,rect.top+rect.height/2);
             return getComputedStyle(bar).visibility==='hidden' && hit && !hit.closest('.cart-action-slot');
           },null,{timeout:5000});
           await quantity.blur();
           await action.waitFor({state:'visible'});
         }
         const cartEnd = async () => {
           await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
           await page.waitForFunction(()=>{
             const bar = document.querySelector('[data-cart-mobile-sticky]').getBoundingClientRect();
             const link = document.querySelector('.purchase-support [data-open-cookie-settings]');
             const box = link.getBoundingClientRect();
             return Math.abs(bar.bottom-innerHeight)<=1 && box.bottom<=bar.top &&
               link.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
           },null,{timeout:5000});
         };
         await cartEnd();
         await help.locator('summary').click();
         await cartEnd();
         await help.locator('summary').click();
         await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
       }
       const overflow=await page.locator('.cart-layout').evaluate(el=>el.scrollWidth-el.clientWidth);
       assert.ok(overflow<=2,'cart layout must not overflow horizontally: '+overflow);
       await item.locator('[data-cart-action="plus"]').click();
       await page.waitForFunction(()=>document.querySelector('[data-cart-a2-progress-title]')?.textContent.includes('Dopravu máte zdarma') && document.querySelector('[data-cart-a2-progress-current]')?.textContent.includes('34,20'));
       assert.equal(await quantity.inputValue(),'2');
       assert.equal(money(await goods.textContent()),3420);
       await item.locator('[data-cart-action="plus"]').click();
       await page.waitForFunction(()=>document.querySelector('[data-cart-action="input"]')?.value==='3');
       await item.locator('[data-cart-action="four"]').click();
       await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready') && document.querySelector('[data-cart-a2-progress-current]')?.textContent.includes('57,00'));
       assert.equal(await quantity.inputValue(),'4');
       assert.equal(money(await goods.textContent()),5700);
       assert.match(await item.locator('.cart-a2-unit').textContent(),/15,00/);
       assert.equal(await page.locator('[data-cart-a2-progress-value]').evaluate(el=>el.value),29);
       assert.ok(await page.locator('[data-cart-a2-progress-value]').isHidden(),'Earned free shipping removes redundant meter');
       assert.ok(await page.locator('[data-cart-a2-progress-title]').isVisible(),'Earned shipping still visible');
       await action.click();
       await page.waitForURL('**/pokladna');
       await page.waitForFunction(()=>window.__TM_CHECKOUT_INIT__ && document.querySelector('[data-summary-total]')?.textContent.includes('57,00'));
       assert.equal(await page.locator('input[name="shipping"]').count(),5);
       assert.equal(await page.locator('input[name="payment"]:enabled').count(),4);
       await page.evaluate(()=>document.querySelector('[name="payment"][value="cod"]').click());
       await page.waitForFunction(()=>document.querySelector('[data-summary-total]')?.textContent.includes('58,20'));
       await page.evaluate(()=>document.querySelector('[name="payment"][value="gopay"]').click());
       await page.waitForFunction(()=>document.querySelector('[data-summary-total]')?.textContent.includes('57,00'));
       assert.equal(state.create,0);assert.equal(state.offline,0);assert.deepEqual(state.errors,[]);
       reports.push(name+' '+width+'px: A2 cart ready '+readyMs+'ms, delivery/discounts/quantity/CTA, 5 delivery / 4 payment methods and COD reconciliation verified');
     }finally{await context.close();}
   }
   // Exercise the new customer-facing controls, not just the old form's programmatic submit.
   for(const [width,method,pickup,company,applePay] of [[320,'googlepay',false,false,false],[390,'applepay',true,false,true],[1280,'googlepay',false,true,true],[1280,'invoice_org',true,true,false]]){
     const mobile=width<768;
     const {context,page,state}=await fixture(browser,width,{hasTouch:mobile,wallets:[{instrument:'GPAY'},{instrument:'APPLE_PAY'}],applePay,allowNewOfflineOrder:method==='invoice_org'});
     const advance=async (target)=>{
       // Use the canonical inline action: the mobile sticky action is intentionally
       // hidden when this button scrolls into view. Test sticky submit separately below.
       // Reproduce the blur between pointerdown and pointerup on a narrow phone.
       const next = page.locator(`[data-checkout-next="${target}"]`);
       if (width === 320 && target === 'summary') {
         await page.locator('[name="zip"]').focus();
         await next.click({delay:100});
       } else await next.click();
     };
     const screenshot=async suffix=>{if(process.env.TM_CHECKOUT_SCREENSHOTS&&name==='chromium'&&width!==320)await page.screenshot({path:`${process.env.TM_CHECKOUT_SCREENSHOTS}/${width}-${method}-${suffix}.png`,fullPage:true,animations:'disabled'});};
     try{
       await page.goto(origin+'/pokladna');await page.waitForFunction(()=>window.__TM_CHECKOUT_INIT__);
       await page.evaluate(()=>document.querySelector('#tm-cookie-reject')?.click());
       await page.locator('[data-wallet-option="googlepay"]').waitFor({state:'attached'});
       await page.waitForFunction(()=>!document.querySelector('[data-wallet-option="googlepay"]').hidden);
       assert.equal(await page.locator('[data-wallet-option="applepay"]').evaluate(el=>!el.hidden),applePay);
       if (mobile) {
         const summary = page.locator('[data-checkout-top-summary]');
         assert.equal(await summary.getAttribute('aria-expanded'), 'false');
         assert.ok(await summary.locator('.checkout-top-hint').isVisible());
         assert.ok(await summary.locator('.checkout-top-price').isHidden());
         // The safe area can resize the fixed bar without changing its content.
         const checkReserve = () => page.waitForFunction(() => {
           const bar = document.querySelector('[data-checkout-mobile-sticky]');
           const layout = document.querySelector('[data-checkout-form]');
           const reserve = parseFloat(getComputedStyle(layout).paddingBottom);
           const measured = parseFloat(getComputedStyle(layout).getPropertyValue('--checkout-bar-height'));
           const visible = getComputedStyle(bar).visibility === 'visible';
           return bar.offsetHeight > 0 && Math.abs(measured-bar.offsetHeight)<=1 &&
             Math.abs(reserve-(visible?bar.offsetHeight:0))<=1 && parseFloat(getComputedStyle(document.body).paddingBottom)===0;
         }, null, { timeout: 5000 });
         await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
         await page.waitForFunction(()=>{
           const link = document.querySelector('.purchase-support [data-open-cookie-settings]');
           const box = link.getBoundingClientRect();
           const end = document.querySelector('.checkout-wrap').getBoundingClientRect().bottom;
           return end-box.bottom<=16 && box.bottom<=innerHeight+1 &&
             document.documentElement.scrollHeight<=Math.max(innerHeight,end+scrollY)+1 &&
             link.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
         },null,{timeout:5000});
         await checkReserve();
         await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
         const dock = page.locator('[data-checkout-mobile-sticky]');
         await dock.evaluate(el => el.style.setProperty('padding-bottom', '38px', 'important'));
         await checkReserve();
         await dock.evaluate(el => el.style.removeProperty('padding-bottom'));
         await checkReserve();
       }
       await page.locator('#email').fill('test@example.invalid');await page.locator('#phone').fill('+421900000000');
       const support=page.locator(mobile?'.checkout-mobile-nav [data-ask-tomas]':'.checkout-header-safe [data-ask-tomas]');
       await support.click();
       await page.locator('[data-ai-panel]').waitFor({state:'visible'});
       assert.equal(new URL(page.url()).pathname,'/pokladna');
       await page.locator('[data-ai-close]').click();
       await page.locator('[data-ai-panel]').waitFor({state:'hidden'});
       assert.equal(await page.locator('#email').inputValue(),'test@example.invalid');
       assert.equal(await page.locator('#phone').inputValue(),'+421900000000');
       const survey=page.locator('#heureka-opt-out');
       const reviewChoice=page.locator('#product-review-opt-out');
       assert.equal(await reviewChoice.count(),1);
       assert.ok(await reviewChoice.isHidden());
       const decline=width===320 || method==='invoice_org';
       assert.equal(await survey.count(),1);
       assert.equal(await page.locator('[data-checkout-step] #heureka-opt-out').count(),0);
       assert.ok(await survey.isHidden());
       assert.ok(await reviewChoice.isHidden());
       assert.ok(await page.locator('.purchase-rating').isVisible());
       assert.ok(await page.locator('.purchase-policy').first().isVisible());
       await screenshot('contact');await advance('delivery');
       assert.equal(await page.locator('.checkout-shipping-options label:visible').count(),5,'All five carrier options visible');
       assert.equal(await page.locator('.checkout-final-total').isVisible(),false);
       assert.equal(await page.locator('[data-contact-estimate]').count(),0);
       await page.locator(`label:has(input[name="shipping"][value="${pickup?'dpd_pickup':'dpd_courier'}"])`).click();
       if(pickup){
         await page.locator('[data-open-pickup-widget]').click();
         await page.locator('[data-dpd-modal]').waitFor({state:'visible'});
         await page.locator('[data-dpd-view="map"]').click();
         await page.evaluate(()=>window.postMessage({dpdWidget:{id:'SKFIXTURE',name:'Testovací box',street:'Test 1',zip:'97401',city:'Test',country:'SK'}},'*'));
         await page.locator('[data-dpd-modal]').waitFor({state:'hidden'});
         assert.match(await page.locator('[data-pickup-summary]').textContent(),/Testovací box/);
       }
       await screenshot('shipping');await advance('billing');
       await page.locator(`label:has(input[name="payment"][value="${method}"])`).click();
       assert.ok(await page.locator(`input[name="payment"][value="${method}"]`).isChecked());
       for(const tile of await page.locator('.checkout-payment-options .option-tile:visible').all()){
         const radio=await tile.locator('input').boundingBox(),description=await tile.locator('span:not(.option-icon)').first().boundingBox(),price=await tile.locator('b').boundingBox();
         assert.ok(radio&&description&&price&&radio.x+radio.width<=description.x+1&&description.x+description.width<=price.x+1,'Radio, label and price must not overlap');
       }
       assert.ok(await survey.isHidden());
       assert.ok(await reviewChoice.isHidden());
       const checkoutHelp=page.locator('#pomoc-s-objednavkou');
       assert.ok(await checkoutHelp.locator('[href^="tel:"]').isHidden());
       await checkoutHelp.locator('summary').click();
       assert.ok(await checkoutHelp.locator('[href^="tel:"]').isVisible());
       assert.deepEqual(await checkoutHelp.evaluate(el=>Array.from(el.querySelectorAll('[data-ask-tomas],a[href^="mailto:"],a[href^="tel:"]')).map(a=>a.hasAttribute('data-ask-tomas')?'ai':a.href.startsWith('mailto:')?'email':'phone')),['ai','email','phone']);
       assert.match(await checkoutHelp.locator('a[href^="mailto:"]').textContent(),/info@tonerymaxim\.sk/);
       assert.match(await checkoutHelp.locator('a[href^="tel:"]').textContent(),/Pracovné dni 9:00–15:00/);
       if(mobile){const logo=await page.locator('.site-header > .site-logo-link').boundingBox(),safe=await page.locator('.checkout-header-safe').boundingBox();assert.ok(logo&&safe&&logo.x+logo.width<=safe.x+1,'Checkout header must not overlap');assert.ok(await page.locator('.tm-ai-assistant__launcher').isHidden());}
       await checkoutHelp.locator('summary').click();
       await screenshot('payment');await advance('billing');
       const companyHint = page.locator('[data-company-box] .summary-note');
       assert.equal(await companyHint.count(),1);
       // Invoice for organisations selects company billing automatically.
       assert.equal(await page.locator('#company_enabled').isChecked(),method==='invoice_org');
       assert.equal(await companyHint.isVisible(),method==='invoice_org');
       if(company){
         await page.locator('[data-customer-type="company"]').click();
         await companyHint.waitFor({state:'visible'});
         await page.locator('[name="ico"]').fill('12345678');await page.locator('[name="company"]').fill('Test s.r.o.');
       }
       for(const [field,value] of Object.entries({first_name:'Test',last_name:'Zákazník',address:'Test 1',city:'Test',zip:'97401'}))await page.locator(`[name="${field}"]`).fill(value);
       if(pickup)assert.ok(await page.locator('#different_address').isHidden());
       else assert.ok(await page.locator('#different_address').isVisible());
       const finish = page.locator('.checkout-desktop-finish');
       assert.equal(await finish.count(),0,'No desktop actions during billing');
       const footer = page.locator('.site-footer,.footer-support-strip,.checkout-mobile-footer,.mobile-newsletter,.checkout-specialist-grid');
       assert.equal(await footer.count(),0,'No storefront footer during billing');
       assert.ok(await survey.isHidden());
       assert.ok(await reviewChoice.isHidden());
       await screenshot('billing');await advance('summary');await page.locator('[data-checkout-review]').waitFor({state:'visible'});assert.match(await page.locator('[data-review-payment]').textContent(),method==='invoice_org'?/organizácie/:method==='applepay'?/Apple Pay/:/Google Pay/);
       assert.equal(await page.locator('[data-desktop-step]').count(),4);
       assert.equal(await footer.count(),0,'No store navigation or help strip on order review');
       assert.ok(await page.locator('.checkout-header-safe [data-ask-tomas]').isVisible());
       assert.ok(await page.locator('.purchase-rating').isVisible());
       assert.ok(await page.locator('.purchase-safe').isVisible());
       assert.ok(await survey.isVisible());
       assert.equal(await survey.isChecked(),false);
       assert.match(await survey.locator('..').innerText(),/Nechcem dostať.*Heureky/);
       if (width===320) await survey.tap();
       assert.equal(await page.locator('#terms').count(),1);
       assert.equal(await page.locator('[data-submit-order]').count(),1);
       if (mobile) {
         assert.equal(await finish.count(),0);
         assert.equal(await page.locator('.checkout-review-terms #terms').count(),1);
         const dockOrder=page.locator('[data-mobile-submit-order]');
         await dockOrder.waitFor({state:'visible'});
         assert.ok(await page.locator('[data-submit-order]').isHidden());
         const costs=page.locator('[data-review-fees]');
         await costs.waitFor({state:'visible'});
         assert.match(await costs.textContent(),pickup?/2,90/:/3,90/);
         assert.ok(await checkoutHelp.locator('[href^="tel:"]').isHidden());
         await page.locator('[data-review-expand]').tap();
         await page.locator('[data-summary-payment]').waitFor({state:'visible'});
         await page.locator('[data-review-expand]').tap();
         assert.ok(await costs.isVisible());
         await dockOrder.tap();
         await page.locator('.checkout-review-terms [data-order-status].is-error').waitFor({state:'visible'});
         await page.waitForFunction(()=>{
           const box=document.querySelector('.checkout-review-terms #terms[aria-invalid=true]')?.getBoundingClientRect();
           return box && box.top>=0 && box.bottom<document.querySelector('[data-checkout-mobile-sticky]').getBoundingClientRect().top;
         });
         assert.equal(state.create+state.offline,0);
       } else {
         await page.setViewportSize({width,height:720});
         // Hit testing also catches the floating cookie control covering the checkbox.
         const hitTest = () => page.waitForFunction(() =>
           ['#terms','[data-summary-total]','[data-submit-order]'].every(selector=>{
             const node = document.querySelector('.checkout-desktop-finish '+selector);
             if (!node) return false;
             const rect=node.getBoundingClientRect();
             return rect.top>=0 && rect.bottom<=innerHeight &&
               node.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
           }));
         await hitTest();
         await finish.locator('[data-submit-order]').click();
         await finish.locator('#terms[aria-invalid=true]').waitFor();
         assert.equal(state.create+state.offline,0);
         await page.evaluate(()=>window.scrollTo({top:document.body.scrollHeight,behavior:'instant'}));
         await hitTest();
         assert.equal(await page.locator('[data-checkout-review] #heureka-opt-out').count(),1);
       }
       const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);assert.ok(overflow<=2,'Checkout overflow '+overflow+'px at '+width);
       assert.equal(await survey.isVisible(),true);
       assert.equal(await survey.isChecked(),width===320);
       assert.ok(await reviewChoice.isVisible());
       assert.equal(await reviewChoice.isChecked(),false);
       assert.equal(await page.locator('[data-product-survey] a svg').isVisible(),true);
       assert.equal(await page.locator('[data-product-survey]').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
       if(!decline) await reviewChoice.check();
       if(method==='invoice_org') await survey.check();
       assert.equal(await page.locator('#terms').isChecked(),false);
       await page.locator('#terms').check();
       assert.equal(await survey.isChecked(),decline);
       await screenshot('summary');
       const inlineSubmit=page.locator('[data-submit-order]');
       if(mobile){
         const stickySubmit=page.locator('[data-mobile-submit-order]');
         // Only the fixed bar submits on mobile, even at the bottom of the review.
         await page.evaluate(()=>window.scrollTo({top:document.body.scrollHeight,behavior:'instant'}));
         assert.ok(await inlineSubmit.isHidden());
         await stickySubmit.tap();
       }else await inlineSubmit.click();
       await page.waitForURL(method==='invoice_org'?'**/platba-dokoncena?**':'https://gateway.example.invalid/**');
       assert.equal(state.create+state.offline,1);assert.equal(state.last.payment,method);assert.equal(state.last.shipping.method,pickup?'dpd_pickup':'dpd_courier');assert.equal(state.last.billing.companyEnabled,company);
       if(pickup)assert.equal(state.last.shipping.pickup.pickup_id,'SKFIXTURE');
       assert.equal(state.last.termsAccepted,true);
       assert.equal(state.last.heurekaOptOut,decline);
       assert.equal(state.last.productReviewVersion,2);
       assert.equal(state.last.productReviewOptOut,!decline);
       assert.equal(Object.hasOwn(state.last,'heurekaConsent'),false);
       assert.deepEqual(state.errors,[]);
       reports.push(`${name} ${width}px: actual step buttons, ${method}, ${pickup?'pickup':'courier'}, ${company?'company':'person'}, review and one synthetic order`);
     }catch(error){console.error('Checkout redesign fixture',width,method,page.url(),state.errors,await page.evaluate(()=>({status:document.querySelector('[data-order-status]')?.textContent,invalid:[...document.querySelectorAll('.is-invalid')].map(e=>e.name),active:document.querySelector('.checkout-step.is-active')?.dataset.checkoutStep})));throw error;}
     finally{await context.close();}
   }
   // Verify the new native DPD list at both widths and both pickup modes,
   // including scrollability, map switching, selected address and unchanged order payload.
   for(const [width,mode] of [[320,"dpd_pickup"],[390,"dpd_box"],[1280,"dpd_pickup"],[1280,"dpd_box"]]){
     const mobile=width<768;
     const {context,page,state}=await fixture(browser,width,{hasTouch:mobile,allowNewOfflineOrder:true});
     try{
       await openCheckout(page);
       await page.locator('[data-checkout-next="delivery"]').click();
       await page.locator('label:has(input[name="shipping"][value="'+mode+'"])').click();
       await page.locator('[data-open-pickup-widget]').click();
       const modal=page.locator('[data-dpd-modal]');
       await modal.waitFor({state:"visible"});
       assert.ok(await modal.locator('[data-dpd-iframe]').isHidden());
       await modal.locator('#checkout-dpd-query').fill('Test');
       await modal.locator('[data-dpd-search] button').click();
       const result=modal.locator('[data-dpd-point-id="SKFIX17"]');
       await result.waitFor({state:"visible"});
       assert.equal(state.dpdMode,mode==="dpd_box"?"box":"pickup");
       assert.ok(await modal.locator('[data-dpd-list]').evaluate(e=>e.scrollHeight>e.clientHeight));
       assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=2));
       await modal.locator('[data-dpd-view="map"]').click();
       assert.ok(await modal.locator('[data-dpd-iframe]').isVisible());
       await modal.locator('[data-dpd-view="list"]').click();
       await result.click();
       await modal.waitFor({state:"hidden"});
       assert.match(await page.locator('[data-pickup-summary]').textContent(),/Test 17/);
       assert.match(await page.locator('#DPDPickupPointResult').inputValue(),/SKFIX17/);
       await page.locator('[data-checkout-next="billing"]').click();
       await page.locator('label:has(input[name="payment"][value="cod"])').click();
       await page.locator('[data-checkout-next="billing"]').click();await page.locator('[data-checkout-next="summary"]').click();
       await page.locator('#terms').check();
       await submit(page);await page.waitForURL('**/platba-dokoncena?**');
       assert.equal(state.offline,1);assert.equal(state.last.shipping.method,mode);
       assert.equal(state.last.shipping.pickup.pickup_id,"SKFIX17");assert.equal(state.last.shipping.pickup.pickup_address,"Test 17");
       assert.equal(state.last.shipping.pickup.pickup_zip,"97401");assert.deepEqual(state.errors,[]);
       reports.push(name+" "+width+" "+mode+": scrollable list, map fallback, selected data and one synthetic order");
     }finally{await context.close();}
   }
   for(const width of [390,1280]){
     const {context,page,state}=await fixture(browser,width,{walletError:true});
     try{const response=page.waitForResponse(r=>r.url().includes('/api/gopay-methods'));await openCheckout(page);await response;assert.equal(await page.locator('input[name="payment"]:enabled').count(),4);await submit(page);await page.waitForURL('https://gateway.example.invalid/**');assert.equal(state.last.payment,'gopay');assert.equal(state.create,1);reports.push(`${name} ${width}: wallet API unavailable, existing GoPay checkout works`);}finally{await context.close();}
   }
   // Force the server's personal-discount response to stay unresolved. The
   // shipping meter must be useful before that response, without promising
   // free delivery or publishing a provisional order total.
   for(const width of [390,1280]){
     for(const scenario of [
       {label:'no account preview',product,initial:900,final:1000,points:0},
       {label:'account preview',product,initial:1034,final:1034,points:34,cartPreview:{discountValue:.34,welcome:{percent:5,scope:'compatible'}}},
       {label:'threshold correction',product:{...product,price:30},initial:0,final:50,points:0},
       {label:'failed benefits',product,initial:900,final:900,points:0,benefitsError:true},
     ]){
       let release;const gate=new Promise(resolve=>{release=resolve});
       const {context,page,state}=await fixture(browser,width,{hasTouch:width<768,cartItems:[scenario.product],discount:true,points:scenario.points,cartPreview:scenario.cartPreview,benefitsGate:gate,benefitsError:scenario.benefitsError});
       try{
         const start=Date.now();
         await page.goto(origin+'/kosik',{waitUntil:'domcontentloaded'});
         const block=page.locator('[data-cart-a2-progress]');
         const title=block.locator('[data-cart-a2-progress-title]');
         const caption=block.locator('[data-cart-a2-progress-caption]');
         const estimate=page.locator(width<768?'[data-cart-a2-mobile-summary] [data-cart-a2-estimate-row]':'[data-cart-summary] [data-cart-a2-estimate-row]');
         await block.waitFor({state:'visible',timeout:2500});
         const provisionalMs=Date.now()-start;
         assert.ok(await block.evaluate(el=>el.classList.contains('cart-bplus-progress-provisional')));
         assert.ok(!(await block.evaluate(el=>el.classList.contains('cart-bplus-free-earned'))));
         assert.equal(await estimate.count(),0,'No provisional final order estimate');
         assert.match(await caption.textContent(),scenario.cartPreview?/Odhad po zľavách/:/Pred osobnými zľavami/);
         if(scenario.initial===0)assert.match(await title.textContent(),/Odhad: doprava zdarma/);
         else{assert.match(await title.textContent(),/cca/);assert.equal(money(await title.textContent()),scenario.initial)}
         assert.ok(await block.locator('progress').isVisible());
         assert.equal(await block.locator('progress').evaluate(el=>Math.round(el.value*100)),Math.min(2900,2900-scenario.initial));
         // Delay beyond the normal first-render time, while keeping mutation paths blocked.
         await page.waitForTimeout(3000);
         assert.ok(await block.isVisible());
         assert.equal(await estimate.count(),0);
         release();
         if(scenario.benefitsError){
           await page.waitForFunction(()=>document.querySelector('[data-cart-a2-progress-caption]')?.textContent.includes('neoverené'));
           assert.equal(money(await title.textContent()),scenario.final);
           assert.equal(await estimate.count(),0);
         }else{
           await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready'));
           assert.equal(money(await title.textContent()),scenario.final);
           assert.ok(!(await block.evaluate(el=>el.classList.contains('cart-bplus-progress-provisional'))));
           assert.equal(await caption.textContent(),'Doprava zdarma od 29 € po zľavách');
           assert.equal(await estimate.count(),0);
           assert.equal(await block.locator('progress').evaluate(el=>Math.round(el.value*100)),Math.min(2900,2900-scenario.final));
         }
         assert.equal(state.create,0);assert.equal(state.offline,0);assert.deepEqual(state.errors,[]);
         reports.push(name+' '+width+'px shipping '+scenario.label+': provisional '+provisionalMs+'ms, API held 3000ms, corrected safely');
       }finally{release();await context.close();}
     }
   }
   // Mixed product types: a delayed product must not receive green dispatch or
   // a bulk offer; product type badges remain independently identifiable.
   for(const width of [390,1280]){
     const original={...product,id:'890',sku:'FIXTURE-ORIGINAL',name:'Originálny toner',product_type_key:'original',product_type_label:'ORIGINÁLNY',price:30};
     const renovated={...product,id:'891',sku:'FIXTURE-RENOVATED',name:'Renovovaný toner',product_type_key:'renovated',product_type_label:'RENOVOVANÝ',stock_status:'onbackorder',stock_quantity:0,price:25};
     const {context,page,state}=await fixture(browser,width,{hasTouch:width<768,cartItems:[product,original,renovated]});
     try {
       await page.goto(origin+'/kosik',{waitUntil:'domcontentloaded'});
       await page.evaluate(()=>document.querySelector('#tm-cookie-reject')?.click());
       await page.locator('.cart-a2-price-ready').waitFor({state:'visible'});
       await page.locator('.order-perks.cart-bplus-delayed').waitFor({state:'visible'});
       assert.match(await page.locator('[data-dispatch]').textContent(),/po naskladnení/);
       assert.equal(await page.locator('.order-perks > div').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 241, 219)');
       for(const [type,background] of [['compatible','rgb(231, 245, 237)'],['original','rgb(233, 243, 255)'],['renovated','rgb(255, 241, 219)']]){
         const badge=page.locator('.cart-a2-type.'+type);
         assert.ok(await badge.isVisible());
         assert.equal(await badge.evaluate(el=>getComputedStyle(el).backgroundColor),background);
       }
       assert.equal(await page.locator('[data-cart-list] article[data-sku="FIXTURE-ORIGINAL"] .order-bulk').count(),0);
       assert.equal(await page.locator('[data-cart-list] article[data-sku="FIXTURE-RENOVATED"] .order-bulk').count(),0);
       assert.ok(await page.locator('.cart-layout').evaluate(el=>el.scrollWidth-el.clientWidth)<=2);
       assert.equal(state.create,0);assert.equal(state.offline,0);assert.deepEqual(state.errors,[]);
       reports.push(name+' '+width+'px: B+ mixed types, delayed dispatch amber, no incompatible quantity offers');
     }finally{await context.close();}
   }
   // Two independent lines show both existing tiers, including prices after
   // discount. Unavailable tiers remain informative, without an add action.
   for(const width of [390,1280]){
     const second={...product,id:'887',sku:'FIXTURE-SECOND',name:'Druhý kompatibilný toner',price:18.33,stock_quantity:20};
     const limited={...product,id:'888',sku:'FIXTURE-LIMITED',name:'Obmedzený kompatibilný toner',price:17.55,stock_quantity:3};
     const atTier={...product,id:'889',sku:'FIXTURE-AT-TIER',name:'Kompatibilný toner v zľave',price:8,qty:4};
     const {context,page,state}=await fixture(browser,width,{hasTouch:width<768,cartItems:[product,second,limited,atTier]});
     try{
       await page.goto(origin+'/kosik',{waitUntil:'domcontentloaded'});
       await page.evaluate(()=>document.querySelector('#tm-cookie-reject')?.click());
       await page.locator('.cart-a2-price-ready').waitFor({state:'visible'});
       const row=sku=>page.locator('[data-cart-list] article[data-sku="'+sku+'"]');
       const first=row(product.sku), other=row(second.sku);
       const qty=item=>item.locator('[data-cart-action="input"]').inputValue();
       const tier=(item,count)=>item.locator('[data-bulk-tier="'+count+'"]');
       const offers=page.locator('[data-cart-list] .order-bulk-tiers');
       assert.equal(await offers.count(),4);
       for(const [item,unit2,unit4] of [[first,1800,1500],[other,1650,1375],[row(limited.sku),1580,1316],[row(atTier.sku),720,600]]){
         await item.locator('.order-bulk-tiers').waitFor({state:'visible'});
         const atMax=Number(await qty(item))>=4;
         assert.equal(await item.locator('.cart-bulk-tier').count(),atMax?1:2);
         if(!atMax)assert.equal(money(await tier(item,2).locator('.cart-bplus-unit-price').textContent()),unit2);
         assert.equal(money(await tier(item,4).locator('.cart-bplus-unit-price').textContent()),unit4);
       }
       assert.equal(await row(limited.sku).locator('[data-cart-action="two"]').count(),1);
       assert.equal(await row(limited.sku).locator('[data-cart-action="four"]').count(),0);
       assert.match(await tier(row(limited.sku),4).textContent(),/Nedostatok na sklade/);
       const limitedRow=row(limited.sku);
       await limitedRow.locator('[data-cart-action="two"]').click();
       await limitedRow.locator('[data-cart-action="plus"]').click();
       await page.waitForFunction(()=>document.querySelector('[data-cart-list] article[data-sku="FIXTURE-LIMITED"] [data-cart-action="input"]')?.value==='3');
       assert.equal(money(await tier(limitedRow,2).locator('.cart-bplus-unit-price').textContent()),1579);
       assert.equal(money(await limitedRow.locator('.cart-a2-unit').textContent()),1579);
       assert.equal(money(await limitedRow.locator('.cart-item-total strong').textContent()),4738);
       await limitedRow.locator('[data-cart-action="minus"]').click();
       await limitedRow.locator('[data-cart-action="minus"]').click();
       await page.waitForFunction(()=>document.querySelector('[data-cart-list] article[data-sku="FIXTURE-LIMITED"] [data-cart-action="input"]')?.value==='1');

       assert.ok(await tier(row(atTier.sku),4).evaluate(el=>el.classList.contains('is-active')));
       assert.equal(await row(atTier.sku).locator('.cart-bulk-tier button').count(),0);
       await other.locator('[data-bulk-breakdown]').click();
       assert.ok(await tier(other,4).locator('.cart-bulk-tier-total').isVisible());
       assert.ok(await tier(first,4).locator('.cart-bulk-tier-total').isHidden());
       await other.locator('[data-cart-action="two"]').click();
       await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready') && document.querySelector('[data-cart-a2-progress-current]')?.textContent.includes('94,54'));
       assert.equal(await qty(first),'1');assert.equal(await qty(other),'2');
       assert.equal(money(await other.locator('.cart-item-total strong').textContent()),3299);
       assert.equal(money(await other.locator('.cart-a2-unit').textContent()),1650);
       assert.ok(await tier(other,2).evaluate(el=>el.classList.contains('is-active')));
       assert.match(await tier(other,2).textContent(),/Uplatnená/);
       assert.match(await tier(other,4).locator('button').textContent(),/Pridať 2 ks/);
       await other.locator('[data-cart-action="four"]').click();
       await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready') && document.querySelector('[data-cart-a2-progress-current]')?.textContent.includes('116,54'));
       assert.equal(await qty(first),'1');assert.equal(await qty(other),'4');
       assert.equal(money(await other.locator('.cart-item-total strong').textContent()),5499);
       assert.ok(await tier(other,4).evaluate(el=>el.classList.contains('is-active')));
       assert.equal(await other.locator('.cart-bulk-tier button').count(),0);
       assert.equal(await tier(other,2).count(),0);
       assert.equal(await first.locator('.cart-bulk-tier button').count(),2);
       assert.equal(await other.locator('[data-bulk-breakdown]').getAttribute('aria-expanded'),'true');
       await other.locator('[data-bulk-breakdown]').click();
       assert.ok(await other.locator('.cart-bulk-note').isHidden());
       await first.locator('[data-cart-action="four"]').click();
       await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready') && document.querySelector('[data-cart-a2-progress-current]')?.textContent.includes('156,54'));
       assert.equal(await qty(first),'4');assert.equal(await qty(other),'4');
       assert.equal(money(await first.locator('.cart-item-total strong').textContent()),6000);
       assert.equal(money(await other.locator('.cart-item-total strong').textContent()),5499);
       assert.equal(await offers.count(),4);
       assert.ok(await tier(first,4).evaluate(el=>el.classList.contains('is-active')));
       await page.locator(width<768?'[data-cart-mobile-sticky] .cart-mobile-sticky-checkout':'[data-cart-summary] .checkout-button').click();
       await page.waitForURL('**/pokladna');
       await page.waitForFunction(()=>window.__TM_CHECKOUT_INIT__ && document.querySelector('[data-summary-total]')?.textContent.includes('156,54'));
       assert.equal(state.create,0);assert.equal(state.offline,0);assert.deepEqual(state.errors,[]);
       reports.push(name+' '+width+'px: all independent 10% and 25% offers, limited stock disabled, exact checkout 156,54');
     }finally{await context.close();}
   }
   for(const width of [390,1280]){
     for(const [price,expected] of [[22.99,false],[23,true],[28.23,true],[29,false]]){
       const {context,page,state}=await fixture(browser,width,{hasTouch:width<768,cartItems:[{...product,price}],paper:true});
       try {
         await page.goto(origin+'/kosik',{waitUntil:'domcontentloaded'});
         await page.evaluate(()=>document.querySelector('#tm-cookie-reject')?.click());
         await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready'));
         const offer=page.locator('[data-paper-offer]');
         if(expected){
           await offer.waitFor({state:'visible'});assert.match(await offer.textContent(),/6,88/);
           await offer.click();await page.waitForFunction(()=>document.querySelector('[data-cart-a2-progress-title]')?.textContent.includes('Dopravu máte zdarma'));
           assert.ok(await offer.isHidden());assert.equal(await page.locator('[data-cart-list] article').count(),2);
         }else assert.ok(await offer.isHidden());
         assert.equal(state.create+state.offline,0);
         reports.push(name+' '+width+'px paper '+price+': '+expected);
       }finally{await context.close();}
     }
   }
   // A coupon choice with the native hidden attribute must not render when
   // no coupon exists (both responsive layouts, and checkout).
   for(const width of [390,1280]) {
     const {context,page,state}=await fixture(browser,width,{hasTouch:width<768,discount:false});
     try {
       await page.goto(origin+'/kosik',{waitUntil:'domcontentloaded'});
       await page.evaluate(()=>document.querySelector('#tm-cookie-reject')?.click());
       await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready'));
       const choices=page.locator('[data-cart-coupon-box] [data-coupon-choice]');
       assert.ok(await choices.count()>0);
       for(const choice of await choices.all()){
         assert.notEqual(await choice.getAttribute('hidden'),null);
         assert.ok(await choice.isHidden(),'No inactive coupon removal action');
       }
       await page.goto(origin+'/pokladna',{waitUntil:'domcontentloaded'});
       await page.waitForFunction(()=>window.__TM_CHECKOUT_INIT__);
       const summaryChoices=page.locator('[data-summary-coupon-box] [data-coupon-choice]');
       for(const choice of await summaryChoices.all())assert.ok(await choice.isHidden());
       assert.equal(state.create+state.offline,0);
       reports.push(name+' '+width+'px: no inactive coupon action on cart or checkout');
     }finally{await context.close();}
   }
   // Coupon and loyalty interactions on each breakpoint use the exact same
   // authoritative benefits API fixture; no real checkout or customer data.
   for(const width of [390,1280]) {
     const {context,page,state}=await fixture(browser,width,{hasTouch:width<768,discount:true,points:34});
     try {
       await page.goto(origin+'/kosik',{waitUntil:'domcontentloaded'});
       await page.evaluate(()=>document.querySelector('#tm-cookie-reject')?.click());
       const summary=page.locator(width<768?'[data-cart-a2-mobile-summary]':'[data-cart-summary]');
       const goods=summary.locator(width<768?'[data-cart-a2-mobile-goods]':'[data-cart-total]');
       assert.equal(await page.locator('[data-cart-a2-estimate]').count(),0,'No order estimate before delivery selection');
       await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready') && document.querySelector('[data-cart-a2-progress-current]')?.textContent.includes('18,66'));
       assert.equal(money(await goods.textContent()),1866);
       const loyalty=summary.locator('[data-loyalty-toggle]');
       assert.ok(await loyalty.isChecked());
       await loyalty.uncheck();
       await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready') && document.querySelector('[data-cart-a2-progress-current]')?.textContent.includes('19,00'));
       assert.equal(money(await goods.textContent()),1900);
       await loyalty.check();
       await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready') && document.querySelector('[data-cart-a2-progress-current]')?.textContent.includes('18,66'));
       const edit=summary.locator('[data-cart-hybrid-coupon-edit]');
       await edit.click();
       const coupon=summary.locator('[data-cart-coupon-box]');
       await coupon.locator('[data-coupon-fields]').waitFor({state:'visible'});
       await coupon.locator('[data-coupon-choice]').click();
       await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready') && document.querySelector('[data-cart-a2-progress-current]')?.textContent.includes('19,66'));
       assert.equal(money(await goods.textContent()),1966);
       await coupon.locator('[data-coupon-choice]').click();
       await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready') && document.querySelector('[data-cart-a2-progress-current]')?.textContent.includes('18,66'));
       await page.reload();
       await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready') && document.querySelector('[data-cart-a2-progress-current]')?.textContent.includes('18,66'));
       assert.ok(await loyalty.isChecked());
       assert.equal(money(await goods.textContent()),1866);
       await page.locator(width<768?'[data-cart-mobile-sticky] .cart-mobile-sticky-checkout':'[data-cart-summary] .checkout-button').click();
       await page.waitForURL('**/pokladna');
       await page.waitForFunction(()=>window.__TM_CHECKOUT_INIT__ && document.querySelector('[data-summary-total]')?.textContent.includes('22,56'));
       await page.evaluate(()=>document.querySelector('[name="shipping"][value="dpd_pickup"]').click());
       await page.waitForFunction(()=>document.querySelector('[data-summary-total]')?.textContent.includes('21,56'));
       assert.equal(state.create,0);assert.equal(state.offline,0);assert.deepEqual(state.errors,[]);
       reports.push(name+' '+width+'px: hybrid coupon edit/remove/re-enable, loyalty toggle and exact checkout total');
     }finally{await context.close();}
   }
   for(const width of [390,1280])for(const mode of ['CANCELED','TIMEOUTED','FAILED','CREATED','PAYMENT_METHOD_CHOSEN','PAID','UNKNOWN']){
     const {context,page,state}=await fixture(browser,width,{status:mode});
     try{
       await openCheckout(page);await submit(page);await page.waitForURL('https://gateway.example.invalid/**');
       const other=await context.newPage();await other.goto(origin+'/kosik');
       assert.deepEqual(await other.evaluate(()=>JSON.parse(localStorage.getItem('tm_cart_v1'))),[],'Cart is consumed before the gateway return');
       await other.evaluate(extra=>window.ToneryMaximCart.saveCart([extra]),extra);
       await page.locator('#return').click();
       if(mode==='PAID')await page.locator('[data-title]').getByText('Ďakujeme. Objednávku máme.').waitFor();
       else if(mode==='UNKNOWN'){
         await page.locator('[data-title]').getByText('Stav platby sa nepodarilo overiť.').waitFor();
         assert.equal(await page.locator('.tm26-strip:visible,.tm26-facts:visible,.tm26-total:visible').count(),0);
         const returnHelp=page.locator('.tm26-verify-help');
         assert.ok(await returnHelp.locator('[data-ask-tomas]').isVisible(),'AI Tomáš first for help with unknown payment state');
         assert.ok(await returnHelp.locator('a[href="/kontakt"]').isVisible(),'Direct human support remains accessible');
         assert.equal(await returnHelp.locator('a').first().getAttribute('data-ask-tomas'),'');
       }
       else{
         await page.locator('[data-gopay-change]').click();
         const payment=width===390?'cod':'bank_prepaid';await page.locator('#order-payment-method').selectOption(payment);
         await page.locator('[data-order-payment-form] button').click();
         await page.waitForFunction(()=>document.querySelector('[data-title]')?.textContent==='Ďakujeme. Objednávku máme.');
         assert.equal(state.change,1);assert.equal(state.preview.payment,payment);
         assert.equal(money(await page.locator('[data-total]').textContent()),payment==='cod'?2510:2390);
         await page.reload();await page.locator('[data-title]').getByText('Ďakujeme. Objednávku máme.').waitFor();
       }
       assert.equal(state.create,1);assert.deepEqual(await other.evaluate(()=>JSON.parse(localStorage.getItem('tm_cart_v1')).map(({sku,qty,price,source})=>({sku,qty,price,source}))),[{sku:extra.sku,qty:1,price:12,source:''}]);
       assert.equal(await page.locator('[data-gopay-retry]').count(),0);
       assert.deepEqual(state.errors,[]);reports.push(`${name} ${width} ${mode}: one order, empty old cart, preserved new cart`);
     }finally{await context.close();}
   }
   {
     const {context,page,state}=await fixture(browser,390);
     try{
       await openCheckout(page);await submit(page);await page.waitForURL('https://gateway.example.invalid/**');
       await page.goBack();await page.waitForURL('**/platba-dokoncena?id=1001');
       await page.locator('[data-gopay-change]').waitFor();assert.equal(state.create,1);
       assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('tm_cart_v1'))),[]);
       reports.push(`${name}: browser Back returns to the saved order`);
     }catch(error){
       console.error('Back navigation fixture:',page.url(),await page.evaluate(()=>({cart:localStorage.getItem('tm_cart_v1'),receipt:localStorage.getItem('tm_submitted_gopay_v1'),errors:document.querySelector('[data-order-status]')?.textContent})),state.errors);
       throw error;
     }finally{await context.close();}
   }
   {
     const {context,page,state}=await fixture(browser,1280,{failCreate:true});
     try{await openCheckout(page);await submit(page);await page.getByText('Testovacia chyba pred prijatím objednávky.',{exact:true}).waitFor();
       assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('tm_cart_v1')).length),1);
       assert.equal(await page.evaluate(()=>localStorage.getItem('tm_submitted_gopay_v1')),null);assert.deepEqual(state.errors,[]);
       reports.push(`${name}: failed creation preserves the cart`);
     }finally{await context.close();}
   }
   {
     const {context,page,state}=await fixture(browser,390);
     try{
       await openCheckout(page);await submit(page);await page.waitForURL('https://gateway.example.invalid/**');
       const next=await context.newPage();await next.goto(origin+'/kosik');await next.evaluate(product=>window.ToneryMaximCart.saveCart([product]),product);
       await openCheckout(next);await submit(next);await next.waitForURL('https://gateway.example.invalid/**');
       assert.equal(state.create,2);assert.equal(await next.goto(origin+'/kosik').then(()=>next.evaluate(()=>JSON.parse(localStorage.getItem('tm_submitted_gopay_v1')).paymentId)),'1002');
       assert.equal(await next.evaluate(()=>JSON.parse(localStorage.getItem('tm_cart_v1')).length),0);
       reports.push(`${name}: a new identical purchase is independent of the previous unpaid order`);
     }finally{await context.close();}
   }
   for(const payment of ['gopay','cod','bank_prepaid']) {
     const {context,page,state}=await fixture(browser,390,{allowNewOfflineOrder:true});
     try{
       await openCheckout(page);
       await page.evaluate(product=>{
         const old='legacy-already-submitted';
         const cartSignature=JSON.stringify([{id:String(product.id),sku:product.sku,qty:product.qty,price:product.price,source:product.source}]);
         localStorage.setItem('tm_submitted_gopay_v1',JSON.stringify({requestId:old,paymentId:'old-payment',submittedAt:Date.now(),cartSignature}));
         localStorage.setItem('tm_checkout_intent_v2',JSON.stringify({requestId:old,cartSignature}));sessionStorage.setItem('tm_checkout_request_id',old);
         localStorage.setItem('cart',JSON.stringify([product]));
         window.ToneryMaximCart.clearCart();window.ToneryMaximCart.addToCart(product);
       },product);
       await openCheckout(page);
       await page.evaluate(payment=>document.querySelector(`[name="payment"][value="${payment}"]`).click(),payment);
       await submit(page);await page.waitForURL(payment==='gopay'?'https://gateway.example.invalid/**':'**/platba-dokoncena?order=**');
       assert.notEqual(state.last.requestId,'legacy-already-submitted');assert.equal(state.last.payment,payment);assert.equal(state.change,0);
       assert.equal(state.create+state.offline,1);assert.deepEqual(state.errors,[]);
       reports.push(`${name}: clearing/refilling an identical cart resets old order blockers for ${payment}`);
     }finally{await context.close();}
   }
   {
     const {context,page,state}=await fixture(browser,1280,{discount:true});
     try{
       await openCheckout(page);await page.locator('[data-summary-coupon-line]').waitFor({state:'visible'});
       await page.getByRole('button',{name:'Nepoužiť kupón',exact:true}).click();
       await page.locator('[data-summary-coupon-line]').waitFor({state:'hidden'});
       assert.equal(await page.evaluate(()=>localStorage.getItem('tm_coupon_disabled_v1')),'1');
       await page.reload();await page.getByRole('button',{name:'Použiť automatickú zľavu',exact:true}).waitFor();
       await page.goto(origin+'/kosik');await page.getByRole('button',{name:'Použiť automatickú zľavu',exact:true}).waitFor();
       await openCheckout(page);await submit(page);await page.waitForURL('https://gateway.example.invalid/**');
       assert.equal(state.last.coupon,null);assert.deepEqual(state.errors,[]);
       reports.push(`${name}: a customer can remove the automatic coupon through reload, cart and checkout`);
     }finally{await context.close();}
   }
   {
     const {context,page,state}=await fixture(browser,390,{discount:true,couponRace:true});
     try{
       await openCheckout(page);await submit(page);
       await page.locator('[data-order-status]').getByText('Kupón už nie je dostupný.',{exact:false}).waitFor();
       assert.equal(state.create,1);assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('tm_cart_v1')).length),1);
       await page.waitForFunction(()=>!document.querySelector('[data-submit-order]').disabled);
       await submit(page);await page.waitForURL('https://gateway.example.invalid/**');
       assert.equal(state.create,2);assert.equal(state.last.coupon,null);
       assert.equal(state.requests[0].requestId,state.requests[1].requestId,'Pre-creation coupon rejection can retry the same safe submission');
       assert.deepEqual(state.errors,[]);
       reports.push(`${name}: a coupon redeemed during checkout refreshes totals and allows a new confirmed submission`);
     }finally{await context.close();}
   }
   {
     let release;const gate=new Promise(resolve=>{release=resolve});const {context,page,state}=await fixture(browser,390,{benefitsGate:gate});
     try{
       await openCheckout(page);await page.evaluate(()=>{for(let n=0;n<100;n++)document.querySelector('[data-submit-order]').click()});
       assert.equal(state.create,0);release();await page.waitForURL('https://gateway.example.invalid/**');assert.equal(state.create,1);
       reports.push(`${name}: 100 clicks while personal discounts load create one order`);
     }finally{release();await context.close();}
   }
   {
     let release;const gate=new Promise(resolve=>{release=resolve});
     const {context,page,state}=await fixture(browser,1280,{empty:true,benefitsGate:gate,discount:true});
     try{
       await page.goto(origin+'/kosik');await page.waitForFunction(()=>window.ToneryMaximCart);
       await page.evaluate(product=>{window.ToneryMaximCart.addToCart({...product,qty:4});window.ToneryMaximCart.renderCartPage();window.ToneryMaximCart.showAddCartDrawer(product)},product);
       await page.locator('[data-add-cart-drawer]').waitFor({state:'visible'});
       await page.locator('[data-add-cart-summary]').getByText('60,00 € s DPH',{exact:true}).waitFor();
       assert.ok(state.benefits<=1);assert.equal(money(await page.locator('[data-cart-total]').textContent()),6000);
       await page.evaluate(()=>{window.__cartRow=document.querySelector('[data-cart-list] article')});
       release();await page.waitForFunction(()=>document.querySelector('[data-cart-total]')?.textContent.includes('57,00'));
       assert(await page.evaluate(()=>window.__cartRow===document.querySelector('[data-cart-list] article')),'Personal discounts must not rebuild product rows');
       await page.goto(origin+'/pokladna');await page.waitForFunction(()=>document.querySelector('[data-summary-total]')?.textContent.includes('57,00'));
       assert.equal(state.benefits,1,'Checkout reuses the verified benefits from cart');assert.deepEqual(state.errors,[]);
       reports.push(`${name}: immediate quantity price during slow benefits, stable rows and one lookup across checkout`);
     }finally{release();await context.close();}
   }
   {
     const {context,page,state}=await fixture(browser,1280,{exitArm:'offer'});
     try {
       await openCheckout(page);
       await page.waitForFunction(()=>document.querySelector('[data-summary-total]')?.textContent.includes('23,90'));
       await page.evaluate(()=>document.querySelector('[name="city"]').focus());
       assert.equal(await page.locator('[data-cart-exit] dialog[open]').count(),0);
       await page.locator('header').first().dispatchEvent('pointerout',{pointerType:'mouse',clientX:700,clientY:0});
       const panel=page.locator('[data-cart-exit] dialog[open]');
       await panel.getByText('2,00 €',{exact:true}).waitFor();
       await panel.getByRole('button',{name:'Uplatniť zľavu a pokračovať v objednávke'}).click();
       await page.waitForFunction(()=>document.querySelector('[data-summary-total]').textContent.includes('21,90'));
       assert.equal(await page.locator('#email').inputValue(),'test@example.invalid');
       await page.reload();await openCheckout(page);
       await page.waitForFunction(()=>document.querySelector('[data-summary-total]').textContent.includes('21,90'));
       await submit(page);await page.waitForURL('https://gateway.example.invalid/**');
       assert.equal(state.create,1);assert.equal(state.last.cartExit.accepted,true);
       assert.equal(state.last.cartExit.cents,200);assert.equal(state.last.exitDiscount,2);
       assert.deepEqual(state.errors,[]);reports.push(`${name} desktop: exit panel once, accepted price and preserved checkout`);
     }finally{await context.close();}
   }
   for (const arm of ['control','offer']) {
     const {context,page,state}=await fixture(browser,1280,{exitArm:arm});
     try {
       await context.route(origin+'/produkty',r=>r.fulfill({contentType:'text/html',body:'<p>Produkty</p>'}));
       await context.route(origin+'/',r=>r.fulfill({contentType:'text/html',body:'<p>Úvod</p>'}));
       await openCheckout(page);await page.waitForFunction(()=>document.querySelector('[data-summary-total]').textContent.includes('23,90'));
       // Checkout has a back link to the cart; the cart offers continued shopping.
       await page.locator('a[href="/kosik"]:visible').first().click();
       await page.waitForURL('**/kosik');
       await page.locator('.cart-toolbar .cart-a2-back[href="/produkty"]').click();
       await page.waitForURL('**/produkty');
       assert.equal(await page.evaluate(()=>Boolean(JSON.parse(localStorage.getItem('tm_cart_exit_v1'))?.seen)),false);
       await page.goto(origin+'/kosik');
       await page.waitForFunction(()=>document.querySelector('[data-cart-total]').textContent.includes('20,00'));
       await page.locator('.site-logo-link:visible').click();await page.waitForURL(origin+'/');
       assert.equal(await page.evaluate(()=>Boolean(JSON.parse(localStorage.getItem('tm_cart_exit_v1'))?.seen)),false);
       assert.deepEqual(state.errors,[]);reports.push(`${name}: ${arm}, internal shopping navigation never enrolls`);
     }finally{await context.close();}
   }
   for (const arm of ['control', 'offer']) {
     const {context, page, state} = await fixture(browser, 1280, {exitArm:arm});
     try {
       await openCheckout(page);
       await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('tm_cart_benefits_v1'))?.data?.cartExit);
       const panel = page.locator('[data-cart-exit] dialog[open]');
       const edge = (options = {}) => page.locator('header').first().dispatchEvent('pointerout', {
         pointerType:'mouse', clientX:900, clientY:0, relatedTarget:null, ...options,
       });
       const seen = () => page.evaluate(() => Boolean(JSON.parse(localStorage.getItem('tm_cart_exit_v1'))?.seen));
       await page.mouse.move(900, 200);
       await page.mouse.move(900, 6);
       await edge({clientX:1276, clientY:200});
       await edge({pointerType:'touch'});
       await edge({buttons:1});
       const form = page.locator('[data-checkout-form]');
       await form.evaluate(el => el.setAttribute('aria-busy', 'true'));
       await edge();
       await form.evaluate(el => el.removeAttribute('aria-busy'));
       assert.equal(await seen(), false, 'ordinary movement, touch and a busy checkout must not enroll');
       // Headless Chromium can move a real mouse out of the web viewport. WebKit's
       // automation interface varies by host, so also exercise its DOM boundary event.
       if (name === 'chromium') await page.mouse.move(900, -8);
       else await edge();
       assert.equal(await seen(), true);
       assert.equal(await panel.count(), arm === 'offer' ? 1 : 0);
       if (arm === 'offer') {
         await panel.getByRole('button', {name:'Zostať na stránke bez zľavy'}).click();
         await edge();
         assert.equal(await panel.count(), 0);
         assert.equal(new URL(page.url()).pathname, '/pokladna');
         assert.equal(await page.locator('[name="city"]').inputValue(), 'Test');
       }
       assert.deepEqual(state.errors, []);
       reports.push(name + ': desktop top-edge mouse exit, ' + arm + ', no duplicate or unintended navigation');
     } finally { await context.close(); }
   }
   for (const reenter of [true, false]) {
     let release;
     const benefitsGate = new Promise(resolve => { release = resolve; });
     const {context, page} = await fixture(browser, 1280, {exitArm:'offer', benefitsGate});
     try {
       await openCheckout(page);
       await page.waitForFunction(() => JSON.parse(localStorage.getItem('tm_cart_exit_v1'))?.id);
       const header = page.locator('header').first();
       await header.dispatchEvent('pointerout', {pointerType:'mouse', clientX:700, clientY:0});
       if (reenter) await header.dispatchEvent('pointerover', {pointerType:'mouse', clientX:700, clientY:10});
       release();
       await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('tm_cart_benefits_v1'))?.data?.cartExit);
       const panel = page.locator('[data-cart-exit] dialog[open]');
       if (!reenter) await panel.waitFor();
       assert.equal(await panel.count(), reenter ? 0 : 1);
       assert.equal(await page.evaluate(() => Boolean(JSON.parse(localStorage.getItem('tm_cart_exit_v1'))?.seen)), !reenter);
       reports.push(name + ': pending mouse exit ' + (reenter ? 'canceled on re-entry' : 'shown after prices arrive'));
     } finally { release(); await context.close(); }
   }
   for (const direction of ['left', 'right']) {
     const {context, page} = await fixture(browser, 1280, {exitArm:'offer'});
     try {
       await openCheckout(page);
       await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('tm_cart_benefits_v1'))?.data?.cartExit);
       const header = page.locator('header').first();
       const from = direction === 'left' ? 100 : 1180;
       const outside = direction === 'left' ? -5 : 1285;
       const move = async () => {
         await page.mouse.move(from, 230);
         if (name === 'chromium') await page.mouse.move(outside, 230, {steps:3});
         else await header.dispatchEvent('pointerout', {pointerType:'mouse',clientX:outside,clientY:230});
       };
       await move();
       await page.mouse.move(640, 200);
       await header.dispatchEvent('pointerover', {pointerType:'mouse',clientX:640,clientY:200});
       await page.waitForTimeout(300);
       const panel = page.locator('[data-cart-exit] dialog[open]');
       assert.equal(await panel.count(), 0, 'briefly crossing the edge must not show an offer');
       await move();
       await panel.waitFor();
       await page.keyboard.press('Escape');
       assert.equal(await panel.count(), 0);
       assert.equal(new URL(page.url()).pathname, '/pokladna');
       reports.push(name + ': deliberate ' + direction + ' exit, transient movement ignored');
     } finally { await context.close(); }
   }
   {
     const {context,page}=await fixture(browser,390,{exitArm:'offer',hasTouch:true});
     try {
       await openCheckout(page);
       await page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('tm_cart_benefits_v1'))?.data?.cartExit);
       await page.goto(origin+'/kosik');
       await page.evaluate(()=>{
         const key='tm_cart_exit_v1', state=JSON.parse(localStorage.getItem(key));
         localStorage.setItem(key,JSON.stringify({...state,awayAt:Date.now()-1900000}));
         window.dispatchEvent(new PageTransitionEvent('pageshow'));
         window.scrollTo(0,350); window.scrollTo(0,0);
       });
       await page.locator('header').first().dispatchEvent('pointerout',{pointerType:'touch',clientX:180,clientY:0});
       assert.equal(await page.locator('[data-cart-exit] dialog[open], [data-cart-exit] .exit-return:visible').count(),0);
       await context.route(origin+'/',r=>r.fulfill({contentType:'text/html',body:'<p>Úvod</p>'}));
       await page.locator('.tm-global-mobile-logo').tap();
       await page.waitForURL(origin+'/');
       assert.equal(await page.evaluate(()=>Boolean(JSON.parse(localStorage.getItem('tm_cart_exit_v1'))?.seen)),false);
       reports.push(name + ': mobile touch, scroll, return and logo never enroll');
     } finally { await context.close(); }
   }
  }finally{await browser.close();}
 }
 console.log(JSON.stringify({ok:true,checks:reports.length,reports,realOrders:0,realPayments:0,emails:0}));
}finally{globalThis.fetch=savedFetch;server.closeAllConnections();await new Promise(r=>server.close(r));}



