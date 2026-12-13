// Verified 2026-10-14 against Lexmark's exact 56F2X0E device list.
// The supplier names SKU 16043 as a replacement for this exact OEM cartridge.
// Use its OEM device list only for this record, and only when supplier models
// are missing. This is not a brand/number heuristic or a firmware guarantee.
export const lexmark56F2X0E = {
  id: 53282,
  sku: '16043',
  source: 'https://www.lexmark.com/sk_sk/printers/supply/11899/Lexmark-56F2X0E-Black-Extra-High-Yield-Corporate-Toner-Cartr',
  printers: [
    'Lexmark MX521de', 'Lexmark MS421dw', 'Lexmark MS521dn',
    'Lexmark MX521ade', 'Lexmark MX622ade', 'Lexmark MS621dn',
    'Lexmark MX522adhe', 'Lexmark MS622de', 'Lexmark MX622adhe',
    'Lexmark MS421dn', 'Lexmark MX421ade',
  ],
};

// Only expand the six models explicitly listed in these Woo product titles.
// Never extend the list to similar models, new SKUs or a different region.
const sharp61 = new Map([
  [51180, ["043456", "MX-61GTBB"]],
  [51182, ["043457", "MX-61GTCB"]],
  [51184, ["043458", "MX-61GTMB"]],
]);

export function fillVerifiedCompatibility(product: Record<string, any>) {
  const match = sharp61.get(Number(product.id));
  const title = String(product.name || "");
  if (match && product.sku === match[0] && title.startsWith("SHARP originál toner " + match[1] + " ")
    && title.includes(" MX-3050N/3060N/3070N/3550N/3560N/3570N ")
    && !product.compatible_printers?.length && !product.printers?.length) {
    product.compatible_printers = ["3050N", "3060N", "3070N", "3550N", "3560N", "3570N"].map(model => "Sharp MX-" + model);
    product.printers = product.compatible_printers;
    product.compatibility_source = "WooCommerce " + match[0];
    return true;
  }
  if (Number(product.id) !== lexmark56F2X0E.id || String(product.sku) !== lexmark56F2X0E.sku
    || !/\bLexmark\b/i.test(product.name || '') || !/\b56F2X0E\b/i.test(product.name || '')
    || product.compatible_printers?.length || product.printers?.length) return false;
  product.compatible_printers = [...lexmark56F2X0E.printers];
  product.printers = product.compatible_printers;
  product.compatibility_source = lexmark56F2X0E.source;
  return true;
}
