import assert from 'node:assert/strict';
const {chromium,webkit}=await import(process.env.TM_PLAYWRIGHT_MODULE||'playwright');
const origin='https://www.tonerymaxim.sk';
const cents=s=>Math.round(Number(String(s).match(/[-\d\s\u00a0]+,\d{2}/)?.[0].replace(/[\s\u00a0]/g,'').replace(',','.'))*100);
const products=[
 {sku:'15048',query:'TN-2421',name:'Pridať do košíka Brother TN-2421 čierny kompatibilný toner'},
 {sku:'13276',query:'W1420A',name:'Pridať do košíka HP W1420A (142A) čierny kompatibilný toner nefunguje v HP+'}
];
for(const [engine,btype,width,height] of [['chromium',chromium,390,844],['chromium',chromium,1440,900],['webkit',webkit,390,844]]){
 const browser=await btype.launch(engine==='chromium'?{args:['--no-sandbox']}:{});const context=await browser.newContext({viewport:{width,height},hasTouch:width<768,deviceScaleFactor:1,serviceWorkers:'block'});const page=await context.newPage();page.setDefaultTimeout(20000);
 let blocked=0;const actualErrors=[],pageErrors=[];
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url()),p=u.pathname;
  if(u.origin===origin&&/(?:^|\/)(?:create-order|order-create|gopay-create|gopay-change-payment|gopay-notify|newsletter-subscribe|order-email|send-email)(?:\/|$)/i.test(p)){blocked++;return route.abort('blockedbyclient')}
  try{await route.continue()}catch(e){if(!/already handled|interception|Target.*closed|canceled|aborted/i.test(String(e)))throw e}
 });
 page.on('pageerror',e=>pageErrors.push(e.message));page.on('response',r=>{if(r.url().startsWith(origin+'/api/')&&r.status()>=500)actualErrors.push([new URL(r.url()).pathname,r.status()])});
 try{
  for(const p of products){
    await page.goto(origin+'/produkty?s='+encodeURIComponent(p.query),{waitUntil:'domcontentloaded'});
    const reject=page.locator('#tm-cookie-reject');if(await reject.isVisible())await reject.click();
    await page.getByRole('button',{name:p.name,exact:true}).click();
    await page.locator('[data-add-cart-drawer]:not([hidden])').waitFor({state:'visible'});
  }
  const start=Date.now();
  await page.locator('[data-add-cart-drawer]:not([hidden]) a[href="/kosik"]').click();await page.waitForURL('**/kosik');
  await page.locator('.cart-a2-price-ready').waitFor({state:'visible'});
  const row=sku=>page.locator('[data-cart-list] article[data-sku="'+sku+'"]');
  for(const p of products)await row(p.sku).waitFor({state:'visible'});
  const readyMs=Date.now()-start;
  if(process.env.TM_EXPECT_TWO_TIERS==='0'){
    const bulkCount=await page.locator('[data-cart-list] .order-bulk').count();
    assert.equal(bulkCount,1);
    assert.equal(await page.locator('[data-cart-list] [data-cart-action="two"]').count(),0);
    assert.equal(blocked,0);assert.deepEqual(pageErrors,[]);assert.deepEqual(actualErrors,[]);
    console.log(JSON.stringify({engine,width,readyMs,bulkCount,offers10Percent:0,status:'BASELINE_PASS'}));
    continue;
  }
  const offers=page.locator('[data-cart-list] .order-bulk-tiers');
  assert.equal(await offers.count(),2);
  const initial=[];
  const tier=(item,count)=>item.locator('[data-bulk-tier="'+count+'"]');
  for(const p of products){
   const item=row(p.sku);await item.locator('.order-bulk-tiers').waitFor({state:'visible'});
   const price=cents(await item.locator('.cart-a2-unit').textContent());initial.push(price);
   for(const [target,discount] of [[2,.10],[4,.25]]){
     const t=tier(item,target);assert.equal(cents(await t.locator('.cart-bplus-unit-price').textContent()),Math.round((price*target-Math.round(price*target*discount))/target));
     assert.match(await t.locator('button').textContent(),new RegExp('Pridať '+(target-1)+' ks'));
   }
  }
  const second=row(products[1].sku),first=row(products[0].sku);
  await second.locator('[data-cart-action="two"]').click();
  await page.waitForFunction(sku=>document.querySelector('[data-cart-list] article[data-sku="'+sku+'"] [data-cart-action="input"]')?.value==='2',products[1].sku);
  assert.equal(await first.locator('[data-cart-action="input"]').inputValue(),'1');
  assert.equal(cents(await second.locator('.cart-item-total strong').textContent()),initial[1]*2-Math.round(initial[1]*2*.10));
  assert.ok(await tier(second,2).evaluate(el=>el.classList.contains('is-active')));
  for(const [changed,unchanged] of [[1,0],[0,1]]){
   const item=row(products[changed].sku);await item.locator('[data-cart-action="four"]').click();
   await page.waitForFunction(sku=>document.querySelector('[data-cart-list] article[data-sku="'+sku+'"] [data-cart-action="input"]')?.value==='4',products[changed].sku);
   assert.equal(await row(products[unchanged].sku).locator('[data-cart-action="input"]').inputValue(),changed===1?'1':'4');
   assert.equal(cents(await item.locator('.cart-item-total strong').textContent()),Math.round(initial[changed]*4*.75));
   assert.ok(await tier(item,4).evaluate(el=>el.classList.contains('is-active')));
   assert.equal(await item.locator('.order-bulk-tiers button').count(),0);
   assert.equal(await offers.count(),2);
  }
  await page.waitForFunction(()=>document.querySelector('.cart-a2-price-ready') && document.querySelector('[data-cart-a2-progress-title]')?.textContent.includes('Dopravu máte zdarma'));
  await page.locator(width<768?'[data-cart-mobile-sticky] .cart-mobile-sticky-checkout':'[data-cart-summary] .checkout-button').click();await page.waitForURL('**/pokladna');await page.waitForFunction(()=>window.__TM_CHECKOUT_INIT__);
  assert.equal(await page.locator('input[name="shipping"]').count(),5);assert.equal(await page.locator('input[name="payment"]').count(),4);
  assert.equal(blocked,0);assert.deepEqual(pageErrors,[]);assert.deepEqual(actualErrors,[]);
  console.log(JSON.stringify({engine,width,readyMs,initial,offersBefore:4,offersAfter:4,active25Percent:2,independent:true,freeShipping:true,realOrders:0,realPayments:0,status:'PASS'}));
 }finally{await context.close();await browser.close()}
}
