import { oemCodes, toMerchantProduct, merchantOemRoutingLabel, OEM_ROUTING_LABEL_CAP, OEM_ROUTING_MAX_DISTINCT_VALUES } from "../src/lib/merchant-products.ts";
import { buildMerchantFeed } from "../src/lib/merchant-feed.ts";
import assert from 'node:assert/strict';
import test from 'node:test';
import { mapProduct } from '../src/lib/tm-products-cache.ts';
import { buildProductSeo } from '../src/lib/catalog-seo-text.ts';
import { productJsonLd } from '../src/lib/seo.ts';

const printers = ['Canon i-SENSYS LBP722Cdw', 'Canon i-SENSYS LBP732Cdw', 'Canon i-SENSYS MF832Cdw', 'Canon i-SENSYS MF842Cdw'];
const fixture = (type: string, name = 'Canon CRG-064HM purpurový renovovaný toner Patent Free') => ({
  id: 41510, sku: '2186', name, slug: 'canon-crg-064h-renovovany-toner-4',
  price: 120.84, stock_status: 'instock', stock_quantity: 1,
  color: 'Purpurová', page_yield: '10400 strán', product_type_key: type,
  compatible_printers: printers, images: [],
});

test('renovated singles, HATONA and sets publish a refurbished Offer', () => {
  for (const name of [
    'Canon CRG-064HM purpurový renovovaný toner Patent Free',
    'Canon CRG-064HBK čierny renovovaný toner HATONA',
    'Canon CRG-064H CMYK renovovaná sada tonerov Patent Free (4 ks)',
    'Canon CRG-064 CMYK renovovaná sada tonerov HATONA (4 ks)',
    'Brother TN-325BK čierny renovovaný toner HATONA',
  ]) {
    const data = productJsonLd('https://www.tonerymaxim.sk', fixture('renovated', name));
    assert.equal((data.offers as any).itemCondition, 'https://schema.org/RefurbishedCondition', name);
    assert.equal((data.offers as any).price, '120.84');
    assert.equal((data.offers as any).availability, 'https://schema.org/InStock');
  }
});

test('SK delivery times include the courier once and keep the free shipping threshold', () => {
  const origin = 'https://www.tonerymaxim.sk';
  for (const [stock_status, stock_quantity, price, rate, min, max] of [
    ['instock', 1, 28.99, 3.9, 0, 1],
    ['instock', null, 29, 0, 0, 1],
    ['instock', 0, 29, 0, 2, 8],
    ['outofstock', 0, 12, 3.9, 2, 8],
    ['onbackorder', 0, 45, 0, 2, 8],
  ] as const) {
    const item = { ...fixture('renovated'), stock_status, stock_quantity, price };
    const { shippingDetails } = JSON.parse(JSON.stringify(productJsonLd(origin, item))).offers;
    assert.equal(shippingDetails.shippingDestination.addressCountry, 'SK');
    assert.deepEqual(shippingDetails.shippingRate, { '@type': 'MonetaryAmount', currency: 'EUR', value: rate });
    assert.deepEqual(shippingDetails.deliveryTime, {
      '@type': 'ShippingDeliveryTime',
      handlingTime: { '@type': 'QuantitativeValue', minValue: min, maxValue: max, unitCode: 'DAY' },
      transitTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 2, unitCode: 'DAY' },
    });
  }
  assert.equal(productJsonLd(origin, { ...fixture('renovated'), price: 0 }).offers, undefined);
});

test('original and newly made compatible products retain NewCondition', () => {
  for (const type of ['original', 'compatible', 'product']) {
    const data = productJsonLd('https://www.tonerymaxim.sk', fixture(type));
    assert.equal((data.offers as any).itemCondition, 'https://schema.org/NewCondition');
  }
});

test('product pages distinguish the cartridge brand from the printer it fits', () => {
  const origin = 'https://www.tonerymaxim.sk';
  const name = 'Canon CRG-075H (6369C002) čierny kompatibilný toner';
  const item = { ...fixture('compatible', name), product_brand: 'Canon' };
  assert.deepEqual(productJsonLd(origin, item).brand, { '@type': 'Brand', name: 'toneryMAXIM' });
  assert.deepEqual(productJsonLd(origin, { ...item, product_type_key: 'renovated' }).brand, { '@type': 'Brand', name: 'Abix' });
  assert.deepEqual(productJsonLd(origin, { ...item, product_type_key: 'original' }).brand, { '@type': 'Brand', name: 'Canon' });
  assert.deepEqual(productJsonLd(origin, { ...item, name: 'Canon CRG-075HBK čierny renovovaný toner HATONA', product_type_key: 'renovated' }).brand, { '@type': 'Brand', name: 'Hatona' });
  assert.deepEqual(productJsonLd(origin, { ...item, manufacturer_brand: 'Výrobca náplní' }).brand, { '@type': 'Brand', name: 'Výrobca náplní' });
  assert.deepEqual(productJsonLd(origin, { ...item, product_brand: '', attributes: [{ name: 'Product brand', options: ['Canon'] }] }).brand, { '@type': 'Brand', name: 'toneryMAXIM' });
});

test('a fallback snippet includes whole printer names rather than a cut series', () => {
  const description = buildProductSeo(fixture('renovated')).description;
  assert.ok(description.length <= 158, description);
  assert.match(description, /10400 strán/);
  assert.match(description, /Canon i-SENSYS LBP722Cdw/);
  assert.doesNotMatch(description, /Canon i-SENSYS\.$/);
});

test('a long CMYK capacity is included whole or omitted without a stranded colour label', () => {
  const product = { ...fixture('compatible'), name: 'Canon CRG-064H CMYK kompatibilná sada tonerov (4 ks)', color: 'CMYK',
    page_yield: 'Čierna: 13400 strán; Azúrová: 10400 strán; Purpurová: 10400 strán; Žltá: 10400 strán' };
  const description = buildProductSeo(product).description;
  assert.ok(description.length <= 158, description);
  assert.doesNotMatch(description, /(?:Čierna|Azúrová|Purpurová|Žltá|i-SENSYS)[.:]?$/u);
  if (description.includes('Žltá')) assert.match(description, /Žltá: 10400 strán/);
});

test('prepared Woo metadata survives mapping and is used in both snippet and JSON-LD', () => {
  const prepared = 'Canon CRG-064HBK čierny renovovaný toner Patent Free. 13 400 strán. S novým čipom. Záruka 24 mesiacov.';
  const mapped = mapProduct({ id: 41507, sku: '2183', name: 'Canon CRG-064HBK čierny renovovaný toner Patent Free',
    slug: 'canon-crg-064h-renovovany-toner', price: '125.61', images: [], attributes: [], categories: [],
    meta_data: [{ key: 'metadescription', value: `<p>${prepared}</p>` }] });
  assert.equal(buildProductSeo(mapped).description, prepared);
  assert.equal(productJsonLd('https://www.tonerymaxim.sk', mapped).description, prepared);
});

test('oversized metadata falls back to complete factual parts and HTML is removed', () => {
  const product = { ...fixture('renovated'), seo_description: '<script>unsafe()</script><p>'+ 'Dlhý text '.repeat(40) + '</p>' };
  const description = buildProductSeo(product).description;
  assert.ok(description.length <= 158);
  assert.doesNotMatch(description, /unsafe|<[^>]+>|Canon i-SENSYS\.$/);
});

test('HP 59X is a product code and Brother TN-426K does not mean 426 thousand pages', () => {
  for (const name of ['HP CF259X 59X čierny kompatibilný toner', 'HP 59X čierny kompatibilný toner',
    'Brother TN-426K čierny renovovaný toner']) {
    assert.doesNotMatch(buildProductSeo({ name, product_type_key:'compatible' }).title, /59 ks|426 tis/);
  }
  for (const name of ['HP CF259X 59X kompatibilná sada tonerov (2 ks)', 'HP CF259X 2x kompatibilný toner']) {
    assert.match(buildProductSeo({ name, product_type_key:'compatible' }).title, /2 ks/);
  }
});

test("OKI numeric OEMs require matching explicit eight-digit code and catalogue printer brand", () => {
  const base = { id: 37799, sku: "22015", slug: "oki-43979202-kompatibilny-toner",
    name: "OKI 43979202 čierny kompatibilný toner", product_brand: "OKI",
    cartridge_brand: "toneryMAXIM", product_type_key: "compatible",
    stock_status: "instock", stock_quantity: 4, price: 15.27,
    categories: [{ name: "Tonery" }], color: "Čierna",
    attributes_all: [{ name: "OEM", slug: "oem", values: ["43979202"] }] };
  const make = (changes: Record<string, unknown> = {}) => toMerchantProduct({ ...base, ...changes }, "https://www.tonerymaxim.sk")!;
  const item = make();
  assert.deepEqual(oemCodes(base), ["43979202"]);
  assert.equal(item.labels[3], "oem-oki-43979202");
  assert.deepEqual(item.labels, ["compatible", "toner", "ads-standard", "oem-oki-43979202", "paid-shipping"]);
  assert.equal(item.price, 15.27);
  assert.equal(item.availability, "in_stock");
  assert.notEqual(item.mpn, "43979202");
  assert.notEqual(item.brand, "OKI");
  assert.deepEqual(item.excludedDestinations, []);
  const renovated = make({ product_type_key: "renovated", name: "OKI 43979202 čierny renovovaný toner", cartridge_brand: "Hatona", price: 31 });
  assert.equal(renovated.labels[3], "oem-oki-43979202");
  assert.equal(renovated.labels[2], "ads-premium");
  assert.equal(renovated.labels[4], "free-shipping");
  const organic = make({ price: 9.99 });
  assert.equal(organic.labels[3], "oem-oki-43979202");
  assert.equal(organic.labels[2], "organic-only");
  assert.deepEqual(organic.excludedDestinations, ["Shopping_ads"]);
  for (const changes of [
    { attributes_all: [] },
    { attributes_all: [{ name: "OEM", values: ["43979203"] }] },
    { attributes_all: [{ name: "EAN", values: ["43979202"] }], gtin: "43979202" },
    { name: "Xerox 43979202 čierny kompatibilný toner" },
    { name: "OKI C301 toner 43979202" },
    { name: "OKI 439792020 čierny kompatibilný toner" },
    { name: "OKI 43979202 čierny kompatibilný toner", attributes_all: [{ name: "Kapacita", values: ["43979202"] }] },
    { name: "OKI 43979202 čierny kompatibilný toner", attributes_all: [{ name: "OEM", values: ["439792020"] }] },
  ]) assert.notEqual(make(changes).labels[3], "oem-oki-43979202", JSON.stringify(changes));
  const hp = make({ name: "HP CF259X čierny kompatibilný toner", attributes_all: [{ name: "OEM", values: ["CF259X"] }] });
  assert.equal(hp.labels[3], "oem-cf259");
});

test("Merchant routing registry stays below Google's account-level limit without losing exact OEM identity", () => {
  assert.ok(OEM_ROUTING_LABEL_CAP < 1000);
  assert.ok(OEM_ROUTING_MAX_DISTINCT_VALUES <= OEM_ROUTING_LABEL_CAP);
  assert.equal(merchantOemRoutingLabel("oem-crg075h", "Canon CRG-075H sada", "ads-set"), "oem-crg075h");
  assert.equal(merchantOemRoutingLabel("oem-crg729", "Canon CRG-729 renovovaná sada", "ads-set"), "oem-crg729");
  assert.equal(merchantOemRoutingLabel("oem-crg731", "Canon CRG-731 renovovaná sada", "ads-set"), "oem-crg731");
  assert.equal(merchantOemRoutingLabel("oem-219", "Epson 219 atrament", "ads-premium"), "oem-other");
  assert.equal(merchantOemRoutingLabel("oem-crg075h", "Xerox CRG-075H toner", "ads-premium"), "oem-other");
  assert.equal(merchantOemRoutingLabel("oem-unclassified", "Xerox toner", "ads-standard"), "oem-unclassified");
  assert.equal(merchantOemRoutingLabel("oem-unknown", "Canon toner", "organic-only"), "oem-organic");
  assert.deepEqual(new Set(Array.from({ length: 2500 }, (_, i) =>
    merchantOemRoutingLabel("oem-madeup" + i, "HP toner", "ads-premium"))), new Set(["oem-other"]));
  const nonEnrolled = {
    id: 1001, sku: "CF999Z", slug: "hp-cf999z-kompatibilny-toner", name: "HP CF999Z čierny kompatibilný toner",
    product_type_key: "compatible", stock_status: "instock", stock_quantity: 4, price: 35,
    categories: [{ name: "Tonery" }], attributes_all: [{ name: "OEM", values: ["CF999Z"] }],
  };
  const item = toMerchantProduct(nonEnrolled, "https://www.tonerymaxim.sk")!;
  assert.equal(item.labels[3], "oem-other");
  assert.equal(item.labels[2], "ads-premium");
  assert.deepEqual(item.oemCodes, ["CF999Z"]);
});

test("Merchant XML retains the paid OKI title, structured OEM detail and exact eligibility", () => {
  const product = {
    id: 37799, sku: "22015", slug: "oki-43979202-kompatibilny-toner",
    name: "OKI 43979202 čierny kompatibilný toner", product_type_key: "compatible",
    cartridge_brand: "toneryMAXIM", stock_status: "instock", stock_quantity: 4, price: 15.27,
    color: "Čierna", categories: [{ name: "Tonery" }],
    image: "https://www.tonerymaxim.sk/images/oki-43979202.webp",
    description: "Čierny kompatibilný toner pre tlačiarne OKI, vhodný na bežnú kancelársku tlač dokumentov.",
    attributes_all: [{ name: "OEM", slug: "oem", values: ["43979202"] }],
  };
  const output = buildMerchantFeed([product], "2026-12-20T05:08:58.859Z", {
    origin: "https://www.tonerymaxim.sk", minimumProducts: 1, shippingPrice: 3.9, freeShippingFrom: 29,
    minHandlingTime: 0, maxHandlingTime: 1, minTransitTime: 1, maxTransitTime: 2,
  });
  assert.equal(output.stats.includedProducts, 1);
  assert.match(output.xml, /<g:custom_label_3>oem-oki-43979202<\/g:custom_label_3>/);
  assert.match(output.xml, /<g:custom_label_2>ads-standard<\/g:custom_label_2>/);
  assert.match(output.xml, /<g:attribute_value>43979202<\/g:attribute_value>/);
  assert.match(output.xml, /<g:title>Kompatibilný 43979202 pre OKI/i);
  assert.doesNotMatch(output.xml, /<g:mpn>43979202<\/g:mpn>/);
  assert.doesNotMatch(output.xml, /<g:excluded_destination>Shopping_ads/);
});

test("Canon pilot uses the verified catalogue CRG reference instead of earlier order numbers", () => {
  const part = {
    id: 52854, sku: "SET-CRG075H", name: "Canon CRG-075H CMYK kompatibilná sada tonerov (4 ks)",
    slug: "canon-crg075h-sada", product_type_key: "compatible", stock_status: "instock",
    stock_quantity: 4, price: 133.92, categories: [{ name: "Tonery" }],
    attributes_all: [{ name: "OEM", values: ["6366C002", "6367C002", "6368C002", "6369C002", "CRG-075HBK", "CRG-075HC", "CRG-075HM", "CRG-075HY"] }],
  };
  const make = (changes: Record<string, unknown> = {}) => toMerchantProduct({ ...part, ...changes }, "https://www.tonerymaxim.sk")!;
  assert.equal(oemCodes(part)[0], "CRG-075H");
  assert.equal(make().labels[3], "oem-crg075h");
  const yellow = { name: "Canon CRG-731Y žltý renovovaný toner", product_type_key: "renovated", attributes_all: [{ name: "OEM", values: ["6269B002", "CRG-731Y"] }] };
  assert.equal(make(yellow).labels[3], "oem-crg731");
  const conflicting = { name: "Canon CRG-075 CMYK kompatibilná sada tonerov (4 ks)" };
  assert.equal(make(conflicting).labels[3], "oem-other");
  assert.notEqual(oemCodes({ ...part, ...conflicting })[0], "CRG-075");
});

test("Merchant production compact runtime cache preserves verified OKI numeric OEM", () => {
  const product = {
    id: 37799, sku: "22015", slug: "oki-43979202-kompatibilny-toner",
    name: "OKI 43979202 čierny kompatibilný toner", product_type_key: "compatible",
    cartridge_brand: "toneryMAXIM", stock_status: "instock", stock_quantity: 4, price: 15.27,
    color: "Čierna", categories: [{ name: "Tonery" }],
    image: "https://www.tonerymaxim.sk/images/oki-43979202.webp",
    description: "Čierny kompatibilný toner vhodný na bežnú kancelársku tlač dokumentov.",
    // Actual cached representation of the OEM attribute (value/values/options).
    oem_codes: "43979202 43979202 43979202",
  };
  const make = (changes: Record<string, unknown> = {}) => toMerchantProduct({ ...product, ...changes }, "https://www.tonerymaxim.sk")!;
  assert.deepEqual(oemCodes(product), ["43979202"]);
  assert.deepEqual(make().labels, ["compatible", "toner", "ads-standard", "oem-oki-43979202", "paid-shipping"]);
  assert.equal(make({ attributes: [], attributes_all: [] }).labels[3], "oem-oki-43979202");
  for (const changes of [
    { oem_codes: "" }, { oem_codes: "439792020" }, { oem_codes: "SKU43979202" },
    { oem_codes: "43979203", gtin: "43979202" },
    { name: "Xerox 43979202 čierny kompatibilný toner" },
    { name: "OKI C301 toner 43979202" },
    { attributes_all: [{ name: "OEM", values: ["43979203"] }] },
    { attributes: [{ name: "OEM", values: ["43979203"] }] },
    { attributes_all: [{ name: "EAN", values: ["43979202"] }] },
  ]) assert.notEqual(make(changes).labels[3], "oem-oki-43979202", JSON.stringify(changes));
  const output = buildMerchantFeed([product], "2026-12-20T05:08:58.859Z", {
    origin: "https://www.tonerymaxim.sk", minimumProducts: 1, shippingPrice: 3.9, freeShippingFrom: 29,
    minHandlingTime: 0, maxHandlingTime: 1, minTransitTime: 1, maxTransitTime: 2,
  });
  assert.equal(output.stats.includedProducts, 1);
  assert.match(output.xml, /<g:custom_label_3>oem-oki-43979202<\/g:custom_label_3>/);
  assert.match(output.xml, /<g:attribute_value>43979202<\/g:attribute_value>/);
  assert.match(output.xml, /<g:title>Kompatibilný 43979202 pre OKI/i);
  assert.doesNotMatch(output.xml, /<g:mpn>43979202<\/g:mpn>/);
  assert.doesNotMatch(output.xml, /<g:excluded_destination>Shopping_ads/);
});
