import { publicMaximGuarantee, maximBundleInput, verifyMaximBundles, type MaximBundleInput } from "./maxim-guarantee.ts";
import { applyVerifiedCatalogCorrections } from "./verified-catalog-corrections.ts";
import { hpDetailCopy, legacy220 } from "./hp-plus.ts";
import { deriveChipEvidence } from './product-chip.ts';
import { trackOfferChanges } from './catalog-freshness.ts';
import { isOkiModel, okiModelIdentity } from "./oki-printer-model.ts";
import { applyDrumColorRule, isStandaloneDrum } from "./drum-color.ts";
import { beginCatalogSync, finishCatalogSync, sampleCatalogSync } from "./storefront-memory-diagnostics.ts";
import { parsePageYieldValue } from './ai-page-yield.ts';
import { fillVerifiedCompatibility } from '../data/catalog-verified-compatibility.ts';
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { TM_PRODUCT_CACHE_ROOT } from './runtime-paths.ts';
import { compatibleSupplyRank, analyzeCatalogQuery, productOemIdentityValue, exactPrinterModelMatch, findExactPrinterModelMatches, findExactProductIdentityMatches, partialPrinterModelMatch, partialProductCodeMatch, productPrinterValues, relatedPrefixPacks, searchPackPriority } from './catalog-query.ts';
import { normalizedCompletenessRatio, requiredProductCount } from './product-cache-policy.ts';
import { notifyIndexNowAfterProductSync, type IndexNowResult } from './indexnow.ts';
import { recordAndAnnotatePrices } from './price-history.ts';
import { rememberProductSlugChanges } from './product-slug-history.ts';
import { createProductCacheWriter } from './product-cache-writer.ts';
import { collectFeedEvidence, type FeedEvidence } from './feed-shadow-evidence.ts';

export type TmProduct = Record<string, any>;

type CacheFile = {
  ok: true;
  version: number;
  generated_at: string;
  total: number;
  woo_reported_total?: number;
  details_file?: string;
  runtime_compact?: boolean;
  products: TmProduct[];
};

type ProductsSyncResult = {
  cache: CacheFile;
  refreshed: boolean;
  warning?: string;
  sync?: Awaited<ReturnType<typeof fetchAllWooProducts>>;
  indexNow?: IndexNowResult;
};

const CACHE_VERSION = 4;
const LEGACY_CACHE_VERSION = 3;
const CACHE_DIR = TM_PRODUCT_CACHE_ROOT;
const CACHE_FILE = path.join(CACHE_DIR, "products.json");
const FALLBACK_CACHE_FILES = [
  CACHE_FILE,
  path.join(process.cwd(), "src", "data", "products-cache.json"),
  path.join(process.cwd(), "public", "data", "products-cache.json"),
  path.join(process.cwd(), "dist", "client", "data", "products-cache.json"),
  path.join(process.cwd(), "data", "products-cache.json"),
];
const MIN_SAFE_PRODUCTS = Number(env("WOO_SYNC_MIN_PRODUCTS") || 100);
// Pevný počet produktov nesmie zablokovať prvé načítanie katalógu.
// Ak WooCommerce pošle X-WP-Total, úplnosť kontrolujeme voči tomuto
// reálnemu počtu. Voliteľné minimum sa dá nastaviť v Coolify.
const EXPECTED_MIN_PRODUCTS = Math.max(0, Number(env("WOO_SYNC_EXPECTED_MIN_PRODUCTS") || 0));
const COMPLETENESS_RATIO = normalizedCompletenessRatio(env("WOO_SYNC_COMPLETENESS_RATIO") || 0.99);
const WOO_SYNC_PER_PAGE = Math.min(100, Math.max(10, Number(env("WOO_SYNC_PER_PAGE") || 100)));
const WOO_SYNC_TIMEOUT_MS = Math.min(60000, Math.max(8000, Number(env("WOO_SYNC_TIMEOUT_MS") || 25000)));
const WOO_SYNC_MAX_PAGES = Math.min(1000, Math.max(1, Number(env("WOO_SYNC_MAX_PAGES") || 500)));
const WOO_SYNC_PAGE_DELAY_MS = Math.min(2_000, Math.max(120, Number(env("WOO_SYNC_PAGE_DELAY_MS") || 250)));
const CACHE_TTL_MS = Math.max(5 * 60_000, Number(env("WOO_CACHE_TTL_MS") || 60 * 60_000));
const CACHE_FILE_STAT_INTERVAL_MS = Math.max(0, Number(env("WOO_CACHE_FILE_STAT_INTERVAL_MS") || 1_000));
const WOO_FIELDS = [
  "id",
  "status",
  "sku",
  "name",
  "slug",
  "price",
  "regular_price",
  "sale_price",
  "stock_quantity",
  "stock_status",
  "average_rating",
  "rating_count",
  "date_modified",
  "date_modified_gmt",
  "global_unique_id",
  "brands",
  "images",
  "description",
  "short_description",
  "categories",
  "tags",
  "attributes",
  "meta_data",
].join(",");

const globalStore = globalThis as typeof globalThis & {
  __TM_PRODUCTS_FILE_CACHE__?: CacheFile;
  __TM_PUBLIC_PRODUCTS_CACHE__?: CacheFile;
  __TM_PRODUCTS_LOOKUP_INDEX__?: {
    generatedAt: string;
    byId: Map<string, TmProduct>;
    bySlug: Map<string, TmProduct>;
  };
  __TM_PRODUCTS_SYNC_PROMISE__?: Promise<ProductsSyncResult>;
  __TM_PRODUCTS_WARM_PROMISE__?: Promise<void>;
  __TM_PRODUCTS_WARM_STARTED_AT__?: number;
  __TM_PRODUCTS_READ_PROMISE__?: Promise<CacheFile | null>;
  __TM_PRODUCT_DETAILS_CACHE__?: Map<string, TmProduct>;
  __TM_PRODUCTS_FILE_PATH__?: string;
  __TM_PRODUCTS_FILE_SIGNATURE__?: string;
  __TM_PRODUCTS_FILE_STAT_AT__?: number;
  __TM_PRODUCTS_API_RESULT_CACHE__?: Map<string, unknown>;
};

const filteredProductsCache = new WeakMap<TmProduct[], Map<string, TmProduct[]>>();
const FILTERED_PRODUCTS_CACHE_MAX = 250;

const TM_PRODUCT_PLACEHOLDER_IMAGE = "/images/tm-product-placeholder-box.jpg";
const TM_INK_PLACEHOLDER_IMAGE = "/images/tm-ink-placeholder-box.jpg";

const TM_TONER_GENERIC_IMAGE_PATTERNS = [
  "toner-coloriq-kompatible",
  "toner-coloriq-renovacie",
  "drum-compatible",
  "remanufactured-drum",
  "image-coming-soon",
  "no-image",
  "image-placeholder",
];

const TM_INK_GENERIC_IMAGE_PATTERNS = [
  "ink-remanufactured",
  "ink-remanufactured.png",
  "compatible-ink-coloriq",
  "compatible-ink-coloriq.png",
];

function normalizeImageName(value: unknown) {
  const raw = String(value || "").trim();
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }

  const fileName = decoded
    .split(/[?#]/)[0]
    .split(/[\/]/)
    .pop() || decoded;

  return fileName
    .toLowerCase()
    .replace(/\.(webp|avif|jpe?g|png)$/i, "")
    .replace(/-\d+x\d+$/i, "")
    .replace(/[_\s]+/g, "-")
    .trim();
}

function imageMatchesPattern(imageUrl: string, patterns: string[]) {
  const imageName = normalizeImageName(imageUrl);
  const normalizedUrl = normalizeImageName(String(imageUrl || "").toLowerCase());

  return patterns.some((pattern) => {
    const key = normalizeImageName(pattern);
    return imageName === key || imageName.includes(key) || normalizedUrl.includes(key);
  });
}

function isInkProduct(product: any) {
  const categoryText = Array.isArray(product?.categories)
    ? product.categories.map((cat: any) => `${cat?.name || ""} ${cat?.slug || ""}`).join(" ")
    : "";
  const attrText = Array.isArray(product?.attributes)
    ? product.attributes.map((attr: any) => `${attr?.name || ""} ${attr?.slug || ""} ${Array.isArray(attr?.options) ? attr.options.join(" ") : ""}`).join(" ")
    : "";
  const text = normalize(`${product?.name || ""} ${product?.slug || ""} ${product?.sku || ""} ${categoryText} ${attrText}`);
  return text.includes("atrament") || text.includes("ink") || text.includes("napln") || text.includes("naplne") || text.includes("kazeta") || text.includes("cartridge");
}

function normalizeProductImageUrl(value: unknown, product?: any) {
  const url = String(value || "").trim();
  const inkProduct = isInkProduct(product);
  if (!url) return inkProduct ? TM_INK_PLACEHOLDER_IMAGE : TM_PRODUCT_PLACEHOLDER_IMAGE;

  const normalizedUrl = normalizeImageName(url);
  const normalizedFull = String(url || "").toLowerCase();

  // Už nahradené lokálne obrázky nikdy neposielame späť cez generické pravidlá.
  if (normalizedUrl.includes("tm-ink-placeholder-box") || normalizedFull.includes("tm-ink-placeholder-box")) return TM_INK_PLACEHOLDER_IMAGE;
  if ((normalizedUrl.includes("tm-product-placeholder-box") || normalizedFull.includes("tm-product-placeholder-box")) && inkProduct) return TM_INK_PLACEHOLDER_IMAGE;
  if (normalizedUrl.includes("tm-product-placeholder-box") || normalizedFull.includes("tm-product-placeholder-box")) return TM_PRODUCT_PLACEHOLDER_IMAGE;

  // Atramentové ColorIQ placeholdery: stačí slovné spojenie kdekoľvek v URL/názve.
  if (
    normalizedUrl.includes("ink-remanufactured") ||
    normalizedFull.includes("ink-remanufactured") ||
    normalizedUrl.includes("compatible-ink-coloriq") ||
    normalizedFull.includes("compatible-ink-coloriq")
  ) {
    return TM_INK_PLACEHOLDER_IMAGE;
  }

  if (imageMatchesPattern(url, TM_INK_GENERIC_IMAGE_PATTERNS)) return TM_INK_PLACEHOLDER_IMAGE;
  if (imageMatchesPattern(url, TM_TONER_GENERIC_IMAGE_PATTERNS)) return TM_PRODUCT_PLACEHOLDER_IMAGE;
  return url;
}

function normalizeProductImages(images: unknown, product?: any) {
  const values = Array.isArray(images)
    ? images.map((img: any) => normalizeProductImageUrl(img?.src || img?.url || img, product)).filter(Boolean)
    : [];
  const unique = uniqueStrings(values, 1).filter(Boolean);
  if (unique.length) return unique;
  return [isInkProduct(product) ? TM_INK_PLACEHOLDER_IMAGE : TM_PRODUCT_PLACEHOLDER_IMAGE];
}


function env(name: string) {
  const buildEnv = (import.meta as ImportMeta & { env?: Record<string, unknown> }).env;
  return String(process.env[name] || buildEnv?.[name] || "").trim();
}

function getAuthHeader() {
  const key = env("WOO_CONSUMER_KEY");
  const secret = env("WOO_CONSUMER_SECRET");
  return `Basic ${Buffer.from(`${key}:${secret}`, "utf8").toString("base64")}`;
}

export function stripHtml(html: unknown) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalize(value: unknown) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function compactKey(value: unknown) {
  return normalize(value).replace(/[^a-z0-9]/g, "");
}

function cleanPrice(value: unknown) {
  const number = Number(String(value || "0").replace(",", "."));
  return Number.isFinite(number) ? number : 0;
}

function uniqueStrings(values: string[], minLength = 3) {
  const seen = new Set<string>();
  const out: string[] = [];
  values.forEach((value) => {
    const clean = String(value || "").replace(/\s+/g, " ").trim();
    if (!clean || clean.length < minLength) return;
    const key = compactKey(okiModelIdentity(clean));
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  });
  return out;
}


function cleanAttributeName(value: unknown) {
  return String(value || "")
    .replace(/^pa[_-]/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanAttributeValue(value: unknown) {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    const obj = value as any;
    return cleanAttributeValue(obj.name ?? obj.label ?? obj.value ?? obj.option ?? obj.title ?? "");
  }
  return String(value)
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeWooAttributeName(value: unknown) {
  return compactKey(cleanAttributeName(value));
}

function normalizeAttributeValues(value: unknown): string[] {
  if (Array.isArray(value)) return uniqueStrings(value.map(cleanAttributeValue).filter(Boolean), 1);
  const clean = cleanAttributeValue(value);
  if (!clean) return [];
  return uniqueStrings(clean.split(/\s*[,;|]\s*/).map(cleanAttributeValue).filter(Boolean), 1);
}

function extractWooAttributes(product: any) {
  const out: Array<{
    id?: number;
    name: string;
    slug: string;
    values: string[];
    value: string;
    options?: string[];
    visible?: boolean;
    variation?: boolean;
  }> = [];
  const seen = new Set<string>();
  const attributes = Array.isArray(product?.attributes) ? product.attributes : [];

  attributes.forEach((attribute: any) => {
    const name = cleanAttributeName(attribute?.name || attribute?.slug || "");
    if (!name) return;
    const values = normalizeAttributeValues(attribute?.options ?? attribute?.option ?? attribute?.value);
    if (!values.length) return;
    const slug = normalizeWooAttributeName(attribute?.slug || name);
    const key = `${slug}:${values.map(value => compactKey(okiModelIdentity(value))).join('|')}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      id: attribute?.id,
      name,
      slug,
      values,
      value: values.join(", "),
      options: values,
      visible: attribute?.visible,
      variation: attribute?.variation,
    });
  });

  return out;
}

function attributeNameMatches(attribute: { name: string; slug: string }, aliases: string[]) {
  const name = normalizeWooAttributeName(attribute.name);
  const slug = normalizeWooAttributeName(attribute.slug);
  return aliases.some((alias) => {
    const key = compactKey(alias);
    return name === key || slug === key || name.includes(key) || slug.includes(key);
  });
}

function getWooAttributeValue(attributes: ReturnType<typeof extractWooAttributes>, aliases: string[]) {
  const found = attributes.find((attribute) => attributeNameMatches(attribute, aliases));
  return found?.value || "";
}

function getExactWooAttributeValue(attributes: ReturnType<typeof extractWooAttributes>, aliases: string[]) {
  const keys = new Set(aliases.map(compactKey));
  const found = attributes.find((attribute) => (
    keys.has(normalizeWooAttributeName(attribute.name))
    || keys.has(normalizeWooAttributeName(attribute.slug))
  ));
  return found?.value || "";
}

function getWooMetaValue(product: any, aliases: string[]) {
  const keys = new Set(aliases.map(compactKey));
  const meta = Array.isArray(product?.meta_data) ? product.meta_data : [];
  const found = meta.find((item: any) => keys.has(compactKey(item?.key || "")));
  return cleanAttributeValue(found?.value);
}

function normalizeWooColor(value: string) {
  const text = normalize(value);
  const compact = compactKey(value);
  if (!text) return "";
  if (compact === "k" || text.includes("black") || text.includes("cierna") || text.includes("čierna")) return "Čierna";
  if (compact === "c" || text.includes("cyan") || text.includes("azurov") || text.includes("azúrov")) return "Azúrová";
  if (compact === "m" || text.includes("magenta") || text.includes("purpurov")) return "Purpurová";
  if (compact === "y" || text.includes("yellow") || text.includes("zlta") || text.includes("žlta") || text.includes("zlt") || text.includes("žlt")) return "Žltá";
  if (text.includes("cmyk") || text.includes("multipack") || /^(c|m|y|k){2,}$/i.test(compact)) return value.toUpperCase();
  return value;
}

function normalizeWooCapacity(value: string) {
  const clean = cleanAttributeValue(value);
  if (!clean) return "";
  const lower = normalize(clean);
  if (/\b(stran|strán|pages?|ml)\b/i.test(clean)) return clean;
  if (/^\d[\d\s.,]*$/.test(clean)) return `${clean.replace(/\s+/g, " ").trim()} strán`;
  if (lower.includes("stran") || lower.includes("page")) return clean;
  return clean;
}

function normalizeWooPageYield(value: string, allowBareNumber = false) {
  const clean = cleanAttributeValue(value);
  if (!clean) return "";
  // Objem atramentu ani hmotnosť prášku nie sú počet vytlačených strán.
  if (/\b(ml|cl|dl|lit(?:er|re|ra|rov|re)?|g|kg)\b/i.test(clean)) return "";
  if (/\b(stran|strán|pages?)\b/i.test(clean)) return clean;
  if (allowBareNumber && /^\d[\d\s.,]*$/.test(clean)) return `${clean.replace(/\s+/g, " ").trim()} strán`;
  return "";
}

const DEFAULT_WARRANTY = "24 mesiacov";

function isMissingValue(value: unknown) {
  const normalized = normalize(String(value || ""));
  return !normalized || normalized === "neuvedene" || normalized === "neuvedena" || normalized === "n/a" || normalized === "na" || normalized === "nezname" || normalized === "neznamy" || normalized === "null" || normalized === "undefined";
}

function normalizeWooWarranty(value: string) {
  const clean = cleanAttributeValue(value);
  if (isMissingValue(clean)) return DEFAULT_WARRANTY;
  return clean;
}

export function normalizeDescriptionWarranty(html: unknown, warranty: unknown) {
  const source = String(html || "");
  const canonical = normalizeWooWarranty(String(warranty || ""));
  if (!source || !canonical) return source;

  // Popis dodávateľa môže obsahovať starší marketingový údaj, hoci kanonický
  // atribút produktu už uvádza inú záruku. Upravujeme iba hodnotu priamo pri
  // slove záruka; ostatné čísla a obsah popisu zostávajú nedotknuté.
  return source
    .replace(/(záruk(?:a|y|e|u|ou)?\s*(?::|je|v trvaní)?\s*)(\d+\s*(?:mesiacov|mesiace|mesiac|mes\.?))/giu, `$1${canonical}`)
    .replace(/((?:predĺžená|predĺženej|predĺženú)\s+záruk(?:a|y|e|u|ou)?\s*)(\d+\s*(?:mesiacov|mesiace|mesiac|mes\.?))/giu, `$1${canonical}`);
}

function ensureDefaultWarrantyAttribute(attributes: ReturnType<typeof extractWooAttributes>) {
  const result = attributes.map((attribute) => ({ ...attribute }));
  const warranty = result.find((attribute) => normalize(attribute.name).replace(/[^a-z0-9]+/g, "") === "zaruka" || normalize(attribute.name).replace(/[^a-z0-9]+/g, "") === "warranty");

  if (warranty) {
    if (isMissingValue(warranty.value)) warranty.value = DEFAULT_WARRANTY;
    if (Array.isArray(warranty.options)) {
      warranty.options = warranty.options.length ? warranty.options.map((option: unknown) => isMissingValue(option) ? DEFAULT_WARRANTY : String(option)) : [DEFAULT_WARRANTY];
    }
    return result;
  }

  result.push({
    id: 0,
    name: "Záruka",
    slug: "zaruka",
    values: [DEFAULT_WARRANTY],
    value: DEFAULT_WARRANTY,
    options: [DEFAULT_WARRANTY],
  });
  return result;
}

function wooAttributeText(attributes: ReturnType<typeof extractWooAttributes>) {
  return attributes.map((attribute) => `${attribute.name} ${attribute.value}`).join(" ");
}

function cleanupPrinterCandidate(value: string) {
  return String(value || "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .replace(/^[\s:–—\-]+/, "")
    .replace(/^(toner|kazeta|náplň|napln|cartridge|produkt|spotrebný materiál)\s+(je\s+)?(kompatibiln[ýáéy]|vhodn[ýáéy])\s+(s|pre)\s+(tlačiarňami|tlaciarnami|tlačiarne|tlaciarne|printermi|printers?)?\s*/i, "")
    .replace(/^(kompatibiln[éey]|kompatibilne|vhodn[éey]|vhodne|určen[éey]|urcene|pre|modely|tlačiarne|tlaciarne|printers?|models?)\s*:?-?\s*/i, "")
    .replace(/\s*(a\s+ďalšie|a\s+dalsie|a\s+iné|a\s+ine|and\s+other).*$/i, "")
    .replace(/[.。]+$/g, "")
    .trim();
}

function looksLikePrinterModel(value: string) {
  const text = cleanupPrinterCandidate(value);
  if (text.length < 4 || text.length > 90) return false;
  if (!/\d/.test(text)) return false;
  if (/\b(toner|kazeta|náplň|napln|cartridge|produkt|strán|stran|pages|záruka|zaruka|skladom|kompatibiln[ýáéy])\b/i.test(text)) return false;
  return /\b(HP|Brother|Canon|Epson|Xerox|Samsung|Lexmark|Dell|Kyocera|OKI|Ricoh|Konica|Minolta|Utax|Panasonic|Toshiba|LaserJet|OfficeJet|DeskJet|PIXMA|i-SENSYS|DCP|MFC|HL|WorkForce|EcoTank|Expression)\b/i.test(text) || /\b[A-Z]{1,5}[- ]?[A-Z]?\d{2,5}[A-Z0-9-]*\b/.test(text);
}

function extractKnownPrinterModels(value: unknown) {
  const text = cleanupPrinterCandidate(stripHtml(String(value || "")));
  if (!text) return [];
  const matches: string[] = [];
  const patterns = [
    /\bHP\s+(?:Color\s+LaserJet|LaserJet|OfficeJet|DeskJet|PageWide|Photosmart|ENVY|Neverstop|MFP|Pro)\s+[A-Z0-9][A-Z0-9\s\-]*\d[A-Z0-9\s\-]*/gi,
    /\bBrother\s+(?:DCP|MFC|HL|FAX|PT)[\s\-]?[A-Z0-9][A-Z0-9\-]*\d[A-Z0-9\-]*/gi,
    /\bCanon\s+(?:PIXMA|i-SENSYS|imageCLASS|MAXIFY|LBP|MF|MG|TS|TR|IP|MP)\s*[A-Z0-9][A-Z0-9\s\-]*\d[A-Z0-9\-]*(?:\s+II\b)?/gi,
    /\bEpson\s+(?:EcoTank|WorkForce|Expression|Stylus|SureColor|XP|WF|ET|L)\s*[A-Z0-9][A-Z0-9\s\-]*\d[A-Z0-9\-]*/gi,
    /\b(?:Xerox|Samsung|Lexmark|Dell|Kyocera|OKI|Ricoh|Utax|Toshiba|Panasonic)\s+[A-Z0-9][A-Z0-9\s\-]*\d[A-Z0-9\-]*/gi,
  ];
  patterns.forEach((pattern) => {
    for (const match of text.matchAll(pattern)) {
      const clean = cleanupPrinterCandidate(match[0]).replace(/\s{2,}/g, " ").replace(/\s*,\s*$/g, "").trim();
      if (clean) matches.push(clean);
    }
  });
  if (matches.length > 0) return matches;
  return text
    .split(/[\n;|]+|,(?=\s*(?:HP|Brother|Canon|Epson|Xerox|Samsung|Lexmark|Dell|Kyocera|OKI|Ricoh|Konica|Minolta|Utax|Panasonic|Toshiba))/i)
    .map(cleanupPrinterCandidate)
    .filter(looksLikePrinterModel);
}

function isDevelopProductName(value: unknown) {
  return /^develop\b/i.test(String(value || "").trim());
}

function cleanupKonicaPrinterLabels(values: string[]) {
  // A list of verified printer labels must not index a full explanatory sentence
  // or a slash-joined pair as a third, synthetic printer.
  return uniqueStrings(values.flatMap(value => {
    const text = normalize(value);
    if (/\b(?:je|su)\s+(?:kompatibiln\w+|vhodn\w+)\s+(?:s|pre)\b/.test(text) && /\bkonica\s+minolta\b/.test(text)) return [];
    return value.split(/\s+\/\s+(?=Konica\s+Minolta\b)/i);
  })).slice(0, 80);
}

// Only these verified Woo cards must ignore the conflicting legacy aliases.
const EXACT_KONICA_MODEL_CARDS = new Map<number, string>([
  [38333, "027987"], // IU-P18
  [40813, "026004"], // TN-712
  [40865, "008987"], // DR210
]);

function extractPrinters(product: any, wooAttributes: ReturnType<typeof extractWooAttributes>) {
  if (EXACT_KONICA_MODEL_CARDS.get(Number(product.id)) === String(product.sku || "").trim()
    && /^Konica\s+Minolta\b/i.test(String(product.name || "").trim())) {
    const authoritative = getExactWooAttributeValue(wooAttributes, ["Model tlačiarne"]);
    const labels = normalizeAttributeValues(authoritative);
    if (labels.length && labels.every(label => /^Konica\s+Minolta\s+bizhub\s+(?:PRO\s+)?C?\d{2,5}[A-Z0-9]*$/i.test(label))) {
      return labels.slice(0, 80);
    }
  }
  // Free-text extraction would also add truncated aliases from the duplicated
  // metadata (e.g. ES5162 LP → ES5162). Prefer Woo's individual model labels.
  const models = getExactWooAttributeValue(wooAttributes, ["Model tlačiarne"])
    || getWooMetaValue(product, ["_ciq_printer_models"]);
  if (isDevelopProductName(product.name)) {
    const terms = getExactWooAttributeValue(wooAttributes, ["Model tlačiarne"]);
    // Only the exact DEVELOP terms in Woo, not legacy Konica-equivalent
    // metadata sharing an OEM family. In particular retain the i/e suffix.
    return uniqueStrings(normalizeAttributeValues(terms)
      .filter(value => /^DEVELOP\s+ineo(?:\s*\+)?\s+[a-z]*\d+[a-z0-9-]*$/i.test(value))).slice(0, 80);
  }
  if (/^OKI\s/i.test(models)) {
    const labels = normalizeAttributeValues(models);
    if (labels.length && labels.every(isOkiModel)) return labels;
  }

  const values: string[] = [];
  const pushFrom = (value: unknown) => values.push(...extractKnownPrinterModels(value));
  const isSeriesField = (name: string) => /(?:^|[\s_-])(?:seria|serie|series|rada)(?:$|[\s_-])|printer_?series|seriatlaciarne/.test(name);
  const attributes = Array.isArray(product.attributes) ? product.attributes : [];
  attributes.forEach((attribute: any) => {
    const name = normalize(attribute?.name);
    if (isSeriesField(name)) return;
    if (!/kompat|compat|tla\w*iar|tlaciar|printer|model|zariaden/.test(name)) return;
    if (Array.isArray(attribute?.options)) attribute.options.forEach(pushFrom);
    else if (attribute?.option) pushFrom(attribute.option);
  });
  const meta = Array.isArray(product.meta_data) ? product.meta_data : [];
  meta.forEach((item: any) => {
    const key = normalize(item?.key);
    if (isSeriesField(key)) return;
    if (!/kompat|compat|tla\w*iar|tlaciar|printer|model|zariaden/.test(key)) return;
    if (Array.isArray(item?.value)) {
      item.value.forEach((entry: unknown) => {
        if (typeof entry === "object" && entry !== null) pushFrom((entry as any).name || (entry as any).title || (entry as any).model || JSON.stringify(entry));
        else pushFrom(entry);
      });
    } else pushFrom(item?.value);
  });
  return cleanupKonicaPrinterLabels(values);
}

function detectType(product: any) {
  const types = {
    compatible: { key: "compatible", label: "KOMPATIBILNÝ", detailLabel: "Kompatibilný spotrebný materiál", note: "Overená alternatíva", icon: "puzzle" },
    original: { key: "original", label: "ORIGINÁL", detailLabel: "Originálny spotrebný materiál", note: "Originálny produkt výrobcu", icon: "shield" },
    renovated: { key: "renovated", label: "RENOVOVANÝ", detailLabel: "Renovovaný spotrebný materiál", note: "Ekologicky renovovaný produkt", icon: "recycle" },
  } as const;
  type Kind = keyof typeof types;
  const knownType = (value: unknown): Kind | "" => {
    const text = normalize(value).replace(/[^a-z]/g, "");
    if (["compatible", "kompatibilne", "kompatibilny", "kompatibilna", "alternativne", "alternativny"].includes(text)) return "compatible";
    if (["original", "originalne", "originalny", "originalna", "originaly", "genuine"].includes(text)) return "original";
    if (["renovated", "renovovane", "renovovany", "renovovana", "repasovane", "repasovany", "remanufactured", "refurbished"].includes(text)) return "renovated";
    return "";
  };
  const attributes = extractWooAttributes(product);
  for (const field of ["Typ spotrebného materiálu", "Typ spotrebneho materialu", "Consumable type", "Typ produktu", "Product type"]) {
    const kind = knownType(getExactWooAttributeValue(attributes, [field]));
    if (kind) return types[kind];
  }
  for (const field of ["_ciq_consumable_type", "_ciq_product_type", "_ciq_custom_label_2"]) {
    const kind = knownType(getWooMetaValue(product, [field]));
    if (kind) return types[kind];
  }
  const namedType = (value: unknown): Kind | "" => {
    const text = normalize(value);
    if (/\b(?:renovovan\w*|repasovan\w*|remanufactured|refurbished)\b/.test(text)) return "renovated";
    if (/\b(?:kompatibiln\w*|alternativn\w*|compatible)\b/.test(text)) return "compatible";
    if (/\b(?:original\w*|genuine)\b/.test(text)) return "original";
    return "";
  };
  const nameKind = namedType(product.name);
  if (nameKind) return types[nameKind];
  for (const taxonomy of [product.categories, product.tags]) {
    const kinds = new Set<Kind>();
    if (Array.isArray(taxonomy)) taxonomy.forEach((item: any) => {
      const kind = namedType(item?.name || item?.slug || "");
      if (kind) kinds.add(kind);
    });
    if (kinds.size === 1) return types[[...kinds][0]];
  }
  // Text typu „Kompatibilné tlačiarne“ je bežný aj pri origináloch a renováciách.
  // Popis ani zoznam tlačiarní preto nikdy neurčujú obchodný typ produktu.
  return { key: "product", label: "PRODUKT", detailLabel: "Spotrebný materiál", note: "Spotrebný materiál", icon: "dot" };
}

function detectColor(product: any) {
  // A shared drum may list separate black and colour yields. These are not its colour.
  const text = isStandaloneDrum(product) ? normalize(product.name)
    : normalize(`${product.name || ""} ${stripHtml(product.short_description || product.description || "")}`);
  if (text.includes("black") || text.includes("cierna") || text.includes("čierna")) return "Čierna";
  if (text.includes("cyan") || text.includes("azurov") || text.includes("azúrov")) return "Azúrová";
  if (text.includes("magenta") || text.includes("purpurov")) return "Purpurová";
  if (text.includes("yellow") || text.includes("zlt") || text.includes("žlt")) return "Žltá";
  if (text.includes("cmyk") || text.includes("multipack")) return "CMYK";
  return "";
}

function isMissingAttribute(value: unknown) {
  const text = normalize(value);
  return !text || text === "neuvedene" || text === "neuvedena" || text === "n/a" || text === "nezname" || text === "neznamy";
}

function normalizeStrictOemCode(raw: string) {
  let code = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length < 4) return "";

  // Slovné farby v názvoch typu "TN-426 Black" nepatria do OEM.
  code = code.replace(/(BLACK|CYAN|MAGENTA|YELLOW|CIERNA|AZUROVA|PURPUROVA|ZLTA)$/i, "");

  // Jednopísmenové farebné koncovky pri toneroch/kazetách sa považujú za rovnakú OEM sériu:
  // TN-426K / TN-426C / TN-426M / TN-426Y -> TN426.
  // Dôležité: XL/XXL sa NESMIE odstraňovať, aby sa TN-426 a TN-426XL nemiešali.
  if (/^(TN|DR|LC|CLI|PGI|PG|CL|CRG|CF|CE|W|Q|TK|MLT|CLT|T)\d{2,6}[KCMY]$/.test(code)) {
    code = code.slice(0, -1);
  }

  return code.length >= 4 ? code.toLowerCase() : "";
}

function extractStrictOemKeys(value: unknown) {
  const source = String(value || "").toUpperCase();
  const keys: string[] = [];

  // Iba reálne OEM kódy, nie názvy tlačiarní/modely typu HL-L8360CDW.
  const patterns = [
    /\b(?:TN|DR|LC|CLI|PGI|PG|CL|CRG|CF|CE|W|Q|TK|MLT|CLT|T)[\s-]*\d{2,6}(?:[\s-]*(?:[A-Z]{1,3}|BLACK|CYAN|MAGENTA|YELLOW|CIERNA|AZUROVA|PURPUROVA|ZLTA))?\b/g,
    /\b(?:C13T|C13S)\d{4,12}\b/g,
  ];

  patterns.forEach((pattern) => {
    for (const match of source.matchAll(pattern)) {
      const key = normalizeStrictOemCode(match[0]);
      if (key) keys.push(key);
    }
  });

  return uniqueStrings(keys, 4).slice(0, 6);
}

function productOemKeys(product: TmProduct) {
  // Prísne len názov + SKU. Nepoužívame search_text ani kompatibilné tlačiarne,
  // lebo tam sú často modely tlačiarní a texty, ktoré by spojili nesúvisiace produkty.
  return extractStrictOemKeys(`${product.name || ""} ${product.sku || ""}`);
}

function mergeSearchText(product: TmProduct) {
  product.search_text = normalize(`${product.search_text || ""} ${product.color || ""} ${product.capacity || ""} ${product.yield || ""} ${(product.compatible_printers || []).join(" ")}`);
}

function selectRelatedProducts(product: TmProduct, byOem: Map<string, TmProduct[]>) {
  const related = new Map<string, TmProduct>();
  productOemKeys(product).forEach((key) => {
    (byOem.get(key) || []).forEach((item) => {
      if (item.id !== product.id && isDevelopProductName(item.name) === isDevelopProductName(product.name)) related.set(String(item.id || item.slug || item.name), item);
    });
  });
  return [...related.values()];
}

function bestRelatedValue(product: TmProduct, related: TmProduct[], field: "capacity" | "yield" | "page_yield") {
  const productColor = normalize(product.color || product.farba || "");
  const productType = product.product_type_key || "";
  const candidates = related
    .map((item) => {
      const value = item[field] || item.capacity || item.yield || item.page_yield || "";
      if (isMissingAttribute(value)) return null;
      let score = 0;
      const itemColor = normalize(item.color || item.farba || "");
      if (productColor && itemColor === productColor) score += 1000;
      if (productType && item.product_type_key === productType) score += 200;
      const printerCount = Array.isArray(item.compatible_printers) ? item.compatible_printers.length : 0;
      if (printerCount > 0 && printerCount <= 20) score += 50;
      if (printerCount > 20) score -= 200;
      return { value: String(value), score };
    })
    .filter(Boolean) as Array<{ value: string; score: number }>;

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.value || "";
}

function bestRelatedPrinters(product: TmProduct, related: TmProduct[]) {
  const productColor = normalize(product.color || product.farba || "");
  const productType = product.product_type_key || "";
  const candidates = related
    .map((item) => {
      const printers = Array.isArray(item.compatible_printers) ? item.compatible_printers : Array.isArray(item.printers) ? item.printers : [];
      const cleanPrinters = uniqueStrings(printers.map(String).filter(Boolean)).slice(0, 30);
      if (!cleanPrinters.length || cleanPrinters.length > 20) return null;

      let score = 0;
      const itemColor = normalize(item.color || item.farba || "");
      if (productColor && itemColor === productColor) score += 1000;
      if (productType && item.product_type_key === productType) score += 200;
      // Uprednostni konkrétny zdroj s menším počtom modelov, nie spájanie všetkého dokopy.
      if (cleanPrinters.length <= 10) score += 100;
      if (cleanPrinters.length > 20) score -= 500;
      score -= cleanPrinters.length;

      return { printers: cleanPrinters, score };
    })
    .filter(Boolean) as Array<{ printers: string[]; score: number }>;

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.printers || [];
}


function enrichProductsFromRelated(products: TmProduct[], buildSearchText = true) {
  const byOem = new Map<string, TmProduct[]>();

  products.forEach((product) => {
    productOemKeys(product).forEach((key) => {
      const list = byOem.get(key) || [];
      list.push(product);
      byOem.set(key, list);
    });
  });

  products.forEach((product) => {
    if (isMissingAttribute(product.color || product.farba)) {
      const color = detectColor(product);
      if (color) {
        product.color = color;
        product.farba = color;
      }
    }

    const related = selectRelatedProducts(product, byOem);
    if (!related.length) {
      if (buildSearchText) mergeSearchText(product);
      return;
    }

    if (isMissingAttribute(product.capacity || product.kapacita || product.yield || product.page_yield)) {
      const capacity = bestRelatedValue(product, related, "capacity");
      if (capacity) {
        product.capacity = capacity;
        product.kapacita = capacity;
        product.yield = capacity;
        const relatedPageYield = normalizeWooPageYield(capacity);
        if (relatedPageYield) product.page_yield = relatedPageYield;
      }
    }

    const currentPrinters = Array.isArray(product.compatible_printers) ? product.compatible_printers : [];
    if (!currentPrinters.length && !isDevelopProductName(product.name)) {
      const printers = bestRelatedPrinters(product, related);
      if (printers.length) {
        product.compatible_printers = printers;
        product.printers = printers;
      }
    }

    if (buildSearchText) mergeSearchText(product);
  });

  return products;
}

function typeRank(key: string) {
  if (key === "compatible") return 0;
  if (key === "original") return 1;
  if (key === "renovated") return 2;
  return 3;
}

export function sortProducts(products: TmProduct[]) {
  return [...products].sort((a, b) => {
    const rank = typeRank(a.product_type_key) - typeRank(b.product_type_key);
    if (rank !== 0) return rank;
    const supply = compatibleSupplyRank(a) - compatibleSupplyRank(b);
    if (supply !== 0) return supply;
    const stockA = a.stock_status === "instock" ? 0 : 1;
    const stockB = b.stock_status === "instock" ? 0 : 1;
    if (stockA !== stockB) return stockA - stockB;
    return String(a.name || "").localeCompare(String(b.name || ""), "sk");
  });
}

function pageYieldFromTitle(name: unknown) {
  // A single, explicitly labelled page count at the end of older Sharp titles.
  const sharp = /^SHARP originál toner MX-61GT[BCM]B [^()]+\((12000|20000) str\.\)$/i.exec(String(name));
  if (sharp) return Number(sharp[1]).toLocaleString("sk-SK").replace(/\u00a0/g, " ") + " strán";
  if (!/\b(?:stran(?:a|y|ok)?|pages?)\b/i.test(normalize(name))) return '';
  const pages = parsePageYieldValue(name);
  return pages === null ? '' : `${pages.toLocaleString('sk-SK').replace(/\u00a0/g, ' ')} strán`;
}

function fillMissingPageYield(product: TmProduct) {
  const capacity = product.capacity || product.kapacita || product.yield || '';
  const pageYield = product.page_yield || normalizeWooPageYield(capacity) || pageYieldFromTitle(product.name);
  if (!pageYield) return;
  if (isMissingValue(capacity)) product.capacity = pageYield;
  if (isMissingValue(product.page_yield)) product.page_yield = pageYield;
  if (isMissingValue(product.yield_pages)) product.yield_pages = pageYield;
}

// CE285AD is two identical black cartridges. Woo's old scalar can be per cartridge.
// Keep the full label for display and derive the denominator only from an explicit pack.
export function hp85PackPages(name: unknown, label: unknown): number {
  if (!/^HP\s+(?:85A\s*\/\s*)?CE285AD\b/i.test(String(name))) return 0;
  const per = String(label).match(/^\s*2\s*[×x*]\s*([1-9]\d*(?:\s\d{3})*)\s*(?:strán|stran|pages?)\s*$/i);
  const pages = per && parsePageYieldValue(per[1]);
  return pages ? pages * 2 : 0;
}

export function mapProduct(product: any, options: { includeSearchText?: boolean } = {}): TmProduct {
  const type = detectType(product);
  const wooAttributes = ensureDefaultWarrantyAttribute(extractWooAttributes(product));
  const warrantyValue = normalizeWooWarranty(getWooAttributeValue(wooAttributes, ["Záruka", "Zaruka", "Warranty"]));
  const description = normalizeDescriptionWarranty(product.description, warrantyValue);
  const shortDescription = normalizeDescriptionWarranty(product.short_description, warrantyValue);
  const compatibility = { id: product.id, sku: product.sku, name: product.name, compatible_printers: extractPrinters(product, wooAttributes), compatibility_source: '' };
  fillVerifiedCompatibility(compatibility);
  const compatiblePrinters = compatibility.compatible_printers;
  const attributeCapacity = normalizeWooCapacity(getWooAttributeValue(wooAttributes, ["Kapacita", "Výťažnosť", "Vytaznost", "Počet strán", "Pocet stran", "Page yield", "Yield", "Pages", "Objem", "ML"]));
  const attributePageYield = normalizeWooPageYield(getWooAttributeValue(wooAttributes, ["Výťažnosť", "Vytaznost", "Počet strán", "Pocet stran", "Page yield", "Yield", "Pages"]), true)
    || normalizeWooPageYield(getWooAttributeValue(wooAttributes, ["Kapacita"]));
  const metaPageYield = normalizeWooPageYield(getWooMetaValue(product, ["_ciq_yield_pages", "ciq_yield_pages", "yield_pages"]), true);
  const hpPackPages = hp85PackPages(product.name, attributePageYield);
  // For Konica Minolta the explicitly maintained per-card yield is authoritative
  // over older import metadata (e.g. 8,000 => 6,000 in the shopping panel).
  const canonicalPageYield = /^konica\s+minolta\b/i.test(String(product.name || "").trim()) && attributePageYield
    ? attributePageYield : metaPageYield || attributePageYield;
  const titlePageYield = !attributePageYield && !metaPageYield ? pageYieldFromTitle(product.name) : '';
  const categories = Array.isArray(product.categories) ? product.categories.map((cat: any) => ({ id: cat.id, name: cat.name, slug: cat.slug })) : [];
  const tagText = Array.isArray(product.tags) ? product.tags.map((tag: any) => `${tag.name || ""} ${tag.slug || ""}`).join(" ") : "";
  const categoryText = categories.map((cat: any) => `${cat.name || ""} ${cat.slug || ""}`).join(" ");
  // Import search text is rebuilt once from the final canonical fields.
  // Do not allocate a full HTML/attribute-derived copy for every Woo page.
  const searchableText = options.includeSearchText === false ? '' : normalize(`${product.name || ""} ${product.sku || ""} ${categoryText} ${tagText} ${wooAttributeText(wooAttributes)} ${stripHtml(`${shortDescription}\n${description}`)} ${compatiblePrinters.join(" ")}`);
  const normalizedImages = normalizeProductImages(product.images, product);
  const primaryImage = normalizedImages[0] || TM_PRODUCT_PLACEHOLDER_IMAGE;
  const taxonomyBrand = Array.isArray(product.brands)
    ? cleanAttributeValue(product.brands.find((brand: any) => brand?.name)?.name)
    : "";
  const productBrand = taxonomyBrand
    || getExactWooAttributeValue(wooAttributes, [
      "Značka produktu",
      "Znacka produktu",
      "Výrobca produktu",
      "Vyrobca produktu",
      "Product brand",
      "Product manufacturer",
    ])
    || getWooMetaValue(product, ["product_brand", "_product_brand", "manufacturer_brand"]);
  const gtin = cleanAttributeValue(product.global_unique_id)
    || getExactWooAttributeValue(wooAttributes, ["GTIN", "EAN", "UPC"])
    || getWooMetaValue(product, [
      "gtin",
      "_gtin",
      "ean",
      "_ean",
      "_alg_ean",
      "_wpm_gtin_code",
      "_wc_gla_gtin",
      "_global_unique_id",
    ]);
  const mpn = getExactWooAttributeValue(wooAttributes, [
    "MPN",
    "Manufacturer Part Number",
    "Kód výrobcu produktu",
    "Kod vyrobcu produktu",
  ]) || getWooMetaValue(product, ["mpn", "_mpn", "manufacturer_part_number"]);
  // GPSR údaje musia pochádzať z katalógu. Neodvodzujeme ich zo značky
  // tlačiarne ani ich nenahrádzame všeobecným textom výrobcu tonerov.
  const manufacturerName = getExactWooAttributeValue(wooAttributes, [
    "Výrobca produktu",
    "Product manufacturer",
    "GPSR výrobca",
    "GPSR manufacturer",
  ]) || getWooMetaValue(product, [
    "gpsr_manufacturer_name",
    "product_manufacturer_name",
    "manufacturer_name",
  ]);
  const manufacturerAddress = getExactWooAttributeValue(wooAttributes, [
    "Adresa výrobcu",
    "Manufacturer address",
    "GPSR adresa výrobcu",
  ]) || getWooMetaValue(product, [
    "gpsr_manufacturer_address",
    "product_manufacturer_address",
    "manufacturer_address",
  ]);
  const manufacturerContact = getExactWooAttributeValue(wooAttributes, [
    "Kontakt výrobcu",
    "E-mail výrobcu",
    "Manufacturer contact",
    "Manufacturer email",
  ]) || getWooMetaValue(product, [
    "gpsr_manufacturer_contact",
    "gpsr_manufacturer_email",
    "manufacturer_contact",
    "manufacturer_email",
  ]);
  const euResponsiblePerson = getExactWooAttributeValue(wooAttributes, [
    "Zodpovedná osoba EÚ",
    "Zodpovedný hospodársky subjekt EÚ",
    "EU responsible person",
    "EU responsible economic operator",
  ]) || getWooMetaValue(product, [
    "gpsr_eu_responsible_person",
    "eu_responsible_person",
    "responsible_person_eu",
  ]);
  const safetyInformation = getExactWooAttributeValue(wooAttributes, [
    "Bezpečnostné informácie",
    "Bezpečnostné upozornenie",
    "Safety information",
    "Safety warning",
    "Upozornenie",
  ]) || getWooMetaValue(product, [
    "gpsr_safety_information",
    "product_safety_information",
    "safety_information",
    "safety_warning",
  ]);
  return applyDrumColorRule({
    id: product.id,
    sku: product.sku || "",
    name: product.name || "",
    slug: product.slug || "",
    price: cleanPrice(product.price),
    regular_price: cleanPrice(product.regular_price),
    sale_price: cleanPrice(product.sale_price),
    stock_quantity: product.stock_quantity ?? null,
    stock_status: product.stock_status || "",
    average_rating: Number(product.average_rating) || 0,
    rating_count: Number(product.rating_count) || 0,
    date_modified: product.date_modified || "",
    date_modified_gmt: product.date_modified_gmt || "",
    gtin,
    mpn,
    product_brand: productBrand,
    cartridge_brand: getExactWooAttributeValue(wooAttributes, ["Značka náplne", "Cartridge brand"])
      || getWooMetaValue(product, ["tm_cartridge_brand", "manufacturer_brand"]),
    cartridge_gtin: getExactWooAttributeValue(wooAttributes, ["GTIN náplne", "EAN náplne", "Cartridge GTIN"])
      || getWooMetaValue(product, ["tm_cartridge_gtin"]),
    cartridge_mpn: getExactWooAttributeValue(wooAttributes, ["MPN náplne", "Cartridge MPN"])
      || getWooMetaValue(product, ["tm_cartridge_mpn"]),
    manufacturer_name: manufacturerName,
    manufacturer_address: manufacturerAddress,
    manufacturer_contact: manufacturerContact,
    eu_responsible_person: euResponsiblePerson,
    safety_information: safetyInformation,
    image: primaryImage,
    images: normalizedImages.length ? normalizedImages : [TM_PRODUCT_PLACEHOLDER_IMAGE],
    detail_url: `/produkt/${product.slug || product.id}`,
    description_html: description,
    short_description_html: shortDescription,
    description: stripHtml(shortDescription || description || ""),
    seo_description: getWooMetaValue(product, ["metadescription"]),
    product_type_key: type.key,
    product_type_label: type.label,
    product_type_detail_label: type.detailLabel,
    product_type_note: type.note,
    product_type_icon: type.icon,
    catalog_chip: getExactWooAttributeValue(wooAttributes.filter(a => a.visible !== false), ['Čip', 'Chip']),
    catalog_chip_evidence: deriveChipEvidence({
      name: product.name, product_type_key: type.key,
      catalog_chip: getExactWooAttributeValue(wooAttributes.filter(a => a.visible !== false), ['Čip', 'Chip']),
      description: stripHtml(shortDescription || description || ""),
      short_description_html: shortDescription, description_html: description,
    }),
    oem_codes: productOemIdentityValue({ attributes: wooAttributes }),
    attributes: wooAttributes,
    attributes_all: wooAttributes,
    color: normalizeWooColor(getWooAttributeValue(wooAttributes, ["Farba", "Color", "Colour", "Barva"])) || detectColor(product),
    farba: normalizeWooColor(getWooAttributeValue(wooAttributes, ["Farba", "Color", "Colour", "Barva"])) || detectColor(product),
    capacity: attributeCapacity || metaPageYield || titlePageYield,
    kapacita: attributeCapacity || metaPageYield || titlePageYield,
    yield: attributePageYield || metaPageYield || attributeCapacity || titlePageYield,
    page_yield: attributePageYield || metaPageYield || titlePageYield,
    yield_pages: hpPackPages ? hpPackPages + " strán" : canonicalPageYield || titlePageYield,
    warranty: warrantyValue,
    zaruka: warrantyValue,
    compatible_printers: compatiblePrinters,
    ...(compatibility.compatibility_source ? { compatibility_source: compatibility.compatibility_source } : {}),
    printers: compatiblePrinters,
    categories,
    search_text: searchableText,
  });
}

function isFresh(cache: CacheFile) {
  const generated = new Date(cache.generated_at).getTime();
  return Number.isFinite(generated) && Date.now() - generated < CACHE_TTL_MS;
}

function parseCacheFile(text: string): CacheFile | null {
  try {
    const data = JSON.parse(text) as CacheFile;
    if (
      !data
      || ![LEGACY_CACHE_VERSION, CACHE_VERSION].includes(data.version)
      || !Array.isArray(data.products)
      || data.products.length < 1
      || Number(data.total || 0) !== data.products.length
    ) return null;

    // Fill explicitly labelled yields from existing titles immediately after
    // redeploy, as well as during later imports. Never invent printer models.
    for (const product of data.products) {
      applyDrumColorRule(product);
      fillMissingPageYield(product);
      if (fillVerifiedCompatibility(product) && data.runtime_compact) compactRuntimeProduct(product);
    }
    // Staršie cache súbory obsahujú kompatibilné aliasy ako dve samostatné
    // JSON polia. Po načítaní zdieľajú jednu hodnotu, čím sa uvoľnia duplicitné
    // objekty bez zmeny verejného tvaru produktu alebo výsledkov vyhľadávania.
    if(!data.runtime_compact)for (const product of data.products) {
      compactProductAliases(product);
      compactRuntimeProduct(product);
    }
    return data;
  } catch {
    return null;
  }
}

function compactRuntimeProduct(product: TmProduct): TmProduct {
  applyDrumColorRule(product);
  product.oem_codes = productOemIdentityValue(product).trim();
  // Polia attributes a povodny search_text opakovali modely tlaciarni a dalsie
  // udaje vo viacerych podobach. Pri 7 000+ produktoch zvacsovali JSON na
  // desiatky MB a po rozbaleni drzali stovky MB RAM. Vsetky udaje potrebne na
  // hladanie zostavaju v priamych poliach a kompatibilnych tlaciarnach;
  // kompletne atributy sa ukladaju v detailnom NDJSON zazname.
  product.search_text = normalize([
    product.name, product.sku, product.slug, product.product_type_label,
    product.color, product.capacity, product.warranty,
    ...(Array.isArray(product.categories) ? product.categories.map((x:any) => typeof x === 'string' ? x : x?.name) : []),
    ...(Array.isArray(product.compatible_printers) ? product.compatible_printers : []),
  ].filter(Boolean).join(' '));
  delete product.attributes;
  delete product.attributes_all;
  delete product.printers;
  // Verejne API tieto spätne kompatibilné aliasy doplní z kanonických polí.
  // V serverovej cache by inak zbytočne násobili počet vlastností každého
  // zo 7 000+ objektov.
  delete product.farba;
  delete product.kapacita;
  delete product.yield;
  delete product.zaruka;
  if (!product.date_modified_gmt) delete product.date_modified_gmt;
  delete product.detail_url;
  return product;
}

function runtimeProduct(product: TmProduct): TmProduct {
  const compact = { ...product };
  delete compact.description_html;
  delete compact.short_description_html;
  delete compact.attributes_all;
  delete compact.printers;
  return compactRuntimeProduct(compact);
}

function productDetail(product: TmProduct): TmProduct {
  return {
    description_html: product.description_html || "",
    short_description_html: product.short_description_html || "",
    attributes: Array.isArray(product.attributes_all) ? product.attributes_all : Array.isArray(product.attributes) ? product.attributes : [],
  };
}

function safeDetailsFile(value: unknown): string {
  const file = path.basename(String(value || "").trim());
  return /^product-details-[a-zA-Z0-9._-]+\.ndjson$/.test(file) ? file : "";
}

type ProductCacheWriter = Awaited<ReturnType<typeof createProductCacheWriter>>;

async function writeSplitCache(source: CacheFile, staged?: ProductCacheWriter): Promise<CacheFile> {
  const writer = staged || await createProductCacheWriter(CACHE_DIR, CACHE_FILE);
  // Staged products are private to this import. Reuse them instead of keeping
  // a second object for every product beside the old live generation.
  const products: TmProduct[] = staged ? source.products : [];
  const next: CacheFile = {
    ...source,
    version: CACHE_VERSION,
    details_file: writer.detailsFile,
    runtime_compact: true,
    products,
  };
  try {
    for (const product of source.products) {
      const location = staged
        ? { _detail_offset: product._detail_offset, _detail_length: product._detail_length }
        : await writer.appendDetail(productDetail(product));
      const compact = staged ? compactRuntimeProduct(product) : runtimeProduct(product);
      Object.assign(compact, location);
      if (!staged) products.push(compact);
    }
    const { products: _products, ...metadata } = next;
    await writer.publish(metadata, products);
  } finally {
    if (!staged) await writer.discard();
  }
  return next;
}

function sameStringArray(left: unknown, right: unknown): boolean {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  return left.every((value, index) => String(value ?? '') === String(right[index] ?? ''));
}

function sameAttributeArray(left: unknown, right: unknown): boolean {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  return left.every((value, index) => JSON.stringify(value) === JSON.stringify(right[index]));
}

function compactProductAliases(product: TmProduct): void {
  if (sameAttributeArray(product.attributes, product.attributes_all)) {
    product.attributes_all = product.attributes;
  }
  if (sameStringArray(product.compatible_printers, product.printers)) {
    product.printers = product.compatible_printers;
  }
}

async function readProductsCacheInternal(): Promise<CacheFile | null> {
  for (const file of FALLBACK_CACHE_FILES) {
    try {
      const fileStat = await stat(file);
      const size=fileStat.size;
      if(size>20_000_000)await compactLargeCacheFile(file);
      let data = parseCacheFile(await readFile(file, "utf8"));
      if (!data) continue;
      if (data.version === LEGACY_CACHE_VERSION) {
        try {
          data = await writeSplitCache(data);
        } catch (error: any) {
          console.warn(`[TM product cache] Rozdelenie starej cache zlyhalo, použitá zostáva pôvodná cache: ${error?.message || error}`);
        }
      }
      globalStore.__TM_PRODUCTS_FILE_CACHE__ = data;
      globalStore.__TM_PRODUCTS_FILE_PATH__ = file;
      globalStore.__TM_PRODUCTS_FILE_SIGNATURE__ = fileSignature(await stat(file));
      globalStore.__TM_PRODUCTS_FILE_STAT_AT__ = Date.now();
      return data;
    } catch {
      // skús ďalší fallback
    }
  }

  return null;
}

function fileSignature(value: NonNullable<Awaited<ReturnType<typeof stat>>>) {
  return `${value.dev}:${value.ino}:${value.size}:${value.mtimeMs}:${value.ctimeMs}`;
}

function clearRuntimeProductCaches() {
  delete globalStore.__TM_PRODUCTS_FILE_CACHE__;
  delete globalStore.__TM_PUBLIC_PRODUCTS_CACHE__;
  delete globalStore.__TM_PRODUCTS_LOOKUP_INDEX__;
  globalStore.__TM_PRODUCT_DETAILS_CACHE__?.clear();
  globalStore.__TM_PRODUCTS_API_RESULT_CACHE__?.clear();
}

async function productCacheFileChanged(): Promise<boolean> {
  if (!globalStore.__TM_PRODUCTS_FILE_CACHE__) return false;
  if (!globalStore.__TM_PRODUCTS_FILE_PATH__ || !globalStore.__TM_PRODUCTS_FILE_SIGNATURE__) return false;
  const now = Date.now();
  const lastCheck = globalStore.__TM_PRODUCTS_FILE_STAT_AT__ || 0;
  if (CACHE_FILE_STAT_INTERVAL_MS > 0 && now - lastCheck < CACHE_FILE_STAT_INTERVAL_MS) return false;
  globalStore.__TM_PRODUCTS_FILE_STAT_AT__ = now;
  const file = globalStore.__TM_PRODUCTS_FILE_PATH__;
  try {
    return fileSignature(await stat(file)) !== globalStore.__TM_PRODUCTS_FILE_SIGNATURE__;
  } catch {
    // Pri krátkom atómovom premenovaní alebo probléme disku ponecháme poslednú
    // platnú cache. Ďalšia požiadavka kontrolu zopakuje.
    globalStore.__TM_PRODUCTS_FILE_STAT_AT__ = 0;
    return false;
  }
}

async function compactLargeCacheFile(file:string):Promise<void>{
  const marker='"products":[';let mode:'header'|'products'|'suffix'='header';let header='',suffix='',pending='';
  let object='',objectDepth=0,inString=false,escaped=false,count=0;
  const temp=`${file}.${process.pid}.compact.tmp`;
  const handle=await open(file,'r'),output=await open(temp,'w');const decoder=new TextDecoder();const buffer=Buffer.allocUnsafe(64*1024);
  try{
    let position=0;
    while(true){const {bytesRead}=await handle.read(buffer,0,buffer.length,position);if(!bytesRead)break;position+=bytesRead;let chunk=decoder.decode(buffer.subarray(0,bytesRead),{stream:true});
      if(mode==='header'){pending+=chunk;const at=pending.indexOf(marker);if(at<0){const keep=Math.min(marker.length-1,pending.length);header+=pending.slice(0,pending.length-keep);pending=pending.slice(-keep);continue;}header+=pending.slice(0,at);header+='"runtime_compact":true,"products":[';await output.write(header);chunk=pending.slice(at+marker.length);pending='';mode='products';}
      for(let i=0;i<chunk.length;i++){const ch=chunk[i];if(mode==='suffix'){suffix+=chunk.slice(i);break;}if(inString){if(objectDepth)object+=ch;if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')inString=false;continue;}if(ch==='"'){inString=true;if(objectDepth)object+=ch;continue;}if(ch==='{'){objectDepth++;object+=ch;continue;}if(ch==='}'){object+=ch;objectDepth--;if(objectDepth===0){const product=JSON.parse(object) as TmProduct;compactProductAliases(product);compactRuntimeProduct(product);await output.write(`${count++?',':''}${JSON.stringify(product)}`);object='';}continue;}if(objectDepth){object+=ch;continue;}if(ch===']'){mode='suffix';suffix+=chunk.slice(i+1);break;}}
    }
    if(mode!=='suffix'||objectDepth!==0)throw new Error('Katalog ma neukoncene pole products.');await output.write(`]${suffix}`);await output.sync();await output.close();await handle.close();await rename(temp,file);
  }catch(error){await output.close().catch(()=>undefined);await handle.close().catch(()=>undefined);await rm(temp,{force:true}).catch(()=>undefined);throw error;}
}

export async function readProductsCache(options: { forceDiskRead?: boolean } = {}): Promise<CacheFile | null> {
  if (globalStore.__TM_PRODUCTS_READ_PROMISE__) return globalStore.__TM_PRODUCTS_READ_PROMISE__;
  if (!options.forceDiskRead && globalStore.__TM_PRODUCTS_FILE_CACHE__) {
    if (!(await productCacheFileChanged())) return globalStore.__TM_PRODUCTS_FILE_CACHE__;
    clearRuntimeProductCaches();
  }
  const operation = readProductsCacheInternal();
  globalStore.__TM_PRODUCTS_READ_PROMISE__ = operation;
  try {
    return await operation;
  } finally {
    if (globalStore.__TM_PRODUCTS_READ_PROMISE__ === operation) delete globalStore.__TM_PRODUCTS_READ_PROMISE__;
  }
}

function parseWooPayload(text: string) {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`WooCommerce nevrátil JSON: ${text.slice(0, 300)}`);
  }

  // Niektoré hostingy/proxy vrátia JSON zabalený ešte raz ako string: "[{...}]".
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      throw new Error(`WooCommerce vrátil JSON string, ale nie pole produktov: ${data.slice(0, 300)}`);
    }
  }

  return data;
}

async function fetchWithTimeout(url: string, headers: Record<string, string>) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), WOO_SYNC_TIMEOUT_MS);
  try {
    return await fetch(url, { headers, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export function normalizeWooSiteUrl(value: unknown) {
  const raw = String(value || "").trim();
  if (!raw) return "";

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("WOO_URL nie je platná absolútna URL.");
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("WOO_URL musí začínať http:// alebo https://.");
  }

  parsed.search = "";
  parsed.hash = "";
  parsed.pathname = parsed.pathname
    .replace(/\/wp-json\/wc\/v3\/products\/?$/i, "")
    .replace(/\/wp-json\/wc\/v3\/?$/i, "")
    .replace(/\/wp-json\/?$/i, "")
    .replace(/\/+$/, "");

  return parsed.toString().replace(/\/+$/, "");
}

function retryDelayMs(response: Response | null, attempt: number) {
  const retryAfter = Number(response?.headers.get("retry-after") || 0);
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return Math.min(30_000, retryAfter * 1000);
  }
  return Math.min(12_000, 750 * (2 ** Math.max(0, attempt - 1)));
}

function retryableWooStatus(status: number) {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function safeWooErrorPayload(text: string) {
  try {
    return JSON.stringify(JSON.parse(text)).slice(0, 300);
  } catch {
    return text.replace(/\s+/g, " ").trim().slice(0, 300);
  }
}

async function fetchWooProductsPage(wooUrl: string, page: number) {
  const params = new URLSearchParams({
    per_page: String(WOO_SYNC_PER_PAGE),
    page: String(page),
    status: "publish",
    orderby: "menu_order",
    order: "asc",
    _fields: WOO_FIELDS,
  });

  const url = `${normalizeWooSiteUrl(wooUrl)}/wp-json/wc/v3/products?${params.toString()}`;
  const headers = {
    Authorization: getAuthHeader(),
    Accept: "application/json",
    "User-Agent": "ToneryMaxim-Sync/1.0",
  };

  let lastError: any;

  for (let attempt = 1; attempt <= 7; attempt += 1) {
    let response: Response | null = null;
    try {
      response = await fetchWithTimeout(url, headers);
      const text = await response.text();

      if (!response.ok) {
        const error = new Error(
          `WooCommerce API chyba ${response.status} na strane ${page}: ${safeWooErrorPayload(text)}`
        ) as Error & { retryable?: boolean };
        error.retryable = retryableWooStatus(response.status);
        throw error;
      }

      const data = parseWooPayload(text);
      if (!Array.isArray(data)) {
        throw new Error(`WooCommerce nevrátil pole produktov na strane ${page}: ${JSON.stringify(data).slice(0, 300)}`);
      }

      return {
        products: data,
        totalPages: Number(response.headers.get("x-wp-totalpages") || 0),
        total: Number(response.headers.get("x-wp-total") || 0),
      };
    } catch (error: any) {
      lastError = error;
      const message = String(error?.message || "");
      const retryable = error?.retryable === true
        || error?.name === "AbortError"
        || /fetch failed|socket|ECONNRESET|ETIMEDOUT|timeout/i.test(message);
      if (!retryable || attempt === 7) break;
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs(response, attempt)));
    }
  }

  throw lastError || new Error(`WooCommerce stránka ${page} zlyhala.`);
}

function feedShadowRoot(): string {
  const override = env("TM_FEED_SHADOW_DIR");
  if (override === "off") return "";
  if (override) return path.isAbsolute(override) ? override : "";
  return env("TM_PERSISTENT_DATA_DIR") && path.isAbsolute(env("TM_PERSISTENT_DATA_DIR"))
    ? path.join(env("TM_PERSISTENT_DATA_DIR"), "feed-v10-source") : "";
}

async function fetchAllWooProducts(detailsWriter: ProductCacheWriter) {
  const wooUrl = normalizeWooSiteUrl(env("WOO_URL"));
  const key = env("WOO_CONSUMER_KEY");
  const secret = env("WOO_CONSUMER_SECRET");
  if (!wooUrl || !key || !secret) throw new Error("Chýba WOO_URL, WOO_CONSUMER_KEY alebo WOO_CONSUMER_SECRET v .env");

  const all: any[] = [];
  let page = 1;
  let reportedTotalPages = 0;
  let reportedTotal = 0;
  // Private evidence from the existing Woo request, never a second fetch.
  const shadowEnabled = Boolean(feedShadowRoot());
  const feedEvidence = new Map<string, FeedEvidence>();
  const maximBundleInputs = new Map<string, MaximBundleInput>();
  let feedConsistent = true;
  let feedFirstTotal: number | undefined;
  let feedFirstPages: number | undefined;

  while (page <= WOO_SYNC_MAX_PAGES) {
    const result = await fetchWooProductsPage(wooUrl, page);
    if (shadowEnabled) {
      if (feedFirstTotal === undefined) { feedFirstTotal = result.total; feedFirstPages = result.totalPages; }
      if (!result.total || !result.totalPages || result.total !== feedFirstTotal || result.totalPages !== feedFirstPages) feedConsistent = false;
      for (const item of result.products) {
        const evidence = collectFeedEvidence(item);
        if (!evidence.id || feedEvidence.has(evidence.id)) feedConsistent = false;
        feedEvidence.set(evidence.id, evidence);
      }
    }
    reportedTotalPages = result.totalPages || reportedTotalPages;
    reportedTotal = result.total || reportedTotal;

    if (!result.products.length) break;
    // Woo odpoveď obsahuje veľké HTML popisy, meta_data a atribúty. Ak by sme
    // držali všetkých ~7 400 surových záznamov až do konca synchronizácie a
    // až potom vytvorili runtime produkty, webový proces má naraz starú cache,
    // celý surový katalóg aj nový katalóg a môže prekročiť 512 MB. Každú stranu
    // preto normalizujeme hneď a surovú odpoveď necháme uvoľniť.
    const mapped = result.products.map((product: any) => {
      const input=maximBundleInput(product);
      if (input) maximBundleInputs.set(String(product.id),input);
      return mapProduct(product, { includeSearchText: false });
    });
    for (const product of mapped) {
      // Keep full descriptions and attributes on disk from the very first page.
      // Enrichment below uses canonical fields, aliases, plain description,
      // and printer assignments; it does not need these large detail fields.
      Object.assign(product, await detailsWriter.appendDetail(productDetail(product)));
      delete product.description_html;
      delete product.short_description_html;
      delete product.attributes;
      delete product.attributes_all;
      // The final runtime search text is rebuilt after cross-product enrichment.
      delete product.search_text;
    }
    all.push(...mapped);
    sampleCatalogSync('woo-page');

    if (reportedTotalPages && page >= reportedTotalPages) break;
    if (!reportedTotalPages && result.products.length < WOO_SYNC_PER_PAGE) break;

    page += 1;
    await new Promise((resolve) => setTimeout(resolve, WOO_SYNC_PAGE_DELAY_MS));
  }

  if (reportedTotalPages > WOO_SYNC_MAX_PAGES) {
    throw new Error(
      `WooCommerce hlási ${reportedTotalPages} strán produktov, ale WOO_SYNC_MAX_PAGES povoľuje iba ${WOO_SYNC_MAX_PAGES}.`
    );
  }

  const deduplicated = [...new Map(
    all.map((product) => [String(product?.id || product?.sku || product?.slug || ""), product])
  ).values()].filter((product) => product && (product.id || product.sku || product.slug));

  return { products: deduplicated, pages: page, reportedTotalPages, reportedTotal, feedEvidence, feedConsistent, maximBundleInputs };
}

async function syncProductsCacheInternal(options: { force?: boolean } = {}): Promise<ProductsSyncResult> {
  const current = await readProductsCache();
  if (!options.force && current && isFresh(current)) return { cache: current, refreshed: false };

  const detailsWriter = await createProductCacheWriter(CACHE_DIR, CACHE_FILE);
  try {
    let raw: Awaited<ReturnType<typeof fetchAllWooProducts>>;
    try {
      raw = await fetchAllWooProducts(detailsWriter);
    } catch (error: any) {
      if (current?.products?.length) {
        return {
          cache: current,
          refreshed: false,
          warning: `Woo sync zlyhal, ponechaná posledná funkčná cache: ${error?.message || String(error)}`,
        };
      }
      throw error;
    }

    const requiredProducts = requiredProductCount({
      reportedTotal: raw.reportedTotal,
      configuredMinimum: EXPECTED_MIN_PRODUCTS,
      safeMinimum: MIN_SAFE_PRODUCTS,
      completenessRatio: COMPLETENESS_RATIO,
    });
    if (raw.products.length < requiredProducts) {
      const message = `Woo sync vrátil iba ${raw.products.length} produktov z ${raw.reportedTotal || "nezisteného počtu"}. Očakávam minimálne ${requiredProducts}. Cache sa neprepísala.`;
      if (current?.products?.length) return { cache: current, refreshed: false, warning: message };
      throw new Error(message);
    }

    const products = sortProducts(enrichProductsFromRelated(raw.products, false));
    verifyMaximBundles(products, raw.maximBundleInputs);
    sampleCatalogSync('enrichment');
    await recordAndAnnotatePrices(products).catch((error) => {
      console.error('[TM price history] Zápis histórie zlyhal, údaj o 30-dňovej cene sa nezverejní:', error?.message || error);
      for (const product of products) {
        delete product.lowest_price_30d;
        delete product.lowest_price_30d_valid;
        delete product.price_reduction_started_at;
      }
    });
    const fullNext: CacheFile = {
      ok: true,
      version: CACHE_VERSION,
      generated_at: new Date().toISOString(),
      total: products.length,
      woo_reported_total: raw.reportedTotal || products.length,
      products,
    };

    trackOfferChanges(current?.products || [], products, fullNext.generated_at);

    // Before replacing the catalog, preserve every observed old product slug by stable Woo ID.
    // This makes future slug changes SEO-safe: old URLs can always 301 to the product's current slug.
    await rememberProductSlugChanges(current?.products || [], products).catch((error) => {
      console.error('[TM slug history] Zápis histórie slugov zlyhal:', error?.message || error);
    });

    const next = await writeSplitCache(fullNext, detailsWriter);
    sampleCatalogSync('publication');

    globalStore.__TM_PRODUCTS_FILE_CACHE__ = next;
    globalStore.__TM_PRODUCTS_FILE_PATH__ = CACHE_FILE;
    globalStore.__TM_PRODUCTS_FILE_SIGNATURE__ = fileSignature(await stat(CACHE_FILE));
    globalStore.__TM_PRODUCTS_FILE_STAT_AT__ = Date.now();
    delete globalStore.__TM_PUBLIC_PRODUCTS_CACHE__;
    delete globalStore.__TM_PRODUCTS_LOOKUP_INDEX__;
    globalStore.__TM_PRODUCT_DETAILS_CACHE__?.clear();
    globalStore.__TM_PRODUCTS_API_RESULT_CACHE__?.clear();
    // Readers that already hold the previous catalogue can still be opening
    // its detail file. Make the new generation available before retiring it;
    // getProductFromCache retries the entire lookup if that open loses the race.
    const previous = safeDetailsFile(current?.details_file);
    if (previous && previous !== next.details_file) {
      await rm(path.join(CACHE_DIR, previous), { force: true }).catch(() => undefined);
    }
    // Export only after successful replacement of the complete Woo cache.
    // A shadow error must not fail the shop sync or expose private evidence.
    const feedShadowDir = feedShadowRoot();
    if (feedShadowDir) {
      try {
        const { writeFeedShadowSource } = await import("./feed-shadow-source.ts");
        // Rehydrate one product at a time from this exact published generation.
        // Never load all HTML into memory or mutate the web cache.
        const handle = await open(path.join(CACHE_DIR, next.details_file!), "r");
        const hydrate = async (product: TmProduct) => {
          const length = Number(product._detail_length), offset = Number(product._detail_offset);
          if (!Number.isSafeInteger(length) || length < 2 || length > 5_000_000 ||
              !Number.isSafeInteger(offset) || offset < 0) throw new Error("Invalid feed detail offsets");
          const buffer = Buffer.allocUnsafe(length);
          if ((await handle.read(buffer, 0, length, offset)).bytesRead !== length) throw new Error("Incomplete feed detail");
          const detail = JSON.parse(buffer.toString("utf8"));
          const corrected = applyVerifiedCatalogCorrections({ ...product, ...detail, attributes_all: detail.attributes });
          return legacy220(corrected) && String(corrected.name).includes("HP+")
            ? { ...corrected, ...hpDetailCopy(corrected) } : corrected;
        };
        let result;
        try {
          result = await writeFeedShadowSource(feedShadowDir, {
            products, hydrate, generatedAt: fullNext.generated_at,
            reportedTotal: raw.reportedTotal, consistent: raw.feedConsistent,
            evidence: raw.feedEvidence,
          });
        } finally { await handle.close(); }
        console.info("[TM feed shadow]", result.status);
      } catch (error:any) {
        console.error("[TM feed shadow] Source retained:", String(error?.message||error).slice(0,200));
      }
    }
    // Successful complete publication only; never audit a failed/partial Woo
    // import. The image checks/downloads are asynchronous and independent.
    if (process.env.NODE_ENV === 'production' && process.env.TM_DISABLE_BACKGROUND_WORKERS !== '1') {
      void import('./catalog-image-audit.ts').then(({queueCatalogImageAudit,changedCatalogImageUrls})=>
        queueCatalogImageAudit({products:next.products,generatedAt:next.generated_at,
          priorityUrls:current ? changedCatalogImageUrls(current.products,next.products) : []}))
        .catch(()=>console.warn('[TM image audit] scheduling deferred'));
    }
    const indexNow = await notifyIndexNowAfterProductSync(current?.products || [], products)
      .catch((error: any): IndexNowResult => ({
        attempted: 0,
        accepted: 0,
        status: 'failed',
        error: String(error?.message || error || 'IndexNow zlyhal').slice(0, 300),
      }));
    return { cache: next, refreshed: true, sync: { products: raw.products, pages: raw.pages, reportedTotalPages: raw.reportedTotalPages, reportedTotal: raw.reportedTotal, feedEvidence: new Map(), feedConsistent: raw.feedConsistent, maximBundleInputs: new Map() }, indexNow };
  } finally {
    // Failure, truncation and retries must never leave an unpublished generation
    // or replace the old complete catalogue. A published generation is retained.
    await detailsWriter.discard();
  }
}

export async function syncProductsCache(options: { force?: boolean } = {}): Promise<ProductsSyncResult> {
  const activeSync = globalStore.__TM_PRODUCTS_SYNC_PROMISE__;
  if (activeSync) return activeSync;

  beginCatalogSync();
  const operation = syncProductsCacheInternal(options);
  globalStore.__TM_PRODUCTS_SYNC_PROMISE__ = operation;

  try {
    const result = await operation;
    finishCatalogSync(result.warning ? 'retained-old' : result.refreshed ? 'refreshed' : 'unchanged');

    return result;
  } catch (error) {
    finishCatalogSync('failed');
    throw error;
  } finally {
    if (globalStore.__TM_PRODUCTS_SYNC_PROMISE__ === operation) {
      delete globalStore.__TM_PRODUCTS_SYNC_PROMISE__;
    }
  }
}

function isHiddenRenovationService(product: TmProduct) {
  const text = [
    product?.name,
    product?.description,
    product?.description_html,
    product?.short_description_html,
    product?.search_text,
  ].map((value) => String(value || "")).join(" ")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return text.includes("sluzba renovacia");
}

function publicCatalogCache(cache: CacheFile): CacheFile {
  const current = globalStore.__TM_PUBLIC_PRODUCTS_CACHE__;
  if (current?.generated_at === cache.generated_at) return current;
  // Verified exact product identity and public image corrections also apply to
  // existing cache generations, without changing prices or availability.
  for (const product of cache.products) {
    const corrected = applyVerifiedCatalogCorrections(product);
    if (corrected !== product) Object.assign(product, corrected);
  }
  // Legacy 220A/X titles incorrectly assigned HP+ to Color LaserJet 4202/4302.
  // Correct the public view also for caches generated before this release.
  for (const product of cache.products) {
    if (legacy220(product) && product.name.includes("HP+")) {
      Object.assign(product, hpDetailCopy(product));
    }
  }
  const visible = cache.products.filter((product) => Number.isFinite(Number(product.price)) && Number(product.price) >= 0.01 && !isHiddenRenovationService(product));
  // One overlay per catalogue generation, not per request. Never write the
  // merchant promise into the supplier cache or Woo import.
  const products = visible.map(product => {
    const offer = publicMaximGuarantee(product);
    return offer === product ? product : {
      ...offer,
      description: normalizeDescriptionWarranty(product.description, offer.warranty),
    };
  });
  const result = products.length === cache.products.length && products.every((product, index) => product === cache.products[index])
    ? cache
    : { ...cache, total: products.length, products };
  // Rovnaké pole produktov musí používať každá SSR/API požiadavka. Na toto
  // pole sú naviazané WeakMap indexy filtrov, tlačiarní, OEM a SEO štatistík.
  // Predtým sa pri každom requeste vytváralo nové pole, čím sa všetky indexy
  // znovu prepočítavali a pri súbehu prudko rástla RAM aj čas odpovede.
  globalStore.__TM_PUBLIC_PRODUCTS_CACHE__ = result;
  return result;
}

// The homepage must never trigger a synchronous Woo import just to show navigation.
export async function getCachedPublicProductsCache() {
  const current = await readProductsCache();
  return current ? publicCatalogCache(current) : null;
}

export async function getProductsCache() {
  const current = await getCachedPublicProductsCache();
  if (current) return current;
  return publicCatalogCache((await syncProductsCache({ force: true })).cache);
}

function getProductLookupIndex(cache: CacheFile) {
  const current = globalStore.__TM_PRODUCTS_LOOKUP_INDEX__;
  if (current?.generatedAt === cache.generated_at) return current;

  const byId = new Map<string, TmProduct>();
  const bySlug = new Map<string, TmProduct>();
  for (const product of cache.products) {
    const id = String(product?.id || "").trim();
    const slug = String(product?.slug || "").trim();
    if (id) byId.set(id, product);
    if (slug) bySlug.set(slug, product);
  }

  const next = { generatedAt: cache.generated_at, byId, bySlug };
  globalStore.__TM_PRODUCTS_LOOKUP_INDEX__ = next;
  return next;
}

export async function getProductFromCache(input: { id?: unknown; slug?: unknown }) {
  let cache = await getProductsCache();
  const id = String(input.id || "").trim();
  const slug = String(input.slug || "").trim();
  for (let attempt = 0; ; attempt++) {
    const index = getProductLookupIndex(cache);
    const compactProduct = (id ? index.byId.get(id) : undefined) || (slug ? index.bySlug.get(slug) : undefined) || null;
    if (!compactProduct) return { cache, product: null };
    try {
      return { cache, product: await loadProductDetail(cache, compactProduct) };
    } catch (error: any) {
      if (error?.code !== 'ENOENT') throw error;
      if (attempt < 2) {
        const current = globalStore.__TM_PRODUCTS_FILE_CACHE__;
        const latest = current && current.details_file !== cache.details_file
          ? current : await readProductsCache({ forceDiskRead: true });
        if (latest && latest.details_file !== cache.details_file) {
          // Price, offsets, HTML and response metadata must all use the same
          // catalogue. Retrying only the file read would mix generations.
          cache = publicCatalogCache(latest);
          continue;
        }
      }
      // An actually missing/corrupt detail file still has the prior graceful
      // fallback. Never turn that existing recovery into a storefront 500.
      return { cache, product: compactProductDetail(compactProduct) };
    }
  }
}

function compactProductDetail(product: TmProduct): TmProduct {
  return canonicalWarrantyProduct({ ...product, attributes_all: Array.isArray(product.attributes) ? product.attributes : [],
    printers: Array.isArray(product.compatible_printers) ? product.compatible_printers : [] });
}

function canonicalWarrantyProduct(product: TmProduct): TmProduct {
  if (legacy220(product)) product = hpDetailCopy(product);
  product = publicMaximGuarantee(product);
  const warranty = product.warranty || product.zaruka || DEFAULT_WARRANTY;
  return applyDrumColorRule({
    ...product,
    description_html: normalizeDescriptionWarranty(product.description_html, warranty),
    short_description_html: normalizeDescriptionWarranty(product.short_description_html, warranty),
    description: normalizeDescriptionWarranty(product.description, warranty),
  });
}

async function loadProductDetail(cache: CacheFile, product: TmProduct): Promise<TmProduct> {
  const detailsFile = safeDetailsFile(cache.details_file);
  const offset = Number(product._detail_offset);
  const length = Number(product._detail_length);
  const aliases = {
    attributes_all: Array.isArray(product.attributes) ? product.attributes : [],
    printers: Array.isArray(product.compatible_printers) ? product.compatible_printers : [],
  };
  if (!detailsFile || !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 2 || length > 5_000_000) {
    return canonicalWarrantyProduct({ ...product, ...aliases });
  }

  const cacheKey = `${cache.generated_at}:${product.id || product.slug}`;
  const detailCache = globalStore.__TM_PRODUCT_DETAILS_CACHE__ || new Map<string, TmProduct>();
  globalStore.__TM_PRODUCT_DETAILS_CACHE__ = detailCache;
  const cached = detailCache.get(cacheKey);
  if (cached) {
    detailCache.delete(cacheKey);
    detailCache.set(cacheKey, cached);
    return cached;
  }

  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(path.join(CACHE_DIR, detailsFile), "r");
    const buffer = Buffer.allocUnsafe(length);
    const { bytesRead } = await handle.read(buffer, 0, length, offset);
    if (bytesRead !== length) throw new Error("Neúplný záznam detailu produktu.");
    const detail = JSON.parse(buffer.toString("utf8").trim());
    const mergedAttributes = Array.isArray(detail?.attributes) ? detail.attributes : aliases.attributes_all;
    const merged = canonicalWarrantyProduct({ ...product, ...detail, ...aliases, attributes: mergedAttributes, attributes_all: mergedAttributes });
    detailCache.set(cacheKey, merged);
    while (detailCache.size > 100) {
      const oldest = detailCache.keys().next().value;
      if (!oldest) break;
      detailCache.delete(oldest);
    }
    return merged;
  } catch (error: any) {
    if (error?.code === 'ENOENT') throw error;
    return canonicalWarrantyProduct({ ...product, ...aliases });
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

export function ensureProductsCacheWarmStarted(): void {
  const now = Date.now();
  const lastStarted = globalStore.__TM_PRODUCTS_WARM_STARTED_AT__ || 0;
  if (globalStore.__TM_PRODUCTS_WARM_PROMISE__ || now - lastStarted < 5 * 60_000) return;

  globalStore.__TM_PRODUCTS_WARM_STARTED_AT__ = now;
  const operation = syncProductsCache()
    .then((result) => {
      if (result.warning) console.warn(`[TM product cache] ${result.warning}`);
    })
    .catch((error) => {
      console.error('[TM product cache] Background warmup failed:', error?.message || error);
    })
    .finally(() => {
      if (globalStore.__TM_PRODUCTS_WARM_PROMISE__ === operation) {
        delete globalStore.__TM_PRODUCTS_WARM_PROMISE__;
      }
    });

  globalStore.__TM_PRODUCTS_WARM_PROMISE__ = operation;
}

function matchesCategory(product: TmProduct, category: string) {
  if (!category) return true;
  const text = product.search_text || "";
  const isDrum = text.includes("optick") || text.includes("valec") || text.includes("drum") || text.includes("opc");
  const isInk = !text.includes("toner") && (
    text.includes("atrament") || text.includes("ink") || text.includes("napln") ||
    text.includes("nápln") || text.includes("naplne") || text.includes("cartridge") ||
    text.includes("kazeta")
  );
  const isToner = text.includes("toner") && !isDrum;
  if (category === "tonery") return isToner;
  if (category === "atramentove-naplne") return isInk;
  if (category === "opticke-valce") return isDrum;
  // Komponenty sú zámerne úplný doplnok troch hlavných skupín. Takto sa
  // zobrazia aj fixačné jednotky, pásy, odpadové nádobky, pásky a staršie
  // produkty bez presného názvu kategórie.
  if (category === "ostatne-komponenty") return !isToner && !isInk && !isDrum;
  return text.includes(normalize(category));
}

function searchTokens(value: unknown) {
  return normalize(value)
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);
}

function matchesPrinterFilter(product: TmProduct, query: string) {
  const normalizedQuery = normalize(query);
  const compactQuery = compactKey(query);
  if (!normalizedQuery || !compactQuery) return true;

  const printers = productPrinterValues(product);

  const analysis = analyzeCatalogQuery(query);
  if (analysis.hasReference) return printers.some((item) => exactPrinterModelMatch(item, analysis));

  // Pri kliknutí na konkrétnu sériu/model musí zostať zachovaný aj znak za pomlčkou
  // (napr. Brother DCP-L nesmie spadnúť na všeobecné Brother DCP).
  if (printers.some((item) => compactKey(item).includes(compactQuery))) return true;

  const attributeValues = (Array.isArray(product.attributes_all) ? product.attributes_all : Array.isArray(product.attributes) ? product.attributes : [])
    .flatMap((attribute: any) => [attribute?.value, ...(Array.isArray(attribute?.values) ? attribute.values : [])])
    .filter(Boolean);
  if (attributeValues.some((item: unknown) => compactKey(item).includes(compactQuery))) return true;

  // Fallback pre výrobcu (HP, Brother, Canon...), keď produkt nemá zoznam modelov.
  const brandOnly = /^[a-z0-9]+$/i.test(normalizedQuery) && !/[\s-]/.test(String(query));
  return brandOnly && compactKey(product.search_text || `${product.name || ""} ${product.sku || ""}`).includes(compactQuery);
}

function looseSearchMatcher(query: string) {
  const search = normalize(query);
  const compactSearch = compactKey(query);
  const analysis = analyzeCatalogQuery(query);
  const tokens = searchTokens(query).map(token => ({ token, compact: compactKey(token) }));
  const brands = analysis.brands.map(compactKey);
  const references = analysis.referenceTokens.map(reference => ({ reference,
    numbered: /^\d{2,6}$/.test(reference) ? new RegExp(`(?:^|[^0-9])${reference}[a-z]{1,4}(?:[^a-z0-9]|$)`, "i") : null }));
  return (text: string) => {
    if (!search) return true;
    if (text.includes(search)) return true;
    const compactText = compactKey(text);

    if (compactSearch && compactText.includes(compactSearch)) return true;

    // Spojený zápis značky a rodiny (HP973, HP924) sa v názve produktu môže
    // nachádzať oddelene a medzi nimi býva ešte katalógový kód. Porovnávame
    // preto rozpoznanú značku a referenciu samostatne. Platí to všeobecne pre
    // všetky značky a kódy, nie iba pre konkrétne HP produkty.
    if (analysis.hasReference) {
      const brandMatches = brands.every(brandName => compactText.includes(brandName));
      const referenceMatches = references.some(({ reference, numbered }) => compactText.includes(reference) || Boolean(numbered?.test(text)));
      if (brandMatches && referenceMatches) return true;
    }

    if (!tokens.length) return true;

    // Dôležité pre dotazy typu „hp 652xl“, „canon 054“, „brother 2421“:
    // v názve produktu býva medzi značkou a modelom OEM kód, preto presná fráza nemusí existovať.
    // Stačí, aby sa našli všetky zadané tokeny nezávisle od poradia.
    return tokens.every(({ token, compact }) => text.includes(token) || Boolean(compact && compactText.includes(compact)));
  };
}

function isRenovationServiceProduct(product: TmProduct) {
  const text = normalize(`${product.name || ""} ${product.slug || ""}`);
  return text.includes("sluzba renovacia");
}

export function isSpecialChipVariantProduct(product: TmProduct) {
  return Boolean(specialChipVariantKey(product));
}

export function specialChipVariantKey(product: TmProduct): "no-chip" | "oem-chip" | "hatona" | "" {
  const type = String(product.product_type_key || "");
  if (type !== "compatible" && type !== "renovated") return "";
  const text = normalize(`${product.name || ""} ${product.slug || ""}`);
  if (/bez[ -]?cip|no[ -]?chip/.test(text)) return "no-chip";
  if (/oem[ -]?cip/.test(text)) return "oem-chip";
  if (/hatona/.test(text)) return "hatona";
  return "";
}

export function limitedSpecialChipVariants(products: TmProduct[], perGroup = 8): TmProduct[] {
  const limit = Math.max(0, Math.min(20, Math.floor(perGroup)));
  if (!limit) return [];
  const counts = new Map<string, number>();
  const result: TmProduct[] = [];
  for (const product of products) {
    const key = specialChipVariantKey(product);
    if (!key || (counts.get(key) || 0) >= limit) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
    result.push(product);
    if (counts.size === 3 && [...counts.values()].every((count) => count >= limit)) break;
  }
  return result;
}

export function explicitlyRequestsSpecialChipVariant(searchValue: unknown) {
  const text = normalize(searchValue || "");
  return /bez[ -]?cip|no[ -]?chip|oem[ -]?cip|hatona/.test(text);
}

export function filterProducts(products: TmProduct[], filters: { search?: string; brand?: string; category?: string; type?: string; printer?: string; color?: string; stock?: string }): TmProduct[] {
  // Determine exact/partial reference identity independently of type. A click
  // on a suggestion badge filters the same cached, already ranked results.
  if (filters.type && String(filters.search || "").trim()) {
    return filterProducts(products, { ...filters, type: "" }).filter(product => product.product_type_key === filters.type);
  }
  const filterKey = JSON.stringify({
    search: normalize(filters.search || ""),
    brand: normalize(filters.brand || ""),
    category: normalize(filters.category || ""),
    type: normalize(filters.type || ""),
    printer: normalize(filters.printer || ""),
    color: normalize(filters.color || ""),
    stock: normalize(filters.stock || ""),
  });
  let productCache = filteredProductsCache.get(products);
  if (!productCache) {
    productCache = new Map();
    filteredProductsCache.set(products, productCache);
  }
  const cachedProducts = productCache.get(filterKey);
  if (cachedProducts) {
    productCache.delete(filterKey);
    productCache.set(filterKey, cachedProducts);
    return cachedProducts;
  }

  const search = normalize(filters.search || "");
  const brand = normalize(filters.brand || "");
  const printer = normalize(filters.printer || "");
  const color = normalize(filters.color || "");
  const stock = normalize(filters.stock || "");
  // Najprv lacný predvýber cez už predpočítaný search_text. Pôvodne sme pri
  // KAŽDOM unikátnom dotaze spúšťali dve drahé štruktúrované kontroly nad
  // všetkými 7k+ produktmi (vrátane parsovania tlačiarní a aliasov). To bolo
  // ~2 s aj pri nulovom výsledku. Štruktúrovanú presnosť teraz aplikujeme iba
  // na úzky okruh kandidátov, ktoré dotaz reálne obsahujú.
  const searchAnalysis = search ? analyzeCatalogQuery(filters.search || "") : null;
  const hasSpecificProductReference = Boolean(searchAnalysis?.referenceTokens.some((token) =>
    token.length >= 4 && /[a-z]/.test(token) && /\d/.test(token)));
  const matchesLooseSearch = looseSearchMatcher(search);
  const looseCandidates = search
    ? products.filter((product) => matchesLooseSearch(product.search_text || normalize(`${product.name || ""} ${product.sku || ""}`)))
    : products;
  // Pri presnom OEM kóde prehľadáme identity v celej cache. Fulltextový
  // predvýber môže pravý produkt vynechať (MC-G02), no zároveň obsahovať
  // vzdialenú podobnosť (A0WG02H). Pri bežných slovných dopytoch zostáva
  // rýchly úzky predvýber.
  const structuredPool = hasSpecificProductReference ? products : looseCandidates;
  const exactSearchMatches = search && structuredPool.length
    ? findExactProductIdentityMatches(structuredPool, filters.search || "", { includeFamilyColors: true })
    : [];
  const exactSearchProducts = new Set(exactSearchMatches.map((match) => match.product));
  const exactSearchScores = new Map(exactSearchMatches.map((match) => [match.product, Number(match.score || 0)]));
  const exactPrinterProducts = search && structuredPool.length
    ? new Set(findExactPrinterModelMatches(structuredPool, filters.search || "").map((match) => match.product))
    : new Set<TmProduct>();
  const hasAlphaNumericModel = Boolean(searchAnalysis?.referenceTokens.some((token) => /[a-z]/.test(token) && /\d/.test(token)));
  const partialPrinterProducts = search && looseCandidates.length && hasAlphaNumericModel && !exactPrinterProducts.size
    ? new Set(looseCandidates.filter((product) => productPrinterValues(product)
      .some((printer) => partialPrinterModelMatch(printer, searchAnalysis!))))
    : new Set<TmProduct>();

  // Autocomplete accepts unfinished OEM codes. The results page must also
  // accept them, but only when there is no exact product/printer match.
  // Retain the strict guard for unknown full codes and all visibility filters.
  const partialCodeProducts = searchAnalysis && !exactSearchProducts.size && !exactPrinterProducts.size && !partialPrinterProducts.size
    ? new Set(structuredPool.filter((product) => partialProductCodeMatch(product, searchAnalysis)))
    : new Set<TmProduct>();
  for (const pack of relatedPrefixPacks(products, [...partialCodeProducts])) partialCodeProducts.add(pack);

  const sourceProducts = search
    ? [...new Set([...looseCandidates, ...exactSearchProducts, ...exactPrinterProducts, ...partialCodeProducts])]
    : products;
  const filtered = sourceProducts.filter((product) => {
    // Služby renovácie nie sú samostatný predajný produkt a v katalógu sa nezobrazujú.
    if (isRenovationServiceProduct(product)) return false;
    // No-chip, OEM-chip and Hatona are specialist products. They must never
    // leak into ordinary search, autocomplete or printer pages. They remain
    // reachable only when the customer explicitly searches for that variant.
    if (isSpecialChipVariantProduct(product) && !explicitlyRequestsSpecialChipVariant(filters.search || "")) return false;
    // V bežnom katalógu zobrazujeme ako hlavné karty iba hotové produkty.
    // Bez čipu / OEM čip / Hatona sa zobrazia ako samostatné výsledky iba
    // pri explicitnom vyhľadaní daného variantu. Ostatné UI ich ponúka v
    // kompaktnom bloku „Ďalšie dostupné varianty“.
    const text = product.search_text || normalize(`${product.name || ""} ${product.sku || ""}`);
    if (filters.type && product.product_type_key !== filters.type) return false;
    if (stock === "instock" && product.stock_status !== "instock") return false;
    if (stock === "expedujeme-dnes" && product.stock_status !== "instock") return false;
    if (stock === "10plus" && Number(product.stock_quantity || 0) < 10) return false;
    if (color) {
      const productColor = normalize(product.color || "");
      const textForColor = product.search_text || normalize(`${product.name || ""} ${product.sku || ""}`);
      const isBlack = color === "cierna" && (productColor.includes("cier") || productColor.includes("black") || textForColor.includes("black"));
      const isCyan = color === "cyan" && (productColor.includes("cyan") || productColor.includes("azur") || textForColor.includes("cyan"));
      const isMagenta = color === "purpurova" && (productColor.includes("purp") || productColor.includes("magenta") || textForColor.includes("magenta"));
      const isYellow = color === "yellow" && (productColor.includes("yellow") || productColor.includes("zlt") || textForColor.includes("yellow"));
      const isMultipack = color === "multipack" && (productColor.includes("cmyk") || productColor.includes("multi") || textForColor.includes("multipack") || textForColor.includes("cmyk"));
      if (!(isBlack || isCyan || isMagenta || isYellow || isMultipack)) return false;
    }
    if (brand) {
      if (brand === "hp") { if (!/\bhp\b/.test(text) && !text.includes("hewlett packard")) return false; }
      else if (!text.includes(brand)) return false;
    }
    if (filters.category && !matchesCategory(product, filters.category)) return false;
    if (printer && !matchesPrinterFilter(product, filters.printer || "")) return false;
    if (search) {
      const hasStructuredMatches = exactSearchProducts.size > 0 || exactPrinterProducts.size > 0 || partialPrinterProducts.size > 0 || partialCodeProducts.size > 0;
      if (hasStructuredMatches && !exactSearchProducts.has(product) && !exactPrinterProducts.has(product) && !partialPrinterProducts.has(product) && !partialCodeProducts.has(product)) return false;
      if (hasSpecificProductReference && !hasStructuredMatches) return false;
      if (!hasStructuredMatches && !matchesLooseSearch(text)) return false;
    }
    return true;
  });

  const visibleReferenceRank = (product: TmProduct) => {
    if (!searchAnalysis) return 0;
    const name = compactKey(product.name || "");
    const branded = searchAnalysis.brands.some((queryBrand) => searchAnalysis.referenceTokens
      .some((reference) => name.includes(`${compactKey(queryBrand)}${reference}`)));
    if (branded) return 2;
    return searchAnalysis.referenceTokens.some((reference) => name.includes(reference)) ? 1 : 0;
  };
  const printerQuery = exactPrinterProducts.size > 0 || partialPrinterProducts.size > 0;
  const ranked = search ? filtered.sort((left, right) =>
    (explicitlyRequestsSpecialChipVariant(filters.search || '') ? 0 : typeRank(left.product_type_key) - typeRank(right.product_type_key))
    || searchPackPriority(right, filters.search || '', printerQuery) - searchPackPriority(left, filters.search || '', printerQuery)
    || visibleReferenceRank(right) - visibleReferenceRank(left)
    || Number(exactSearchScores.get(right) || 0) - Number(exactSearchScores.get(left) || 0)
    || String(left.name || "").localeCompare(String(right.name || ""), "sk")) : sortProducts(filtered);

  productCache.set(filterKey, ranked);
  while (productCache.size > FILTERED_PRODUCTS_CACHE_MAX) {
    const oldest = productCache.keys().next().value;
    if (!oldest) break;
    productCache.delete(oldest);
  }
  return ranked;
}

export function jsonResponse(body: unknown, status = 200, cacheHeader = "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400") {
  return new Response(JSON.stringify(body, null, 2), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": cacheHeader } });
}

