import { consentMetaKeys, hasProductReviewConsent, unsubscribeToken } from "./product-review-consent.ts";
import { productReviewSuppressed } from "./product-review-suppression.ts";
import { persistenceSecret } from "./secure-persistence.ts";
import { createHmac } from "node:crypto";
import { rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { wooRequest } from "./woo-client";
import { authSecret } from "./runtime-secret";
import { ensurePrivateDir, TM_DATA_ROOT } from "./secure-persistence";
import { getProductFromCache } from "./tm-products-cache";
import { sendMail } from "./mail";
import {
  address,
  allowed,
  day,
  dispatchMetaKeys,
  reviewStatuses,
  qualifies,
  ticket,
  ticketOrder,
  validId,
  type Purchase,
} from "./review-policy.ts";

export const reviewDir = join(TM_DATA_ROOT, "product-reviews");
export const orderFields =
  "id,customer_id,status,billing,meta_data,line_items,refunds,date_completed_gmt,date_modified_gmt";
export const orderMeta =
  ["source,sales_channel,tm_source,_tm_source,created_via", ...consentMetaKeys, ...dispatchMetaKeys].join(",");
type Review = {
  id: number;
  product_id: number;
  reviewer_email: string;
  rating: number;
  review: string;
  verified: boolean;
  status: string;
  date_created: string;
};
export function fingerprint(value: string) {
  return createHmac("sha256", authSecret())
    .update("review-lock|" + value)
    .digest("hex");
}
export async function claim(key: string, ttl: number) {
  await ensurePrivateDir(reviewDir);
  const path = join(reviewDir, key);
  const old = await stat(path).catch(() => null);
  if (old && Date.now() - old.mtimeMs > ttl) await rm(path, { force: true });
  try {
    await writeFile(path, "1", { flag: "wx", mode: 0o600 });
  } catch (e: any) {
    if (e.code === "EEXIST") return null;
    throw e;
  }
  return () => rm(path, { force: true });
}

export async function reviewProduct(id: number) {
  const { product } = await getProductFromCache({ id });
  return product &&
    Number(product.id) === id &&
    Number(product.price) > 0 &&
    product.slug &&
    !/kalendár/i.test(product.name)
    ? { id, name: product.name, slug: product.slug }
    : null;
}
export async function purchaseById(id: number) {
  return wooRequest<Purchase>("/orders/" + id, {
    query: { _fields: orderFields, include_meta: orderMeta },
  });
}
export async function purchaseFor(
  product: number,
  buyer: { id?: number; email: string },
  token = "",
) {
  if (token) {
    const id = ticketOrder(token, product, Date.now());
    if (!id) return null;
    const order = await purchaseById(id);
    return allowed(order, product, authSecret(), token, Date.now())
      ? order
      : null;
  }
  if (!buyer.email) return null;
  for (const status of reviewStatuses) {
    const orders = await wooRequest<Purchase[]>("/orders", {
      query: {
        status,
        product,
        per_page: 100,
        _fields: orderFields,
        include_meta: orderMeta,
        ...(buyer.id ? { customer: buyer.id } : { search: buyer.email }),
      },
    });
    const eligible = orders.find(
      (o) =>
        qualifies(o, product) &&
        address(o) === buyer.email.toLowerCase() &&
        (!buyer.id || o.customer_id === buyer.id),
    );
    if (eligible) return eligible;
  }
  return null;
}
function reviewText(review: Review) {
  return review.review
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .trim()
    .replace(/^Hodnotenie bez komentára$/, "");
}
export async function ownReview(product: number, email: string) {
  const items = await wooRequest<Review[]>("/products/reviews", {
    query: {
      context: "edit",
      product,
      reviewer_email: email,
      status: "all",
      per_page: 100,
    },
  });
  if (
    !Array.isArray(items) ||
    items.some(
      (r) =>
        r.product_id !== product || r.reviewer_email?.toLowerCase() !== email,
    )
  )
    throw Error("Neplatná odpoveď recenzií");
  return items.find(
    (r) =>
      validId(r.id) && ["approved", "hold", "unapproved"].includes(r.status),
  );
}
export function personal(review?: Review) {
  return review
    ? {
        rating: review.rating,
        text: reviewText(review),
        pending: review.status !== "approved",
      }
    : null;
}
export async function published(product: number, page: number) {
  const items = await wooRequest<Review[]>("/products/reviews", {
    query: {
      product,
      per_page: 10,
      page,
      status: "approved",
      orderby: "date",
      order: "desc",
    },
  });
  return items
    .filter(
      (r) =>
        r.product_id === product &&
        r.status === "approved" &&
        r.rating >= 1 &&
        r.rating <= 5,
    )
    .map((r) => ({
      rating: r.rating,
      text: reviewText(r),
      verified: r.verified === true,
      date: r.date_created.slice(0, 10),
    }));
}
export async function storeReview(
  product: number,
  order: Purchase,
  input: { rating: number; review: string },
) {
  const email = address(order);
  const release = await claim(
    "save-" + fingerprint(product + "|" + email),
    120000,
  );
  if (!release) return false;
  try {
    const existing = await ownReview(product, email);
    const target = existing
      ? "/products/reviews/" + existing.id
      : "/products/reviews";
    const saved = await wooRequest<Review>(target, {
      method: existing ? "PUT" : "POST",
      body: {
        ...(!existing
          ? {
              product_id: product,
              reviewer:
                "Zákazník " + fingerprint(product + "|" + email).slice(0, 10),
              reviewer_email: email,
            }
          : {}),
        ...input,
        status: "hold",
      },
    });
    if (
      !validId(saved.id) ||
      saved.product_id !== product ||
      !["hold", "unapproved"].includes(saved.status)
    )
      throw Error("Stav moderovania sa nepotvrdil");
    return true;
  } finally {
    await release();
  }
}
export async function reviewMail(
  order: Purchase,
  products: Array<{ id: number; name: string; slug: string }>,
  invite: boolean,
) {
  if (invite && (
    !hasProductReviewConsent(order, persistenceSecret()) ||
    await productReviewSuppressed(address(order)) ||
    !products.every(p => qualifies(order, p.id))
  )) return false;
  const unsubscribe = invite
    ? "https://www.tonerymaxim.sk/api/product-review-unsubscribe?token=" + unsubscribeToken(address(order), persistenceSecret())
    : "";
  const expires = Date.now() + (invite ? 30 * day : 30 * 60_000);
  const lines = products.map(
    (p) =>
      p.name +
      "\nhttps://www.tonerymaxim.sk/produkt/" +
      encodeURIComponent(p.slug) +
      "#hodnotit=" +
      ticket(order, p.id, authSecret(), expires),
  );
  const delivery = await sendMail({
    to: address(order),
    subject: invite
      ? "Ako hodnotíte zakúpené produkty? | ToneryMAXIM"
      : "Overenie nákupu pre hodnotenie produktu",
    text: [
      "Dobrý deň,",
      invite
        ? "ďakujeme za nákup. Vaša skúsenosť s produktom môže pomôcť ďalším zákazníkom. Ak ste tovar už prevzali a vyskúšali, stačí vybrať počet hviezdičiek. Ak ešte nie, počkajte s hodnotením."
        : "na pridanie alebo úpravu hodnotenia otvorte osobný odkaz nižšie.",
      ...lines,
      "Odkaz nikomu neposielajte. Platí " +
        (invite
          ? "30 dní."
          : "30 minút. Ak ste oň nepožiadali, správu ignorujte."),
      ...(invite ? ["Ak už nechcete dostávať pozvánky na hodnotenie produktov, odhláste sa tu: " + unsubscribe, "Prípadne nám napíšte na info@tonerymaxim.sk."] : []),
      "ToneryMAXIM",
    ].join("\n\n"),
  });
  return Array.isArray(delivery.accepted) && delivery.accepted.some((email: unknown) => String(email).toLowerCase() === address(order));
}
