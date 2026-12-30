import assert from 'node:assert/strict';
const {chromium,webkit}=await import(process.env.TM_PLAYWRIGHT_MODULE||'playwright');
const origin='https://www.tonerymaxim.sk';
const sku='15048';
const result=[],failures=[];
const cents=s=>Math.round(Number(String(s).match(/[-\d\s\u00a0]+,\d{2}/)?.[0].replace(/[\s\u00a0]/g,'').replace(',','.'))*100);
const eqMoney=async (locator,amount)=>assert.equal(cents(await locator.textContent()),amount);
async function untilMoney(page,selector,amount){await page.waitForFunction(({selector,amount})=>{const s=document.querySelector(selector)?.textContent||'';const m=s.match(/[-\d\s\u00a0]+,\d{2}/);return !!m&&Math.round(Number(m[0].replace(/[\s\u00a0]/g,'').replace(',','.'))*100)===amount},{selector,amount},{timeout:20000})}
for(const [engine,btype,width,height] of [['chromium',chromium,390,844],['chromium',chromium,1440,900],['webkit',webkit,390,844]]){
 const browser=await btype.launch(engine==='chromium'?{args:['--no-sandbox']}:{});
 const context=await browser.newContext({viewport:{width,height},hasTouch:width<768,deviceScaleFactor:1,serviceWorkers:'block'});
 const page=await context.newPage();page.setDefaultTimeout(20000);
 let blocked=0;const apiErrors=[],pageErrors=[];
 // Safety: all final order/payment/email requests are denied, even if a test accidentally tries one.
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url()),p=u.pathname;
  if(u.origin===origin&&/(?:^|\/)(?:create-order|order-create|gopay-create|gopay-change-payment|gopay-notify|newsletter-subscribe|order-email|send-email)(?:\/|$)/i.test(p)){blocked++;return route.abort('blockedbyclient')}
  return route.continue();
 });
 page.on('pageerror',e=>pageErrors.push(e.message));
 page.on('response',r=>{if(r.url().startsWith(origin+'/api/')&&r.status()>=500)apiErrors.push([new URL(r.url()).pathname,r.status()])});
 const mobile=width<768,goodsSelector=mobile?'[data-cart-a2-mobile-goods]':'[data-cart-total]';
 const cartReady=async()=>{await page.locator('.cart-variant-b').waitFor({state:'visible'});await page.locator('.cart-a2-price-ready').waitFor({state:'visible'});await page.locator('[data-cart-a2-progress-current]').waitFor({state:'visible'})};
 try{
  const listingMetrics=[];
  for(const path of ['/produkty?s=W1106','/produkty?s=CRG-067','/tlaciarne/hp/hp-laser-107a']){
    const t=Date.now();
    const response=await page.goto(origin+path,{waitUntil:'domcontentloaded'});
    assert.equal(response.status(),200,path);
    const reject=page.locator('#tm-cookie-reject');
    if(await reject.isVisible())await reject.click();
    await page.locator('.tm-list-controls').waitFor({state:'visible'});
    await page.waitForFunction(()=>{const row=document.querySelector('.catalog-list .tm-variant-c-recommended');const badge=row?.querySelector('.tm-variant-c-badge');return !!badge&&badge.textContent.includes('ODPORÚČAME')&&getComputedStyle(badge).backgroundColor==='rgb(255, 211, 78)'});
    const rows=page.locator('.catalog-list .tm-variant-c-layout');
    const first=rows.first(), name=await first.locator('.tm-row-main h2 a').first().innerText();
    const firstPrice=cents(await first.locator('.tm-row-buy > strong').textContent());
    const net=cents(await first.locator('.tm-net-price').textContent());
    assert.equal(net,Math.round(firstPrice*100/123),'price without VAT matches gross');
    assert.ok(await first.locator('.tm-catalog-eta').isVisible(),'delivery estimate visible');
    assert.match(await first.locator('.tm-catalog-eta').innerText(),/Predpoklad doručenia/);
    const bounds=await first.evaluate(row=>{const box=s=>{const e=row.querySelector(s),r=e?.getBoundingClientRect();return r&&{x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom}};return {row:box('.tm-row-main h2'),reason:box('.tm-variant-c-reason'),cta:box('.tm-row-buy button'),net:box('.tm-net-price'),eta:box('.tm-catalog-eta'),overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};});
    assert.ok(bounds.overflow<=1,'no page overflow');
    assert.ok(bounds.cta.w>=44&&bounds.cta.h>=44,'accessible buy target');
    assert.ok(bounds.reason.y>=bounds.row.bottom-1,'recommendation must not overlap product title');
    assert.ok(bounds.net.w>0&&bounds.eta.w>0);
    if(path.includes('W1106')){assert.match(name,/W1106XXL/);assert.match(await first.locator('.tm-cost-per-page').innerText(),/centa za stranu/);}
    if(path.includes('CRG-067')){assert.match(name,/CRG-067H CMYK/);const second=rows.nth(1);assert.match(await second.locator('.tm-row-main h2 a').first().innerText(),/CRG-067 CMYK/);}
    assert.ok(await page.locator('.tm-list-types').isVisible());
    assert.equal(await page.locator('.tm-list-type').count(),4);
    listingMetrics.push({path,name,firstPrice,net,elapsedMs:Date.now()-t,overflow:bounds.overflow,eta:await first.locator('.tm-catalog-eta').innerText()});
  }
  console.log(JSON.stringify({step:'Gold live listing tests',engine,width,listingMetrics}));
  let started=Date.now();
  await page.goto(origin+'/produkty?s=TN-2421',{waitUntil:'domcontentloaded'});
  const reject=page.locator('#tm-cookie-reject');
  if(await reject.isVisible())await reject.click();
  const add=page.getByRole("button",{name:"Pridať do košíka Brother TN-2421 čierny kompatibilný toner",exact:true});
  await add.waitFor({state:'visible'});
  await add.click();console.log(JSON.stringify({step:"listing add clicked",engine,width}));
  const drawer=page.locator('[data-add-cart-drawer]:not([hidden])');
  await drawer.waitFor({state:'visible'});
  await drawer.locator('a[href="/kosik"]').click();
  await page.waitForURL('**/kosik');await cartReady();console.log(JSON.stringify({step:"cart ready",engine,width}));
  const listingToCartMs=Date.now()-started;
  const item=page.locator(`[data-cart-list] article[data-sku="${sku}"]`).first();
  await item.waitFor({state:'visible'});
  const itemTotal=item.locator('.cart-item-total strong');
  const unit=item.locator('.cart-a2-unit');
  const initial=cents(await unit.textContent());
  assert.ok(Number.isInteger(initial)&&initial>0);
  await eqMoney(itemTotal,initial);
  const geometry=await page.evaluate(()=>{
   const box=s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom,r:r.right}};
   return {toolbar:box('.cart-toolbar'),h1:box('.cart-toolbar h1'),shipping:box('.cart-a2-fulfilment'),quantity:box('.qty-control'),unit:box('.cart-a2-unit'),price:box('.cart-item-total'),help:box('.cart-b-help-grid'),overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,summary:box('.cart-summary')};
  });
  assert.ok(geometry.h1.w<=1&&geometry.h1.h<=1,'H1 is visible');
  assert.ok(geometry.shipping.y-geometry.toolbar.b>=-1&&geometry.shipping.y-geometry.toolbar.b<=20,'Cart top spacing too large');
  assert.ok(geometry.overflow<=2,'Page overflows');
  assert.ok(geometry.quantity.r<=geometry.price.x+2,'Quantity overlaps price');
  if(mobile){assert.ok(geometry.quantity.w>=111&&geometry.quantity.h>=44);assert.ok(Math.abs((geometry.quantity.x+geometry.quantity.w/2)-(geometry.unit.x+geometry.unit.w/2))<=3)}
  else{assert.ok(Math.abs(geometry.shipping.y-geometry.summary.y)<=3)}
  const help=page.locator('.cart-b-help-grid');
  for(const s of ['[data-ask-tomas]','a[href^="mailto:"]','a[href^="tel:"]','a[href*="heureka.sk"]','a[href="/reklamacia-online"]'])assert.ok(await help.locator(s).isVisible());
  if(await page.locator('[data-arrival]').textContent().then(s=>s.startsWith('Odhad doručenia ')))assert.ok(await page.locator('.cart-b-arrival-date').isVisible());
  const summary=page.locator(mobile?'[data-cart-a2-mobile-summary]':'[data-cart-summary]');
  // Exercise expanding the coupon, but never consume a real coupon.
  const coupon=summary.locator('[data-coupon-toggle]').first();
  if(await coupon.isVisible()){await coupon.click();await summary.locator('[data-coupon-input]').waitFor({state:'visible'});await coupon.click()}
  const choose=async (name,code)=>{const radio=page.locator(`input[name="${name}"][value="${code}"]`);await page.locator(`label:has(input[name="${name}"][value="${code}"])`).click();assert.ok(await radio.isChecked())};
  const pay=(code)=>choose('payment',code);
  const ship=(code)=>choose('shipping',code);
  const reachDelivery=async()=>{
    if(mobile&&await page.locator('[data-checkout-next="delivery"]').isVisible()){
      await page.locator('#email').fill('cart-smoke@example.invalid');
      await page.locator('#phone').fill('000000000');
      await page.locator('[data-checkout-next="delivery"]').click();
    }
    await page.locator('label:has(input[name="shipping"][value="dpd_courier"])').waitFor({state:'visible'});
    console.log(JSON.stringify({step:'delivery available',engine,width}));
  };
  const checkout=page.locator(mobile?'[data-cart-mobile-sticky] .cart-mobile-sticky-checkout':'[data-cart-summary] .checkout-button');
  const initialGoods=cents(await page.locator(goodsSelector).textContent());assert.ok(initialGoods>0);
  await eqMoney(summary.locator('[data-cart-a2-estimate]'),initialGoods+(initialGoods>=2900?0:290));
  await checkout.click();await page.waitForURL('**/pokladna');console.log(JSON.stringify({step:"checkout reached",engine,width}));await page.waitForFunction(()=>window.__TM_CHECKOUT_INIT__);await reachDelivery();
  await ship('dpd_courier');await pay('gopay');await untilMoney(page,'[data-summary-total]',initialGoods+(initialGoods>=2900?0:390));
  await ship('dpd_pickup');await pay('cod');await untilMoney(page,'[data-summary-total]',initialGoods+(initialGoods>=2900?0:290)+120);
  await pay('gopay');await untilMoney(page,'[data-summary-total]',initialGoods+(initialGoods>=2900?0:290));
  if(mobile){await page.goBack({waitUntil:'domcontentloaded'})}else{await page.locator('a[href="/kosik"]').filter({hasText:'1. Košík'}).click()}await page.waitForURL('**/kosik');await cartReady();console.log(JSON.stringify({step:"cart ready",engine,width}));
  assert.equal(await item.locator('[data-cart-action="input"]').inputValue(),'1');
  await item.locator('[data-cart-action="plus"]').click();
  await untilMoney(page,`[data-cart-list] article[data-sku="${sku}"] .cart-item-total strong`,Math.round(initial*2*.9));
  await item.locator('[data-cart-action="four"]').click();
  const four=Math.round(initial*4*.75);
  await untilMoney(page,`[data-cart-list] article[data-sku="${sku}"] .cart-item-total strong`,four);
  assert.equal(await item.locator('[data-cart-action="input"]').inputValue(),'4');
  assert.equal(cents(await unit.textContent()),Math.round(four/4));
  await cartReady();
  const goods=cents(await page.locator(goodsSelector).textContent());assert.ok(goods>0);
  started=Date.now();await checkout.click();await page.waitForURL('**/pokladna');console.log(JSON.stringify({step:"checkout reached",engine,width}));await page.waitForFunction(()=>window.__TM_CHECKOUT_INIT__);await reachDelivery();
  await page.waitForFunction(()=>document.querySelectorAll('input[name="shipping"]').length===5&&document.querySelectorAll('input[name="payment"]').length===4);
  const transferMs=Date.now()-started;
  assert.equal(await page.locator('input[name="shipping"]').count(),5);
  assert.equal(await page.locator('input[name="payment"]').count(),4);
  const expectedShipping=goods>=2900?0:290;
  for(const delivery of ['dpd_pickup','dpd_box','gls_pickup','dpd_courier','gls_courier']){
    await ship(delivery);await pay('gopay');
    await untilMoney(page,'[data-summary-total]',goods+(goods>=2900?0:delivery.endsWith('courier')?390:290));
  }
  await ship('dpd_pickup');await pay('cod');await untilMoney(page,'[data-summary-total]',goods+expectedShipping+120);
  await pay('gopay');await untilMoney(page,'[data-summary-total]',goods+expectedShipping);
  await pay('bank_prepaid');await untilMoney(page,'[data-summary-total]',goods+expectedShipping);
  if(mobile){
    await ship('dpd_courier');
    await page.locator('[data-checkout-next="billing"]').click();
    for(const [name,value] of [['zip','97401'],['city','Banská Bystrica'],['address','Testovacia 0'],['first_name','Test'],['last_name','Objednavka']]){
      await page.locator(`[name="${name}"]`).fill(value);
    }
    await page.locator('[data-checkout-next="summary"]').click();
    await page.locator('[data-mobile-submit-order]').waitFor({state:'visible'});
  }else{
    assert.ok(await page.locator('[data-submit-order]').isVisible());
  }
  console.log(JSON.stringify({step:'final review available (never submitted)',engine,width}));
  // Return without placing an order; make the logged-out cart empty again.
  if(mobile){await page.goBack({waitUntil:'domcontentloaded'})}else{await page.locator('a[href="/kosik"]').filter({hasText:'1. Košík'}).click()}await page.waitForURL('**/kosik');await cartReady();console.log(JSON.stringify({step:"cart ready",engine,width}));
  const sameItem=page.locator(`[data-cart-list] article[data-sku="${sku}"]`).first();assert.equal(await sameItem.locator('[data-cart-action="input"]').inputValue(),'4');
  await sameItem.locator('[data-cart-action="remove"]').click();await page.locator('[data-cart-empty]:not([hidden])').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-cart-list] article').count(),0);
  assert.equal(blocked,0,'Unexpected finalization request (blocked before network)');
  assert.deepEqual(apiErrors,[],'Live API errors');
  assert.deepEqual(pageErrors,[],'Live page errors');
  result.push({engine,width,height,listingToCartMs,transferMs,topGap:Math.round(geometry.shipping.y-geometry.toolbar.b),quantityWidth:Math.round(geometry.quantity.w),unitCents:initial,fourCents:four,goodsCents:goods,deliveryMethods:5,paymentMethods:4,pageErrors,realOrders:0,realPayments:0,status:'PASS'});
  console.log(JSON.stringify(result.at(-1)));
 }catch(error){console.log(JSON.stringify({engine,width,url:page.url(),title:await page.title(),body:(await page.locator("body").innerText().catch(()=>"")).slice(0,2000),apiErrors,pageErrors}));failures.push({engine,width,error:String(error)});console.error(String(error))}finally{await context.close();await browser.close()}
}
console.log(JSON.stringify({scenarios:result.length,realOrders:0,realPayments:0,realEmails:0,results:result}));

assert.deepEqual(failures,[], "One or more live scenarios failed");
