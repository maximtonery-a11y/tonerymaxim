import test from 'node:test';
import assert from 'node:assert/strict';
import { colourGuide } from '../src/lib/colour-toner-guide.ts';
import { ranges, rangeFor } from '../src/lib/colour-toner-ranges.ts';
import { packContents } from '../src/lib/catalog-offer-facts.ts';

const model = 'Brother DCP-L3520CDW';
function sample() {
  const r = ranges.find(r => r.setId === 51893)!;
  const set = {
    id: r.setId, name: 'Brother TN-248XL CMYK kompatibilná sada tonerov', sku: r.sku,
    color: 'CMYK', product_type_key: 'compatible', oem_codes: 'TN-248XL',
    compatible_printers: [model], price: '63.32', capacity: 'BK: 3 000 strán; C/M/Y: 2 300 strán',
    stock_status: 'instock', slug: 'sada',
  };
  return [set, ...r.parts.map(([id, sku, code], i) => ({
    ...set, id, sku, name: 'Brother ' + code + ' kompatibilný toner', slug: code, oem_codes: code,
    capacity: (i ? '2300' : '3000') + ' strán', price: i ? '18.40' : '16.02',
    color: ['Čierna', 'Azúrová', 'Purpurová', 'Žltá'][i],
  }))];
}

test('11 verified packs and 44 distinct colour variants, HP order is K/C/M/Y', () => {
  assert.equal(ranges.length, 11);
  assert.equal(new Set(ranges.flatMap(r => [r.setId, ...r.parts.map(p => p[0])])).size, 55);
  assert.deepEqual(ranges.find(r => r.series === '219X')?.parts.map(p => p[2]), ['W2190X', 'W2191X', 'W2193X', 'W2192X']);
});
test('pack facts require matching identity and declared references', () => {
  const [set] = sample();
  assert.match(packContents(set), /Čierna TN-248XLBK.*Žltá TN-248XLY/);
  for (const change of [{sku: 'other'}, {id: 999}, {oem_codes: 'TN-248XL, TN-423'}, {product_type_key: 'original'}, {color: 'Čierna'}])
    assert.equal(packContents({...set, ...change}), '');
  assert.equal(rangeFor({...set, name: 'Brother TN-248 CMYK kompatibilná sada tonerov'}), undefined);
});
test('price per thousand uses the individual cartridge and correct yield, never the pack sum', () => {
  const products = sample();
  const g = colourGuide(products, model)!;
  assert.equal(g.options.length, 1);
  assert.deepEqual(g.options[0].rows.map(r => r.perThousand.replace(/\s/g,'')), ['5,34€', '8,00€', '8,00€', '8,00€']);
  assert.ok(g.options[0].rows.every(r => !r.chip));
  assert.equal(colourGuide(products, products[0])?.title.match(/sada/g)?.length, 1);
  assert.equal(colourGuide(products, model + 'E'), undefined);
  assert.equal(colourGuide(products.slice(0,4), model), undefined);
});
test('do not recommend an inconsistent pack or an unverified sibling', () => {
  for (const change of [{stock_status: 'onbackorder'}, {capacity:'10 ml'}, {capacity:'200 strán'}, {price: '0'},
    {compatible_printers: [model + 'E']}, {color:'Žltá'}, {sku:'other'}, {product_type_key:'original'}]) {
    const products = sample();
    Object.assign(products[1], change);
    assert.equal(colourGuide(products, model), undefined);
  }
  const products = sample();
  products[0].stock_status = 'onbackorder';
  assert.equal(colourGuide(products, products[1])?.options[0].stock, 'Na objednávku');
});
