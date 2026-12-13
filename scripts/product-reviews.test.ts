import test from "node:test";
import assert from "node:assert/strict";
import {
  allowed,
  day,
  feedback,
  inviteDue,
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
test("reviews require a completed storefront order for this paid product", () => {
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
test("invitation window starts after ten days with no retroactive mailing", () => {
  assert.ok(inviteDue(order, now - 11 * day, now));
  assert.ok(!inviteDue(order, now - 11 * day, now - 1));
  assert.ok(!inviteDue(order, now - 9 * day, now));
  assert.ok(!inviteDue(order, now - 11 * day, now + 2 * day));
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
  for (const model of ["Xerox C315", "Xerox C310", "Xerox Phaser 6500DN", "Xerox WorkCentre 6505N"])
    assert.equal(printerGuide(model)?.direct, true);
  assert.match(printerGuide("Xerox Phaser 3020BI")!.steps, /WPS/);
  assert.equal(printerGuide("Xerox WorkCentre 3025Ni")?.direct, false);
  assert.equal(printerGuide("Xerox C3100"), null);
  const printers = ["Xerox C310","Xerox C315","Xerox Phaser 3020"];
  assert.equal(printerGuides({name:"HP C310",printers}).length, 0);
  assert.equal(printerGuides({name:"Xerox 006R04364 WEU",printers}).length, 2);
});
