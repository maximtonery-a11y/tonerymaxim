// Run against a test catalogue and built app, never against production.
// TM_ADVICE_SMOKE_BASE=http://127.0.0.1:PORT (isolated server with catalogue).
import assert from 'node:assert/strict';
import { adviceArticles } from '../src/data/advice.ts';
import { adviceBrand } from '../src/lib/advice-context.ts';
import { HP_TONER_HELP_PATH } from '../src/lib/hp-toner-help.ts';
const origin = process.env.TM_ADVICE_SMOKE_BASE;
assert.match(origin || '', /^http:\/\/127\.0\.0\.1:\d+$/);
const canon = '/produkt/canon-crg-075-yellow-6362c002-kompatibilny-toner';
const paths = [...new Set(['/poradna','/poradna/kategoria/podla-znacky','/poradna/kategoria/typy-naplni',...adviceArticles.flatMap(a=>['/poradna/'+a.slug,...[...a.links,...a.sections.flatMap(s=>s.links||[])].map(l=>l.href).filter(p=>p.startsWith('/'))])])];
const checks = await Promise.all(paths.map(async path=>{
  const r = await fetch(origin+path,{redirect:'follow'});
  return {path,status:r.status};
}));
const bad=checks.filter(c=>c.status!==200);
console.log(JSON.stringify({articles:adviceArticles.length,internalLinks:checks.length,bad},null,2));
assert.deepEqual(bad,[]);
const engines=await import(process.env.TM_PLAYWRIGHT_MODULE||'playwright');
for(const engine of (process.env.TM_ADVICE_ENGINES||'chromium,firefox,webkit').split(',')) {
 for(const width of [390,1366]) {
  const browser=await engines[engine].launch({headless:true});
  try {
   const context=await browser.newContext({viewport:{width,height:900},hasTouch:width===390,serviceWorkers:'block'});
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin) return route.abort();
    if(/\/api\/(?:order-create|gopay-create|gopay-change-payment|review-bridge|.*newsletter)/.test(url.pathname))return route.abort();
    return route.continue();
   });
   const page=await context.newPage();
   const go=async path=>assert.equal((await page.goto(origin+path,{waitUntil:'domcontentloaded'})).status(),200,path);
   try {
    let start=performance.now();await go(canon);
    const reject=page.locator('#tm-cookie-reject');
    if(await reject.isVisible())await reject.click();
    await page.locator('[data-add-main]').waitFor({state:'attached',timeout:15000});
    const usableMs=Math.round(performance.now()-start);
    assert.equal(await page.locator('a[href="'+HP_TONER_HELP_PATH+'"]').count(),0);
    assert.doesNotMatch(await page.locator('#maxim-guarantee-dialog').textContent(),/HP\+/);
    const trigger=page.locator('[data-maxim-guarantee-open="compatibility"]').filter({visible:true}).first();
    await trigger.click();
    assert.equal(await page.locator('#maxim-guarantee-dialog').isVisible(),true);
    await page.locator('[data-maxim-guarantee-close]').click();
    const add=page.locator(width===390?'[data-mobile-sticky-add]':'[data-add-main]').first();
    await add.click();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('tm_cart_v1')||'[]').length>0);
    await go('/kosik');
    assert.equal(await page.locator('a[href="'+HP_TONER_HELP_PATH+'"]').count(),0);
    await page.locator('[data-cart-list]').getByText(/Canon CRG-075/).first().waitFor({state:'visible',timeout:15000});
    await go('/pokladna');
    await page.locator('[data-checkout-form]').waitFor({state:'visible',timeout:15000});
    assert.equal(await page.locator('a[href="'+HP_TONER_HELP_PATH+'"]').count(),0);
    const cartFacts=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('tm_cart_v1')||'[]').map(({id,sku,qty,price})=>({id,sku,qty,price})));
    const before=await cartFacts();
    await go(HP_TONER_HELP_PATH);
    assert.match(await page.locator('[data-advice-scope]').innerText(),/Len pre tlačiarne HP.*Canon/);
    assert.match(await page.locator('.advice-answer').innerText(),/vhodné kompatibilné tonery/);
    const notes=page.locator('.advice-note');
    assert.equal(await notes.count(),4);
    const noteAppearance=await notes.evaluateAll(nodes=>nodes.map(n=>({label:n.querySelector('strong').textContent,background:getComputedStyle(n).backgroundColor,withinViewport:n.getBoundingClientRect().right<=innerWidth})));
    assert.ok(noteAppearance.every(n=>n.background==='rgb(241, 247, 252)' && n.withinViewport && n.label!=='Dôležité:'));
    assert.match(await notes.nth(1).innerText(),/Správny výber tonera.*AI Tomáš/s);
    assert.match(await notes.nth(2).innerText(),/Tip k aktualizáciám.*bezpečnostné opravy.*aktualizáciu nechajte dokončiť/s);

    assert.deepEqual(await cartFacts(),before);
    for (const link of await page.locator('.advice-related .advice-card').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href')))) {
      const brand=adviceBrand(link.split('/').pop());
      assert.ok(!brand||brand==='HP',link);
    }
    await go('/poradna/canon-kompatibilne-tonery-vyber');
    assert.match(await page.locator('[data-advice-scope]').innerText(),/Canon/);
    assert.equal(await page.locator('a[href="'+HP_TONER_HELP_PATH+'"]').count(),0);
    assert.match(await page.locator('.advice-answer').innerText(),/MAXIM Garanciu/);
    assert.deepEqual(await cartFacts(),before);
    await go('/poradna');
    assert.ok(await page.getByRole('heading',{name:'Vyberáte náplň?'}).isVisible());
    assert.ok(await page.getByRole('heading',{name:'Potrebujete vyriešiť problém s tlačiarňou?'}).isVisible());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
    await go('/poradna/ako-bezpecne-vymenit-toner');
    const warning=page.locator('.advice-note--warning');
    assert.match(await warning.innerText(),/Fixačná jednotka môže zostať horúca/);
    assert.equal(await warning.evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 247, 223)');
    await go('/poradna/toner-bez-cipu-no-chip-co-to-znamena');
    assert.doesNotMatch(await page.locator('main.advice-page').innerText(),/HP\+/);
    await go('/poradna/xerox-vychodna-a-zapadna-norma');
    assert.match(await page.locator('[data-advice-scope]').innerText(),/Xerox/);
    assert.equal(await page.locator('a[href="'+HP_TONER_HELP_PATH+'"]').count(),0);
    await go('/poradna/brother-replace-toner-po-vymene');
    assert.match(await page.locator('[data-advice-scope]').innerText(),/Brother/);
    assert.equal(await page.locator('a[href="'+HP_TONER_HELP_PATH+'"]').count(),0);
    await go('/produkt/hp-w1350a-135a-kompatibilny-toner');
    await page.locator('.tm-chip-limit').first().waitFor({state:'visible'});
    assert.match(await page.locator('.tm-chip-limit').first().innerText(),/HP\+/);
    assert.ok(await page.locator('a[href="'+HP_TONER_HELP_PATH+'"]').count()>0);
    for(const path of ['/produkt/hp-w1350a-originalny-toner','/produkt/brother-tn-2421-cierny-kompatibilny-toner','/produkt/canon-crg-075-cmyk-kompatibilna-sada-tonerov-4-ks']) {
      await go(path);
      assert.equal(await page.locator('a[href="'+HP_TONER_HELP_PATH+'"]').count(),0,path);
    }
    console.log(JSON.stringify({engine,width,canonCartCheckout:true,cartPreserved:true,brandScopes:true,hpRestriction:true,usableMs}));
   } finally {await context.close();}
  } finally {await browser.close();}
 }
}
