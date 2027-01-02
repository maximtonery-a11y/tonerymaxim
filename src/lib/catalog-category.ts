/** Customer-facing material category. Classify the offered item, not words in
 * its description or a compatible printer model. A pack is still a toner or
 * ink product even when its title only says "sada". */
export const CATALOG_CATEGORIES = ["tonery", "atramentove-naplne", "opticke-valce", "ostatne-komponenty"] as const;
export type CatalogCategory = typeof CATALOG_CATEGORIES[number];
const fold = (value: unknown) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
type Product = Record<string, any>;
const other = /\b(?:odpadov\w*|waste|zapekac\w*|fixac\w*|fuser|prenosov\w*|transfer\s*(?:belt|unit)|pask\w*|ribbon|udrzb\w*|maintenance|service\s*kit|papier|label\s*tape|etiket\w*|buzirk\w*|developer|vyvojni\w*|faxov\w*\s+foli\w*|stuha)\b/;
const drum = /\b(?:optick\w*|valec|valce|valcov\w*|fotovalec|drum\w*|opc|zobrazovac\w*|imag(?:ing|e)\s*unit)\b/;
const ink = /\b(?:atrament\w*|inkjet|ink)\b/;
const toner = /\btoner\w*\b/;
const genericInk = /\b(?:napln\w*|cartridge|kazet\w*)\b/;
const pack = /\b(?:sada|sady|set|suprava|multipack|duopack|cmyk|cmy)\b|\([2-9]\d* ks\)/;
const laserCode = /\b(?:crg|cf|ce|cb|cc|q|w|tn|tk|mlt|clt|c-exv|t-exv)\s*-?\s*\d{2,5}[a-z0-9]*\b/;
const inkCode = /\b(?:bci|cli|pgi|gi|pfi|lc|bt|t0|t1|t2|t3|t4|t5|t6|t7|t8|t9)\s*-?\s*\d[a-z0-9]*\b/;
function kind(text: string): CatalogCategory | "" {
  if (other.test(text)) return "ostatne-komponenty";
  if (drum.test(text)) return "opticke-valce";
  if (ink.test(text)) return "atramentove-naplne";
  if (toner.test(text)) return "tonery";
  return "";
}
export function catalogCategory(product: Product): CatalogCategory {
  const name = fold(product.name);
  const ownKind = kind(name);
  if (ownKind) return ownKind;
  // Woo taxonomy and its material label are stronger evidence than aliases.
  const categoryText = fold([product.product_type_detail_label, ...(Array.isArray(product.categories)
    ? product.categories.map((row: any) => typeof row === "string" ? row : row?.name || row?.slug)
    : [])].filter(Boolean).join(" ").replaceAll("-", " "));
  const metadataKind = kind(categoryText);
  // A set may have an ambiguous OEM prefix (e.g. HP CB321EE is ink, CB540A is toner).
  // A consistent printer technology is therefore stronger evidence.
  if (pack.test(name) || genericInk.test(name)) {
    const printers = Array.isArray(product.compatible_printers) ? product.compatible_printers : [];
    const families = printers.map(fold);
    const isLaser = (s: string) => /\b(?:laserjet|laser|i-sensys|laserclass)\b/.test(s);
    const isInk = (s: string) => /\b(?:deskjet|officejet|envy|photosmart|pixma|maxify|ecotank|workforce|stylus|inkjet|smart[ -]?tank|designjet|pagewide)\b/.test(s);
    const known = families.filter(x => isLaser(x) || isInk(x));
    if (known.length && known.every(x => isLaser(x) && !isInk(x))) return "tonery";
    if (known.length && known.every(x => isInk(x) && !isLaser(x))) return "atramentove-naplne";
  }
  if (metadataKind) return metadataKind;
  // For sets lacking material in their names, use the actual OEM identity.
  const identity = fold([product.name, product.oem_codes, product.mpn].filter(Boolean).join(" "));
  if (pack.test(name) || genericInk.test(name) || /chroma optimizer/.test(name)) {
    if (laserCode.test(identity) && !inkCode.test(identity)) return "tonery";
    if (inkCode.test(identity) && !laserCode.test(identity)) return "atramentove-naplne";
  }
  if (genericInk.test(name)) return "atramentove-naplne";
  return "ostatne-komponenty";
}
