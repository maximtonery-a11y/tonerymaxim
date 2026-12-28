import test from "node:test";
import assert from "node:assert/strict";
import { day, type Purchase } from "../src/lib/review-policy.ts";
import { PRODUCT_REVIEW_CONSENT_VERSION, parseProductReviewConsent, hasProductReviewConsent, productReviewConsentMeta, recipientHash, unsubscribeToken, unsubscribeRecipient } from "../src/lib/product-review-consent.ts";
const secret = "local-synthetic-test";
const email = "buyer@example.invalid";
const now = Date.UTC(2026, 11, 28);
const consent = parseProductReviewConsent({version: PRODUCT_REVIEW_CONSENT_VERSION, granted: true}, email, secret, now - 11 * day)!;
const order: Purchase = {id: 1, status:"completed", billing:{email}, date_completed_gmt:new Date(now - 10 * day).toISOString(), meta_data: productReviewConsentMeta(consent)};
test("only explicit affirmative versioned consent, never a default or legacy flag", () => {
  for (const raw of [null, true, {}, {granted:true}, {version:PRODUCT_REVIEW_CONSENT_VERSION, granted:"true"}, {version:PRODUCT_REVIEW_CONSENT_VERSION, granted:false}])
    assert.equal(parseProductReviewConsent(raw,email,secret,now), undefined);
  assert.equal(consent.recordedAt,new Date(now - 11*day).toISOString());
  assert.equal(productReviewConsentMeta().length,0);
});
test("mail consent is bound to the checkout recipient, timestamp and exact metadata", () => {
  assert.ok(hasProductReviewConsent(order,secret,now));
  assert.ok(!hasProductReviewConsent({...order,meta_data:[]},secret,now));
  assert.ok(!hasProductReviewConsent({...order,billing:{email:"changed@example.invalid"}},secret,now));
  assert.ok(!hasProductReviewConsent({...order,meta_data:[...order.meta_data!,order.meta_data![1]]},secret,now));
  assert.ok(!hasProductReviewConsent({...order,date_completed_gmt:new Date(now-12*day).toISOString()},secret,now));
  assert.ok(!hasProductReviewConsent(order,secret,now+366*day));
  assert.ok(!hasProductReviewConsent(order,"wrong-secret",now));
});
test("unsubscribe token contains no email, normalizes addresses, and rejects tampering", () => {
  const token=unsubscribeToken(email,secret);
  assert.ok(!token.includes(email));
  assert.equal(unsubscribeToken(" BUYER@example.invalid ",secret),token);
  assert.equal(unsubscribeRecipient(token,secret),recipientHash(email,secret));
  assert.equal(unsubscribeRecipient(token+"x",secret),null);
  assert.equal(unsubscribeRecipient(token,"wrong"),null);
  assert.equal(unsubscribeRecipient((token.startsWith("a")?"b":"a")+token.slice(1),secret),null);
  assert.equal(unsubscribeRecipient("../"+token,secret),null);
});

import { mkdtemp, mkdir, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("activation and refusal storage fail closed and respect withdrawal without e-mail in tokens", async () => {
  const temp = await mkdtemp(join(tmpdir(),"tm-product-review-test-"));
  const old = {...process.env};
  try {
    process.env.TM_PERSISTENT_DATA_DIR = temp;
    process.env.TM_PRODUCT_REVIEW_INVITATIONS_ENABLED = "1";
    delete process.env.TM_REVIEW_INVITATIONS;
    const { TM_DATA_ROOT, persistenceSecret, writeSignedJson } = await import("../src/lib/secure-persistence.ts");
    assert.equal(TM_DATA_ROOT,temp);
    const {productReviewInvitationsReady, productReviewSuppressed, recordProductReviewUnsubscribe, captureProductReviewConsent} = await import("../src/lib/product-review-suppression.ts");
    const root=join(temp,"review-preferences","products");
    const ready=join(root,"readiness.json");
    const choice={version:PRODUCT_REVIEW_CONSENT_VERSION,granted:true};
    assert.equal(await captureProductReviewConsent(choice,email),undefined);
    assert.equal(await productReviewSuppressed(email),true);
    await writeSignedJson(ready,{version:PRODUCT_REVIEW_CONSENT_VERSION,verifiedAt:new Date().toISOString(),historicalObjectionsImported:true,legalReviewCompleted:true,soleSenderVerified:true,deliveryTestPassed:true});
    assert.equal(await productReviewInvitationsReady(),false);
    await mkdir(join(root,"blocked"));
    assert.equal(await productReviewInvitationsReady(),true);
    assert.equal(await productReviewSuppressed(email),false);
    assert.ok(await captureProductReviewConsent(choice,email));
    assert.equal(await captureProductReviewConsent({...choice,granted:false},email),undefined);
    const token=unsubscribeToken(email,persistenceSecret());
    assert.equal(await recordProductReviewUnsubscribe(token+"x"),false);
    assert.equal(await recordProductReviewUnsubscribe(token),true);
    assert.equal(await recordProductReviewUnsubscribe(token),true);
    assert.equal(await productReviewSuppressed(email),true);
    const rec=join(root,"blocked",recipientHash(email,persistenceSecret())+".json");
    assert.ok(!(await readFile(rec,"utf8")).includes(email));
    await writeFile(rec,"damaged");
    assert.equal(await productReviewSuppressed(email),true);
    const other="other@example.invalid";
    const newsletter=join(temp,"newsletter","subscribers.json");
    await writeSignedJson(newsletter,{version:1,records:[{email:other,status:"unsubscribed"}]});
    assert.equal(await productReviewSuppressed(other),true);
    await writeFile(ready,"damaged");
    assert.equal(await productReviewInvitationsReady(),false);
    assert.equal(await productReviewSuppressed("third@example.invalid"),true);
  } finally { process.env=old; await rm(temp,{recursive:true,force:true}); }
});

import { reviewEventTime, qualifies, inviteDue, ticket, allowed } from "../src/lib/review-policy.ts";
test("Expedovaná is the operational milestone, returned and refunded purchases are blocked", () => {
  const dispatch = new Date(now - 10*day).toISOString();
  const earlyConsent = parseProductReviewConsent({version: PRODUCT_REVIEW_CONSENT_VERSION,granted:true},email,secret,now-18*day)!;
  const shipped: Purchase = {
    ...order, status:"tm-shipped",date_completed_gmt:undefined,
    date_modified_gmt:new Date(now-2*day).toISOString(),
    meta_data:[...productReviewConsentMeta(earlyConsent),{key:"source",value:"tonerymaxim"},
      {key:"_tm_email_queue_last_sent_status",value:"tm-shipped"},{key:"_tm_email_queue_last_sent_at",value:dispatch}],
    line_items:[{product_id:22,quantity:1,total:"15.00"}],
  };
  assert.equal(reviewEventTime(shipped),now-10*day);
  assert.ok(qualifies(shipped,22));
  assert.ok(hasProductReviewConsent(shipped,secret,now));
  assert.ok(inviteDue(shipped,now-20*day,now));
  assert.ok(!inviteDue(shipped,now-9*day,now));
  assert.ok(!inviteDue(shipped,now-20*day,now-1));
  assert.ok(!inviteDue(shipped,now-20*day,now+2*day));
  const noNotice = {...shipped,meta_data:shipped.meta_data!.filter(m=>!m.key.startsWith("_tm_email_queue"))};
  assert.equal(reviewEventTime(noNotice),now-2*day);
  assert.ok(qualifies(noNotice,22));
  assert.ok(!inviteDue(noNotice,now-20*day,now));
  assert.ok(inviteDue(noNotice,now-20*day,now+8*day));
  assert.ok(!inviteDue({...noNotice,date_modified_gmt:undefined},now-20*day,now));
  assert.ok(!inviteDue({...shipped,meta_data:[...shipped.meta_data!,{key:"_tm_email_queue_last_sent_at",value:dispatch}]},now-20*day,now));
  const link = ticket(shipped,22,secret,now+day);
  assert.ok(allowed(shipped,22,secret,link,now));
  for (const change of [
    {...shipped,status:"cancelled"}, {...shipped,status:"processing"}, {...shipped,status:"tm-returned"},
    {...shipped,status:"refunded"}, {...shipped,refunds:[{}]},
  ]) {
    assert.ok(!qualifies(change,22));
    assert.ok(!allowed(change,22,secret,link,now));
    if (change.status !== "tm-shipped") {
      assert.ok(!inviteDue(change,now-20*day,now));
      assert.ok(!hasProductReviewConsent(change,secret,now));
    }
  }
});
