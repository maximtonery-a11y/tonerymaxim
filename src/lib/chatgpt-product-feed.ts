import { feedVariantColor } from "./feed-product-fields.ts";
import { createHash } from "node:crypto";
import { getProductsCache, stripHtml, type TmProduct } from "./tm-products-cache.ts";
import { productOemIdentityValue } from "./catalog-query.ts";
import { verifiedFeedBrand } from "./product-publication-policy.ts";
import { isAvailableNow } from "./product-availability.ts";

const ORIGIN = "https://www.tonerymaxim.sk";
const columns = [
  "item_id", "title", "description", "url", "brand", "seller_name", "image_url",
  "availability", "price", "target_countries", "store_country", "sale_price",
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

function availability(product: TmProduct): string {
  if (isAvailableNow(product)) return "in_stock";
  const status = String(product.stock_status || "").toLowerCase();
  if (status === "onbackorder") return "backorder";
  return ["instock", "outofstock"].includes(status) ? "out_of_stock" : "unknown";
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function chatGptBrand(product: TmProduct): string {
  const knownBrand = verifiedFeedBrand(product);
  if (knownBrand || product.product_type_key !== "compatible") return knownBrand;

  // Some supplier cards identify the cartridge brand in the opening product
  // description. A comparison, an image filename or a printer brand is insufficient.
  const source = String(product.description || product.short_description_html || product.description_html || "");
  if (!/\bORINK\b/i.test(source)) return "";
  const orinkCartridge = /^(?:(?:čierny|žltý|purpurový|azúrový|farebný) )?kompatibilný toner ORINK pre\s+\S/iu;
  return orinkCartridge.test(plainText(source, 250)) ? "ORINK" : "";
}

export function buildChatGptProductFeed(products: TmProduct[]) {
  const rows = [columns.join(",")];
  const ids = new Set<string>();
  for (const product of products) {
    const id = String(product.id ?? "").trim();
    const slug = String(product.slug || "").trim();
    const title = plainText(product.name, 150);
    const brand = chatGptBrand(product);
    const image = imageUrl(product);
    const price = Number(product.price);
    if (!id || ids.has(id) || !slug || !title || !brand || !image || !Number.isFinite(price) || price <= 0) continue;

    const currentPrice = price.toFixed(2);
    if (Number(currentPrice) <= 0) continue;
    const regular = Number(product.regular_price);
    const regularPrice = Number.isFinite(regular) && regular > price ? regular.toFixed(2) : currentPrice;
    const hasSale = Number(regularPrice) > Number(currentPrice);
    const color = feedVariantColor(product);
    const facts = [
      product.sku && `Interný kód obchodu (SKU): ${plainText(product.sku, 120)}.`,
      color && `Variant: ${plainText(color, 100)}.`,
    ].filter(Boolean);
    const oem = plainText(productOemIdentityValue(product), 400);
    if (oem) facts.push(`Označenie kazety alebo dielu: ${oem}.`);
    const models = (Array.isArray(product.compatible_printers) ? product.compatible_printers : []).slice(0, 12).map((model: unknown) => plainText(model, 90)).filter(Boolean);
    if (models.length) facts.push(`Medzi uvedené modely patria: ${models.join(", ")}.`);
    const details = facts.join(" ");
    const summary = plainText(product.description || product.short_description_html || product.description_html || title, 4999 - details.length);
    const description = [summary, details].filter(Boolean).join(" ");

    rows.push([
      id, title, description, `${ORIGIN}/produkt/${encodeURIComponent(slug)}`, brand, "ToneryMAXIM.sk",
      image, availability(product), `${regularPrice} EUR`, '["SK"]', "SK", hasSale ? `${currentPrice} EUR` : "",
    ].map(csvCell).join(","));
    ids.add(id);
  }
  return { body: `${rows.join("\r\n")}\r\n`, count: ids.size };
}

const rendered = new WeakMap<TmProduct[], { body: string; count: number; etag: string }>();

export async function chatGptProductFeedResponse(request: Request): Promise<Response> {
  try {
    const cache = await getProductsCache();
    let feed = rendered.get(cache.products);
    if (!feed) {
      const result = buildChatGptProductFeed(cache.products);
      if (!result.count) throw new Error("No products have complete discovery data");
      feed = { ...result, etag: `"${createHash("sha256").update(result.body).digest("hex")}"` };
      rendered.set(cache.products, feed);
    }
    const headers = {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300",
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
