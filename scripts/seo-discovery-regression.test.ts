import assert from "node:assert/strict";
import test from "node:test";
import { advisorMatches } from "../src/lib/advisor-catalog.ts";
import { buildAiProductFeed } from "../src/lib/ai-product-feed.ts";
import { buildChatGptProductFeed } from "../src/lib/chatgpt-product-feed.ts";
import { buildHeurekaFeed } from "../src/lib/heureka-feed.ts";
import { buildMerchantFeed, type MerchantFeedConfig } from "../src/lib/merchant-feed.ts";
import { toMerchantProduct } from "../src/lib/merchant-products.ts";
import { isAvailableNow } from "../src/lib/product-availability.ts";
import { notifyIndexNowAfterProductSync } from "../src/lib/indexnow.ts";

const ORIGIN = "https://www.tonerymaxim.sk";
const GENERATED_AT = "2026-10-27T08:00:00Z";
const config: MerchantFeedConfig = {
  origin: ORIGIN, minimumProducts: 1, shippingPrice: 3.9, freeShippingFrom: 29,
  minHandlingTime: 0, maxHandlingTime: 1, minTransitTime: 1, maxTransitTime: 2,
};

function product(overrides: Record<string, unknown> = {}) {
  return {
    id: 1, slug: "brother-tn-2421", name: "Brother TN-2421 čierny kompatibilný toner",
    price: 20, stock_status: "instock", stock_quantity: 5, product_type_key: "compatible",
    product_brand: "Brother", color: "Čierna", capacity: "3000 strán",
    images: [`${ORIGIN}/images/tn2421.jpg`], categories: [{ name: "Tonery" }],
    description: "Kompatibilný čierny toner pre Brother DCP-L2532DW s výťažnosťou 3000 strán.",
    ...overrides,
  };
}

function setEnv(t: any, name: string, value: string) {
  const before = process.env[name];
  process.env[name] = value;
  t.after(() => {
    if (before === undefined) delete process.env[name];
    else process.env[name] = before;
  });
}

for (const quantity of [null, undefined, "", "  ", 5, "5"]) {
  test(`feed availability matches storefront for available stock ${JSON.stringify(quantity)}`, (t) => {
    setEnv(t, "HEUREKA_FEED_MIN_PRODUCTS", "1");
    const item = product({ stock_quantity: quantity });
    assert.equal(isAvailableNow(item), true);
    assert.equal(toMerchantProduct(item, ORIGIN)?.availability, "in_stock");
    assert.equal(buildMerchantFeed([item], GENERATED_AT, config).stats.includedProducts, 1);
    assert.match(buildHeurekaFeed([item]).xml, /<SHOPITEM>/);
    const aiXml = buildAiProductFeed([item], GENERATED_AT);
    assert.match(aiXml, /<g:availability>in_stock<\/g:availability>/);
    if (quantity == null || String(quantity).trim() === "") {
      assert.doesNotMatch(aiXml, /<tm:stock_quantity>0<\/tm:stock_quantity>/);
    }
  });
}

for (const quantity of [0, "0", -1, "invalid", Infinity]) {
  test(`feeds do not claim availability for unusable stock ${String(quantity)}`, (t) => {
    setEnv(t, "HEUREKA_FEED_MIN_PRODUCTS", "1");
    const item = product({ stock_quantity: quantity });
    assert.equal(isAvailableNow(item), false);
    assert.equal(toMerchantProduct(item, ORIGIN)?.availability, "backorder");
    assert.match(buildMerchantFeed([item], GENERATED_AT, config).xml, /<g:availability>backorder<\/g:availability>/);
    assert.throws(() => buildHeurekaFeed([item]), /safety gate/);
    assert.match(buildAiProductFeed([item], GENERATED_AT), /<g:availability>backorder<\/g:availability>/);
  });
}

test("out-of-stock status overrides a positive quantity in every feed", (t) => {
  setEnv(t, "HEUREKA_FEED_MIN_PRODUCTS", "1");
  const item = product({ stock_status: "outofstock", stock_quantity: 10 });
  assert.equal(toMerchantProduct(item, ORIGIN)?.availability, "backorder");
  assert.throws(() => buildHeurekaFeed([item]), /safety gate/);
  assert.match(buildMerchantFeed([item], GENERATED_AT, config).xml, /<g:availability>backorder<\/g:availability>/);
  assert.match(buildAiProductFeed([item], GENERATED_AT), /<g:availability>backorder<\/g:availability>/);
});

test("AI product feeds preserve an explicit backorder without claiming stock", () => {
  const item = product({ product_type_key: "original", stock_status: "onbackorder", stock_quantity: 0 });
  assert.match(buildAiProductFeed([item], GENERATED_AT), /<g:availability>backorder<\/g:availability>/);
  assert.match(buildChatGptProductFeed([item]).body, /,"backorder","20.00 EUR"/);
});

test("orderable stock transitions match the product page and preserve price and item ID", async () => {
  const { productJsonLd } = await import("../src/lib/seo.ts");
  for (const [status, quantity, expected, schema] of [
    ["outofstock", 0, "backorder", "BackOrder"],
    ["instock", 0, "backorder", "BackOrder"],
    ["instock", 4, "in_stock", "InStock"],
    ["preorder", 0, "pre_order", "PreOrder"],
    ["", null, "unknown", undefined],
  ] as const) {
    const item = product({ id: 50949, product_type_key: "original", price: 42.45, stock_status: status, stock_quantity: quantity });
    const csv = buildChatGptProductFeed([item]).body;
    const xml = buildAiProductFeed([item], GENERATED_AT);
    assert.ok(csv.includes('"50949"') && csv.includes(`"${expected}","42.45 EUR"`));
    assert.ok(xml.includes(`<g:availability>${expected}</g:availability>`));
    assert.equal(csv.includes("Predpokladané dodanie 3–10 pracovných dní"), expected === "backorder");
    assert.equal(xml.includes("<tm:delivery_estimate>"), expected === "backorder" || expected === "in_stock");
    const offer = productJsonLd(ORIGIN, item).offers as { availability?: string };
    assert.equal(offer.availability, schema && `https://schema.org/${schema}`);
  }
});

test("AI catalogue includes private label alternatives with printer brand and exact OEM references", () => {
  const yellow = product({
    name: "Canon CRG-075H žltý kompatibilný toner", product_brand: "Canon", product_type_key: "compatible",
    oem_codes: "6366C002 CRG-075HY", color: "Žltá",
  });
  const xml = buildAiProductFeed([yellow], GENERATED_AT);
  assert.match(xml, /<tm:printer_brand>Canon<\/tm:printer_brand>/);
  assert.match(xml, /<tm:oem_codes>6366C002 CRG-075HY<\/tm:oem_codes>/);
  assert.match(xml, /<tm:color>Žltá<\/tm:color>/);
  assert.match(xml, /<tm:brand>toneryMAXIM<\/tm:brand>/);
  assert.equal(buildChatGptProductFeed([yellow]).count, 1);
  const legacy = { ...yellow, name: "Canon CRG-075H (6366C002) žltý kompatibilný toner", oem_codes: "" };
  assert.match(buildAiProductFeed([legacy], GENERATED_AT), /<tm:search_codes>CRG-075H CRG075H 6366C002<\/tm:search_codes>/);
  const renovated = { ...yellow, name: "Canon CRG-075HY renovovaný toner HATONA", product_type_key: "renovated" };
  assert.match(buildAiProductFeed([renovated], GENERATED_AT), /<tm:brand>Hatona<\/tm:brand>/);
});

test("ChatGPT CSV uses stable item IDs, the actual brand and current EUR pricing", () => {
  const original = product({
    sku: "054480", id: 17, name: "Brother TN-2421 čierny originálny toner", product_type_key: "original", price: 18.5, regular_price: 22,
    description: '<p>Originál, kazeta "Black".</p>',
  });
  const hatona = product({
    id: 19, name: "Renovovaný toner HATONA pre Brother TN-2421", slug: "hatona-tn-2421",
    product_type_key: "renovated", product_brand: "Brother", stock_status: "outofstock",
  });
  const feed = buildChatGptProductFeed([
    original,
    original,
    hatona,
    product({ id: 20 }),
    product({ id: 21, product_type_key: "original", images: ["/images/tm-product-placeholder-box.jpg"] }),
    product({ id: 22, product_type_key: "original", images: ["https://user:pass@example.com/toner.png"] }),
    product({ id: 23, product_type_key: "original", price: 0 }),
  ]);
  assert.equal(feed.count, 3);
  assert.match(feed.body, /"refurbished","https:\/\/www.tonerymaxim.sk\/o-nas","true","14","https:\/\/www.tonerymaxim.sk\/odstupenie-od-zmluvy"/);
  assert.match(feed.body, /Interný kód obchodu \(SKU\): 054480/);
  assert.match(buildAiProductFeed([original], GENERATED_AT), /<tm:sku>054480<\/tm:sku>/);
  assert.match(feed.body, /^item_id,title,description,url,brand,seller_name,image_url,availability,price,target_countries,store_country,sale_price,condition,seller_url,accepts_returns,return_deadline_in_days,return_policy,gtin,mpn\r\n/);
  assert.match(feed.body, /"17","Brother TN-2421 čierny originálny toner","Originál, kazeta ""Black""\. Interný kód obchodu/);
  assert.match(feed.body, /"in_stock","22.00 EUR","\[""SK""\]","SK","18.50 EUR"/);
  assert.match(feed.body, /"Hatona","ToneryMAXIM\.sk".*"backorder"/);
});

test("Shopping set titles identify the exact family and descriptions use only that set’s printers", () => {
  const families = [
    { id: 52830, code: "CRG-045", model: "Canon i-SENSYS LBP611Cn" },
    { id: 52837, code: "CRG-054", model: "Canon i-SENSYS LBP623Cdw" },
    { id: 52853, code: "CRG-075", model: "Canon i-SENSYS LBP646Cdw" },
  ];
  const sets = families.map(({ id, code, model }) => product({
    id, slug: `canon-${code.toLowerCase()}-sada`, name: `Canon ${code} CMYK kompatibilná sada tonerov (4 ks)`,
    product_brand: "Canon", color: "CMYK", compatible_printers: [model, model],
  }));
  const items = buildMerchantFeed(sets, GENERATED_AT, config).xml.split("<item>").slice(1);
  assert.equal(items.length, families.length);
  families.forEach(({ id, code, model }, index) => {
    const xml = items[index];
    assert.ok(xml.includes(`<g:id>${id}</g:id>`));
    assert.ok(xml.includes(`<g:content>Kompatibilná ${code} pre Canon – sada, 4 tonery CMYK</g:content>`));
    assert.ok(xml.includes(`<g:content>Určené pre tlačiarne ${model}. `));
    assert.equal(xml.split(model).length - 1, 1);
    for (const other of families.filter((family) => family.id !== id)) {
      assert.ok(!xml.includes(other.code) && !xml.includes(other.model));
    }
  });
});

test("Shopping preserves the identity of a new mixed pack and does not infer missing printers", () => {
  const pack = product({
    id: 999999, name: "Canon PGI-5/CLI-8 BK+CMYK kompatibilná sada atramentových náplní (5 ks)",
    slug: "canon-pgi5-cli8-sada", product_brand: "Canon", color: "BK+CMYK",
    compatible_printers: [], description: "Sada obsahuje päť atramentových náplní pre farebnú tlač.",
  });
  const { xml } = buildMerchantFeed([pack], GENERATED_AT, config);
  assert.match(xml, /<g:title>Kompatibilná PGI-5\/CLI-8 pre Canon – sada 5 náplní BK\+CMYK<\/g:title>/);
  assert.doesNotMatch(xml, /Určené pre tlačiarne/);
});

test("refurbished ink and toner advertise their own identity, colour and condition", () => {
  const pack = product({ id: 52849, product_type_key: "renovated", price: 32, color: "Čierna",
    name: "Brother LC-123XL CMYK renovovaná sada atramentových náplní Premium (4 ks)",
    slug: "brother-lc123xl-set", gtin: "4006381333931", mpn: "OEM-LC123" });
  const toner = product({ id: 9, slug: "hp-415x-renovovany", product_type_key: "renovated",
    name: "HP W2030X (415X) čierny renovovaný toner HATONA", product_brand: "HP" });
  const multiBlack = product({ ...pack, id: 21, slug: "canon-pfi102-multipack",
    name: "Canon PFI-102 BK+2×MBK+CMY renovovaná sada atramentových náplní (6 ks)", color: "BK+2×MBK+CMY" });
  assert.equal(toMerchantProduct(multiBlack, ORIGIN)?.color, "BK+2×MBK+CMY");
  const [inkXml, tonerXml] = buildMerchantFeed([pack, toner], GENERATED_AT, config).xml.split("<item>").slice(1);
  assert.match(inkXml, /<g:condition>refurbished<\/g:condition>/);
  assert.match(inkXml, /<g:title>Renovovaná LC-123XL pre Brother – sada 4 náplní CMYK Premium<\/g:title>/);
  assert.match(inkXml, /<g:color>CMYK<\/g:color>/);
  assert.match(inkXml, /<g:custom_label_2>ads-set<\/g:custom_label_2>/);
  assert.doesNotMatch(inkXml, /<g:(?:gtin|brand|mpn|excluded_destination)>/);
  assert.match(tonerXml, /<g:title>Renovovaný W2030X \(415X\) pre HP – toner čierny HATONA<\/g:title>/);
  assert.match(tonerXml, /<g:brand>HATONA<\/g:brand>/);
  assert.doesNotMatch(tonerXml, /<g:(?:gtin|mpn|excluded_destination)>/);
});

test("an explicitly curated printer list is emitted once without adding other models", () => {
  const pack = product({
    id: 52849, name: "Canon CRG-067H CMYK kompatibilná sada tonerov", slug: "canon-crg-067h-sada",
    product_brand: "Canon", color: "CMYK", compatible_printers: ["Canon i-SENSYS LBP631Cw", "Other model"],
  });
  const { xml } = buildMerchantFeed([pack], GENERATED_AT, config);
  assert.equal(xml.split("Canon i-SENSYS LBP631Cw").length - 1, 1);
  assert.doesNotMatch(xml, /Other model/);
});

function captureIndexNow(t: any) {
  setEnv(t, "TM_DISABLE_INDEXNOW", "0");
  const payloads: any[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.indexnow.org/indexnow");
    payloads.push(JSON.parse(String(init.body)));
    return new Response(null, { status: 200 });
  });
  return payloads;
}

test("IndexNow reports both old and new URLs after a slug change", async (t) => {
  const payloads = captureIndexNow(t);
  const result = await notifyIndexNowAfterProductSync([product()], [product({ slug: "brother-tn-2421-black" })]);
  const urls = payloads.flatMap((p) => p.urlList);
  assert.ok(urls.includes(`${ORIGIN}/produkt/brother-tn-2421`));
  assert.ok(urls.includes(`${ORIGIN}/produkt/brother-tn-2421-black`));
  assert.equal(new Set(urls).size, urls.length);
  assert.equal(result.accepted, urls.length);
});

test("IndexNow does not make requests for an unchanged catalogue", async (t) => {
  const payloads = captureIndexNow(t);
  assert.equal((await notifyIndexNowAfterProductSync([product()], [product()])).status, "skipped");
  assert.equal(payloads.length, 0);
});

test("IndexNow preserves deletion notifications and deduplicates product URLs", async (t) => {
  const payloads = captureIndexNow(t);
  await notifyIndexNowAfterProductSync([product()], []);
  const urls = payloads.flatMap((p) => p.urlList);
  assert.equal(urls.filter((url: string) => url === `${ORIGIN}/produkt/brother-tn-2421`).length, 1);
});

test("IndexNow price change reaches actual model, OEM and printer brand pages", async (t) => {
  const payloads = captureIndexNow(t);
  const old = product({ product_brand: "toneryMAXIM", compatible_printers: ["Brother DCP-L2532DW"] });
  const unrelated = product({ id: 2, slug: "canon-crg-075", name: "Canon CRG-075 toner", product_brand: "Canon", compatible_printers: ["Canon i-SENSYS MF667Cdw"] });
  const result = await notifyIndexNowAfterProductSync([old, unrelated], [{ ...old, price: 22 }, unrelated]);
  const urls = payloads.flatMap(p => p.urlList);
  for (const path of ["/produkt/brother-tn-2421", "/tlaciarne/brother/brother-dcp-l2532dw", "/oem/tn2421", "/znacky/brother", "/tlaciarne/brother"]) {
    assert.ok(urls.includes(ORIGIN + path), path);
  }
  assert.ok(!urls.some(url => url.includes("canon") || url.includes("/znacky/tonerymaxim")));
  assert.equal(result.status, "accepted");
  assert.equal(new Set(urls).size, urls.length);
});

test("IndexNow detects membership changes and notifies old and new exact entities", async (t) => {
  const payloads = captureIndexNow(t);
  const old = { ...product(), compatible_printers: ["Brother DCP-L2532DW", "Brother DCP-L2512D"] };
  assert.equal((await notifyIndexNowAfterProductSync([old], [{ ...old, compatible_printers: [...old.compatible_printers].reverse() }])).status, "skipped");
  assert.equal(payloads.length, 0);
  await notifyIndexNowAfterProductSync([old], [{ ...old, name: "Brother TN-2411 čierny kompatibilný toner", compatible_printers: ["Brother DCP-L2552DN"] }]);
  const urls = payloads.flatMap(p => p.urlList);
  for (const path of ["/tlaciarne/brother/brother-dcp-l2532dw", "/tlaciarne/brother/brother-dcp-l2552dn", "/oem/tn2421", "/oem/tn2411"]) {
    assert.ok(urls.includes(ORIGIN + path), path);
  }
});

test("IndexNow notifies a removed offer and its existing related model aliases", async (t) => {
  const payloads = captureIndexNow(t);
  const hp = product({ id: 3, slug: "hp-ce278a", name: "HP CE278A kompatibilný toner", compatible_printers: ["HP LaserJet Pro MFP M1536dnf"] });
  const remaining = product({ id: 4, slug: "hp-ce278a-original", name: "HP CE278A originálny toner", compatible_printers: ["HP LaserJet Pro M1536dnf"] });
  await notifyIndexNowAfterProductSync([hp, remaining], [remaining]);
  const urls = payloads.flatMap(p => p.urlList);
  assert.ok(urls.includes(ORIGIN + "/produkt/hp-ce278a"));
  assert.ok(urls.includes(ORIGIN + "/tlaciarne/hp/hp-laserjet-pro-m1536dnf"));
  assert.ok(urls.includes(ORIGIN + "/oem/ce278a"));
  assert.ok(!urls.includes(ORIGIN + "/tlaciarne/hp/hp-laserjet-pro-mfp-m1536dnf"));
  assert.ok(!urls.includes(ORIGIN + "/produkt/hp-ce278a-original"));
});

test("disabled IndexNow never makes an external request", async (t) => {
  const payloads = captureIndexNow(t);
  process.env.TM_DISABLE_INDEXNOW = "1";
  assert.equal((await notifyIndexNowAfterProductSync([], [product()])).status, "skipped");
  assert.equal(payloads.length, 0);
});


test("advisor distinguishes the shop SKU, catalogue ID and printed OEM and keeps real variants", async () => {
  const common = { product_brand: "Epson", product_type_key: "compatible", name: "Epson 405XL kompatibilná atramentová náplň",
    compatible_printers: ["Epson WorkForce WF-7830DTWF"] };
  const cyan = product({ ...common, sku: "0207", id: 11, color: "Azúrová" });
  const yellow = product({ ...common, sku: "207", id: 12, color: "Žltá" });
  const other = product({ name: "HP 207A čierny originálny toner", id: 207, sku: "A-12", product_brand: "HP", product_type_key: "original" });
  const kit = product({ ...common, name: "Epson 405XL CMYK kompatibilná sada", id: 14, sku: "KIT", color: "CMYK" });
  const items = [cyan, yellow, other, kit];
  const find = (input: Record<string, string>) => advisorMatches(items, new URLSearchParams(input));
  assert.deepEqual(await find({ sku: "0207" }), [cyan]);
  assert.deepEqual(await find({ sku: "207" }), [yellow]);
  assert.deepEqual(await find({ id: "207" }), [other]);
  assert.deepEqual(await find({ sku: "207", id: "207" }), []);
  assert.deepEqual(await find({ nazov: common.name }), [cyan, yellow]);
  assert.deepEqual(await find({ kod: "405XL", typ: "compatible", farba: "cyan", balenie: "kus", znacka: "Epson", diel: "ink" }), [cyan]);
  assert.deepEqual(await find({ kod: "405XL", balenie: "sada" }), [kit]);
  assert.deepEqual(await find({ model: "Epson WorkForce WF7830DTWF", farba: "yellow" }), [yellow]);
  assert.deepEqual(await find({ model: "WF7830DTWF", farba: "yellow" }), [yellow]);
  assert.deepEqual(await find({ model: "Epson WF7830DTWF", farba: "yellow" }), [yellow]);
  assert.deepEqual(await find({ model: "Epson WorkForce WF7830DTW", sku: "207" }), []);
  assert.deepEqual(await find({ sku: "207", typ: "original" }), []);
  assert.deepEqual(await find({ sku: "207", diel: "drum" }), []);
  assert.deepEqual(await advisorMatches([other], new URLSearchParams({ sku: "207" })), []);
});

test("advisor distinguishes a labelled photo shade and recognizes a numeric OEM in the title", async () => {
  const photo = product({ name: "Epson T378XL kompatibilná náplň", product_brand: "Epson", color: "Azúrová", description: "Farba: Svetlá azúrová Kapacita: 10 ml", sku: "LC" });
  const cyan = { ...photo, description: "Farba: Azúrová Kapacita: 10 ml", sku: "C" };
  const numeric = product({ name: "OKI C532 (46490401) žltý originálny toner", product_brand: "OKI" });
  const dual = product({ name: "Konica Minolta TN216Y/TN319Y kompatibilný toner", product_brand: "Konica Minolta" });
  const exv = product({ name: "Canon C-EXV 11 čierny originálny toner", product_brand: "Canon" });
  const items = [photo, cyan, numeric, dual, exv];
  const find = (input: Record<string, string>) => advisorMatches(items, new URLSearchParams(input));
  assert.deepEqual(await find({ kod: "T378XL", farba: "light cyan" }), [photo]);
  assert.deepEqual(await find({ kod: "T378XL", farba: "cyan" }), [cyan]);
  assert.deepEqual(await find({ kod: "46490401" }), [numeric]);
  assert.deepEqual(await find({ kod: "TN319Y" }), [dual]);
  assert.deepEqual(await find({ kod: "CEXV11" }), [exv]);
  assert.deepEqual(await find({ kod: "C-EXV 11" }), [exv]);
  assert.deepEqual(await find({ kod: "11" }), []);
  const short = product({ name: "Canon C-EXV 8C azúrová tonerová náplň", product_brand: "Canon" });
  const dymo = product({ name: "DYMO originál páska 45013 D1 Black On White Tape (12mm)", product_brand: "DYMO" });
  assert.deepEqual(await advisorMatches([short], new URLSearchParams({ kod: "CEXV8C" })), [short]);
  assert.deepEqual(await advisorMatches([dymo], new URLSearchParams({ kod: "45013" })), [dymo]);
  const tape = product({ name: "BROTHER TZ131 páska (12mm)", product_brand: "Brother" });
  const dell = product({ name: "Dell 593-10329 (NX994) renovovaný toner", product_brand: "Dell" });
  const lookup = (kod: string) => advisorMatches([tape, dell], new URLSearchParams({ kod }));
  assert.deepEqual(await lookup("12mm"), []);
  assert.deepEqual(await lookup("593"), []);
  assert.deepEqual(await lookup("593-10329"), [dell]);
  const unbranded = { ...photo, product_type_key: "compatible" };
  const original = { ...photo, product_type_key: "original" };
  const pair = [original, unbranded];
  assert.deepEqual(await advisorMatches(pair, new URLSearchParams({ kod: "T378XL" })), [unbranded, original]);
  assert.match(buildAiProductFeed([photo], GENERATED_AT), /<tm:color>Svetlá azúrová/);
});

test("Paid single inks and toners identify compatibility before the printer manufacturer", () => {
  const ink = product({ name: "Brother LC-3237BK čierna kompatibilná atramentová náplň",
    categories: [{ name: "Atramentové náplne" }], color: "Čierna" });
  const toner = product({ id: 2, slug: "tn-2421-test", compatible_printers: ["Brother DCP-L2532DW"] });
  const approved = product({ id: 37542, slug: "crg-070h-test", name: "Canon CRG-070H čierny kompatibilný toner",
    product_brand: "Canon", compatible_printers: ["Canon i-SENSYS MF465dw"] });
  const hp = product({ id: 3, slug: "hp-30x", name: "HP CF230X (30X) čierny kompatibilný toner", product_brand: "HP" });
  const { xml } = buildMerchantFeed([ink, toner, approved, hp], GENERATED_AT, config);
  assert.match(xml, /<g:title>Kompatibilná LC-3237BK pre Brother – čierna atramentová náplň<\/g:title>/);
  assert.match(xml, /<g:title>Kompatibilný TN-2421 pre Brother – čierny toner<\/g:title>/);
  assert.match(xml, /Kompatibilný CF230X \(30X\) pre HP – čierny toner/);
  assert.match(xml, /Určené pre tlačiarne Canon i-SENSYS MF465dw\./);
});

test("changed Woo price reaches Google, Heureka, public AI XML and ChatGPT CSV for the same renovated item", (t) => {
  setEnv(t, "HEUREKA_FEED_MIN_PRODUCTS", "1");
  for (const price of [22.45, 18.35]) {
    const item = product({ name: "Renovovaný toner HATONA pre Brother TN-2421", product_type_key: "renovated", price, regular_price: 25 });
    const merchant = buildMerchantFeed([item], GENERATED_AT, config).xml;
    assert.ok(merchant.includes(`<g:price>${price} EUR</g:price>`));
    assert.ok(merchant.includes("<g:condition>refurbished</g:condition>"));
    const heureka = buildHeurekaFeed([item]).xml;
    assert.ok(heureka.includes(`<PRICE_VAT>${price}</PRICE_VAT>`));
    assert.ok(heureka.includes("Náplne a tonery - renovované</CATEGORYTEXT>"));
    assert.doesNotMatch(heureka, /<ITEM_TYPE>/);
    const ink = { ...item, name: "Renovovaná atramentová náplň HATONA", slug: "renovovana-atramentova-napln" };
    const drum = { ...item, name: "Brother DR-1030 čierny renovovaný optický valec Patent Free", slug: "brother-dr-1030-valec", id: 44075 };
    assert.throws(() => buildHeurekaFeed([ink, drum]), /safety gate/);
    assert.match(heureka, /<PARAM_NAME>Značka<\/PARAM_NAME>\s*<VAL>HATONA<\/VAL>/);
    assert.doesNotMatch(heureka, /<MANUFACTURER>/);
    const ai = buildAiProductFeed([item], GENERATED_AT);
    assert.ok(ai.includes(`<g:price>${price} EUR</g:price>`));
    assert.match(ai, /<tm:regular_price>25\.00 EUR<\/tm:regular_price>/);
    assert.ok(ai.includes(`<tm:sale_price>${price} EUR</tm:sale_price>`));
    assert.ok(ai.includes("<g:condition>refurbished</g:condition>"));
    assert.ok(buildChatGptProductFeed([item]).body.includes(`"SK","${price} EUR"`));
  }
});


test("AI XML emits sale prices only for a valid discount at EUR precision", () => {
  for (const regular_price of [undefined, 20, 19, 20.001, "invalid", Infinity]) {
    const xml = buildAiProductFeed([product({ regular_price })], GENERATED_AT);
    assert.match(xml, /<g:price>20\.00 EUR<\/g:price>/);
    assert.doesNotMatch(xml, /<tm:(?:regular|sale)_price>/);
  }
});

test("Heureka delivery includes pickup, courier and COD at both sides of the free shipping threshold", (t) => {
  setEnv(t, "HEUREKA_FEED_MIN_PRODUCTS", "1");
  for (const [price, pickup, courier, cash] of [[28.99, "2.90", "3.90", "4.10"], [29, "0.00", "0.00", "1.20"]]) {
    const { xml } = buildHeurekaFeed([product({ price })]);
    for (const id of ["DPD_PICKUP", "GLS_PARCELSHOP"]) {
      assert.ok(xml.includes(`<DELIVERY_ID>${id}</DELIVERY_ID>\n      <DELIVERY_PRICE>${pickup}</DELIVERY_PRICE>\n      <DELIVERY_PRICE_COD>${cash}</DELIVERY_PRICE_COD>`));
    }
    for (const id of ["DPD", "GLS"]) assert.ok(xml.includes(`<DELIVERY_ID>${id}</DELIVERY_ID>\n      <DELIVERY_PRICE>${courier}</DELIVERY_PRICE>`));
  }
});

test("the imported cartridge identity agrees across the shop, ads and shopping channels", async (t) => {
  setEnv(t, "HEUREKA_FEED_MIN_PRODUCTS", "1");
  const { mapProduct } = await import("../src/lib/tm-products-cache.ts");
  const { toAdsProduct } = await import("../src/lib/ads-products.ts");
  const { productJsonLd } = await import("../src/lib/seo.ts");
  const { productSpecifications } = await import("../src/lib/product-information.ts");
  const mapped = mapProduct({
    ...product(), images: [{ src: ORIGIN + "/images/cartridge.jpg" }],
    brands: [{ name: "Brother" }], global_unique_id: "9780306406157",
    attributes: [
      { name: "Typ produktu", options: ["Kompatibilný"] },
      { name: "MPN", options: ["TN-2421"] },
      { name: "Značka náplne", options: ["TestPrint"] },
      { name: "EAN náplne", options: ["4006381333931"] },
    ],
    meta_data: [{ key: "tm_cartridge_mpn", value: "TEST-3000" }],
  });
  assert.equal(mapped.product_type_key, "compatible");
  assert.equal(mapped.product_brand, "Brother");
  const feeds = [
    buildMerchantFeed([mapped], GENERATED_AT, config).xml,
    buildAiProductFeed([mapped], GENERATED_AT),
    buildChatGptProductFeed([mapped]).body,
  ];
  for (const feed of feeds) {
    for (const value of ["TestPrint", "4006381333931", "TEST-3000"]) assert.ok(feed.includes(value), value);
    assert.ok(!feed.includes("9780306406157"));
  }
  const he = buildHeurekaFeed([{ ...mapped, manufacturer_name: "Test factory" }]).xml;
  assert.match(he, /<MANUFACTURER>Test factory<\/MANUFACTURER>/);
  assert.match(he, /<VAL>TestPrint<\/VAL>/);
  assert.match(he, /<EAN>4006381333931<\/EAN>/);
  assert.ok(productSpecifications(mapped).facts.some(f => f.label === "Značka" && f.value === "TestPrint"));
  assert.equal(productJsonLd(ORIGIN, mapped).mpn, "TEST-3000");
  assert.equal(toAdsProduct(mapped, ORIGIN)?.brand, "TestPrint");
  for (const label of ["Brother", "ToneryMAXIM.sk", "Generic", "Bez značky", ""]) {
    const generic = { ...mapped, cartridge_brand: label, cartridge_mpn: "", cartridge_gtin: "0000000000000" };
    const ads = toAdsProduct(generic, ORIGIN);
    assert.equal(ads?.brand, "");
    assert.equal(ads?.identifier_exists, false);
    assert.equal(buildChatGptProductFeed([generic]).count, 1);
    assert.equal(productJsonLd(ORIGIN, generic).mpn, undefined);
    assert.doesNotMatch(buildHeurekaFeed([generic]).xml, /<EAN>|<MANUFACTURER>/);
    assert.match(buildMerchantFeed([generic], GENERATED_AT, config).xml, /<g:identifier_exists>no</);
  }
});

test("supplier unit 300918 with a matching visible cartridge description publishes ORINK", (t) => {
  setEnv(t, "HEUREKA_FEED_MIN_PRODUCTS", "1");
  const item = product({ id: 50949, sku: "300918", product_brand: "Canon", name: "Canon C-EXV 33 čierny kompatibilný toner",
    description: "Čierny kompatibilný toner ORINK pre Canon C-EXV 33 (2785B002) a zariadenia Canon imageRUNNER." });
  assert.match(buildChatGptProductFeed([item]).body, /"ORINK","ToneryMAXIM.sk"/);
  assert.match(buildMerchantFeed([item], GENERATED_AT, config).xml, /<g:brand>ORINK<\/g:brand>/);
  assert.match(buildAiProductFeed([item], GENERATED_AT), /<tm:brand>ORINK<\/tm:brand>/);
  assert.match(buildHeurekaFeed([item]).xml, /<VAL>ORINK<\/VAL>/);
  for (const changes of [{ sku: "another" }, { description: "Alternatíva ku kazete ORINK" }, { description: "Kompatibilný toner ORINK pre Canon C-EXV 35" }]) {
    assert.equal(buildChatGptProductFeed([{ ...item, ...changes }]).count, 0);
  }
});

test("Paid pack quantity stays visible without inventing counts, yields or other variants", async () => {
  const {shoppingTitle, shoppingDescription} = await import("../src/lib/shopping-text.ts");
  const pack = (s: string) => shoppingTitle(s, "ads-set", "ink", "", "");
  assert.equal(pack("Renovovaná sada atramentových náplní pre Canon PFI-102 BK+2×MBK+CMY (6 ks)"),
    "Renovovaná sada 6 náplní pre Canon PFI-102 BK+2×MBK+CMY");
  assert.equal(pack("Kompatibilné pre Brother LC-552XL CMYK – sada atramentových náplní"),
    "Kompatibilná sada náplní pre Brother LC-552XL CMYK");
  assert.match(pack("Kompatibilné pre HP 924E CMYK – sada nefunguje v HP+ (4 ks)"), /4 náplní pre HP 924E CMYK – nefunguje v HP\+$/);
  const title = "Kompatibilný toner pre Canon CRG-067HBK – čierna";
  const single = (description: string) => shoppingTitle(title, "ads-standard", "toner", "CRG-067HBK", description);
  assert.match(single("Canon CRG-067HBK čierny kompatibilný toner. 3130 strán."), /3 130 strán$/);
  assert.doesNotMatch(single("Canon CRG-067BK čierny kompatibilný toner. 1350 strán."), /strán/);
  assert.equal(shoppingDescription("Test.. Určené pre tlačiarne ABC. 2.5 ml.", "XYZ"), "Kód náplne: XYZ. Test. Určené pre tlačiarne ABC. 2.5 ml.");
});

test('Full GPT catalog separates printer, seller and product brand without weakening merchant rules', async () => {
  const { buildGptCatalog } = await import('../src/lib/gpt-catalog.ts');
  const models = Array.from({length: 17}, (_, i) => 'Brother DCP-' + i);
  const items = [
    product({ sku: '001', compatible_printers: [...models, models[0]], image: '/images/tm-product-placeholder-box.jpg', cartridge_brand: 'Brother', mpn: 'TN-2421' }),
    product({ id: 2, slug: 'other', stock_quantity: 0, stock_status: 'outofstock', price: 12.35, regular_price: 15, images: [], sku: '=1+2', description: 'Text, "test"\nnový' }),
    product({ id: 3, slug: 'original', product_type_key: 'original' }),
    product({ id: 4, slug: 'renov', product_type_key: 'renovated', name: 'Brother TN-2421 renovovaný toner HATONA' }),
  ];
  const result = await buildGptCatalog([...items, items[0], product({ id: 5, price: 0 })], GENERATED_AT);
  assert.equal(result.count, 4);
  const [header, first, second, third, fourth, end] = result.body.split('\r\n');
  assert.equal(end, '');
  assert.match(header, /product_type,brand,printer_brand/);
  assert.match(first, /"compatible","toneryMAXIM","Brother"/);
  assert.match(first, /"ToneryMAXIM.sk","SK","",""/);
  assert.match(first, /Brother DCP-16","17"/);
  assert.match(first, /placeholder-box.jpg","true"/);
  assert.match(second, /"'=1\+2"/);
  assert.match(second, /"12.35","backorder","0"/);
  assert.match(second, /Text, ""test"" nový/);
  assert.match(third, /"original","Brother","Brother"/);
  assert.match(fourth, /"renovated","Hatona","Brother"/);
  assert.equal(buildChatGptProductFeed(items.slice(0, 2)).count, 0);
});

test('Full GPT catalog preserves all public IDs across batches and refreshes price and availability', async () => {
  const { buildGptCatalog } = await import('../src/lib/gpt-catalog.ts');
  const batch = Array.from({ length: 205 }, (_, i) => product({
    id: i + 1, slug: 'brother-' + i, price: i + 1, images: [],
    stock_quantity: i % 2, cartridge_brand: '', product_brand: 'Brother',
  }));
  const original = await buildGptCatalog(batch, GENERATED_AT);
  const updated = await buildGptCatalog([product({ id: 1, slug: 'brother-0', price: 11.76 }), ...batch.slice(1)], '2026-12-12T08:30:00Z');
  assert.equal(original.count, 205);
  assert.equal(updated.count, original.count);
  const rows = original.body.trim().split('\r\n').slice(1);
  assert.equal(new Set(rows.map(line => line.split(',')[0])).size, 205);
  assert.ok(rows.every(line => line.includes('"compatible","toneryMAXIM","Brother"')));
  assert.equal(rows.filter(line => line.includes('"backorder"')).length, 103);
  assert.match(updated.body.split('\r\n')[1], /"11.76","in_stock","5"/);
  assert.ok(updated.body.includes('2026-12-12T08:30:00Z'));
});

test('Product brand agrees on details, JSON-LD, AI XML and both CSVs for singles and sets', async () => {
  const { productSpecifications } = await import('../src/lib/product-information.ts');
  const { productJsonLd } = await import('../src/lib/seo.ts');
  const { buildGptCatalog } = await import('../src/lib/gpt-catalog.ts');
  for (const [type, printer, label, expected] of [
    ['original', 'HP', 'originálny toner', 'HP'],
    ['original', 'Canon', 'originálny toner', 'Canon'],
    ['original', 'OKI', 'originálny valec', 'OKI'],
    ['compatible', 'Brother', 'kompatibilný toner', 'toneryMAXIM'],
    ['compatible', 'Canon', 'CMYK kompatibilná sada tonerov (4 ks)', 'toneryMAXIM'],
    ['renovated', 'HP', 'renovovaný toner HATONA', 'Hatona'],
    ['renovated', 'Canon', 'CMYK renovovaná sada tonerov Hatona (4 ks)', 'Hatona'],
    ['renovated', 'OKI', 'renovovaný toner', 'Abix'],
    ['renovated', 'Brother', 'CMYK renovovaná sada tonerov (4 ks)', 'Abix'],
  ]) {
    const item = product({ name: printer + ' ' + label, sku: '001', product_brand: printer, product_type_key: type,
      attributes: [{ name: 'Značka', options: [printer] }], mpn: 'AB123', gtin: '9780306406157' });
    const facts = productSpecifications(item).facts.filter(f => f.label.startsWith('Značka'));
    assert.deepEqual(facts.map(f => f.value), [expected]);
    const ld = productJsonLd(ORIGIN, item);
    assert.deepEqual(ld.brand, { '@type': 'Brand', name: expected });
    assert.ok(buildAiProductFeed([item], GENERATED_AT).includes('<tm:brand>' + expected + '</tm:brand>'));
    const csv = buildChatGptProductFeed([item]).body;
    assert.ok(csv.includes('"' + expected + '","ToneryMAXIM.sk"'));
    assert.ok((await buildGptCatalog([item], GENERATED_AT)).body.includes('"' + expected + '","' + printer + '"'));
    if (type !== 'original') {
      assert.equal(ld.mpn, undefined);
      assert.ok(csv.endsWith(',"",""\r\n'));
    }
  }
  const unknown = product({ product_type_key: 'product', name: 'Páska', sku: '041955' });
  assert.equal(productSpecifications(unknown).facts.some(f => f.label === 'Značka'), false);
  assert.equal(buildChatGptProductFeed([unknown]).count, 0);
  assert.ok((await buildGptCatalog([unknown], GENERATED_AT)).body.includes('"product","",""'));
});

test("Single paid refurbished toners use declared colour only on an exact, unqualified reference", async () => {
  const { shoppingTitle } = await import("../src/lib/shopping-text.ts");
  const title = "Renovovaný toner pre Kyocera TK-580C";
  const format = (color: string, name = title, label = "ads-standard", kind = "toner", code = "TK-580C") =>
    shoppingTitle(name, label, kind, code, `Kyocera ${code} renovovaný toner. Kapacita 2800 strán.`, color);
  for (const [source, expected] of [["Čierna","čierny"],["Azúrová","azúrový"],["Purpurová","purpurový"],["Žltá","žltý"]]) {
    const once = format(source);
    assert.equal(once, `Renovovaný ${expected} toner pre Kyocera TK-580C`);
    assert.equal(format(source, once), once);
  }
  for (const color of ["", "CMYK", "constructor", "Sivá"]) assert.equal(format(color), title);
  for (const suffix of [" Patent Free", " Hatona", " azúrový", " (4 ks)"]) {
    assert.equal(format("Azúrová", title + suffix), title + suffix);
  }
  assert.equal(format("Azúrová", title, "organic-only"), title);
  assert.equal(format("Azúrová", title, "ads-set"), title);
  assert.equal(format("Azúrová", title, "ads-premium", "ink"), title);
  assert.equal(format("Azúrová", title, "ads-premium", "toner", "TK-580M"), title);
});

test('Offer timestamps distinguish same-day changes, no-op syncs and local-only Woo dates', async () => {
  const { trackOfferChanges, lastProductChange } = await import('../src/lib/catalog-freshness.ts');
  const first = '2026-12-15T08:01:00.000Z';
  const second = '2026-12-15T09:30:00.000Z';
  const initial = product();
  const a = product({price: 15});
  const b = product({price: 14});
  const same = product({price: 14});
  const sold = product({price: 14, stock_quantity: 0});
  trackOfferChanges([], [initial], first);
  assert.equal('offer_changed_at' in initial, false);
  trackOfferChanges([initial], [a], first);
  trackOfferChanges([a], [b], second);
  trackOfferChanges([b], [same], '2026-12-15T10:00:00.000Z');
  trackOfferChanges([same], [sold], '2026-12-15T11:00:00.000Z');
  assert.equal(Reflect.get(a, 'offer_changed_at'), first);
  assert.equal(Reflect.get(b, 'offer_changed_at'), second);
  assert.equal(Reflect.get(same, 'offer_changed_at'), second);
  assert.equal(Reflect.get(sold, 'offer_changed_at'), '2026-12-15T11:00:00.000Z');
  assert.equal(lastProductChange('2026-12-15T08:00:00', true, second), second);
  assert.equal(lastProductChange('2026-12-15T12:00:00', true, second), '2026-12-15T12:00:00.000Z');
  assert.equal(lastProductChange('2026-12-15T12:00:00', false), '2026-12-15');
});

test('The product page and three AI feeds share declared facts without borrowing MPN or assuming a chip', async () => {
  const { mapProduct } = await import('../src/lib/tm-products-cache.ts');
  const { productJsonLd } = await import('../src/lib/seo.ts');
  const { buildGptCatalog } = await import('../src/lib/gpt-catalog.ts');
  const { offerSummary } = await import('../src/lib/catalog-offer-facts.ts');
  const { productSpecifications } = await import('../src/lib/product-information.ts');
  const attr = {name: 'Čip', options: ['Bez čipu']};
  const mapped = mapProduct({...product(), attributes: [attr]});
  assert.equal(mapped.catalog_chip, 'Bez čipu');
  assert.equal(mapProduct({...product(), attributes: [{...attr, visible: false}]}).catalog_chip, '');
  const item = product({name:'HP 219X W2190-1-2-3X kompatibilná sada tonerov', product_brand:'HP',
    warranty:'24 mesiacov', catalog_chip: mapped.catalog_chip, capacity:'BK 3200, C/M/Y 2500 strán',
    description:'Podrobný text. '.repeat(400), mpn:'W2190X'});
  const data = productJsonLd(ORIGIN, item) as any;
  assert.equal(data.mpn, undefined);
  assert.equal(productSpecifications(item).chip, 'Bez čipu');
  const summary = offerSummary(item);
  assert.match(summary, /W2190X W2191X W2192X W2193X/);
  assert.match(summary, /Čip: Bez čipu/);
  assert.match(summary, /Záruka: 24 mesiacov/);
  assert.doesNotMatch(offerSummary(product()), /Čip:/);
  assert.equal(data.additionalProperty.map((f:any) => f.name + ': ' + f.value + '.').join(' '), summary);
  for (const body of [buildAiProductFeed([item], GENERATED_AT), buildChatGptProductFeed([item]).body,
    (await buildGptCatalog([item], GENERATED_AT)).body]) {
    assert.ok(body.includes(summary));
    assert.ok(body.indexOf(summary) < body.indexOf('Podrobný text'));
  }
});

test('Repeated OEM projections are removed in JSON-LD, XML and both CSVs without splitting multi-word codes', async () => {
  const { displayOemCodes } = await import('../src/lib/catalog-offer-facts.ts');
  const { productJsonLd } = await import('../src/lib/seo.ts');
  const { buildGptCatalog } = await import('../src/lib/gpt-catalog.ts');
  for (const list of ['W2190X', 'W2190X, W2191X, W2192X, W2193X', '0455B002, C-EXV 21Y', '14N1068B (No. 100XL)']) {
    const tokens = list.replaceAll(', ', ' ');
    const item = product({oem_codes: [list, tokens, tokens].join(' ')});
    assert.equal(displayOemCodes(item), list);
    const json = productJsonLd(ORIGIN, item) as any;
    assert.equal(json.additionalProperty[0].value, list);
    const xml = buildAiProductFeed([item], GENERATED_AT);
    assert.ok(xml.includes('<tm:oem_codes>' + list + '</tm:oem_codes>'));
    for (const output of [xml, buildChatGptProductFeed([item]).body, (await buildGptCatalog([item], GENERATED_AT)).body]) {
      assert.ok(output.includes('Nahrádza OEM: ' + list + '.'));
      assert.ok(!output.includes('Nahrádza OEM: ' + list + ' ' + tokens));
    }
  }
  for (const value of ['C-EXV 21Y C-EXV 21M', 'CRG-075 CRG-075H', 'W2190A W2190X W2190A', '00121 00122']) {
    assert.equal(displayOemCodes(product({oem_codes:value})), value);
  }
});

test("Canon CRG toner in a legacy cartridge URL keeps its laser category", () => {
  const canon = product({
    id: 43250, name: "Canon CRG-055BK čierny renovovaný toner HATONA",
    slug: "renovovany-toner-hatona-pre-canon-cartridge-055-black-s-cipom",
    product_type_key: "renovated", product_brand: "Canon", price: 72.58,
    description: "Čierny renovovaný toner Canon CRG-055BK.",
  });
  const { xml } = buildMerchantFeed([canon], GENERATED_AT, config);
  assert.match(xml, /<g:custom_label_1>toner<\/g:custom_label_1>/);
  assert.match(xml, /<g:custom_label_2>ads-premium<\/g:custom_label_2>/);
  const ink = { ...canon, name: "Canon PG-40 čierna renovovaná atramentová náplň",
    slug: "canon-cartridge-pg-40", categories: [{ name: "Atramentové náplne" }],
    description: "Renovovaná čierna náplň Canon PG-40." };
  assert.equal(toMerchantProduct(ink, ORIGIN)?.materialType, "ink");
});

test("Final Shopping OEM-first formatter applies equally to ordinary and approved titles", async () => {
  const { frontloadShoppingTitle } = await import("../src/lib/shopping-text.ts");
  const cases: [string, string][] = [
    ["Kompatibilná sada pre Canon CRG-075 – 4 tonery CMYK", "Kompatibilná CRG-075 pre Canon – sada, 4 tonery CMYK"],
    ["Kompatibilná sada 4 tonerov pre Canon CRG-075H CMYK", "Kompatibilná CRG-075H pre Canon – sada 4 tonerov CMYK"],
    ["Kompatibilná sada pre Canon PGI-580XXL/CLI-581XXL – 5 atramentových náplní", "Kompatibilná PGI-580XXL/CLI-581XXL pre Canon – sada, 5 atramentových náplní"],
    ["Kompatibilná sada pre Canon PGI-580XXL/CLI-581XXL – 6 atramentových náplní", "Kompatibilná PGI-580XXL/CLI-581XXL pre Canon – sada, 6 atramentových náplní"],
    ["Kompatibilný čierny toner pre Canon CRG-075 (6365C002)", "Kompatibilný CRG-075 (6365C002) pre Canon – čierny toner"],
    ["Kompatibilný čierny toner pre HP W2190A (219A)", "Kompatibilný W2190A (219A) pre HP – čierny toner"],
    ["Renovovaný toner pre HP W2190X (219X) čierny s OEM čipom Patent Free", "Renovovaný W2190X (219X) pre HP – toner čierny s OEM čipom Patent Free"],
    ["Renovovaná sada 6 náplní pre Canon PFI-102 BK+2×MBK+CMY", "Renovovaná PFI-102 pre Canon – sada 6 náplní BK+2×MBK+CMY"],
    ["Kompatibilná sada pre HP CC530A–CC533A – 4 tonery CMYK", "Kompatibilná CC530A–CC533A pre HP – sada, 4 tonery CMYK"],
    ["Renovovaná sada tonerov pre Xerox Phaser 6510 / WorkCentre 6515 CMYK (4 ks) – východná norma (EEU)", "Renovovaná Phaser 6510 / WorkCentre 6515 pre Xerox – sada tonerov CMYK (4 ks) – východná norma (EEU)"],
    ["Kompatibilná azúrová náplň pre HP Universal Ink, 1 000 ml", "Kompatibilná azúrová náplň pre HP Universal Ink, 1 000 ml"],
  ];
  for (const [before, expected] of cases) {
    const after = frontloadShoppingTitle(before);
    assert.equal(after, expected);
    assert.equal(frontloadShoppingTitle(after), after);
    assert.ok(after.length <= 150);
    assert.match(after, /^(?:Kompatibiln[ýáé]|Renovovan[ýáé]) /u);
  }
  assert.equal(frontloadShoppingTitle("Kompatibilný čierny toner pre Brother TN-627BK", "ORINK"), "Kompatibilný TN-627BK pre Brother – čierny toner – ORINK");
  const { approvedListings } = await import("../src/lib/merchant-approved-listings.ts");
  for (const [id, listing] of approvedListings) {
    const after = frontloadShoppingTitle(listing.title);
    assert.notEqual(after, listing.title, `Reviewed creative ${id} must not bypass the OEM-first rule`);
    assert.ok(after.length <= 150);
  }
  const pgis = [54286, 54287].map((id, i) => product({
    id, slug: `canon-pgi580-${i}`, name: `Canon PGI-580XXL/CLI-581XXL kompatibilná sada atramentových náplní (${i + 5} ks)`,
    product_brand: "Canon", color: "BK+CMYK", categories: [{ name: "Atramentové náplne" }]
  }));
  const items = buildMerchantFeed(pgis, GENERATED_AT, config).xml.split("<item>").slice(1);
  assert.match(items[0], /<g:content>Kompatibilná PGI-580XXL\/CLI-581XXL pre Canon – sada, 5 atramentových náplní<\/g:content>/);
  assert.match(items[1], /<g:content>Kompatibilná PGI-580XXL\/CLI-581XXL pre Canon – sada, 6 atramentových náplní<\/g:content>/);
  // An organic-only listing must retain its approved title and destination.
  const organic = buildMerchantFeed([{ ...pgis[0], price: 9 }], GENERATED_AT, config).xml;
  assert.match(organic, /<g:content>Kompatibilná sada pre Canon PGI-580XXL\/CLI-581XXL – 5 atramentových náplní<\/g:content>/);
  assert.match(organic, /<g:excluded_destination>Shopping_ads<\/g:excluded_destination>/);
});


test('all discovery descriptions contain the same declared printer models even when Woo prose is short', async t => {
  setEnv(t, 'HEUREKA_FEED_MIN_PRODUCTS', '1');
  const { catalogPrinterNames, catalogPrinterSentence } = await import('../src/lib/catalog-offer-facts.ts');
  const { productJsonLd } = await import('../src/lib/seo.ts');
  const { buildProductSeo } = await import('../src/lib/catalog-seo-text.ts');
  const { buildGptCatalog } = await import('../src/lib/gpt-catalog.ts');
  const models = ['Canon i-SENSYS MF667Cdw', 'Canon i-SENSYS LBP646Cdw', 'Canon i-SENSYS LBP647Cdw'];
  const item = product({id: 901000, name: 'Canon CRG-075 CMYK kompatibilná sada tonerov', product_brand: 'Canon',
    compatible_printers: [...models, models[0], ' ', null], sku:'CRG075-FIXTURE', price:125.28,
    description:'Sada obsahuje štyri tonery.', seo_description:'Canon CRG-075 kompatibilná sada tonerov.'});
  assert.deepEqual(catalogPrinterNames(item), models);
  assert.match(catalogPrinterSentence(item, 320, 4), /MF667Cdw/);
  const json = productJsonLd(ORIGIN, item);
  const ai = buildAiProductFeed([item], GENERATED_AT);
  const csv = buildChatGptProductFeed([item]).body;
  const full = (await buildGptCatalog([item], GENERATED_AT)).body;
  const heureka = buildHeurekaFeed([item]).xml;
  const google = buildMerchantFeed([item], GENERATED_AT, config).xml;
  const descriptions = [
    String(json.description), ai.match(/<g:description>(.*?)<\/g:description>/s)?.[1],
    csv, full, heureka.match(/<DESCRIPTION>(.*?)<\/DESCRIPTION>/s)?.[1],
    google.match(/<g:description>(.*?)<\/g:description>/s)?.[1],
  ];
  for (const desc of descriptions) {
    for (const model of models) assert.ok(desc?.includes(model), model);
    assert.ok(!desc?.includes('MF667Cde'));
  }
  assert.match(buildProductSeo(item).description, /MF667Cdw/);
  assert.match(ai, /<g:price>125.28 EUR<\/g:price>/);
  assert.match(heureka, /<PRICE_VAT>125.28<\/PRICE_VAT>/);
  assert.match(csv, /"125.28 EUR"/);
  assert.equal((json.offers as any).price,'125.28');
  assert.equal(catalogPrinterSentence({...item, compatible_printers:[]}), '');
  assert.equal(catalogPrinterSentence(item, 5), '');
  const bounded = catalogPrinterSentence(item, models[0].length);
  assert.ok(bounded.endsWith(models[0]+'.'));
  assert.ok(!bounded.includes(models[1]));
  assert.doesNotMatch(catalogPrinterSentence({...item, compatible_printers:['<script>bad()</script>', '0', null]}), /bad\(\)|null/);
});

test("one missing image and a low nonzero count never block other offers", (t) => {
  setEnv(t, "HEUREKA_FEED_MIN_PRODUCTS", "8000");
  const good = product({ id: 51001, slug: "test-with-photo" });
  const missing = product({ id: 51299, slug: "test-without-photo", image: "", images: [] });
  const rows = [good, missing];
  const google = buildMerchantFeed(rows, GENERATED_AT, {...config, minimumProducts: 8000});
  assert.equal(google.stats.includedProducts, 1);
  assert.match(google.xml, /<g:id>51001<\/g:id>/);
  assert.doesNotMatch(google.xml, /<g:id>51299<\/g:id>/);
  const ai = buildAiProductFeed(rows, GENERATED_AT);
  assert.match(ai, /<g:id>51001<\/g:id>/);
  assert.match(ai, /<g:id>51299<\/g:id>/);
  assert.match(buildHeurekaFeed(rows).xml, /<ITEM_ID>51001<\/ITEM_ID>/);
  assert.throws(() => buildMerchantFeed([], GENERATED_AT, config), /safety gate/);
  assert.throws(() => buildHeurekaFeed([]), /safety gate/);
});
