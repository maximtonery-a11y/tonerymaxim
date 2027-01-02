import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCatalogQuery, partialProductCodeMatch, findExactProductIdentityMatches } from '../src/lib/catalog-query.ts';
import { filterProducts, normalize } from '../src/lib/tm-products-cache.ts';

const products = ['530', '531', '532', '533'].flatMap((number, color) =>
  ['compatible', 'original', 'renovated'].map((type, variant) => ({
    id: color * 3 + variant + 1, name: `HP CF${number}A toner ${type}`, sku: `CF${number}A-${type}`,
    product_type_key: type, stock_status: 'instock', compatible_printers: ['HP Color LaserJet Pro M180n'],
    search_text: normalize(`HP CF${number}A toner ${type} HP Color LaserJet Pro M180n`),
  })),
);

for (const query of ['CF53', 'cf53', 'HP CF53', 'CF-53', 'CF 53', 'CF530']) {
  test(`unfinished OEM ${query} finds the matching products`, () => {
    const found = filterProducts(products, { search: query });
    assert.equal(found.length, query === 'CF530' ? 3 : 12);
  });
}
test('prefix results retain explicit product type filters', () => {
  for (const type of ['compatible', 'original', 'renovated']) {
    const found = filterProducts(products, { search: 'CF53', type });
    assert.equal(found.length, 4);
    assert.ok(found.every(p => p.product_type_key === type));
  }
});
test('full OEM never widens to other colours or unknown suffixes', () => {
  assert.deepEqual(filterProducts(products, { search: 'CF530A' }).map(p => p.id), [1, 2, 3]);
  assert.equal(filterProducts(products, { search: 'CF530B' }).length, 0);
  assert.equal(filterProducts(products, { search: 'Canon CF53' }).length, 0);
  assert.equal(filterProducts(products, { search: 'CF53999' }).length, 0);
});
test('an existing exact code takes precedence over longer codes', () => {
  const exact = { ...products[0], id: 100, name: 'HP CF53 toner', sku: 'CF53', search_text: 'hp cf53 toner' };
  assert.deepEqual(filterProducts([...products, exact], { search: 'CF53' }).map(p => p.id), [100]);
});
test('prefix fallback does not weaken exact identity purchase matching', () => {
  assert.equal(findExactProductIdentityMatches(products, 'CF53').length, 0);
  assert.equal(partialProductCodeMatch({ name: 'HP CE285A', compatible_printers: ['HP CF530A'], slug: 'old-cf530a' }, analyzeCatalogQuery('CF53')), false);
});
test('special chip variants are excluded from prefix browsing', () => {
  const special = ['bez čipu', 's OEM čipom', 'Hatona'].map((label, i) => ({
    ...products[0], id: 101 + i, name: `HP CF530A ${label}`, search_text: normalize(`HP CF530A ${label}`),
  }));
  assert.deepEqual(filterProducts([...products, ...special], { search: 'CF53' }).map(p => p.id), filterProducts(products, { search: 'CF53' }).map(p => p.id));
});
test('Brother TN-B023 keeps its full compound OEM identity', () => {
  const toner = { id: 200, name: 'Brother TN-B023 kompatibilný toner', sku: '15082', product_type_key: 'compatible', search_text: 'brother tn-b023 kompatibilny toner' };
  for (const query of ['TN-B023', 'TNB023', 'Brother TN-B023', 'tn b023']) {
    assert.deepEqual(filterProducts([toner, ...products], { search: query }).map(p => p.id), [200]);
    assert.equal(findExactProductIdentityMatches([toner], query).length, 1);
  }
});

// Real-world HP 303X report: the partially typed suffix must match the
// actual printed identities, but never be accepted as an exact purchase code.
const inkRows = [
  [301, 'HP T6N03AE (303XL) trojfarebná originálna atramentová náplň', '052345', 'original'],
  [302, 'HP T6N04AE čierna (303XL) originálna atramentová náplň', '052344', 'original'],
  [303, 'HP T6N03AE (303XXL) trojfarebná renovovaná atramentová náplň', '10000211', 'renovated'],
  [304, 'HP T6N04AE (303XXL) čierna renovovaná atramentová náplň', '10000210', 'renovated'],
  [305, 'HP T6N01AE (303) čierna originálna atramentová náplň', '052343', 'original'],
  [306, 'Canon 303X200 toner', 'other-303', 'original'],
  [307, 'HP T6N04AE (303XXL) renovovaná Hatona', 'special-303', 'renovated'],
  [308, 'HP T7N10AE originálna náplň', 'old-303', 'original'],
].map(([id, name, sku, type]) => ({ id: Number(id), name: String(name), sku: String(sku),
  slug: id === 308 ? 'legacy-303xll' : String(sku), product_type_key: String(type), price: 20,
  stock_status: 'instock', compatible_printers: ['HP ENVY Photo 6230'],
  search_text: normalize(String(name) + ' HP ENVY Photo 6230' + (id === 308 ? ' 303xll' : '')) }));
const expectedInk = [301, 302, 303, 304];
for (const query of ['303x', '303X', 'HP 303X', 'HP303X', 'HP 303 X', '303-X']) {
  test(`${query}: suffix prefix finds only real 303XL and 303XXL identities, with type filters`, () => {
    const ids = (rows: any[]) => rows.map(p => p.id).sort((a,b) => a-b);
    assert.deepEqual(ids(filterProducts(inkRows, { search: query })), expectedInk);
    assert.deepEqual(ids(filterProducts(inkRows, { search: query, type: 'original' })), [301, 302]);
    assert.deepEqual(ids(filterProducts(inkRows, { search: query, type: 'renovated' })), [303, 304]);
    assert.equal(findExactProductIdentityMatches(inkRows, query).length, 0);
  });
}
test('alpha-ended prefix is not an alias for an unrelated number, printer text or old slug', () => {
  assert.equal(filterProducts(inkRows, { search: '303XZ' }).length, 0);
  assert.equal(filterProducts(inkRows, { search: 'Canon 303X' }).length, 0);
  assert.deepEqual(filterProducts(inkRows, { search: '303XL' }).map(p => p.id).sort(), [301,302]);
  assert.equal(partialProductCodeMatch(inkRows[7], analyzeCatalogQuery('303X')), false);
});
test('suffix prefix works for other manufacturers and OEM attributes omitted from fulltext', () => {
  const p = {id: 401, name: 'Epson T055 compatible ink', sku: '001', oem_codes: 'T055XLA',
    product_type_key: 'compatible', search_text: 'epson t055 compatible ink'};
  assert.deepEqual(filterProducts([p], { search: 'Epson T055X' }).map(p => p.id), [401]);
  assert.equal(findExactProductIdentityMatches([p], 'T055X').length, 0);
});
// Exercise both real API handlers and the actual URLs produced by the badges.
test('autocomplete shares complete catalogue counts and only offers real results', async () => {
  const rows = [...inkRows, ...products, ...Array.from({length: 16}, (_,i) => ({
    ...inkRows[0], id: 500+i, name: `HP TEST700XL ink ${i}`, sku: `test700-${i}`, slug: `test700-${i}`,
    product_type_key: i < 10 ? 'original' : 'renovated', search_text: `hp test700xl ink ${i}`,
  }))];
  (globalThis as any).__TM_PRODUCTS_FILE_CACHE__ = {ok:true, version:4, generated_at: '2027-01-02T03:00:00Z', total: rows.length, products:rows};
  const {GET: listGet} = await import('../src/pages/api/products.ts');
  const {GET: smartGet} = await import('../src/pages/api/smart-search.ts');
  for (const q of ['303x', 'HP 303X', '303XL', '303XXL', '303XZ', 'CF53', 'Canon CF53', 'TEST700X', 'HP ENVY Photo 6230']) {
    const smart = await (await smartGet({url:new URL('http://localhost/api/smart-search?q='+encodeURIComponent(q))} as any)).json() as any;
    const list = await (await listGet({url:new URL('http://localhost/api/products?per_page=96&s='+encodeURIComponent(q))} as any)).json() as any;
    const ids = new Set(list.products.map((p:any)=>p.id));
    assert.equal(smart.products.length, Math.min(12,list.total), q);
    assert.ok(smart.products.every((p:any)=>ids.has(p.id)),q);
    assert.equal(smart.productGroups.reduce((sum:number,g:any)=>sum+g.count,0), list.total,q);
    for (const group of smart.productGroups) {
      const target = new URL(group.url, 'http://localhost');
      assert.equal(target.pathname,'/produkty',q);
      assert.equal(target.searchParams.get('s'),q);
      const filtered = await (await listGet({url:new URL('/api/products'+target.search+'&per_page=96',target)} as any)).json() as any;
      assert.equal(filtered.total,group.count, q+' '+group.type);
      assert.ok(filtered.products.every((p:any)=>p.product_type_key===group.type));
    }
  }
});
