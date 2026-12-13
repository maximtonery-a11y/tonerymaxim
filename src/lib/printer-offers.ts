import { isSpecialChipVariantProduct, type TmProduct } from "./tm-products-cache.ts";
import { chipVariant } from "./product-chip.ts";

export function isPrinterDevice(p: Record<string, any>) {
  return p.product_type_key === "product" && /(?:^|\s)(?:tlačiareň|printer)(?:[\s.,]|$)/i.test(p.name || "");
}

// Keep the directory, suggestions and rendered rows on the same publication rules.
export function isPrinterSupply(p: TmProduct) {
  if (isPrinterDevice(p) || isSpecialChipVariantProduct(p)) return false;
  const variant = chipVariant(p);
  return !variant || variant.key === "ready-chip";
}
