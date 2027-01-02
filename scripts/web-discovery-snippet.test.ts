import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { buildProductSeo } from '../src/lib/catalog-seo-text.ts';
import { hpMarketingTonerCodes, discoveryPrinterNames, webModelDescription, webProductDescription, webProductTitle, webModelTitle, webProductIntro } from '../src/lib/web-discovery-snippet.ts';
import { supplierCurrentChipGuarantee } from '../src/lib/product-chip.ts';
import { validIndexableProduct, printerEntities, productOemCodes } from '../src/lib/seo-catalog.ts';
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

test('HP 220X: expose the queried 4302fdw from the actual seven assigned models', () => {
  const product = { ...brother, id: 52660, product_brand: 'HP',
    name: 'HP 220X / W2200-1-2-3X CMYK – kompatibilná sada (4 ks)',
    color: 'CMYK', compatible_printers: [
      'HP Color LaserJet Pro 4202', 'HP Color LaserJet Pro 4202dn', 'HP Color LaserJet Pro 4202dw',
      'HP Color LaserJet Pro MFP 4302dw', 'HP Color LaserJet Pro MFP 4302fdn',
      'HP Color LaserJet Pro MFP 4302fdw', 'HP Color LaserJet Pro MFP 4303',
    ],
  };
  const description = webProductDescription(product, buildProductSeo(product));
  for (const fact of ['220X', '4 ks', '4302fdw', 'Dodávateľ garantuje aktuálny čip', 'Pomoc aj po nákupe']) assert.ok(description.includes(fact), description);
  assert.ok(description.length <= 158);
  assert.doesNotMatch(description, /4302fdwe/);
  const without = { ...product, compatible_printers: product.compatible_printers.filter(name => !name.endsWith('4302fdw')) };
  assert.doesNotMatch(webProductDescription(without, buildProductSeo(without)), /4302fdw/);
});

test('HP model head exposes exact marketing toner labels from assigned compatible offers', () => {
  const aliases = hpMarketingTonerCodes([
    { name: 'HP 220A / W2200-1-2-3A CMYK – kompatibilná sada (4 ks)' },
    { name: 'HP W2200X (220X) čierny kompatibilný toner' },
    { name: 'HP W2201X (220X) azúrový kompatibilný toner' },
    { name: 'HP W9999A čierny kompatibilný toner' },
    { name: 'Canon W2200A (220A) toner' },
  ]);
  assert.deepEqual(aliases, ['220X', '220A']);
  const description = webModelDescription('', 'HP Color LaserJet Pro MFP 4302fdw', 'toner', [...aliases, 'W2200X', 'W2200A'], true);
  assert.match(description, /220X, 220A/);
  assert.ok(description.length <= 158);
  const title = webModelTitle('Tonery pre HP Color LaserJet Pro MFP 4302fdw', aliases, ['W2200X', 'W2200A']);
  assert.match(title, /4302fdw.*220X/);
  assert.ok(title.length <= 65);
  assert.deepEqual(hpMarketingTonerCodes([{name:'HP W2200X toner'}]), []);
});

test('HP set head: only verified, complete compatible CMYK sets expose their exact benchmark model', () => {
  for (const [family, model] of [['219', '3302fdw'], ['220', '4302fdw']]) {
    for (const suffix of ['A', 'X']) {
      const product = { ...brother, product_brand: 'HP', color: 'CMYK',
        name: `HP ${family}${suffix} / W${family}0-1-2-3${suffix} CMYK – kompatibilná sada (4 ks)`,
        compatible_printers: ['HP Color LaserJet Pro MFP ' + model.toUpperCase()],
      };
      const base = buildProductSeo(product);
      const title = webProductTitle(product, base);
      for (const fact of [`HP ${family}${suffix}`, 'CMYK', 'kompatibilná sada tonerov', 's čipom', model]) assert.ok(title.includes(fact), title);
      assert.ok(title.length <= 65, title);
      for (const invalid of [
        { ...product, compatible_printers: [] },
        { ...product, compatible_printers: ['HP Color LaserJet Pro MFP ' + model + 'e'] },
        { ...product, product_type_key: 'renovated' },
        { ...product, catalog_chip_evidence: { value: 'Bez čipu', limitation: '' } },
        { ...product, name: product.name.replace('(4 ks)', '(2 ks)') },
        { ...product, name: product.name.replace('0-1-2-3' + suffix, '0-1-2-3' + (suffix === 'A' ? 'X' : 'A')) },
      ]) assert.equal(webProductTitle(invalid, base), base.title);
    }
  }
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
    const title=webProductTitle(p,base);
    assert.ok(title.length<=65,p.name);
    if(title!==base.title) {
      assert.equal(p.product_type_key,'compatible',p.name);
      assert.match(p.name,/HP (219|220)[AX].*CMYK.*kompatibilná sada/);
      assert.ok(supplierCurrentChipGuarantee(p),p.name);
    }
    const description=webProductDescription(p,base);
    assert.ok(description.length>=35&&description.length<=158,p.name);
    if (p.product_type_key !== 'compatible') assert.equal(description,base.description,p.name);
    if (description.includes('Dodávateľ garantuje aktuálny čip')) assert.ok(supplierCurrentChipGuarantee(p),p.name);
    assert.doesNotMatch(description,/<[^>]*>/,p.name);
  }
});

test('separate head and visible product snippet without changing shared SEO and model classification', () => {
  const product = fs.readFileSync(new URL('../src/pages/produkt/[slug].astro',import.meta.url),'utf8');
  assert.match(product,/const description = webProductIntro\(product, productSeo\);/);
  assert.match(product,/const title = guide\?\.title \?\? webProductTitle\(product, productSeo\);/);
  assert.match(product,/const headDescription = organicProductDescription\(product, productSeo, guide\?\.description\)/);
  assert.match(product,/<SeoHead title=\{title\} description=\{headDescription\}/);
  assert.match(product,/class="summary-subtitle">\{description\}/);
  const model = fs.readFileSync(new URL('../src/pages/tlaciarne/[brand]/[model].astro',import.meta.url),'utf8');
  assert.match(model,/productMaterial\(product\) \|\| consumableKind\(product\)/);
  assert.match(model,/const compatibleForSnippet = allProducts\.filter\(product => product\.product_type_key === "compatible"\)/);
});

test('model titles retain complete actual OEM variants within the existing SEO limit', () => {
  const b = webModelTitle('Tonery pre Brother DCP-L2532DW', ['TN2421'], ['TN2411','TN2421']);
  assert.match(b, /DCP-L2532DW/);
  assert.match(b, /TN2411/);
  assert.match(b, /TN2421/);
  assert.ok(b.length <= 65);
  const hp = webModelTitle('Tonery pre HP LaserJet M207dw', ['W1350A','W1350X']);
  assert.match(hp, /W1350A, W1350X/);
  assert.doesNotMatch(hp, / a \|/);
  const canon = webModelTitle('Tonery pre Canon i-SENSYS MF667Cdw', ['CRG075','CRG075H'], ['6362C002','6363C002','6364C002','6365C002']);
  assert.match(canon,/MF667Cdw/);
  assert.ok(canon.includes('CRG075, CRG075H') || !canon.includes('CRG075'));
  for (const title of [b,hp,canon]) assert.ok(title.length<=65,title);
  const long = webModelTitle('Spotrebný materiál pre Konica Minolta bizhub PRESS C1070P', ['A'.repeat(50), 'B'.repeat(50)]);
  assert.match(long,/C1070P/);
  assert.doesNotMatch(long,/AAAA|BBBB/);
  assert.ok(long.length<=65);
});
test('visible Brother intro reports the ranked actual example models and preserves factual content', () => {
  const base=buildProductSeo(brother);
  const intro=webProductIntro(brother,base);
  for (const value of ['TN-2421','3 000 strán','24 mesiacov','DCP-L2532DW','DCP-L2552DN','Napr. pre']) assert.ok(intro.includes(value),intro);
  assert.ok(intro.length<=158);
  assert.doesNotMatch(intro,/TN-2420|HL-L9999/);
  assert.equal(webProductIntro({...brother,product_type_key:'original'},base),base.description);
  const authored={...brother,seo_description:base.description};
  assert.equal(webProductIntro(authored,base),base.description);
  assert.equal(webProductIntro({...brother,compatible_printers:['Brother DCP-L2512D']},base),base.description);
  assert.equal(buildProductSeo(brother).description,base.description);
});
test('all visible summaries on the shared catalogue retain the base or use only assigned exact examples', () => {
  const fixture = JSON.parse(fs.readFileSync(new URL('../.tm-cache/products.json',import.meta.url),'utf8'));
  const products = (Array.isArray(fixture) ? fixture : fixture.products).filter(validIndexableProduct);
  let changed=0;
  for (const p of products) {
    const base=buildProductSeo(p,products);
    const intro=webProductIntro(p,base);
    if (intro===base.description) continue;
    changed++;
    assert.equal(p.product_type_key,'compatible');
    assert.ok(intro.length<=158,p.name);
    const models=intro.match(/(?:Napr\. pre|Pre) ([^.]+)\.$/u)?.[1].split(', ') || [];
    assert.ok(models.length>=1,p.name);
    for(const model of models) assert.ok(discoveryPrinterNames(p).includes(model),model);
    assert.ok(intro.startsWith(base.description.split(/ Pre /u)[0]),p.name);
  }
  assert.ok(changed>0);
});

test('long model lists preserve full OEM codes rather than discarding every code', () => {
  const cases = [
    ['Tonery pre HP Color LaserJet Pro MFP 3302FDW', ['W2190', 'W2190A', 'W2190X', 'W2191A']],
    ['Tonery pre Brother DCP-L3520CDW', ['TN248XL','TN248XLC','TN248XLM','TN248XLY']],
    ['Tonery pre Canon i-SENSYS MF667Cdw', ['CRG075','CRG075H','6362C002','6363C002']],
  ] as const;
  for (const [heading,codes] of cases) {
    const title = webModelTitle(heading,[...codes]);
    assert.ok(title.includes(codes[0]), title);
    assert.ok(title.length<=65, title);
    assert.ok(title.includes(heading.split(' ').at(-1)!), title);
    const list=title.split(' – ')[1]?.split(' | ')[0]?.split(', ') || [];
    assert.ok(list.every(code=>(codes as readonly string[]).includes(code)),title);
  }
  const short = webModelTitle('Tonery pre HP LaserJet M110w',['X'.repeat(60),'W1420A','W1420X','Z'.repeat(60)]);
  assert.match(short,/W1420A/);
  assert.doesNotMatch(short,/XXX|ZZZ/);
});

test('entire cached model inventory retains a complete eligible OEM whenever one fits', () => {
  const fixture = JSON.parse(fs.readFileSync(new URL('../.tm-cache/products.json',import.meta.url),'utf8'));
  const products = (Array.isArray(fixture) ? fixture : fixture.products).filter(validIndexableProduct);
  const models = printerEntities(products);
  assert.ok(models.length > 7000);
  let checked=0;
  for(const model of models) {
    const codes=[...new Set(model.products.flatMap(p=>productOemCodes(p)))].slice(0,8);
    if (!codes.length) continue;
    const heading='Tonery pre '+model.name;
    const compact='Tonery '+model.name;
    const title=webModelTitle(heading,codes.slice(0,4),codes.slice(4));
    assert.ok(title.length<=65, title);
    if(codes.some(code=>(compact+' – '+code+' | ToneryMaxim.sk').length<=65)) {
      const shown=title.split(' – ')[1]?.split(' | ')[0]?.split(', ')||[];
      assert.ok(shown.length>0,model.name);
      assert.ok(shown.every(code=>codes.includes(code)),title);
      assert.ok(title.includes(model.name),title);
      checked++;
    }
  }
  assert.ok(checked>1000);
  console.log('OEM title inventory:',models.length,'models;',checked,'with a complete code fitting');
});

