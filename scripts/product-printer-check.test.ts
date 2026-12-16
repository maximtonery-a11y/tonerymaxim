import assert from 'node:assert/strict';
import test from 'node:test';
import { indexPrinterModels, findPrinterModel } from '../src/scripts/product-printer-check.js';

const product = { product_type_key: 'compatible', product_brand: 'HP' };
const models = ['HP LaserJet Pro P1102', 'HP LaserJet Pro P1102W', 'HP LaserJet Pro P1102s',
  'HP LaserJet P1005', 'HP LaserJet M110w', 'HP LaserJet M110we'];
const indexed = indexPrinterModels(models, product);
const find = (query: string) => findPrinterModel(indexed, query);

test('a complete catalog model is listed and a short or partial label asks for a selection', () => {
  assert.equal(find(' hp LASERJET PRO P-1102w ').name, models[1]);
  assert.deepEqual(find('P1102').choices, models.slice(0, 3));
  assert.deepEqual(find('HP P1102W'), { state: 'choose', choices: [models[1]] });
  for (const query of ['1102', 'HP', 'P1102s']) assert.equal(find(query).state, 'choose');
  for (const query of ['HP LaserJet 1005', 'Canon P1102', 'HP LaserJet Pro P1102we',
    'HP LaserJet Pro P1102+', '<img src=x>']) assert.equal(find(query).state, 'unknown');
  for (const query of ['', ' - ', '???', 'x']) assert.equal(find(query).state, 'empty');
});

test('exact suffixes, generations and HP+ handling take precedence over similar names', () => {
  for (const type of ['compatible', 'renovated']) {
    const entries = indexPrinterModels(models, { ...product, product_type_key: type });
    assert.equal(findPrinterModel(entries, 'HP LaserJet M110we').state, 'unknown');
    assert.equal(findPrinterModel(entries, 'HP LaserJet M110w').state, 'listed');
  }
  assert.equal(findPrinterModel(indexPrinterModels(models, { product_type_key: 'original' }), models[5]).state, 'listed');
  const canon = indexPrinterModels(['Canon imageRUNNER ADVANCE C5535i III', 'Canon PIXMA TS8551a'], {});
  assert.equal(findPrinterModel(canon, 'Canon imageRUNNER ADVANCE C5535i II').state, 'choose');
  assert.equal(findPrinterModel(canon, 'Canon PIXMA TS8551').state, 'choose');
  assert.equal(findPrinterModel(canon, 'Canon PIXMA TS8551a').state, 'listed');
});

test('ranges and series are not individual matches and suggestions are bounded', () => {
  const entries = indexPrinterModels(['HP LaserJet M28-M31', 'HP LaserJet M110 series', 'HP 100/102',
    ...Array.from({ length: 20 }, (_, i) => 'Brother HL-L' + (2300 + i) + 'D')], {});
  assert.equal(entries.length, 20);
  assert.equal(findPrinterModel(entries, 'HL-L23').choices.length, 5);
  assert.equal(findPrinterModel([], 'HP LaserJet P1005').state, 'unknown');
});

import { pageEstimate, duration, monthlyOptions } from '../src/scripts/product-space.js';

test('desktop duration follows explicit page counts, including colour and per-cartridge kits', () => {
  const toner = { name: 'Brother TN-2421 čierny toner', color: 'Čierna', page_yield: '3 000 strán' };
  for (const kind of ['toner', 'ink', 'drum']) assert.equal(pageEstimate(kind, toner)?.pages, 3000);
  assert.equal(pageEstimate('waste',toner), null);
  assert.equal(pageEstimate('toner', {...toner, name:'HP W2211X azúrový toner'})?.pages, 3000);
  const kit = { name: 'Brother TN-243 CMYK kompatibilná sada tonerov', page_yield: 'BK/C/M/Y: 1 000 strán na kazetu' };
  assert.deepEqual(pageEstimate('toner', kit), {pages:1000, per:true});
  assert.equal(duration(pageEstimate('toner', kit)!.pages, 250), '4 mesiace');
  assert.equal(pageEstimate('toner', {...kit, page_yield:'BK: 3000 strán; C: 2000 strán'}), null);
  for (const page_yield of ['2 × 3 000 strán', '30 ml', '1 200 až 1 500 strán', '']) {
    assert.equal(pageEstimate('toner', { ...toner, page_yield }), null);
  }
  for (const name of ['Sada čiernych tonerov', 'TN twin pack', 'toner 2 ks']) {
    assert.equal(pageEstimate('toner', { ...toner, name }), null);
  }
  assert.equal(pageEstimate('toner', { ...toner, color: 'Žltá' })?.pages, 3000);
  assert.deepEqual(monthlyOptions('toner', {pages:3000}), []);
  assert.deepEqual(monthlyOptions('toner', {pages:1000}).map(n => duration(1000, n)),
    ['10 mesiacov', '4 mesiace', '2 mesiace', '1 mesiac']);
  assert.equal(duration(900, 1000), 'Menej ako mesiac');
  assert.equal(duration(1100, 250), '4,4 mesiaca');
});

test('Duration is never capped to a misleading value or shown beyond a year', () => {
  assert.equal(duration(1200, 100), '12 mesiacov');
  assert.equal(duration(1201, 100), null);
  assert.equal(duration(3001, 250), null);
  assert.deepEqual(monthlyOptions('ink', {pages:1200}), [100, 250, 500, 1000]);
  assert.deepEqual(monthlyOptions('toner', {pages:1201}), []);
  assert.deepEqual(monthlyOptions('drum', {pages:1200}), []);
  assert.deepEqual(monthlyOptions('ink', null), []);
  for (const pages of [3001, 20000, 86000, 145000, 850000, 6000000]) {
    assert.deepEqual(monthlyOptions('toner', {pages}), []);
    assert.deepEqual(monthlyOptions('ink', {pages}), []);
    assert.equal(duration(pages, 250), null);
  }
});
