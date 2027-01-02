// Public, anonymous storefront checks against a disposable product cache.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { estimatedBackorderDispatchDate } from '../src/scripts/dispatch-message.js';

export async function seedStoreProducts(directory) {
  const cache = join(directory, 'product-cache');
  await mkdir(cache, { recursive: true });
  const image = 'https://www.tonerymaxim.sk/images/hp.jpg';
  const products = [1, 2, 3].map(id => ({
    id, sku: 'SAMPLE' + id, slug: 'hp-' + id, price: 133.92,
    name: 'HP 219X / W2190-1-2-3X CMYK kompatibilná sada tonerov (4 ks)',
    stock_status: 'instock', stock_quantity: id === 1 ? 3 : id === 2 ? 0 : null,
    product_type_key: 'compatible', product_type_label: 'Kompatibilný', product_brand: 'HP',
    capacity: 'BK: 3200 strán, C: 2500 strán, M: 2500 strán, Y: 2500 strán',
    warranty: '24 mesiacov', catalog_chip: 'S čipom', color: 'CMYK',
    oem_codes: 'W2190X W2191X W2192X W2193X', image, images: [image],
    description: 'Sada tonerov pre HP s čipom.', compatible_printers: ['HP LaserJet Pro 3202dw'], categories: []
  }));
  products.push({...products[0], id:4, sku:'SAMPLE4', slug:'hp-4', name:'HP W1350A čierny kompatibilný toner',
    price:12.39, color:'Čierna', oem_codes:'W1350A', capacity:'1 100 strán', compatible_printers:['HP LaserJet M207dw','HP LaserJet M209dw']});
  await writeFile(join(cache, 'products.json'), JSON.stringify({
    ok: true, version: 4, total: products.length, generated_at: new Date().toISOString(), products
  }));
}

export async function verifyStoreServices(request, origin, responsive) {
  const get = async path => {
    const response = await request(path, null, 'GET', { guest: true });
    assert.equal(response.status, 200, path);
    return response.text;
  };
  // Actual SSR HTML (no browser JS) must provide the relevant evidence before product offers.
  const modelPath = '/tlaciarne/hp/hp-laserjet-pro-3202dw';
  const model = await get(modelPath);
  const summary = model.match(/<p class="seo-model-service-summary"[^>]*>[\s\S]*?<\/p>/)?.[0];
  assert.ok(summary, 'compatible model SSR evidence missing');
  assert.ok(model.indexOf(summary) < model.indexOf('id="produkty"'));
  for (const piece of ['24 hodín', '/poradna/tlaciaren-po-vymene-nerozpoznala-toner', '/reklamacia-online', 'bez registrácie', 'najbližší pracovný deň', '/doprava-a-platba', 'boxy aj výdajné miesta']) assert.ok(summary.includes(piece), piece);
  const original = await get(modelPath+'?typ=original');
  assert.doesNotMatch(original, /data-model-service-evidence/);
  for (const path of ['/poradna/tlaciaren-po-vymene-nerozpoznala-toner','/poradna/aktualizacia-firmveru-a-kompatibilny-toner']) {
    const article = await get(path);
    assert.match(article, /href="\/tlaciarne"[^>]*>(?:Náplne podľa presného modelu tlačiarne|Vyberte presný model tlačiarne)/);
    assert.match(article, /href="\/reklamacia-online"[^>]*>Online reklamácia v ToneryMAXIM/);
  }
  const transit = 'už nasledujúci pracovný deň po odoslaní';
  const delay = '3–10 pracovných dní';
  for (const path of ['/?shop=1', '/o-nas', '/faq', '/llms.txt', '/ai-product-feed.xml']) {
    const text = await get(path);
    for (const word of ['AlzaBox', '24 hodín', 'AI Tomáš']) assert.ok(text.includes(word), path + ' ' + word);
  }
  const xml = await request('/ai-product-feed.xml', null, 'GET', { guest: true });
  assert.equal(xml.status, 200);
  assert.equal(xml.headers['x-ai-product-feed-items'], '4');
  assert.ok(xml.headers.etag);
  for (const tag of [xml.headers.etag, 'W/' + xml.headers.etag, '*', '"stale"']) {
    const next = await request('/ai-product-feed.xml', null, 'GET', { guest: true, headers: { 'If-None-Match': tag } });
    assert.equal(next.status, tag === '"stale"' ? 200 : 304);
    assert.equal(next.text, next.status === 200 ? xml.text : '');
  }
  for (const id of [1, 2]) {
    const html = await get('/produkt/hp-' + id);
    const support = html.split('id="sluzby-pri-nakupe"')[1]?.split('</section>')[0] || '';
    assert.ok(support.includes('AlzaBox') && support.includes('24 hodín'), 'service information');
    assert.equal(support.includes(transit), id === 1);
    assert.equal(support.includes(delay), id === 2);
    assert.ok(html.includes('W2193X') && html.includes('S čipom'));
  }
  const csv = (await get('/chatgpt-product-feed-full.csv')).trim().split(/\r?\n/);
  assert.match(csv[0], /as_of,seller_url,email_response_hours,delivery_options,chip,chip_limitation,compatibility_restriction,pack_contents,estimated_dispatch_date,estimated_delivery_from,estimated_delivery_to,support_help,store_reviews$/);
  const estimatedBackorder = estimatedBackorderDispatchDate(xml.headers['x-ai-product-feed-generated-at']);
  assert.match(estimatedBackorder, /^\d{4}-\d{2}-\d{2}$/);
  for (const id of [1, 2, 3]) {
    const item = xml.text.split('<item>').find(item => item.includes('<tm:sku>SAMPLE' + id + '</tm:sku>'));
    assert.ok(item?.includes('<tm:chip>S čipom</tm:chip>') && item.includes('<tm:pack_contents>'));
    assert.match(item, /<tm:estimated_dispatch_date>\d{4}-\d{2}-\d{2}<\/tm:estimated_dispatch_date>/);
    assert.equal(item.includes('<tm:estimated_delivery_from>'), id !== 2);
    assert.equal(item.includes('<tm:estimated_delivery_to>'), id !== 2);
    if (id === 2) {
      assert.ok(item.includes('<g:availability>backorder</g:availability>'));
      assert.ok(item.includes('<tm:estimated_dispatch_date>' + estimatedBackorder + '</tm:estimated_dispatch_date>'));
      assert.ok(item.includes(delay));
    }
    assert.ok(item.includes('W2193X'));
  }
  for (const id of [1, 2]) {
    const row = csv.find(line => line.includes('"SAMPLE' + id + '"'));
    assert.ok(row?.includes('/o-nas","24","DPD, GLS') && row.includes('AlzaBox'));
    assert.equal(row.includes('1 až 2 pracovné dni'), id === 1);
    assert.equal(row.includes(delay), id === 2);
    if (id === 2) assert.ok(row.includes(estimatedBackorder));
  }
  const merchant = await get('/chatgpt-product-feed.csv');
  assert.ok(merchant.includes('/o-nas') && merchant.includes('W2193X'));
  assert.doesNotMatch(merchant, /email_response_hours|AlzaBox|AI Tomáš/);
  const directBackorder = merchant.split(/\r?\n/).find(row => row.startsWith('"2",'));
  assert.ok(directBackorder?.includes('"backorder"') && directBackorder.includes(estimatedBackorder) && directBackorder.includes(delay));
  console.log('OK: anonymous support, availability, XML and both CSV feeds');
  if (!responsive) return;
  const { chromium } = await import(process.env.TM_PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch(process.env.TM_CHROMIUM_PATH ? { executablePath: process.env.TM_CHROMIUM_PATH } : {});
  try {
    for (const width of [390, 1440]) {
      const mobile = width < 600;
      const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: mobile, isMobile: mobile, reducedMotion: 'reduce' });
      await context.route(url => url.origin !== origin, route => route.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(9000);
      const visible = async (selector, phrase) => {
        const node = page.locator(selector).first();
        await node.waitFor({ state: 'visible' });
        assert.ok((await node.innerText()).includes(phrase), selector + ' ' + width);
        const box = await node.boundingBox();
        assert.ok(box && box.x >= -1 && box.x + box.width <= width + 1, selector + ' outside viewport ' + width);
      };
      await page.goto(origin + modelPath, { waitUntil: 'domcontentloaded' });
      // Keep the summary visibly before offers on every model; the complete
      // evidence is server-rendered, and must be reachable by a real click.
      const disclosure = page.locator('.seo-model-service-disclosure');
      await visible('.seo-model-service-disclosure summary', '24 hodín');
      assert.equal(await disclosure.evaluate(el=>el.open), false);
      const collapsedBox = await disclosure.boundingBox();
      const collapsedOffers = await page.locator('#produkty').boundingBox();
      assert.ok(collapsedBox && collapsedOffers && collapsedBox.y + collapsedBox.height <= collapsedOffers.y + 1, 'visible compact support must precede offers ' + width);
      await disclosure.locator('summary').click();
      assert.equal(await disclosure.evaluate(el=>el.open), true);
      await visible('[data-model-service-evidence]', '24 hodín');
      const serviceBox = await page.locator('[data-model-service-evidence]').boundingBox();
      const offersBox = await page.locator('#produkty').boundingBox();
      assert.ok(serviceBox && offersBox && serviceBox.y + serviceBox.height <= offersBox.y + 1, 'model service evidence must visually precede offers ' + width);
      assert.equal(await page.locator('[data-model-service-evidence] a[href="/reklamacia-online"]').count(), 1);
      await disclosure.locator('summary').click();
      assert.equal(await disclosure.evaluate(el=>el.open), false);
      await page.goto(origin + '/?shop=1', { waitUntil: 'domcontentloaded' });
      await visible(mobile ? '.service-card' : '.benefit-row', 'AlzaBox');
      if (await page.locator('#tm-cookie-reject').isVisible()) await page.locator('#tm-cookie-reject').click();
      await page.goto(origin + '/produkt/hp-1', { waitUntil: 'domcontentloaded' });
      await visible('.tm-help-link [data-ask-tomas]', 'AI Tomáš');
      await visible('.tm-help-link [data-ask-tomas] + a[href="mailto:info@tonerymaxim.sk"]', 'info@tonerymaxim.sk');
      await visible('.tm-help-link', '24 hodín');
      await visible('.delivery-box a[href="/doprava-a-platba"]', 'AlzaBox');
      assert.equal(await page.locator('.tm-chip-limit').count(), 0, '219X is not HP+');
      await visible('.tm-product-problem-link', 'Odborná pomoc aj po nákupe');
      assert.equal(await page.locator('#pomoc-s-naplnou').evaluate(el => el.open), false);
      await page.locator('.tm-product-problem-link').click();
      assert.equal(await page.locator('#pomoc-s-naplnou').evaluate(el => el.open), true);
      await visible('#pomoc-s-naplnou summary', 'Pomoc po výmene náplne');
      await visible('#pomoc-s-naplnou [data-ask-tomas]', 'AI Tomáš');
      await visible('#pomoc-s-naplnou a[href="/poradna/tlaciaren-po-vymene-nerozpoznala-toner"]', 'Postup pri nerozpoznanom toneri');
      const method = page.locator('.delivery-method select');
      const choices = page.locator('.delivery-choices button');
      assert.equal(await choices.count(), 2);
      await choices.last().click();
      assert.equal(await method.inputValue(), '390');
      await visible('.delivery-box a', 'Kuriér DPD alebo GLS');
      await choices.first().click();
      assert.equal(await method.inputValue(), '290');
      for (const name of ['DPD Pickup Boxy', 'GLS Balíkomaty', 'Výdajné miesta', 'GLS ParcelShop', 'AlzaBoxy']) {
        await visible('.delivery-box a', name);
      }
      assert.equal(await page.locator('[data-delivery-total],[data-dock-shipped],.delivery-estimate').count(), 0);
      assert.doesNotMatch(await page.locator('.delivery-box').innerText(), /Spolu s dopravou|Odhad bez osobných zliav/i);
      assert.equal(await page.locator('.pc-services small').count(), 0);
      // Mobile has the same stock status beside the price, rather than a
      // duplicate line in the dispatch panel. Check the visible ordering, not
      // the hidden duplicate's zero-size bounding box.
      if (mobile) {
        const stock = page.locator('.price-row .tm-mobile-stock');
        const duplicate = page.locator('.purchase-status > strong');
        await visible('.price-row .tm-mobile-stock', 'Skladom');
        assert.equal(await stock.innerText(), await duplicate.textContent());
        assert.equal(await duplicate.isVisible(), false);
        const positions = await page.locator('.detail-hero-card').evaluate(el =>
          ['.price-row .tm-mobile-stock', '.purchase-status [data-tm-dispatch-message]', '.purchase-status [data-eta]', '.main-image'].map(selector=>el.querySelector(selector).getBoundingClientRect().top));
        assert.ok(positions[0] < positions[1] && positions[1] < positions[2] && positions[2] < positions[3], 'mobile stock, dispatch, ETA, image: '+positions);
      } else {
        const positions = await page.locator('.purchase-status > *').evaluateAll(nodes =>
          nodes.map(node => node.getBoundingClientRect().top));
        assert.ok(positions[0] < positions[1] && positions[1] < positions[2]);
      }
      await visible('.purchase-status [data-tm-dispatch-message] b', 'Odošleme');
      if (mobile) await page.locator('[data-decision] .mobile-facts').evaluate(el => { el.open = true; });
      await visible('[data-decision] dl.by-tone', 'W2193X');
      for (const code of ['W2190X', 'W2191X', 'W2193X', 'W2192X']) await visible('[data-decision] dl.by-tone', code);
      assert.equal(await page.locator('[data-decision] dl.by-tone > div').count(), 4);
      await visible('[data-decision] dl:last-of-type', 'Záruka');
      const eta = page.locator('.purchase-panel [data-eta]').first();
      for (const quantity of [1, 4, 2]) {
        await page.locator('.purchase-panel [data-qty]').first().evaluate((el, n) => {
          el.value = String(n);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }, quantity);
        assert.equal(await eta.evaluate(el => el.hidden), quantity > 3);
      }
      await page.goto(origin + '/produkt/hp-3', { waitUntil: 'domcontentloaded' });
      await visible('.tm-help-link', '24 hodín');
      for (const n of [1, 2, 15, 1]) {
        await page.locator('.purchase-panel [data-qty]').first().evaluate((el, n) => {
          el.value = String(n);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }, n);
        assert.equal(await eta.evaluate(el => el.hidden), false);
        assert.match(await eta.textContent(), /Odhad doručenia .+ – .+/);
        const status = await page.locator('.purchase-status').textContent();
        assert.match(status, /Odošleme/i);
        assert.doesNotMatch(status, /overte dostupnosť/i);
      }
      if (!mobile) {
        // Use the real product controls. A smaller window must preserve quantity,
        // VAT, discounts and the cart button without scrolling to find it.
        await page.evaluate(() => document.fonts.ready);
        for (const [w,h] of [[1918,920], [1366,650], [1280,600]]) {
          await page.setViewportSize({ width:w, height:h });
          await page.evaluate(() => window.scrollTo(0,0));
          const bounds = await page.locator('.detail-hero-card').evaluate(el => {
            const rect = el.getBoundingClientRect();
            return [rect.bottom + scrollY, el.scrollWidth - el.clientWidth];
          });
          assert.ok(bounds[0] <= h + 1 && bounds[1] <= 1, 'Product above fold ' + w + ' ' + bounds);
          for (const selector of ['.add-main', '.buy-now', '.pc-presets', '.delivery-box', '.by-tone']) {
            const rect = await page.locator('.detail-hero-card ' + selector).first().boundingBox();
            assert.ok(rect && rect.y >= 0 && rect.y + rect.height <= h + 1, selector + ' at ' + w);
          }
        }
        const total = () => page.locator('.tm-detail-quantities .pc-total strong').evaluate(el => el.textContent.replace(/\s/g,''));
        await page.locator('.pc-presets [data-count="2"]').evaluate(el => el.click());
        assert.equal(await total(), '241,06€');
        await page.locator('[data-qty-plus]').evaluate(el => el.click());
        assert.equal(await total(), '361,58€');
        await page.locator('.pc-presets [data-count="4"]').evaluate(el => el.click());
        assert.equal(await total(), '401,76€');
        await page.locator('.delivery-choices button').last().click();
        await page.setViewportSize({width:390,height:844});
        await page.locator('.pc-title').waitFor({state:'detached'});
        assert.equal(await page.locator('.delivery-choices').count(), 1);
        assert.equal(await method.inputValue(), '390');
        await visible('.delivery-box a', 'Kuriér DPD alebo GLS');
        assert.equal(await page.locator('.purchase-panel [data-qty]').inputValue(), '4');
        assert.equal(await page.locator('.purchase-panel .tm-help-link').count(), 2);
        await page.setViewportSize({width:1440,height:900});
        await page.locator('.pc-title').waitFor();
        assert.equal(await page.locator('.pc-presets').count(), 1);
        assert.equal(await page.locator('.delivery-choices button[aria-pressed=true]').innerText(), 'Kuriér na adresu');
        assert.equal(await total(), '401,76€');
      }
      await page.goto(origin + '/produkt/hp-4', { waitUntil: 'domcontentloaded' });
      await visible('.tm-chip-limit', 'M209dwe');
      await visible('.delivery-choices button', 'Výdajné');
      if (mobile) {
        const back = page.locator('.back-link');
        assert.ok(await back.evaluate(el => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }), 'Back link must not be obscured by the trust bar');
        await visible('[data-dock-total]', '12,39');
        await visible('[data-dock-freight]', '2,90');
        await page.locator('.delivery-choices button').last().click();
        await visible('[data-dock-total]', '12,39');
        await visible('[data-dock-freight]', '3,90');
        await page.evaluate(() => window.scrollTo({top:0, behavior:'instant'}));
        const warning = await page.locator('.tm-chip-limit').boundingBox();
        const price = await page.locator('.purchase-panel .price-row').boundingBox();
        const check = await page.locator('.compat-preview').boundingBox();
        const dock = await page.locator('[data-mobile-sticky-cart]').boundingBox();
        assert.ok(warning.y >= price.y + price.height && warning.y + warning.height <= Math.min(check.y, dock.y));
      }
      const input = page.locator('#printer-check-model');
      if (!await input.isVisible()) await page.locator('[data-check-toggle]').click();
      await input.fill('HP LaserJet M209dw');
      assert.ok(await page.locator('.tm-chip-limit').isHidden());
      await input.fill('M209dwe');
      await visible('[data-check-panel] [role=status]', 'HP+');
      await input.fill('');
      await visible('.tm-chip-limit', 'M209dwe');
      console.log('OK: storefront and quantity-dependent ETA at ' + width + 'px');
      await context.close();
    }
  } finally { await browser.close(); }
}
