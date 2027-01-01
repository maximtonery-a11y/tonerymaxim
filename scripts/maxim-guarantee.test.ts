import test from "node:test";
import assert from "node:assert/strict";
import { maximGuaranteeEnabled, maximGuaranteeEligible, maximGuaranteeVersion, publicMaximGuarantee } from "../src/lib/maxim-guarantee.ts";
import { MAXIM_GUARANTEE_V1 as policy, MAXIM_GUARANTEE_SUMMARY, MAXIM_GUARANTEE_REMEDY, MAXIM_WARRANTY, maximGuaranteeText, maximWarrantyCopy } from "../src/lib/maxim-guarantee-copy.ts";
import { mergeCurrentCartProduct } from "../src/lib/cart-product-refresh.ts";

const p = {id: 15048, sku: "15048", name: "Brother TN-2421 čierny kompatibilný toner", product_type_key: "compatible",
  compatible_printers: ["Brother DCP-L2532DW"], catalog_chip_evidence: {value:"S čipom",limitation:""}, warranty:"24 mesiacov"};

test("activation requires deliberate switch and real effective date",()=>{
  const now=new Date("2027-01-01T10:00:00Z");
  assert.equal(maximGuaranteeEnabled({},now),false);
  assert.equal(maximGuaranteeEnabled({TM_MAXIM_GUARANTEE_ENABLED:"1"},now),false);
  assert.equal(maximGuaranteeEnabled({TM_MAXIM_GUARANTEE_ENABLED:"1",TM_MAXIM_GUARANTEE_EFFECTIVE_DATE:"2027-02-01"},now),false);
  assert.equal(maximGuaranteeEnabled({TM_MAXIM_GUARANTEE_ENABLED:"1",TM_MAXIM_GUARANTEE_EFFECTIVE_DATE:"2026-02-30"},now),false);
  assert.equal(maximGuaranteeEnabled({TM_MAXIM_GUARANTEE_ENABLED:"1",TM_MAXIM_GUARANTEE_EFFECTIVE_DATE:"2027-01-01"},now),true);
});
test("only verified new compatible cartridges are marked",()=>{
  assert.equal(maximGuaranteeEligible(p),true);
  for (const q of [
    {...p,product_type_key:"original"},{...p,product_type_key:"renovated"},{...p,product_type_key:"product"},
    {...p,name:"Brother TN-2421 optický valec kompatibilný"},
    {...p,name:"Brother TN-2421 sada 4 ks kompatibilné tonery"},
    {...p,name:"Brother TN-2421 10 ks toner"},
    {...p,compatible_printers:[]},
    {...p,catalog_chip_evidence:{value:"",limitation:""}},
    {...p,catalog_chip_evidence:{value:"Bez čipu",limitation:""}},
    {...p,catalog_chip_evidence:{value:"S OEM čipom",limitation:""}},
    {...p,name:"Brother TN-2421 toner bez čipu"},
    {...p,warranty:"60 mesiacov"},
    {...p,warranty:"Doživotná"},
  ]) assert.equal(maximGuaranteeEligible(q),false, q.name + " " + q.warranty);
});
test("merchant presentation never mutates supplier product or adds a promise while disabled",()=>{
  assert.strictEqual(publicMaximGuarantee(p,false),p);
  const out=publicMaximGuarantee(p,true);
  assert.notStrictEqual(out,p);
  assert.equal(out.warranty,MAXIM_WARRANTY);
  assert.equal(out.zaruka,MAXIM_WARRANTY);
  assert.equal(out.maxim_guarantee_version,policy.version);
  assert.equal(p.warranty,"24 mesiacov");
  assert.equal(maximGuaranteeVersion(p,true),policy.version);
  assert.equal(maximGuaranteeVersion(p,false),undefined);
});
test("cart refresh replaces stale guarantee with current server value",()=>{
  const fresh=publicMaximGuarantee(p,true);
  const current=mergeCurrentCartProduct({warranty:"24 mesiacov"},fresh);
  assert.equal(current.warranty,MAXIM_WARRANTY);
  assert.equal(current.maxim_guarantee_version,policy.version);
  const withdrawn=mergeCurrentCartProduct(current,p);
  assert.equal(withdrawn.warranty,"24 mesiacov");
  assert.equal(withdrawn.maxim_guarantee_version,"");
});
test("policy keeps warranty separate from first-use guarantee",()=>{
  assert.equal(policy.warrantyMonths,36);
  assert.equal(policy.firstUseMonths,12);
  assert.match(MAXIM_GUARANTEE_SUMMARY,/36 mesiacov/);
  assert.match(MAXIM_GUARANTEE_SUMMARY,/prvom použití do 12 mesiacov/);
  assert.match(MAXIM_GUARANTEE_REMEDY,/10 pracovných dní/);
  const text=maximGuaranteeText(policy.version);
  for(const exp of [/HP\+/,/bežné spotrebovanie/,/Zákonné práva/,/Roman Babčan INkarus/,/znenie účinné pri kúpe/]) assert.match(text,exp);
  assert.equal(maximGuaranteeText("unknown"),"");
});

test("marked product replaces generic legacy 24-month text in every public field without altering original",()=>{
  const q = {...p, description:"Záruka: 24 mesiacov. Životnosť 24 mesiacov.", short_description_html:"<strong>Záruka:</strong> 24 mesiacov",description_html:"24-mesačná záruka. Záruka výrobcu 24 mesiacov.",attributes:[{name:"Záruka",value:"24 mesiacov"}]};
  const result=publicMaximGuarantee(q,true);
  assert.match(result.description,/Záruka: 36 mesiacov\. Životnosť 24 mesiacov/);
  assert.match(result.short_description_html,/36 mesiacov/);
  assert.match(result.description_html,/36-mesačná záruka\. Záruka výrobcu 24 mesiacov/);
  assert.equal(result.attributes[0].value,"36 mesiacov");
  assert.equal(q.attributes[0].value,"24 mesiacov");
});

test("warranty text never upgrades third-party or statutory warranties",()=>{
  for (const prose of ["Výrobca poskytuje záruku 24 mesiacov.", "Záruka 24 mesiacov od výrobcu.", "Zákonná záruka 24 mesiacov.", "24-mesačná záruka dodávateľa.", "Životnosť 24 mesiacov."]) assert.equal(maximWarrantyCopy(prose),prose);
  assert.equal(maximWarrantyCopy("Záruka: 24 mesiacov. Záruka výrobcu 24 mesiacov."),"Záruka: 36 mesiacov. Záruka výrobcu 24 mesiacov.");
});
test("commercial and statutory rules describe independent rights and precise remedies",()=>{
  const text=maximGuaranteeText(policy.version);
  for (const pattern of [/počas 36 mesiacov/,/prvom použití do 12 mesiacov/,/10 pracovných dní od jej prevzatia/,/bez zbytočného odkladu vrátime/,/dopravu na reklamáciu aj späť hradíme my/,/nie sú podmienkou reklamácie/,/bez príplatku/,/priaznivejšie podmienky z reklamy/,/Záručný list/]) assert.match(text,pattern);
});


test("specific article guidance is conditional and distinguishes firmware, selection and chipless products", async () => {
  const { maximGuaranteeArticleCopy } = await import("../src/lib/maxim-guarantee-article.ts");
  assert.match(maximGuaranteeArticleCopy("toner-bez-cipu")!.text,/bez čipu.*automaticky nepatria/);
  assert.match(maximGuaranteeArticleCopy("aktualizacia-firmveru-a-kompatibilny-toner")!.text,/prvom použití do 12 mesiacov/);
  assert.match(maximGuaranteeArticleCopy("xerox-identifikacia")!.text,/nesprávnu náplň odporučili/);
  assert.match(maximGuaranteeArticleCopy("kompatibilny-toner")!.text,/chybný čip.*únik prášku/);
  assert.equal(maximGuaranteeArticleCopy("doprava-a-platba"),undefined);
});
test("written claim deadline uses the original Bratislava civil date, not retry time", async ()=>{
  const { statutoryClaimConfirmation } = await import("../src/lib/consumer-defects-copy.ts");
  const text = statutoryClaimConfirmation("2027-01-01T22:59:59Z");
  assert.match(text,/31\. januára 2027/);
  assert.match(statutoryClaimConfirmation("2027-01-01T23:01:00Z"),/1\. februára 2027/);
  assert.match(text,/30 kalendárnych dní/);
  assert.match(text,/10 pracovných dní od prevzatia/);
});


test("legal information is independent of the activation flag and exact artwork is publicly linked", async () => {
  const { readFileSync } = await import("node:fs");
  const footer=readFileSync("src/components/Footer.astro","utf8");
  assert.match(footer,/src="\/legal\/eu-zakonna-zaruka-sk\.webp"/);
  assert.match(footer,/loading="lazy"/);
  const { createHash } = await import("node:crypto");
  assert.equal(createHash("sha256").update(readFileSync("public/legal/eu-zakonna-zaruka-sk.webp")).digest("hex"),"74f2bfa2a1cf6c8b4dd37b9f1db385b921526bc47d7d5f0d236a9154a3868b2e");
  const { STATUTORY_DEFECTS, STATUTORY_CLAIM_DEADLINE } = await import("../src/lib/consumer-defects-copy.ts");
  assert.match(STATUTORY_DEFECTS.join(" "),/prvej oprave.*12 mesiacov/);
  assert.match(STATUTORY_CLAIM_DEADLINE,/30 dní.*preukážeme objektívny dôvod/);
});

test("catalogue and detail present two independently linked, versioned benefits", async () => {
  const { readFileSync } = await import("node:fs");
  const { maximBenefitLinks } = await import("../src/lib/maxim-benefit-links.ts");
  const { MAXIM_COMPATIBILITY_PATH, MAXIM_WARRANTY_PATH, MAXIM_COMPATIBILITY_LABEL, MAXIM_WARRANTY_LABEL } = await import("../src/lib/maxim-guarantee-copy.ts");
  assert.equal(maximBenefitLinks(undefined,"catalog"), "");
  assert.equal(maximBenefitLinks("unknown","detail"), "");
  const catalogue=maximBenefitLinks(policy.version,"catalog"), detail=maximBenefitLinks(policy.version,"detail");
  for (const html of [catalogue,detail]) {
    assert.ok(html.includes(MAXIM_COMPATIBILITY_LABEL)); assert.ok(html.includes(MAXIM_WARRANTY_LABEL));
    assert.ok(html.includes(MAXIM_COMPATIBILITY_PATH)); assert.ok(html.includes(MAXIM_WARRANTY_PATH));
    assert.match(html,/Prvé použitie do 12 mesiacov/); assert.match(html,/36 mesiacov na vady/);
  }
  assert.match(detail,/data-maxim-guarantee-open="compatibility"/);assert.match(detail,/data-maxim-guarantee-open="warranty"/);assert.doesNotMatch(catalogue,/data-maxim-guarantee-open/);
  for (const file of ["src/components/CatalogInitialRows.astro", "src/scripts/catalog.js"]) {
    const source=readFileSync(file,"utf8");assert.match(source,/maximBenefitLinks\(product\.maxim_guarantee_version, "catalog"\)/);
    assert.doesNotMatch(source,/tm-list-maxim-guarantee/);
  }
  const css=readFileSync("src/styles/products-catalog.css","utf8");
  assert.match(css,/tm-maxim-benefits--catalog\s*\{\s*grid-column:1\/-1/);
  assert.match(css,/tm-maxim-benefits--catalog\s*\{grid-area:6\/1\/7\/-1/);
});
