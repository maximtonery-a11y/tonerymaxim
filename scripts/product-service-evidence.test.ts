import { readFileSync } from "node:fs";
import { buildHeurekaFeed } from "../src/lib/heureka-feed.ts";
import assert from 'node:assert/strict';
import test from 'node:test';
import { chipEvidence, deriveChipEvidence, displayChip, hpPlusRestriction, supplierCurrentChipGuarantee } from '../src/lib/product-chip.ts';
import { offerFacts, packContents } from '../src/lib/catalog-offer-facts.ts';
import { productSpecifications } from '../src/lib/product-information.ts';
import { getDispatchMessage, shippingWindow, estimatedBackorderDispatchDate, backorderDispatchLabel } from '../src/scripts/dispatch-message.js';
import { productDelivery } from '../src/lib/product-delivery.ts';
import { buildAiProductFeed } from '../src/lib/ai-product-feed.ts';
import { buildGptCatalog } from '../src/lib/gpt-catalog.ts';
import { buildChatGptProductFeed } from '../src/lib/chatgpt-product-feed.ts';
import { productJsonLd } from '../src/lib/seo.ts';

const origin = 'https://www.tonerymaxim.sk';
const stamp = '2026-12-23T12:00:00Z';
const w = shippingWindow(new Date(stamp));
const hp = {
  id: 101, sku: 'FIXTURE-219X', slug: 'fixture-219x-cmyk',
  name: 'HP 219X CMYK kompatibilná sada tonerov (4 ks)', product_type_key: 'compatible',
  product_brand: 'HP', color: 'CMYK', price: 99, stock_status: 'instock', stock_quantity: null,
  image: origin + '/images/example.jpg', images: [origin + '/images/example.jpg'],
  oem_codes: 'W2190X W2191X W2192X W2193X',
  capacity: 'Čierna: 3200 strán; Azúrová: 2500 strán; Purpurová: 2500 strán; Žltá: 2500 strán',
  description: 'Sada pre vybrané tlačiarne HP.', description_html: '<p>Vyhotovenie: s čipom.</p>',
} as any;

test('chip: full description evidence survives a compact cache; unknown, conflicts, alternative FAQ and invisible attributes do not assert inclusion', () => {
  assert.equal(deriveChipEvidence(hp).value, 'S čipom');
  const compact = { ...hp, description_html: undefined, catalog_chip_evidence: deriveChipEvidence(hp) };
  assert.equal(displayChip(compact)?.label, 'S ČIPOM');
  assert.equal(chipEvidence(compact).value, 'S čipom');
  assert.equal(deriveChipEvidence({...hp, description_html:'<p>Kompatibilná sada.</p><p>S čipom.</p>'}).value,'S čipom');
  assert.equal(deriveChipEvidence({...hp, description_html: 'Niektoré tonery môžu byť s čipom alebo bez čipu.'}).value, '');
  assert.equal(deriveChipEvidence({...hp, catalog_chip:'Bez čipu'}).value, '');
  assert.equal(deriveChipEvidence({...hp, description_html: 'Bez čipu.'}).value, 'Bez čipu');
  assert.equal(deriveChipEvidence({...hp, description_html: '', attributes: [{name:'Čip', visible:false, options:['S čipom']}]}).value, '');
  assert.equal(deriveChipEvidence({...hp, description_html: '', attributes: [{name:'Čip', options:['S OEM čipom']}]}).value,'S OEM čipom');
  assert.equal(deriveChipEvidence({...hp, name:'HP 219X CMYK kompatibilná sada optických valcov (4 ks)'}).value,'');
  assert.equal(hpPlusRestriction(hp), '');
  assert.equal(hpPlusRestriction({...hp, product_type_key:'original'}), '');
});

test('each exact HP, Canon and Brother CMYK component is mapped to its correct capacity, never invent a missing component', () => {
  const canon = {...hp, name:'Canon CRG-075H CMYK kompatibilná sada tonerov (4 ks)', oem_codes:'CRG-075HBK, CRG-075HC, CRG-075HY, CRG-075HM'};
  const brother = {...hp, name:'Brother TN-627 CMYK kompatibilná sada tonerov (4 ks)', oem_codes:'TN-627BK, TN-627C, TN-627Y, TN-627M', capacity:'BK: 7 600 strán; C/M/Y: 5 900 strán'};
  assert.deepEqual(productSpecifications(hp).yields.map(y=>y.code), ['W2190X','W2191X','W2193X','W2192X']);
  assert.deepEqual(productSpecifications(canon).yields.map(y=>y.code), ['CRG-075HBK','CRG-075HC','CRG-075HM','CRG-075HY']);
  assert.deepEqual(productSpecifications(brother).yields.map(y=>[y.code,y.pages.replace(/\s/g,'')]), [['TN-627BK','7600'],['TN-627C','5900'],['TN-627M','5900'],['TN-627Y','5900']]);
  assert.match(packContents(brother), /Purpurová TN-627M/);
  assert.equal(packContents({...brother,oem_codes:'TN-627BK, TN-627C, TN-627Y'}), '');
  assert.equal(packContents({...brother,name:'Brother TN-627 CMYK kompatibilná sada valcov (4 ks)'}), '');
  assert.equal(packContents({...hp,oem_codes:'W2190X W2191A W2192X W2193X'}), '');
});

test('SK cut-off and Christmas / Easter: actual working dates, no invented dates for other stock states', () => {
  assert.equal(w.dispatchDate, '2026-12-23');
  assert.equal(w.productEta, 'Odhad doručenia 28. 12. – 29. 12. · do boxu / na výdajné miesto / kuriérom na adresu');
  assert.equal(w.arrivalFrom, '2026-12-28');
  assert.equal(w.arrivalTo, '2026-12-29');
  const after = shippingWindow(new Date('2026-12-23T14:01:00Z'));
  assert.deepEqual([after.dispatchDate,after.arrivalFrom,after.arrivalTo],['2026-12-28','2026-12-29','2026-12-30']);
  assert.equal(shippingWindow(new Date('2026-04-02T14:00:00Z')).dispatchDate,'2026-04-07');
  assert.equal(productDelivery(hp,w).dispatchDate,w.dispatchDate);
  assert.equal(productDelivery({...hp, stock_quantity:0},w).dispatchDate,'');
  assert.match(productDelivery({...hp, stock_status:'outofstock'},w).deliveryEstimate,/3–10/);
  for (const stock_status of ['preorder','']) assert.equal(productDelivery({...hp,stock_status},w).deliveryEstimate,'');
});

test('feeds share verified chip, exact components, stock estimates, support; date changes while stable price and SKU remain', async () => {
  const json = productJsonLd(origin,hp);
  const props = json.additionalProperty as any[];
  assert.ok(props.some(x=>x.name==='Čip'&&x.value==='S čipom'));
  assert.ok(offerFacts(hp).some(x=>x.name==='Obsah sady'&&x.value.includes('W2193X')));
  const xml = buildAiProductFeed([hp],stamp,w);
  const full = await buildGptCatalog([hp],stamp,w);
  const merchant = buildChatGptProductFeed([hp],w);
  assert.match(xml, /<tm:chip>S čipom<\/tm:chip>/);
  assert.match(xml, /<tm:estimated_dispatch_date>2026-12-23<\/tm:estimated_dispatch_date>/);
  assert.match(xml, /W2193X/);
  assert.match(full.body, /estimated_dispatch_date/);
  for (const data of [full.body,merchant.body]) {
    assert.match(data,/S čipom/);
    assert.match(data,/2026-12-23/);
    assert.match(data,/W2193X/);
    assert.match(data,/FIXTURE-219X/);
    assert.match(data,/99\.00/);
  }
  const after = shippingWindow(new Date('2026-12-23T14:01:00Z'));
  assert.notEqual(buildChatGptProductFeed([hp],after).body, merchant.body);
  const off = buildAiProductFeed([{...hp,stock_quantity:0}],stamp,w);
  assert.match(off, /<tm:estimated_dispatch_date>2027-01-05<\/tm:estimated_dispatch_date>/);
  assert.match(off, /3–10/);
});

test('GLS: skladom do 15:00 vrátane, zvoz aj doručenie podľa dátumu', () => {
  for (const [local, dispatch, from, to] of [
    ['2026-12-18T15:00', '2026-12-18', '2026-12-21', '2026-12-22'],
    ['2026-12-18T15:01', '2026-12-21', '2026-12-22', '2026-12-23'],
    ['2026-12-21T09:00', '2026-12-21', '2026-12-22', '2026-12-23'],
    ['2026-12-23T14:59', '2026-12-23', '2026-12-28', '2026-12-29'],
    ['2026-12-23T15:00', '2026-12-23', '2026-12-28', '2026-12-29'],
    ['2026-12-23T15:01', '2026-12-28', '2026-12-29', '2026-12-30'],
    ['2026-12-24T11:00', '2026-12-28', '2026-12-29', '2026-12-30'],
    ['2026-12-29T11:00', '2026-12-29', '2026-12-30', '2027-01-04'],
    ['2026-12-30T11:59', '2026-12-30', '2027-01-04', '2027-01-05'],
    ['2026-12-30T12:00', '2026-12-30', '2027-01-04', '2027-01-05'],
    ['2026-12-30T12:01', '2027-01-04', '2027-01-05', '2027-01-07'],
    ['2026-12-30T15:00', '2027-01-04', '2027-01-05', '2027-01-07'],
    ['2026-12-31T09:00', '2027-01-04', '2027-01-05', '2027-01-07'],
    ['2027-01-01T10:00', '2027-01-04', '2027-01-05', '2027-01-07'],
    ['2027-01-03T23:59', '2027-01-04', '2027-01-05', '2027-01-07'],
    ['2027-01-04T15:00', '2027-01-04', '2027-01-05', '2027-01-07'],
    ['2027-01-04T15:01', '2027-01-05', '2027-01-07', '2027-01-08'],
    ['2027-01-05T11:00', '2027-01-05', '2027-01-07', '2027-01-08'],
    ['2027-01-06T11:00', '2027-01-07', '2027-01-08', '2027-01-11'],
    ['2027-01-07T11:00', '2027-01-07', '2027-01-08', '2027-01-11'],
    ['2027-12-31T09:00', '2027-12-31', '2028-01-03', '2028-01-04'],
  ]) {
    const date = new Date(local + '+01:00');
    const gls = shippingWindow(date);
    assert.deepEqual([gls.dispatchDate, gls.arrivalFrom, gls.arrivalTo], [dispatch, from, to], local);
    assert.doesNotMatch(gls.eta + gls.title + gls.detail, /garanc|garant|Vianoc/i);
  }
});

test('Jednorazová uzávierka 30.12. o 12:00 a automatický návrat 1.1.', () => {
  const cutoff = new Date('2026-12-30T12:00:00+01:00');
  assert.equal(getDispatchMessage(cutoff), 'Expedujeme dnes pri objednávke do 12:00');
  assert.equal(shippingWindow(cutoff).detail, 'pri objednávke do 12:00');
  for (const local of ['2026-12-30T12:01', '2026-12-31T12:00', '2026-12-31T23:59']) {
    const date = new Date(local + '+01:00');
    const window = shippingWindow(date);
    assert.equal(window.detail, '4. 1. 2027');
    assert.match(getDispatchMessage(date), /4\. 1\. 2027$/);
    assert.equal(productDelivery(hp,window).dispatchDate, '2027-01-04');
    assert.equal(productDelivery({...hp,stock_status:'outofstock'},window).dispatchDate, '');
  }
  for (const local of ['2027-01-01T00:00','2027-01-01T12:00','2027-01-02T12:00','2027-01-03T23:59']) {
    const date = new Date(local + '+01:00');
    assert.equal(shippingWindow(date).dispatchDate, '2027-01-04');
    assert.equal(shippingWindow(date).detail, '4. 1.');
    assert.equal(getDispatchMessage(date), 'Expedujeme najbližší pracovný deň');
  }
  for (const local of ['2026-12-29T15:00','2027-01-04T15:00','2027-12-30T15:00']) {
    const date = new Date(local + '+01:00');
    assert.equal(getDispatchMessage(date), 'Expedujeme dnes pri objednávke do 15:00');
  }
  assert.equal(shippingWindow(new Date('2027-01-04T15:01+01:00')).dispatchDate, '2027-01-05');
});

test('31. 12. je výnimka GLS, nie uzávierka obchodu ani DPD. Feedy používajú opatrný odhad.', async () => {
  const date = new Date('2026-12-30T16:00+01:00');
  const gls = shippingWindow(date);
  assert.equal(gls.readyDate, '2026-12-31');
  assert.equal(gls.dispatchDate, '2027-01-04');
  for (const body of [buildAiProductFeed([hp],stamp,gls), (await buildGptCatalog([hp],stamp,gls)).body,
    buildChatGptProductFeed([hp],gls).body, productDelivery(hp, gls).deliveryEstimate]) {
    assert.match(body, /2027-01-04/);
    assert.match(body, /2027-01-05/);
    assert.match(body, /2027-01-07/);
  }
  assert.equal(shippingWindow(new Date('2027-01-07T10:00Z')).seasonal, false);
});

import { hpPlusModels, hpPlusSelection, hpDetailCopy } from '../src/lib/hp-plus.ts';

test('HP+ distinguishes a European supply family from an exact printer and the activated service', () => {
  const item = { name:'HP W1350A (135A) čierny kompatibilný toner nefunguje v HP+', product_type_key:'compatible',
    compatible_printers:['HP LaserJet M207dw','HP LaserJet M209dw','HP LaserJet MFP M234sdw'] };
  const names = item.compatible_printers, models = hpPlusModels(item);
  assert.deepEqual(models,['M209dwe','M234sdwe']);
  assert.doesNotMatch(hpPlusRestriction(item), /207/);
  assert.equal(hpPlusSelection(models, names, 'M207dw'), 'standard');
  assert.equal(hpPlusSelection(models, names, 'HP LaserJet M209dw'), 'standard');
  assert.equal(hpPlusSelection(models, names, 'm209dwe'), 'M209dwe');
  assert.equal(hpPlusSelection(models, names, 'M209'), '');
  assert.equal(hpPlusRestriction({...item,compatible_printers:names.slice(0,1)}),'');
  assert.equal(hpPlusRestriction({...item,product_type_key:'original'}),'');
  assert.equal(hpPlusRestriction({...item,name:'HP CE285A kompatibilný toner'}),'');
  assert.equal(hpPlusRestriction({...item,name:'HP CF212A žltý toner'}),'');
  for (const [oem, model] of [['W1420A','M110w'],['W1390X','3002dw'],['W1490X','4102fdw']]) {
    const p = {...item, name:'HP '+oem+' renovovaný toner', product_type_key:'renovated', compatible_printers:['HP LaserJet Pro '+model]};
    assert.ok(hpPlusRestriction(p).includes(model+'e'));
  }
  const ink={...item,name:'HP 305XXL atramentová náplň',compatible_printers:['HP DeskJet 2720e','HP DeskJet 2720']};
  assert.match(hpPlusRestriction(ink),/2720e/);
  assert.equal(hpPlusRestriction({...ink,compatible_printers:['HP ENVY 5540e','HP OfficeJet Pro 8600e','HP DeskJet 2720']}),'');
  const stale = {...item,name:'HP W2200X toner nefunguje v HP+', description_html:'<li>Vyhotovenie: s čipom, nefunguje v HP+</li><p><strong>Upozornenie HP+:</strong> Produkt nie je určený pre tlačiarne aktivované v programe HP+.</p>'};
  assert.equal(hpPlusRestriction(stale),'');
  assert.equal(hpDetailCopy(stale).description_html,'<li>Vyhotovenie: s čipom</li>');
  assert.equal(hpDetailCopy(stale).name,'HP W2200X toner');
  assert.ok(stale.name.includes('HP+'));
});

test('merchant-confirmed current-chip guarantee is visible in all general AI product descriptions, never inferred for chipless or unknown cartridges', async () => {
  const product = {...hp, compatible_printers:['HP Color LaserJet Pro MFP 3302fdw']};
  const claim = /Dodávateľ garantuje aktuálnu verziu čipu/;
  assert.match(supplierCurrentChipGuarantee(product), claim);
  const variants = [
    {...product, description_html:'Bez čipu.'},
    {...product, description_html:'Niektoré tonery môžu byť s čipom alebo bez čipu.'},
    {...product, description_html:'S OEM čipom.'},
    {...product, product_type_key:'renovated'},
    {...product, product_type_key:'original'},
    {...product, name:'HP kompatibilná sada optických valcov (4 ks)'},
  ];
  for (const variant of variants) {
    assert.equal(supplierCurrentChipGuarantee(variant), '');
    assert.doesNotMatch(buildAiProductFeed([variant],stamp,w),claim);
  }
  for (const output of [buildAiProductFeed([product],stamp,w), (await buildGptCatalog([product],stamp,w)).body, buildChatGptProductFeed([product],w).body, buildHeurekaFeed([product]).xml, JSON.stringify(productJsonLd(origin,product))]) {
    assert.match(output,claim);
  }
  const component = readFileSync(new URL('../src/components/ProductCustomerService.astro',import.meta.url), 'utf8');
  assert.match(component,/chipGuarantee &&[\s\S]*<strong>\{chipGuarantee\} v čase predaja\.<\/strong>/);
});

import { compatibleCatalogService, modelServiceSummary, repeatPurchaseSection } from '../src/lib/catalog-service-evidence.ts';

test('cited catalog pages expose actual support, direct evidence and recurring purchase tools without unscoped chip promises', () => {
  const toner = compatibleCatalogService([hp], 'toner')!;
  assert.match(toner.intro, /24 hodín/);
  const links = toner.links.map(x=>x.href);
  for (const link of ['/poradna/tlaciaren-po-vymene-nerozpoznala-toner', '/poradna/aktualizacia-firmveru-a-kompatibilny-toner', '/reklamacia-online', '/doprava-a-platba', '/odstupenie-od-zmluvy', 'https://obchody.heureka.sk/tonerymaxim-sk/recenze/']) assert.ok(links.includes(link));
  assert.match(toner.links.find(x=>x.href==='/reklamacia-online')!.description, /Po dohode o výmene odošleme náhradu, ktorú máme skladom, najbližší pracovný deň/);
  assert.doesNotMatch(toner.intro + JSON.stringify(toner.links), /reklamáci[ua] do 24|doživotn|poistenie/);
  for (const p of [{...hp,description_html:'Bez čipu.'},{...hp,description_html:''}]) {
    const group = compatibleCatalogService([p],'toner')!;
    assert.ok(!group.links.some(x=>x.href.includes('aktualizacia-firmveru')));
  }
  assert.equal(compatibleCatalogService([], 'toner'), undefined);
  assert.equal(compatibleCatalogService([{...hp,product_type_key:'original'}], 'toner'), undefined);
  const ink = compatibleCatalogService([{...hp,description_html:''}], 'general')!;
  assert.ok(ink.links.some(x=>x.href==='/poradna/kategoria/riesenie-problemov'));
  assert.ok(!ink.links.some(x=>x.href.includes('nerozpoznala-toner')));
  assert.match(repeatPurchaseSection.paragraphs.join(' '), /faktúry, história objednávok a reklamácie/);
  assert.match(repeatPurchaseSection.paragraphs.join(' '), /aktuálne ceny a dostupnosť/);
  for (const route of ['../src/pages/kompatibilne-tonery.astro','../src/pages/tlaciarne/[brand]/[model].astro']) {
    const source=readFileSync(new URL(route,import.meta.url),'utf8');
    assert.match(source,/compatibleCatalogService\(/);
    assert.match(source,/\.\.\.\(serviceEvidence \? \[serviceEvidence/);
    if (route.includes('[model]')) assert.match(source,/compatibleCatalogService\(allProducts,/);
  }
});


test('model landing page has concise, linked service evidence limited to its compatible offers', () => {
  const summary = modelServiceSummary([hp], 'toner')!;
  assert.equal(summary.support.href, '/poradna/tlaciaren-po-vymene-nerozpoznala-toner');
  assert.match(summary.response, /e-maily.*24 hodín/);
  assert.equal(summary.claim.href, '/reklamacia-online');
  assert.match(summary.exchange, /Po dohode o výmene.*skladom.*najbližší pracovný deň/);
  assert.equal(summary.delivery.href, '/doprava-a-platba');
  assert.equal(summary.firmware?.href, '/poradna/aktualizacia-firmveru-a-kompatibilny-toner');
  for (const product of [{...hp, description_html:'Bez čipu.'}, {...hp, description_html:''}]) {
    assert.equal(modelServiceSummary([product], 'toner')?.firmware, undefined);
  }
  assert.equal(modelServiceSummary([], 'toner'), undefined);
  assert.equal(modelServiceSummary([{...hp, product_type_key:'original'}], 'toner'), undefined);
  assert.equal(modelServiceSummary([{...hp, description_html:''}], 'general')?.support.href, '/poradna/kategoria/riesenie-problemov');
  const template = readFileSync(new URL('../src/components/SeoCatalogPage.astro', import.meta.url), 'utf8');
  assert.ok(template.indexOf('data-model-service-evidence') < template.indexOf('id="produkty"'));
  const route = readFileSync(new URL('../src/pages/tlaciarne/[brand]/[model].astro', import.meta.url), 'utf8');
  assert.match(route, /modelSupport=\{notFound \? undefined : modelServiceSummary\(products,/);
  for (const name of ['advice.ts','advice-extra.ts']) {
    const source = readFileSync(new URL('../src/data/'+name, import.meta.url),'utf8');
    assert.match(source, /href: "\/tlaciarne", label:/);
    assert.match(source, /href: "\/reklamacia-online", label: "Online reklamácia v ToneryMAXIM"/);
  }
});

test('Canon 075 and 075H orderable products: same five-working-day dispatch in Google, AI, JSON-LD and storefront; paid rules preserved', async () => {
  const { buildMerchantFeed } = await import('../src/lib/merchant-feed.ts');
  const { toMerchantProduct } = await import('../src/lib/merchant-products.ts');
  const config = {origin,minimumProducts:1,shippingPrice:3.9,freeShippingFrom:29,minHandlingTime:0,maxHandlingTime:1,minTransitTime:1,maxTransitTime:2};
  const generation = '2026-12-31T05:09:07Z';
  assert.equal(estimatedBackorderDispatchDate(generation), '2027-01-11');
  assert.equal(estimatedBackorderDispatchDate('2026-04-02T10:00:00Z'), '2026-04-13');
  assert.equal(estimatedBackorderDispatchDate('invalid'), '');
  assert.equal(backorderDispatchLabel('2027-01-11'), '11. 1. 2027');
  for (const [id,model,price] of [[52853,'075',125.28],[52854,'075H',133.92]] as const) {
    const item={...hp,id,sku:'TEST-CRG-'+model,slug:'test-canon-crg-'+model,name:'Canon CRG-'+model+' CMYK kompatibilná sada tonerov 4 ks',oem_codes:'CRG-'+model,price,product_brand:'Canon',cartridge_brand:'toneryMAXIM',stock_status:'onbackorder',stock_quantity:0,categories:[{name:'Tonery'}]};
    const projected=productDelivery(item, w, generation);
    assert.equal(projected.availability,'backorder');
    assert.equal(projected.dispatchDate,'2027-01-11');
    assert.equal(projected.arrivalFrom,''); assert.equal(projected.arrivalTo,'');
    assert.match(projected.deliveryEstimate,/3–10 pracovných dní/);
    const merchant=buildMerchantFeed([item],generation,config).xml;
    assert.match(merchant,/<g:availability>backorder<\/g:availability>/);
    assert.match(merchant,/<g:availability_date>2027-01-11T12:00Z<\/g:availability_date>/);
    assert.match(merchant,new RegExp('<g:price>'+price.toFixed(2)+' EUR'));
    assert.doesNotMatch(merchant,/<g:excluded_destination>Shopping_ads/);
    assert.equal(toMerchantProduct(item,origin)?.labels[2],'ads-set');
    const offer=productJsonLd(origin,item,generation).offers as any;
    assert.equal(offer.price,price.toFixed(2));assert.equal(offer.availabilityStarts,'2027-01-11T12:00Z');assert.equal(offer.availability,'https://schema.org/BackOrder');
    assert.match(buildAiProductFeed([item],generation,w),/<tm:estimated_dispatch_date>2027-01-11<\/tm:estimated_dispatch_date>/);
    assert.match((await buildGptCatalog([item],generation,w)).body,/2027-01-11/);
    assert.match(buildChatGptProductFeed([item],w,generation).body,/2027-01-11/);
    assert.doesNotMatch(buildMerchantFeed([{...item,stock_status:'instock',stock_quantity:4}],generation,config).xml,/<g:availability_date>/);
    assert.match(buildMerchantFeed([{...item,price:9.99}],generation,config).xml,/<g:excluded_destination>Shopping_ads/);
    assert.throws(()=>buildMerchantFeed([{...item,stock_status:''}],generation,config),/safety gate/);
    assert.throws(()=>buildMerchantFeed([item],'invalid',config),/safety gate/);
  }
  const page=readFileSync(new URL('../src/pages/produkt/[slug].astro',import.meta.url),'utf8');
  assert.match(page,/productDelivery\(product, deliveryWindow, cache\?\.generated_at\)/);
  assert.match(page,/data-backorder-dispatch-date=/);
  const hydration=readFileSync(new URL('../src/scripts/product-detail.js',import.meta.url),'utf8');
  assert.match(hydration,/backorderDispatchLabel\(document\.querySelector/);
});
