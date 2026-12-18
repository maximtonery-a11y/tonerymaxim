import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

function mockProduct(id: number) {
  return {
    id,
    sku: `TM-${id}`,
    name: `HP Test ${id} kompatibilný toner`,
    slug: `hp-test-${id}-kompatibilny-toner`,
    price: "12.90",
    regular_price: "12.90",
    sale_price: "",
    stock_quantity: 10,
    stock_status: "instock",
    images: [{ src: `https://example.test/product-${id}.jpg` }],
    description: `Testovací produkt ${id}`,
    short_description: "Kompatibilný toner",
    categories: [{ id: 1, name: "Tonery", slug: "tonery" }],
    tags: [],
    attributes: [
      { id: 1, name: "Typ produktu", slug: "typ-produktu", options: ["Kompatibilný"] },
      { id: 2, name: "Kompatibilné tlačiarne", slug: "kompatibilne-tlaciarne", options: ["HP LaserJet Test"] },
    ],
    meta_data: [],
  };
}

test("WooCommerce katalóg načíta všetky strany, prežije 429 a uloží kompletnú cache", async () => {
  const products = Array.from({ length: 235 }, (_, index) => mockProduct(index + 1));
  const cacheDir = await mkdtemp(join(tmpdir(), "tm-woo-cache-"));
  const expectedAuth = `Basic ${Buffer.from("ck_test:cs_test").toString("base64")}`;
  let pageTwoAttempts = 0;

  const server = createServer((request, response) => {
    const url = new URL(request.url || "/", "http://127.0.0.1");
    if (url.pathname !== "/wp-json/wc/v3/products") {
      response.writeHead(404).end("not found");
      return;
    }
    if (request.headers.authorization !== expectedAuth) {
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ code: "woocommerce_rest_cannot_view", message: "Unauthorized" }));
      return;
    }

    const page = Math.max(1, Number(url.searchParams.get("page") || 1));
    const perPage = Math.max(1, Number(url.searchParams.get("per_page") || 100));
    if (page === 2 && pageTwoAttempts++ === 0) {
      response.writeHead(429, { "content-type": "application/json", "retry-after": "0" });
      response.end(JSON.stringify({ code: "rate_limited", message: "Try again" }));
      return;
    }

    const start = (page - 1) * perPage;
    const body = products.slice(start, start + perPage);
    response.writeHead(200, {
      "content-type": "application/json",
      "x-wp-total": String(products.length),
      "x-wp-totalpages": String(Math.ceil(products.length / perPage)),
    });
    response.end(JSON.stringify(body));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert(address && typeof address === "object");

  const previous = {
    WOO_URL: process.env.WOO_URL,
    WOO_CONSUMER_KEY: process.env.WOO_CONSUMER_KEY,
    WOO_CONSUMER_SECRET: process.env.WOO_CONSUMER_SECRET,
    WOO_SYNC_MIN_PRODUCTS: process.env.WOO_SYNC_MIN_PRODUCTS,
    WOO_SYNC_EXPECTED_MIN_PRODUCTS: process.env.WOO_SYNC_EXPECTED_MIN_PRODUCTS,
    WOO_SYNC_PER_PAGE: process.env.WOO_SYNC_PER_PAGE,
    WOO_CACHE_FILE_STAT_INTERVAL_MS: process.env.WOO_CACHE_FILE_STAT_INTERVAL_MS,
    TM_CACHE_DIR: process.env.TM_CACHE_DIR,
    TM_DISABLE_INDEXNOW: process.env.TM_DISABLE_INDEXNOW,
  };

  process.env.WOO_URL = `http://127.0.0.1:${address.port}/wp-json/wc/v3`;
  process.env.WOO_CONSUMER_KEY = "ck_test";
  process.env.WOO_CONSUMER_SECRET = "cs_test";
  process.env.WOO_SYNC_MIN_PRODUCTS = "100";
  process.env.WOO_SYNC_EXPECTED_MIN_PRODUCTS = "0";
  process.env.WOO_SYNC_PER_PAGE = "100";
  process.env.WOO_CACHE_FILE_STAT_INTERVAL_MS = "0";
  process.env.TM_CACHE_DIR = cacheDir;
  process.env.TM_DISABLE_INDEXNOW = "1";

  try {
    const module = await import(`../src/lib/tm-products-cache.ts?woo-test=${Date.now()}`);
    assert.equal(module.normalizeWooSiteUrl(process.env.WOO_URL), `http://127.0.0.1:${address.port}`);

    const result = await module.syncProductsCache({ force: true });
    assert.equal(result.refreshed, true);
    assert.equal(result.cache.total, products.length);
    assert.equal(result.cache.woo_reported_total, products.length);
    assert.equal(result.cache.products.length, products.length);
    assert(pageTwoAttempts >= 2, "Druhá strana sa mala po 429 zopakovať.");

    const saved = JSON.parse(await readFile(join(cacheDir, "products.json"), "utf8"));
    assert.equal(saved.total, products.length);
    assert.equal(saved.products.length, products.length);

    // Simuluje synchronizáciu vykonanú iným Node procesom nad zdieľaným
    // súborom. Aktuálny proces musí zahodiť pamäťovú cache bez reštartu.
    saved.generated_at = new Date(Date.now() + 1_000).toISOString();
    saved.products[0].stock_quantity = 77;
    const replacement = join(cacheDir, "products.external-sync.json");
    await writeFile(replacement, JSON.stringify(saved), "utf8");
    await rename(replacement, join(cacheDir, "products.json"));
    const reloaded = await module.getProductsCache();
    assert.equal(reloaded.generated_at, saved.generated_at);
    assert.equal(reloaded.products.find((product: any) => product.id === 1)?.stock_quantity, 77);

    const inconsistentWarranty = mockProduct(999);
    inconsistentWarranty.description = "<li>Predĺžená záruka 36 mesiacov</li>";
    inconsistentWarranty.short_description = "<p>Záruka: 36 mesiacov</p>";
    inconsistentWarranty.attributes.push({ id: 3, name: "Záruka", slug: "zaruka", options: ["24 mesiacov"] });
    const mapped = module.mapProduct(inconsistentWarranty);
    assert.match(mapped.description_html, /záruka 24 mesiacov/i);
    assert.match(mapped.short_description_html, /Záruka: 24 mesiacov/i);
    assert.doesNotMatch(`${mapped.description_html} ${mapped.short_description_html}`, /záruk[^<]*36 mesiacov/i);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(cacheDir, { recursive: true, force: true });
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("produkčná cesta /app sa na Windows localhoste nepoužije", async () => {
  const { portableStoragePath } = await import("../src/lib/runtime-paths.ts");
  assert.equal(portableStoragePath("/app/data/product-cache", "win32"), "");
  assert.equal(portableStoragePath("C:\\Users\\roman\\tonerymaxim\\.tm-cache", "win32"), "C:\\Users\\roman\\tonerymaxim\\.tm-cache");
  assert.equal(portableStoragePath("/app/data/product-cache", "linux"), "/app/data/product-cache");
});

test("DEVELOP keeps exact ineo models instead of inherited bizhub metadata", async () => {
  const { mapProduct } = await import("../src/lib/tm-products-cache.ts");
  const { printerBrandForName, findPrinterEntity } = await import("../src/lib/seo-catalog.ts");
  const p = mapProduct({ ...mockProduct(40819), name: "DEVELOP TN-118 čierny originálny toner (2 ks)",
    attributes: [
      { name: "Výrobca tlačiarne", options: ["DEVELOP"] },
      { name: "Model tlačiarne", options: ["DEVELOP ineo 215", "DEVELOP ineo 225i", "DEVELOP ineo 226"] },
      { name: "Výťažnosť", options: ["2 × 12 000 strán"] },
    ],
    meta_data: [ { key: "_ciq_printer_models", value: ["Konica Minolta Bizhub 195", "Konica Minolta Bizhub 215", "Konica Minolta Bizhub 235"] } ],
  });
  assert.deepEqual(p.compatible_printers, ["DEVELOP ineo 215", "DEVELOP ineo 225i", "DEVELOP ineo 226"]);
  assert.equal(printerBrandForName("DEVELOP ineo 225i")?.slug, "develop");
  assert.equal(p.page_yield, "2 × 12 000 strán");
  assert.equal(findPrinterEntity([p], "develop", "develop-ineo-225i")?.products[0]?.id, 40819);
  assert.equal(findPrinterEntity([p], "konica-minolta", "konica-minolta-bizhub-195"), null);
  const old = mapProduct({ ...mockProduct(51267), name: "DEVELOP TNP-78 originálny toner",
    attributes: [{ name: "Model tlačiarne", options: ["DEVELOP ineo 4000i", "DEVELOP ineo 4020i"] }] });
  assert.deepEqual(old.compatible_printers, ["DEVELOP ineo 4000i", "DEVELOP ineo 4020i"]);
  const plus = mapProduct({ ...mockProduct(41172), name: "DEVELOP TN-321Y originálny toner",
    attributes: [{ name: "Model tlačiarne", options: ["DEVELOP ineo+ 224", "DEVELOP ineo+ 224e"] }] });
  assert.deepEqual(plus.compatible_printers, ["DEVELOP ineo+ 224", "DEVELOP ineo+ 224e"]);
});

test("Konica catalogue avoids ghost aliases and uses explicit per-card yield", async () => {
  const { mapProduct } = await import("../src/lib/tm-products-cache.ts");
  const card = mapProduct({ ...mockProduct(40978), name: "Konica Minolta IU-313Y žltá originálna zobrazovacia jednotka",
    attributes: [{ name: "Model tlačiarne", options: ["Konica Minolta bizhub C353", "Konica Minolta bizhub C353P"] },
      { name: "Výťažnosť", options: ["90 000 strán"] }],
    meta_data: [{ key: "_ciq_yield_pages", value: "1200" }, { key: "metaprinter_models_text", value: [
      "Optický valec je kompatibilný s tlačiarňami Konica Minolta bizhub C353",
      "Konica Minolta bizhub C353 / Konica Minolta bizhub C353P"
    ] }]
  });
  assert.deepEqual(card.compatible_printers, ["Konica Minolta bizhub C353", "Konica Minolta bizhub C353P"]);
  assert.equal(card.yield_pages, "90 000 strán");
  assert.equal(card.stock_quantity, 10);
  assert.equal(card.price, 12.9);
  const fallback = mapProduct({ ...mockProduct(123), name: "Konica Minolta 1710400002 originálny optický valec",
    attributes: [{ name: "Model tlačiarne", options: ["Konica Minolta PagePro 1350E"] }],
    meta_data: [{ key: "_ciq_yield_pages", value: "20000" }] });
  assert.equal(fallback.yield_pages, "20000 strán");
  assert.deepEqual(fallback.compatible_printers, ["Konica Minolta PagePro 1350E"]);
});

test("confirmed Konica cards use their own Woo model terms, without stale aliases", async () => {
  const { mapProduct } = await import("../src/lib/tm-products-cache.ts");
  const { findPrinterEntity } = await import("../src/lib/seo-catalog.ts");
  const cases = [
    { id: 38333, sku: "027987", name: "Konica Minolta IU-P18 čierna originálna zobrazovacia jednotka",
      models: ["Konica Minolta Bizhub 3320", "Konica Minolta Bizhub 4020"], stale: "Konica Minolta Bizhub C3100P", slug: "konica-minolta-bizhub-c3100p" },
    { id: 40813, sku: "026004", name: "Konica Minolta TN-712 čierny originálny toner",
      models: ["Konica Minolta bizhub 654", "Konica Minolta bizhub 654e", "Konica Minolta bizhub 754", "Konica Minolta bizhub 754e", "Konica Minolta Bizhub Pro 754", "Konica Minolta bizhub PRO 754e"],
      stale: "Konica Minolta Bizhub Pro 654", slug: "konica-minolta-bizhub-pro-654" },
    { id: 40865, sku: "008987", name: "Konica Minolta DR210 originálny optický valec",
      models: ["Konica Minolta Bizhub C10", "Konica Minolta Bizhub C10P"],
      stale: "Optický valec je kompatibilný s tlačiarňami Konica Minolta Bizhub C10", slug: "opticky-valec-je-kompatibilny-s-tlaciarnami-konica-minolta-bizhub-c10" },
  ];
  for (const { id, sku, name, models, stale, slug } of cases) {
    const input = {
      ...mockProduct(id), sku, name,
      attributes: [
        { name: "Model tlačiarne", options: models },
        { name: "Kompatibilné tlačiarne", options: [stale] },
      ],
      meta_data: [{ key: "_ciq_printer_models", value: [stale] }],
    };
    const mapped = mapProduct(input);
    assert.deepEqual(mapped.compatible_printers, models, sku);
    assert.deepEqual(mapped.printers, models, sku);
    assert.equal(findPrinterEntity([mapped], "konica-minolta", slug), null, sku);
    assert.equal(mapped.price, 12.9);
    assert.equal(mapped.stock_quantity, 10);
    assert.equal(mapped.slug, input.slug);
    const unrelated = mapProduct({ ...input, id: 98765, sku: "unrelated",
      meta_data: [{ key: "_ciq_printer_models", value: ["Konica Minolta Bizhub 287"] }] });
    assert(unrelated.compatible_printers.includes("Konica Minolta Bizhub 287"));
  }
});

test("first batch uses whole-pack or explicit yield and does not inherit Brother models for DEVELOP", async () => {
  const { mapProduct } = await import("../src/lib/tm-products-cache.ts");
  const examples = [
    ["TN-318K", "8 000", "6000"], ["TN-318C", "8 000", "6000"],
    ["TN-318M", "8 000", "6000"], ["TN-318Y", "8 000", "6000"],
    ["TN-116 (2 ks)", "22 000", "11000"], ["TN-118 (2 ks)", "24 000", "12000"],
    ["TN-614K", "37 400", "1200"], ["TN-614C", "25 000", "1200"], ["TN-612M", "26 000", "1200"],
  ];
  for (const [family, exact, stale] of examples) {
    const p = mapProduct({ ...mockProduct(9), name: "Konica Minolta " + family + " originálny toner",
      attributes: [{ name: "Výťažnosť", options: [exact + " strán"] }],
      meta_data: [{ key: "_ciq_yield_pages", value: stale }] });
    for (const field of [p.capacity, p.page_yield, p.yield_pages]) assert.equal(field, exact + " strán", family);
  }
  for (const color of ["K", "C", "M", "Y"]) {
    const p = mapProduct({ ...mockProduct(9), name: "Develop ineo +250/+251 Konica Minolta TN-210" + color,
      attributes: [], meta_data: [{ key: "_ciq_printer_models", value: ["Brother HL-3040CN"] }] });
    assert.deepEqual(p.compatible_printers, [], color);
  }
});
