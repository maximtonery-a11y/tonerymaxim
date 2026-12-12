import { cleanGtin, cleanMpn, cleanProductBrand } from "./product-identifiers.ts";
import type { TmProduct } from "./tm-products-cache.ts";

const ALIASES: Record<string, string> = {
  hp: "HP", "hewlett packard": "HP", canon: "Canon", brother: "Brother",
  epson: "Epson", xerox: "Xerox", samsung: "Samsung", lexmark: "Lexmark",
  kyocera: "Kyocera", oki: "OKI", ricoh: "Ricoh", dell: "Dell", utax: "Utax",
  toshiba: "Toshiba", panasonic: "Panasonic", sharp: "Sharp", pantum: "Pantum",
  dymo: "Dymo", ibm: "IBM", develop: "Develop", minolta: "Konica Minolta",
  konica: "Konica Minolta", "konica minolta": "Konica Minolta", philips: "Philips",
  star: "STAR", seikosha: "Seikosha", selex: "Selex", olivetti: "Olivetti",
  citizen: "Citizen", fujitsu: "Fujitsu", casio: "Casio",
};
const BRAND_MATCHERS = Object.entries(ALIASES).map(([alias, brand]) => {
  const escaped = alias.replace(/[.*+?^()|[\]\\]/g, "\\$&");
  return { brand, pattern: new RegExp('(^|[^a-zá-ž0-9])' + escaped + '([^a-zá-ž0-9]|$)', "iu") };
});
const resolvedBrandCache = new WeakMap<TmProduct, string>();

function clean(value: unknown): string {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function canonical(value: unknown): string {
  return ALIASES[clean(value).toLocaleLowerCase("sk")] || "";
}

export function isPrinterBrand(value: string): boolean {
  return Boolean(canonical(value));
}

function brandsInName(name: string): string[] {
  const found = new Set<string>();
  for (const matcher of BRAND_MATCHERS) {
    if (matcher.pattern.test(name)) found.add(matcher.brand);
  }
  return [...found];
}

/** Značku vráti iba z jednoznačného zdroja, nikdy ju neodhaduje podľa tlačiarne. */
export function resolvedPublicationBrand(product: TmProduct): string {
  const cached = resolvedBrandCache.get(product);
  if (cached !== undefined) return cached;
  const explicit = canonical(product.product_brand);
  const name = clean(product.name);
  const named = brandsInName(name);
  let resolved = "";
  if (explicit) {
    resolved = named.length > 1 && !named.includes(explicit) ? "" : explicit;
  } else if (named.length === 1) {
    resolved = named[0];
  } else if (named.length > 1) {
    resolved = named.find((brand) => name.toLocaleLowerCase("sk").startsWith(brand.toLocaleLowerCase("sk"))) || "";
  } else if (/\bC\s*-?\s*EXV\s*-?\s*\d/i.test(name)) {
    resolved = "Canon";
  }
  resolvedBrandCache.set(product, resolved);
  return resolved;
}

export function verifiedFeedBrand(product: TmProduct): string {
  if (product.product_type_key === "original") return resolvedPublicationBrand(product);
  const brand = cleanProductBrand(product.cartridge_brand || product.manufacturer_brand);
  const matchesPrinter = isPrinterBrand(brand) && canonical(brand) === resolvedPublicationBrand(product);
  if (brand && !matchesPrinter && !/^(?:tonery[ ._-]*maxim(?:\.sk)?|colou?riq(?:\.store)?)$/i.test(brand)) return brand;
  // The storefront and supplier record for this unit both identify ORINK.
  // Stop publishing the fallback if the SKU or the storefront identity changes.
  if (product.product_type_key === "compatible" && String(product.sku) === "300918") {
    const description = clean(product.description).slice(0, 250);
    if (/^(?:čierny )?kompatibilný toner ORINK pre Canon C[- ]EXV\s*33\b/iu.test(description)) return "ORINK";
  }
  // For alternatives, the printer brand in the catalogue is a compatibility
  // label. HATONA is explicitly identified on the branded product cards.
  return /\bHATONA\b/i.test(String(product.name || "")) ? "HATONA" : "";
}

// Some older imports have no consumable type. The supplier lists these three
// TN227 colours as compatible and the five refill inks as universal.
const untypedAlternatives = new Set(["443281769", "443281770", "443281771", "30017", "30021", "30022", "30023", "30024"]);

/** Shared by product details, Product JSON-LD, AI XML and both GPT catalogues.
 * Paid channels retain their separate verified identifier policy. */
export function storefrontBrand(product: TmProduct): string {
  const verified = verifiedFeedBrand(product);
  if (verified) return /^hatona$/i.test(verified) ? "Hatona" : verified;
  if (product.product_type_key === "renovated") return "Abix";
  const sku = clean(product.sku);
  if (product.product_type_key === "product") {
    if (!untypedAlternatives.has(sku) && !/(?:^alt\.\s|\bcomp\.?$)/i.test(clean(product.name))) {
      // Preserve the existing catalogue brand for equipment and other goods.
      return canonical(product.product_brand);
    }
  } else if (product.product_type_key !== "compatible") return "";

  // A changed identity on the ORINK record must be reviewed, not rebranded.
  if (sku === "300918" || /\bORINK\b/i.test(product.name + " " + (product.description || "").slice(0, 250))) return "";
  return "toneryMAXIM";
}

export function isAlternativeCartridge(product: TmProduct): boolean {
  return product.product_type_key === "compatible" || product.product_type_key === "renovated";
}

// Only cartridge-specific fields can identify a third-party item. Legacy GTIN
// and MPN on these records can describe the original cartridge it replaces.
export function cartridgeIdentifiers(product: TmProduct) {
  const gtin = clean(product.cartridge_gtin);
  return {
    gtin: /^(?!0+$)\d+$/.test(gtin) ? cleanGtin(gtin) : "",
    mpn: cleanMpn(product.cartridge_mpn),
  };
}

export function publicationEligibleProduct(product: TmProduct): boolean {
  return Boolean(resolvedPublicationBrand(product)
    && clean(product.slug)
    && clean(product.name)
    && Number(product.price || 0) > 0);
}
