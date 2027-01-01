import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { selectProductAlternatives, savingsAgainstOriginal } from "../src/lib/product-alternatives.ts";
const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

function extractFunction(source: string, signature: string) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `Chýba ${signature}`);
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(start, index + 1);
  }
  throw new Error(`Neuzavretá funkcia ${signature}`);
}

test("nové vstupné stránky sú indexovateľné a majú kanonické URL", async () => {
  const sitemap = await read("src/lib/sitemaps.ts");
  assert.match(sitemap, /"\/firemna-tlac"/);
  assert.match(sitemap, /"\/kalkulacka-ceny-tlace"/);
  const firm = await read("src/pages/firemna-tlac.astro");
  const calculator = await read("src/pages/kalkulacka-ceny-tlace.astro");
  assert.match(firm, /canonical=\{canonical\}/);
  assert.match(calculator, /canonical=\{canonical\}/);
  assert.match(firm, /bez povinnosti objednať/i);
  assert.match(calculator, /cena kazety ÷ deklarovaná výťažnosť/i);
});

test("firemný formulár používa existujúci bezpečný kontaktný endpoint", async () => {
  const firm = await read("src/pages/firemna-tlac.astro");
  assert.match(firm, /action="\/api\/contact"/);
  assert.match(firm, /name="privacy"/);
  assert.match(firm, /Bezplatná kontrola firemnej tlače/);
});

test("cena za 1 000 strán sa zobrazí len pri kladnej cene a výťažnosti", async () => {
  const detail = await read("src/scripts/product-detail.js");
  assert.match(detail, /if \(!pages \|\| !Number\.isFinite\(price\) \|\| price <= 0\) return ""/);
  assert.match(detail, /ml\|cl\|dl/);
  assert.match(detail, /count \* perItem/);
  assert.match(detail, /money\(price \* 1000 \/ pages\)/);
  assert.match(detail, /\/ 1 000 strán/);
  assert.doesNotMatch(detail, /€ \/ strana/);
  assert.match(detail, /ceny s DPH a výťažnosti/i);
  assert.match(detail, /Skutočná spotreba závisí od pokrytia tlače/);
});

const current = { id: 1, sku: "C1", slug: "brother-tn-2421", name: "Brother TN-2421 čierny kompatibilný toner",
  product_type_key: "compatible", color: "Čierna", price: 13.05, page_yield: "3 000 strán",
  compatible_printers: ["Brother DCP-L2512D", "Brother HL-L2352DW"] };
const original = { ...current, id: 2, sku: "O2", name: "Brother TN2421 čierny originálny toner", product_type_key: "original", price: 104.66 };
const renovated = { ...current, id: 3, sku: "R3", name: "Brother TN 2421 čierny renovovaný toner", product_type_key: "renovated", price: 41.27 };
const smaller = { ...original, id: 4, sku: "O4", name: "Brother TN-2411 čierny originálny toner", page_yield: "1 200 strán", price: 58.71 };

test("zobrazí nula až tri jedinečné alternatívy a zachová rozličné vyhotovenia", () => {
  for (const rows of [[], [original], [original, renovated], [original, renovated, smaller]]) {
    const found = selectProductAlternatives(current, [current, ...rows, ...rows]).alternatives;
    assert.equal(found.length, rows.length);
    assert.deepEqual(new Set(found.map(a => a.variant.product.id)), new Set(rows.map(p => p.id)));
  }
  assert.equal(selectProductAlternatives(current, [smaller, renovated, original, { ...original, id: 6 }]).alternatives.length, 3);
  const [small] = selectProductAlternatives(current, [smaller]).alternatives;
  assert.equal(small.difference, -1800);
  assert.equal(small.comparable, false);
  const [some] = selectProductAlternatives(current, [{ ...original, compatible_printers: ["Brother HL-L2352DW"] }]).alternatives;
  assert.equal(some.partial, true);
});

test("rovnaká tlačiareň nestačí pri inom druhu, odtieni, OEM, sade alebo značke", () => {
  for (const fields of [
    { name: "Brother WT-220CL nádobka na odpadový toner" }, { name: "Brother DR-241 optický valec" },
    { name: "Canon TN-2421 čierny toner" }, { name: "Brother TN-291K čierny toner" }, { color: "Azúrová" }, { color: "" },
    { name: "Brother TN-2421 čierny toner (2 ks)" }, { name: "Brother TN-2421 čierny toner Dualpack" },
    { compatible_printers: ["Brother HL-9999"] }, { compatible_printers: [] }, { price: 0 }, { price: Infinity },
    { sku: "" }, { product_type_key: "compatible", name: "Brother TN-2421 čierny toner bez čipu" },
  ]) assert.equal(selectProductAlternatives(current, [{ ...original, ...fields }]).alternatives.length, 0, JSON.stringify(fields));
  const ink = { ...current, name: "Canon CLI-8C azúrová atramentová náplň", color: "Azúrová", compatible_printers: ["Canon PIXMA Pro9000"] };
  assert.equal(selectProductAlternatives(ink, [{ ...ink, id: 2, name: "Canon CLI-8PC foto azúrová atramentová náplň" }]).alternatives.length, 0);
  assert.equal(selectProductAlternatives({ ...ink, color: "Čierna", name: "Canon PGI-580PGBK atrament" },
    [{ ...ink, id: 2, color: "Čierna", name: "Canon CLI-581BK atrament" }]).alternatives.length, 0);
});

test("úspora používa aktuálnu cenu rovnocenného originálu", () => {
  assert.equal(savingsAgainstOriginal(current, original), 91.61);
  assert.equal(savingsAgainstOriginal(renovated, original), 63.39);
  for (const item of [smaller, renovated, { ...original, page_yield: "" }, { ...original, color: "Azúrová" },
    { ...original, name: "Brother TN2421 Multipack" }, { ...original, price: 12.99 }, { ...original, price: Infinity }]) {
    assert.equal(savingsAgainstOriginal(current, item), 0);
  }
  const ml = { ...current, name: "Canon PGI-580PGBK čierna atramentová náplň", page_yield: "", capacity: "11,2 ml" };
  const mlOriginal = { ...ml, id: 2, sku: "OEM-2", product_type_key: "original", price: 20.05 };
  assert.equal(selectProductAlternatives(ml, [mlOriginal]).alternatives[0].variant.pages, null);
  assert.equal(savingsAgainstOriginal(ml, mlOriginal), 7);
  assert.equal(savingsAgainstOriginal(ml, { ...mlOriginal, capacity: "25 ml" }), 0);
  const mixed = { ...ml, capacity: "11,2 ml; 600 strán" };
  assert.equal(savingsAgainstOriginal(mixed, { ...mlOriginal, capacity: "22 ml; 600 strán" }), 0);
  assert.equal(savingsAgainstOriginal(mixed, { ...mlOriginal, capacity: "11,2 ml; 600 strán" }), 7);
  assert.equal(savingsAgainstOriginal(mixed, { ...mlOriginal, capacity: "9–11,2 ml; 600 strán" }), 0);
  const paperBundle = { ...ml, name: ml.name + " (2 ks) + GP-501" };
  assert.equal(selectProductAlternatives(paperBundle, [{ ...mlOriginal, name: ml.name + " (2 ks)" }]).alternatives.length, 0);
  assert.equal(savingsAgainstOriginal({ ...current, name: current.name + " (2 ks)" }, { ...original, name: original.name + " (2 ks)" }), 0);
});

test("výťažnosť správne počíta rovnakofarebný dualpack a odmieta ml aj CMYK súčet", async () => {
  const detail = await read("src/scripts/product-detail.js");
  const source = extractFunction(detail, "function numericPageYield(product)");
  const numericPageYield = new Function(`${source}; return numericPageYield;`)() as (product: Record<string, unknown>) => number;
  assert.equal(numericPageYield({ name: "HP CF283XD Dualpack Bk", color: "Čierna", page_yield: "2 x 2200 strán" }), 4400);
  assert.equal(numericPageYield({ name: "HP W1103AD originálne tonery", color: "Čierna", page_yield: "2 x 2500 strán" }), 5000);
  assert.equal(numericPageYield({ name: "Canon PG-540", color: "Čierna", page_yield: "7 ml" }), 0);
  assert.equal(numericPageYield({ name: "HP Troj-Pack CMY", color: "CMY", page_yield: "3 x 2300 strán" }), 0);
  assert.equal(numericPageYield({ name: "Brother Multipack", color: "CMYK", page_yield: "600 strán (BK) + 3 x 600 strán (CMY)" }), 0);
  assert.equal(numericPageYield({ name: "Neoverené balenie", color: "Čierna", page_yield: "3 x 750 strán" }), 0);
});

test("mapovanie katalógu používa CIQ výťažnosť bez zásahu do ceny a URL", async () => {
  const cache = await read("src/lib/tm-products-cache.ts");
  assert.match(cache, /_ciq_yield_pages/);
  assert.match(cache, /normalizeWooPageYield/);
  assert.match(cache, /Objem atramentu ani hmotnosť prášku nie sú počet vytlačených strán/);
  assert.match(cache, /detail_url: `\/produkt\/\$\{product\.slug \|\| product\.id\}`/);
  assert.match(cache, /price: cleanPrice\(product\.price\)/);
});

test('TN-248 compares all four alternatives in both directions using the viewed price', () => {
  const cyan = (id: number, type: string, price: number, xl = false) => ({
    ...current, id, sku: 'cyan-' + id, slug: 'cyan-' + id, product_type_key: type, price,
    color: 'Azúrová', name: 'Brother TN-248' + (xl ? 'XL' : '') + 'C azúrový toner',
    stock_status: 'instock', stock_quantity: 1, page_yield: xl ? '2 300 strán' : '1 000 strán',
    compatible_printers: ['Brother DCP-L3515CDW', 'Brother DCP-L3520CDW'],
  });
  const base = cyan(1, 'original', 72.59);
  const xl = cyan(2, 'compatible', 17.91, true);
  const renewed = cyan(3, 'renovated', 51.03);
  const renewedXL = cyan(4, 'renovated', 66.37, true);
  const oemXL = { ...cyan(5, 'original', 131.85, true), stock_quantity: 0 };
  const offers = [base, renewed, oemXL, renewedXL, xl];
  const result = selectProductAlternatives(base, offers).alternatives;
  assert.deepEqual(result.map(r => [r.variant.product.id, r.delta, r.unitSaving, r.difference]), [
    [2, -5468, 89.3, 1300], [3, -2156, 29.7, 0], [4, -622, 60.2, 1300], [5, 5926, 21, 1300],
  ]);
  assert.equal(selectProductAlternatives(xl, offers).alternatives.find(r => r.variant.product.id === 4)?.delta, 4846);
  assert.equal(savingsAgainstOriginal(xl, oemXL), 113.94);
  assert.equal(savingsAgainstOriginal(xl, base), 0);
  assert.equal(selectProductAlternatives(base, [{ ...xl, page_yield: '' }]).alternatives[0].unitSaving, null);
  const other = { ...xl, id: 8, sku: 'Y', name: 'Brother TN-248XLY žltý toner' };
  const grouped = selectProductAlternatives(base, [other, { ...other, id: 9, sku: 'newY', color: 'Žltá', product_type_key: 'original' },
    { ...xl, id: 10, sku: 'set', name: 'Brother TN-248XL CMYK kompatibilná sada tonerov', color: 'CMYK' },
    { ...xl, id: 11, sku: 'dr', name: 'Brother DR-248CL optický valec' },
    { ...xl, id: 12, sku: 'chip', name: xl.name + ' bez čipu' }]);
  assert.equal(grouped.alternatives.length, 0);
  assert.deepEqual(Object.values(grouped.related).map(list => list.map(r => r.product.id)), [[9], [10], [11], [12]]);
});

test('capacity families keep printer suffixes, colour slots and series boundaries', () => {
  for (const [brand, a, b, same] of [
    ['Brother','LC-427C','LC-427XLC',true], ['Brother','LC-527BK','LC-527XLBK',true],
    ['Brother','TN-625Y','TN-625XLY',true], ['Brother','TN-248M','TN-248XLM',true],
    ['Brother','TN-248C','TN-248XLM',false], ['Brother','TN-2420','TN-2421',false],
    ['Canon','CRG-075C','CRG-075HC',true], ['Canon','PGI-580PGBK','PGI-580XXLPGBK',true],
    ['HP','W2191A','W2191X',true], ['HP','W2191A','W2192X',false], ['Epson','202','202XL',true],
  ] as const) {
    const name = (code: string) => brand + ' ' + code + ' toner';
    const rows = selectProductAlternatives({ ...current, name:name(a) }, [{ ...original, name:name(b) }]);
    assert.equal(rows.alternatives.length, Number(same), a + ' / ' + b);
  }
  const hp = { ...original, name: 'HP 305 atrament', compatible_printers: ['HP DeskJet 2720', 'HP DeskJet 2720e'] };
  const alt = { ...current, name: 'HP 305XL atrament', compatible_printers: hp.compatible_printers };
  assert.equal(selectProductAlternatives(hp,[alt]).alternatives[0].partial, true);
  assert.equal(selectProductAlternatives({ ...hp, compatible_printers: ['HP DeskJet 2720e'] }, [alt]).alternatives.length, 0);
  assert.equal(selectProductAlternatives(current, [{ ...original, compatible_printers: ['Brother HL-L2352DW+'] }]).alternatives.length, 0);
});

test('TN-2421 ranks orderable offers by price, keeping unverified printers separate', () => {
  const cheap = { ...current, stock_status: 'outofstock', stock_quantity: 0, price: 14.34 };
  const stock = { ...renovated, stock_status: 'instock', stock_quantity: 10 };
  const partial = { ...smaller, price: 9, compatible_printers: ['Brother DCP-L2512D'] };
  const offers = [stock, partial, cheap, { ...cheap, id: 8, sku: 'disabled', purchasable: false, price: 4 },
    { ...cheap, id: 9, sku: 'retired', stock_status: 'discontinued', price: 3 }];
  const ranked = selectProductAlternatives(original, offers).alternatives;
  assert.deepEqual(ranked.map(r => [r.variant.product.sku, r.partial, r.delta]), [
    ['C1', false, -9032], ['R3', false, -6339], ['O4', true, -9566],
  ]);
  assert.equal(ranked[0].unitSaving, 86.3);
  assert.equal(selectProductAlternatives(original, [cheap, { ...stock, price: 12 }]).alternatives[0].variant.product.sku, 'R3');
});

import { bundleValues } from "../src/lib/product-alternatives.ts";
import { productSpecifications } from "../src/lib/product-information.ts";
import { mapProduct } from "../src/lib/tm-products-cache.ts";
import { productRating } from "../src/lib/product-presentation.ts";
import { facetCounts, refineProducts } from "../src/lib/catalog-choice.ts";
import { shippingWindow } from "../src/scripts/dispatch-message.js";

test("delivery uses Bratislava cutoff and skips weekends and holidays", () => {
  assert.equal(shippingWindow(new Date("2026-12-11T14:00:00Z")).title,"Odošleme dnes");
  assert.equal(shippingWindow(new Date("2026-12-11T14:01:00Z")).detail,"14. 12.");
  assert.equal(shippingWindow(new Date("2026-12-23T16:01:00Z")).detail,"28. 12.");
});

test("only real Woo product scores with a positive count are displayed", () => {
  const item = {id:123,sku:"test",name:"Canon CRG-067BK",average_rating:"4.80",rating_count:4};
  assert.equal(productRating(mapProduct(item))?.label,"4,8/5 (4 hodnotenia)");
  assert.equal(productRating({...item,rating_count:0}),null);
  assert.equal(productRating({...item,average_rating:"5.1"}),null);
});

test("refinements compose, sort across all pages and leave source order intact",()=>{
  const rows=Array.from({length:15},(_,i)=>({id:i,name:"Canon CRG-067H toner",color:i%2?"Čierna":"Azúrová",
    stock_status:"instock",stock_quantity:i,price:20-i}));
  const query=new URLSearchParams("stock=instock&color=cierna|cyan&size=high&sort=cheap");
  assert.deepEqual(refineProducts(rows,query).map(p=>p.id),rows.slice(1).reverse().map(p=>p.id));
  assert.equal(facetCounts(rows).reduce((n,f)=>n+f.count,0),15);
  assert.equal(rows[0].id,0);
});

test("set savings need four unique, correctly coded and matching single colours",()=>{
  const set={id:501,sku:"S",name:"Canon CRG-067 CMYK kompatibilná sada tonerov (4 ks)",
    color:"CMYK",price:94.69,product_brand:"Canon",product_type_key:"compatible",stock_status:"instock",
    oem_codes:"CRG-067BK CRG067BK CRG-067C CRG-067M CRG-067Y",
    page_yield:"Čierna: 1 350 strán; Azúrová: 1 250 strán; Purpurová: 1 250 strán; Žltá: 1 250 strán",
    compatible_printers:["Canon i-SENSYS LBP631CW"]};
  const {yields}=productSpecifications(set);
  const items=yields.map((y,i)=>({...set,id:502+i,sku:String(i),slug:'item-'+i,name:'Canon '+y.code+' kompatibilný toner',
    price:[26.19,26.22,26.19,26.61][i],color:y.name,page_yield:y.pages+' strán'}));
  const base=selectProductAlternatives(set,items).baseline;
  assert.equal(bundleValues(base,items,yields).total,10521);
  for(const patch of [{page_yield:"900 strán"},{slug:"bez-cipu"},{compatible_printers:[]},{color:"Žltá"},{price:0}]) {
    assert.equal(bundleValues(base,[{...items[0],...patch},...items.slice(1)],yields).total,0);
  }
});

import { hp85Options, modelRestriction } from "../src/lib/product-alternatives.ts";
import { hp85PackPages } from "../src/lib/tm-products-cache.ts";

test("HP CE285AD uses both cartridges once and compares like-for-like original singles", () => {
  const name = "HP 85A / CE285AD – originálne čierne tonery (2 ks)";
  const raw = {id: 38130, name, sku: "018218", slug: "dual", price: "203.46",
    attributes: [{name:"Výťažnosť", options:["2 × 1 600 strán"]}]};
  for (const value of ["1600", "3200"]) {
    const mapped = mapProduct({...raw, meta_data:[{key:"_ciq_yield_pages", value}]});
    assert.equal(mapped.page_yield, "2 × 1 600 strán");
    assert.equal(mapped.yield_pages, "3200 strán");
  }
  assert.equal(hp85PackPages(name, "2 × 1600 strán + 100 strán"), 0);
  assert.equal(hp85PackPages("HP CE285A", "2 × 1 600 strán"), 0);
  const pack = {...raw, price:203.46, product_type_key:"original", color:"Čierna",
    compatible_printers:["HP LaserJet Pro P1102"], page_yield:"2 × 1 600 strán"};
  const single = {...pack, id:38139, name:"HP CE285A čierny originálny toner", sku:"011242", slug:"one",
    stock_status:"instock", stock_quantity:1, page_yield:"1 600 strán", price:110.08};
  const {baseline, alternatives} = selectProductAlternatives(pack, [single]);
  const options = hp85Options(baseline, alternatives, [single]);
  assert.equal(options.pages, 3200);
  assert.equal(options.saving, 1670);
  for (const change of [{price:90}, {product_type_key:"compatible"}, {page_yield:"2 000 strán"},
    {stock_quantity:0}, {compatible_printers:["HP LaserJet Pro P1107"]}]) {
    assert.equal(hp85Options(baseline, alternatives, [{...single,...change}]).saving, 0);
  }
});

test("CE285X upgrade uses current prices and restricts the offer to matching printers", () => {
  const a = {id:37594, sku:"13001", slug:"a", name:"HP CE285A čierny kompatibilný toner", product_type_key:"compatible",
    color:"Čierna", stock_quantity:1, stock_status:"instock", price:10.56, page_yield:"2 000 strán",
    compatible_printers:["HP LaserJet Pro P1102", "HP LaserJet Pro P1107"]};
  const x = {...a, id:43964, sku:"13266", slug:"x", name:"HP CE285X čierny kompatibilný toner",
    price:13.47, page_yield:"3 000 strán", compatible_printers:a.compatible_printers.slice(0,1)};
  const offer = (item:typeof x) => {
    const {baseline, alternatives} = selectProductAlternatives(a, [item]);
    return hp85Options(baseline, alternatives, [item]).upgrade;
  };
  const upgrade = offer(x);
  assert.ok(upgrade);
  assert.deepEqual([upgrade.difference, upgrade.delta, upgrade.unitSaving], [1000,291,15]);
  const keys = modelRestriction(selectProductAlternatives(a,[]).baseline,upgrade.variant);
  assert.ok(keys);
  assert.deepEqual(JSON.parse(keys), [...upgrade.variant.models]);
  assert.equal(offer({...x, price:14})?.delta,344);
  for (const change of [{price:18}, {stock_quantity:0}, {compatible_printers:[]}, {product_type_key:"original"}]) {
    assert.equal(offer({...x,...change}), undefined);
  }
});
