// Invoked by account-orders-render-smoke.mjs --responsive, against its disposable, local-only shop.
import assert from 'node:assert/strict';
import { checkAccountNavigation } from './verify-account-navigation.mjs';
import { chromiumLabelCamera, verifyFirefoxLabels, verifyLiveCamera } from './verify-live-camera.mjs';
import { verifyMobileLabel } from './verify-mobile-label.mjs';

const productPath = '/produkt/fixture-toner-';
const layouts = [
  [320, 640, true], [360, 800, true], [390, 844, true], [430, 932, true],
  [844, 390, true], [768, 1024, true], [1024, 768, true], [1280, 800, false], [1440, 900, false],
];
const cents = text => Math.round(Number(text.replace(/[^0-9,.-]/g, '').replace(',', '.')) * 100);
async function checkCameraPromotion(page, origin, width, touch) {
  const home = page.locator(touch ? '.tm-mobile-home-final' : '.hero-copy');
  const start = home.getByRole('link', { name: touch ? 'Spustiť fotoaparát' : 'Hľadať podľa fotky', exact: true });
  assert.ok(await start.isVisible());
  assert.equal(await start.getAttribute('href'), touch ? '/hladat-fotkou#skenovat' : '/hladat-fotkou');
  assert.equal(await page.locator('.photo-promo:visible').count(), 1);
  const exampleLinks = home.locator(touch ? '.tm-mobile-search-examples a' : '.examples a');
  const positions = await exampleLinks.evaluateAll(links => links.map(a => a.getBoundingClientRect().top));
  assert.equal(positions.length, touch ? 4 : 5);
  if (touch) assert.equal(new Set(positions).size, 1, 'mobile examples fit on one row');
  if (touch) {
    const camera = home.locator('.tm-search-camera');
    assert.equal(await camera.getAttribute('href'), '/hladat-fotkou#skenovat');
    const left = await camera.boundingBox();
    const field = await home.locator('.tm-mobile-hero-search input').boundingBox();
    const right = await home.locator('.tm-mobile-hero-search button[type=submit]').boundingBox();
    assert.ok(left.x + left.width <= field.x && field.x + field.width <= right.x + 1);
    const row = await home.locator('.tm-mobile-trust-row').boundingBox();
    for (const selector of ['.tm-mobile-reviews', '.tm-home-brands']) {
      const block = await home.locator(selector).boundingBox();
      assert.equal(block.x, row.x);
      assert.equal(block.width, row.width);
    }
  }
  const searchBox = await home.locator('form[data-smart-search]').boundingBox();
  const examplesBox = await home.locator(touch ? '.tm-mobile-search-examples' : '.examples').boundingBox();
  const cameraBox = await home.locator('.photo-promo').boundingBox();
  assert.ok(searchBox.y + searchBox.height <= examplesBox.y + 1);
  assert.ok(examplesBox.y + examplesBox.height <= cameraBox.y + 1);
  const qr = page.locator('.photo-qr');
  assert.equal(await qr.isVisible(), !touch);
  const loaded = await page.evaluate(() => performance.getEntriesByType('resource').map(e => e.name));
  assert.ok(!loaded.some(url => /\.wasm|traineddata|\/ocr\/|onnxruntime/i.test(url)));
  assert.equal(loaded.some(url => url.endsWith('/images/qr-hladat-fotkou.png')), !touch);
  const box = await start.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1 && box.height >= 44);
  if (!touch && width >= 1024) {
    // All three desktop actions must fit inside the strip even after CSS bundling.
    const actions = [box, await qr.boundingBox(), await home.locator('.photo-guide').boundingBox()];
    for (const [i, action] of actions.entries()) {
      assert.ok(action && action.y >= cameraBox.y - 1 && action.y + action.height <= cameraBox.y + cameraBox.height + 1,
        'photo action stays inside the desktop strip');
      if (i) assert.ok(actions[i - 1].x + actions[i - 1].width <= action.x + 1, 'photo actions stay side by side');
    }
  }
  if (![390, 1280].includes(width)) return;

  const guidePath = '/poradna/ako-najst-napln-fotoaparatom';
  await home.getByRole('link', { name: 'Ako to funguje?' }).click();
  await page.waitForURL(origin + guidePath);
  await page.getByRole('heading', { level: 1, name: 'Ako nájsť správnu náplň fotoaparátom' }).waitFor({ state: 'visible' });
  assert.equal(await page.locator('.advice-body ol li').count(), 3);
  const cta = page.locator('.advice-conversion a:visible');
  assert.equal(await cta.getAttribute('href'), touch ? '/hladat-fotkou#skenovat' : '/hladat-fotkou');
  if (touch) {
    // The consent dialog has priority over the bottom of the page.
    await page.locator('#tm-cookie-reject').click();
    await page.getByRole('button', { name: 'Otvoriť menu' }).click();
    await page.locator('#shop-menu summary').filter({ hasText: 'Poradňa a pomoc' }).click();
    assert.ok(await page.locator('[data-tm-global-menu]').getByRole('link', { name: 'Ako nájsť náplň fotoaparátom' }).isVisible());
    await page.locator('#shop-menu [data-menu-advisor]').click();
    await page.locator('[data-ai-panel]').waitFor();
    assert.equal(await page.locator('#shop-menu').isVisible(), false);
    await page.locator('[data-ai-close]').click();
    await page.goto(origin + '/hladat-fotkou');
    await page.locator('[data-ai-toggle]').click();
    await page.locator('[data-ai-panel]').waitFor();
    await page.locator('[data-ai-close]').click();
  }
  await page.goto(origin);
  if (touch) {
    await home.getByRole('button', { name: 'Otvoriť menu' }).click();
    const drawer = page.getByRole('dialog', { name: 'Menu', exact: true });
    await drawer.waitFor();
    assert.ok(await drawer.getByRole('link', { name: 'Kalendáre 2027' }).isVisible());
    assert.equal(await drawer.getByRole('link', { name: 'Podľa fotky' }).getAttribute('href'), '/hladat-fotkou#skenovat');
    await drawer.locator('summary').filter({ hasText: 'Poradňa a pomoc' }).click();
    assert.equal(await drawer.getByRole('link', { name: 'Ako nájsť náplň fotoaparátom' }).getAttribute('href'), guidePath);
    await drawer.getByRole('button', { name: 'Zavrieť menu' }).click();
    await drawer.waitFor({ state: 'hidden' });
    const cards = home.locator('.home-cards');
    const news = cards.locator('footer details.news');
    assert.equal(await news.locator('form').isVisible(), false);
    await news.locator('summary').click();
    assert.equal(await page.locator('[data-footer-newsletter]:visible').count(), 1);
    assert.ok(await cards.locator('a[href="/firemna-tlac"]').isVisible());
    assert.ok(await cards.locator('a[href="/kalkulacka-ceny-tlace"]').isVisible());
    assert.ok(await cards.locator('footer [data-open-cookie-settings]').isVisible());
    assert.ok(await cards.locator('input[type="checkbox"][required]').isVisible());
    assert.equal(await cards.locator('input[type="checkbox"]').isChecked(), false);
    await news.locator('summary').click();
    assert.equal(await news.locator('form').isVisible(), false);
  } else {
    const menu = page.locator('.site-advice-menu');
    await menu.locator('summary').click();
    assert.ok(await menu.getByRole('link', { name: 'Ako nájsť náplň fotoaparátom' }).isVisible());
    await page.keyboard.press('Escape');
    assert.equal(await menu.getAttribute('open'), null);
  }

  const input = home.locator('input[data-smart-search-input]');
  const noMatch = 'ZZQX998877TEST';
  await input.fill(noMatch);
  const retryLink = page.getByRole('link', { name: 'Skúsiť hľadanie fotoaparátom', exact: true });
  await retryLink.click();
  await page.waitForURL(origin + '/hladat-fotkou');
  await page.locator('[data-live-start]').waitFor({ state: 'visible' });
  await page.goto(origin);
  await input.fill(noMatch);
  await retryLink.waitFor({ state: 'visible' });
  await input.press('Enter');
  await page.waitForURL('**/produkty?s=' + noMatch);
  await page.locator('[data-no-results] .tm-photo-fallback').click();
  await page.waitForURL(origin + '/hladat-fotkou');
  await page.locator('[data-gallery]').waitFor({ state: 'attached' });
  await page.locator('[data-live-start]').waitFor({ state: 'visible' });
  await page.goto(origin + '/produkty?s=TN-2421');
  assert.equal(await page.locator('[data-catalog-grid] .tm-photo-fallback').count(), 0);
}
// Follow the approved mobile shipping/payment phases and the same grouped
// shipping control on PC. Do not bypass pickup validation or visible UI.
async function selectCheckoutDeliveryAndPayment(page, shipping, payment) {
  const mobile = await page.locator('[data-checkout-mobile-guide]').isVisible();
  const summary = page.locator('[data-checkout-top-summary]');
  if (mobile && await summary.getAttribute('aria-expanded') === 'true') await summary.click();
  if (await page.locator('[data-checkout-step="delivery"].is-payment-phase').count()) {
    await page.locator('[data-change-delivery]').click();
  }
  const pickup = shipping === 'dpd_pickup';
  assert.equal(await page.locator('.checkout-shipping-options label:visible').count(),5);
  await page.locator(`label:has(input[name="shipping"][value="${shipping}"])`).click();
  {
    const advance = page.locator('[data-checkout-next="billing"]');
    if (pickup) {
      const savedPoint = await page.locator('#DPDPickupPointResult').inputValue();
      if (!savedPoint) {
        await advance.click();
        await page.locator('[data-dpd-modal]').waitFor({state:'visible'});
        assert.equal(await page.locator('[data-mobile-submit-order]').isVisible(), false, 'missing pickup blocks payment/review');
        await page.evaluate(() => window.postMessage({dpdWidget: {id:'SKFIXTURE',name:'Testovacie výdajné miesto',street:'Test 1',zip:'97401',city:'Test',country:'SK'}}, '*'));
        await page.locator('[data-dpd-modal]').waitFor({state:'hidden'});
      } else {
        assert.match(savedPoint, /SKFIXTURE/, 'The previously selected pickup is preserved');
        assert.match(await page.locator('[data-open-pickup-widget]').textContent(), /Zmeniť miesto/);
      }
      assert.match(await page.locator('[data-pickup-summary]').textContent(), /Testovacie výdajné miesto/);
    }
    await advance.click();
    await page.locator('[data-checkout-step="delivery"].is-payment-phase').waitFor();
  }
  await page.locator(`label:has(input[name="payment"][value="${payment}"])`).click();
  if (mobile && await summary.getAttribute('aria-expanded') !== 'true') await summary.click();
}
async function amount(page, selector, expected) {
  const node = page.locator(selector);
  await node.waitFor({ state: 'visible' });
  await page.waitForFunction(([selector, expected]) => {
    const text = document.querySelector(selector)?.textContent || "";
    return /\d/.test(text) && Math.round(Number(text.replace(/[^0-9,.-]/g, "").replace(",", ".")) * 100) === expected;
  }, [selector, expected]);
  assert.equal(cents(await node.textContent()), expected, selector);
}
async function fits(locator) {
  const bad = await locator.evaluateAll(elements => elements.filter(el => {
    const rect = el.getBoundingClientRect();
    return rect.width && (rect.left < -1 || rect.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1);
  }).map(el => ({ element: el.className || el.tagName, viewport: innerWidth,
    left: Math.round(el.getBoundingClientRect().left), right: Math.round(el.getBoundingClientRect().right),
    content: el.scrollWidth, box: el.clientWidth })));
  assert.deepEqual(bad, [], 'Elements must fit the viewport');
}
async function columns(page, count) {
  await page.waitForFunction(expected => {
    const grid = document.querySelector('.comparison-grid');
    return grid && getComputedStyle(grid).gridTemplateColumns.split(' ').length === expected;
  }, count);
}

async function checkPrinterFit(page, origin) {
  const toggle = page.getByRole('button', { name: 'Overiť moju tlačiareň' });
  const panel = page.locator('[data-check-panel]');
  const field = panel.getByRole('searchbox', { name: 'Model tlačiarne' });
  const status = panel.getByRole('status');
  const catalog = panel.locator('[data-check-catalog]');
  const model = 'Brother DCP-L2512D';
  const lookups = [];
  const listen = request => {
    if (/^\/api\/(?:product|products|printers|search|suggest)(?:[/?]|$)/.test(new URL(request.url()).pathname)) lookups.push(request.url());
  };
  // The paper offer is rendered from the same catalogue as the alternatives.
  await page.locator('[data-accessories-section] [data-related-id="91"]').waitFor();
  page.on('request', listen);
  try {
    if (await page.locator('.pc-direct').count()) {
      assert.equal(await panel.isVisible(), true);
      assert.equal(await page.locator('[data-check-toggle]').getAttribute('aria-expanded'), 'true');
      assert.equal(await page.locator('[data-pc-detail]').count(), 1);
    } else {
      assert.equal(await panel.isVisible(), false);
      await toggle.click();
    }
    await field.fill('L2512');
    assert.equal(await status.getAttribute('data-state'), 'choose');
    await panel.getByRole('button', { name: model, exact: true }).click();
    assert.equal(await status.getAttribute('data-state'), 'listed');
    assert.equal(await page.locator('[data-check-summary]').innerText(), model);
    assert.equal(await catalog.isVisible(), false);
    await field.fill(model + 'W');
    await field.press('Enter');
    assert.equal(await status.getAttribute('data-state'), 'unknown');
    assert.equal(new URL(await catalog.getAttribute('href'), origin).searchParams.get('s'), model + 'W');
    assert.doesNotMatch(await page.locator('[data-check-heading]').innerText(), /Vybraná/);
    await fits(panel.locator('form, .printer-check-input, button, a, [role="status"]'));
    // An editable field scrolls its own long values, but its border must fit the form.
    assert.ok(await field.evaluate(el => {
      const rect = el.getBoundingClientRect(), form = el.form.getBoundingClientRect();
      return rect.left >= form.left - 1 && rect.right <= form.right + 1 && rect.height >= 44;
    }));
    await status.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.ok(await toggle.evaluate(el => el === document.activeElement));
    await page.locator('[data-check-from-models]').click();
    assert.ok(await field.evaluate(el => el === document.activeElement));
    await field.fill('');
    await field.press('Escape');
    await page.locator('.compat-preview [data-show-compatible]').click();
    await page.locator('[data-compat-modal]').getByRole('link', { name: model }).waitFor();
    await page.locator('[data-close-compatible]').click();
    assert.deepEqual(lookups, [], 'Product compatibility uses only this page’s data');
  } finally { page.off('request', listen); }
}

async function checkPrinterJourney(page, origin) {
  const model = 'Brother DCP-L2512D';
  await page.goto(origin + '/tlaciarne');
  await page.locator('[data-printer-brand-picker="printer-index-mobile"] [data-brand-tile="brother"]').click();
  const choice = page.locator('.tm-printer-mobile .printer-popular-card').filter({ hasText: 'DCP-L2512D' });
  await choice.waitFor();
  // Scroll past the finder to the footer. The header must still protect the advisor slot.
  await page.evaluate(() => scrollTo({top: document.documentElement.scrollHeight, behavior:'instant'}));
  const topbar = await page.locator('.tm-printer-mobile-topbar:visible').boundingBox();
  const assistant = await page.locator('[data-ai-toggle]').boundingBox();
  assert.ok(topbar.y === 0 && assistant.x === 0 && assistant.y + assistant.height <= topbar.height);
  await page.evaluate(() => scrollTo({top:0, behavior:'instant'}));
  assert.equal(await choice.locator('img').count(), 0);
  await choice.click();
  await page.waitForURL(origin + '/tlaciarne/brother/brother-dcp-l2512d');
  const listing = page.url();
  const tonerLink = page.locator('a[href="' + productPath + '22"]').first();
  const row = tonerLink.locator('xpath=ancestor::article');
  await row.locator('[data-add-to-cart]').click();
  await page.locator('[data-add-cart-summary]').getByText('1 produkt', { exact: true }).waitFor();
  assert.equal(page.url(), listing);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('tm_cart_v1'))[0].sku), 'SKU-22');
  await page.getByRole('button', { name: 'Pokračovať v nákupe' }).click();
  await page.evaluate(() => window.ToneryMaximCart.clearCart());
  await page.locator('a[href="' + productPath + '22"]').first().click();
  await page.waitForFunction(() => document.querySelector('[data-check-heading]')?.textContent.includes('Vybraná'));
  assert.equal(await page.locator('[data-check-summary]').innerText(), model);
  await page.locator('[data-accessories-section] [data-related-id="91"]').waitFor();
  await page.goto(origin + productPath + '22', { referer: 'https://other.example/tlaciarne/brother/brother-dcp-l2512d' });
  await page.locator('[data-check-toggle]').waitFor();
  assert.equal(await page.locator('[data-check-heading]').textContent(), 'Kompatibilné s');

  // Observe the existing analytics bridge without making any external requests.
  await page.evaluate(() => {
    window.fitTestEvents = [];
    window.tmTrackEcommerce = (event, data) => window.fitTestEvents.push({ event, ...data });
  });
  await page.locator('[data-check-toggle]').click();
  const field = page.getByRole('searchbox', { name: 'Model tlačiarne' });
  await field.fill(model);
  await field.press('Enter');
  assert.deepEqual(await page.evaluate(() => window.fitTestEvents), []);
  await page.evaluate(() => { window.ToneryMaximCookies.get = () => ({ analytics: true }); });
  await field.press('Enter');
  await field.press('Enter');
  await field.fill('Brother HL-L2352DW');
  await field.press('Enter');
  assert.deepEqual(await page.evaluate(() => window.fitTestEvents), ['listed', 'unknown'].map(fit_result => ({
    event: 'printer_fit_check', fit_result, item_id: 'SKU-22',
  })));
  await page.locator('[data-check-catalog]').click();
  await page.waitForURL(url => url.pathname === '/tlaciarne/brother/brother-hl-l2352dw' || url.pathname === '/produkty');
  assert.match(await page.locator('h1').first().innerText(), /HL-L2352DW/i);
  await page.goto(origin + productPath + '41');
}

async function checkDescription(page) {
  const details = page.locator('.pd-info-reading');
  const summary = details.locator('summary');
  const button = page.locator('.pd-info-pop');
  const copy = page.locator('.pd-info-copy');
  const dialog = page.getByRole('dialog', { name: 'Celý popis produktu', exact: true });
  const reads = [];
  const observe = request => {
    if (/^\/api\/(?:product|products|order-create|gopay-create)(?:\?|$)/.test(new URL(request.url()).pathname)) reads.push(request.url());
  };
  page.on('request', observe);
  try {
    assert.equal(await page.locator('.pd-info-facts').getByText('SKU-41', { exact: true }).isVisible(), true);
    assert.equal(await page.locator('.pd-info-codes').count(), 0);
    const models = page.locator('.pd-info-compatibility');
    assert.equal(await models.count(), 1);
    assert.ok(await models.isVisible());
    assert.match(await models.innerText(), /Brother HL-L2352DW/);
    await fits(page.locator('.pd-info, .pd-info-facts dd, .pd-info-reading summary, .pd-info-pop, .pd-info-compatibility'));
    await summary.click();
    assert.match(await details.innerText(), /Posledný odsek pôvodného popisu/);
    await button.click();
    assert.equal(await copy.count(), 1);
    assert.equal(await dialog.locator('.pd-info-copy li').innerText(), 'Jedna kazeta');
    await fits(dialog);
    await dialog.getByRole('button', { name: 'Zavrieť popis' }).press('Escape');
    await details.locator('.pd-info-copy').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.activeElement === document.querySelector('.pd-info-pop'));
    await summary.click();
    await button.click();
    await dialog.getByRole('button', { name: 'Zavrieť popis' }).click();
    await details.locator('.pd-info-copy').waitFor({ state: 'attached' });
    assert.equal(await details.evaluate(el => el.open), false);
    assert.deepEqual(reads, []);
  } finally { page.off('request', observe); }
}

async function checkProductSupport(page) {
  const panel = page.locator('#sluzby-pri-nakupe');
  const claims = panel.locator('details').filter({ has: page.locator('summary b').getByText('Ako reklamovať tovar?', { exact: true }) });
  assert.equal(await panel.locator('#pomoc-s-naplnou a[href="/reklamacia-online"]').count(), 1);
  assert.equal(await claims.count(), 1);
  const serviceSummary = panel.locator('.service-summary');
  assert.equal(await serviceSummary.count(), 1);
  assert.ok(await serviceSummary.isVisible());
  assert.match(await serviceSummary.innerText(), /24 hodín[\s\S]*Online reklamácia[\s\S]*14 dní[\s\S]*DPD a GLS/);
  await fits(serviceSummary);
  assert.equal(await panel.locator('details > summary').count(), 6);
  assert.equal(await panel.locator('details[open]').count(), 0);
  assert.match(await claims.textContent(), /odpoveďou na potvrdzovací e-mail/);
  const summary = claims.locator('summary');
  await summary.press('Enter');
  assert.ok(await claims.locator('a[href="/reklamacia-online"]').isVisible());
  await fits(panel.locator('summary, .answer:visible, .contact, .review'));
  await summary.press('Space');
  assert.equal(await panel.locator('details[open]').count(), 0);
}

async function checkDescriptionWithoutScript(browser, origin) {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await page.goto(origin + productPath + '41');
    assert.equal(await page.locator('.tm-product-loading').isVisible(), false);
    assert.equal(await page.locator('.pd-info-facts').getByText('SKU-41', { exact: true }).isVisible(), true);
    assert.equal(await page.locator('.pd-info-pop').isVisible(), false);
    await checkProductSupport(page);
    await page.locator('.pd-info-reading summary').click();
    assert.equal(await page.getByText('Posledný odsek pôvodného popisu.', { exact: true }).isVisible(), true);
    for (const [id, text] of [[61, 'počítadlo valca'], [920, 'kontrolu trysiek']]) {
      await page.goto(origin + productPath + id);
      const panel = page.locator('#sluzby-pri-nakupe');
      assert.ok((await panel.textContent()).includes(text));
      assert.equal(await panel.locator('a[href*="nerozpoznala-toner"]').count(), 0);
    }
  } finally { await context.close(); }
}

async function checkAssistantClearance(page, selector) {
  const panel = page.locator(selector);
  if (!await panel.isVisible()) return;
  await page.waitForFunction(selector => {
    const bar = document.querySelector(selector);
    const launcher = document.querySelector('[data-ai-toggle]');
    if (!bar || !launcher) return false;
    const rect = launcher.getBoundingClientRect();
    return rect.width === 48 && rect.height === 48 && rect.left === 0 && rect.top === 5 &&
      rect.bottom + 10 <= bar.getBoundingClientRect().top;
  }, selector);
  assert.ok(await page.locator('[data-ai-toggle]').isVisible());
}

async function checkProductDock(page, width, height) {
  const bar = page.locator('[data-mobile-sticky-cart]');
  const action = bar.locator('[data-mobile-sticky-add]');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await action.waitFor();
  await fits(bar.locator('a,button,strong,span'));
  for (const [y, h] of [[0, height], [80, height - 58], [220, height], [380, height - 58], [0, height]]) {
    await page.setViewportSize({ width, height: h });
    await page.evaluate(top => window.scrollTo({ top, behavior: 'instant' }), y);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await checkAssistantClearance(page, '[data-mobile-sticky-cart]');
    assert.ok(await action.isVisible(), 'The comparison shortcut must not hide the main action');
    const [bounds, ai, buy] = await Promise.all([bar.boundingBox(), page.locator('[data-ai-toggle]').boundingBox(), action.boundingBox()]);
    assert.ok(Math.abs(bounds.y + bounds.height - h) <= 1, 'dock is flush with viewport');
    assert.ok(ai.x === 0 && ai.y === 5 && ai.y + ai.height <= bounds.y, 'assistant stays in the left header slot');
    assert.ok(buy.height >= 48 && buy.x + buy.width <= width);
  }
  await page.locator('[data-ai-toggle]').click();
  await page.locator('[data-ai-panel]').waitFor();
  // This is a later product in the same tab, with no conversation started.
  await page.locator('[data-ai-home]').waitFor();
  await page.locator('[data-ai-mode="shop"]').click();
  await page.locator('.tm-ai-msg--welcome').waitFor();
  await page.locator('[data-ai-back]').click();
  await bar.waitFor({ state: 'hidden' });
  await page.locator('[data-ai-close]').click();
  await action.waitFor();
  await checkAssistantClearance(page, '[data-mobile-sticky-cart]');
}

async function checkLayout(page, origin, [width, height, touch]) {
  const phone = touch && Math.min(width, height) <= 600;
  for (const [id, count] of [[41, 0], [21, 1], [31, 2], [32, 2], [12, 3]]) {
    await page.goto(origin + productPath + id, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-add-main]').waitFor();
    if (id === 41) {
      // Fixtures have no reviews; rating remains possible through the dialog.
      assert.equal(await page.locator('.tm-rate .star-pick').count(),0);
      assert.ok(await page.locator('[data-write-review-open]').isVisible());
      if (width !== 390) await page.locator('#tm-cookie-reject').click();
      await checkPrinterFit(page, origin);
      if (width === 390) await checkPrinterJourney(page, origin);
    }
    await page.locator('[data-accessories-section] [data-related-id="91"]').waitFor();
    if (id === 41) {
      await checkDescription(page);
      await checkProductSupport(page);
    }
    assert.equal(await page.locator('.comparison-card').count(), count);
    assert.equal(await page.locator('.jump-to-alternatives').count(), Number(count > 0));
    if (!count) continue;
    await columns(page, phone || width <= 820 ? 1 : (width <= 1100 ? Math.min(count, 2) : count + 1));
    if (await page.locator('[data-more]').isVisible()) {
      assert.equal(await page.locator('.comparison-card:visible').count(), 1);
      await page.locator('[data-more]').click();
      assert.equal(await page.locator('.comparison-card:visible').count(), count);
    }
    await fits(page.locator('.comparison-card, .comparison-action, .comparison-facts dd, .comparison-button'));
    if (id === 31) {
      // A matched original at 32 € and current 10 € justify a conservative
      // 68% saving. The full alternative information stays in the comparison.
      const compact = page.locator('.tm-compact-original-saving');
      assert.equal(await compact.getAttribute('href'), '#alternativy');
      if (await page.locator('[data-pc-detail]').count()) {
        const saving = (await compact.innerText()).replace(/\s+/g, ' ');
        assert.match(saving, /Ušetríte 22,00 € \(68 %\)/);
        assert.match(saving, /Oproti originálu za 32,00 €/);
        assert.equal(await page.locator('.product-info .tm-compact-original-saving').count(), 1);
      } else {
        assert.match(await compact.innerText(), /O 68 % lacnejší oproti originálu/);
      }
      assert.equal(await compact.locator('.offer-reason').count(), 0);
      assert.ok(await page.locator('[data-alternative-id="32"]').isVisible());
      assert.equal(await page.locator('[data-alternative-id="32"]').getAttribute('data-original-saving'), '22');
      assert.equal(await page.locator('[data-alternative-id="32"]').getAttribute('data-pages'), await page.locator('.viewed').getAttribute('data-pages'));
      const quantity = page.locator('[data-qty]');
      if (width === 390) {
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
        await page.locator('[data-dock-plus]').click();
        assert.equal(await quantity.inputValue(), '2');
        assert.match(await page.locator('[data-dock-total]').innerText(), /18,00/);
        assert.match(await page.locator('[data-delivery-gap]').innerText(), /11,00/);
        await page.locator('[data-dock-minus]').click();
        assert.equal(await quantity.inputValue(), '1');
      }
      await quantity.fill('2');
      assert.match(await page.locator('[data-delivery-gap]').innerText(), /11,00/);
      if (await page.locator('.delivery-choices').isVisible()) {
        await page.locator('.delivery-choices button').last().click();
      } else {
        await page.locator('.delivery-method select').selectOption('390');
      }
      assert.equal(await page.locator('[data-delivery-total],[data-dock-shipped]').count(), 0);
      assert.match(await page.locator('[data-delivery-fee]').textContent(), /3,90/);
      assert.match(await page.locator('[data-dock-total]').textContent(), /18,00/);
      await quantity.fill('4');
      if (await page.locator('.delivery-choices button b').first().isVisible()) {
        assert.deepEqual(await page.locator('.delivery-choices button b').allInnerTexts(), ['Zadarmo', 'Zadarmo']);
      } else {
        assert.match(await page.locator('[data-delivery-fee]').innerText(), /Zadarmo/);
      }
      assert.match(await page.locator('[data-dock-total]').textContent(), /30,00/);
    }
    if (id === 32) {
      assert.equal(await page.locator('.offer-detail').getAttribute('href'), productPath + '31');
      const first = page.locator('.comparison-card').first();
      assert.equal(await first.getAttribute('data-alternative-id'), '31');
      assert.match(await first.locator('[data-best]').innerText(), /Najnižšia cena za kus aj za 1\s000 strán/);
      assert.equal(await page.locator('[data-alternative-id="33"] [data-best]').innerText(), 'Najvýhodnejší skladom');
      const teaser = await page.locator('.jump-to-alternatives').innerText();
      assert.match(teaser, /Pri kúpe alternatívy: Ušetríte 22,00/);
      assert.match(teaser, /Na objednávku.*3–10/);
      assert.match(teaser, /Ušetríte 9,00/);
    }
    if (id === 21) {
      assert.equal(await page.locator('.comparison-card [data-best]').innerText(), '');
      assert.equal(await page.locator('a.comparison-button').getAttribute('href'), productPath + '22#compatible-printers');
      assert.equal(await page.locator('[data-alternative-cart]').count(), 0);
      if (!await page.locator('.pc-direct').count()) await page.locator('[data-check-toggle]').click();
      const modelField = page.locator('#printer-check-model');
      await modelField.fill('Brother HL-L2352DW');
      assert.equal(await page.locator('#alternativy').isVisible(), false);
      await modelField.fill('Brother DCP-L2512D');
      assert.equal(await page.locator('.comparison-card button').isVisible(), true);
      await modelField.fill('');
      await page.getByRole('link', { name: 'Overiť tlačiareň' }).click();
      await page.waitForFunction(() => {
        const target = document.querySelector('#compatible-printers h2');
        if (!target || location.hash !== '#compatible-printers') return false;
        const top = target.getBoundingClientRect().top;
        return top >= 0 && top < innerHeight;
      });
      assert.match(await page.locator('#compatible-printers').innerText(), /Brother DCP-L2512D/);
      await page.locator('[data-accessories-section] [data-related-id="91"]').waitFor();
    }
  }
  if (phone && width <= 430) {
    const models = page.locator('#catalog-model a');
    const toggle = page.locator('[aria-controls="catalog-model"]');
    assert.equal(await models.count(), 2);
    assert.equal(await models.first().isVisible(), false);
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.ok(await models.first().isVisible() && await models.last().isVisible());
    await toggle.click();
    assert.equal(await models.first().isVisible(), false);
    await checkProductDock(page, width, height);
  }
  if (width === 390) {
    await page.setViewportSize({ width: height, height: width });
    await page.waitForSelector('html.tm-device-mobile-landscape');
    await columns(page, 1);
    await page.setViewportSize({ width, height });
    await page.waitForSelector('html.tm-device-mobile-portrait');
    await columns(page, 1);
  }
  if (phone && width === 390) {
    // The dock must also clear the assistant at the footer, including enlarged text.
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    const bar = page.locator('[data-mobile-sticky-cart].is-visible');
    await bar.waitFor();
    await checkAssistantClearance(page, '[data-mobile-sticky-cart].is-visible');
    await bar.evaluate(el => el.style.setProperty('min-height', '115px', 'important'));
    await checkAssistantClearance(page, '[data-mobile-sticky-cart].is-visible');
    await bar.evaluate(el => el.style.removeProperty('min-height'));
  }
  await page.locator('.jump-to-alternatives').click();
  await page.waitForFunction(() => {
    const top = document.querySelector('#alternativy h2').getBoundingClientRect().top;
    const headerBottom = document.querySelector('.tm-trust-bar').getBoundingClientRect().bottom;
    return location.hash === '#alternativy' && top >= headerBottom - 1 && top < innerHeight
      && !document.querySelector('[data-mobile-sticky-cart]').classList.contains('is-visible');
  });
  if (phone) {
    assert.equal(await page.locator('[data-ai-nudge]').isVisible(), false);
    assert.ok(await page.locator('.return-to-product').isVisible());
    const launcher = await page.locator('[data-ai-toggle]').boundingBox();
    const header = await page.locator('.tm-global-mobile-bar:visible').first().boundingBox();
    assert.ok(launcher.y >= header.y && launcher.y + launcher.height <= header.y + header.height);
    // Compare controls at their usable viewport position, not when scrolled behind the fixed header.
    const controls = page.locator('.comparison-button:visible, [data-more]:visible, .add-main:visible, .buy-now:visible');
    const y = await page.evaluate(() => scrollY);
    for (const control of await controls.all()) {
      await control.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const box = await control.boundingBox();
      assert.ok(box.y >= launcher.y + launcher.height, 'purchase controls clear the assistant');
      assert.ok(await control.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(rect.x + rect.width/2, rect.y + rect.height/2));
      }), 'purchase controls must be clickable');
      assert.deepEqual(await page.locator('[data-ai-toggle]').boundingBox(), launcher);
    }
    await page.evaluate(top => window.scrollTo({ top, behavior: 'instant' }), y);
    assert.equal(await page.locator('[data-mobile-sticky-add]').isVisible(), false);
  }
  const card = page.locator('[data-alternative-id="11"]');
  assert.match(await card.innerText(), /91,61/);
  assert.match(await page.locator('[data-alternative-id="14"]').innerText(), /Nižšia výťažnosť/);
  await card.locator('button').click();
  const drawer = page.locator('[data-add-cart-drawer]');
  await drawer.waitFor();
  assert.match(await drawer.locator('h2').innerText(), /TN-2421 čierny kompatibilný toner/);
  await drawer.getByText(/Do dopravy zdarma chýba 15,95/).waitFor();
  await amount(page, '.add-cart-pricebox strong', 1305);
  await drawer.locator('.add-cart-panel').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  await fits(drawer.locator('.add-cart-panel,.add-cart-meta,.add-cart-actions a'));
  if (phone && width <= 430) {
    assert.equal(await drawer.locator('.tm-drawer-benefits').isVisible(), false);
    assert.ok((await drawer.locator('.add-cart-panel').boundingBox()).height < height * .8);
    assert.equal(await page.locator('[data-ai-toggle]').isVisible(), false);
  }
  await drawer.getByRole('link', { name: 'Do košíka', exact: true }).click();
  const qty = page.locator('[data-cart-action="input"][data-sku="SKU-11"]');
  await qty.waitFor();
  assert.equal(await qty.inputValue(), '1');
  await page.locator('[data-cart-action="remove"][data-sku="SKU-11"]').click();
  await page.locator('[data-cart-empty]').waitFor();
  assert.equal(await page.locator('[data-cart-mobile-breakdown]').isVisible(), false);

  await page.goto(origin + '/__account_fixture_session');
  const order = page.locator('[data-account-order="701"]');
  assert.equal(await order.getByRole('heading').innerText(), '#312345');
  assert.equal(await page.locator('[data-account-order="700"]').getByRole('heading').innerText(), 'Objednávka');
  if (width === 390 || width === 1280) {
    const invoiceNavigation = page.waitForResponse(response => response.request().isNavigationRequest()
      && new URL(response.url()).pathname === '/ucet/faktury');
    await order.getByRole('link', { name: 'Faktúry k objednávke' }).click();
    const response = await invoiceNavigation;
    assert.equal(response.request().method(), 'GET');
    assert.equal(response.status(), 200);
    await page.getByRole('heading', { name: 'Faktúra INV-100' }).waitFor();
    assert.deepEqual([...new URL(page.url()).searchParams.keys()], ['ref']);
    assert.equal(await page.getByText('312345', { exact: true }).isVisible(), true);
    assert.equal(await page.getByText('701', { exact: true }).count(), 0);
    await page.reload();
    await page.getByRole('heading', { name: 'Faktúra INV-100' }).waitFor();
    await page.goto(origin + '/ucet/objednavky');
  }
  assert.match(await order.innerText(), /30,00/);
  await order.locator('[data-reorder-start]').click();
  const plan = order.locator('[data-reorder-preview]');
  await plan.waitFor();
  assert.match(await plan.innerText(), /4 ks × 13,05/);
  assert.match(await plan.innerText(), /Vyradený toner/);
  await fits(plan.locator('li,button'));
  await plan.locator('[data-reorder-cancel]').click();
  assert.equal(await plan.isVisible(), false);
  assert.equal(await page.evaluate(() => window.ToneryMaximCart.readCart().length), 0);
  await order.locator('[data-reorder-start]').click();
  await plan.locator('[data-reorder-confirm]').click();
  await qty.waitFor();
  assert.equal(await qty.inputValue(), '4');
  const compact = await page.locator('[data-cart-mobile-breakdown]').isVisible();
  assert.equal(compact, width <= 767);
  if (compact) await page.locator('[data-cart-mobile-breakdown] summary').click();
  else await page.locator('.order-tax summary').click();
  const cart = compact ? 'data-cart-breakdown-' : 'data-cart-';
  for (const [quantity, net, tax, gross] of [[4, 3183, 732, 3915], [2, 1910, 439, 2349]]) {
    if (quantity === 2) {
      const minus = page.locator('[data-cart-action="minus"][data-sku="SKU-11"]');
      await minus.click(); await minus.click();
    }
    assert.equal(await qty.inputValue(), String(quantity));
    await amount(page, '[' + cart + 'net]', net);
    await amount(page, '[' + cart + 'vat]', tax);
    await amount(page, '[' + cart + 'total]', gross);
  }
  if (compact) await checkAssistantClearance(page, '[data-cart-mobile-sticky]');
  await page.locator(compact ? '.cart-mobile-sticky-checkout' : '.checkout-button').click();
  await page.locator('[data-checkout-form]').waitFor();
  const next = page.locator('[data-checkout-next="delivery"]');
  if (await next.isVisible()) {
    const guide = page.locator('[data-checkout-mobile-guide]');
    if (await guide.isVisible()) {
    await guide.waitFor();
    const bounds = await guide.evaluate(el => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const { top, bottom } = el.getBoundingClientRect();
      return {
        headerEnd: Math.max(rect('.site-header').bottom, rect('.tm-trust-bar').bottom),
        top, bottom, contact: rect('[data-checkout-step="contact"]').top,
      };
    });
    assert.ok(bounds.top >= bounds.headerEnd, 'checkout progress clears the benefits bar');
    assert.ok(bounds.contact >= bounds.bottom, 'checkout progress clears the contact form');
    if (width === 390) {
      await page.locator('#email').fill('');
      await next.click();
      await page.waitForFunction(() => document.querySelector('#email.is-invalid')?.closest('label').getBoundingClientRect().top
        >= document.querySelector('[data-checkout-mobile-guide]').getBoundingClientRect().bottom);
    }
    }
    await page.locator('#email').fill('test@example.invalid');
    await page.locator('#phone').fill('0900123456');
    await next.click();
  }
  for (const [shipping, payment, net, tax, gross] of [
    ['dpd_courier', 'cod', 2325, 534, 2859],
    ['gls_courier', 'bank_prepaid', 2227, 512, 2739],
    ['dpd_pickup', 'gopay', 2146, 493, 2639],
  ]) {
    await selectCheckoutDeliveryAndPayment(page, shipping, payment);
    await amount(page, '[data-summary-total]', gross);
    if (compact) {
      assert.equal(cents(await page.locator('[data-mobile-total]').textContent()), gross);
      assert.equal(await page.locator('[data-mobile-submit-order]').isVisible(), false, 'opening the summary cannot bypass delivery or billing');
      assert.equal(await page.locator('[data-bar-next]').getAttribute('data-step'), 'delivery');
    }
    await amount(page, '[data-summary-net]', net);
    await amount(page, '[data-summary-vat]', tax);
  }
  await fits(page.locator('.checkout-summary .summary-line'));
}
async function checkDiscountJourney(page, origin, guest) {
  const coupon = { ok: true, code: "TEST7", percent: 7, scope: "compatible", discount: 2.14 };
  let points = 0;
  let lookups = 0;
  let valid = true;
  let unavailable = false;
  let releaseBenefits;
  const firstLookup = new Promise(resolve => { releaseBenefits = resolve; });
  const json = (route, body, status = 200) => route.fulfill({ status, json: body });
  await page.context().route("**/api/account/loyalty", async route => {
    lookups++;
    await firstLookup;
    if (unavailable) return json(route, {}, 503);
    return json(route, { ok: !guest, points, discountValue: points / 100 });
  });
  await page.context().route("**/api/coupon-active", route => { lookups++; return json(route, guest ? { ok: false } : coupon); });
  await page.context().route("**/api/coupon-validate", route => {
    assert.equal(route.request().postDataJSON().code, coupon.code);
    return json(route, valid ? coupon : { ok: false, code: coupon.code, reason: "Kupón už bol použitý." }, valid ? 200 : 400);
  });
  await page.context().route("**/api/cart-benefits", async route => {
    lookups++; await firstLookup;
    if (unavailable) return json(route, {}, 503);
    const body = route.request().postDataJSON();
    const code = body.enteredCode ?? (body.savedCoupon?.manual ? body.savedCoupon.code : undefined);
    const chosen = code ? (valid ? { ...coupon, manual: true } : { ok: false, code, manual: true, reason: "Kupón už bol použitý." }) : guest ? null : coupon;
    return json(route, { ok: true, customerId: guest ? 0 : 7, loyalty: { ok: !guest, points, discountValue: points / 100, paperReward: null }, coupon: chosen });
  });
  if (guest) await page.context().clearCookies();
  await page.evaluate(() => {
    sessionStorage.removeItem("tm_header_account_v1"); sessionStorage.removeItem("tm_cart_benefits_v1");
    for (const key of ["tm_cart_v1", "tm_coupon_v1", "tm_loyalty_apply"]) localStorage.removeItem(key);
  });
  const product = origin + productPath + "51";
  const drawer = page.locator("[data-add-cart-summary]");
  const buy = async qty => {
    if (page.url() !== product) await page.goto(product);
    await page.locator("[data-qty]").fill(String(qty));
    await page.locator("[data-add-main]").click();
    await drawer.waitFor();
  };
  const checkDrawer = async (tab = page) => {
    const summary = tab.locator("[data-add-cart-summary]");
    await summary.getByText(/Do dopravy zdarma chýba 0,63/).waitFor();
    for (const [label, price] of [["Tovar pred zľavami", 4068], ["Množstevná / sadová zľava", -1017], ["Kupónová zľava 7 %", -214], ["Spolu za tovar", 2837]]) {
      assert.equal(cents(await summary.locator("div").filter({ has: tab.getByText(label, { exact: true }) }).locator("strong").textContent()), price);
    }
    assert.equal(await summary.locator("p.is-free").count(), 0);
    await fits(summary.locator("div,p"));
  };
  await page.goto(product);
  await page.locator("[data-add-main]").waitFor();
  if (await page.locator("#tm-cookie-reject").isVisible()) await page.locator("#tm-cookie-reject").click();
  assert.equal(lookups, 0, "Browsing a product must not load cart benefits");
  await buy(4);
  await drawer.getByText("Doprava zdarma od 29 € po zľavách").waitFor();
  assert.match(await drawer.innerText(), /Pred osobnými zľavami\s+30,51/);
  assert.doesNotMatch(await drawer.innerText(), /overujeme|Skúsiť znova/);
  assert.equal(await drawer.locator("p.is-free").count(), 0);
  releaseBenefits();
  if (guest) {
    await drawer.getByText("Dopravu máte zdarma", { exact: true }).waitFor();
    assert.match(await drawer.innerText(), /30,51/);
  } else await checkDrawer();

  await page.getByRole("link", { name: "Do košíka", exact: true }).click();
  await page.locator('[data-cart-action="input"]').first().waitFor();
  const compact = await page.locator("[data-cart-mobile-breakdown]").isVisible();
  const total = compact ? "[data-cart-breakdown-total]" : "[data-cart-total]";
  let otherProductTab;
  if (guest) {
    await amount(page, total, 3051);
    otherProductTab = await page.context().newPage();
    await otherProductTab.goto(product);
    await otherProductTab.locator("[data-add-main]").waitFor();
    const form = page.locator("[data-cart-coupon-box]:visible");
    await form.locator("[data-coupon-toggle]").click();
    await form.locator("[data-coupon-input]").fill(coupon.code);
    await form.locator("[data-coupon-apply]").click();
  }
  await amount(page, total, 2837);
  // Check the actual cart progress label after discounts, not the former hidden copy in the arrival tile.
  const freight = page.locator("[data-cart-a2-progress-title]:visible");
  await freight.waitFor();
  assert.match(await freight.innerText(), /Do dopravy zdarma chýba 0,63\s*€/);
  assert.match(await page.locator("[data-order-saving]:visible").innerText(), /12,31/);
  assert.equal(await page.locator(".order-account[data-guest-perks]").isVisible(), guest);
  assert.equal(await page.locator(".order-account[data-member-perks]").isVisible(), !guest);
  if (compact) {
    await page.locator("[data-cart-mobile-breakdown] summary").click();
    const lines = page.locator("[data-cart-breakdown-discounts]");
    assert.match(await lines.innerText(), /Kupónová zľava 7 %\s*-2,14/);
    assert.match(await lines.innerText(), /sadová zľava\s*-10,17/);
  }
  if (guest) {
    await page.locator('[data-cart-action="minus"]').first().click();
    await amount(page, total, 2554);
    await otherProductTab.locator("[data-add-main]").click();
    await checkDrawer(otherProductTab);
    await otherProductTab.close();
  } else {
    points = 24;
    await page.evaluate(() => sessionStorage.removeItem("tm_cart_benefits_v1"));
    await page.reload();
    await amount(page, total, 2813);
    await page.locator("[data-loyalty-toggle]:visible").uncheck();
  }
  await amount(page, total, 2837);
  await page.locator(compact ? ".cart-mobile-sticky-checkout" : ".checkout-button").click();
  await page.locator("[data-checkout-form]").waitFor();
  const next = page.locator('[data-checkout-next="delivery"]');
  {
    await next.waitFor();
    await page.locator("#email").fill("test@example.invalid");
    await page.locator("#phone").fill("0900123456");
    await next.click();
    await page.locator('[data-checkout-step="delivery"].is-active').waitFor();
  }
  await selectCheckoutDeliveryAndPayment(page, "dpd_pickup", "gopay");
  await amount(page, "[data-summary-coupon]", -214);
  await amount(page, "[data-summary-shipping]", 290);
  await amount(page, "[data-summary-total]", 3127);
  if (guest) {
    valid = false;
    unavailable = true;
    await page.evaluate(() => sessionStorage.removeItem("tm_cart_benefits_v1"));
    await page.goto(origin + "/kosik");
    const status = page.locator("[data-cart-benefits-status]");
    await status.getByText(/Osobné zľavy sa nepodarilo overiť/).waitFor();
    assert.match(await page.locator("[data-cart-a2-progress-caption]:visible").innerText(), /osobné zľavy neoverené/);
    assert.doesNotMatch(await freight.innerText(), /^(?:Dopravu máte zdarma|Doprava zadarmo)/i);
    assert.equal(await page.locator("[data-order-saving]:visible").count(), 0);
    unavailable = false;
    await status.getByRole("button", { name: "Skúsiť znova" }).click();
    await amount(page, total, 3051);
    assert.match(await page.locator("[data-coupon-message]:visible").innerText(), /použitý/);
  }
}

// The desktop checkout must not observe or update the hidden mobile guide.
// Exercise the real CSS breakpoint and verify that the guide resumes correct
// placement on mobile and stops updating when returning to desktop.
async function checkCheckoutGuideResize(page, width, height) {
  const guide = page.locator("[data-checkout-mobile-guide]");
  await guide.waitFor({ state: "attached" });
  assert.equal(await guide.isVisible(), false);
  assert.deepEqual(await guide.evaluate(el => [
    el.style.getPropertyValue("--checkout-mobile-guide-top"),
    document.documentElement.style.getPropertyValue("--checkout-mobile-guide-height"),
  ]), ["", ""], "hidden desktop guide must not measure or write mobile offsets");

  try {
    for (const mobileWidth of [390, 430]) {
      await page.setViewportSize({ width: mobileWidth, height: 844 });
      await guide.waitFor({ state: "visible" });
      await page.waitForFunction(() => {
        const guide = document.querySelector("[data-checkout-mobile-guide]");
        const header = document.querySelector(".checkout-page .site-header");
        if (!guide || !header) return false;
        const bounds = guide.getBoundingClientRect();
        const headerEnd = Math.max(header.getBoundingClientRect().bottom,
          header.querySelector(".tm-trust-bar")?.getBoundingClientRect().bottom || 0);
        return bounds.height > 0 && bounds.top >= headerEnd - 1
          && guide.style.getPropertyValue("--checkout-mobile-guide-top") === Math.ceil(headerEnd) + "px"
          && document.documentElement.style.getPropertyValue("--checkout-mobile-guide-height") === Math.ceil(bounds.height) + "px";
      });
    }
  } finally {
    await page.setViewportSize({ width, height });
  }
  await guide.waitFor({ state: "hidden" });
  // Leave the desktop layout and checkout totals intact; no 0px height rewrite.
  assert.ok(parseInt(await page.evaluate(() => document.documentElement.style.getPropertyValue("--checkout-mobile-guide-height")), 10) > 0);
  await amount(page, "[data-summary-total]", 3127);
}

async function checkSearchWarmup(page, origin, interruptFirst) {
  const warmUrl = origin + '/api/smart-search?q=__tm_warm__';
  if (interruptFirst) {
    // Hold the first warmup until the browser leaves the document, as on a slow connection.
    await page.addInitScript(url => {
      const original = window.fetch;
      window.fetch = function (input, options) {
        if (typeof input === 'string' && new URL(input, location.href).href === url) {
          options?.signal?.addEventListener('abort', () => sessionStorage.setItem('testInterruptedWarmup', 'yes'), { once: true });
        }
        return original.call(this, input, options);
      };
    }, warmUrl);
    await page.route(warmUrl, () => {});
    await Promise.all([page.waitForRequest(warmUrl, { timeout: 15000 }), page.goto(origin)]);
    await page.goto('about:blank');
    await page.unroute(warmUrl);
  }
  const [response] = await Promise.all([
    page.waitForResponse(res => res.url() === warmUrl && res.request().method() === 'GET', { timeout: 15000 }),
    page.goto(origin),
  ]);
  if (interruptFirst) assert.equal(await page.evaluate(() => sessionStorage.getItem('testInterruptedWarmup')), 'yes');
  assert.equal(response.status(), 200);
  assert.equal((await response.json()).warmed, true);
  await page.waitForFunction(() => Number(sessionStorage.getItem('tm_smart_search_warmed_at_v1')) > 0);
  const found = await page.evaluate(async () => {
    const response = await fetch('/api/smart-search?q=TN-2421');
    const data = await response.json();
    return response.ok && data.ok && (data.products.length > 0 || data.productGroups.length > 0);
  });
  assert.equal(found, true, 'A real product query works after the search index is ready');
}

async function checkAdvisorHint(browser, origin, mobile) {
  const width = mobile ? 390 : 1280;
  const height = 844;
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
  try {
    await context.route(url => url.origin !== origin, route => route.abort());
    const page = await context.newPage();
    await page.clock.install();
    await page.goto(origin);
    await page.locator('[data-ai-sales-assistant][data-ready="1"]').waitFor({ state: 'attached' });
    const hint = page.locator('[data-ai-nudge]');
    await page.clock.runFor(8100);
    assert.equal(await hint.isVisible(), false, 'consent takes priority over the hint');
    await page.locator('#tm-cookie-reject').click();
    await page.clock.runFor(8100);
    await hint.waitFor({ state: 'visible' });
    const launcher = page.locator('[data-ai-toggle]');
    const box = await launcher.boundingBox();
    const tip = await hint.boundingBox();
    assert.ok((mobile ? tip.x >= box.x + box.width && tip.x + tip.width <= width - 88 : tip.x + tip.width <= box.x) && tip.y < box.y + box.height && tip.y + tip.height > box.y);
    const cookies = page.locator('#tm-cookie-floating');
    if (mobile) {
      assert.equal(box.width, box.height);
      assert.equal(await cookies.isVisible(), false);
      await page.locator('[data-ai-nudge-close]').click();
      assert.equal(await page.locator('[data-ai-panel]').isVisible(), false);
      // Closing the assistant restores focus to its launcher. The next action must remain usable.
      const cards = page.locator('.home-cards');
      await launcher.waitFor({ state: 'visible' });
      await launcher.focus();
      await cards.locator('a[href="/firemna-tlac"]').evaluate(action => {
        window.scrollTo({ top: scrollY + action.getBoundingClientRect().top - innerHeight + 62, behavior: 'instant' });
      });
      await page.clock.runFor(250);
      assert.ok(await launcher.isVisible(), 'scrolling over links must not hide the advisor');
      assert.deepEqual(await launcher.boundingBox(), box);
      for (const selector of ['.tm-mobile-menu-button','.tm-mobile-logo-link','.tm-mobile-actions']) {
        const control = await page.locator(selector + ':visible').first().boundingBox();
        assert.ok(control.x >= box.x + box.width, selector + ' clears the left tab');
      }
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await launcher.waitFor({ state: 'visible' });
    } else {
      const left = await cookies.boundingBox();
      assert.ok(left.x === 0 && Math.abs(left.y - box.y) < 1);
      assert.ok(box.y > height * .75 && Math.abs(box.x + box.width - width) < 1);
      await page.clock.runFor(8100);
    }
    assert.equal(await hint.isVisible(), false);
    await page.goto(origin + '/poradna');
    await page.clock.runFor(8100);
    assert.equal(await hint.isVisible(), false, 'one impression across pages');
    await launcher.click();
    assert.equal(await page.locator('[data-ai-panel]').isVisible(), true);
    await page.locator('[data-ai-close]').click();
    await page.clock.runFor(8100);
    assert.equal(await hint.isVisible(), false, 'closing chat never re-arms the hint');
  } finally { await context.close(); }
}

async function verifyEngine(origin, engine, configurations, options) {
  const browser = await engine.launch(options);
  try {
    await checkAdvisorHint(browser, origin, true);
    await checkAdvisorHint(browser, origin, false);
    await checkDescriptionWithoutScript(browser, origin);
    for (const layout of configurations) {
      const [width, height, touch] = layout;
      console.log(`${engine.name()} ${width}×${height} START`);
      const context = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch, reducedMotion: 'reduce' });
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      const unexpected = [];
      page.on('pageerror', err => {
        console.error(`PAGE ERROR [${page.url()}]: ${err.message}`);
        unexpected.push(err.message);
      });
      const purchaseRoutes = ['/api/order-create', '/api/gopay-create'];
      await context.route(url => url.origin !== origin || purchaseRoutes.includes(url.pathname), route => {
        const url = new URL(route.request().url());
        if (url.origin === origin) unexpected.push(url.pathname);
        return route.abort();
      });
      try {
        if ([320, 390, 768, 1280].includes(width)) {
          // Account sign-in and consent must not change the shopping fixture's state.
          const accountContext = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch, reducedMotion: 'reduce' });
          await accountContext.route(url => url.origin !== origin || purchaseRoutes.includes(url.pathname), route => {
            const url = new URL(route.request().url());
            if (url.origin === origin) unexpected.push(url.pathname);
            return route.abort();
          });
          const accountPage = await accountContext.newPage();
          accountPage.setDefaultTimeout(8000);
          accountPage.on('pageerror', err => {
            console.error(`PAGE ERROR [${accountPage.url()}]: ${err.message}`);
            unexpected.push(err.message);
          });
          try { await checkAccountNavigation(accountPage, origin, layout); }
          finally { await accountContext.close(); }
        }
        await checkSearchWarmup(page, origin, width === 390);
        await checkCameraPromotion(page, origin, width, touch);
        if (width === 390) {
          await verifyLiveCamera(page, origin, engine.name() === 'chromium');
          await verifyMobileLabel(page, origin);
        }
        await checkLayout(page, origin, layout);
        if (width === 390 || width === 1280) await checkDiscountJourney(page, origin, width === 390);
        if (width === 1280) await checkCheckoutGuideResize(page, width, height);
        assert.deepEqual(unexpected, []);
        console.log(`${engine.name()} ${width}×${height} OK: alternatives, cart, reorder, VAT and checkout`);
      } catch (error) {
        throw new Error(`${width}×${height}, ${page.url()}: ${error.message}`, { cause: error });
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
}

export async function verifyResponsivePurchase(origin) {
  const { chromium, firefox, webkit } = await import(process.env.TM_PLAYWRIGHT_MODULE || 'playwright');
  const selected = process.env.TM_RESPONSIVE_ENGINE || 'all';
  assert.ok(['all', 'chromium', 'webkit', 'firefox'].includes(selected), 'Unknown responsive test engine: ' + selected);
  if (selected === 'all' || selected === 'chromium') {
    const camera = await chromiumLabelCamera();
    try {
      await verifyEngine(origin, chromium, layouts, { args: camera.args, executablePath: process.env.TM_CHROMIUM_PATH });
    } finally { await camera.close(); }
  }
  if (selected === 'all' || selected === 'webkit') {
    await verifyEngine(origin, webkit, layouts.filter(([width]) => [390, 844, 1280].includes(width)), {});
  }
  if (selected === 'all' || selected === 'firefox') await verifyFirefoxLabels(firefox, origin);
}

