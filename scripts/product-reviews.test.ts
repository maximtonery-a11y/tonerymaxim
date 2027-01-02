import test from "node:test";
import assert from "node:assert/strict";
import {
  allowed,
  day,
  feedback,
  qualifies,
  ticket,
  type Purchase,
} from "../src/lib/review-policy.ts";
import { regionalOptions, regionOf } from "../src/lib/xerox-region.ts";

const now = Date.UTC(2026, 11, 13, 12);
const order: Purchase = {
  id: 101,
  status: "completed",
  billing: { email: "buyer@example.invalid" },
  date_completed_gmt: new Date(now - 10 * day).toISOString(),
  meta_data: [{ key: "source", value: "tonerymaxim" }],
  line_items: [{ product_id: 3, quantity: 1, total: "13.98" }],
};
test("reviews require a shipped or completed storefront order for this paid product", () => {
  assert.ok(qualifies(order, 3));
  assert.ok(!qualifies(order, 4));
  for (const change of [
    { status: "processing" },
    { refunds: [{}] },
    { meta_data: [] },
    { billing: {} },
    { line_items: [{ product_id: 3, quantity: 1, total: "0" }] },
  ]) {
    assert.ok(!qualifies({ ...order, ...change }, 3));
  }
});
test("confirmation link binds order, item, e-mail and expiry", () => {
  const token = ticket(order, 3, "test", now + day);
  assert.ok(allowed(order, 3, "test", token, now));
  assert.ok(!allowed(order, 4, "test", token.replace(".3.", ".4."), now));
  assert.ok(!allowed({ ...order, id: 102 }, 3, "test", token, now));
  assert.ok(
    !allowed(
      { ...order, billing: { email: "other@example.invalid" } },
      3,
      "test",
      token,
      now,
    ),
  );
  assert.ok(!allowed(order, 3, "wrong", token, now));
  assert.ok(!allowed(order, 3, "test", token, now + day));
  assert.ok(!allowed(order, 3, "test", token + "a", now));
});
test("Expedovaná is reviewable but a return or refund is not", () => {
  for (const status of [
    "tm-shipped",
    "wc-tm-shipped",
    "Expedované",
    "Expedovaná",
    "shipped",
  ])
    assert.ok(qualifies({ ...order, status }, 3));
  for (const status of [
    "Vrátené",
    "wc-tm-returned",
    "returned",
    "tm-returned",
    "refunded",
    "cancelled",
    "failed",
  ])
    assert.ok(!qualifies({ ...order, status }, 3));
  assert.ok(!qualifies({ ...order, status: "tm-shipped", refunds: [{}] }, 3));
});
test("rating accepts just stars or text, rejects invalid scores and HTML", () => {
  for (const stars of [1, 2, 3, 4, 5])
    assert.equal(feedback(stars, "")?.rating, stars);
  for (const stars of [0, 6, 2.5, "3"]) assert.equal(feedback(stars, ""), null);
  assert.equal(feedback(2, "<iframe>"), null);
  assert.equal(feedback(1, "a".repeat(1201)), null);
  assert.equal(feedback(4, " Funguje ")?.review, "Funguje");
});
test("Xerox region suggestions require same colour and overlapping models", () => {
  const p = {
    name: "Xerox 006R04360 čierny toner (EEU)",
    color: "Čierna",
    printers: ["Xerox C310"],
    price: 42,
  };
  const alt = {
    ...p,
    name: "Xerox 006R04364 čierny toner (WEU)",
    slug: "xerox-c310-006r04364",
  };
  assert.equal(regionalOptions(p, [alt])?.options["006R04364"].region, "WEU");
  for (const other of [
    { color: "Žltá" },
    { printers: ["Xerox C999"] },
    { slug: "//example.org" },
    { price: 0 },
  ])
    assert.deepEqual(regionalOptions(p, [{ ...alt, ...other }])?.options, {});
  assert.equal(regionOf({ name: "Xerox 006R04360" }), "");
  assert.equal(regionOf({ name: "Xerox EEU WEU" }), "");
  assert.equal(regionOf({ name: "HP EEU" }), "");
  assert.equal(
    regionalOptions({ name: "Xerox CMYK sada (WEU)" }, [alt])?.own,
    undefined,
  );
});

import { printerGuides, printerGuide } from "../src/lib/xerox-region.ts";
test("Xerox návody rozlišujú údaj o regióne od stavu náplne", () => {
  for (const model of [
    "Xerox C315",
    "Xerox C310",
    "Xerox Phaser 6500DN",
    "Xerox WorkCentre 6505N",
  ])
    assert.equal(printerGuide(model)?.direct, true);
  assert.match(printerGuide("Xerox Phaser 3020BI")!.steps, /WPS/);
  assert.equal(printerGuide("Xerox WorkCentre 3025Ni")?.direct, false);
  assert.equal(printerGuide("Xerox C3100"), null);
  const printers = ["Xerox C310", "Xerox C315", "Xerox Phaser 3020"];
  assert.equal(printerGuides({ name: "HP C310", printers }).length, 0);
  assert.equal(
    printerGuides({ name: "Xerox 006R04364 WEU", printers }).length,
    2,
  );
});

test("isolated order bridge, shipment, private reservation, moderation and return", async (t) => {
  const { build } = await import("esbuild");
  const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises");
  const { join, resolve } = await import("node:path");
  const { pathToFileURL } = await import("node:url");
  const { createHmac } = await import("node:crypto");
  const dir = await mkdtemp(resolve(".test-reviews-"));
  const file = join(dir, "endpoint.mjs");
  const env = { ...process.env },
    fetchBefore = globalThis.fetch;
  t.after(async () => {
    globalThis.fetch = fetchBefore;
    for (const k of Object.keys(process.env))
      if (!(k in env)) delete process.env[k];
    Object.assign(process.env, env);
    await rm(dir, { recursive: true, force: true });
  });
  const key = "isolated-order-bridge-for-testing-only-123";
  Object.assign(process.env, {
    AUTH_SECRET: key,
    TM_PERSISTENT_DATA_DIR: dir,
    TM_PERSISTENCE_SECRET: key,
    TM_REVIEW_BRIDGE_KEY: key,
    TM_REVIEW_ADMIN_KEY: key+"-admin",
    TM_REVIEW_BRIDGE_ENABLED: "0",
    WOO_URL: "https://woo.example.invalid",
    WOO_CONSUMER_KEY: "ck_test",
    WOO_CONSUMER_SECRET: "cs_test",
  });
  await mkdir(join(dir, "product-cache"));
  await writeFile(
    join(dir, "product-cache", "products.json"),
    JSON.stringify({
      ok: true,
      version: 4,
      total: 2,
      generated_at: new Date().toISOString(),
      products: [
        {
          name: "TN-TEST",
          id: 3,
          price: 20,
          slug: "tn-test",
          image: "https://www.tonerymaxim.sk/test.jpg",
        },
        { id: 4, name: "TN-TEST 2", price: 20, slug: "tn-test-2", image: "https://www.tonerymaxim.sk/test.jpg" },
      ],
    }),
  );
  await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "ts",
      contents:
        'export {POST} from "./src/pages/api/review-bridge.ts"; export {POST as adminPOST} from "./src/pages/api/review-admin.ts"; export * from "./src/lib/review-invitations.ts"; export {creditReviewReward} from "./src/lib/loyalty.ts"; export {published} from "./src/lib/product-reviews.ts";',
    },
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    outfile: file,
    packages: "external",
    define: { "import.meta.env": "{}" },
    logLevel: "silent",
  });
  const bridge = await import(pathToFileURL(file).href);
  const choice = { at: new Date(now).toISOString(), declined: false };
  const email = order.billing!.email!;
  const row: Purchase = {
    ...order,
    status: "wc-tm-shipped",
    customer_id: 17,
    line_items: [...order.line_items!, {product_id: 4,quantity:1,total:"20"}],
    refunds: [],
    meta_data: [...order.meta_data!, ...bridge.reviewMeta(choice, email)],
  };
  const saved: any[] = [];
  let returning = false;
  let customerWrites = 0;
  let unknownCredit: boolean | "partial" = false;
  const customer = { id: 17, email, meta_data: [
    {key:"tm_loyalty_points",value:"100"}, {key:"tm_loyalty_lifetime_points",value:"100"},
    {key:"tm_loyalty_credited_orders",value:JSON.stringify(["80"])},
    {key:"tm_loyalty_history",value:JSON.stringify([])},
  ] };
  const balance=()=>Number(customer.meta_data.find(m=>m.key==="tm_loyalty_points")!.value);

  globalThis.fetch = async (input, init) => {
    const u = new URL(String(input));
    assert.equal(u.hostname, "woo.example.invalid");
    if (u.pathname.endsWith("/orders")) return Response.json([row]);
    if (u.pathname.endsWith("/orders/101")) return Response.json(row);
    if (u.pathname.endsWith("/customers/17")) {
      if(init?.method==="PUT") {
        customerWrites++;
        for(const m of JSON.parse(String(init.body)).meta_data) {
          if(unknownCredit==="partial" && m.key!=="tm_loyalty_points") continue;
          const slot=customer.meta_data.find(e=>e.key===m.key);
          if(slot) slot.value=m.value; else customer.meta_data.push(m);
        }
        if(unknownCredit) throw Error("lost response after write");
      }
      return Response.json(customer);
    }
    if (u.pathname.endsWith("/products/reviews")) {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        assert.equal(body.status, "hold");
        assert.ok(!body.reviewer.includes("@"));
        const record = { ...body, id: 9+saved.length, date_created: new Date().toISOString(), verified:true };
        saved.push(record);
        return Response.json(record);
      }
      if (returning) row.status = "tm-returned";
      return Response.json(u.searchParams.has("product")?saved.filter(r=>r.product_id===Number(u.searchParams.get("product"))):saved);
    }
    if(u.pathname.endsWith("/products/reviews/9")&&init?.method==="PUT") {saved[0].status=JSON.parse(String(init.body)).status;return Response.json(saved[0]);}
    throw Error("Unexpected backend request");
  };
  const reservation = "d".repeat(64);
  async function send(action: string, params = {}, auth = key) {
    const res = await bridge.POST({
      request: new Request("https://example.invalid/api/review-bridge", {
        method: "POST",
        headers: {
          authorization: "Bearer " + auth,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action, id: 101, reservation, ...params }),
      }),
    });
    if (res.status !== 200) return { error: res.status };
    return res.json();
  }
  assert.equal((await send("detail")).error, 404);
  const { generateKeyPairSync, sign } = await import("node:crypto");
  const pair = generateKeyPairSync("ed25519");
  process.env.TM_REVIEWS_SCAN_PUBLIC_KEY = pair.publicKey
    .export({ type: "spki", format: "der" })
    .toString("base64url");
  async function limited(action: string, offset = 0, alter = false) {
    const stamp = String(Date.now() + offset);
    const body = JSON.stringify({ action, since: now, page: 1 });
    const sig = sign(
      null,
      Buffer.from("review-scan-v1|" + stamp + "|" + body),
      pair.privateKey,
    ).toString("base64url");
    return bridge.POST({
      request: new Request("https://example.invalid/api/review-bridge", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-review-time": stamp,
          "x-review-signature": sig,
        },
        body: body + (alter ? " " : ""),
      }),
    });
  }
  const minimal = await limited("scan");
  assert.equal(minimal.status, 200);
  assert.deepEqual(Object.keys((await minimal.json()).rows[0]).sort(), [
    "choiceAt",
    "id",
    "shippedAt",
    "status",
  ]);
  for (const action of ["detail", "save", "reserve", "objection"])
    assert.equal((await limited(action)).status, 404);
  assert.equal((await limited("scan", -120000)).status, 404);
  assert.equal((await limited("scan", 0, true)).status, 404);
  delete process.env.TM_REVIEWS_SCAN_PUBLIC_KEY;
  process.env.TM_REVIEW_BRIDGE_ENABLED = "1";
  assert.equal((await send("detail", {}, "wrong")).error, 404);
  const scan = await send("scan", { since: now, page: 1 });
  assert.equal(scan.rows[0].status, "shipped");
  assert.doesNotMatch(JSON.stringify(scan), /buyer@|billing/);
  assert.equal(
    bridge.orderState({ ...row, billing: { email: "changed@example.invalid" } })
      .status,
    "stop",
  );
  assert.equal(bridge.orderState({ ...row, refunds: [{}] }).status, "stop");
  assert.equal(
    bridge.orderState({ ...row, meta_data: order.meta_data }).status,
    "stop",
  );
  for (const status of [
    "tm-returned",
    "wc-tm-returned",
    "Vrátené",
    "cancelled",
    "failed",
    "refunded",
  ])
    assert.equal(bridge.orderState({ ...row, status }).status, "stop");
  row.customer_id = 0;
  assert.equal((await send("detail")).rewardEligible,false);
  row.customer_id = 17;
  const info = await send("detail");
  assert.equal(info.products?.[0]?.id, 3, JSON.stringify(info));
  assert.equal(info.rewardEligible,true);
  const answer = { stars: 1, text: "", buyer: info.buyer, product: 3 };
  assert.equal((await send("save", answer)).status, "stop");
  assert.equal((await send("reserve")).reserved, true);
  assert.equal(
    (await send("detail", { reservation: "a".repeat(64) })).status,
    "stop",
  );
  assert.equal((await send("reserve")).status, "stop");
  assert.equal((await send("save", { ...answer, product: 5 })).status, "stop");
  assert.equal(
    (await send("save", { ...answer, buyer: "other" })).status,
    "stop",
  );
  returning = true;
  assert.equal((await send("save", answer)).saved, false);
  assert.equal(saved.length, 0);
  assert.equal((await send("detail")).status, "stop");
  returning = false;
  row.status = "tm-shipped";
  assert.deepEqual(await send("save", answer), {saved:true,reward:"credited"});
  assert.equal(balance(),150);
  assert.equal(customerWrites,1);
  assert.equal((await send("save", answer)).saved, false);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].rating, 1);
  assert.match(saved[0].review,/odmeny za spätnú väzbu/);
  assert.deepEqual(await send("save", {...answer, product:4, stars:5, text:"Spokojný"}),{saved:true,reward:"credited"});
  assert.equal(balance(),150);
  assert.equal(customerWrites,1);
  assert.equal(saved.length,2);
  assert.match(saved[1].review,/odmeny za spätnú väzbu/);
  saved[0].status="approved";
  assert.match((await bridge.published(3,1))[0].text,/odmeny za spätnú väzbu/);
  assert.equal((await send("detail")).status, "stop");
  assert.equal(await bridge.creditReviewReward(17,101,email),"credited");
  assert.equal(await bridge.creditReviewReward(17,104,"wrong@example.invalid"),"pending");
  assert.equal(balance(),150);
  // Simulate an ambiguous Woo response after committing all four metadata fields.
  unknownCredit=true;
  assert.equal(await bridge.creditReviewReward(17,102,email),"pending");
  assert.equal(balance(),200);
  assert.equal(customerWrites,2);
  unknownCredit=false;
  assert.equal(await bridge.creditReviewReward(17,102,email),"credited");
  assert.equal(balance(),200);
  assert.equal(customerWrites,2);
  // Repeated same-order attempts (concurrent as well as serialized) never add twice.
  assert.deepEqual(await Promise.all([bridge.creditReviewReward(17,103,email),bridge.creditReviewReward(17,103,email)]),["credited","credited"]);
  assert.equal(balance(),250);
  assert.equal(customerWrites,3);
  // An incomplete backend update cannot trigger a blind second increment.
  unknownCredit="partial";
  assert.equal(await bridge.creditReviewReward(17,105,email),"pending");
  unknownCredit=false;
  assert.equal(balance(),300);
  assert.equal(customerWrites,4);
  assert.equal(await bridge.creditReviewReward(17,105,email),"pending");
  assert.equal(balance(),300);
  assert.equal(customerWrites,4);
  // A return or deletion does not invalidate the original opt-out capability.
  row.status="tm-returned";
  assert.equal((await send("objection",{buyer:"a".repeat(64)})).error,403);
  assert.deepEqual(await send("objection",{buyer:info.buyer}),{blocked:true});
  assert.deepEqual(await send("objection",{buyer:info.buyer}),{blocked:true});
  assert.equal(await bridge.reviewBlocked(email),true);

  const legacy = createHmac("sha256", key)
    .update("tm-product-review-recipient-v1|" + email)
    .digest("hex");
  const folder = join(dir, "review-preferences", "products", "blocked");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, legacy + ".json"), "{}");
  assert.ok(await bridge.reviewBlocked(email));
  const admin=async(action:string,params={},auth=key+"-admin")=>bridge.adminPOST({request:new Request("https://example.invalid/api/review-admin",{method:"POST",headers:{authorization:"Bearer "+auth,"content-type":"application/json"},body:JSON.stringify({action,...params})})});
  assert.equal((await admin("list",{page:1},key)).status,404);
  assert.equal((await admin("reserve")).status,400);
  assert.equal((await admin("lookup",{email:"manual@example.invalid"})).status,200);
  assert.equal((await (await admin("block",{email:"manual@example.invalid"})).json()).blocked,true);
  const manual=await (await admin("lookup",{email:"MANUAL@example.invalid"})).json();assert.ok(manual.blocked);assert.equal(manual.sources[0].source,"Ručná námietka");assert.ok(manual.sources[0].at>0);
  const list=await (await admin("list",{page:1})).json();assert.equal(list.rows.length,2);assert.equal(JSON.stringify(list).includes(email),false);
  assert.equal((await admin("moderate",{id:9,decision:"trash"})).status,400);assert.equal((await (await admin("moderate",{id:9,decision:"hold"})).json()).ok,true);assert.equal(saved[0].status,"hold");assert.equal(customerWrites,4);
  const declined={...row,meta_data:[...bridge.reviewMeta({at:new Date(now).toISOString(),declined:true},email)]};assert.equal(bridge.recordedDecline(declined,email),true);assert.equal(bridge.recordedDecline(declined,"other@example.invalid"),false);
  await bridge.rememberReviewObjection("new@example.invalid");
  assert.ok(await bridge.reviewBlocked("NEW@example.invalid"));
});


