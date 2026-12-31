import { requiresExactCanonPackageMpn } from "./verified-catalog-corrections.ts";
import type { TmProduct } from "./tm-products-cache.ts";
import { compactKey, stripHtml } from "./tm-products-cache.ts";
import { cleanGtin, cleanMpn, cleanProductBrand } from "./product-identifiers.ts";
import { cartridgeIdentifiers, isAlternativeCartridge, publicationEligibleProduct, verifiedFeedBrand } from "./product-publication-policy.ts";
import { buildProductSeo, compatibleInkPackColor } from "./catalog-seo-text.ts";
import { isSearchPack } from "./catalog-query.ts";
import { catalogOfferAvailability } from "./product-availability.ts";
import { okiModelIdentity } from "./oki-printer-model.ts";

export type MerchantProductType = "compatible" | "original" | "renovated" | "product";
export type MerchantMaterialType = "toner" | "ink" | "drum" | "component";

export type MerchantProduct = {
  id: string;
  name: string;
  slug: string;
  url: string;
  image: string;
  additionalImages: string[];
  price: number;
  availability: "in_stock" | "backorder" | "out_of_stock";
  productType: MerchantProductType;
  materialType: MerchantMaterialType;
  brand: string;
  gtin: string;
  mpn: string;
  identifierExists: boolean;
  color: string;
  description: string;
  catalogName: string;
  catalogPackTitle: string;
  printerCompatibility: string;
  oemCodes: string[];
  excludedDestinations: string[];
  labels: string[];
};

const SUPPORTED_PRODUCT_TYPES = new Set<MerchantProductType>([
  "compatible",
  "original",
  "renovated",
  "product",
]);

function cleanText(value: unknown, max: number): string {
  return String(value || "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function unique(values: unknown[], max = 10, identity: (value: string) => string = (value) => value): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const clean = cleanText(value, 2_000);
    const key = compactKey(identity(clean));
    if (!clean || !key || seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= max) break;
  }
  return result;
}

function categoryText(product: TmProduct): string {
  if (!Array.isArray(product.categories)) return "";
  return product.categories.map((category: any) => (
    typeof category === "string"
      ? category
      : `${category?.name || ""} ${category?.slug || ""}`
  )).join(" ");
}

export function merchantMaterialType(product: TmProduct): MerchantMaterialType | null {
  const text = `${product.name || ""} ${product.slug || ""} ${product.product_type_detail_label || ""} ${categoryText(product)}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  // A remanufactured waste-toner bottle or drum can also be listed under "Tonery".
  if (product.product_type_key === "renovated") {
    const name = compactKey(product.name || "");
    if (/optick.{0,8}val|fotoval|imagingunit|drumunit/.test(name)) return "drum";
    if (/odpadov|wastetoner|zapekac|fuser|prenosov|transferbelt/.test(name)) return "component";
    // Older Canon toner URLs use "cartridge" even for laser supplies.
    if (/^canoncrg\d/.test(name) && name.includes("toner")) return "toner";
  }
  if (/atrament|\bink\b|inkjet|cartridge|napln/.test(text)) return "ink";
  if (/optick.*valec|fotovalec|\bdrum\b/.test(text)) return "drum";
  if (/toner|\bc\s*-?\s*exv\s*\d+|\b(?:crg|cf|ce|cb|cc|q|w)\s*-?\s*\d{2,5}[a-z]*/.test(text)) return "toner";
  if (/zapek|fuser|transfer|prenosov|odpadov|maintenance|paska|belt|valec|komponent|spotrebny material/.test(text)) return "component";
  return null;
}

function stableId(product: TmProduct): string {
  return cleanText(product.id || product.sku || product.slug, 50)
    .replace(/[^a-zA-Z0-9._:-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function absoluteUrl(origin: string, value: unknown): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw, origin);
    if (url.protocol !== "https:") return "";
    return url.toString();
  } catch {
    return "";
  }
}

function landingPage(origin: string, product: TmProduct): string {
  const slug = cleanText(product.slug, 300);
  if (!slug) return "";
  const url = new URL(`/produkt/${encodeURIComponent(slug)}`, origin);
  return url.toString();
}

function productImages(origin: string, product: TmProduct): string[] {
  const source = Array.isArray(product.images) ? product.images : [product.image];
  return unique(source.map((entry: any) => absoluteUrl(origin, entry?.src || entry?.url || entry)), 11);
}

function attributeValues(product: TmProduct, aliases: string[]): string[] {
  const wanted = aliases.map(compactKey);
  const attributes = Array.isArray(product.attributes_all)
    ? product.attributes_all
    : Array.isArray(product.attributes)
      ? product.attributes
      : [];
  const found = attributes.find((attribute: any) => {
    const name = compactKey(attribute?.name || "");
    const slug = compactKey(attribute?.slug || "");
    return wanted.includes(name) || wanted.includes(slug);
  });
  if (!found) return [];
  const values = Array.isArray(found.values)
    ? found.values
    : Array.isArray(found.options)
      ? found.options
      : [found.value || found.option];
  return unique(values, 10);
}

// OKI uses purely numeric, eight-digit supply references. Never accept arbitrary
// digits, a GTIN, page yield or a printer model as an OEM. Require the exact
// reference in the actual OEM attribute AND at the start of the catalogue name
// with the printer brand, not the cartridge's supplier/manufacturer brand.
function verifiedOkiNumericCode(product: TmProduct, explicit: string[]): string {
  const code = String(product.name || "").match(/^\s*OKI\s+(\d{8})(?=\s|$)/i)?.[1];
  if (!code) return "";
  // The actual Merchant feed reads the compact runtime cache, not the
  // detail NDJSON record. compactRuntimeProduct preserves the canonical
  // OEM attribute in oem_codes before removing the two attribute arrays.
  // Never fall back to a compact value when hydrated attributes disagree.
  const hasHydratedAttributes = [product.attributes_all, product.attributes]
    .some(attributes => Array.isArray(attributes) && attributes.length > 0);
  const references = explicit.length || hasHydratedAttributes
    ? explicit
    : String(product.oem_codes || "").split(/[\s,;|]+/);
  return references.some(value => value.trim() === code) ? code : "";
}

// Some catalogues list the manufacturer's order number before the printer
// family's commerce reference in OEM. The verified catalogue name must win
// for enrolled families, without accepting a conflicting or unrelated code.
function verifiedCatalogRoutingCode(product: TmProduct, codes: string[]): string {
  const name = String(product.name || "").trim();
  const match = name.match(/^(Canon|HP|Brother|Samsung|Kyocera)\s+([A-Z0-9][A-Z0-9._/-]{2,24})(?=\s|$|\()/i);
  if (!match) return "";
  const brand = match[1];
  let code = match[2].toUpperCase();
  // Dual standard/high-capacity Canon sets keep their first printed reference.
  if (/^Canon$/i.test(brand)) {
    const canon = name.match(/^Canon\s+(CRG[- ]?\d{3}H?(?:BK|[CMY])?)(?=\s|$|\(|\/)/i);
    if (canon) code = canon[1].toUpperCase().replace(/ /g, "");
  }
  if (!/\d/.test(code) || /^\d+$/.test(code)) return "";
  const label = oemFamilyLabel([code]);
  if (routingBrands.get(label)?.toLowerCase() !== brand.toLowerCase()) return "";
  const identity = compactKey(code);
  if (codes.some(value => compactKey(value) === identity)) return code;
  // A Canon set or colour-specific supply may have the same CRG reference with
  // a colour suffix in OEM. A high-capacity H reference must never match a
  // different (standard) root merely because digits match.
  if (/^Canon$/i.test(brand)) {
    const canonical = identity.match(/^(crg\d{3}h?)(bk|c|m|y)?$/i);
    if (canonical && !canonical[2] && codes.some(value =>
      new RegExp("^" + canonical[1] + "(?:bk|c|m|y)?$", "i").test(compactKey(value)))) return code;
  }
  return "";
}

export function oemCodes(product: TmProduct): string[] {
  const explicit = attributeValues(product, ["OEM"]);
  const source = explicit.length ? explicit : [product.name || ""];
  const numericOki = verifiedOkiNumericCode(product, explicit);
  const codes: string[] = numericOki ? [numericOki] : [];
  for (const value of source) {
    for (const match of String(value).toUpperCase().matchAll(/\b(?=[A-Z0-9._/-]*\d)[A-Z0-9][A-Z0-9._/-]{2,24}\b/g)) {
      const code = match[0].replace(/^NO\.?$/i, "").replace(/[.,;:]+$/, "");
      if (code && !/^\d+(?:[.,]\d+)?$/.test(code)) codes.push(code);
    }
  }
  const displayCode = numericOki || verifiedCatalogRoutingCode(product, codes);
  return unique(displayCode ? [displayCode, ...codes] : codes, 8);
}

function oemFamilyLabel(codes: string[]): string {
  const primary = codes[0] || "";
  if (!primary) return "oem-unclassified";
  // Only verifiedOkiNumericCode can emit a purely numeric OEM. Namespace it
  // so an identical number for a different printer brand cannot collide.
  if (/^\d{8}$/.test(primary)) return `oem-oki-${primary}`;
  // A/X/XL/Y sú kapacitné varianty tej istej OEM rodiny (W1420A -> W1420).
  const family = primary.replace(/(?:XL|XXL|[AXY])$/i, "");
  return `oem-${compactKey(family || primary)}`.slice(0, 100);
}

// Google permits at most 1,000 distinct values per custom label account-wide.
// Keep a deterministic, reviewed routing registry comfortably below the limit.
// This is NOT a list of supported products: full OEM identity remains in
// oemCodes / product_detail and titles even for products in the fallback group.
// Expand only with verified, disjoint families; use item-ID grouping for
// overflow rather than exhausting the account's custom-label namespace.
export const OEM_ROUTING_LABEL_CAP = 800;
const okiVerifiedReferences = [
  "42804537", "42804538", "42804539", "42804540", "42918913", "42918915", "42918916", "43324401", "43324402", "43324403",
  "43324404", "43324408", "43324421", "43324422", "43324423", "43324424", "43381905", "43381906", "43381907", "43459324",
  "43459329", "43459330", "43459331", "43459332", "43459369", "43459370", "43459371", "43487709", "43487710", "43487711",
  "43487712", "43865708", "43865721", "43865722", "43865723", "43865724", "43872305", "43872306", "43872307", "43979102",
  "43979202", "44059105", "44059106", "44059107", "44059108", "44059125", "44059126", "44059127", "44059128", "44059165",
  "44059166", "44059167", "44059168", "44059209", "44059210", "44059211", "44059212", "44059253", "44059254", "44059255",
  "44059256", "44059258", "44315305", "44315306", "44315307", "44315308", "44315317", "44315318", "44315319", "44315320",
  "44318605", "44318606", "44318607", "44318608", "44469704", "44469705", "44469706", "44469722", "44469723", "44469724",
  "44469740", "44469741", "44469742", "44469803", "44469804", "44469814", "44574702", "44574802", "44643001", "44643002",
  "44643003", "44643004", "44844505", "44844506", "44844507", "44844508", "44844613", "44844614", "44844615", "44844616",
  "44917602", "44917607", "44973508", "44973509", "44973510", "44973511", "44973512", "44973533", "44973534", "44973535",
  "44973536", "44992402", "45396301", "45396302", "45396303", "45396304", "45807106", "45807111", "45862837", "45862838",
  "45862839", "45862840", "46443101", "46443102", "46443103", "46443104", "46471101", "46471102", "46471103", "46471104",
  "46490605", "46490606", "46490607", "46490608", "46490621", "46490622", "46490623", "46490624", "46507505", "46507508",
  "46507613", "46507614", "46507615", "46507616", "46508709", "46508710", "46508711", "46508712", "46861305", "46861306",
  "46861307", "46861308", "47095702", "47095703", "47095704",
];
const variants = (prefix: string, codes: string[], suffixes: string[]) =>
  codes.flatMap(code => suffixes.map(suffix => prefix + code + suffix));
const colorVariants = ["", "bk", "c", "m", "y"];
const canonSeries = ["040", "040h", "045", "045h", "046", "046h", "054", "054h",
  "055", "055h", "064", "064h", "067", "067h", "069", "069h",
  "075", "075h", "729", "731", "731h"];
const supportedRouting: Array<[string, string[]]> = [
  ["Canon", [...variants("oem-crg", canonSeries, colorVariants), "oem-pgi580xxlcli581"]],
  ["HP", ["oem-219", "oem-207", "oem-508", "oem-cf217", "oem-cf259",
    ...["w219", "w221", "cf36"].flatMap(prefix => ["0", "1", "2", "3"].map(n => "oem-" + prefix + n))]],
  ["Brother", variants("oem-tn", ["243", "247", "248", "248xl", "423", "426"], colorVariants)],
  ["Samsung", ["404s", "406s", "4072s", "4092s", "504s", "506l"]
    .flatMap(code => ["", "c", "k", "m", "y"].map(color => "oem-clt" + color + code))],
  ["Kyocera", variants("oem-tk", ["5160", "5230", "5240", "5270", "5280", "580", "590"], ["", "k", "c", "m", "y"])],
  ["OKI", okiVerifiedReferences.map(code => "oem-oki-" + code)],
];
const routingBrands = new Map<string, string>();
for (const [brand, labels] of supportedRouting) for (const label of labels) {
  if (routingBrands.has(label)) throw new Error("Duplicate Merchant OEM routing label: " + label);
  routingBrands.set(label, brand);
}
const fallbackRoutingLabels = ["oem-other", "oem-unclassified", "oem-organic"] as const;
export const OEM_ROUTING_MAX_DISTINCT_VALUES = routingBrands.size + fallbackRoutingLabels.length;
if (OEM_ROUTING_MAX_DISTINCT_VALUES > OEM_ROUTING_LABEL_CAP) {
  throw new Error("Merchant OEM routing registry exceeds custom-label budget");
}

export function merchantOemRoutingLabel(rawLabel: string, catalogName: string, shoppingLabel: string): string {
  const brand = routingBrands.get(rawLabel);
  const canonTitle = catalogName.trim().match(/^Canon\s+(CRG[- ]?\d{3}H?(?:BK|[CMY])?)(?=\s|$|\(|\/)/i);
  if (canonTitle) {
    const titleLabel = oemFamilyLabel([canonTitle[1].replace(/ /g, "")]);
    // A verified Canon catalogue reference wins; conflicting OEM attributes
    // must not silently route a product to another named Canon family.
    if (routingBrands.has(titleLabel) && titleLabel !== rawLabel) {
      return shoppingLabel.startsWith("ads-") ? "oem-other" : "oem-organic";
    }
  }
  // Brand is the printer reference in the name, never g:brand of the cartridge.
  // All brands in this registry are literal alphanumeric tokens.
  if (brand && new RegExp("(?:^|\\bpre\\s+)" + brand + "(?=\\s|$|[–-])", "i").test(catalogName.trim())) return rawLabel;
  if (!shoppingLabel.startsWith("ads-")) return "oem-organic";
  return rawLabel === "oem-unclassified" ? "oem-unclassified" : "oem-other";
}

function productTypeLabel(type: MerchantProductType, material: MerchantMaterialType): string {
  const feminine = material === "ink";
  return {
    compatible: feminine ? "Kompatibilná" : "Kompatibilný",
    original: feminine ? "Originálna" : "Originálny",
    renovated: feminine ? "Renovovaná" : "Renovovaný",
    product: "",
  }[type];
}

function materialLabel(material: MerchantMaterialType): string {
  return {
    toner: "toner",
    ink: "atramentová náplň",
    drum: "optický valec",
    component: "spotrebný materiál pre tlačiarne",
  }[material];
}

function merchantTitle(product: TmProduct, allProducts?: TmProduct[]): string {
  // Rovnaký kanonický názov používame na produktovej stránke aj vo feedoch.
  // Google tak nedostane všeobecný názov odlišný od organického výsledku.
  return cleanText(
    buildProductSeo(product, allProducts).title.replace(/\s*\|\s*ToneryMaxim\.sk\s*$/i, ""),
    150,
  );
}

function catalogPackTitle(product: TmProduct): string {
  const name = cleanText(product.name, 150);
  if (/^kompatibiln[áéý]\s/iu.test(name)) return name;
  // Retain combined OEM codes, colours and pack sizes from the actual set.
  const identity = name.replace(/\s+(?:[–-]\s*)?kompatibiln[áéý]\s+/iu, " – ");
  return cleanText(`Kompatibilné pre ${identity}`, 150);
}

function merchantColor(product: TmProduct): string {
  const name = String(product.name || "");
  if (product.product_type_key === "compatible" && /\bfoto\s+čierna\b/iu.test(name)) return "foto čierna";
  if (product.product_type_key === "renovated" && isSearchPack(product)) {
    const listedColors = name.split(/\s+/).find((token) => token === "CMYK" ||
      (token.includes("+") && token.split("+").every((color) => /^(?:\d+[×x])?(?:BK|MBK|PBK|PB|GY|CMYK|CMY|[CMYK])$/u.test(color))));
    if (listedColors) return listedColors;
    if (/\b[2-9]-farebn/iu.test(name)) return "Viacfarebná";
  }
  return compatibleInkPackColor(product) ?? cleanText(product.color || product.farba, 100);
}

function printerCompatibility(product: TmProduct): string {
  const source = Array.isArray(product.compatible_printers) ? product.compatible_printers : [];
  const printers = unique(source, source.length, okiModelIdentity);
  const prefix = "Určené pre tlačiarne ";
  const selected: string[] = [];
  let length = prefix.length + 1;
  for (const printer of printers) {
    const nextLength = length + printer.length + (selected.length ? 2 : 0);
    if (nextLength > 2_000) break;
    selected.push(printer);
    length = nextLength;
  }
  return selected.length ? `${prefix}${selected.join(", ")}.` : "";
}

function description(product: TmProduct, type: MerchantProductType, material: MerchantMaterialType, compatibility: string): string {
  const shortDescription = cleanText(stripHtml(product.short_description_html || ""), 1_500);
  const longDescription = cleanText(stripHtml(product.description_html || product.description || ""), 3_000);

  // Description vždy obsahuje názov/OEM kód a kompatibilné tlačiarne. Predtým
  // sa pri dostatočne dlhom short_description vracal iba všeobecný text
  // (farba, kapacita, záruka), takže Google strácal hlavný signál kompatibility.
  return cleanText([
    buildProductSeo(product).description,
    `${productTypeLabel(type, material)} ${materialLabel(material)}`.trim(),
    compatibility,
    shortDescription,
    longDescription,
  ].filter(Boolean).join(". "), 5_000);
}

function originalMpnFromName(product: TmProduct, brand: string): string {
  if (!brand) return "";
  const name = cleanText(product.name, 150);
  const remainder = name.toLowerCase().startsWith(brand.toLowerCase())
    ? name.slice(brand.length).trim()
    : name;
  const parenthesized = remainder.match(/\(([A-Z0-9][A-Z0-9._/-]*\d[A-Z0-9._/-]*)\)/i)?.[1] || "";
  if (parenthesized) return cleanMpn(parenthesized);

  const tokens = remainder.replace(/^no\.?\s+/i, "").split(/\s+/);
  const candidate = tokens.find((token) => /^(?=.*\d)[A-Z0-9][A-Z0-9._/-]{1,69}$/i.test(token)) || "";
  return cleanMpn(candidate.replace(/[(),]/g, ""));
}

function identifiers(product: TmProduct, type: MerchantProductType) {
  // Pri kompatibilných a renovovaných produktoch značka tlačiarne nie je značkou
  // produktu. Neposielame preto vymyslené identifikátory, ktoré Merchant zamieta.
  if (isAlternativeCartridge(product)) {
    const brand = verifiedFeedBrand(product);
    const { gtin, mpn } = cartridgeIdentifiers(product);
    return { brand, gtin, mpn, identifierExists: Boolean(gtin || (brand && mpn)) };
  }
  if (type !== "original") return { brand: "", gtin: "", mpn: "", identifierExists: false };

  const rawBrand = cleanProductBrand(product.product_brand);
  // Use the canonical spelling already confirmed on the product page, but
  // do not infer missing brands or alter the MPN/GTIN policy.
  const brand = /^konica$/i.test(rawBrand) && verifiedFeedBrand(product) === "Konica Minolta"
    ? "Konica Minolta" : rawBrand;
  const gtin = cleanGtin(product.gtin || product.global_unique_id);
  // Katalóg má výrobné označenie originálu v názve produktu aj v prípadoch,
  // keď WooCommerce samostatné pole MPN neposlal.
  const unresolvedPack = requiresExactCanonPackageMpn(product);
  const mpn = cleanMpn(product.mpn) || (unresolvedPack ? "" : originalMpnFromName(product, rawBrand));
  return {
    brand,
    gtin,
    mpn,
    identifierExists: Boolean(gtin || (brand && mpn) || unresolvedPack),
  };
}

export function toMerchantProduct(product: TmProduct, origin: string, allProducts?: TmProduct[]): MerchantProduct | null {
  if (!publicationEligibleProduct(product)) return null;
  const productType = String(product.product_type_key || "") as MerchantProductType;
  if (!SUPPORTED_PRODUCT_TYPES.has(productType)) return null;

  const material = merchantMaterialType(product);
  if (!material) return null;

  const price = Number(product.price || 0);
  const availability = catalogOfferAvailability(product);
  const orderable = availability === "in_stock" || availability === "backorder";
  const cartridgeType = productType === "compatible" || productType === "renovated";
  const shoppingEligible = cartridgeType && orderable &&
    Number.isFinite(price) && Number(price.toFixed(2)) > 10 &&
    (material === "toner" || material === "ink");
  let shoppingLabel = "organic-only";
  if (shoppingEligible) {
    if (isSearchPack(product)) shoppingLabel = "ads-set";
    else if (price >= 25) shoppingLabel = "ads-premium";
    else shoppingLabel = "ads-standard";
  }
  const images = productImages(origin, product);
  const ids = identifiers(product, productType);
  const exactOemCodes = oemCodes(product);
  const compatibility = printerCompatibility(product);

  return {
    id: stableId(product),
    name: merchantTitle(product, allProducts),
    slug: cleanText(product.slug, 300),
    url: landingPage(origin, product),
    image: images[0] || "",
    additionalImages: images.slice(1),
    price,
    availability: orderable ? availability : "out_of_stock",
    productType,
    materialType: material,
    brand: ids.brand,
    gtin: ids.gtin,
    mpn: ids.mpn,
    identifierExists: ids.identifierExists,
    color: merchantColor(product),
    description: description(product, productType, material, compatibility),
    catalogName: cleanText(product.name, 250),
    catalogPackTitle: productType === "compatible" && shoppingLabel === "ads-set" ? catalogPackTitle(product) : "",
    printerCompatibility: compatibility,
    oemCodes: exactOemCodes,
    excludedDestinations: shoppingEligible ? [] : ["Shopping_ads"],
    labels: [
      productType,
      material,
      shoppingLabel,
      merchantOemRoutingLabel(oemFamilyLabel(exactOemCodes), String(product.name || ""), shoppingLabel),
      price >= 29 ? "free-shipping" : "paid-shipping",
    ],
  };
}

export function buildMerchantProducts(products: TmProduct[], origin: string): MerchantProduct[] {
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  return products
    .map((product) => toMerchantProduct(product, origin, products))
    .filter((product): product is MerchantProduct => Boolean(product))
    .filter((product) => {
      if (!product.id || !product.url || seenIds.has(product.id) || seenUrls.has(product.url)) return false;
      seenIds.add(product.id);
      seenUrls.add(product.url);
      return true;
    });
}
