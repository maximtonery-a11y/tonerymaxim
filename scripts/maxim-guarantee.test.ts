import test from "node:test";
import assert from "node:assert/strict";
import { maximGuaranteeEnabled, maximGuaranteeEligible, maximGuaranteeVersion, publicMaximGuarantee, maximBundleInput, verifyMaximBundles, maximIsBundle } from "../src/lib/maxim-guarantee.ts";
import { MAXIM_GUARANTEE_CURRENT as policy, MAXIM_GUARANTEE_SUMMARY, MAXIM_GUARANTEE_REMEDY, MAXIM_WARRANTY, maximGuaranteeText, maximWarrantyCopy } from "../src/lib/maxim-guarantee-copy.ts";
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
  assert.match(maximGuaranteeArticleCopy("toner-bez-cipu")!.text,/bez čipu.*do programu nepatria/);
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
  const advice=readFileSync("src/pages/poradna.astro","utf8");
  const checkout=readFileSync("src/pages/pokladna.astro","utf8");
  assert.doesNotMatch(footer,/eu-zakonna-zaruka-sk\.webp|tm-statutory-notice/);
  assert.match(footer,/href="\/poradna#zakonna-zaruka"/);
  assert.match(advice,/id="zakonna-zaruka"/);
  assert.match(advice,/href="#zakonna-zaruka"/);
  assert.equal((advice.match(/src="\/legal\/eu-zakonna-zaruka-sk\.webp"/g)||[]).length,1);
  assert.match(checkout,/href="\/poradna#zakonna-zaruka"[^>]*>Zákonná záruka – min\. 2 roky<\/a>/);
  assert.doesNotMatch(checkout,/src="\/legal\/eu-zakonna-zaruka-sk\.webp"/);
  const { createHash } = await import("node:crypto");
  assert.equal(createHash("sha256").update(readFileSync("public/legal/eu-zakonna-zaruka-sk.webp")).digest("hex"),"74f2bfa2a1cf6c8b4dd37b9f1db385b921526bc47d7d5f0d236a9154a3868b2e");
  const { STATUTORY_DEFECTS, STATUTORY_CLAIM_DEADLINE } = await import("../src/lib/consumer-defects-copy.ts");
  assert.match(STATUTORY_DEFECTS.join(" "),/prvej oprave.*12 mesiacov/);
  assert.match(STATUTORY_CLAIM_DEADLINE,/30 dní.*preukážeme objektívny dôvod/);
});

test("catalogue and detail present two independently linked, versioned benefits", async () => {
  const { readFileSync } = await import("node:fs");
  const { maximBenefitLinks } = await import("../src/lib/maxim-benefit-links.ts");
  const { MAXIM_COMPATIBILITY_PATH, MAXIM_WARRANTY_PATH, MAXIM_COMPATIBILITY_LABEL, MAXIM_WARRANTY } = await import("../src/lib/maxim-guarantee-copy.ts");
  assert.equal(maximBenefitLinks(undefined,"catalog"), "");
  assert.equal(maximBenefitLinks("unknown","detail"), "");
  const catalogue=maximBenefitLinks(policy.version,"catalog"), detail=maximBenefitLinks(policy.version,"detail");
  for (const html of [catalogue,detail]) {
    assert.ok(html.includes(MAXIM_COMPATIBILITY_LABEL)); assert.ok(html.includes("MAXIM záruka " + MAXIM_WARRANTY));
    assert.ok(html.includes(MAXIM_COMPATIBILITY_PATH)); assert.ok(html.includes(MAXIM_WARRANTY_PATH));
    assert.doesNotMatch(html,/<small>|Prvé použitie do 12 mesiacov|36 mesiacov na vady/);
    assert.match(html,/data-maxim-guarantee-open="compatibility"/);
    assert.match(html,/data-maxim-guarantee-open="warranty"/);
    assert.doesNotMatch(html,/data-maxim-set/);
  }
  assert.match(maximBenefitLinks(policy.version, "catalog", true),/data-maxim-set/);
  for (const file of ["src/components/CatalogInitialRows.astro", "src/scripts/catalog.js"]) {
    const source=readFileSync(file,"utf8");assert.match(source,/maximBenefitLinks\(product\.maxim_guarantee_version, "catalog", isPack\(product\)\)/);
    assert.doesNotMatch(source,/tm-list-maxim-guarantee/);
  }
  const css=readFileSync("src/styles/products-catalog.css","utf8");
  assert.match(css,/tm-row-identity > \.tm-maxim-benefits--catalog\s*\{\s*grid-column:1\/-1/);
  assert.match(css,/tm-row-identity > \.tm-maxim-benefits--catalog\s*\{grid-area:6\/1\/7\/-1/);
});

test("explicit bundle component IDs are mandatory, with declared count and no nested bundles", ()=>{
  const components=Array.from({length:6},(_,i)=>({...p,id:100+i,sku:"C"+i,name:"Canon test "+i+" kompatibilný toner"}));
  const getSet=(id:number,ids:number[],name="Canon test CMYK kompatibilná sada tonerov (4 ks)")=>{
    const pack={...p,id,sku:"SET-CAN-TEST-KOM",name,warranty:"24 mesiacov"};
    const input=maximBundleInput({...pack,meta_data:[{key:"tm_bundle_component_ids",value:ids.join(",")}]})!;
    return {pack,input};
  };
  for (const [ids,valid,name] of [
    [[100,101,102,103],true,undefined],[[100,101],true,"Canon kompatibilná sada tonerov (2 ks)"],
    [[100,101,102,103,104,105],true,"Canon kompatibilná sada tonerov (6 ks)"],
    [[100,101,102],false,undefined],[[100,101,101,102],false,undefined],[[100,101,102,999],false,undefined],
  ] as const) {
    const {pack,input}=getSet(200,[...ids],name);
    assert.equal(maximGuaranteeEligible(pack),false);
    verifyMaximBundles([...components,pack],new Map([["200",input]]));
    assert.equal(maximGuaranteeEligible(pack),valid,pack.name+" "+JSON.stringify(ids));
    assert.equal(publicMaximGuarantee(pack,true).warranty,valid?"36 mesiacov":"24 mesiacov");
    assert.equal(publicMaximGuarantee(pack,false).warranty,"24 mesiacov");
    assert.ok(!Object.hasOwn(pack,"maxim_bundle_component_ids"));
  }
  assert.equal(maximIsBundle({sku:"SET-X",name:"Canon kompatibilný toner"}),true);
  assert.deepEqual(maximBundleInput({sku:"SET-X",name:"Canon kompatibilná sada (4 ks)",meta_data:[]})?.ids,[]);
  for (const v of ["100,101,102,other103", "100,101,102,103,104", "100,101,102,100"])
    assert.deepEqual(maximBundleInput({sku:"SET-X-4PK",name:"Canon kompatibilná sada (4 ks)",meta_data:[{key:"tm_bundle_component_ids",value:v}]})?.ids,[]);
  assert.deepEqual(maximBundleInput({sku:"SET-X-4PK",name:"Canon kompatibilná sada (3 ks)",meta_data:[{key:"tm_bundle_component_ids",value:"100,101,102,103"}]})?.ids,[]);
});
test("verify all components and printer compatibility; fail closed and re-evaluate after import", ()=>{
  const rows=Array.from({length:4},(_,i)=>({...p,id:100+i,sku:"C"+i,name:"Canon test "+i+" kompatibilný toner"}));
  const pack:any={...p,id:200,sku:"SET-CAN-X-4PK",name:"Canon test CMYK kompatibilná sada tonerov (4 ks)",catalog_chip_evidence:{value:"",limitation:""}};
  const input=maximBundleInput({...pack,meta_data:[{key:"tm_bundle_component_ids",value:[100,101,102,103]}]})!;
  const map=new Map([["200",input]]);
  verifyMaximBundles([...rows,pack],map);
  assert.equal(maximGuaranteeEligible(pack),true);
  assert.equal(pack.catalog_chip_evidence.value,"");
  assert.equal((publicMaximGuarantee(pack,true) as any).catalog_chip_evidence.value,"S čipom");
  for (const bad of [{product_type_key:"renovated"},{product_type_key:"original"},{catalog_chip_evidence:{value:"Bez čipu",limitation:""}},{catalog_chip_evidence:{value:"S OEM čipom",limitation:""}},{compatible_printers:["Other model"]},{sku:"SET-X"},{warranty:"60 mesiacov"},{name:"Canon drum"}]) {
    verifyMaximBundles([...rows.slice(0,3),{...rows[3],...bad},pack],map);
    assert.equal(maximGuaranteeEligible(pack),false,JSON.stringify(bad));
  }
  verifyMaximBundles([...rows,{...pack,product_type_key:"original"}],map);
  verifyMaximBundles([...rows,pack],new Map());
  assert.equal(maximGuaranteeEligible(pack),false);
  for(const chip of ["Bez čipu","S OEM čipom"]) {
    const q={...pack,catalog_chip_evidence:{value:chip,limitation:""}};
    verifyMaximBundles([...rows,q],map);
    assert.equal(maximGuaranteeEligible(q),false);
  }
  assert.match(maximGuaranteeText(policy.version),/každú náplň z označenej kompatibilnej sady/);
  assert.match(maximGuaranteeText(policy.version),/primeranú časť skutočne zaplatenej ceny sady/);
  assert.doesNotMatch(maximGuaranteeText("maxim-36-v1"),/každú náplň z označenej kompatibilnej sady/);
});

test("verified legacy Epson set inherits only its exact identifiable components",()=>{
  const models=["Epson Stylus SX130"];
  const pack={...p,id:36582,sku:"525",name:"Epson T1285 CMYK kompatibilná sada atramentových náplní (4 ks)",compatible_printers:models};
  const rows=[[36560,"513","T1281"],[36561,"514","T1282"],[36572,"515","T1283"],[36573,"516","T1284"]].map(([id,sku,code])=>({...p,id,sku,name:"Epson "+code+" kompatibilná atramentová náplň",compatible_printers:models}));
  const input=maximBundleInput({...pack,meta_data:[]})!;
  assert.equal(input.legacy,true);
  verifyMaximBundles([...rows,pack],new Map([["36582",input]]));
  assert.equal(maximGuaranteeEligible(pack),true);
  verifyMaximBundles([...rows.slice(0,3),{...rows[3],sku:"unexpected"},pack],new Map([["36582",input]]));
  assert.equal(maximGuaranteeEligible(pack),false);
  assert.deepEqual(maximBundleInput({...pack,meta_data:[{key:"tm_bundle_component_ids",value:"invalid"}]})?.ids,[]);
  assert.deepEqual(maximBundleInput({...pack,sku:"unknown",meta_data:[]})?.ids,[]);
});


test("empty Woo bundle metadata on ordinary cartridges does not remove eligibility",()=> {
  for (const empty of ["", "  ", [], null, undefined, false]) {
    const rows = Array.from({length:4},(_,i)=>({...p,id:100+i,sku:"C"+i,name:"Canon test "+i+" kompatibilný toner",attributes:[{name:"Počet kusov v balení",options:["1"]}],meta_data:[{key:"tm_bundle_components",value:empty},{key:"tm_bundle_component_ids",value:empty}]}));
    const pack={...p,id:200,sku:"SET-CAN-X-4PK",name:"Canon test CMYK kompatibilná sada tonerov (4 ks)",meta_data:[{key:"tm_bundle_component_ids",value:"100,101,102,103"}]};
    const inputs=new Map();
    for(const row of [...rows,pack]) { const input=maximBundleInput(row); if(input) inputs.set(String(row.id),input); }
    assert.equal(inputs.size,1);
    verifyMaximBundles([...rows,pack],inputs);
    assert.ok(rows.every(maximGuaranteeEligible));
    assert.equal(maximGuaranteeEligible(pack),true);
  }
  const stale={...p,maxim_bundle_candidate:true};
  verifyMaximBundles([stale],new Map());
  assert.equal(maximGuaranteeEligible(stale),true);
});


test("HP CMYK set with verified toner members inherits both guarantees even if title only says sada",()=> {
  const members=Array.from({length:4},(_,i)=>({...p,id:100+i,sku:"C"+i,name:"HP test kompatibilný toner"}));
  const pack={...p,id:52652,sku:"SET-HP-207A-KOM-CIP",name:"HP 207A / W2210-1-2-3A CMYK – kompatibilná sada (4 ks)"};
  const input=maximBundleInput({...pack,meta_data:[{key:"tm_bundle_component_ids",value:"100,101,102,103"}]})!;
  assert.equal(maximGuaranteeEligible(pack),false);
  verifyMaximBundles([...members,pack],new Map([[String(pack.id),input]]));
  assert.equal(maximGuaranteeEligible(pack),true);
  assert.equal(maximGuaranteeEligible({...pack,name:"HP zapekacia jednotka sada (4 ks)"}),false);
});

test("complete mechanical Brother supplies get both benefits without inventing a chip", async()=>{
  const { maximReadyEvidence } = await import("../src/lib/maxim-guarantee.ts");
  const { chipEvidence, displayChip, supplierCurrentChipGuarantee } = await import("../src/lib/product-chip.ts");
  for (const [name,sku] of [
    ["Brother TN-1030 čierny kompatibilný toner","15007"],
    ["Brother TN-1050 čierny kompatibilný toner","T1050"],
    ["Brother DR-2401 čierny kompatibilný optický valec","15050"],
    ["Brother DR-248 čierny kompatibilný optický valec","DR248"],
    ["Brother LC-529XLBK čierna kompatibilná atramentová náplň","LC529"],
    ["Epson 101 (C13T03V14A) čierna kompatibilná atramentová náplň vo fľaši","EP101"],
    ["HP M0H54AE (GT52) azúrová kompatibilná atramentová náplň","GT52"],
    ["Brother BT-5000C azúrová kompatibilná atramentová náplň","BT5000"],
  ]) {
    const row={...p, name, sku, catalog_chip_evidence:{value:"",limitation:""}};
    assert.equal(maximReadyEvidence(row),"chip_not_required",name);
    const out=publicMaximGuarantee(row,true);
    assert.equal(out.maxim_guarantee_version,policy.version);
    assert.equal(out.warranty,"36 mesiacov");
    assert.equal(chipEvidence(out).value,"");
    assert.equal(displayChip(out),null);
    assert.equal(supplierCurrentChipGuarantee(out),"");
    assert.equal(publicMaximGuarantee(row,false),row);
    assert.equal(maximGuaranteeEligible({...row,product_type_key:"original"}),false);
    assert.equal(maximGuaranteeEligible({...row,product_type_key:"renovated"}),false);
    assert.equal(maximGuaranteeEligible({...row,name:name+" bez čipu"}),false);
    assert.equal(maximGuaranteeEligible({...row,description:"Vyžaduje preniesť pôvodný čip."}),false);
  }
  for(const name of ["Brother TN-2590 kompatibilný toner","Brother TN-1030 / TN-2590 kompatibilný toner","Brother TN-10301 kompatibilný toner","HP 305 kompatibilná náplň","Brother TN-1030 optický valec","HP 1030 kompatibilný toner","Brother LC421XLBK kompatibilná atramentová náplň"]) {
    assert.equal(maximGuaranteeEligible({...p,name,catalog_chip_evidence:{value:"",limitation:""}}),false,name);
  }
  assert.equal(maximReadyEvidence({...p,name:"Brother TN-2590 kompatibilný toner",catalog_chip:"Čip nie je potrebný",catalog_chip_evidence:{value:"",limitation:""}}),"chip_not_required");
  assert.equal(maximGuaranteeEligible({...p,name:"Brother TN-1030 kompatibilný toner",catalog_chip_evidence:{value:"Bez čipu",limitation:""}}),false);
  const declared={...p,name:"Brother TN-2590 kompatibilný toner",catalog_chip:"no chip required",catalog_chip_evidence:undefined,description:""};
  assert.equal(maximReadyEvidence(declared),"chip_not_required");
  assert.equal(chipEvidence(declared).value,"");
  const { masterFeedBlockReason } = await import("../src/lib/feed-master.ts");
  const labeled={...declared,name:"Brother TN-2590 kompatibilný toner – no chip required"};
  assert.equal(maximReadyEvidence(labeled),"chip_not_required");
  assert.equal(masterFeedBlockReason(labeled),"");
  assert.equal(masterFeedBlockReason({...labeled,name:"Brother TN-2590 kompatibilný toner – no chip"}),"without_chip");
});

test("passive set inherits guarantee only from proven constituents; a missing required chip blocks the set",async()=>{
  const { maximReadyEvidence } = await import("../src/lib/maxim-guarantee.ts");
  const a={...p,id:100,sku:"1030",name:"Brother TN-1030 čierny kompatibilný toner",catalog_chip_evidence:{value:"",limitation:""}};
  const b={...p,id:101,sku:"DR1030",name:"Brother DR-1030 čierny kompatibilný optický valec",catalog_chip_evidence:{value:"",limitation:""}};
  const set={...p,id:200,sku:"SET-BRO-TEST",name:"Brother kompatibilná sada (2 ks)",catalog_chip_evidence:{value:"",limitation:""}};
  const input=maximBundleInput({...set,meta_data:[{key:"tm_bundle_component_ids",value:"100,101"}]})!;
  const map=new Map([["200",input]]);
  verifyMaximBundles([a,b,set],map);
  assert.equal(maximReadyEvidence(set),"chip_not_required");
  assert.equal(publicMaximGuarantee(set,true).catalog_chip_evidence.value,"");
  verifyMaximBundles([a,{...b,name:"Brother TN-2421 kompatibilný toner",catalog_chip_evidence:{value:"S čipom",limitation:""}},set],map);
  assert.equal(maximReadyEvidence(set),"verified_mixed_set");
  assert.equal(publicMaximGuarantee(set,true).catalog_chip_evidence.value,"");
  verifyMaximBundles([a,{...b,name:"Brother TN-2421 kompatibilný toner bez čipu"},set],map);
  assert.equal(maximGuaranteeEligible(set),false);
  verifyMaximBundles([a,b,set],new Map());
  assert.equal(maximGuaranteeEligible(set),false);
});

test("known X capacity aliases are individual cartridges, not pack quantities", () => {
  for (const name of [
    "HP W1350X (135X) čierny kompatibilný toner nefunguje v HP+",
    "HP W1350X (no. 135X) kompatibilný toner",
    "Kompatibilný toner pre HP W1350X (č. 135X)",
    "HP CF360X (508X) čierny kompatibilný toner",
    "HP W2193X (219X) purpurový kompatibilný toner",
    "HP W2210X (207X) čierny kompatibilný toner",
    "Pantum TL-410X čierny kompatibilný toner",
    "Pantum TL-425X čierny kompatibilný toner",
  ]) {
    const row={...p,name};
    assert.equal(maximIsBundle(row),false,name);
    assert.equal(maximBundleInput(row),undefined,name);
    assert.equal(maximGuaranteeEligible(row),true,name);
    assert.equal(publicMaximGuarantee(row,true).warranty,"36 mesiacov");
    assert.equal(row.warranty,"24 mesiacov");
    for (const extra of [{product_type_key:"original"},{product_type_key:"renovated"},{catalog_chip_evidence:{value:"Bez čipu"}},{catalog_chip_evidence:{value:"S OEM čipom"}},{catalog_chip_evidence:{value:""}},{compatible_printers:[]}]) {
      assert.equal(maximGuaranteeEligible({...row,...extra}),false,name+JSON.stringify(extra));
    }
  }
});

test("X alias exemption never overrides genuine pack evidence or unverified cached candidates", () => {
  const x={...p,id:310,name:"HP W1350X (135X) čierny kompatibilný toner"};
  for (const row of [
    {...x,name:x.name+" 2x"},
    {...x,name:x.name+" (4x)"},
    {...x,name:x.name+" (4 ks)"},
    {...x,name:x.name+" sada"},
    {...x,name:"HP W1350X (10X) kompatibilný toner"},
    {...x,name:"HP UNSUPPORTED (135X) kompatibilný toner"},
    {...x,name:"Pantum TL-410X kompatibilný toner 2x"},
    {...x,sku:"SET-W1350X"},
    {...x,maxim_bundle_candidate:true},
  ]) {
    assert.equal(maximIsBundle(row),true,row.name);
    assert.equal(maximGuaranteeEligible(row),false,row.name);
  }
  for (const raw of [
    {...x,sku:"W1350X-2PK"},
    {...x,attributes:[{name:"Počet kusov v balení",options:["2"]}]},
    {...x,meta_data:[{key:"tm_bundle_components",value:"unverified"}]},
  ]) {
    const input=maximBundleInput(raw);
    assert.ok(input);
    const cached={...x};
    verifyMaximBundles([cached],new Map([["310",input]]));
    assert.equal(maximGuaranteeEligible(cached),false);
  }
  // Existing flags are deliberately not cleared on read: a complete fresh
  // import must re-evaluate whether a candidate was a real metadata-only pack.
  const stale={...x,maxim_bundle_candidate:true};
  assert.equal(maximGuaranteeEligible(stale),false);
  verifyMaximBundles([stale],new Map());
  assert.equal(maximGuaranteeEligible(stale),true);
  const x2={...x,id:311,sku:"other"};
  const pack={...p,id:312,sku:"SET-W1350X",name:x.name+" sada 2 ks"};
  const input=maximBundleInput({...pack,meta_data:[{key:"tm_bundle_component_ids",value:"310,311"}]})!;
  verifyMaximBundles([stale,x2,pack],new Map([["312",input]]));
  assert.equal(maximGuaranteeEligible(pack),true);
});
