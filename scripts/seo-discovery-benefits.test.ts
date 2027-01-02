import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCodeSeo, buildProductSeo, skCount } from "../src/lib/catalog-seo-text.ts";
import { discoveryBenefitFacts, DISCOVERY_BENEFITS, discoveryHasMaxim } from "../src/lib/discovery-benefits.ts";
import { organicProductDescription } from "../src/lib/web-discovery-snippet.ts";
import { publicMaximGuarantee } from "../src/lib/maxim-guarantee.ts";
import { discountedGrossLine } from "../src/lib/checkout-vat.ts";
import { oemEntities, oemLandingCodes, validIndexableProduct } from "../src/lib/seo-catalog.ts";
const p = {id: 1, name:"Brother TN-1030 čierny kompatibilný toner", product_type_key:"compatible", product_brand:"Brother", compatible_printers:["Brother DCP-1510"], price:10, stock_status:"instock", stock_quantity:100, slug:"tn1030"};
const ready = publicMaximGuarantee(p,true);
test("correct same-product quantity pricing is derived from checkout, never one-item sale price", () => {
  for (const tier of DISCOVERY_BENEFITS.compatible_quantity_tiers) {
    for (const qty of [tier.min, tier.max ?? tier.min + 1]) {
      assert.equal(discountedGrossLine({...p,qty}), qty*10*(1-tier.discount_percent/100));
      assert.equal(discountedGrossLine({...p,product_type_key:"original",name:"Brother originálny toner",qty}),qty*10);
    }
  }
});
test("MAXIM only on explicitly marked complete compatible offers, including chip-independent toner", () => {
  assert.ok(discoveryHasMaxim(ready));
  for (const invalid of [p, {...ready,product_type_key:"original"}, {...ready,product_type_key:"renovated"}, {...ready,name:"Brother TN-1030 kompatibilný toner bez čipu"}, {...ready,compatible_printers:[]}]) {
    assert.equal(discoveryHasMaxim(invalid), false);
    assert.doesNotMatch(discoveryBenefitFacts([invalid]).maxim,/MAXIM/);
  }
  assert.match(organicProductDescription(ready,buildProductSeo(ready as any)), /MAXIM garancia/);
  assert.doesNotMatch(buildProductSeo(ready as any).description,/MAXIM garancia|25 %/);
});
test("OEM count declension, titles, whole clauses, and genuine conditions", () => {
  for (const [count, form] of [[1,"1 toner"],[2,"2 tonery"],[5,"5 tonerov"],[9,"9 tonerov"]] as const) {
    const seo=buildCodeSeo("TN1030",Array.from({length:count},(_,i)=>({...ready,id:i})) as any, ["Brother DCP-1510"]);
    assert.ok(seo.answer.includes(form),seo.answer);
    assert.match(seo.title,/Brother TN-1030/);
    assert.match(seo.description,/[.!?]$/);
    assert.ok(seo.description.length<=158);
    assert.match(seo.answer,/2–3.*10 %.*4 a viac.*25 %/);
  }
  assert.equal(skCount(9,"náplň","náplne","náplní"),"9 náplní");
  const original=buildCodeSeo("TN1030",[{...p,product_type_key:"original"}] as any, []);
  assert.doesNotMatch(original.description+" "+original.answer,/MAXIM garancia|25 %/);
});
test("whole catalog OEM snippets are unique, complete, safe and within limits", () => {
  const snapshot=JSON.parse(readFileSync(".tm-cache/products.json","utf8"));
  const products=snapshot.products.filter(validIndexableProduct).map((p:any)=>publicMaximGuarantee(p,true));
  const entities=oemEntities(products);
  const titles=new Set<string>();
  let withMaxim=0,withQuantity=0;
  for (const {code,products:offers,printers} of entities) {
    const seo=buildCodeSeo(code,offers,printers);
    assert.ok(seo.description.length<=158 && /[.!?]$/.test(seo.description),code+" "+seo.description);
    assert.ok(seo.title.length<=65 && !titles.has(seo.title),seo.title);titles.add(seo.title);
    if(seo.benefits.hasMaxim){withMaxim++;assert.match(seo.answer,/MAXIM garanci/);}
    else assert.doesNotMatch(seo.answer,/MAXIM garanci/);
    if(seo.benefits.hasCompatible){withQuantity++;assert.match(seo.answer,/25 %/);}
    else assert.doesNotMatch(seo.answer,/25 %/);
  }
  console.info("OEM audit",JSON.stringify({pages:entities.length,withMaxim,withQuantity}));
});

test("colour variants appear on their exact capacity family landing without adding H/XL to standard", () => {
  for (const [name, expected, excluded] of [
    ["Canon CRG-064BK čierny originálny toner","CRG064","CRG064H"],
    ["Canon CRG-064HBK čierny kompatibilný toner","CRG064H","CRG064"],
    ["Brother TN-248XLBK čierny kompatibilný toner","TN248XL","TN248"]
  ]) {
    const codes=oemLandingCodes({...p,name} as any);
    assert.ok(codes.includes(expected),name);
    assert.ok(!codes.includes(excluded),name);
  }
});
