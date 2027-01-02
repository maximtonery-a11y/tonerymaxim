import { publicMaximGuarantee } from "./maxim-guarantee.ts";
import type { TmProduct } from "./tm-products-cache.ts";
import { stripHtml } from "./tm-products-cache.ts";
import { catalogPrinterNames, displayOemCodes, offerFacts, packContents } from "./catalog-offer-facts.ts";
import { chipEvidence, hpPlusRestriction, supplierCurrentChipGuarantee } from "./product-chip.ts";
import { cleanGtin, cleanMpn, cleanProductBrand } from "./product-identifiers.ts";
import { cartridgeIdentifiers, isAlternativeCartridge, publicationEligibleProduct, resolvedPublicationBrand, storefrontBrand, verifiedFeedBrand } from "./product-publication-policy.ts";
import { catalogOfferAvailability } from "./product-availability.ts";
import { merchantMaterialType } from "./merchant-products.ts";
import { feedSearchCodes, feedVariantColor } from "./feed-product-fields.ts";

export const MASTER_FEED_VERSION = 1;
export const FEED_ORIGIN = "https://www.tonerymaxim.sk";
const PLACEHOLDER = /placeholder|no-image|image-coming-soon/i;

export function feedText(value: unknown): string {
  return stripHtml(value).replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/gu, " ").trim();
}

function normalized(value: string) {
  return value.normalize("NFC").toLocaleLowerCase("sk").replace(/[.!?;:]+$/u, "").replace(/\s+/gu, " ").trim();
}

function sentences(value: string): string[] {
  return value.split(/(?<=[.!?])\s+(?=[\p{Lu}\d])/u).map(part => part.trim()).filter(Boolean);
}

// The catalogue may include long customer-service copy. Only remove clearly
// merchant-specific sentences, not product properties or warranty restrictions.
function shopCopy(value: string): boolean {
  return /(?:\bnakupujete\s+u\b|\bnakupujte\s+u\b|\b(?:naš[eiáou]|náš)\s+(?:e-shop|obchod|zákazníc|vernostn)|\b(?:doprava|doručenie)\s+zadarmo\b|\b[úu]spora\s+pri\s+n[áa]kupe\b|\b(?:overen[íýé]|spokojn[íýé])\s+zákazníc|\b(?:registr[áa]ci|vernostn).{0,30}(?:zľav|bod)|\b(?:tonery\s*maxim|color\s*iq)(?:\.sk|\.store)?\s+(?:je\s+(?:slovensk|overen)|ponúka|vám\s+(?:pomôže|doruč)))/iu.test(value);
}

/** Keep complete sentences and model names and remove duplicate statements. */
export function mergeFeedText(chunks: (string | undefined)[], limit: number): string {
  const seen = new Set<string>();
  const result: string[] = [];
  let length = 0;
  for (const chunk of chunks) {
    for (const sentence of sentences(feedText(chunk))) {
      const key = normalized(sentence);
      if (!key || seen.has(key) || shopCopy(sentence)) continue;
      const separator = result.length ? 1 : 0;
      if (length + separator + sentence.length > limit) continue;
      seen.add(key);
      result.push(sentence);
      length += separator + sentence.length;
    }
  }
  return result.join(" ");
}

function absoluteImage(value: unknown, origin: string): string {
  const raw = typeof value === "object" && value !== null
    ? String((value as Record<string, unknown>).src || (value as Record<string, unknown>).url || "").trim()
    : String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw, origin);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

export function masterFeedBlockReason(product: TmProduct): "" | "without_chip" | "oem_chip" {
  if (!isAlternativeCartridge(product)) return "";
  const value = chipEvidence(product).value;
  const name = feedText(product.name).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  // Only an explicit attribute/evidence or the product's own name can block an
  // offer. Do not treat prose comparing another variant as the sold variant.
  if (value === "Bez čipu" || /\b(?:bez\s*[- ]?\s*(?:cipu|chipu)|no\s*[- ]?\s*chip(?!\s+required))\b/u.test(name)) return "without_chip";
  if (value === "S OEM čipom" || /\b(?:oem|originalny[m]?)\s*[- ]?\s*cip(?:om)?\b/u.test(name)) return "oem_chip";
  return "";
}

export function masterFeedRecord(product: TmProduct, origin = FEED_ORIGIN) {
  product = publicMaximGuarantee(product);
  const type = feedText(product.product_type_key) || "product";
  const title = feedText(product.name);
  const slug = feedText(product.slug);
  const image = absoluteImage(product.image || product.images?.[0], origin);
  const images = [...new Set([image, ...(Array.isArray(product.images) ? product.images.map((item: unknown) => absoluteImage(item, origin)) : [])].filter(Boolean))];
  const usableImages = images.filter(url => !PLACEHOLDER.test(url));
  const alternative = isAlternativeCartridge(product);
  const own = cartridgeIdentifiers(product);
  const brand = storefrontBrand(product);
  const verifiedBrand = verifiedFeedBrand(product);
  const explicitGtin = type === "original" ? cleanGtin(product.gtin || product.global_unique_id) : own.gtin;
  const explicitMpn = type === "original" ? cleanMpn(product.mpn) : own.mpn;
  const price = Number(product.price);
  const regular = Number(product.regular_price);
  const regularPrice = Number.isFinite(regular) && regular > price ? regular : price;
  const stockRaw = product.stock_quantity;
  const stockQuantity = stockRaw != null && String(stockRaw).trim() && Number.isFinite(Number(stockRaw))
    ? Math.max(0, Math.trunc(Number(stockRaw))) : null;
  const compatibility = catalogPrinterNames(product);
  const chip = chipEvidence(product);
  const facts = offerFacts(product);
  // Keep the original customer copy separately; the feed uses only its short
  // product-specific prose and the structured catalogue facts.
  const sourceSummary = mergeFeedText([feedText(product.short_description_html || product.description || product.description_html || title)], 2500);
  const record = {
    version: MASTER_FEED_VERSION,
    id: feedText(product.id || product.sku || slug), sku: feedText(product.sku),
    title, slug, url: slug ? origin + "/produkt/" + encodeURIComponent(slug) : "",
    type, typeLabel: feedText(product.product_type_label), material: merchantMaterialType(product),
    brand, verifiedBrand,
    // The storefront fallback is not proof of manufacturer/identifier identity.
    brandStatus: verifiedBrand ? "verified_catalogue" : brand ? "storefront_label" : "missing",
    printerBrand: alternative || type === "product" ? resolvedPublicationBrand(product) : "",
    manufacturer: cleanProductBrand(product.manufacturer_name),
    gtin: explicitGtin, mpn: explicitMpn,
    gtinStatus: explicitGtin ? "catalogue_value" : "unverified_or_missing",
    mpnStatus: explicitMpn ? "catalogue_value" : "unverified_or_missing",
    oemReferences: displayOemCodes(product), searchCodes: feedSearchCodes(product),
    compatibility, color: feedVariantColor(product), capacity: feedText(product.capacity),
    warranty: feedText(product.warranty), maximGuaranteeVersion: feedText(product.maxim_guarantee_version), maximBundleVerified: product.maxim_bundle_verified === true, ...(product.maxim_ready_evidence ? {maximReadyEvidence: feedText(product.maxim_ready_evidence)} : {}), chip: chip.value, chipLimitation: chip.limitation,
    chipGuarantee: supplierCurrentChipGuarantee(product), restriction: hpPlusRestriction(product),
    packContents: packContents(product), facts, sourceSummary,
    price, regularPrice, salePrice: regularPrice > price ? price : null,
    stockQuantity, availability: catalogOfferAvailability(product), condition: type === "renovated" ? "refurbished" : "new",
    image, images, usableImages, imageStatus: usableImages.length ? "url_only" : "missing_or_placeholder",
    eligible: publicationEligibleProduct(product), blockedReason: masterFeedBlockReason(product),
  } as const;
  return record;
}

export type MasterFeedRecord = ReturnType<typeof masterFeedRecord>;

// Remove only standalone repetition of authoritative catalogue values. More
// detailed product prose is retained rather than re-generated by AI.
function echoesFact(sentence: string, record: MasterFeedRecord): boolean {
  const s = normalized(sentence).replace(/\s+/gu, " ");
  const amount = (v: string) => normalized(v).replace(/\s+/gu, "");
  const cap = s.match(/^(?:kapacita|výťažnosť|výdatnosť)\s*:?\s*(.*)$/iu);
  if (cap && record.capacity && amount(cap[1]) === amount(record.capacity)) return true;
  const warranty = s.match(/^záruka\s*:?\s*(.*)$/iu);
  if (warranty && record.warranty && amount(warranty[1]) === amount(record.warranty)) return true;
  if (record.chip && s === normalized(record.chip)) return true;
  if (record.chipGuarantee && s === normalized(record.chipGuarantee)) return true;
  return record.facts.some(({ name, value }) => s === normalized(name + ": " + value));
}

export function masterProductCopy(record: MasterFeedRecord): string {
  return sentences(record.sourceSummary)
    .filter(sentence => !echoesFact(sentence, record))
    .join(" ");
}

export function masterFactText(record: MasterFeedRecord): string {
  return record.facts.map(({name,value}) => name + ": " + value + ".").join(" ");
}

export function masterCatalogDescription(record: MasterFeedRecord, limit = 5000): string {
  const factText = masterFactText(record);
  const copy = masterProductCopy(record);
  // No invented features. Preserve the catalogue's prose, put the identifier
  // and verified technical facts first, including entire declared models.
  return mergeFeedText([record.title + ".", factText, copy], limit) || record.title.slice(0, limit);
}

export function buildMasterFeed(products: TmProduct[], generatedAt: string, origin = FEED_ORIGIN) {
  return { version: MASTER_FEED_VERSION, generatedAt, records: products.map(product => masterFeedRecord(product, origin)) };
}

/** Internal quality report: gaps are not a claim that an identifier exists. */
export function auditMasterFeed(records: MasterFeedRecord[]) {
  const counts: Record<string, number> = {};
  const issues: { id: string; sku: string; issues: string[] }[] = [];
  const ids = new Set<string>();
  const urls = new Set<string>();
  for (const p of records) {
    const reasons: string[] = [];
    if (!p.id || !p.slug || !p.title) reasons.push("missing_identity");
    if (p.id && ids.has(p.id)) reasons.push("duplicate_id");
    if (p.url && urls.has(p.url)) reasons.push("duplicate_url");
    if (p.id) ids.add(p.id);
    if (p.url) urls.add(p.url);
    if (!Number.isFinite(p.price) || p.price <= 0) reasons.push("invalid_price");
    if (!p.eligible) reasons.push("publication_ineligible");
    if (p.blockedReason) reasons.push(p.blockedReason);
    if (!p.usableImages.length) reasons.push("missing_usable_image");
    if (!p.verifiedBrand) reasons.push("manufacturer_review");
    if (!p.gtin) reasons.push("gtin_unverified_or_missing");
    if (!p.mpn) reasons.push("mpn_unverified_or_missing");
    if (!p.material) reasons.push("category_review");
    if (p.material === "toner" || p.material === "ink") {
      if (!p.capacity) reasons.push("capacity_review");
      if (!p.color) reasons.push("color_review");
      if (!p.oemReferences && p.type !== "product") reasons.push("oem_review");
      if (!p.compatibility.length && p.type !== "product") reasons.push("compatibility_review");
    }
    if (p.availability === "unknown") reasons.push("availability_review");
    for (const reason of reasons) counts[reason] = (counts[reason] || 0) + 1;
    if (reasons.length) issues.push({ id: p.id, sku: p.sku, issues: reasons });
  }
  return { count: records.length, counts, issues };
}
