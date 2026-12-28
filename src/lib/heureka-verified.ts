import type { CheckoutOrderSource } from "./checkout-order";
import { heurekaPermission } from "./heureka-preference.ts";
import { heurekaOptOutReady, heurekaSuppressed } from "./heureka-suppression.ts";

function env(name: string) {
  return String(process.env[name] || import.meta.env?.[name] || "").trim();
}

/** Feed ITEM_ID is the actual WooCommerce product ID, not a cart key or SKU. */
export function heurekaPurchasedItemIds(orderLines: readonly { product_id?: unknown }[] = []) {
  const ids = orderLines.flatMap((line) => {
    const raw = line?.product_id;
    const value = typeof raw === "number" ? raw
      : typeof raw === "string" && /^[1-9]\d{0,15}$/.test(raw) ? Number(raw) : 0;
    return Number.isSafeInteger(value) && value > 0 ? [String(value)] : [];
  });
  return [...new Set(ids)];
}

function positiveOrderId(value: unknown) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits && Number(digits) > 0 ? String(Number(digits)) : "";
}

export async function sendHeurekaVerifiedOrder(source: CheckoutOrderSource, wooOrderId?: number, orderLines: readonly { product_id?: unknown }[] = []) {
  if (!heurekaPermission(source, await heurekaOptOutReady())) return { sent: false, reason: "not-authorized" } as const;
  if (env("HEUREKA_VERIFIED_ENABLED") === "0") return { sent: false, reason: "disabled" } as const;

  const secretKey = env("HEUREKA_SECRET_KEY");
  if (!secretKey) return { sent: false, reason: "missing-key" } as const;

  const email = String(source.contact?.email || source.billing?.email || "").trim().toLowerCase();
  if (email && await heurekaSuppressed(email)) return { sent: false, reason: "suppressed" } as const;
  const orderId = positiveOrderId(source.orderNumber) || positiveOrderId(wooOrderId);
  const ids = heurekaPurchasedItemIds(orderLines);
  if (!email || !orderId) return { sent: false, reason: "missing-data" } as const;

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
      headers: { Accept: "text/plain", "User-Agent": "ToneryMaxim.sk Heureka Verified/1.0" },
      signal: controller.signal,
    });
    const body = (await response.text()).trim().slice(0, 120);
    if (!response.ok || !/\bok\b/i.test(body)) {
      throw new Error(`Heureka odpovedala stavom ${response.status}.`);
    }
    return { sent: true, sentAt: new Date().toISOString() } as const;
  } finally {
    clearTimeout(timeout);
  }
}
