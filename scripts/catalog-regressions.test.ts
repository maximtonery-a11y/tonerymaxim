import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
test("printer pages expose clickable type filters", async () => {
  const component = await read("src/components/SeoCatalogPage.astro");
  const page = await read("src/pages/tlaciarne/[brand]/[model].astro");
  assert.match(component, /data-seo-type-filter/);
  assert.match(component, /filterHref/);
  assert.match(page, /searchParams\.get\("typ"\)/);
  assert.match(page, /productTypeFilters=\{!notFound\}/);
});
test("renovation service products are removed from public catalog", async () => {
  const cache = await read("src/lib/tm-products-cache.ts"); assert.match(cache, /isHiddenRenovationService/); assert.match(cache, /sluzba renovacia/); assert.match(cache, /publicCatalogCache/);
});
test("server-rendered description has native disclosure and an independently scrollable modal", async () => {
  const component = await read("src/components/ProductInformation.astro");
  const css = await read("src/styles/product-information.css");
  const js = await read("src/scripts/product-detail.js");
  assert.match(component, /<details class="pd-info-reading">/);
  assert.match(component, /<dialog id="pd-info-dialog"/);
  assert.match(component, /<form method="dialog">/);
  assert.match(css, /\.pd-info-dialog-body\s*\{[^}]*overflow-y:\s*auto/);
  assert.match(js, /dialog\.showModal\(\)/);
  assert.match(js, /slot\.append\(copy\)/);
});

import { displayChip } from "../src/lib/product-chip.ts";
import { knownSpec, printerCountLabel, storefrontImage } from "../src/lib/product-presentation.ts";
import { fillVerifiedCompatibility } from "../src/data/catalog-verified-compatibility.ts";
test("catalog counts and missing fields use useful Slovak labels", () => {
  assert.deepEqual([0,1,2,4,5,21].map(printerCountLabel), ["Pomoc s výberom","Vhodné pre 1 tlačiareň","Vhodné pre 2 tlačiarne","Vhodné pre 4 tlačiarne","Vhodné pre 5 tlačiarní","Vhodné pre 21 tlačiarní"]);
  for (const empty of ["Neuvedené", "", "N/A", undefined, "—"]) assert.equal(knownSpec(empty), false);
  assert.ok(knownSpec("24 mm"));
});
test("chip display needs evidence and ignores bottles and drums", () => {
  const p = {name:"Canon CRG-055M renovovaný toner", product_type_key:"renovated"};
  assert.equal(displayChip(p), null);
  for (const name of ["HP Universal Ink 100 ml", "Canon optický valec", "HP prenosový pás"])
    assert.equal(displayChip({...p,name,description:"S čipom"}), null);
  for (const [description, key] of [["S OEM čipom","oem-chip"],["S čipom","ready-chip"],["Bez čipu","no-chip"]]) {
    const chip = displayChip({...p,description});
    assert.equal(chip?.key,key);
    assert.deepEqual(displayChip({...p,display_chip:chip}),chip);
  }
});
test("SHARP exact SKU only, preserve existing printer list", () => {
  const p = {id:51180, sku:"043456", name:"SHARP originál toner MX-61GTBB Black MX-3050N/3060N/3070N/3550N/3560N/3570N (20000 str.)",compatible_printers:[] as string[]};
  assert.equal(fillVerifiedCompatibility({...p, sku:"043459"}),false);
  assert.equal(fillVerifiedCompatibility({...p,compatible_printers:["x"]}),false);
  assert.equal(fillVerifiedCompatibility(p),true);
  assert.equal(p.compatible_printers.length,6);
  assert.equal(p.compatible_printers[5],"Sharp MX-3570N");
});
test("illustrations only replace designated fallback images", () => {
  assert.equal(storefrontImage("real.jpg","renovated","toner"),"real.jpg");
  assert.match(storefrontImage("/images/tm-product-placeholder-box.jpg","renovated","Kyocera TK-5270C renovovaný toner"),/motyl/);
  assert.match(storefrontImage("/images/tm-ink-placeholder-box.jpg","compatible","Canon BCI-3BK"),/ink-symbol/);
});

import { productSpecifications } from "../src/lib/product-information.ts";
test("repeated OEM search tokens stay out of colour specifications", () => {
  const product = {oem_codes:"CRG-067BK, CRG-067Y CRG-067BK CRG-067Y",capacity:"Čierna: 1350 strán; Žltá: 1250 strán"};
  assert.deepEqual(productSpecifications(product).yields.map(y=>y.code), ["CRG-067BK","CRG-067Y"]);
  assert.deepEqual(productSpecifications({...product,mpn:"X 098, ABC"}).codes, ["X 098","ABC"]);
});
