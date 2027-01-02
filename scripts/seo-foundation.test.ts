import { catalogCategory } from "../src/lib/catalog-category.ts";
import { filterProducts } from "../src/lib/tm-products-cache.ts";
import { toMerchantProduct } from "../src/lib/merchant-products.ts";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { canonRegionalPrinterAlias, canonRegionalPrinterGuides, canonRegionalPrinterPath } from "../src/data/canon-regional-printer-guides.ts";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("Farba kompatibilnej sady náplní vychádza z celého balenia", () => {
  const product = {
    id: 51872,
    slug: "brother-lc-123xl-cmyk-sada",
    categories: [{ name: "Kompatibilné Brother atramentové náplne" }],
    product_type_key: "compatible",
    color: "Čierna",
    price: 18,
    stock_status: "instock",
  };
  for (const [name, expected] of [
    ["Brother LC-123XL CMYK kompatibilná sada atramentových náplní (4 ks)", "CMYK"],
    ["HP 363/363XL – kompatibilná sada 6-farebná (6 ks)", "6-farebná"],
    ["Brother LC-123XL kompatibilná sada čiernych náplní (2 ks)", "Čierna"],
  ]) {
    const item = toMerchantProduct({ ...product, name }, "https://www.tonerymaxim.sk");
    assert.equal(item?.color, expected);
    if (expected !== "Čierna") assert.doesNotMatch(item!.description, /Čierna farba/);
  }
});

test("SEO katalóg vyžaduje slug, názov a kladnú cenu", () => {
  const source = read("src/lib/seo-catalog.ts");
  assert.match(source, /String\(product\.slug/);
  assert.match(source, /String\(product\.name/);
  assert.match(source, /Number\(product\.price \|\| 0\) > 0/);
});

test("landing page kompatibilných produktov používa presný typ", () => {
  const source = read("src/lib/seo-catalog.ts");
  assert.match(source, /kind === "compatible"\) return product\.product_type_key === "compatible"/);
});

test("OEM entity vzniká iba z názvu alebo SKU produktu", () => {
  const source = read("src/lib/seo-catalog.ts");
  assert.match(source, /product\.name \|\| "".*product\.sku \|\| ""/s);
  assert.doesNotMatch(source, /productOemCodes[\s\S]{0,500}product\.search_text/);
  assert.match(source, /\[A-Z\]\{1,3\}/);
  const cache = read("src/lib/tm-products-cache.ts");
  assert.match(cache, /\[A-Z\]\{1,3\}/);
});

test("sitemap index odkazuje iba na existujúce endpointy", () => {
  const source = read("src/pages/sitemap.xml.ts");
  assert.match(source, /sitemapIndexResponse/);
  for (const name of [
    "sitemap-pages.xml.ts",
    "sitemap-products.xml.ts",
    "sitemap-brands.xml.ts",
    "sitemap-printers.xml.ts",
    "sitemap-oem.xml.ts",
  ]) {
    assert.equal(existsSync(join(root, "src/pages", name)), true, `${name} chýba`);
  }
});

test("Canon regional guides expose only exact model aliases", () => {
  const { mf644cdw, mf634cdw } = canonRegionalPrinterGuides;
  assert.equal(mf644cdw.highYield[0], "3028C001");
  assert.equal(mf634cdw.highYield[0], "1246C001");

  for (const guide of [mf644cdw, mf634cdw]) {
    const path = canonRegionalPrinterPath(guide);
    const shorthand = guide.model.toLowerCase();
    assert.equal(canonRegionalPrinterAlias(shorthand), path);
    assert.equal(canonRegionalPrinterAlias(`canon-color-imageclass-${shorthand}`), path);
    assert.equal(canonRegionalPrinterAlias(guide.slug), undefined);
    assert.ok(existsSync(join(root, "src/pages", path + ".astro")));
  }
  assert.equal(canonRegionalPrinterAlias("canon-i-sensys-mf643cdw"), undefined);
  assert.equal(canonRegionalPrinterAlias("mf644cdw-extra"), undefined);
});

test("GEO poskytuje spoľahlivý llms.txt endpoint a odkazuje naň z HTML", () => {
  assert.equal(existsSync(join(root, "src/pages/llms.txt.ts")), true);
  const route = read("src/pages/llms.txt.ts");
  const llms = read("src/lib/geo/llms.ts");
  const seoHead = read("src/components/SeoHead.astro");
  assert.match(route, /llmsResponse\(request\)/);
  assert.match(llms, /Content-Type.*text\/plain/s);
  assert.match(llms, /Cache-Control/);
  assert.match(llms, /OEM označenie/);
  assert.match(llms, /Nevymýšľajte cenu/);
  assert.match(llms, /sitemap-printers\.xml/);
  assert.match(seoHead, /rel="alternate" type="text\/plain"/);
});

test("globálna identita obchodu používa overiteľné štruktúrované údaje", () => {
  const seoHead = read("src/components/SeoHead.astro");
  assert.match(seoHead, /'@type': 'OnlineStore'/);
  assert.match(seoHead, /'@id': `\$\{PRODUCTION_ORIGIN\}\/\#organization`/);
  assert.match(seoHead, /legalName: 'Roman Babčan INkarus'/);
  assert.match(seoHead, /propertyID: 'IČO'/);
  assert.match(seoHead, /value: '37328344'/);
  assert.match(seoHead, /addressCountry: 'SK'/);
});

test("sitemap XML má bezpečné limity, cache validáciu a korektné hlavičky", () => {
  const source = read("src/lib/sitemaps.ts");
  assert.match(source, /SITEMAP_MAX_URLS = 50_000/);
  assert.match(source, /MIN_SAFE_SITEMAP_PRODUCTS = 100/);
  assert.match(source, /Bezpečnostná kontrola zastavila sitemapu/);
  assert.match(source, /ETag/);
  assert.match(source, /if-none-match/);
  assert.match(source, /if-modified-since/);
  assert.match(source, /status: 304/);
  assert.match(source, /status: 503/);
  assert.match(source, /Retry-After/);
});

test("produktová sitemap používa dátum produktu a podporuje obrázky", () => {
  const sitemap = read("src/lib/sitemaps.ts");
  const cache = read("src/lib/tm-products-cache.ts");
  assert.match(sitemap, /productSitemapDate\(product\)/);
  assert.match(sitemap, /product\.date_modified_gmt \|\| product\.date_modified/);
  assert.match(sitemap, /xmlns:image=/);
  assert.match(sitemap, /<image:image>/);
  assert.match(cache, /"date_modified"/);
  assert.match(cache, /"date_modified_gmt"/);
  assert.match(cache, /date_modified: product\.date_modified/);
});

test("catalogue sitemap dates are tied to the associated product changes, not a sync timestamp", async () => {
  const { latestAssociatedProductChange, buildUrlSetXml } = await import("../src/lib/sitemaps.ts");
  const old = { date_modified_gmt: "2026-12-10T09:00:00" };
  const changed = { date_modified: "2026-12-12T10:00:00", offer_changed_at: "2026-12-30T06:00:00.000Z" };
  const today = { date_modified_gmt: "2026-12-31T07:00:00" };
  assert.equal(latestAssociatedProductChange([old, changed]), "2026-12-30T06:00:00.000Z");
  assert.equal(latestAssociatedProductChange([old]), "2026-12-10T09:00:00.000Z");
  assert.equal(latestAssociatedProductChange([today]), "2026-12-31T07:00:00.000Z");
  assert.equal(latestAssociatedProductChange([{}]), undefined);
  const xml = buildUrlSetXml([{ path: "/oem/tn2421", lastModified: latestAssociatedProductChange([{}]) }]);
  assert.doesNotMatch(xml, /lastmod/);
  const source = read("src/lib/sitemaps.ts");
  assert.match(source, /latestAssociatedProductChange\(associated\)/);
  assert.match(source, /lastModified: latestAssociatedProductChange\(printer.products\)/);
  assert.match(source, /lastModified: latestAssociatedProductChange\(oem.products\)/);
});

test("HP 4302fdw guide is indexed and includes exact codes, manufacturer evidence and relevant purchase links", async () => {
  const { findAdviceArticle } = await import("../src/data/advice.ts");
  const { pagesSitemapResponse } = await import("../src/lib/sitemaps.ts");
  const article = findAdviceArticle("hp-4302fdw-tonery-220a-alebo-220x");
  assert.ok(article);
  assert.match(article.title, /220A.*220X/);
  assert.ok((article.title + " | ToneryMaxim.sk").length <= 65);
  const content = JSON.stringify(article);
  for (const code of ["W2200A", "W2200X", "W2201A", "W2201X", "W2202A", "W2202X", "W2203A", "W2203X"]) assert.ok(content.includes(code), code);
  assert.match(content, /2 000.*7 500/);
  assert.match(content, /1 800.*5 500/);
  assert.match(content, /ISO\/IEC 19798/);
  assert.ok(article.sources?.some(s => s.href === "https://www.hp.com/sk-sk/products/printers/product-details/product-specifications/2100840201"));
  assert.match(content, /dynamické zabezpečenie/);
  assert.ok(article.links.some(link => link.href === "/tlaciarne/hp/hp-color-laserjet-pro-mfp-4302fdw"));
  const xml = await pagesSitemapResponse().text();
  assert.match(xml, /<loc>https:\/\/www\.tonerymaxim\.sk\/poradna\/hp-4302fdw-tonery-220a-alebo-220x<\/loc>\s*<lastmod>2026-12-31<\/lastmod>/);
  assert.match(read("src/pages/tlaciarne/[brand]/[model].astro"), /hp-4302fdw-tonery-220a-alebo-220x/);
});

test("HP 3302fdw guide covers both exact variants and links to the compatible CMYK sets", async () => {
  const { findAdviceArticle } = await import("../src/data/advice.ts");
  const { pagesSitemapResponse } = await import("../src/lib/sitemaps.ts");
  const article = findAdviceArticle("hp-3302fdw-tonery-219a-alebo-219x");
  assert.ok(article);
  assert.match(article.title, /219A.*219X/);
  assert.ok((article.title + " | ToneryMaxim.sk").length <= 65);
  const content = JSON.stringify(article);
  for (const code of ["W2190A", "W2190X", "W2191A", "W2191X", "W2192A", "W2192X", "W2193A", "W2193X"]) assert.ok(content.includes(code), code);
  assert.match(content, /1 300.*3 200/);
  assert.match(content, /1 200.*2 500/);
  assert.match(content, /ISO\/IEC 19798/);
  assert.match(content, /dynamické zabezpečenie/);
  assert.ok(article.sources?.some(s => s.href === "https://www.hp.com/sk-sk/products/printers/product-details/product-specifications/2101440398"));
  for (const href of ["/produkt/hp-219x-cmyk-kompatibilna-sada-tonerov", "/produkt/hp-219a-cmyk-kompatibilna-sada-tonerov", "/tlaciarne/hp/hp-color-laserjet-pro-mfp-3302fdw"]) assert.ok(article.links.some(link => link.href === href), href);
  const xml = await pagesSitemapResponse().text();
  assert.match(xml, /<loc>https:\/\/www\.tonerymaxim\.sk\/poradna\/hp-3302fdw-tonery-219a-alebo-219x<\/loc>\s*<lastmod>2026-12-31<\/lastmod>/);
  const model = read("src/pages/tlaciarne/[brand]/[model].astro");
  assert.match(model, /canonicalPath === "\/tlaciarne\/hp\/hp-color-laserjet-pro-mfp-3302fdw"\s*&& snippetAliases\.includes\("219A"\) && snippetAliases\.includes\("219X"\)/);
});

test("sitemap obsahuje všetky verejné vstupné stránky bez parametrov", () => {
  const source = read("src/lib/sitemaps.ts");
  assert.match(source, /"\/cookies"/);
  assert.match(source, /`\/znacky\/\$\{brand\.slug\}`/);
  assert.match(source, /`\/tlaciarne\/\$\{brand\.slug\}`/);
  assert.match(source, /!url\.search && !url\.hash/);
});

test("všetky sitemap endpointy odovzdávajú Request pre ETag a 304", () => {
  for (const path of [
    "src/pages/sitemap.xml.ts",
    "src/pages/sitemap-pages.xml.ts",
    "src/pages/sitemap-products.xml.ts",
    "src/pages/sitemap-brands.xml.ts",
    "src/pages/sitemap-printers.xml.ts",
    "src/pages/sitemap-oem.xml.ts",
  ]) {
    const source = read(path);
    assert.match(source, /\(\{ request \}\)/, `${path} nepreberá Request`);
    assert.match(source, /\(request\)/, `${path} neposiela Request do generátora`);
  }
});

test("staré WordPress sitemap adresy smerujú na nový index", () => {
  const source = read("src/lib/legacy/redirects.ts");
  for (const path of ["/sitemap-index.xml", "/sitemap_index.xml", "/wp-sitemap.xml"]) {
    assert.match(source, new RegExp(`"${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\s*:\\s*"\\/sitemap\\.xml"`));
  }
});

test("model tlačiarne používa nekolidujúcu dvojúrovňovú routu", () => {
  assert.equal(existsSync(join(root, "src/pages/tlaciarne/[model].astro")), false);
  assert.equal(existsSync(join(root, "src/pages/tlaciarne/[brand]/[model].astro")), true);
});

test("Merchant feed má verejnú XML routu, všetky produktové skupiny, prísne filtre a bezpečnostnú poistku", () => {
  assert.equal(existsSync(join(root, "src/pages/merchant-feed.xml.ts")), true);
  const route = read("src/pages/merchant-feed.xml.ts");
  const source = read("src/lib/merchant-feed.ts");
  assert.match(route, /\(\{ request \}\)/);
  assert.match(route, /merchantFeedResponse\(request\)/);
  assert.match(source, /buildMerchantProducts/);
  assert.match(source, /product\.product_type_key === "original"/);
  assert.match(source, /product\.product_type_key === "renovated"/);
  assert.match(source, /product\.product_type_key === "product"/);
  assert.doesNotMatch(source, /product\.product_type !== "compatible"/);
  assert.match(source, /product\.price <= 0/);
  assert.match(source, /product\.description\.length < 40/);
  assert.match(source, /validMerchantImage/);
  assert.match(source, /validMerchantUrl/);
  assert.match(source, /product\.availability !== "in_stock"/);
  assert.match(source, /Merchant feed safety gate/);
  assert.match(source, /status: 503/);
  assert.match(source, /Retry-After/);
});

test("Merchant XML obsahuje povinné Google atribúty, dopravu a cache validáciu", () => {
  const source = read("src/lib/merchant-feed.ts");
  for (const attribute of [
    "g:id",
    "g:title",
    "g:description",
    "g:link",
    "g:image_link",
    "g:availability",
    "g:condition",
    "g:price",
    "g:google_product_category",
    "g:product_type",
    "g:identifier_exists",
    "g:ships_from_country",
    "g:shipping",
  ]) {
    assert.match(source, new RegExp(attribute.replace(":", "\\:")), `${attribute} chýba`);
  }
  assert.match(source, /GOOGLE_PRODUCT_CATEGORY = "356"/);
  assert.match(source, /if \(!configured\) return fallback/);
  assert.match(source, /<g:country>SK<\/g:country>/);
  assert.match(source, /<g:price>\$\{shippingPrice\.toFixed\(2\)\} EUR<\/g:price>/);
  assert.match(source, /g:min_handling_time/);
  assert.match(source, /g:max_transit_time/);
  assert.match(source, /ETag/);
  assert.match(source, /if-none-match/);
  assert.match(source, /status: 304/);
});

test("Merchant feed rozlišuje platené skupiny a zachováva bezplatné produkty", () => {
  const base = { id: 1, sku: "CF259X", slug: "hp-cf259x-kompatibilny-toner",
    name: "HP CF259X kompatibilný toner", product_brand: "HP", product_type_key: "compatible",
    stock_status: "instock", stock_quantity: 4, price: 30, categories: [{ name: "Tonery" }] };
  const cases = [
    [{ price: 9.99 }, "organic-only"], [{ price: 10 }, "organic-only"],
    [{ price: 10.004 }, "organic-only"], [{ price: 10.01 }, "ads-standard"],
    [{ price: 24.99 }, "ads-standard"], [{ price: 25 }, "ads-premium"],
    [{ name: "HP 207A CMYK kompatibilná sada tonerov", price: 20 }, "ads-set"],
    [{ stock_quantity: 0 }, "ads-premium"], [{ stock_status: "outofstock" }, "ads-premium"],
    [{ product_type_key: "original" }, "organic-only"], [{ product_type_key: "renovated" }, "ads-premium"],
    [{ product_type_key: "renovated", price: 10.004 }, "organic-only"],
    [{ product_type_key: "renovated", price: 10.01 }, "ads-standard"],
    [{ product_type_key: "renovated", price: 25 }, "ads-premium"],
    [{ product_type_key: "renovated", stock_quantity: 0 }, "ads-premium"],
    [{ product_type_key: "renovated", name: "Canon CRG-067 CMYK renovovaná sada tonerov" }, "ads-set"],
    [{ product_type_key: "renovated", name: "HP nádoba na odpadový toner",
      slug: "hp-odpadovy-toner" }, "organic-only"],
    [{ product_type_key: "renovated", name: "Brother DR-1030 renovovaný optický valec",
      slug: "brother-dr-1030-opticky-valec", categories: [{ name: "Valce" }] }, "organic-only"],
  ] as const;
  for (const [changes, label] of cases) {
    const item = toMerchantProduct({ ...base, ...changes } as any, "https://www.tonerymaxim.sk");
    assert.ok(item);
    assert.equal(item.labels[2], label);
    assert.deepEqual(item.excludedDestinations, label === "organic-only" ? ["Shopping_ads"] : []);
  }
});

test("Merchant feed odovzdáva presnú OEM rodinu ako štruktúrovaný signál", () => {
  const products = read("src/lib/merchant-products.ts");
  const feed = read("src/lib/merchant-feed.ts");
  assert.match(products, /function oemCodes/);
  assert.match(products, /oemFamilyLabel/);
  assert.match(feed, /g:product_detail/);
  assert.match(feed, /OEM kód náplne/);
});

test("Merchant identifikátory nepoužívajú značku tlačiarne ako značku produktu", () => {
  const ads = read("src/lib/ads-products.ts");
  const identifiers = read("src/lib/product-identifiers.ts");
  const cache = read("src/lib/tm-products-cache.ts");
  const seo = read("src/lib/seo.ts");

  assert.match(ads, /brand: actualBrand/);
  assert.match(ads, /printer_brand: compatiblePrinterBrand/);
  assert.match(ads, /identifier_exists: Boolean\(gtin \|\| \(actualBrand && mpn\)\)/);
  assert.match(ads, /printer-brand-\$\{compactKey\(compatiblePrinterBrand\)\}/);
  assert.match(identifiers, /\[8, 12, 13, 14\]\.includes\(digits\.length\)/);
  assert.match(identifiers, /expected === checkDigit/);
  assert.match(cache, /"global_unique_id"/);
  assert.match(cache, /"brands"/);
  assert.match(cache, /product_brand: productBrand/);
  assert.match(cache, /gtin,/);
  assert.match(cache, /mpn,/);
  assert.match(seo, /gtinSchemaProperty/);
  assert.match(seo, /mpn: mpn \|\| undefined/);
});

test("reklamné exporty vždy používajú produkčnú .sk doménu", () => {
  for (const path of [
    "src/pages/api/ads-products.json.ts",
    "src/pages/api/dsa-page-feed.csv.ts",
  ]) {
    const source = read(path);
    assert.match(source, /PRODUCTION_ORIGIN = "https:\/\/www\.tonerymaxim\.sk"/);
    assert.match(source, /buildAdsProducts\(cache\.products, PRODUCTION_ORIGIN/);
  }
});

test("SEO Dominator vytvára priority iba z aktuálneho katalógu", () => {
  assert.equal(existsSync(join(root, "src/lib/seo-opportunities.ts")), true);
  assert.equal(existsSync(join(root, "src/pages/admin/seo-dominator.astro")), true);
  const source = read("src/lib/seo-opportunities.ts");
  assert.match(source, /getProductsCache/);
  assert.match(source, /landingOpportunities\(products\)/);
  assert.match(source, /brandOpportunities\(products\)/);
  assert.match(source, /printerOpportunities\(products\)/);
  assert.match(source, /oemOpportunities\(products\)/);
  assert.match(source, /productOpportunities\(products\)/);
  assert.match(source, /SEO_DOMINATOR_LIMIT/);
  assert.match(source, /Math\.min\(100, Math\.max\(20/);
  assert.match(source, /directAnswer/);
  assert.match(source, /suggestedTitle/);
  assert.match(source, /suggestedDescription/);
});

test("SEO Dominator API a CSV sú chránené a blokované pre indexáciu", () => {
  for (const path of [
    "src/pages/api/admin-seo-opportunities.ts",
    "src/pages/api/seo-opportunities.csv.ts",
  ]) {
    const source = read(path);
    assert.match(source, /getAdminAccessKey/);
    assert.match(source, /isAdminLocked/);
    assert.match(source, /no-store/);
    assert.match(source, /noindex, nofollow/);
  }
  const page = read("src/pages/admin/seo-dominator.astro");
  assert.match(page, /Skóre príležitosti je interný potenciál, nie odhad objemu vyhľadávania/);
  assert.match(page, /Nástroj nič automaticky nepublikuje a nemení produkty/);
  assert.match(page, /api\/seo-opportunities\.csv/);
});

test("Catalog Inspector odkazuje na SEO Dominator", () => {
  const source = read("src/pages/admin/catalog-quality.astro");
  assert.match(source, /\/admin\/seo-dominator/);
  assert.match(source, /SEO Dominator/);
});

test("nové SEO landing pages používajú jednotný produkčný layout", () => {
  for (const path of [
    "src/pages/tonery.astro",
    "src/pages/kompatibilne-tonery.astro",
    "src/pages/originalne-tonery.astro",
    "src/pages/renovovane-tonery.astro",
    "src/pages/atramentove-naplne.astro",
    "src/pages/znacky/[brand].astro",
    "src/pages/oem/[code].astro",
    "src/pages/tlaciarne/[brand]/[model].astro",
  ]) {
    assert.match(read(path), /SeoCatalogPage/, `${path} nepoužíva SeoCatalogPage`);
  }
});

test("landing pages majú dátovú odpoveď, obsah a interné entity", () => {
  const sharedPage = read("src/components/SeoCatalogPage.astro");
  assert.match(sharedPage, /Údaje z aktuálneho katalógu/);
  assert.match(sharedPage, /seo-stat-grid/);
  assert.match(sharedPage, /contentSections/);
  assert.match(sharedPage, /linkGroups/);
  assert.match(sharedPage, /generatedAt/);

  for (const path of [
    "src/pages/tonery.astro",
    "src/pages/kompatibilne-tonery.astro",
    "src/pages/originalne-tonery.astro",
    "src/pages/renovovane-tonery.astro",
    "src/pages/atramentove-naplne.astro",
    "src/pages/znacky/[brand].astro",
    "src/pages/oem/[code].astro",
    "src/pages/tlaciarne/[brand]/[model].astro",
  ]) {
    const source = read(path);
    assert.match(source, /answer=/, `${path} nemá priamu dátovú odpoveď`);
    assert.match(source, /contentSections=/, `${path} nemá vysvetľujúci obsah`);
    assert.match(source, /linkGroups=/, `${path} nemá interné entity`);
    assert.match(source, /schemaEntities=/, `${path} nemá entity pre JSON-LD`);
  }
});

test("dynamické landing pages používajú iba entity z aktuálneho katalógu a nepredstierajú dátum článku", () => {
  const source = read("src/lib/seo-catalog.ts");
  assert.match(source, /export function catalogStats/);
  assert.match(source, /export function topBrandLinks/);
  assert.match(source, /export function topPrinterLinks/);
  assert.match(source, /export function topOemLinks/);
  assert.match(source, /export function printerLinksFromNames/);
  assert.doesNotMatch(source, /dateModified: options\.generatedAt/);
});

test("produktové a kódové SEO texty vznikajú z presných katalógových údajov", () => {
  const helper = read("src/lib/catalog-seo-text.ts");
  const product = read("src/pages/produkt/[slug].astro");
  const oem = read("src/pages/oem/[code].astro");
  assert.match(helper, /export function buildProductSeo/);
  assert.match(helper, /export function buildCodeSeo/);
  assert.match(helper, /export function skCount/);
  assert.match(product, /buildProductSeo\(product(?:,\s*cache\?\.products\s*\|\|\s*\[\])?\)/);
  assert.match(oem, /Označenie automaticky nepovažujeme za oficiálny OEM kód výrobcu/);
  assert.doesNotMatch(oem, /expertGuide=\{geoPriority/);
});

test("detail produktu odkazuje na OEM, tlačiareň a značku", () => {
  const source = read("src/pages/produkt/[slug].astro");
  assert.match(source, /productOemCodes\(product\)/);
  assert.match(source, /printerLinksFromNames/);
  assert.match(source, /printerBrandForName/);
  assert.match(source, /product-seo-relations/);
  assert.match(source, /Podľa OEM označenia/);
  assert.match(source, /Podľa modelu tlačiarne/);
});

test("katalógové a produktové stránky definujú WebSite entitu", () => {
  const seo = read("src/lib/seo.ts");
  const catalogPage = read("src/components/SeoCatalogPage.astro");
  const productPage = read("src/pages/produkt/[slug].astro");
  assert.match(seo, /export function websiteJsonLd/);
  assert.match(seo, /SearchAction/);
  assert.match(catalogPage, /websiteJsonLd\(SEO_ORIGIN\)/);
  assert.match(productPage, /websiteJsonLd\(SEO_ORIGIN\)/);
});

test("produkčný kód už neobsahuje sitemap placeholder ani TODO ProductGrid", () => {
  const sources = [
    "src/pages/api/sitemap.ts",
    "src/pages/sitemap.xml.ts",
    "src/pages/oem/[code].astro",
    "src/pages/tlaciarne/[brand]/[model].astro",
  ].map(read).join("\n");
  assert.doesNotMatch(sources, /placeholder|TODO: ProductGrid/i);
});

test("kategória komponentov je doplnkom troch hlavných skupín a odkazy nepridávajú textové hľadanie", () => {
  const products = [
    { name:"HP CE285A toner", search_text:"hp ce285a toner" },
    { name:"HP 305 atramentová náplň", search_text:"hp 305 atramentova napln" },
    { name:"Brother DR-2400 optický valec", search_text:"brother dr2400 opticky valec toner" },
    { name:"HP nádoba na odpadový toner", search_text:"hp nadoba na odpadovy toner" },
  ];
  assert.deepEqual(products.map(catalogCategory), ["tonery","atramentove-naplne","opticke-valce","ostatne-komponenty"]);
  assert.deepEqual(filterProducts(products, {category:"ostatne-komponenty"}), [products[3]]);

  const links = [
    "src/components/Header.astro",
    "src/components/Footer.astro",
    "src/components/ProductFinder.astro",
    "src/pages/index.astro",
    "src/pages/tlaciarne.astro",
    "src/pages/tlaciarne/[brand].astro",
  ].map(read).join("\n");
  assert.match(links, /\/komponenty-do-tlaciarni/);
  assert.doesNotMatch(links, /ostatne-komponenty&(search|s)=|s=ostatné komponenty|search=komponent/);

  const componentLanding = read("src/pages/komponenty-do-tlaciarni.astro");
  assert.match(componentLanding, /canonical=`\$\{origin\}\/komponenty-do-tlaciarni`/);
  assert.match(componentLanding, /\/produkty\?category=ostatne-komponenty/);
});


test("printer pages keep full mobile description below products", () => {
  const component = read("src/components/SeoCatalogPage.astro");
  const route = read("src/pages/tlaciarne/[brand]/[model].astro");
  assert.match(route, /productFirst=\{!notFound\}/);
  assert.match(component, /seo-printer-content/);
  assert.match(component, /!productFirst && contentSections\.length > 0/);
  assert.match(component, /id="odborne-informacie"/);
});

test("printer type filters only expose types that exist", () => {
  const route = read("src/pages/tlaciarne/[brand]/[model].astro");
  assert.match(route, /stats\.compatible \? \[`Kompatibilné:/);
  assert.match(route, /stats\.original \? \[`Originálne:/);
  assert.match(route, /stats\.renovated \? \[`Renovované:/);
});

test("printer descriptions contain compact benefits and complete buying guidance", () => {
  const component = read("src/components/SeoCatalogPage.astro");
  const route = read("src/pages/tlaciarne/[brand]/[model].astro");
  const styles = read("src/styles/seo-catalog.css");
  assert.match(component, /seo-commerce-benefits/);
  assert.match(component, /seo-type-comparison/);
  assert.match(component, /seo-recommendation-card/);
  assert.match(route, /commerceBenefits=\{commerceBenefits\}/);
  assert.match(route, /typeComparison=\{typeComparison\}/);
  assert.match(route, /recommendationCard=\{recommendationCard\}/);
  assert.match(route, /faq=\{printerFaq\}/);
  assert.match(route, /2–3 ks −10 % · 4\+ ks −25 %/);
  assert.match(route, /!inkBased && compatibleBest/);
  assert.match(styles, /\.seo-commerce-benefits/);
  assert.match(styles, /\.seo-type-comparison/);
  assert.match(styles, /\.seo-recommendation-card/);
});

test("ink printer descriptions never calculate or recommend cost per page", () => {
  const route = read("src/pages/tlaciarne/[brand]/[model].astro");
  assert.match(route, /const recommendationCard = !inkBased && compatibleBest/);
  assert.match(route, /const compatibleBest = inkBased \? null/);
  assert.match(route, /if \(isInkProduct\(product\)\) return null/);
  assert.match(route, /mainKind === "ink" \? "Výhodnejšia obstarávacia cena/);
});

test("all printer entry points lead to the canonical printer page", () => {
  const printerApi = read("src/pages/api/printers.ts");
  const finder = read("src/scripts/printer-finder.js");
  const catalog = read("src/scripts/catalog.js");
  const accountApi = read("src/pages/api/account/saved-printers.ts");
  const accountUi = read("src/scripts/account-ui.js");
  const smartApi = read("src/pages/api/smart-search.ts");
  const smartUi = read("src/scripts/smart-search.js");
  const products = read("src/pages/produkty.astro");

  for (const source of [printerApi, finder, catalog, accountApi, accountUi, smartApi]) {
    assert.match(source, /\/tlaciarne\//, "vstupná cesta nemá kanonický odkaz na tlačiareň");
  }
  assert.match(products, /const printerSelection = clean\("printer"\)/);
  assert.match(products, /Astro\.redirect\(`\/tlaciarne\//);
  assert.match(smartUi, /window\.location\.href = `\/produkty\?s=/);
  assert.doesNotMatch(finder, /return `\/produkty\?printer=/);
  assert.doesNotMatch(catalog, /return `\/produkty\?printer=/);
});

test("živá AI rešpektuje produkčný timeout a má bezpečný horný limit", () => {
  const ai = read("src/lib/openai-sales-assistant.ts");
  assert.match(ai, /OPENAI_TIMEOUT_MS", 12_000, 1_500, 15_000/);
});

// Audited historical URLs must resolve only to the same catalogue entity.
import { findPrinterEntity, verifiedHistoricalPrinterPath, VERIFIED_HISTORICAL_PRINTER_ALIASES } from "../src/lib/seo-catalog.ts";
test("26 verified historical printer aliases preserve the exact target and are not blanket variant redirects", () => {
  assert.equal(Object.keys(VERIFIED_HISTORICAL_PRINTER_ALIASES).length, 26);
  for (const [path, target] of Object.entries(VERIFIED_HISTORICAL_PRINTER_ALIASES)) {
    const [brand, model] = path.split("/");
    const name = target.replace(/-/g," ");
    const items = [{ id: 1, slug: "verified-test-toner", name: `${brand} AB123 kompatibilný toner`, product_brand: brand, price: 20, compatible_printers: [name], product_type_key: "compatible" }] as any[];
    const source = findPrinterEntity(items,brand,model);
    assert.equal(verifiedHistoricalPrinterPath(items,brand,model,source),`/tlaciarne/${brand}/${target}`,path);
    assert.equal(verifiedHistoricalPrinterPath([],brand,model,null),null,path);
    assert.equal(verifiedHistoricalPrinterPath(items,brand,model+"e",null),null,path);
    assert.equal(verifiedHistoricalPrinterPath(items,brand,target,null),null,path);
    const differing = { ...findPrinterEntity(items,brand,target)!, products:[{ ...items[0], id:2 }] };
    assert.equal(verifiedHistoricalPrinterPath(items,brand,model,differing),null,path);
  }
  const route=read("src/pages/tlaciarne/[brand]/[model].astro");
  assert.match(route,/Astro\.redirect\(recoveredPath \+ Astro\.url\.search, 301\)/);
});

