import { normalizeOrderStatus } from "./order-statuses.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

export type Purchase = {
  id: number;
  customer_id?: number;
  status: string;
  date_completed_gmt?: string;
  billing?: { email?: string };
  meta_data?: Array<{ key: string; value: unknown }>;
  refunds?: unknown[];
  line_items?: Array<{ product_id: number; quantity: number; total: string }>;
};
export const day = 86_400_000;
export const address = (order: Purchase) =>
  String(order.billing?.email || "")
    .trim()
    .toLowerCase();
export const validEmail = (email: string) =>
  email.length <= 180 && /^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(email);
export const validId = (id: unknown): id is number =>
  Number.isSafeInteger(id) && Number(id) > 0;
export const isShipped = (value: unknown) =>
  ["tm-shipped", "shipped", "expedovana", "expedovane"].includes(
    normalizeOrderStatus(value),
  );
export const canReviewStatus = (value: unknown) =>
  isShipped(value) || normalizeOrderStatus(value) === "completed";
export function qualifies(order: Purchase, product: number) {
  return (
    validId(order.id) &&
    validId(product) &&
    canReviewStatus(order.status) &&
    !order.refunds?.length &&
    validEmail(address(order)) &&
    !!order.meta_data?.some(
      (m) =>
        [
          "source",
          "sales_channel",
          "tm_source",
          "_tm_source",
          "created_via",
        ].includes(m.key) &&
        /^tonerymaxim(?:_astro_(?:checkout|gopay))?$/i.test(String(m.value)),
    ) &&
    !!order.line_items?.some(
      (l) => l.product_id === product && l.quantity > 0 && Number(l.total) > 0,
    )
  );
}
export function feedback(stars: unknown, text: unknown) {
  if (
    !Number.isInteger(stars) ||
    Number(stars) < 1 ||
    Number(stars) > 5 ||
    typeof text !== "string" ||
    text.length > 1200 ||
    /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)
  )
    return null;
  return {
    rating: Number(stars),
    review: text.trim() || "Hodnotenie bez komentára",
  };
}
// Each invitation is valid only for the recipient and product on the original order.
export function ticket(
  order: Purchase,
  product: number,
  secret: string,
  expires: number,
) {
  const prefix = [order.id, product, expires].join(".");
  const mac = createHmac("sha256", secret)
    .update("tm-review-v1|" + prefix + "|" + address(order))
    .digest("base64url");
  return prefix + "." + mac;
}
export function ticketOrder(token: string, product: number, now: number) {
  if (!/^\d{1,15}\.\d{1,15}\.\d{13}\.[\w-]{43}$/.test(token)) return 0;
  const [id, p, expires] = token.split(".").map(Number);
  return product === p && expires > now && expires <= now + 31 * day ? id : 0;
}
export function allowed(
  order: Purchase,
  product: number,
  secret: string,
  token: string,
  now: number,
) {
  if (
    !qualifies(order, product) ||
    order.id !== ticketOrder(token, product, now)
  )
    return false;
  const expected = ticket(order, product, secret, Number(token.split(".")[2]));
  return (
    token.length === expected.length &&
    timingSafeEqual(Buffer.from(token), Buffer.from(expected))
  );
}
