import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { buildProductSeo } from '../src/lib/catalog-seo-text.ts';
import { discoveryPrinterNames, webModelDescription, webProductDescription } from '../src/lib/web-discovery-snippet.ts';
import { supplierCurrentChipGuarantee } from '../src/lib/product-chip.ts';
import { validIndexableProduct } from '../src/lib/seo-catalog.ts';
import { SEARCH_MODEL_PRIORITY } from '../src/data/search-model-priority.ts';

const brother = {
  id: 37471, name: 'Brother TN-2421 čierny kompatibilný toner', product_type_key: 'compatible',
  product_brand: 'Brother', color: 'Čierna', page_yield: '3 000 strán', price: 12.39, stock_quantity: 138,
  stock_status: 'instock', compatible_printers: ['Brother DCP-L2512D', 'Brother DCP-L2532DW', 'Brother DCP-L2552DN'],
  catalog_chip_evidence: { value: 'S čipom', limitation: '' },
  seo_description: 'Brother TN-2421 čierny kompatibilný toner. Výťažnosť 3 000 strán. Záruka 24 mesiacov.',
};

test('reproduced Brother discovery gap: rank the actual DCP-L2532DW and include service and guaranteed chip', () => {
  const base = buildProductSeo(brother);
  assert.match(base.description, /DCP-L2512D/);
  const updated = webProductDescription(brother, base);
  assert.match(updated, /Brother TN-2421 čierny kompatibilný toner/);
  assert.match(updated, /DCP-L2532DW/);
  assert.match(updated, /DCP-L2552DN/);
  assert.match(updated, /Dodávateľ garantuje aktuálny čip/);
  assert.match(updated, /Pomoc aj po nákupe/);
  assert.ok(updated.length <= 158);
  assert.equal(buildProductSeo(brother).description, base.description, 'shared Merchant and Product schema generator unchanged');
});

test('Canon set retains CMYK and quantity with real MF667Cdw and demand-ranked second model', () => {
  const product = { ...brother, id: 52853, name: 'Canon CRG-075 CMYK kompatibilná sada tonerov (4 ks)', product_brand: 'Canon', color: 'CMYK',
    compatible_printers: ['Canon i-SENSYS LBP640', 'Canon i-SENSYS MF664Cdw', 'Canon i-SENSYS MF667Cdw', 'Canon i-SENSYS LBP646Cdw'],
    page_yield: 'Čierna: 1400 strán; Azúrová: 1300 strán', seo_description: 'Kompatibilná sada Canon CRG-075 CMYK. Štyri farby BK, C, M, Y. S čipom. Záruka 24 mesiacov.' };
  const description = webProductDescription(product, buildProductSeo(product));
  for (const fragment of ['CRG-075', 'CMYK', '4 ks', 'MF667Cdw', 'MF664Cdw', 'aktuálny čip', 'Pomoc aj po nákupe']) assert.ok(description.includes(fragment), description);
  assert.doesNotMatch(description, /1400 strán|1300 strán/);
  assert.ok(description.length <= 158);
});

test('real demand beats list order without adding a model or sharing the wrong printer prefix', () => {
  const product = {...brother, name:'HP W1106A (106A) čierny kompatibilný toner', product_brand:'HP', compatible_printers:['HP Laser 107a','HP Laser 107r','HP Laser 107w','HP Laser MFP 135w'], catalog_chip_evidence:{value:'',limitation:''}};
  const models = discoveryPrinterNames(product);
  assert.deepEqual(models.slice(0,2), ['HP Laser 107w','HP Laser MFP 135w']);
  const description = webProductDescription(product, buildProductSeo(product));
  assert.match(description, /\(106A\)/);
  assert.match(description, /Laser 107w, Laser MFP 135w/);
  assert.doesNotMatch(description, /DCP-L2532DW|garantuje aktuálny čip/);
});

test('never claim current chip for no-chip, OEM chip, original, refurbished, bottle or tape', () => {
  for (const product of [
    {...brother, catalog_chip_evidence:{value:'Bez čipu',limitation:''}},
    {...brother, catalog_chip_evidence:{value:'S OEM čipom',limitation:''}},
    {...brother, name:'Epson 103 čierna kompatibilná fľaša atramentu', product_brand:'Epson', compatible_printers:['Epson EcoTank L3250']},
    {...brother, name:'Dymo D1 čierna kompatibilná páska', product_brand:'Dymo', compatible_printers:[]},
    {...brother, product_type_key:'original'},
    {...brother, product_type_key:'renovated'},
  ]) {
    const base=buildProductSeo(product);
    const description=webProductDescription(product,base);
    assert.doesNotMatch(description,/Dodávateľ garantuje aktuálny čip/);
    if (product.product_type_key !== 'compatible') assert.equal(description,base.description);
    else assert.match(description,/Pomoc aj po nákupe/);
  }
});

test('HP+ excluded models are omitted and no unverified model is inferred', () => {
  const p={...brother,name:'HP W1420A čierny kompatibilný toner',product_brand:'HP',compatible_printers:['HP LaserJet M110we','HP LaserJet M110w'],catalog_chip_evidence:{value:'S čipom',limitation:''}};
  assert.deepEqual(discoveryPrinterNames(p),['HP LaserJet M110w']);
  assert.doesNotMatch(webProductDescription(p,buildProductSeo(p)), /M110we/);
  assert.deepEqual(discoveryPrinterNames({...p,compatible_printers:[]}),[]);
});

test('model snippets only promote the compatible kind and exact supplied OEMs; original-only fallback identical', () => {
  const old='Originálne tonery pre model.';
  assert.equal(webModelDescription(old,'Brother DCP-L2532DW','toner',[],false),old);
  const description=webModelDescription(old,'Brother DCP-L2532DW','toner',['TN2411','TN2421'],true);
  assert.match(description,/Kompatibilné tonery pre Brother DCP-L2532DW: TN2411, TN2421/);
  assert.match(description,/Pomoc pri nerozpoznaní tonera, online reklamácia/);
  assert.match(description,/Odpoveď e-mailom do 24 h/);
  assert.ok(description.length<=158);
  const ink=webModelDescription(old,'Epson EcoTank L3250','ink',['103'],true);
  assert.match(ink,/Kompatibilné atramentové náplne pre Epson EcoTank L3250/);
  assert.doesNotMatch(ink,/nerozpoznaní tonera|garantuje aktuálny čip/);
  assert.match(webModelDescription(old,'Brother DCP-L2532DW','other',['DR2401'],true),/Kompatibilný spotrebný materiál/);
});

test('priority data is unique and no raw demand metrics are required at runtime', () => {
  assert.equal(new Set(SEARCH_MODEL_PRIORITY).size, SEARCH_MODEL_PRIORITY.length);
  assert.ok(SEARCH_MODEL_PRIORITY.length > 500);
  assert.ok(SEARCH_MODEL_PRIORITY.every(k=>/^[a-z0-9]+$/.test(k)));
});

test('long identity and unassigned model cannot inject HTML, fabricated availability or a fake price', () => {
  const p={...brother,name:'<b>Brother TN-2421 čierny kompatibilný toner</b><script>evil()</script>', compatible_printers:['<script>evil()</script>','Brother DCP-L2532DW','Brother MFC-'+'1'.repeat(200)],stock_status:'onbackorder',stock_quantity:0};
  const description=webProductDescription(p,buildProductSeo(p));
  assert.ok(description.length<=158);
  assert.doesNotMatch(description,/evil|<|Skladom|€|\d{20}/);
});

test('full shared fixture: all compatible descriptions bounded, chip claims governed and other types unchanged', () => {
  const fixture = JSON.parse(fs.readFileSync(new URL('../.tm-cache/products.json',import.meta.url),'utf8'));
  const products = (Array.isArray(fixture) ? fixture : fixture.products).filter(validIndexableProduct);
  for (const p of products) {
    const base=buildProductSeo(p,products);
    const description=webProductDescription(p,base);
    assert.ok(description.length>=35&&description.length<=158,p.name);
    if (p.product_type_key !== 'compatible') assert.equal(description,base.description,p.name);
    if (description.includes('Dodávateľ garantuje aktuálny čip')) assert.ok(supplierCurrentChipGuarantee(p),p.name);
    assert.doesNotMatch(description,/<[^>]*>/,p.name);
  }
});

test('only the head uses the new product snippet, and the model classification uses material evidence', () => {
  const product = fs.readFileSync(new URL('../src/pages/produkt/[slug].astro',import.meta.url),'utf8');
  assert.match(product,/const description = productSeo\.description;/);
  assert.match(product,/const headDescription = webProductDescription\(product, productSeo\)/);
  assert.match(product,/<SeoHead title=\{title\} description=\{headDescription\}/);
  assert.match(product,/class="summary-subtitle">\{description\}/);
  const model = fs.readFileSync(new URL('../src/pages/tlaciarne/[brand]/[model].astro',import.meta.url),'utf8');
  assert.match(model,/productMaterial\(product\) \|\| consumableKind\(product\)/);
  assert.match(model,/const compatibleForSnippet = allProducts\.filter\(product => product\.product_type_key === "compatible"\)/);
});
