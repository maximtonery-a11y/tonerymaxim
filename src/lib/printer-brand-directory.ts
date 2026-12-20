import { entitySlug, findBrand, printerBrandForName, validIndexableProduct } from "./seo-catalog.ts";
import { isPrinterSupply } from "./printer-offers.ts";
import { resolvedPublicationBrand } from "./product-publication-policy.ts";
import type { TmProduct } from "./tm-products-cache.ts";

export type PrinterBrandDirectoryEntry = { slug: string; title: string; url: string; hasModels: boolean };

// Keep the familiar order of the popular tiles, not a limit on the assortment.
const preferred = ["hp", "brother", "canon", "epson", "samsung", "xerox", "lexmark", "kyocera", "oki", "ricoh", "toshiba", "dell"];
const rank = new Map(preferred.map((slug, index) => [slug, index]));
export const isPreferredPrinterBrand = (slug: string) => rank.has(slug);
const directories = new WeakMap<TmProduct[], PrinterBrandDirectoryEntry[]>();

// Both responsive grids, their ItemList and the model-selector API use the same
// catalogue generation. Store only a small directory, not another printer index.
export function printerBrandDirectory(products: TmProduct[]): PrinterBrandDirectoryEntry[] {
  const cached = directories.get(products);
  if (cached) return cached;
  const bySlug = new Map<string, PrinterBrandDirectoryEntry>();
  const seenModelNames = new Set<string>();
  for (const product of products) {
    if (!validIndexableProduct(product) || !isPrinterSupply(product)) continue;
    // This is the printer brand, NOT the cartridge manufacturer (ORINK etc.).
    const facetBrand = resolvedPublicationBrand(product);
    const slug = entitySlug(facetBrand);
    if (slug && !bySlug.has(slug)) {
      bySlug.set(slug, {
        slug, title: findBrand(slug)?.name || facetBrand, hasModels: false,
        url: `/produkty?${new URLSearchParams({ refine: "1", brand: facetBrand })}`,
      });
    }
    const labels = Array.isArray(product.compatible_printers) ? product.compatible_printers
      : Array.isArray(product.printers) ? product.printers : [];
    for (const label of labels) {
      const name = String(label || "").trim();
      if (!/\d/.test(name) || seenModelNames.has(name)) continue;
      seenModelNames.add(name);
      const brand = printerBrandForName(name);
      if (brand) bySlug.set(brand.slug, {
        slug: brand.slug, title: brand.name, hasModels: true, url: `/tlaciarne/${brand.slug}`,
      });
    }
  }
  const result = [...bySlug.values()].sort((a, b) =>
    (rank.get(a.slug) ?? preferred.length) - (rank.get(b.slug) ?? preferred.length)
    || a.title.localeCompare(b.title, "sk", { sensitivity: "base" }));
  directories.set(products, result);
  return result;
}

// Preserve navigation during a temporary unavailable catalogue; do not cache
// this fallback as if it represented the current assortment.
export function fallbackPrinterBrands(): PrinterBrandDirectoryEntry[] {
  return preferred.flatMap(slug => {
    const brand = findBrand(slug);
    return brand ? [{ slug, title: brand.name, hasModels: true, url: `/tlaciarne/${slug}` }] : [];
  });
}
