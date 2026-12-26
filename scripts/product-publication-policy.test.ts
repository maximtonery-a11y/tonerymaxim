import test from "node:test";
import assert from "node:assert/strict";
import { buildAiProductFeed } from "../src/lib/ai-product-feed.ts";
import { buildHeurekaFeed } from "../src/lib/heureka-feed.ts";
import { buildMerchantProducts } from "../src/lib/merchant-products.ts";
import { buildProductSeo } from "../src/lib/catalog-seo-text.ts";
import { publicationEligibleProduct, resolvedPublicationBrand } from "../src/lib/product-publication-policy.ts";
import { validIndexableProduct } from "../src/lib/seo-catalog.ts";

function product(overrides: Record<string, unknown> = {}) {
  return {
    id: 1, slug: "test", name: "Brother TN2421 kompatibilný toner", price: "20",
    stock_status: "instock", stock_quantity: 2, product_type_key: "compatible",
    product_brand: "Brother", color: "Čierna", capacity: "3000 strán",
    images: ["https://www.tonerymaxim.sk/test.jpg"], categories: [{ name: "Tonery" }],
    ...overrides,
  } as any;
}

test("jednoznačná značka sa publikuje a je prvá v SEO title", () => {
  const item = product();
  assert.equal(resolvedPublicationBrand(item), "Brother");
  assert.equal(publicationEligibleProduct(item), true);
  assert.match(buildProductSeo(item, [item]).title, /^Brother TN2421 čierny kompatibilný toner/);
});

test("C-EXV sa bezpečne mapuje na Canon automaticky", () => {
  const item = product({ name: "Kompatibilná tonerová náplň C-EXV33 comp", product_brand: "", slug: "c-exv33" });
  assert.equal(resolvedPublicationBrand(item), "Canon");
  assert.match(buildProductSeo(item, [item]).title, /^Canon C-EXV 33/);
});

test("nejasná značka zablokuje index, Merchant, Heureka aj AI feed", () => {
  const unclear = product({ id: 9, slug: "neznamy-123", name: "123 kompatibilný toner", product_brand: "" });
  assert.equal(publicationEligibleProduct(unclear), false);
  assert.equal(validIndexableProduct(unclear), false);
  assert.equal(buildMerchantProducts([unclear], "https://www.tonerymaxim.sk").length, 0);
  assert.doesNotMatch(buildAiProductFeed([unclear], new Date().toISOString()), /<item>/);
  process.env.HEUREKA_FEED_MIN_PRODUCTS = "1";
  assert.throws(() => buildHeurekaFeed([unclear]), /safety gate/);
});

test("nový produkt sa vyhodnotí z dát bez ručného zoznamu ID", () => {
  const future = product({ id: 999999, slug: "star-sp-200", name: "Original páska STAR SP 200 black", product_brand: "", product_type_key: "original" });
  assert.equal(resolvedPublicationBrand(future), "STAR");
  assert.equal(publicationEligibleProduct(future), true);
  assert.match(buildProductSeo(future, [future]).title, /^STAR SP 200 čierna originálna tlačová páska/);
});

test("papier ani obálka LC5 sa nezmenia na atramentovú náplň", () => {
  const paper = product({ name: "Glossy foto papier, lesklý A4, atramentový", product_brand: "Canon", product_type_key: "product", color: "" });
  const envelope = product({ name: "Canon Obálka LC5 samolepiaca", product_brand: "Canon", product_type_key: "product", color: "" });
  assert.doesNotMatch(buildProductSeo(paper, [paper]).title, /atramentová náplň/);
  assert.doesNotMatch(buildProductSeo(envelope, [envelope]).title, /atramentová náplň/);
});

test("AI XML separates printer compatibility from unknown generic item manufacturer", () => {
  const item = product({ name: "alt. páska pre DYMO 45010", product_brand: "Dymo", product_type_key: "product" });
  const xml=buildAiProductFeed([item],new Date().toISOString());
  assert.match(xml, /<item>/);
  assert.match(xml, /<tm:printer_brand>Dymo<\/tm:printer_brand>/);
  assert.doesNotMatch(xml, /<tm:brand>Dymo<\/tm:brand>/);
  const original=product({...item,product_type_key:"original",name:"Dymo 45010 originálna páska"});
  assert.match(buildAiProductFeed([original],new Date().toISOString()), /<tm:brand>Dymo<\/tm:brand>/);
});
test("Merchant uses confirmed canonical Konica Minolta brand without altering original SKU identity", () => {
  const item=product({name:"Konica Minolta A7970Y1 prenosový pás",product_type_key:"original",product_brand:"Konica",mpn:"A7970Y1"});
  const [offer]=buildMerchantProducts([item],"https://www.tonerymaxim.sk");
  assert.equal(offer.brand,"Konica Minolta");
  assert.equal(offer.mpn,"A7970Y1");
});

import { applyVerifiedCatalogCorrections, VERIFIED_CANON_PACKAGE_MPNS, VERIFIED_OKI_PHOTOS, VERIFIED_OKI_IDENTIFIERS } from "../src/lib/verified-catalog-corrections.ts";
import { buildMerchantFeed } from "../src/lib/merchant-feed.ts";
import { buildChatGptProductFeed } from "../src/lib/chatgpt-product-feed.ts";
import { buildGptCatalog } from "../src/lib/gpt-catalog.ts";
import { productJsonLd } from "../src/lib/seo.ts";
import { existsSync } from "node:fs";
const auditedConfig = {origin:"https://www.tonerymaxim.sk",minimumProducts:1,shippingPrice:3.9,freeShippingFrom:29,minHandlingTime:0,maxHandlingTime:1,minTransitTime:1,maxTransitTime:2};
test("verified Canon retail MPN is identical in Product JSON-LD, AI XML and Merchant and never overwrites a different supplier variant", () => {
  assert.equal(Object.keys(VERIFIED_CANON_PACKAGE_MPNS).length,44);
  for(const [id,rec] of Object.entries(VERIFIED_CANON_PACKAGE_MPNS)) {
    const item=product({id:Number(id),sku:rec.sku,name:rec.name,slug:`original-${id}`,product_brand:"Canon",product_type_key:"original",mpn:undefined});
    const fixed=applyVerifiedCatalogCorrections(item);
    assert.equal(fixed.mpn,rec.mpn,rec.name);
    assert.equal(fixed.price,item.price);
    assert.equal(fixed.stock_quantity,item.stock_quantity);
    assert.equal(productJsonLd(auditedConfig.origin,fixed).mpn,rec.mpn);
    assert.match(buildAiProductFeed([fixed],"2026-12-20"),new RegExp(`<g:mpn>${rec.mpn}</g:mpn>`));
    assert.match(buildMerchantFeed([fixed],"2026-12-20",auditedConfig).xml,new RegExp(`<g:mpn>${rec.mpn}</g:mpn>`));
    for (const changed of [{sku:"other"},{name:rec.name+" (2 ks)"},{product_type_key:"compatible"},{product_brand:"ORINK"}]) {
      const other={...item,...changed}; assert.strictEqual(applyVerifiedCatalogCorrections(other),other);
    }
    const authoritative={...item,mpn:"NEW-EXACT-MPN"};assert.strictEqual(applyVerifiedCatalogCorrections(authoritative),authoritative);
  }
});
test("original Merchant titles retain Canon cartridge sizes and package quantities, and compatible photo black retains exact name",()=>{
  const rows=[36908,36909,37088,37104,37119,54551].map(id=>{
    const rec=VERIFIED_CANON_PACKAGE_MPNS[String(id)];return applyVerifiedCatalogCorrections(product({id,sku:rec.sku,name:rec.name,slug:`canon-${id}`,product_brand:"Canon",product_type_key:"original"}));
  });
  const xml=buildMerchantFeed(rows,"2026-12-20",auditedConfig).xml;
  for(const row of rows) assert.ok(xml.includes(`<g:title>${row.name}</g:title>`),row.name);
  const epson=product({id:36604,sku:"547",name:"Epson 26XL (T2631, C13T26314010) foto čierna kompatibilná atramentová náplň",slug:"epson-photo-black",product_brand:"Epson",color:"Čierna",price:2.6});
  const e=buildMerchantFeed([epson],"2026-12-20",auditedConfig).xml;assert.match(e,/<g:title>[^<]*T2631[^<]*C13T26314010[^<]*foto čierna[^<]*<\/g:title>/i);assert.match(e,/<g:color>foto čierna<\/g:color>/);
});
test("four supplier photos replace only the known obsolete exact OKI originals, with safe fallback for a new Woo image",()=>{
  for(const [id,rec] of Object.entries(VERIFIED_OKI_PHOTOS)){
    const row=product({id:Number(id),sku:rec.sku,name:rec.name,slug:`oki-${id}`,product_brand:"OKI",product_type_key:"original",image:rec.old,images:[rec.old]});
    const fixed=applyVerifiedCatalogCorrections(row);assert.equal(fixed.image,rec.image);assert.deepEqual(fixed.images,[rec.image]);assert.equal(fixed.price,row.price);
    assert.ok(existsSync(`public${new URL(rec.image).pathname}`));
    assert.ok(buildAiProductFeed([fixed],"2026-12-20").includes(rec.image));assert.ok(buildMerchantFeed([fixed],"2026-12-20",auditedConfig).xml.includes(rec.image));
    const next={...row,image:"https://example.com/new.jpg"};const correctedNext=applyVerifiedCatalogCorrections(next);assert.equal(correctedNext.image,next.image);assert.deepEqual(correctedNext.images,next.images);
    const other={...row,sku:"different"};assert.strictEqual(applyVerifiedCatalogCorrections(other),other);
  }
});

test("unverified Canon pack reference is not replaced with the single cartridge MPN",()=> {
  const row=product({id:37181,sku:"055275",name:"Canon PGI-2500XLBK čierne originálne atramentové náplne (2 ks)",slug:"canon-pack",product_brand:"Canon",product_type_key:"original",mpn:undefined});
  const [offer]=buildMerchantProducts([applyVerifiedCatalogCorrections(row)],auditedConfig.origin);
  assert.equal(offer.mpn,""); assert.equal(offer.identifierExists,true);
  assert.equal(buildMerchantProducts([{...row,mpn:"9254B011"}],auditedConfig.origin)[0].mpn,"9254B011");
  assert.ok(buildMerchantFeed([row],"2026-12-20",auditedConfig).xml.includes(row.name));
});

test("Canon CRG-075 and CRG-075H distinguish all eight original cartridge retail codes", () => {
  const expected = ["6365C002","6364C002","6363C002","6362C002","6369C002","6368C002","6367C002","6366C002"];
  const rows = expected.map((mpn,index) => {
    const id = 44166 + index, rec = VERIFIED_CANON_PACKAGE_MPNS[String(id)];
    assert.equal(rec.mpn,mpn);
    return applyVerifiedCatalogCorrections(product({id,sku:rec.sku,name:rec.name,slug:`canon-075-${id}`,product_brand:"Canon",product_type_key:"original"}));
  });
  assert.equal(new Set(rows.map(row=>row.mpn)).size,8);
  const xml = buildMerchantFeed(rows,"2026-12-21",auditedConfig).xml;
  for (const mpn of expected) assert.ok(xml.includes(`<g:mpn>${mpn}</g:mpn>`));
  assert.doesNotMatch(xml, /<g:mpn>CRG-075H?<\/g:mpn>/);
});

test("curated Epson 26XL five-pack follows the current catalogue image, retaining its curated text", () => {
  const current = "https://www.coloriq.store/wp-content/uploads/2026/12/epson-26xl-sada-pat-kaziet.jpg";
  const old = "https://www.coloriq.store/wp-content/uploads/2026/09/epson-SET-EPS-26XL-KOM-5PK-final-v5.jpg";
  const item = product({id:53008,sku:"SET-EPS-26XL-KOM-5PK",name:"Epson 26XL 5-farebná kompatibilná sada atramentových náplní (5 ks)",slug:"epson-26xl-five-pack",product_brand:"Epson",image:current,images:[current]});
  for (const image of [current,"https://www.tonerymaxim.sk/images/next-verified-epson-26xl-five-pack.jpg"]) {
    const row = {...item,image,images:[image]};
    const xml = buildMerchantFeed([row],"2026-12-21",auditedConfig).xml;
    assert.ok(xml.includes(`<g:image_link>${image}</g:image_link>`));
    assert.ok(!xml.includes(old));
    assert.ok(xml.includes("5 atramentových náplní"));
    assert.ok(buildAiProductFeed([row],"2026-12-21").includes(image));
  }
  const placeholder = "https://www.tonerymaxim.sk/images/tm-ink-placeholder-box.jpg";
  assert.throws(() => buildMerchantFeed([{...item,image:placeholder,images:[placeholder]}],"2026-12-21",auditedConfig), /safety gate/i);
});

test("verified original OKI drum retail identifiers are published and do not overwrite supplier facts", async () => {
  const expected = [
    ["38385","44844472","5031713064039"],
    ["38386","44844471","5031713064022"],
    ["38387","44844470","5031713064015"],
    ["38388","44844469","5031713064008"],
  ];
  for (const [id,mpn,gtin] of expected) {
    const photo=VERIFIED_OKI_PHOTOS[id], verified=VERIFIED_OKI_IDENTIFIERS[id];
    assert.deepEqual(verified,{mpn,gtin});
    const row=product({id:Number(id),sku:photo.sku,name:photo.name,slug:`oki-${id}`,product_brand:"OKI",product_type_key:"original",image:photo.image,images:[photo.image],mpn:"",gtin:""});
    const fixed=applyVerifiedCatalogCorrections(row);
    assert.deepEqual(fixed,{...row,mpn,gtin});
    assert.strictEqual(applyVerifiedCatalogCorrections(fixed),fixed);
    const schema=productJsonLd(auditedConfig.origin,fixed);
    assert.equal(schema.mpn,mpn);
    assert.equal(schema.gtin13,gtin);
    for(const xml of [buildAiProductFeed([fixed],"2026-12-26"),buildMerchantFeed([fixed],"2026-12-26",auditedConfig).xml]) {
      assert.ok(xml.includes(`<g:mpn>${mpn}</g:mpn>`));
      assert.ok(xml.includes(`<g:gtin>${gtin}</g:gtin>`));
    }
    const direct=buildChatGptProductFeed([fixed]);
    const full=await buildGptCatalog([fixed],"2026-12-26");
    assert.equal(direct.count,1); assert.equal(full.count,1);
    for (const body of [direct.body,full.body]) { assert.ok(body.includes(gtin)); assert.ok(body.includes(mpn)); }
    process.env.HEUREKA_FEED_MIN_PRODUCTS="1";
    assert.ok(buildHeurekaFeed([fixed]).xml.includes(`<EAN>${gtin}</EAN>`));
    for(const change of [{sku:"different"},{name:photo.name+" (2 ks)"},{product_brand:"Other"},{product_type_key:"compatible"},{mpn:"new-supplier-mpn"},{gtin:"1234567890128"},{global_unique_id:"1234567890128"}]) {
      const other={...row,...change};
      assert.strictEqual(applyVerifiedCatalogCorrections(other),other);
    }
    const next={...row,image:"https://example.com/new.jpg",images:["https://example.com/new.jpg"]};
    assert.deepEqual(applyVerifiedCatalogCorrections(next),{...next,mpn,gtin});
  }
});
