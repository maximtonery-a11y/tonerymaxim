import { createHmac, timingSafeEqual } from "node:crypto";
import { address, day, validEmail, type Purchase } from "./review-policy.ts";

export const PRODUCT_REVIEW_CONSENT_VERSION = "product-review-optin-v1";
export type ProductReviewConsent = { version: string; granted: true; recordedAt: string; recipient: string };

export function recipientHash(email: string, secret: string) {
  return createHmac("sha256", secret).update("tm-product-review-recipient-v1|" + email.trim().toLowerCase()).digest("hex");
}

export function parseProductReviewConsent(raw: unknown, email: string, secret: string, now = Date.now()): ProductReviewConsent | undefined {
  const value = raw as { version?: unknown; granted?: unknown } | null;
  if (!value || value.version !== PRODUCT_REVIEW_CONSENT_VERSION || value.granted !== true || !validEmail(email)) return undefined;
  return { version: PRODUCT_REVIEW_CONSENT_VERSION, granted: true, recordedAt: new Date(now).toISOString(), recipient: recipientHash(email, secret) };
}

export const consentMetaKeys = ["tm_product_review_consent_version", "tm_product_review_consent", "tm_product_review_consent_at", "tm_product_review_recipient"];
export function productReviewConsentMeta(consent?: ProductReviewConsent) {
  return consent ? [
    { key: consentMetaKeys[0], value: consent.version },
    { key: consentMetaKeys[1], value: "1" },
    { key: consentMetaKeys[2], value: consent.recordedAt },
    { key: consentMetaKeys[3], value: consent.recipient },
  ] : [];
}

export function hasProductReviewConsent(order: Purchase, secret: string, now = Date.now()) {
  const values = consentMetaKeys.map(key => (order.meta_data || []).filter(m => m.key === key));
  if (values.some(v => v.length !== 1)) return false;
  const [version, granted, recorded, recipient] = values.map(v => v[0].value);
  if (version !== PRODUCT_REVIEW_CONSENT_VERSION || granted !== "1" || typeof recorded !== "string") return false;
  const time = Date.parse(recorded);
  const completed = Date.parse((order.date_completed_gmt || "").replace(/Z$/, "") + "Z");
  return validEmail(address(order)) && recipient === recipientHash(address(order), secret) &&
    Number.isFinite(time) && time <= completed && completed <= now && now - time <= 365 * day;
}

function signature(hash: string, secret: string) {
  return createHmac("sha256", secret).update("tm-product-review-unsubscribe-v1|" + hash).digest("hex");
}
export function unsubscribeToken(email: string, secret: string) {
  const hash = recipientHash(email, secret);
  return hash + "." + signature(hash, secret);
}
export function unsubscribeRecipient(token: string, secret: string) {
  if (!/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(token)) return null;
  const [hash, mac] = token.split(".");
  return timingSafeEqual(Buffer.from(mac, "hex"), Buffer.from(signature(hash, secret), "hex")) ? hash : null;
}
