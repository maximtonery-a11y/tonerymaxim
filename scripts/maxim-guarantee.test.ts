import test from "node:test";
import assert from "node:assert/strict";
import { maximGuaranteeEnabled, maximGuaranteeEligible, maximGuaranteeVersion, publicMaximGuarantee } from "../src/lib/maxim-guarantee.ts";
import { MAXIM_GUARANTEE_V1 as policy, MAXIM_GUARANTEE_SUMMARY, MAXIM_GUARANTEE_REMEDY, MAXIM_WARRANTY, maximGuaranteeText } from "../src/lib/maxim-guarantee-copy.ts";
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
  for(const exp of [/HP\+/,/bežné spotrebovanie/,/Zákonné práva/,/Roman Babčan INkarus/,/podmienok platná pri kúpe/]) assert.match(text,exp);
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
