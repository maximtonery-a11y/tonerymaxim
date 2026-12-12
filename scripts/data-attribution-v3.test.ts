import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateContributionProfit} from '../src/lib/profit-engine-v2.ts';
import {attributionEngineV3,attributionSummary} from '../src/lib/attribution-engine-v3.ts';
import {normalizeMerchantSnapshot,syncMerchantApi} from '../src/lib/merchant-api.ts';

const economics:any={product_id:'101',woo_id:'101',sku:'W1420A',merchant_id:'101',purchase_price_used:8,purchase_price_source:'abix'};
test('Profit Engine V2 počíta príspevkový zisk bez miešania DPH',()=>{const out=calculateContributionProfit({revenueWithVat:24.6,adCostEur:1.5,items:[{productId:'101',quantity:1}],economics:new Map([['101',economics]]),vatRate:.23,variableCostEur:.5,clickToOrderRate:.1});assert.equal(out.revenueNoVat,20);assert.equal(out.grossProfitEur,11.5);assert.equal(out.contributionProfitEur,10);assert.equal(out.breakEvenCpaEur,11.5);assert.equal(out.breakEvenCpcEur,1.15);assert.equal(out.costCoverage,'REAL')});
test('Profit Engine označí chýbajúcu nákupnú cenu a nevymyslí ju',()=>{const out=calculateContributionProfit({revenueWithVat:12.3,adCostEur:1,items:[{productId:'missing',quantity:1}],economics:new Map(),vatRate:.23});assert.equal(out.costCoverage,'MISSING');assert.deepEqual(out.missingProductIds,['missing'])});

const base={sessionId:'s1',visitorId:'v1',owner:false,device:'mobile',source:'google',country:'SK',region:'',city:'',language:'sk',viewport:'390x800',userAgent:'Chrome',referrer:''};
const events:any[]=[
 {...base,type:'pageview',ts:'2026-08-24T12:00:00.000Z',path:'/oem/w1420a',meta:{utm_source:'google',utm_medium:'cpc',utm_campaign:'W1420A','gclid':'click-1',campaign_id:'123',ad_group_id:'456',ad_id:'789',keyword_id:'321',product_id:'101'}},
 {...base,type:'add_to_cart',ts:'2026-08-24T12:01:00.000Z',path:'/produkt/w1420a',product:'101',meta:{item_id:'101'}},
 {...base,type:'checkout_start',ts:'2026-08-24T12:02:00.000Z',path:'/pokladna',meta:{}},
 {...base,type:'order_complete',ts:'2026-08-24T12:03:00.000Z',path:'/platba-dokoncena',value:24.6,meta:{order_number:'TM1',item_id:'101',item_ids:'101:1'}},
];
test('Attribution V3 zachová stabilné Google ID a presnú cestu po objednávku',()=>{const learning:any[]=[{productId:'101',clicks:10,purchases:2,costEur:5}],rows=attributionEngineV3(events,learning,[economics] as any);assert.equal(rows.length,1);assert.equal(rows[0].campaign.campaignId,'123');assert.equal(rows[0].campaign.adGroupId,'456');assert.equal(rows[0].campaign.adId,'789');assert.equal(rows[0].confidence,'EXACT');assert.equal(rows[0].order.number,'TM1');assert.equal(rows[0].steps.at(-1)?.type,'order_complete');assert.equal(attributionSummary(rows).attributionCoverage,1)});

test('Merchant normalizácia rozlíši zamietnuté a obmedzené produkty',()=>{const out=normalizeMerchantSnapshot('55',[{name:'accounts/55/products/sk~SK~101',productStatus:{itemLevelIssues:[{code:'price_mismatch',severity:'DISAPPROVED',title:'Price mismatch'},{code:'image',severity:'LIMITED',title:'Image issue'}]}}],[{statistics:{approvedCount:'100',pendingCount:'2',disapprovedCount:'3'}}],[]);assert.equal(out.approved,100);assert.equal(out.disapproved,3);assert.equal(out.limited,1);assert.equal(out.issues[0].offerId,'101')});

test('Merchant API používa iba OAuth a read-only v1 list endpointy',async()=>{const calls:string[]=[];const fetcher:any=async(input:any)=>{const url=String(input);calls.push(url);if(url.includes('oauth2.googleapis.com'))return new Response(JSON.stringify({access_token:'token'}),{status:200});if(url.includes('/products/v1/'))return new Response(JSON.stringify({products:[]}),{status:200});if(url.includes('/issueresolution/v1/'))return new Response(JSON.stringify({aggregateProductStatuses:[]}),{status:200});return new Response(JSON.stringify({accountIssues:[]}),{status:200})};const out=await syncMerchantApi({GOOGLE_MERCHANT_CENTER_ID:'55',GOOGLE_MERCHANT_CLIENT_ID:'id',GOOGLE_MERCHANT_CLIENT_SECRET:'secret',GOOGLE_MERCHANT_REFRESH_TOKEN:'refresh'},fetcher);assert.equal(out.configured,true);assert.ok(calls.some(x=>x.includes('/products/v1/accounts/55/products')));assert.ok(calls.some(x=>x.includes('/issueresolution/v1/accounts/55/aggregateProductStatuses')));assert.equal(calls.some(x=>/productInputs:(insert|patch)|DELETE/.test(x)),false)});


import { purchaseMeasurement } from '../src/lib/purchase-measurement.ts';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const testItem = { id: '123', sku: 'TN-TEST', name: 'Test toner', price: 12.30, qty: 1, product_type_key: 'compatible' };
const testOrder = { orderNumber: 'TEST-001', currency: 'EUR', cart: [testItem], total: 17.40, shippingPrice: 3.90, paymentPrice: 1.20 };
test('Google purchase uses merchandise after discounts, matches item revenue and keeps transport and tax separate', () => {
  const order = purchaseMeasurement(testOrder);
  assert.equal(order.value, 10);
  assert.equal(order.shipping, 3.17);
  assert.equal(order.tax, 3.25);
  assert.equal(order.items[0].price, 10);
  const mixed = purchaseMeasurement({ ...testOrder, cart: [{ ...testItem, qty: 2 }, { ...testItem, qty: 1, sku: 'OEM', product_type_key: 'original' }],
    total: 35.82, shippingPrice: 3.9, paymentPrice: 0, coupon: { ok: true, code: 'TEST', scope: 'compatible', percent: 10, discount: 2.21 }, loyaltyDiscount: 0.31 });
  const revenue = mixed.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  assert.equal(Math.round(revenue * 100), Math.round(mixed.value * 100));
  assert.ok(mixed.items[1].price > mixed.items[0].price);
  assert.equal(Math.round((mixed.value + mixed.shipping + mixed.tax) * 100), 3582);
  const exit = purchaseMeasurement({ ...testOrder, paymentPrice: 0, shippingPrice: 0, total: 23.37,
    exitDiscount: 1.23, cart: [testItem, { ...testItem, id: '124', sku: 'OEM', product_type_key: 'original' }] });
  assert.equal(exit.value, 19);
  assert.deepEqual(exit.items.map(x => x.price), [9, 10]);
});

test('A consented, verified receipt starts Google immediately and retries only unprocessed purchases on reload', () => {
  const internal: any[] = [];
  const memory = new Map<string, string>();
  const storage = { getItem: (key:string) => memory.get(key), setItem: (key:string, value:string) => memory.set(key, value) };
  const tag = readFileSync(new URL('../public/tm-google-tags.js', import.meta.url), 'utf8');
  const client = readFileSync(new URL('../public/tm-ecommerce.js', import.meta.url), 'utf8');
  function load() {
    const scripts: string[] = [];
    const events = new EventTarget();
    const window: any = {
      addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
      localStorage: storage, setTimeout: () => 1, clearTimeout() {},
      tmTrackAnalytics: (...args:any[]) => internal.push(args)
    };
    const document = {
      readyState: 'complete', currentScript: { dataset: { googleTagId: 'G-TEST' } },
      referrer: 'https://gate.gopay.com/pay', createElement: () => ({}),
      head: { appendChild: (element: { src: string }) => scripts.push(element.src) }
    };
    const context = { window, document, location: { pathname: '/platba-dokoncena' }, localStorage: storage, URL };
    runInNewContext(tag, context);
    runInNewContext(client, context);
    return {
      scripts,
      purchases: () => window.dataLayer.filter((entry:any) => entry[0] === 'event' && entry[1] === 'purchase'),
      consent: () => events.dispatchEvent(new CustomEvent('tm:cookies', { detail: { analytics: true } })),
      track: (receipt: unknown) => window.tmTrackPurchase('TEST-001', { cart: testOrder.cart }, 17.40, receipt)
    };
  }
  const receipt = purchaseMeasurement(testOrder);
  const first = load();
  first.track(receipt);
  assert.equal(first.purchases().length, 0);
  assert.equal(first.scripts.length, 0);
  assert.equal(internal[0][1].value, 17.40);

  memory.set('tm_cookie_consent_v10', '{"analytics":true}');
  first.consent();
  first.track(receipt);
  assert.deepEqual(first.scripts, ['https://www.googletagmanager.com/gtag/js?id=G-TEST']);
  assert.equal(first.purchases().length, 1);
  assert.equal(memory.has('tm_ga4_purchase_TEST-001'), false);

  const retried = load();
  retried.track({ ...receipt, transaction_id: 'INVALID' });
  assert.equal(retried.purchases().length, 0);
  assert.equal(retried.scripts.length, 0);
  retried.track(receipt);
  const payload = retried.purchases()[0][2];
  assert.equal(payload.value, 10);
  assert.equal(payload.currency, 'EUR');
  assert.equal(payload.transaction_id, 'TEST-001');
  payload.event_callback();

  const reopened = load();
  reopened.track(receipt);
  assert.equal(reopened.purchases().length, 0);
  assert.equal(reopened.scripts.length, 0);
  assert.equal(internal.length, 1);
});

test('Only a payment gateway return on the receipt page ignores the referral', () => {
  const source = readFileSync(new URL('../public/tm-google-tags.js', import.meta.url), 'utf8');
  function config(referrer:string, pathname:string) {
    const calls: any[] = [];
    const win = { gtag: (...args:any[]) => calls.push(args), addEventListener() {}, localStorage: { getItem: () => '{"analytics":true}' } };
    runInNewContext(source, { window: win, document: { currentScript: { dataset: { googleTagId: 'G-TEST' } }, referrer }, location: { pathname }, URL });
    return calls.find(call => call[0] === 'config')[2];
  }
  for (const host of ['checkout.gopay.com','gate.gopay.cz','gate.gopay.com']) assert.equal(config('https://' + host + '/pay', '/platba-dokoncena').ignore_referrer, true);
  assert.equal(config('https://checkout.gopay.com.example.org/', '/platba-dokoncena').ignore_referrer, undefined);
  assert.equal(config('https://www.google.sk/', '/platba-dokoncena').ignore_referrer, undefined);
  assert.equal(config('https://checkout.gopay.com/', '/produkty').ignore_referrer, undefined);
});

test('Receipt and subsequent pages never include payment parameters in GA4 URLs', () => {
  const tag = readFileSync(new URL('../public/tm-google-tags.js', import.meta.url), 'utf8');
  const origin = 'https://www.tonerymaxim.sk';
  const clean = origin + '/platba-dokoncena';
  const receipt = clean + '/?id=1001&access=TEST_ONLY#fragment';
  function config(href:string, referrer:string) {
    const calls: any[] = [];
    const location = new URL(href);
    const window = { gtag: (...args:any[]) => calls.push(args), addEventListener() {}, localStorage: { getItem: () => '{"analytics":true}' } };
    runInNewContext(tag, { window, document: { currentScript: { dataset: { googleTagId: 'G-TEST' } }, referrer }, location, URL });
    assert.equal(location.href, href);
    assert.equal(calls.filter(call => call[0] === 'config').length, 1);
    return calls.find(call => call[0] === 'config')[2];
  }
  for (const ref of ['https://checkout.gopay.com/', 'https://gate.gopay.com/', 'https://gate.gopay.cz/']) {
    const result = config(receipt,ref);
    assert.equal(result.page_location,clean);
    assert.equal(result.ignore_referrer,true);
    assert.equal(result.send_page_view,true);
  }
  assert.equal(config(clean + '?order=TEST&method=cod','').page_location,clean);
  assert.equal(config(receipt,'https://www.google.sk/').ignore_referrer,undefined);
  assert.equal(config(receipt,receipt).page_referrer,clean);
  const product = origin + '/produkt/test?gclid=TEST_CLICK&utm_source=google';
  const next = config(product,receipt);
  assert.equal(next.page_referrer,clean);
  assert.equal(next.page_location,undefined);
  assert.equal(next.ignore_referrer,undefined);
  assert.equal(config(product,'https://external.example/platba-dokoncena').page_referrer,undefined);
  assert.equal(config(product,'https://www.google.sk/').page_referrer,undefined);
  assert.equal(config(receipt,'bad URL').page_location,clean);
});
