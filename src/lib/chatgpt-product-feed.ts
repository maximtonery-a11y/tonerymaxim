import { cleanGtin, cleanMpn } from "./product-identifiers.ts";
import { feedVariantColor } from "./feed-product-fields.ts";
import { createHash } from "node:crypto";
import { getProductsCache, stripHtml, type TmProduct } from "./tm-products-cache.ts";
import { offerSummary } from './catalog-offer-facts.ts';
import { cartridgeIdentifiers, storefrontBrand } from "./product-publication-policy.ts";
import { productDelivery } from "./product-delivery.ts";
import { shippingWindow } from "../scripts/dispatch-message.js";

const ORIGIN = "https://www.tonerymaxim.sk";
const columns = [
  "item_id", "title", "description", "url", "brand", "seller_name", "image_url",
  "availability", "price", "target_countries", "store_country", "sale_price",
  "condition", "seller_url", "accepts_returns", "return_deadline_in_days", "return_policy", "gtin", "mpn",
] as const;

function plainText(value: unknown, limit: number): string {
  return stripHtml(String(value || "")).replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim().slice(0, limit);
}

function imageUrl(product: TmProduct): string {
  const raw = String(product.image || product.images?.[0] || "").trim();
  if (!raw || /placeholder|no-image|image-coming-soon/i.test(raw)) return "";
  try {
    const url = new URL(raw, ORIGIN);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}


function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export function buildChatGptProductFeed(products: TmProduct[], window = shippingWindow()) {
  const rows = [columns.join(",")];
  const ids = new Set<string>();
  for (const product of products) {
    const id = String(product.id ?? "").trim();
    const slug = String(product.slug || "").trim();
    const title = plainText(product.name, 150);
    const brand = storefrontBrand(product);
    const image = imageUrl(product);
    const price = Number(product.price);
    if (!id || ids.has(id) || !slug || !title || !brand || !image || !Number.isFinite(price) || price <= 0) continue;

    const currentPrice = price.toFixed(2);
    if (Number(currentPrice) <= 0) continue;
    const regular = Number(product.regular_price);
    const regularPrice = Number.isFinite(regular) && regular > price ? regular.toFixed(2) : currentPrice;
    const hasSale = Number(regularPrice) > Number(currentPrice);
    const color = feedVariantColor(product);
    const delivery = productDelivery(product, window);
    const availability = delivery.availability;
    const facts = [
      availability === "backorder" && `Na objednávku. ${delivery.deliveryEstimate}.`,
      product.sku && `Interný kód obchodu (SKU): ${plainText(product.sku, 120)}.`,
      product.product_type_key === "renovated" && "Stav: renovovaný produkt.",
      color && `Variant: ${plainText(color, 100)}.`,
    ].filter(Boolean);
    const offer = offerSummary(product);
    const original = product.product_type_key === "original";
    if (offer) {
      if (original) facts.push(offer);
      else facts.unshift(offer);
    }
    if (availability === "in_stock") facts.push(delivery.deliveryEstimate);
    const models = (Array.isArray(product.compatible_printers) ? product.compatible_printers : []).slice(0, 12).map((model: unknown) => plainText(model, 90)).filter(Boolean);
    if (models.length) facts.push(`Medzi uvedené modely patria: ${models.join(", ")}.`);
    const details = facts.join(" ");
    const summary = plainText(product.description || product.short_description_html || product.description_html || title, 4999 - details.length);
    const description = (original ? [summary, details] : [details, summary]).filter(Boolean).join(" ");

    const ownIds = cartridgeIdentifiers(product);
    rows.push([
      id, title, description, `${ORIGIN}/produkt/${encodeURIComponent(slug)}`, brand, "ToneryMAXIM.sk",
      image, availability, `${regularPrice} EUR`, '["SK"]', "SK", hasSale ? `${currentPrice} EUR` : "",
      product.product_type_key === "renovated" ? "refurbished" : "new",
      ORIGIN + "/o-nas", "true", "14", ORIGIN + "/odstupenie-od-zmluvy",
      product.product_type_key === "original" ? cleanGtin(product.gtin || product.global_unique_id) : ownIds.gtin,
      product.product_type_key === "original" ? cleanMpn(product.mpn) : ownIds.mpn,
    ].map(csvCell).join(","));
    ids.add(id);
  }
  return { body: `${rows.join("\r\n")}\r\n`, count: ids.size };
}

const rendered = new WeakMap<TmProduct[], { body: string; count: number; etag: string; stamp: string }>();

export async function chatGptProductFeedResponse(request: Request): Promise<Response> {
  try {
    const cache = await getProductsCache();
    const window = shippingWindow();
    const stamp = cache.generated_at + ":" + window.dispatchDate;
    let feed = rendered.get(cache.products);
    if (!feed || feed.stamp !== stamp) {
      const result = buildChatGptProductFeed(cache.products, window);
      if (!result.count) throw new Error("No products have complete discovery data");
      feed = { ...result, stamp, etag: `"${createHash("sha256").update(result.body).digest("hex")}"` };
      rendered.set(cache.products, feed);
    }
    const headers = {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "public, no-cache, must-revalidate",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
      "X-Product-Feed-Items": String(feed.count),
      "X-Product-Feed-Generated-At": cache.generated_at,
      ETag: feed.etag,
    };
    const acceptedTags = request.headers.get("if-none-match")?.split(",").map((tag) => tag.trim().replace(/^W\//, ""));
    if (acceptedTags?.some((tag) => tag === "*" || tag === feed.etag)) {
      return new Response(null, { status: 304, headers });
    }
    return new Response(feed.body, { headers });
  } catch (error) {
    console.error("[TM ChatGPT product feed]", error instanceof Error ? error.message : String(error));
    return new Response("Produktový feed je dočasne nedostupný.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "900" },
    });
  }
}
