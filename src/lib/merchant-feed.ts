import { createHash } from "node:crypto";
import { frontloadShoppingTitle, shoppingDescription, shoppingTitle } from "./shopping-text.ts";
import { approvedListings } from "./merchant-approved-listings.ts";
import { buildMerchantProducts, type MerchantMaterialType, type MerchantProductType } from "./merchant-products.ts";
import { estimatedBackorderDispatchDate } from "../scripts/dispatch-message.js";
import { getProductsCache, type TmProduct } from "./tm-products-cache.ts";

const PRODUCTION_ORIGIN = "https://www.tonerymaxim.sk";

const GOOGLE_PRODUCT_CATEGORY = "356";
const GOOGLE_PRODUCT_CATEGORY_DRUMS = "5259";
const GOOGLE_PRODUCT_CATEGORY_CONSUMABLES = "5258";
const PLACEHOLDER_IMAGE = /placeholder|no-image|image-coming-soon|tm-product-placeholder|tm-ink-placeholder/i;

export type MerchantFeedConfig = {
  origin: string;
  minimumProducts: number;
  shippingPrice: number;
  freeShippingFrom: number;
  minHandlingTime: number;
  maxHandlingTime: number;
  minTransitTime: number;
  maxTransitTime: number;
};

export type MerchantFeedStats = {
  sourceProducts: number;
  eligibleCandidates: number;
  transformedCandidates: number;
  includedProducts: number;
  excludedProducts: number;
  excluded: Record<string, number>;
  includedByType: Record<MerchantProductType, number>;
  withGtin: number;
  withBrandAndMpn: number;
  withFreeShipping: number;
};

export type MerchantFeedBuild = {
  xml: string;
  stats: MerchantFeedStats;
};

function envNumber(name: string, fallback: number, minimum: number, maximum: number): number {
  const configured = String(process.env[name] || import.meta.env[name] || "").trim();
  if (!configured) return fallback;
  const value = Number(configured.replace(",", "."));
  return Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, value)) : fallback;
}

export function merchantFeedConfig(): MerchantFeedConfig {
  return {
    origin: PRODUCTION_ORIGIN,
    minimumProducts: Math.round(envNumber("MERCHANT_FEED_MIN_PRODUCTS", 50, 1, 50_000)),
    shippingPrice: envNumber("MERCHANT_SHIPPING_PRICE", 3.9, 0, 1_000),
    freeShippingFrom: envNumber("MERCHANT_FREE_SHIPPING_FROM", 29, 0, 100_000),
    minHandlingTime: Math.round(envNumber("MERCHANT_MIN_HANDLING_DAYS", 0, 0, 30)),
    maxHandlingTime: Math.round(envNumber("MERCHANT_MAX_HANDLING_DAYS", 1, 0, 30)),
    minTransitTime: Math.round(envNumber("MERCHANT_MIN_TRANSIT_DAYS", 1, 0, 30)),
    maxTransitTime: Math.round(envNumber("MERCHANT_MAX_TRANSIT_DAYS", 2, 0, 30)),
  };
}

function xml(value: unknown): string {
  return String(value ?? "").replace(/[<>&"']/g, (char) => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    "\"": "&quot;",
    "'": "&apos;",
  })[char] || char);
}

function validMerchantUrl(value: string, origin: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && url.origin === origin
      && url.pathname.startsWith("/produkt/")
      && !url.search
      && !url.hash;
  } catch {
    return false;
  }
}

function validMerchantImage(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !PLACEHOLDER_IMAGE.test(url.toString());
  } catch {
    return false;
  }
}

function increase(stats: MerchantFeedStats, reason: string): void {
  stats.excluded[reason] = (stats.excluded[reason] || 0) + 1;
}

function normalizedProductName(value: unknown): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function excludedChiplessCompatibleProduct(product: TmProduct): boolean {
  if (product.product_type_key !== "compatible") return false;
  const name = normalizedProductName(product.name);
  return /\bno\s*chip\b/.test(name) || /\bbez\s+(?:cipu|chipu)\b/.test(name);
}

function productTypeName(productType: MerchantProductType, materialType: MerchantMaterialType): string {
  const type = {
    compatible: "Kompatibilné",
    original: "Originálne",
    renovated: "Renovované",
    product: "Ostatné",
  }[productType];
  const material = {
    toner: "tonery",
    ink: "atramentové náplne",
    drum: "optické valce",
    component: "komponenty a spotrebný materiál",
  }[materialType];
  return `ToneryMaxim > ${type} > ${material}`;
}


function cleanFeedText(value: unknown, max = 150): string {
  return String(value || "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function printerBrandFromMerchantProduct(product: { name: string; oemCodes: string[] }): string {
  const primary = product.oemCodes[0] || "";
  if (!primary) return "";
  const name = cleanFeedText(product.name, 150);
  const index = name.toUpperCase().indexOf(primary.toUpperCase());
  if (index < 0) return "";
  return cleanFeedText(name.slice(0, index)
    .replace(/^(?:kompatibiln(?:ý|y|á|a|é|e)|renovovan(?:ý|y|á|a|é|e)|origináln(?:y|ý|a|á|e|é))\s+/i, "")
    .replace(/^(?:toner|atramentová náplň|atramentova napln|optický valec|opticky valec|spotrebný materiál)\s+pre\s+/i, "")
    .replace(/\bpre\s*$/i, "").trim(), 50);
}

function optimizedMerchantTitle(product: { name: string; catalogName: string; productType: MerchantProductType; materialType: MerchantMaterialType; oemCodes: string[]; color: string }): string {
  if (product.productType === "renovated" && (product.materialType === "ink" || product.materialType === "toner")) {
    const name = product.catalogName;
    if (/^renovovan[áéý]\s/iu.test(name)) return cleanFeedText(name);
    // Keep both cartridge codes, the colour combination, pack size and catalogue variant.
    const parts = name.match(/^(.*?)\s+(?:[–—-]\s*)?(renovovan[áéý]\s+(?:sada(?:\s+(?:tonerov|atramentových náplní))?|atramentová (?:náplň|kazeta)|toner))(?=\s|$)(.*)$/iu);
    if (parts) {
      const [, reference, kind, variant] = parts;
      return cleanFeedText(`${kind[0].toLocaleUpperCase("sk")}${kind.slice(1)} pre ${reference}${variant}`);
    }
    return cleanFeedText(`Renovované pre ${name}`);
  }
  // Original catalogue identity includes XL/XXL, multi-packs, colour and
  // accessories. Never reconstruct it from the first shared OEM token.
  if (product.productType === "original") return cleanFeedText(product.catalogName, 150);
  const primary = cleanFeedText(product.oemCodes[0], 40);
  const printerBrand = printerBrandFromMerchantProduct(product);
  if (product.productType === "compatible" && (product.materialType === "ink" || product.materialType === "toner")) {
    const prefix = product.materialType === "ink" ? "Kompatibilná atramentová náplň pre" : "Kompatibilný toner pre";
    if (!primary || !printerBrand) {
      return /^kompatibiln[ýáé]\s/iu.test(product.name)
        ? cleanFeedText(product.name) : cleanFeedText(`Kompatibilné pre ${product.name}`);
    }
    const start = product.catalogName.toUpperCase().indexOf(primary.toUpperCase());
    const rest = start < 0 ? "" : product.catalogName.slice(start + primary.length);
    // Keep the customer-facing cartridge number when the catalogue supplies both codes.
    const alias = rest.match(/^\s*\(([A-Z0-9][A-Z0-9./-]{1,24})\)/i)?.[1];
    const references = rest.match(/^\s*\(([A-Z0-9][A-Z0-9./-]*(?:,\s*[A-Z0-9][A-Z0-9./-]*)+)\)/i)?.[1];
    const reference = references ? `${primary} (${references})` : alias && /\d/.test(alias) ? `${primary} (${alias})` : primary;
    const color = cleanFeedText(product.color, 40).toLocaleLowerCase("sk");
    const explicitYield = product.catalogName.match(/\((\d[\d \u00a0]*\s+strán)\)\s*$/iu)?.[1];
    return cleanFeedText(`${prefix} ${printerBrand} ${reference}${color ? ` – ${color}` : ""}${explicitYield ? `, ${explicitYield}` : ""}`);
  }
  if (!primary || !printerBrand) return cleanFeedText(product.name, 150);
  const type = { compatible: "kompatibilný", original: "originálny", renovated: "renovovaný", product: "" }[product.productType];
  const material = { toner: "toner", ink: "atramentová náplň", drum: "optický valec", component: "spotrebný materiál" }[product.materialType];
  const color = cleanFeedText(product.color, 40);
  return cleanFeedText([printerBrand, primary, type, material, color ? `– ${color}` : ""].filter(Boolean).join(" "), 150);
}

function optimizedMerchantDescription(product: { description: string; oemCodes: string[] }, title: string): string {
  const primary = cleanFeedText(product.oemCodes[0], 40);
  const exactIdentity = primary ? `Presná OEM referencia kompatibility: ${primary}.` : "";
  return cleanFeedText([title, exactIdentity, product.description].filter(Boolean).join(" "), 5_000);
}

function curatedListing(product: { id: string; productType: MerchantProductType }) {
  return product.productType === "compatible" ? approvedListings.get(product.id) : undefined;
}

function googleProductCategory(materialType: MerchantMaterialType): string {
  if (materialType === "toner" || materialType === "ink") return GOOGLE_PRODUCT_CATEGORY;
  if (materialType === "drum") return GOOGLE_PRODUCT_CATEGORY_DRUMS;
  return GOOGLE_PRODUCT_CATEGORY_CONSUMABLES;
}

function optimizedProductType(productType: MerchantProductType, materialType: MerchantMaterialType, printerBrand: string): string {
  return [productTypeName(productType, materialType), printerBrand].filter(Boolean).join(" > ");
}

function shippingXml(price: number, config: MerchantFeedConfig): string[] {
  const shippingPrice = price >= config.freeShippingFrom ? 0 : config.shippingPrice;
  return [
    "      <g:shipping>",
    "        <g:country>SK</g:country>",
    "        <g:service>Kuriér DPD alebo GLS</g:service>",
    `        <g:price>${shippingPrice.toFixed(2)} EUR</g:price>`,
    `        <g:min_handling_time>${config.minHandlingTime}</g:min_handling_time>`,
    `        <g:max_handling_time>${Math.max(config.minHandlingTime, config.maxHandlingTime)}</g:max_handling_time>`,
    `        <g:min_transit_time>${config.minTransitTime}</g:min_transit_time>`,
    `        <g:max_transit_time>${Math.max(config.minTransitTime, config.maxTransitTime)}</g:max_transit_time>`,
    "      </g:shipping>",
  ];
}

export function buildMerchantFeed(
  sourceProducts: TmProduct[],
  generatedAt: string,
  config: MerchantFeedConfig = merchantFeedConfig(),
): MerchantFeedBuild {
  const merchantSourceProducts = sourceProducts.filter((product) => !excludedChiplessCompatibleProduct(product));
  const chiplessCompatibleProducts = sourceProducts.length - merchantSourceProducts.length;
  const eligibleCandidates = merchantSourceProducts.filter((product) => (
    product.product_type_key === "compatible"
    || product.product_type_key === "original"
    || product.product_type_key === "renovated"
    || product.product_type_key === "product"
  ));
  const transformed = buildMerchantProducts(merchantSourceProducts, config.origin);
  const backorderDate = estimatedBackorderDispatchDate(generatedAt);
  const stats: MerchantFeedStats = {
    sourceProducts: sourceProducts.length,
    eligibleCandidates: eligibleCandidates.length,
    transformedCandidates: transformed.length,
    includedProducts: 0,
    excludedProducts: 0,
    excluded: {},
    includedByType: { compatible: 0, original: 0, renovated: 0, product: 0 },
    withGtin: 0,
    withBrandAndMpn: 0,
    withFreeShipping: 0,
  };
  if (chiplessCompatibleProducts) stats.excluded.compatible_without_chip = chiplessCompatibleProducts;

  const products = transformed.filter((product) => {
    if (!product.id || !product.slug || product.name.length < 5) {
      increase(stats, "missing_identity");
      return false;
    }
    if (!Number.isFinite(product.price) || product.price <= 0) {
      increase(stats, "invalid_price");
      return false;
    }
    if (product.description.length < 40) {
      increase(stats, "missing_description");
      return false;
    }
    if (!validMerchantUrl(product.url, config.origin)) {
      increase(stats, "invalid_landing_page");
      return false;
    }
    if (!validMerchantImage(curatedListing(product)?.image ?? product.image)) {
      increase(stats, "invalid_image");
      return false;
    }
    if (product.availability !== "in_stock" && !(product.availability === "backorder" && backorderDate)) {
      increase(stats, "out_of_stock");
      return false;
    }
    return true;
  });

  const untransformed = Math.max(0, eligibleCandidates.length - transformed.length);
  if (untransformed) stats.excluded.unsupported_or_duplicate = untransformed;
  stats.includedProducts = products.length;
  stats.excludedProducts = Math.max(0, stats.sourceProducts - products.length);
  for (const product of products) stats.includedByType[product.productType] += 1;
  stats.withGtin = products.filter((product) => product.gtin).length;
  stats.withBrandAndMpn = products.filter((product) => product.brand && product.mpn).length;
  stats.withFreeShipping = products.filter((product) => product.price >= config.freeShippingFrom).length;

  if (!products.length) throw new Error("Merchant feed safety gate: no eligible products.");
  if (products.length < config.minimumProducts) {
    console.warn(`[TM Merchant feed] Low product count: ${products.length}, monitoring target ${config.minimumProducts}; serving available products.`);
  }

  const items = products.map((product) => {
    const labels = product.labels.slice(0, 5);
    const printerBrand = printerBrandFromMerchantProduct(product);
    const approved = curatedListing(product);
    const original = approved?.title ?? (product.catalogPackTitle || optimizedMerchantTitle(product));
    const format = !approved && labels[2]?.startsWith("ads-");
    const code = product.oemCodes[0] || "";
    const formattedTitle = format ? shoppingTitle(original, labels[2], product.materialType, code, product.description, product.color) : original;
    // The final pass includes curated structured titles as well as ordinary
    // g:title values. Keep organic-only titles and every other field intact.
    const title = labels[2]?.startsWith("ads-") ? frontloadShoppingTitle(formattedTitle, product.brand) : formattedTitle;
    let description = approved?.description ?? (format
      ? cleanFeedText(shoppingDescription(product.description, code), 5_000)
      : optimizedMerchantDescription(product, title));
    if (approved && product.printerCompatibility && !approved.hasCuratedPrinterList) {
      description = cleanFeedText(`${product.printerCompatibility} ${approved.description}`, 5_000);
    }
    const creativeText = approved
      ? [
          `      <g:structured_title><g:digital_source_type>trained_algorithmic_media</g:digital_source_type><g:content>${xml(title)}</g:content></g:structured_title>`,
          `      <g:structured_description><g:digital_source_type>trained_algorithmic_media</g:digital_source_type><g:content>${xml(description)}</g:content></g:structured_description>`,
        ]
      : [
          `      <g:title>${xml(title)}</g:title>`,
          `      <g:description>${xml(description)}</g:description>`,
        ];
    const exactOemCodes = product.oemCodes.slice(0, 1);
    return [
      "    <item>",
      `      <g:id>${xml(product.id)}</g:id>`,
      ...creativeText,
      `      <g:link>${xml(product.url)}</g:link>`,
      `      <g:image_link>${xml(approved?.image ?? product.image)}</g:image_link>`,
      ...(approved ? [] : product.additionalImages)
        .filter(validMerchantImage)
        .slice(0, 10)
        .map((image) => `      <g:additional_image_link>${xml(image)}</g:additional_image_link>`),
      `      <g:availability>${product.availability}</g:availability>`,
      ...(product.availability === "backorder" ? [`      <g:availability_date>${backorderDate}T12:00Z</g:availability_date>`] : []),
      `      <g:condition>${product.productType === "renovated" ? "refurbished" : "new"}</g:condition>`,
      `      <g:price>${product.price.toFixed(2)} EUR</g:price>`,
      `      <g:google_product_category>${googleProductCategory(product.materialType)}</g:google_product_category>`,
      `      <g:product_type>${xml(optimizedProductType(product.productType, product.materialType, printerBrand))}</g:product_type>`,
      ...(product.brand ? [`      <g:brand>${xml(product.brand)}</g:brand>`] : []),
      ...(product.gtin ? [`      <g:gtin>${xml(product.gtin)}</g:gtin>`] : []),
      ...(product.mpn ? [`      <g:mpn>${xml(product.mpn)}</g:mpn>`] : []),
      `      <g:identifier_exists>${product.identifierExists ? "yes" : "no"}</g:identifier_exists>`,
      ...(product.color ? [`      <g:color>${xml(product.color)}</g:color>`] : []),
      ...product.excludedDestinations.map((destination) => `      <g:excluded_destination>${xml(destination)}</g:excluded_destination>`),
      ...exactOemCodes.flatMap((code) => [
        "      <g:product_detail>",
        "        <g:section_name>Kompatibilita</g:section_name>",
        "        <g:attribute_name>OEM kód náplne</g:attribute_name>",
        `        <g:attribute_value>${xml(code)}</g:attribute_value>`,
        "      </g:product_detail>",
      ]),
      "      <g:ships_from_country>SK</g:ships_from_country>",
      ...shippingXml(product.price, config),
      ...labels.map((label, index) => `      <g:custom_label_${index}>${xml(label)}</g:custom_label_${index}>`),
      "    </item>",
    ].join("\n");
  }).join("\n");

  const generatedDate = new Date(generatedAt);
  const lastBuildDate = Number.isNaN(generatedDate.getTime()) ? "" : generatedDate.toUTCString();
  const feedXml = [
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
    "<rss version=\"2.0\" xmlns:g=\"http://base.google.com/ns/1.0\">",
    "  <channel>",
    "    <title>ToneryMaxim.sk – tonery, atramentové náplne a komponenty</title>",
    `    <link>${config.origin}</link>`,
    "    <description>Skladové a objednateľné kompatibilné, originálne a renovované tonery, atramentové náplne a komponenty s cenou s DPH a doručením na Slovensko.</description>",
    ...(lastBuildDate ? [`    <lastBuildDate>${lastBuildDate}</lastBuildDate>`] : []),
    items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");

  return { xml: feedXml, stats };
}

function responseWithCaching(build: MerchantFeedBuild, generatedAt: string, request?: Request): Response {
  const etag = `"${createHash("sha256").update(build.xml).digest("hex").slice(0, 24)}"`;
  const generatedDate = new Date(generatedAt);
  const headers = new Headers({
    "Content-Type": "application/xml; charset=utf-8",
    "Content-Disposition": 'inline; filename="tonerymaxim-merchant-feed.xml"',
    "Cache-Control": "public, no-cache, must-revalidate",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
    "Vary": "Accept-Encoding",
    "ETag": etag,
    "X-Merchant-Feed-Items": String(build.stats.includedProducts),
    "X-Merchant-Feed-Excluded": String(build.stats.excludedProducts),
  });
  if (!Number.isNaN(generatedDate.getTime())) headers.set("Last-Modified", generatedDate.toUTCString());

  const ifNoneMatch = request?.headers.get("if-none-match");
  if (ifNoneMatch && ifNoneMatch.split(",").map((value) => value.trim()).includes(etag)) {
    return new Response(null, { status: 304, headers });
  }

  return new Response(build.xml, { status: 200, headers });
}

export async function merchantFeedResponse(request?: Request): Promise<Response> {
  try {
    const cache = await getProductsCache();
    const build = buildMerchantFeed(cache.products, cache.generated_at);
    return responseWithCaching(build, cache.generated_at, request);
  } catch (error: any) {
    console.error("[TM Merchant feed]", error?.message || error);
    return new Response("Merchant feed je dočasne nedostupný. Google ho môže skúsiť načítať neskôr.", {
      status: 503,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "Retry-After": "900",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  }
}
