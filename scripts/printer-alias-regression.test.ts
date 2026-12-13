import { okiModelIdentity } from '../src/lib/oki-printer-model.ts';
import { analyzeCatalogQuery, exactPrinterModelMatch } from '../src/lib/catalog-query.ts';
import { mapProduct } from '../src/lib/tm-products-cache.ts';
import { entitySlug, findPrinterEntity, legacyOkiPrinterPath, printerLinksFromNames } from '../src/lib/seo-catalog.ts';
import { localPrinterImage } from '../src/lib/printer-images.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { GET, buildPrinterIndex } from '../src/pages/api/printers.ts';
import { exactPrinterName, matchingPrinterName } from '../src/lib/printer-name-search.ts';

const products = [
  { id: 1, name: 'Samsung toner', price: 10, compatible_printers: ['Samsung ML-2165W', 'Samsung ML-2165W'] },
  { id: 2, name: 'Samsung original toner', price: 20, compatible_printers: ['Samsung ML-2165', 'Samsung ML-2165W'] },
  { id: 3, name: 'Different Samsung series', price: 30, compatible_printers: ['Samsung ML-2160'] },
  { id: 4, name: 'Xerox toner', price: 40, compatible_printers: ['Xerox Phaser 3020BI', 'Xerox Phaser 3020'] },
  { id: 5, name: 'HP toner', price: 50, compatible_printers: ['HP LaserJet M110w'] },
  { id: 6, name: 'HP plus toner', price: 60, compatible_printers: ['HP LaserJet M110we'] },
];
const printers = buildPrinterIndex(products, 'Samsung');

test('canonical printer groups retain real aliases and count each product once', () => {
  const model = printers.find(p => p.title === 'Samsung ML-2165')!;
  assert.equal(model.product_count, 2);
  assert.deepEqual(model.aliases, ['Samsung ML-2165W']);
  assert.equal(model.url, '/tlaciarne/samsung/samsung-ml-2165');
  assert.equal(matchingPrinterName(model, 'ML-2165W'), 'Samsung ML-2165W');
  assert.equal(matchingPrinterName(model, 'Samsung ML-2160'), null);
  assert.equal(exactPrinterName(model, 'Samsung ML2165W'), true);
  assert.equal(exactPrinterName(model, 'ML2165W'), true);
  assert.equal(exactPrinterName(model, 'Samsung ML2165DW'), false);
  const all = buildPrinterIndex(products);
  assert.equal(all.filter(p => p.brand === 'HP').length, 2, 'HP+ identities must stay separate');
  const xerox = all.find(p => p.title === 'Xerox Phaser 3020')!;
  assert.equal(xerox.product_count, 1);
  assert.equal(matchingPrinterName(xerox, '3020BI'), 'Xerox Phaser 3020BI');
});

test('printer API finds the W variant without merging a different series or retaining query keys', async () => {
  const state = globalThis as any;
  state.__TM_PRODUCTS_FILE_CACHE__ = { ok: true, version: 4, generated_at: 'alias-generation-1', total: products.length, products };
  async function query(q: string) {
    const r = await GET({ url: new URL('http://localhost/api/printers?brand=samsung&q=' + encodeURIComponent(q)) } as any);
    assert.equal(r.status, 200); return r.json();
  }
  for (const q of ['ML-2165W', 'Samsung ML2165W', 'ml2165w']) {
    const result = await query(q);
    assert.equal(result.printers.length, 1);
    assert.equal(result.printers[0].title, 'Samsung ML-2165');
    assert.ok(result.printers[0].aliases.includes('Samsung ML-2165W'));
  }
  for (let i = 0; i < 100; i++) assert.equal((await query('absent-' + i)).printers.length, 0);
  assert.equal(state.__TM_PRINTERS_INDEX__.size, 1);
  state.__TM_PRODUCTS_FILE_CACHE__ = { ok: true, version: 4, generated_at: 'alias-generation-2', total: 1, products: [products[2]] };
  assert.equal((await query('ML-2165W')).printers.length, 0);
});

test('actual printer selector renders the W alias and uses the canonical URL for Enter and click', async () => {
  const source = (await readFile(new URL('../src/scripts/printer-finder.js', import.meta.url), 'utf8'))
    .replace(/^import .*printer-(?:name-search|images|model)\.ts['"];\n/gm, '');
  const element = () => ({ handlers: {} as Record<string, Function>, hidden: true, innerHTML: '', textContent: '', value: '', disabled: false,
    addEventListener(name: string, handler: Function) { this.handlers[name] = handler; } });
  const input = element(), suggestions = element(), submit = element(), clear = element();
  const nodes = new Map([['[data-printer-input]', input], ['[data-printer-suggestions]', suggestions], ['[data-printer-submit]', submit], ['[data-clear-printer]', clear]]);
  const root = { dataset: { brand: 'Samsung' }, classList: { contains: () => false }, querySelector: (selector: string) => nodes.get(selector) || null };
  const mobileNodes = new Map([...nodes.keys()].map(key => [key,element()]));
  const mobile = { ...root, querySelector: (selector: string) => mobileNodes.get(selector) || null };
  let requests = 0, parses = 0;
  const document = { querySelectorAll: (selector: string) => selector === '[data-printer-finder]' ? [root,mobile] : [], querySelector: () => null, addEventListener() {} };
  const window = { location: { href: '' } };
  vm.runInNewContext(source, { document, window, okiModelIdentity, localPrinterImage, exactPrinterName, matchingPrinterName, encodeURIComponent,
    fetch: async () => {
      requests++;
      return { ok:true, json:async () => { parses++; return { ok:true, printers, brands:[] }; } };
    } });
  for (let i = 0; i < 12; i++) await Promise.resolve();
  assert.equal(requests,1);
  assert.equal(parses,1);
  const mobileInput = mobileNodes.get('[data-printer-input]')!;
  mobileInput.value = 'ML-2165W';
  mobileInput.handlers.input();
  assert.match(mobileNodes.get('[data-printer-suggestions]')!.innerHTML, /Samsung ML-2165W/);
  assert.equal(input.value,'');
  input.value = 'ML-2165W'; input.handlers.input();
  assert.equal(suggestions.hidden, false);
  assert.match(suggestions.innerHTML, /Samsung ML-2165W/);
  assert.doesNotMatch(suggestions.innerHTML, /Samsung ML-2160/);
  let prevented = false;
  input.handlers.keydown({ key: 'Enter', preventDefault() { prevented = true; } });
  assert.equal(prevented, true); assert.equal(window.location.href, '/tlaciarne/samsung/samsung-ml-2165');
  window.location.href = '';
  suggestions.handlers.click({ target: { closest: () => ({ dataset: { printerChoice: 'Samsung ML-2165W' } }) } });
  assert.equal(window.location.href, '/tlaciarne/samsung/samsung-ml-2165');
  input.value = 'ML-9999W'; input.handlers.input();
  assert.match(suggestions.innerHTML, /Nenašli sme model/);
});

test('OKI keeps the full Woo model through the product, selector and reverse link', () => {
  const labels = ['OKI B431dn', 'OKI B431dn+', 'OKI MB491+', 'OKI MB491+LP',
    'OKI ES5162 LP', 'OKI ES5162 MFP', 'OKI ML520 Elite', 'OKI C5550 MFP'];
  const item = (id: number, options: string[]) => mapProduct({
    id, sku: String(id), name: 'OKI toner', slug: 'oki-test-' + id, price: '10', status: 'publish',
    stock_status: 'outofstock',
    attributes: [{ name: 'Séria tlačiarne', options: ['OKI B'] },
      { name: 'Model tlačiarne', options }],
    meta_data: [{ key: '_ciq_printer_models', value: options.join(' | ') }],
  });
  const products = [item(101, labels), item(102, ['OKI B431dn'])];
  assert.deepEqual(products[0].compatible_printers, labels);
  assert.deepEqual(products[0].attributes_all.find((a: any) => a.name === 'Model tlačiarne').values, labels);
  assert.equal(findPrinterEntity(products, 'oki', 'oki-b431dn-plus')?.products.length, 1);
  assert.equal(findPrinterEntity(products, 'oki', 'oki-b431dn')?.products.length, 2);
  assert.equal(findPrinterEntity(products, 'oki', 'oki-es5162'), null);
  const links = printerLinksFromNames(products, labels);
  const index = buildPrinterIndex(products, 'OKI');
  assert.equal(index.length, labels.length);
  for (const label of labels) {
    const row = index.find(p => p.title === label)!;
    assert.equal(links.find(link => link.label === label)?.href, row.url);
    assert.equal(findPrinterEntity(products, 'oki', row.url.split('/').pop())?.name, label);
  }
  assert.equal(exactPrinterModelMatch('OKI B431dn', analyzeCatalogQuery('B431dn+')), false);
  assert.equal(exactPrinterModelMatch('OKI B431dn+', analyzeCatalogQuery('OKI B431dn+')), true);
  assert.equal(exactPrinterModelMatch('OKI ES5162 LP', analyzeCatalogQuery('OKI ES5162 MFP')), false);
  assert.equal(entitySlug('OKI MB491+LP'), 'oki-mb491-plus-lp');
  assert.equal(entitySlug('HP LaserJet 4000+'), 'hp-laserjet-4000');
  assert.equal(index.find(p => exactPrinterName(p, 'B431dn+'))?.title, 'OKI B431dn+');
  assert.equal(matchingPrinterName(index.find(p => p.title === 'OKI B431dn')!, 'B431dn+'), null);
  assert.equal(legacyOkiPrinterPath(products, 'oki-c5550'), '/tlaciarne/oki/oki-c5550-mfp');
  assert.equal(legacyOkiPrinterPath(products, 'oki-es5162'), '/produkty?s=OKI%20ES5162');
  assert.equal(legacyOkiPrinterPath(products, 'oki-unknown999'), null);
});
