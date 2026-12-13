import { isSpecialChipVariantProduct, type TmProduct } from "./tm-products-cache.ts";
import { chipVariant } from "./product-chip.ts";

export function isPrinterDevice(p: Record<string, any>) {
  return p.product_type_key === "product" && /(?:^|\s)(?:tlačiareň|printer)(?:[\s.,]|$)/i.test(p.name || "");
}

// Keep the directory, suggestions and rendered rows on the same publication rules.
// One cartridge can appear on hundreds of model cards. A refreshed catalogue
// provides new objects, so previous generations are not retained.
const supplyCache = new WeakMap<TmProduct, boolean>();

export function isPrinterSupply(p: TmProduct) {
  const cached = supplyCache.get(p);
  if (cached !== undefined) return cached;
  const result = classifySupply(p);
  supplyCache.set(p, result);
  return result;
}

function classifySupply(p: TmProduct) {
  if (isPrinterDevice(p) || isSpecialChipVariantProduct(p)) return false;
  const variant = chipVariant(p);
  return !variant || variant.key === "ready-chip";
}
