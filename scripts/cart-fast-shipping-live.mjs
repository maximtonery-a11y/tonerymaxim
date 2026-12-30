import assert from 'node:assert/strict';
const {chromium,webkit}=await import(process.env.TM_PLAYWRIGHT_MODULE||'playwright');
const origin='https://www.tonerymaxim.sk';
const fast=process.env.TM_EXPECT_FAST==='1';
const cents=s=>Math.round(Number(String(s).match(/[-\d\s\u00a0]+,\d{2}/)?.[0].replace(/[\s\u00a0]/g,'').replace(',','.'))*100);
const reports=[];
for(const [engine,btype,width,height] of [['chromium',chromium,390,844],['chromium',chromium,1440,900],['webkit',webkit,390,844]]){
 const browser=await btype.launch(engine==='chromium'?{args:['--no-sandbox']}:{});
 const context=await browser.newContext({viewport:{width,height},hasTouch:width<768,deviceScaleFactor:1,serviceWorkers:'block'});
 const page=await context.newPage();page.setDefaultTimeout(20000);
 let release;const gate=new Promise(r=>release=r);let heldCount=0;let blocked=0;const actualErrors=[],pageErrors=[];
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url()),p=u.pathname;
  if(u.origin===origin&&/(?:^|\/)(?:create-order|order-create|gopay-create|gopay-change-payment|gopay-notify|newsletter-subscribe|order-email|send-email)(?:\/|$)/i.test(p)){blocked++;return route.abort('blockedbyclient')}
  if(u.origin===origin&&p==='/api/cart-benefits'){heldCount++;await gate}
  try{await route.continue()}catch(e){if(!/already handled|interception|Target.*closed|canceled|aborted/i.test(String(e)))throw e}
 });
 page.on('pageerror',e=>pageErrors.push(e.message));
 page.on('response',r=>{if(r.url().startsWith(origin+'/api/')&&r.status()>=500)actualErrors.push([new URL(r.url()).pathname,r.status()])});
 try{
  await page.goto(origin+'/produkty?s=TN-2421',{waitUntil:'domcontentloaded'});
  const reject=page.locator('#tm-cookie-reject');
  if(await reject.isVisible())await reject.click();
  const add=page.getByRole('button',{name:'Pridať do košíka Brother TN-2421 čierny kompatibilný toner',exact:true});await add.click();
  const drawer=page.locator('[data-add-cart-drawer]:not([hidden])');
  await drawer.waitFor({state:'visible'});
  const start=Date.now();
  await drawer.locator('a[href="/kosik"]').click();await page.waitForURL('**/kosik');
  const item=page.locator('[data-cart-list] article[data-sku="15048"]');await item.waitFor({state:'visible'});
  const rowMs=Date.now()-start;
  const block=page.locator('[data-cart-a2-progress]');
  const title=block.locator('[data-cart-a2-progress-title]');
  assert.equal(await block.isVisible(),fast,'Shipping progress before API release');
  assert.equal(await page.locator('.cart-a2-price-ready').count(),0,'API must still be held');
  const firstMs=fast?Date.now()-start:null;
  if(fast){assert.match(await title.textContent(),/cca|Odhad/);assert.ok(await block.evaluate(el=>el.classList.contains('cart-bplus-progress-provisional')));assert.ok(!(await block.evaluate(el=>el.classList.contains('cart-bplus-free-earned'))));}
  const initial=cents(await item.locator('.cart-a2-unit').textContent());
  if(fast)assert.equal(cents(await title.textContent()),2900-initial);
  await page.waitForTimeout(3000);
  assert.equal(await block.isVisible(),fast);
  release();await page.locator('.cart-a2-price-ready').waitFor({state:'visible'});await block.waitFor({state:'visible'});
  const finalMs=Date.now()-start;assert.equal(cents(await title.textContent()),2900-initial);
  assert.ok(!(await block.evaluate(el=>el.classList.contains('cart-bplus-progress-provisional'))));
  assert.ok(heldCount>=1,'Real cart-benefits transport was delayed');
  await item.locator('[data-cart-action="four"]').click();
  await page.waitForFunction(()=>document.querySelector('[data-cart-a2-progress-title]')?.textContent.includes('Dopravu máte zdarma'));
  assert.equal(cents(await item.locator('.cart-item-total strong').textContent()),Math.round(initial*4*.75));
  const checkout=page.locator(width<768?'[data-cart-mobile-sticky] .cart-mobile-sticky-checkout':'[data-cart-summary] .checkout-button');
  await checkout.click();await page.waitForURL('**/pokladna');await page.waitForFunction(()=>window.__TM_CHECKOUT_INIT__);
  assert.equal(await page.locator('input[name="shipping"]').count(),5);
  assert.equal(await page.locator('input[name="payment"]').count(),4);
  assert.equal(blocked,0);assert.deepEqual(pageErrors,[]);assert.deepEqual(actualErrors,[]);
  const report={engine,width,rowMs,firstMs,finalMs,heldCount,initial,freeAtFour:true,realOrders:0,realPayments:0,status:'PASS'};
  reports.push(report);console.log(JSON.stringify(report));
 }finally{release();await context.close();await browser.close()}
}
console.log(JSON.stringify({scenarios:reports.length,fast,reports,realOrders:0,realPayments:0,realEmails:0}));
