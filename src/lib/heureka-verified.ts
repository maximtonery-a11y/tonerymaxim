import type { CheckoutOrderSource } from "./checkout-order";

import { createHmac } from "node:crypto";
import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { persistenceSecret, TM_DATA_ROOT } from "./secure-persistence.ts";
import { hasMarketingObjection } from "./newsletter.ts";

// One private, idempotent marker per address. No plain-text contact data,
// no shared read/modify/write race between cash and GoPay orders.
function objectionPath(email: string) {
  const key = createHmac("sha256", persistenceSecret())
    .update("heureka-objection-v1:" + email.trim().toLowerCase()).digest("hex");
  return join(TM_DATA_ROOT, "heureka", "objections", key);
}

export async function rememberHeurekaObjection(email: string) {
  try {
    if (!email?.trim()) return;
    await mkdir(objectionPath(email), { recursive: true, mode: 0o700 });
  } catch {
    // The order itself still carries the refusal. Do not interrupt payment.
    console.error("Heureka objection storage unavailable");
  }
}

async function objected(email: string) {
  try {
    await stat(objectionPath(email));
    return true;
  } catch (error: any) {
    if (error?.code !== "ENOENT") throw error;
  }
  return hasMarketingObjection(email);
}

function env(name: string) {
  return String(process.env[name] || import.meta.env?.[name] || "").trim();
}

function itemId(value: unknown) {
  return String(value ?? "")
    .trim()
    .replace(/[^_\/0-9a-zA-Z-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 36);
}

function positiveOrderId(value: unknown) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits && Number(digits) > 0 ? String(Number(digits)) : "";
}

export async function sendHeurekaVerifiedOrder(source: CheckoutOrderSource, wooOrderId?: number) {
  if (source.heurekaOptOut === true) return { sent: false, reason: "declined" } as const;
  const legacy = source.heurekaOptOut === undefined && source.heurekaConsent === true;
  const current = source.heurekaOptOut === false && !!source.heurekaChoiceAt;
  if (!legacy && !current) return { sent: false, reason: "no-choice" } as const;
  if (env("HEUREKA_VERIFIED_ENABLED") === "0") return { sent: false, reason: "disabled" } as const;

  const secretKey = env("HEUREKA_SECRET_KEY");
  if (!secretKey) return { sent: false, reason: "missing-key" } as const;

  const email = String(source.contact?.email || source.billing?.email || "").trim().toLowerCase();
  const orderId = positiveOrderId(source.orderNumber) || positiveOrderId(wooOrderId);
  const ids = [...new Set(source.cart.map((item) => itemId(item.id || item.productId || item.product_id || item.sku)).filter(Boolean))];
  if (!email || !orderId || ids.length === 0) return { sent: false, reason: "missing-data" } as const;

  // Recheck at dispatch time, after any delay in the order queue.
  try {
    if (await objected(email)) return { sent: false, reason: "prior-objection" } as const;
  } catch {
    return { sent: false, reason: "preferences-unavailable" } as const;
  }

  const url = new URL("https://www.heureka.sk/direct/dotaznik/objednavka.php");
  url.searchParams.set("id", secretKey);
  url.searchParams.set("email", email);
  url.searchParams.set("orderid", orderId);
  ids.forEach((id) => url.searchParams.append("itemId[]", id));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "error",
      headers: { Accept: "text/plain", "User-Agent": "ToneryMaxim.sk Heureka Verified/1.0" },
      signal: controller.signal,
    });
    const body = (await response.text()).trim().slice(0, 120);
    if (!response.ok || !/^(?:ok|2\s+ok\s+0)$/i.test(body)) {
      throw new Error(`Heureka odpovedala stavom ${response.status}.`);
    }
    return { sent: true, sentAt: new Date().toISOString() } as const;
  } finally {
    clearTimeout(timeout);
  }
}
