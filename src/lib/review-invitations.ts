import { join } from "node:path";
import { readSignedJson, writeSignedJson } from "./secure-persistence";
import { wooRequest } from "./woo-client";
import {
  address,
  day,
  inviteDue,
  qualifies,
  type Purchase,
} from "./review-policy.ts";
import {
  claim,
  fingerprint,
  orderFields,
  orderMeta,
  ownReview,
  purchaseById,
  reviewDir,
  reviewMail,
  reviewProduct,
} from "./product-reviews";

async function invite(row: Purchase, start: number, now: number) {
  if (
    !inviteDue(row, start, now) ||
    !row.line_items?.some((l) => qualifies(row, l.product_id))
  )
    return;
  const marker = "sent-" + fingerprint(String(row.id));
  const unlock = await claim("busy-" + marker, 15 * 60_000);
  if (!unlock) return;
  try {
    const path = join(reviewDir, marker + ".json");
    if (await readSignedJson(path)) return;
    const order = await purchaseById(row.id);
    if (
      !inviteDue(order, start, now) ||
      order.id !== row.id ||
      address(order) !== address(row)
    )
      return;
    const products = [];
    for (const id of new Set(order.line_items?.map((l) => l.product_id))) {
      if (!qualifies(order, id)) continue;
      const item = await reviewProduct(id);
      if (item && !(await ownReview(id, address(order)))) products.push(item);
    }
    if (!products.length) return;
    // Reserve durably before SMTP. Never retry ambiguous delivery on restart.
    await writeSignedJson(path, { reservedAt: now });
    await reviewMail(order, products, true);
  } finally {
    await unlock();
  }
}
export async function scanInvitations(now = Date.now()) {
  const file = join(reviewDir, "start.json");
  const started = await readSignedJson<{ time: number }>(file);
  if (!started) {
    await writeSignedJson(file, { time: now });
    return;
  }
  if (now - started.time < 10 * day) return;
  const after = new Date(now - 12 * day).toISOString();
  for (let page = 1; page <= 100; page++) {
    const orders = await wooRequest<Purchase[]>("/orders", {
      query: {
        status: "completed",
        modified_after: after,
        dates_are_gmt: true,
        orderby: "modified",
        order: "desc",
        per_page: 100,
        page,
        _fields: orderFields,
        include_meta: orderMeta,
      },
    });
    for (const row of orders) {
      try {
        await invite(row, started.time, now);
      } catch {
        console.error("[TM reviews] Pozvánku sa nepodarilo spracovať.");
      }
    }
    if (orders.length < 100) break;
  }
}
let running = false;
export function startReviewInvitations() {
  if (
    running ||
    !import.meta.env.PROD ||
    process.env.TM_DISABLE_BACKGROUND_WORKERS === "1" ||
    process.env.TM_REVIEW_INVITATIONS === "0"
  )
    return;
  running = true;
  const run = async () => {
    try {
      await scanInvitations();
    } catch {
      console.error("[TM reviews] Kontrola pozvánok zlyhala.");
    }
    setTimeout(run, 3600000).unref();
  };
  setTimeout(run, 60000).unref();
}
