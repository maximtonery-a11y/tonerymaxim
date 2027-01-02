import type { APIRoute } from "astro";
import { createPublicKey, verify, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { creditReviewReward } from "../../lib/loyalty";
import { wooRequest, type WooCustomer } from "../../lib/woo-client";
import { readSignedJson, writeSignedJson } from "../../lib/secure-persistence";
import { hasMarketingObjection } from "../../lib/newsletter";
import {
  address,
  feedback,
  qualifies,
  validId,
  type Purchase,
} from "../../lib/review-policy";
import {
  keys,
  exists,
  orderState,
  reviewBlocked,
  reviewBuyer,
  rememberReviewBuyerObjection,
  recordedDecline,
} from "../../lib/review-invitations";
import {
  claim,
  fingerprint,
  orderFields,
  orderMeta,
  ownReview,
  reviewDir,
  reviewProduct,
  storeReview,
} from "../../lib/product-reviews";
export const prerender = false;

const fields = { include_meta: orderMeta + "," + keys, _fields: orderFields };
const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "cache-control": "private,no-store" },
  });
const stop = (id: number) => reply({ id, status: "stop" });
const fresh = (id: number) =>
  wooRequest<Purchase>("/orders/" + id, { query: fields, cache: "no-store" });
const active = (row: Purchase) =>
  ["shipped", "completed"].includes(orderState(row).status);
async function rewardCustomer(row: Purchase) {
  if (!validId(row.customer_id)) return 0;
  const customer = await wooRequest<WooCustomer>("/customers/" + row.customer_id, { cache: "no-store" });
  return customer?.id === row.customer_id && customer.email?.trim().toLowerCase() === address(row) ? row.customer_id : 0;
}
const blocked = async (email: string) => {
  if(await reviewBlocked(email)||await hasMarketingObjection(email))return true;
  // Fail closed on incomplete or failed historical search; never on the purchase path.
  for(let page=1;page<=20;page++){
    const rows=await wooRequest<Purchase[]>("/orders",{cache:"no-store",query:{status:"any",search:email,page,per_page:100,_fields:"billing,meta_data",include_meta:keys}});
    if(!Array.isArray(rows))throw Error("Unverified objection history");
    if(rows.some(row=>recordedDecline(row,email)))return true;
    if(rows.length<100)return false;
  }return true;
};

// Separate preview identity. Only the redacted status scan accepts this key.
// The preview has no permission to look up buyers, reserve mail or post reviews.
function scanAllowed(request: Request, raw: string) {
  const pin = process.env.TM_REVIEWS_SCAN_PUBLIC_KEY || "";
  const stamp = request.headers.get("x-review-time") || "";
  const signature = request.headers.get("x-review-signature") || "";
  if (
    !/^[A-Za-z0-9_-]{59}$/.test(pin) ||
    !/^\d{13}$/.test(stamp) ||
    Math.abs(Date.now() - Number(stamp)) > 90000 ||
    !/^[A-Za-z0-9_-]{86}$/.test(signature)
  )
    return false;
  try {
    const key = createPublicKey({
      key: Buffer.from(pin, "base64url"),
      format: "der",
      type: "spki",
    });
    return (
      key.asymmetricKeyType === "ed25519" &&
      verify(
        null,
        Buffer.from("review-scan-v1|" + stamp + "|" + raw),
        key,
        Buffer.from(signature, "base64url"),
      )
    );
  } catch {
    return false;
  }
}
export const POST: APIRoute = async ({ request }) => {
  const secret = process.env.TM_REVIEW_BRIDGE_KEY || "";
  const auth = Buffer.from(request.headers.get("authorization") || "");
  const expected = Buffer.from("Bearer " + secret);
  const full =
    process.env.TM_REVIEW_BRIDGE_ENABLED === "1" &&
    secret.length >= 32 &&
    auth.length === expected.length &&
    timingSafeEqual(auth, expected);
  if (!full && !request.headers.has("x-review-signature"))
    return reply({}, 404);
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    Number(request.headers.get("content-length")) > 16384
  )
    return reply({}, 400);
  try {
    const raw = await request.text();
    if (raw.length > 16384 || (!full && !scanAllowed(request, raw)))
      return reply({}, 404);
    const b = JSON.parse(raw);
    if (!full && b?.action !== "scan") return reply({}, 404);
    if (b.action === "scan") {
      if (!validId(b.since) || !validId(b.page) || b.page > 100)
        return reply({}, 400);
      const rows = await wooRequest<Purchase[]>("/orders", {
        cache: "no-store",
        query: {
          ...fields,
          _fields: "id,status,billing,meta_data,refunds",
          status: "any",
          modified_after: new Date(b.since).toISOString(),
          dates_are_gmt: true,
          orderby: "modified",
          order: "asc",
          page: b.page,
          per_page: 100,
        },
      });
      if (!Array.isArray(rows)) throw Error();
      // Never include names, order lines, payment or contact data in a scan.
      return reply({
        rows: rows
          .filter((o) => o.meta_data?.some((m) => m.key === "tm_reviews_v2_at"))
          .map(orderState),
        more: rows.length === 100,
      });
    }
    const id = b.id;
    if (
      !validId(id) ||
      !["detail", "reserve", "save", "objection"].includes(b.action) ||
      !/^[a-f0-9]{64}$/.test(b.reservation)
    )
      return reply({}, 400);
    const lock = "sent-" + fingerprint(String(id));
    const path = join(reviewDir, lock + ".json");
    type Reservation = { reservation?: string; buyer?: string; rewardCustomer?: number };
    const record = async () => readSignedJson<Reservation>(path);
    // Opt-out is allowed from a valid reservation even after expiry, return,
    // or deletion of the order. The stored buyer cannot be substituted.
    if (b.action === "objection") {
      const previous = await record();
      if (!previous || previous.reservation !== b.reservation || !/^[a-f0-9]{64}$/.test(b.buyer)) return reply({}, 403);
      const buyer = previous.buyer || reviewBuyer(address(await fresh(id)));
      if (buyer !== b.buyer) return reply({}, 403);
      return reply({ blocked: await rememberReviewBuyerObjection(buyer) });
    }
    const row = await fresh(id);
    if (row.id !== id || !active(row)) return stop(id);
    const email = address(row);
    if (await blocked(email)) return stop(id);
    const marker = async () => !(await exists(path)) ? "none"
      : (await record())?.reservation === b.reservation ? "ours" : "old";
    const seen = await marker();
    if (seen === "old") return stop(id);
    const reserved = seen === "ours" ? await record() : null;
    const buyer = reviewBuyer(email);
    if (reserved?.buyer && reserved.buyer !== buyer) return stop(id);
    if (b.action === "save") {
      const input = feedback(b.stars, b.text);
      if (
        seen !== "ours" ||
        !input ||
        !validId(b.product) ||
        !qualifies(row, b.product) ||
        !(await reviewProduct(b.product))
      )
        return stop(id);
      if (b.buyer !== buyer) return stop(id);
      // Lock and recheck at insertion as well as when opening a form.
      const offered = validId(reserved?.rewardCustomer);
      const saved = await storeReview(b.product, row, input, true, async () => {
        const last = await fresh(id);
        return (
          last.id === id &&
          address(last) === email &&
          active(last) &&
          qualifies(last, b.product) &&
          !(await blocked(email))
        );
      }, offered);
      // Never credit a rejected, duplicate or unconfirmed review. For a changed
      // account hold the promised reward for reconciliation rather than awarding
      // a different account. Point problems must not trigger a repeat review.
      let reward: "none" | "credited" | "pending" = "none";
      if (saved && offered) {
        reward = "pending";
        try {
          if (row.customer_id === reserved!.rewardCustomer)
            reward = await creditReviewReward(reserved!.rewardCustomer!, id, email);
        } catch { console.warn("Review reward requires reconciliation"); }
      }
      return reply({ saved, reward });
    }
    const products = [];
    const ids = new Set(row.line_items?.map((l) => l.product_id));
    for (const product of ids) {
      if (!qualifies(row, product)) continue;
      const item = await reviewProduct(product);
      if (!item || (await ownReview(product, email))) continue;
      products.push({ id: item.id, name: item.name, image: item.image });
    }
    if (!products.length) return stop(id);
    const rewardId = reserved ? Number(reserved.rewardCustomer || 0) : await rewardCustomer(row);
    if (b.action === "reserve") {
      const unlock = await claim("busy-" + lock, 15 * 60000);
      if (!unlock) return reply({}, 503);
      try {
        if ((await marker()) !== "none") return stop(id);
        // Compatible tombstone protects against rolling back to the former sender.
        await writeSignedJson(path, {
          reservation: b.reservation,
          reservedAt: Date.now(),
          buyer,
          rewardCustomer: rewardId,
        });
      } finally {
        await unlock();
      }
    }
    const last = await fresh(id);
    if (
      last.id !== id ||
      !active(last) ||
      address(last) !== email ||
      (await blocked(email)) ||
      products.some((p) => !qualifies(last, p.id))
    )
      return stop(id);
    return reply({
      ...orderState(last),
      buyer,
      rewardEligible: rewardId > 0,
      email,
      products,
      reserved: b.action === "reserve" || seen === "ours",
    });
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
};


