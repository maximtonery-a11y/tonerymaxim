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
