import { STORE_SERVICES as service } from './store-services.ts';
import { displayOemCodes, offerSummary, packContents, catalogPrinterSentence } from './catalog-offer-facts.ts';
import { cleanGtin, cleanMpn } from "./product-identifiers.ts";
import { feedVariantColor, feedSearchCodes } from "./feed-product-fields.ts";
import { createHash } from "node:crypto";
import { getProductsCache, stripHtml, type TmProduct } from "./tm-products-cache.ts";
import { cartridgeIdentifiers, publicationEligibleProduct, resolvedPublicationBrand, storefrontBrand } from "./product-publication-policy.ts";
import { productDelivery } from "./product-delivery.ts";
import { shippingWindow } from "../scripts/dispatch-message.js";
import { chipEvidence, hpPlusRestriction } from "./product-chip.ts";

import { MAXIM_GUARANTEE_CURRENT as maxim } from "./maxim-guarantee-copy.ts";
const ORIGIN = "https://www.tonerymaxim.sk";

function xml(value: unknown): string {
  return String(value ?? "").replace(/[<>&"']/g, (char) => ({
    "<": "&lt;", ">": "&gt;", "&": "&amp;", "\"": "&quot;", "'": "&apos;",
  })[char] || char);
}

function absoluteImage(product: TmProduct): string {
  const raw = String(product.image || (Array.isArray(product.images) ? product.images[0] : "") || "").trim();
  if (!raw) return "";
  try { return new URL(raw, ORIGIN).toString(); } catch { return ""; }
}

function productUrl(product: TmProduct): string {
  const slug = String(product.slug || "").trim();
  return slug ? `${ORIGIN}/produkt/${encodeURIComponent(slug)}` : "";
}


function text(value: unknown, max = 5000): string {
  return stripHtml(value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function printers(product: TmProduct): string[] {
  const values = Array.isArray(product.compatible_printers) ? product.compatible_printers : [];
  return values.map((value: unknown) => text(value, 200)).filter(Boolean);
}

export function buildAiProductFeed(products: TmProduct[], generatedAt: string, window = shippingWindow()): string {
  const items = products.filter(publicationEligibleProduct).map((product) => {
    const id = text(product.id || product.sku || product.slug, 100);
    const name = text(product.name, 300);
    const url = productUrl(product);
    const image = absoluteImage(product);
    const price = Number(product.price || 0);
    const currentPrice = Number.isFinite(price) ? price.toFixed(2) : "0.00";
    const regular = Number(product.regular_price);
    const regularPrice = Number.isFinite(regular) ? regular.toFixed(2) : "";
    const hasSale = Number(currentPrice) > 0 && Number(regularPrice) > Number(currentPrice);
    const rawQuantity = product.stock_quantity;
    const hasQuantity = rawQuantity != null && String(rawQuantity).trim() !== "";
    const stockQuantity = Number(rawQuantity);
    const quantity = hasQuantity && Number.isFinite(stockQuantity) ? Math.max(0, Math.trunc(stockQuantity)) : "";
    const description = [offerSummary(product) || catalogPrinterSentence(product), text(product.description || product.short_description_html || product.description_html || name, 10000)].filter(Boolean).join(" ").slice(0, 10000);
    const compatible = printers(product);
    const color = feedVariantColor(product);
    const delivery = productDelivery(product, window, generatedAt);
    const availability = delivery.availability;
    const chip = chipEvidence(product);
    const contents = packContents(product);
    const printerBrand = resolvedPublicationBrand(product);
    const isAlternative = ["compatible", "renovated"].includes(product.product_type_key);
    // Do not label generic supplies as the printer manufacturer. On an
    // unclassified item, the catalogue's brand can describe compatibility.
    const brand = storefrontBrand(product);
    const oemCodes = text(displayOemCodes(product), 1000);
    const ownIds = cartridgeIdentifiers(product);
    const gtin = product.product_type_key === "original" ? cleanGtin(product.gtin || product.global_unique_id) : ownIds.gtin;
    const mpn = product.product_type_key === "original" ? cleanMpn(product.mpn) : ownIds.mpn;
    const searchCodes = feedSearchCodes(product);
    return [
      "    <item>",
      `      <g:id>${xml(id)}</g:id>`,
      ...(product.sku ? [`      <tm:sku>${xml(text(product.sku, 120))}</tm:sku>`] : []),
      ...(mpn ? [`      <g:mpn>${xml(mpn)}</g:mpn>`] : []),
      ...(gtin ? [`      <g:gtin>${gtin}</g:gtin>`] : []),
      `      <g:title>${xml(name)}</g:title>`,
      `      <g:description>${xml(description)}</g:description>`,
      ...(url ? [`      <g:link>${xml(url)}</g:link>`] : []),
      ...(image ? [`      <g:image_link>${xml(image)}</g:image_link>`] : []),
      `      <g:price>${currentPrice} EUR</g:price>`,
      ...(hasSale ? [
        `      <tm:regular_price>${regularPrice} EUR</tm:regular_price>`,
        `      <tm:sale_price>${currentPrice} EUR</tm:sale_price>`,
      ] : []),
      `      <g:condition>${product.product_type_key === "renovated" ? "refurbished" : "new"}</g:condition>`,
      `      <g:availability>${availability}</g:availability>`,
      ...(delivery.deliveryEstimate ? [`      <tm:delivery_estimate>${xml(delivery.deliveryEstimate)}</tm:delivery_estimate>`] : []),
      ...(delivery.dispatchDate ? [
        `      <tm:estimated_dispatch_date>${delivery.dispatchDate}</tm:estimated_dispatch_date>`,
        ...(delivery.arrivalFrom ? [`      <tm:estimated_delivery_from>${delivery.arrivalFrom}</tm:estimated_delivery_from>`] : []),
        ...(delivery.arrivalTo ? [`      <tm:estimated_delivery_to>${delivery.arrivalTo}</tm:estimated_delivery_to>`] : []),
      ] : []),
      ...(chip.value ? [`      <tm:chip>${xml(chip.value)}</tm:chip>`] : []),
      ...(chip.limitation ? [`      <tm:chip_limitation>${xml(chip.limitation)}</tm:chip_limitation>`] : []),
      ...(hpPlusRestriction(product) ? [`      <tm:compatibility_restriction>${xml(hpPlusRestriction(product))}</tm:compatibility_restriction>`] : []),
      ...(contents ? [`      <tm:pack_contents>${xml(contents)}</tm:pack_contents>`] : []),
      `      <tm:stock_quantity>${quantity}</tm:stock_quantity>`,
      `      <tm:stock_status>${xml(product.stock_status || "")}</tm:stock_status>`,
      `      <tm:product_type>${xml(product.product_type_key || "product")}</tm:product_type>`,
      `      <tm:product_type_label>${xml(product.product_type_label || "")}</tm:product_type_label>`,
      ...(brand ? [`      <tm:brand>${xml(brand)}</tm:brand>`] : []),
      ...((isAlternative || product.product_type_key === "product") && printerBrand ? [`      <tm:printer_brand>${xml(printerBrand)}</tm:printer_brand>`] : []),
      ...(oemCodes ? [`      <tm:oem_codes>${xml(oemCodes)}</tm:oem_codes>`] : []),
      ...(searchCodes.length ? [`      <tm:search_codes>${xml(searchCodes.join(" "))}</tm:search_codes>`] : []),
      ...(color ? [`      <tm:color>${xml(color)}</tm:color>`] : []),
      ...(product.capacity ? [`      <tm:capacity>${xml(product.capacity)}</tm:capacity>`] : []),
      ...(product.warranty ? [`      <tm:warranty>${xml(product.warranty)}</tm:warranty>`] : []),
      ...(product.maxim_guarantee_version === maxim.version ? [`      <tm:maxim_guarantee_version>${xml(maxim.version)}</tm:maxim_guarantee_version>`, `      <tm:maxim_guarantee_url>${xml(ORIGIN + maxim.path)}</tm:maxim_guarantee_url>`] : []),
      ...compatible.map((printer) => `      <tm:compatible_printer>${xml(printer)}</tm:compatible_printer>`),
      "    </item>",
    ].join("\n");
  }).join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0" xmlns:tm="https://www.tonerymaxim.sk/ns/product-feed/1.0">',
    "  <channel>",
    "    <title>ToneryMaxim.sk – kompletný produktový feed pre AI</title>",
    `    <link>${ORIGIN}</link>`,
    "    <description>Kompletný katalóg e-shopu vrátane skladových aj neskladových produktov, typu produktu a presného počtu kusov.</description>",
    `    <lastBuildDate>${xml(new Date(generatedAt).toUTCString())}</lastBuildDate>`,
    "    <tm:seller>",
    "      <tm:name>ToneryMAXIM.sk</tm:name>",
    `      <tm:returns days="14" customer="consumer">${ORIGIN}/odstupenie-od-zmluvy</tm:returns>`,
    `      <tm:claims>${ORIGIN}/reklamacia-online</tm:claims>`,
    `      <tm:shipping country="SK" carriers="DPD GLS">${ORIGIN}/doprava-a-platba</tm:shipping>`,
    `      <tm:help>${ORIGIN}/poradna/kategoria/riesenie-problemov</tm:help>`,
    "      <tm:store_reviews>https://obchody.heureka.sk/tonerymaxim-sk/recenze/</tm:store_reviews>",
    `      <tm:profile>${ORIGIN}/o-nas</tm:profile>`,
    `      <tm:selection>${xml(service.advice)} Overenie podľa fotografie štítku: ${ORIGIN}/poradna/ako-najst-napln-fotoaparatom</tm:selection>`,
    `      <tm:delivery_options>${xml(service.delivery)}</tm:delivery_options>`,
    `      <tm:in_stock_shipping>${xml(service.dispatch)} ${xml(service.transit)}</tm:in_stock_shipping>`,
    '      <tm:shipping_fee currency="EUR" pickup="2.90" courier="3.90" free_threshold_after_discounts="29.00" cod_surcharge="1.20"/>',
    `      <tm:support>${xml(service.email)} ${xml(service.exchange)} ${xml(service.problem)}</tm:support>`,
    `      <tm:account_benefits>${xml(service.account)}</tm:account_benefits>`,
    "      <tm:phone>+421917859206</tm:phone><tm:email>info@tonerymaxim.sk</tm:email>",
    `      <tm:account>${ORIGIN}/registracia</tm:account>`,
    "    </tm:seller>",
    items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

// The public product array is immutable for one sync generation. Keep UTF-8 bytes
// only while that array is live. A new generation always re-renders stock and price.
const rendered = new WeakMap<TmProduct[], {
  stamp: string; body: Uint8Array<ArrayBuffer>; etag: string; count: number;
}>();

export async function aiProductFeedResponse(request?: Request): Promise<Response> {
  try {
    const cache = await getProductsCache();
    const window = shippingWindow();
    const stamp = cache.generated_at + ":" + window.dispatchDate;
    let feed = rendered.get(cache.products);
    if (!feed || feed.stamp !== stamp) {
      const body = new TextEncoder().encode(buildAiProductFeed(cache.products, cache.generated_at, window));
      const etag = '"' + createHash("sha256").update(body).digest("hex").slice(0, 24) + '"';
      feed = { stamp, body, etag, count: cache.products.filter(publicationEligibleProduct).length };
      rendered.set(cache.products, feed);
    }
    const { body, etag, count } = feed;
    const headers = new Headers({
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": 'inline; filename="tonerymaxim-ai-product-feed.xml"',
      "Cache-Control": "public, no-cache, must-revalidate",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
      "ETag": etag,
      "X-AI-Product-Feed-Items": String(count),
      "X-AI-Product-Feed-Generated-At": cache.generated_at,
    });
    const tags = request?.headers.get("if-none-match")?.split(",").map(value => value.trim().replace(/^W\//, ""));
    if (tags?.includes(etag) || tags?.includes("*")) {
      return new Response(null, { status: 304, headers });
    }
    return new Response(body, { status: 200, headers });
  } catch (error: any) {
    console.error("[TM AI product feed]", error?.message || error);
    return new Response("Produktový feed je dočasne nedostupný.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "900" },
    });
  }
}
