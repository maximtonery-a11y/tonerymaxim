import { oemCodes } from "./merchant-products.ts";
import { productOemIdentityValue } from "./catalog-query.ts";
import { resolvedPublicationBrand } from "./product-publication-policy.ts";
import { normalize, stripHtml, type TmProduct } from "./tm-products-cache.ts";

const shade = /(?:veľmi\s+|v\.\s*)?svetl[áo]\s*(?:čierna|azúrová|purpurová|sivá)|(?:foto\s*|matná\s+)(?:čierna|azúrová|purpurová|sivá)/iu;

/** The compact storefront colour can group distinct photo inks into one base colour. */
export function feedVariantColor(product: TmProduct): string {
  const base = String(product.color || product.farba || "").trim();
  if (!["cierna", "azurova", "purpurova", "siva"].includes(normalize(base))) return base;
  const text = stripHtml(String(product.description || product.short_description_html || "").slice(0, 1000));
  const labelled = text.match(/(?:^|\s)Farba:\s*([^:;|]{1,60})/iu)?.[1]?.trim() || "";
  const fromLabel = labelled.match(shade);
  const match = fromLabel?.index === 0 ? fromLabel[0] : String(product.name || "").match(shade)?.[0];
  return match && normalize(match).endsWith(normalize(base)) ? match : base;
}

// These are printed catalogue designations. An alternative may use the OEM's
// number as a reference without being made by that manufacturer.
export function feedSearchCodes(product: TmProduct): string[] {
  const title = String(product.name || "").toUpperCase();
  const separated = /\b(?:C[- ]?EXV\s+\d{1,8}|(?:CRG|PGI|CLI|BCI|TN|DR|TK|ML|LX|ERC|KX-P|PFA|LC|T|C|E)\s+\d{2,8})[A-Z]{0,4}\b/g;
  const explicit = productOemIdentityValue(product).toUpperCase()
    .replace(separated, code => code.replace(/\s+/g, ""))
    .split(/[\s,;|/]+/).filter(code => /\d/.test(code));
  const codes = [...oemCodes(product), ...explicit];
  for (const match of title.matchAll(/\((?:NO\.?\s*)?(\d{2,12})\)/g)) codes.push(match[1]);
  // DYMO labels also carry the five-digit reference after words such as “originál páska”.
  if (/\bDYMO\b/.test(title)) {
    for (const match of title.matchAll(/\bDYMO\s+(?:(?:ORIGINÁL(?:NA)?|PÁSKA)\s+)*(\d{5})\b/g)) codes.push(match[1]);
  }
  // Printed prefixes may be separated from their number by whitespace.
  codes.push(...(title.match(separated) || []), ...(title.match(/\bCARTRIDGE [A-Z]\b/g) || []));
  const brand = resolvedPublicationBrand(product).toUpperCase();
  if (brand && title.startsWith(brand + " ")) {
    const numeric = title.slice(brand.length).trimStart().match(/^(?:NO\.?\s*)?(\d{2,12})(?=$|\s|[()])(?!(?:\s*(?:ML|MM|STRÁN|PAGES)\b))/);
    if (numeric) codes.push(numeric[1]);
  }
  for (const code of [...codes]) {
    if (code.includes("/")) codes.push(...code.split("/").filter(part => /[A-Z]/i.test(part) && /\d/.test(part)));
  }
  const refs = new Set<string>();
  for (const code of codes) {
    if (/^\d+(?:[.,]\d+)?(?:ML|MM|CM|KS|STR|PAGES)$/i.test(code)) continue;
    if (/^\d{1,2}K$/i.test(code) && !explicit.includes(code)) continue;
    const compact = code.replace(/[^A-Z0-9]/gi, "").toUpperCase();
    if (!compact) continue;
    if (!/\s/.test(code)) refs.add(code);
    refs.add(compact);
  }
  return [...refs];
}
