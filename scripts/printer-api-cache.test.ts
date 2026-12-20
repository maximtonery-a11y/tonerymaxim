import assert from 'node:assert/strict';
import test from 'node:test';
import { GET } from '../src/pages/api/printers.ts';
import { refineProducts } from '../src/lib/catalog-choice.ts';

test('printer API keeps known brands, does not retain arbitrary URL inputs and replaces old generations', async () => {
  const state = globalThis as any;
  state.__TM_PRODUCTS_FILE_CACHE__ = { ok: true, version: 4, generated_at: 'generation-1', total: 2, products: [
    { id: 1, name: 'HP toner', price: '10', compatible_printers: ['HP LaserJet M110w'] },
    { id: 2, name: 'Brother toner', price: '11', compatible_printers: ['Brother DCP-L2532DW'] },
  ] };
  async function get(brand = '') {
    const response = await GET({ url: new URL(`http://localhost/api/printers?brand=${encodeURIComponent(brand)}`) } as any);
    assert.equal(response.status, 200);
    return response.json();
  }
  assert.equal((await get()).printers.length, 2);
  const hp = await get('HP');
  assert.deepEqual(await get('hp'), hp);
  assert.equal(hp.printers[0].title, 'HP LaserJet M110w');
  assert.equal((await get('brother')).printers[0].title, 'Brother DCP-L2532DW');
  for (let i = 0; i < 2_000; i++) assert.equal((await get(`unknown-brand-${i}`)).printers.length, 0);
  assert.equal(state.__TM_PRINTERS_INDEX__.size, 3);
  state.__TM_PRODUCTS_FILE_CACHE__ = { ok: true, version: 4, generated_at: 'generation-2', total: 1, products: [
    { id: 3, name: 'HP next toner', price: '12', compatible_printers: ['HP LaserJet M1132'] },
  ] };
  assert.equal((await get('HP')).printers[0].title, 'HP LaserJet M1132');
  assert.equal(state.__TM_PRINTERS_INDEX__.size, 1);
  assert.ok([...state.__TM_PRINTERS_INDEX__.values()].every((v: any) => v.generatedAt === 'generation-2'));
});

test('all catalog brands are available in the directory API and smaller model brands resolve', async () => {
  const state = globalThis as any;
  const models = ['HP LaserJet M110w', 'Konica Minolta bizhub C227', 'DEVELOP ineo+ 227', 'Sharp MX-2610N', 'Pantum P2500', 'Utax P-4030', 'Brother DCP-L2532DW', 'Canon PIXMA TS3350', 'Epson EcoTank L3250', 'Samsung ML-2165', 'Xerox Phaser 3020', 'Lexmark C530', 'Kyocera FS-1035', 'OKI B431', 'Ricoh SP 3400', 'Toshiba e-STUDIO 163', 'Dell 1100'];
  const productBrands = ['HP', 'Konica Minolta', 'Develop', 'Sharp', 'Pantum', 'Utax', 'Brother', 'Canon', 'Epson', 'Samsung', 'Xerox', 'Lexmark', 'Kyocera', 'OKI', 'Ricoh', 'Toshiba', 'Dell'];
  const noModels = ['Dymo', 'STAR', 'Panasonic', 'IBM', 'Philips', 'Citizen', 'Fujitsu', 'Olivetti', 'Seikosha', 'Casio', 'Selex'];
  const products = [...productBrands, ...noModels].map((brand, i) => ({
    id: i + 1, name: `${brand} test toner`, slug: `test-${i}`, price: 10,
    product_brand: brand, cartridge_brand: 'ORINK', product_type_key: 'original',
    stock_status: 'outofstock', compatible_printers: models[i] ? [models[i]] : [],
  }));
  state.__TM_PRODUCTS_FILE_CACHE__ = { ok: true, version: 4, generated_at: 'brand-directory-1', total: products.length, products };
  const get = async (brand = '') => {
    const response = await GET({ url: new URL(`http://localhost/api/printers?brand=${encodeURIComponent(brand)}`) } as any);
    assert.equal(response.status, 200);
    return response.json();
  };
  const directory = (await get()).brands;
  assert.equal(products.length, 28);
  assert.equal(directory.length, products.length);
  assert.equal(new Set(directory.map((brand: any) => brand.slug)).size, products.length);
  assert.equal(directory[0].title, 'HP');
  assert.ok(!directory.some((brand: any) => brand.title === 'ORINK'));
  for (const [i, brand] of productBrands.entries()) {
    const entry = directory.find((item: any) => item.title.toLowerCase() === brand.toLowerCase());
    assert.ok(entry, brand);
    assert.equal(entry.url, `/tlaciarne/${entry.slug}`);
    assert.equal((await get(entry.slug)).printers[0].title, models[i]);
    assert.equal((await get(brand)).printers[0].title, models[i]);
  }
  for (const brand of noModels) {
    const entry = directory.find((item: any) => item.title === brand);
    assert.ok(entry, brand);
    const url = new URL(entry.url, 'https://www.tonerymaxim.sk');
    assert.equal(url.pathname, '/produkty');
    assert.equal(url.searchParams.get('refine'), '1');
    assert.equal(url.searchParams.get('brand'), brand);
    assert.deepEqual(refineProducts(products, url.searchParams).map(product => product.product_brand), [brand]);
  }
  state.__TM_PRODUCTS_FILE_CACHE__ = { ok: true, version: 4, generated_at: 'brand-directory-2', total: 1, products: [products[0]] };
  assert.deepEqual((await get()).brands.map((brand: any) => brand.title), ['HP']);
});
