import { stat, writeFile } from "node:fs/promises";
import { persistenceSecret } from "./secure-persistence.ts";
import { hasProductReviewConsent } from "./product-review-consent.ts";
import { productReviewInvitationsReady, productReviewSuppressed } from "./product-review-suppression.ts";
import { join } from "node:path";
import { readSignedJson, writeSignedJson } from "./secure-persistence";
import { wooRequest } from "./woo-client";
import {
  address,
  day,
  inviteDue,
  reviewStatuses,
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

async function exists(path: string) {
  try { await stat(path); return true; } catch (e: any) { if (e?.code === "ENOENT") return false; throw e; }
}

async function invite(row: Purchase, start: number, now: number) {
  if (
    !hasProductReviewConsent(row, persistenceSecret(), now) ||
    !inviteDue(row, start, now) ||
    !row.line_items?.some((l) => qualifies(row, l.product_id))
  )
    return;
  const marker = "sent-" + fingerprint(String(row.id));
  const unlock = await claim("busy-" + marker, 15 * 60_000);
  if (!unlock) return;
  try {
    const path = join(reviewDir, marker + ".json");
    if (await exists(path)) return; // even a corrupt legacy reservation must prevent duplicate mail
    const order = await purchaseById(row.id);
    if (
      !hasProductReviewConsent(order, persistenceSecret(), now) ||
      await productReviewSuppressed(address(order)) ||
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
    if (!products.length || await productReviewSuppressed(address(order))) return;
    // Re-fetch just before the irreversible SMTP step. A return/cancellation/
    // refund since candidate selection must stop the invitation, too.
    const latest = await purchaseById(order.id);
    const checkedAt = Date.now();
    if (latest.id !== order.id || address(latest) !== address(order) ||
        !inviteDue(latest, start, checkedAt) ||
        !hasProductReviewConsent(latest, persistenceSecret(), checkedAt) ||
        !products.every(item => qualifies(latest, item.id)) ||
        await productReviewSuppressed(address(latest))) return;
    // Reserve durably before SMTP. Never retry ambiguous delivery on restart.
    try { await writeFile(path, JSON.stringify({reservedAt: now}), { flag: "wx", mode: 0o600 }); }
    catch (e: any) { if (e?.code === "EEXIST") return; throw e; }
    const accepted = await reviewMail(latest, products, true);
    // Not proof of delivery; only SMTP acceptance. Ambiguous failures never retry.
    if (accepted) await writeSignedJson(path, { reservedAt: now, smtpAcceptedAt: Date.now() });
  } finally {
    await unlock();
  }
}
export async function scanInvitations(now = Date.now()) {
  if (!(await productReviewInvitationsReady())) return;
  const file = join(reviewDir, "consent-start-v1.json");
  const started = await readSignedJson<{ time: number }>(file);
  if (!started) {
    if (await exists(file)) return; // corrupt boundary: fail closed
    await writeSignedJson(file, { time: now });
    return;
  }
  if (!Number.isFinite(started.time) || now - started.time < 10 * day) return;
  for (const status of reviewStatuses) {
    const after = new Date(now - 12 * day).toISOString();
    for (let page = 1; page <= 100; page++) {
      const orders = await wooRequest<Purchase[]>("/orders", {
        query: {
          status,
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
}
let running = false;
export function startReviewInvitations() {
  if (
    running ||
    !import.meta.env.PROD ||
    process.env.TM_DISABLE_BACKGROUND_WORKERS === "1" ||
    process.env.TM_REVIEW_INVITATIONS === "0" ||
    process.env.TM_PRODUCT_REVIEW_INVITATIONS_ENABLED !== "1"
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
