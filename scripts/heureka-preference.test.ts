import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { HEUREKA_PREFERENCE_VERSION as version, parseHeurekaPreference, heurekaPermission, mayAttemptHeureka } from "../src/lib/heureka-preference.ts";
import { validateCheckoutRequest } from "../src/lib/checkout-validation.ts";

const t = new Date();
const choice = (refused: boolean) => parseHeurekaPreference({ version, refused }, t)!;
test("old checkout and old orders require actual opt-in", () => {
  for (const ready of [true, false]) {
    assert.equal(heurekaPermission({}, ready), false);
    assert.equal(heurekaPermission({ heurekaConsent: false }, ready), false);
    assert.equal(heurekaPermission({ heurekaConsent: true }, ready), true);
  }
  assert.equal(mayAttemptHeureka({}), false);
});
test("new opt-out cannot be confused with consent; release must be ready", () => {
  assert.equal(heurekaPermission({ heurekaPreference: choice(false) }, false), false);
  assert.equal(heurekaPermission({ heurekaPreference: choice(false) }, true, t.getTime()), true);
  for (const ready of [true, false]) {
    assert.equal(heurekaPermission({ heurekaPreference: choice(true), heurekaConsent: true }, ready), false);
  }
  assert.equal(heurekaPermission({heurekaPreference:choice(false)},true,t.getTime()+365*86400000),false);
  assert.equal(heurekaPermission({heurekaPreference:choice(false)},true,t.getTime()-1),false);
});
test("invalid or omitted choices never become an opt-out permission", () => {
  for (const raw of [null, {}, false, { version }, { version, refused: "false" }, { version: "wrong", refused:false }]) {
    assert.equal(parseHeurekaPreference(raw,t),undefined);
  }
  assert.equal(heurekaPermission({heurekaPreference: {version, refused: false, recordedAt: "invalid"}, heurekaConsent:true},true),false);
  assert.equal(parseHeurekaPreference({version,refused:false,recordedAt:"2000-01-01"},t)?.recordedAt,t.toISOString());
});
const raw = {
  shipping: {method:"dpd_courier"}, payment:"cod", termsAccepted:true,
  contact: {email: "buyer@example.invalid", phone:"+421900123456"},
  billing: { firstName:"Test", lastName:"Buyer", address:"Testova 1", city:"Bratislava", zip:"81101" },
};
test("validation receives exact choice for both legacy and new checkout", () => {
  const payments = new Set(["cod"]);
  assert.equal(validateCheckoutRequest({...raw,heurekaConsent:true},payments).heurekaConsent,true);
  for (const refused of [true,false]) {
    const result = validateCheckoutRequest({...raw,heurekaConsent:true,heurekaPreference:{version,refused}},payments);
    assert.equal(result.heurekaPreference?.refused,refused);
    assert.equal(result.heurekaConsent,false);
  }
  const bad = validateCheckoutRequest({...raw,heurekaConsent:true,heurekaPreference:{version}},payments);
  assert.equal(bad.heurekaPreference,undefined);
  assert.equal(bad.heurekaConsent,false);
});

test("private suppression, readiness and actual Heureka request: no network or Woo writes", async () => {
  const tmp = await mkdtemp(join(tmpdir(),"tm-heureka-test-"));
  const old = {...process.env};
  const realFetch = globalThis.fetch;
  try {
    process.env.TM_PERSISTENT_DATA_DIR = tmp;
    process.env.TM_HEUREKA_OPTOUT_ENABLED = "1";
    process.env.HEUREKA_SECRET_KEY = "test-key-not-real";
    process.env.HEUREKA_VERIFIED_ENABLED = "1";
    const { TM_DATA_ROOT, writeSignedJson } = await import("../src/lib/secure-persistence.ts");
    assert.equal(TM_DATA_ROOT,tmp);
    const { heurekaOptOutReady, heurekaSuppressed, recordHeurekaRefusal } = await import("../src/lib/heureka-suppression.ts");
    const { sendHeurekaVerifiedOrder, heurekaPurchasedItemIds } = await import("../src/lib/heureka-verified.ts");
    let requests: URL[] = [];
    globalThis.fetch = async (input) => {requests.push(new URL(String(input))); return new Response("OK");};
    const base:any = { orderNumber:"123456", contact:{email:"buyer@example.invalid"}, cart:[{id:"123"}] };
    const source = {...base,heurekaPreference:choice(false)};
    assert.equal(await heurekaOptOutReady(),false);
    assert.equal((await sendHeurekaVerifiedOrder(source)).sent,false);
    assert.equal(requests.length,0);
    const readyPath=join(tmp,"review-preferences","heureka","readiness.json");
    await writeSignedJson(readyPath,{version,verifiedAt:t.toISOString(),historicalObjectionsImported:true,objectionHandlingVerified:true,legalReviewCompleted:true});
    assert.equal(await heurekaOptOutReady(),false);
    await mkdir(join(tmp,"review-preferences","heureka","blocked"),{recursive:true});
    assert.equal(await heurekaOptOutReady(),true);
    assert.equal((await sendHeurekaVerifiedOrder({...base,heurekaPreference:choice(true),heurekaConsent:true})).sent,false);
    assert.equal((await sendHeurekaVerifiedOrder(source, undefined, [{product_id:123}])).sent,true);
    assert.equal(requests.length,1);
    assert.equal(requests[0].searchParams.get("email"),"buyer@example.invalid");
    assert.equal(requests[0].searchParams.get("orderid"),"123456");
    assert.deepEqual(requests[0].searchParams.getAll("itemId[]"),["123"]);
    await recordHeurekaRefusal(" Buyer@EXAMPLE.INVALID ","checkout");
    assert.equal(await heurekaSuppressed("buyer@example.invalid"),true);
    assert.equal((await sendHeurekaVerifiedOrder(source)).sent,false);
    assert.equal((await sendHeurekaVerifiedOrder({...base,heurekaConsent:true})).sent,false);
    assert.equal(requests.length,1);
    const news=join(tmp,"newsletter","subscribers.json");
    await writeSignedJson(news,{version:1,records:[{email:"other@example.invalid",status:"unsubscribed"}]});
    const other={...source,contact:{email:"other@example.invalid"}};
    assert.equal((await sendHeurekaVerifiedOrder(other)).sent,false);
    const third={...source,contact:{email:"third@example.invalid"}};
    assert.equal((await sendHeurekaVerifiedOrder(third, undefined, [{product_id:123},{product_id:0},{product_id:"calendar-PF-06"},{product_id:123},{product_id:"456"},{product_id:-1},{product_id:"123abc"},{product_id:1.5}])).sent,true);
    assert.deepEqual(requests[1].searchParams.getAll("itemId[]"),["123","456"]);
    assert.deepEqual(heurekaPurchasedItemIds([{product_id:"001"},{product_id:"1e2"},{product_id:Infinity},{product_id:9007199254740992}]),[]);
    const calendar = {...source,contact:{email:"calendar@example.invalid"},cart:[{id:"calendar-PF-06"}]};
    assert.equal((await sendHeurekaVerifiedOrder(calendar, undefined, [{product_id:0}])).sent,true);
    assert.equal(requests[2].searchParams.get("orderid"),"123456");
    assert.deepEqual(requests[2].searchParams.getAll("itemId[]"),[]);
    await writeFile(news,"damaged");
    assert.equal((await sendHeurekaVerifiedOrder(third)).sent,false);
    await writeFile(readyPath,"damaged");
    assert.equal(await heurekaOptOutReady(),false);
    assert.equal((await sendHeurekaVerifiedOrder(third)).sent,false);
    assert.equal(requests.length,3);
    const blockedDir=join(tmp,"review-preferences","heureka","blocked");
    await rm(blockedDir,{recursive:true});
    await writeFile(blockedDir,"not a directory");
    await assert.rejects(recordHeurekaRefusal("fourth@example.invalid","checkout"));
    assert.equal(await heurekaSuppressed("fourth@example.invalid"),true);
    assert.equal(await heurekaOptOutReady(),false);
  } finally {
    globalThis.fetch=realFetch;
    for(const k of Object.keys(process.env)) if(!(k in old)) delete process.env[k];
    Object.assign(process.env,old);
    await rm(tmp,{recursive:true,force:true});
  }
});

test("both accepted order routes preserve the versioned checkout choice; legal notice and old consent remain separate", async () => {
  for (const route of ["order-create","gopay-create"]) {
    const code = await readFile(new URL("../src/pages/api/"+route+".ts", import.meta.url),"utf8");
    assert.match(code, /heurekaPreference: checkout\.heurekaPreference/);
    assert.match(code, /recordHeurekaRefusal\(checkout\.contact\.email/);
  }
  const checkout = await readFile(new URL("../src/pages/pokladna.astro",import.meta.url),"utf8");
  assert.match(checkout,/id="heureka-refused" type="checkbox" data-policy=\{HEUREKA_PREFERENCE_VERSION\}/);
  assert.match(checkout,/!heurekaOptOut && <label/);
  assert.match(checkout,/id="heureka-consent" type="checkbox"/);
  assert.ok(checkout.indexOf('id="email"') < checkout.indexOf('id="heureka-refused"'));
  assert.ok(checkout.indexOf('id="heureka-refused"') < checkout.indexOf('data-checkout-next="delivery"'));
  const browser = await readFile(new URL("../src/scripts/checkout.js",import.meta.url),"utf8");
  assert.match(browser,/refused: heurekaRefused\.checked/);
  const privacy = await readFile(new URL("../src/pages/ochrana-osobnych-udajov.astro",import.meta.url),"utf8");
  assert.match(privacy,/id="heureka"/);
  assert.match(privacy,/čl\. 6 ods\. 1 písm\. f\) GDPR/);
  assert.match(privacy,/Týmto sa neprihlasujete na newsletter/);
});
