export interface CanonRegionalPrinterGuide {
  model: string;
  slug: string;
  family: string;
  standard: readonly [string, string, string, string];
  highYield: readonly [string, string, string, string];
  source: string;
}

export const canonRegionalPrinterGuides = {
  mf644cdw: {
    model: "MF644Cdw",
    slug: "canon-imageclass-mf644cdw",
    family: "054",
    standard: ["3024C001", "3023C001", "3022C001", "3021C001"],
    highYield: ["3028C001", "3027C001", "3026C001", "3025C001"],
    source: "https://www.cla.canon.com/en_US/app/pdf/brochures/laser_printer/MF64X_Brochure.pdf#page=4",
  },
  mf634cdw: {
    model: "MF634Cdw",
    slug: "canon-imageclass-mf634cdw",
    family: "045",
    standard: ["1242C001", "1241C001", "1240C001", "1239C001"],
    highYield: ["1246C001", "1245C001", "1244C001", "1243C001"],
    source: "https://downloads.canon.com/nw/printer/products/printers-and-multifunction/imageclass-series/imageclass-mf600s/setup-sheets/MF600s-Spec-Sheet-FINAL.pdf#page=4",
  },
} as const satisfies Record<string, CanonRegionalPrinterGuide>;

export function canonRegionalPrinterPath(guide: CanonRegionalPrinterGuide): string {
  return `/tlaciarne/canon/${guide.slug}`;
}

export function canonRegionalPrinterAlias(model: string | undefined): string | undefined {
  const match = /^(?:canon-|canon-color-imageclass-|canon-imageclass-)?(mf644cdw|mf634cdw)$/i.exec(model || "");
  if (!match) return undefined;
  const guide = canonRegionalPrinterGuides[match[1].toLowerCase() as keyof typeof canonRegionalPrinterGuides];
  return model === guide.slug ? undefined : canonRegionalPrinterPath(guide);
}
