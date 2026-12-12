import test from 'node:test';
import assert from 'node:assert/strict';
import { filterProducts, normalize } from '../src/lib/tm-products-cache.ts';
const products = [
  { id: 1, name: 'Canon CRG-069H čierny kompatibilný toner', sku: 'single-069h' },
  { id: 2, name: 'Canon CRG-069H CMYK kompatibilná sada tonerov (4 ks)', sku: 'set-069h' },
  { id: 3, name: 'Canon CRG-069H azúrový kompatibilný toner', sku: 'cyan-069h' },
  { id: 4, name: 'HP CF530A (205A) čierny kompatibilný toner', sku: 'single-530a' },
  { id: 5, name: 'HP CF530A CF531A CF532A CF533A CMYK kompatibilná sada tonerov', sku: 'set-205a' },
  { id: 6, name: 'Brother TN-248XL čierny kompatibilný toner', sku: 'single-248xl' },
  { id: 7, name: 'Brother TN-248XL CMYK kompatibilná sada tonerov', sku: 'set-248xl' },
  { id: 8, name: 'HP 205A CMYK kompatibilná sada tonerov', sku: 'pack-205a' },
  { id: 9, name: 'HP 205A CMYK sada pre inú tlačiareň', sku: 'wrong-printer' },
  { id: 10, name: 'Canon 205A CMYK sada', sku: 'wrong-brand' },
  { id: 11, name: 'Brother TN-248XLY žltý kompatibilný toner', sku: 'yellow-248' },
  { id: 12, name: 'Brother TN-248XLC azúrový kompatibilný toner', sku: 'cyan-248' },
  { id: 13, name: 'Brother TN-249XLY žltý kompatibilný toner', sku: 'yellow-249' },
  { id: 14, name: 'Brother TN-248Y žltý kompatibilný toner', sku: 'standard-248' },
].map(p => ({ ...p, slug: p.sku, product_type_key: 'compatible', price: 20, stock_status: 'instock', stock_quantity: 10,
  categories: [{ name: 'Tonery', slug: 'tonery' }], compatible_printers: [4, 8, 10].includes(p.id) ? ['HP Color LaserJet Pro M180n'] : p.id === 9 ? ['HP Color LaserJet Pro M280nw'] : [], search_text: normalize(p.name + ' ' + p.sku) }));
(globalThis as any).__TM_PRODUCTS_FILE_CACHE__ = { ok: true, version: 4, generated_at: new Date().toISOString(), total: products.length, products };
const { GET: smartGet } = await import('../src/pages/api/smart-search.ts');
const { GET: productsGet } = await import('../src/pages/api/products.ts');
for (const [query, firstId] of [['Canon CRG-069H', 2], ['Brother TN-248XL', 7], ['TN-248XL yellow', 11], ['TN-248XL azúrový', 12], ['CF53', 5], ['CF530A', 4], ['HP 205A', 8], ['Canon CRG-069H čierny', 1]] as const) {
  test(`${query}: matching packs first, precise single cartridge intent preserved`, async () => {
    assert.equal(filterProducts(products, { search: query })[0]?.id, firstId);
    const list = await (await productsGet({ url: new URL('http://localhost/api/products?search=' + encodeURIComponent(query)) } as any)).json() as any;
    assert.equal(list.products[0]?.id, firstId);
    const smart = await (await smartGet({ url: new URL('http://localhost/api/smart-search?q=' + encodeURIComponent(query)) } as any)).json() as any;
    assert.equal(smart.products[0]?.id, firstId);
  });
}

test('CF53 also finds the named 205A pack, only with matching brand and printer', async () => {
  for (const get of [productsGet, smartGet]) {
    const isSmart = get === smartGet;
    const response = await get({ url: new URL('http://localhost' + (isSmart ? '/api/smart-search?q=' : '/api/products?search=') + 'CF53') } as any);
    const data = await response.json() as any;
    const ids = data.products.map((p: any) => p.id);
    assert.ok(ids.includes(8));
    assert.ok(ids.indexOf(8) < ids.indexOf(4));
    assert.ok(!ids.includes(9));
    assert.ok(!ids.includes(10));
  }
});

test('capacity families keep size, colour-specific codes and unrelated families distinct', () => {
  const ids = (search: string) => filterProducts(products, { search, type: 'compatible' }).map(p => p.id);
  const family = ids('TN-248XL');
  assert.ok(family.includes(11) && family.includes(12));
  assert.ok(!family.includes(13) && !family.includes(14));
  assert.deepEqual(ids('TN-248XLY'), [11]);
  assert.deepEqual(ids('TN-248XLZ'), []);
});

test('compatible sets, singles, drums and other components precede originals and renovations across pages', async () => {
  const { sortProducts } = await import('../src/lib/tm-products-cache.ts');
  const printer = 'Brother HL-L3220CW';
  const rows = [
    [8, 'Brother TN-248 renovovaný toner', 'renovated'],
    [7, 'Brother DR-248 originálny optický valec', 'original'],
    [6, 'Brother WT-229CL nádoba na odpadový toner'],
    [5, 'Brother DR-248 azúrový optický valec'],
    [4, 'Brother TN-248 čierny toner'],
    [3, 'Brother TN-248 azúrový toner'],
    [2, 'Brother DR-248 CMYK sada optických valcov'],
    [1, 'Brother TN-248 CMYK sada tonerov'],
  ].map(([id, title, type]) => ({
    ...products[0], id: Number(id), name: String(title), sku: 'sku-' + id, slug: 'slug-' + id,
    product_type_key: type || 'compatible', compatible_printers: [printer],
    search_text: normalize(title + ' ' + printer), stock_status: id === 1 ? 'outofstock' : 'instock',
  }));
  const ids = (list: any[]) => list.map(p => p.id);
  const expected = [1, 2, 3, 4, 5, 6, 7, 8];
  assert.deepEqual(ids(sortProducts(rows)), expected);
  assert.deepEqual(ids(rows), [...expected].reverse());
  assert.deepEqual(ids(filterProducts(rows, { printer })), expected);
  assert.deepEqual(ids(filterProducts(rows, { brand: 'Brother', stock: 'instock' })), expected.slice(1));
  assert.deepEqual(ids(filterProducts(rows, { type: 'compatible' })), expected.slice(0, 6));
  const store = globalThis as any;
  const previous = store.__TM_PRODUCTS_FILE_CACHE__;
  try {
    store.__TM_PRODUCTS_FILE_CACHE__ = { ...previous, products: rows, total: rows.length, generated_at: '2026-12-01T10:00:00Z' };
    const getIds = async (handler: typeof productsGet, path: string) => {
      const response = await handler({ url: new URL('http://localhost' + path) } as any);
      return ids((await response.json() as any).products);
    };
    const paged = [];
    for (const page of [1, 2, 3]) paged.push(...await getIds(productsGet, '/api/products?printer=HL-L3220CW&per_page=3&page=' + page));
    assert.deepEqual(paged, expected);
    for (const model of ['HL-L3220CW', 'HLL3220CW', 'HL-L3220']) {
      assert.deepEqual(await getIds(productsGet, '/api/products?search=' + model), expected);
      assert.deepEqual(await getIds(smartGet, '/api/smart-search?q=' + model), expected);
    }
  } finally {
    store.__TM_PRODUCTS_FILE_CACHE__ = previous;
  }
});

test('ink packs precede ink cartridges, individual drums and maintenance components', () => {
  const names = ['Epson údržbová súprava', 'Epson fotovalec', 'Epson 603XL čierna atramentová náplň', 'Epson 603XL CMYK sada náplní'];
  const rows = names.map((name, id) => ({ ...products[0], id, name, search_text: normalize(name) }));
  assert.deepEqual(filterProducts(rows, {}).map(p => p.id), [3, 2, 1, 0]);
});

test('one shared CMYK drum is not a set of drums', () => {
  const names = ['HP CE314A (126A) CMYK kompatibilný optický valec', 'HP W1120A (120A) CMYK kompatibilný optický valec',
    'HP W2060A čierny kompatibilný toner', 'HP 117A CMYK kompatibilná sada tonerov'];
  const rows = names.map((name, id) => ({ ...products[0], id, name, search_text: normalize(name) }));
  assert.deepEqual(filterProducts(rows, {}).map(p => p.id), [3, 2, 0, 1]);
});

test('Woo drum titles, descriptions, metadata and colours reserve CMYK for four drums sold together', async () => {
  const { mapProduct } = await import('../src/lib/tm-products-cache.ts');
  const raw = {
    id: 21, slug: 'hp-ce314a', sku: 'CE314A', name: 'HP CE314A CMYK kompatibilný optický valec',
    short_description: '<p>HP CE314A CMYK kompatibilný optický valec. Farba: CMYK. 14 000 strán.</p>',
    description: '<h2>HP CE314A CMYK</h2><ul><li>Farba: CMYK.</li><li>14 000 strán</li></ul>',
    meta_data: [{ key: 'metadescription', value: 'HP CE314A CMYK' }],
    attributes: [{ name: 'Farba', options: ['CMYK'] }, { name: 'OEM', options: ['CE314A'] }],
  };
  for (const name of [raw.name, 'Epson ČB/CMYK originálny optický valec', 'Brother DR-321CL CMYK originálna jednotka optických valcov']) {
    const item = mapProduct({ ...raw, name });
    for (const field of ['name', 'color', 'farba', 'description_html', 'short_description_html', 'description', 'seo_description', 'attributes', 'attributes_all', 'search_text']) {
      assert.doesNotMatch(JSON.stringify(item[field]), /CMYK|ČB\//i, field);
    }
    assert.equal(item.slug, raw.slug);
    assert.match(item.description_html, /<li>14 000 strán<\/li>/);
    assert.match(JSON.stringify(item.attributes), /CE314A/);
  }
  const single = mapProduct({ ...raw, name: 'Brother DR-248 azúrový optický valec', attributes: [{ name: 'Farba', options: ['Azúrová'] }] });
  assert.equal(single.color, 'Azúrová');
  assert.doesNotMatch(single.description_html, /CMYK/i);
  for (const name of ['Brother DR-248 CMYK kompatibilná sada optických valcov (4 ks)', 'Brother DR-243CL CMYK originálne optické valce (4 ks)', 'HP 117A CMYK sada tonerov']) {
    const item = mapProduct({ ...raw, name });
    assert.equal(item.name, name);
    assert.equal(item.color, 'CMYK');
    assert.match(item.description_html, /CMYK/);
  }
});
