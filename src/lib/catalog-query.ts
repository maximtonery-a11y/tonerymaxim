import { isOkiModel, okiModelIdentity } from "./oki-printer-model.ts";
export type CatalogProduct = Record<string, any>;
import { consumablePrinterFamilyKey } from "./printer-model-family.ts";

function normalize(value: unknown) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function compactKey(value: unknown) {
  return normalize(value).replace(/[^a-z0-9]/g, "");
}

export function explicitSkuFromMessage(message: string): string | null {
  return message.match(/\bsku\s*[:#-]?\s*([a-z0-9][a-z0-9_-]{1,99})\b/i)?.[1] || null;
}

export const CATALOG_BRANDS = [
  "Konica Minolta",
  "Panasonic",
  "Samsung",
  "Lexmark",
  "Kyocera",
  "Toshiba",
  "Brother",
  "Canon",
  "Epson",
  "Xerox",
  "Ricoh",
  "Dell",
  "Utax",
  "OKI",
  "HP",
  "Sharp",
  "Pantum",
  "Philips",
  "IBM",
] as const;

// These rules are constant. Rebuilding all brand expressions for every
// product/printer comparison blocked unrelated storefront requests.
const BRAND_MATCHERS = CATALOG_BRANDS.map((brand) => ({
  brand,
  compact: compactKey(brand),
  pattern: new RegExp(`(^|[^a-z0-9])${normalize(brand).replace(/\s+/g, "[\\s-]*")}([^a-z0-9]|$)`, "i"),
}));

type PrinterMatchMetadata = { brandKeys: string[]; family: string };
const PRINTER_MATCH_METADATA = new Map<string, PrinterMatchMetadata>();
const PRINTER_MATCH_METADATA_MAX = 8_192;

function printerMatchMetadata(value: unknown): PrinterMatchMetadata {
  const raw = String(value || "");
  const cached = PRINTER_MATCH_METADATA.get(raw);
  if (cached) return cached;
  const next = { brandKeys: detectBrands(raw).map(compactKey), family: consumablePrinterFamilyKey(raw) };
  // Metadata depends only on this string, so it stays correct across catalogue
  // generations. Oversized values still match normally without being retained.
  if (raw.length <= 512) {
    PRINTER_MATCH_METADATA.set(raw, next);
    while (PRINTER_MATCH_METADATA.size > PRINTER_MATCH_METADATA_MAX) {
      const oldest = PRINTER_MATCH_METADATA.keys().next().value;
      if (oldest === undefined) break;
      PRINTER_MATCH_METADATA.delete(oldest);
    }
  }
  return next;
}

export type CatalogQueryAnalysis = {
  raw: string;
  normalized: string;
  compact: string;
  brands: string[];
  referenceTokens: string[];
  hasReference: boolean;
};

export type ExactCatalogMatch = {
  product: CatalogProduct;
  score: number;
  matchedReferences: string[];
};

export type ExactPrinterCatalogMatch = {
  product: CatalogProduct;
  score: number;
  matchedPrinters: string[];
};

// Memoizácia odvodených search hodnôt. Produktová cache používa počas života
// procesu tie isté objekty, takže drahé parsovanie identity/atribútov/tlačiarní
// nemusíme opakovať pri každom dotaze ani pri negatívnom vyhľadávaní.
const PRODUCT_IDENTITY_ALIASES = new WeakMap<object, Set<string>>();
const PRODUCT_CURRENT_IDENTITY_ALIASES = new WeakMap<object, Set<string>>();
const PRODUCT_BRAND_CACHE = new WeakMap<object, string>();
const PRODUCT_PRINTER_VALUES = new WeakMap<object, string[]>();
const REFERENCE_ALIASES_CACHE = new Map<string, Set<string>>();
// Táto mapa je iba výkonnostná memoizácia. Limit zabraňuje tomu, aby
// jednorazové alebo botom generované dotazy zostávali po celý život procesu.
const REFERENCE_ALIASES_CACHE_MAX = 5_000;

const QUERY_FILLER_WORDS = new Set([
  "aky",
  "aka",
  "ake",
  "do",
  "hladam",
  "mi",
  "mate",
  "najdi",
  "najst",
  "napln",
  "naplne",
  "na",
  "pre",
  "prosim",
  "produkt",
  "produktu",
  "potrebujem",
  "tlaciaren",
  "tlaciarne",
  "toner",
  "tonery",
  "ukaz",
  "zobraz",
]);

function alphanumericTokens(value: unknown) {
  return normalize(value)
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

function referenceAliases(value: unknown, includeMixedTokenSegments = true) {
  const rawValue = String(value || "");
  const cacheKey = `${includeMixedTokenSegments ? "1" : "0"}:${rawValue}`;
  const cached = REFERENCE_ALIASES_CACHE.get(cacheKey);
  if (cached) return cached;

  const aliases = new Set<string>();
  const tokens = alphanumericTokens(rawValue);

  for (let index = 0; index < tokens.length; index += 1) {
    const token = compactKey(tokens[index]);
    if (!token) continue;
    aliases.add(token);

    if (includeMixedTokenSegments) {
      const segments = token.match(/[a-z]+|\d+/g) || [];
      const firstNumber = segments.findIndex((segment) => /\d/.test(segment));
      if (firstNumber >= 0) {
        const numericSuffix = segments.slice(firstNumber).join("");
        if (numericSuffix) aliases.add(numericSuffix);
        aliases.add(segments[firstNumber]);
      }
    }

    const next = compactKey(tokens[index + 1] || "");
    // Séria a číslo bývajú oddelené pomlčkou alebo medzerou: CLP-320,
    // FS 1035, SP 3400, e-STUDIO 163. Pre prefixové hľadanie potrebujeme
    // aj spojený alias (clp320, fs1035, sp3400, studio163).
    if (/^[a-z]{1,12}$/.test(token) && !QUERY_FILLER_WORDS.has(token) && /^\d{1,8}(?:[a-z]{0,4}|xxlbk)$/.test(next)) {
      aliases.add(`${token}${next}`);
    }
    // Niektoré modelové rodiny majú medzi prefixom a číslom ešte písmeno:
    // MLT-D111L, DCP-L2532DW, MC-G02. Spojený alias musí vzniknúť rovnako
    // v dopyte aj v identite produktu/tlačiarne.
    if (/^(?:mlt|clt|dcp|mfc|hl|mc|tn)$/.test(token) && /^[a-z]\d{1,8}[a-z0-9]*$/.test(next)) {
      aliases.add(`${token}${next}`);
    }
    // Neviažeme vyhľadávanie na žiadny zoznam farieb ani kapacitných koncoviek.
    // Ak je kód rozdelený medzerou/pomlčkou (napr. 247 GY), spojíme ho
    // všeobecne; význam koncovky určuje iba reálny katalógový kód.
    if (/^\d{2,8}$/.test(token) && /^[a-z]{1,4}$/.test(next)) {
      aliases.add(`${token}${next}`);
    }
  }

  REFERENCE_ALIASES_CACHE.set(cacheKey, aliases);
  if (REFERENCE_ALIASES_CACHE.size > REFERENCE_ALIASES_CACHE_MAX) {
    const oldest = REFERENCE_ALIASES_CACHE.keys().next().value;
    if (oldest) REFERENCE_ALIASES_CACHE.delete(oldest);
  }
  return aliases;
}

function detectBrands(value: unknown) {
  const normalized = normalize(value);
  const compact = compactKey(value);

  const detected = BRAND_MATCHERS.filter(({ pattern, compact: compactBrand }) =>
    pattern.test(normalized) || compact.startsWith(compactBrand) && /\d/.test(compact.slice(compactBrand.length))
  ).map(({ brand }) => brand);

  // Zákazníci bežne skracujú Konica Minolta iba na „Konica“.
  if (/(^|[^a-z0-9])konica([^a-z0-9]|$)/.test(normalized) && !detected.includes("Konica Minolta")) {
    detected.push("Konica Minolta");
  }
  return detected;
}

function brandlessQuery(value: string, brands: string[]) {
  let normalized = normalize(value);
  let compact = compactKey(value);

  for (const brand of brands) {
    const normalizedBrand = normalize(brand);
    const compactBrand = compactKey(brand);
    normalized = normalized.replace(new RegExp(`(^|[^a-z0-9])${normalizedBrand.replace(/\s+/g, "[\\s-]*")}([^a-z0-9]|$)`, "gi"), " ");
    if (compact.startsWith(compactBrand)) {
      compact = compact.slice(compactBrand.length);
      // Pri zápise bez medzery (HP973, Canon054) hranicový regulárny výraz
      // značku z normalizovaného textu neodstránil a vznikli dva referenčné
      // tokeny: hp973 aj 973. Značku odstránime aj pred priamo nadväzujúcim
      // číslom; detekcia značky už prebehla vyššie.
      normalized = normalized.replace(new RegExp(`^\\s*${normalizedBrand}(?=\\d)`, "i"), " ");
    }
  }

  return { normalized: normalized.replace(/\s+/g, " ").trim(), compact };
}

function referenceTokensFromQuery(value: string, brands: string[]) {
  // Order quantities are not OEM/model references. Otherwise "3 ks a 4 ks"
  // creates synthetic codes such as "a4" and steals a quote's follow-up.
  const withoutQuantities = value.replace(/\b\d{1,3}\s*(?:ks|kus|kusy|kusov)\b/gi, ' ');
  const withoutBrand = brandlessQuery(withoutQuantities, brands);
  const aliases = referenceAliases(withoutBrand.normalized, false);
  // Zachovaj explicitné prefixové kódy aj vo vetách. Samotný tokenizer môže
  // pri „Hľadám MC-G02 odpadovú nádobu“ vidieť iba koncovku G02; celý OEM
  // kód je však stále jednoznačne prítomný v texte.
  for (const match of withoutBrand.normalized.matchAll(/(?:^|\s)(mc[ -]?g\d{2,}[a-z0-9-]*)\b/gi)) {
    aliases.add(compactKey(match[1]));
  }

  // Celý kompaktný zápis je užitočný pri samotnom kóde (CRG-054, HP305),
  // ale nie pri bežnej vete. Zo súvislej vety by vznikol jeden obrovský
  // alfanumerický token, ktorý následne potlačí presný číselný kód.
  const compactTokens = alphanumericTokens(withoutBrand.normalized)
    .filter((token) => !QUERY_FILLER_WORDS.has(token));
  const isStandaloneCode = compactTokens.length > 0 && compactTokens.length <= 2
    && compactTokens.filter((token) => /\d/.test(token)).length === 1
    && compactTokens.every((token) => /\d/.test(token) || /^[a-z]{1,4}$/.test(token));
  // Use only the code tokens: "Máte HP CF230X?" must not become
  // "matehpcf230x" and then discard its real CF230X reference.
  const standaloneCode = compactTokens.join('');
  if (isStandaloneCode) {
    aliases.add(standaloneCode);
    // Pri krátkom presnom kóde nesmie jeho koncovka fungovať ako druhý,
    // všeobecný OEM kód. MC-G02 tak zostane mcg02 a nevytvorí aj alias g02,
    // ktorý predtým priťahoval Konica A0WG02H. Rovnako WT-223CL nesmie
    // degradovať na všeobecné 223cl.
    if (/[a-z]/.test(standaloneCode)) {
      for (const token of [...aliases]) {
        if (token !== standaloneCode && token.length >= 2
          && (standaloneCode.startsWith(token) || standaloneCode.endsWith(token))) aliases.delete(token);
      }
    }
  }

  for (const filler of QUERY_FILLER_WORDS) aliases.delete(filler);
  const strongAliases = [...aliases].filter((token) => token.length >= 5
    && /^(?:mcg|wt|crg|clt|pgi|pfi|cli|tn|dr|cf|ce|tk|lc)/.test(token) && /\d/.test(token));
  for (const token of [...aliases]) {
    if (strongAliases.some((strong) => strong !== token && token.length >= 2
      && (strong.startsWith(token) || strong.endsWith(token)))) aliases.delete(token);
  }
  for (const token of [...aliases]) {
    const xlMatch = token.match(/^(\d{2,6})(?:xl|xxl)$/);
    if (xlMatch) aliases.delete(xlMatch[1]);
  }

  // Pri presnom OEM kóde (CRG-054, TN-2421...) je samotná číselná časť
  // príliš všeobecná. Napríklad 054 by inak spojilo Canon CRG-054 s HP
  // CN054AE. Samostatné číselné dopyty ako HP 305 zostávajú zachované.
  const hasAlphaNumericReference=[...aliases].some((token)=>/[a-z]/.test(token)&&/\d/.test(token));
  if(hasAlphaNumericReference){
    for(const token of [...aliases])if(/^\d{2,8}$/.test(token))aliases.delete(token);
  }

  return [...aliases]
    .filter((token) => /\d/.test(token) && token.length >= 2)
    .sort((left, right) => {
      const leftSpecificity = /[a-z]/.test(left) ? 1 : 0;
      const rightSpecificity = /[a-z]/.test(right) ? 1 : 0;
      return rightSpecificity - leftSpecificity || right.length - left.length;
    });
}

export function analyzeCatalogQuery(value: unknown): CatalogQueryAnalysis {
  const raw = String(value || "").trim();
  const brands = detectBrands(raw);
  const referenceTokens = referenceTokensFromQuery(raw, brands);

  return {
    raw,
    normalized: normalize(raw),
    compact: compactKey(raw),
    brands,
    referenceTokens,
    hasReference: referenceTokens.length > 0,
  };
}

function abbreviatedPackOems(product: CatalogProduct) {
  const name = String(product.name || "");
  if (!/sada|súprava|pack|bundle/i.test(name)) return "";
  return [...name.matchAll(/\b([A-Z0-9]*[A-Z][A-Z0-9]*?\d{2,5})((?:-\d){1,5})([A-Z]{1,2})\b/gi)]
    .flatMap(match => [match[1] + match[3], ...match[2].slice(1).split('-').map(digit => match[1].slice(0, -1) + digit + match[3])]).join(' ');
}

export function productOemIdentityValue(product: CatalogProduct) {
  const attributes = Array.isArray(product.attributes_all) ? product.attributes_all
    : Array.isArray(product.attributes) ? product.attributes : [];
  const explicit = [String(product.oem_codes || ''), ...attributes.filter((attribute: any) =>
    [attribute?.name, attribute?.slug].some(value => /^(?:pa)?oem$/.test(compactKey(value))))
    .flatMap((attribute: any) => [attribute?.value, ...(Array.isArray(attribute?.values) ? attribute.values : []), ...(Array.isArray(attribute?.options) ? attribute.options : [])])
    .filter(value => typeof value === 'string')].join(' ').trim();
  return explicit || abbreviatedPackOems(product);
}

export function productIdentityValue(product: CatalogProduct) {
  // A pack's abbreviated title does not spell every component code (CF530-1-2-3A).
  // Explicit OEM attributes are product identity, unlike printer compatibility or prose.
  return `${product.name || ""} ${product.sku || ""} ${product.slug || ""} ${productOemIdentityValue(product)}`;
}

/** Browsing fallback only: a truncated OEM such as CF53 may match CF530A.
 * Keep this separate from exact identity matching used for purchase resolution.
 * Never infer it from printer compatibility, descriptions or legacy slug aliases.
 */
export function partialProductCodeMatch(product: CatalogProduct, analysis: CatalogQueryAnalysis) {
  if (analysis.referenceTokens.length !== 1) return false;
  const reference = analysis.referenceTokens[0];
  if (reference.length < 4 || !/^(?=.*[a-z])(?=.*\d)[a-z0-9]+$/.test(reference)) return false;
  if (analysis.brands.length && !analysis.brands.some((brand) => compactKey(brand) === compactKey(productBrand(product)))) return false;
  let aliases = PRODUCT_CURRENT_IDENTITY_ALIASES.get(product);
  if (!aliases) {
    aliases = referenceAliases(`${product.name || ""} ${product.sku || ""} ${productOemIdentityValue(product)}`, false);
    PRODUCT_CURRENT_IDENTITY_ALIASES.set(product, aliases);
  }
  // Numeric-ended unfinished OEMs (CF53) can continue with digits or letters.
  // After a letter, allow only a real additional letter suffix (303X →
  // 303XL / 303XXL). Do not blur a complete colour/capacity code into another
  // number series. This is a browsing fallback, never an exact purchase match.
  return [...aliases].some((alias) => alias.length > reference.length && alias.startsWith(reference)
    && (/\d$/.test(reference) || /^[a-z]+$/.test(alias.slice(reference.length))));
}

export function isSearchPack(product: CatalogProduct) {
  return /\b(?:sada|sady|suprava|set|multipack|multi-pack|cmyk|twin)\b/.test(normalize(product.name || product.title || ''));
}

// The same product objects recur in printer lists, category pages and search.
// Use the title first: waste bottles and drums can also be filed under Tonery.
const compatibleRanks = new WeakMap<CatalogProduct, number>();
export function compatibleSupplyRank(product: CatalogProduct): number {
  if ((product.product_type_key || product.type) !== 'compatible') return 0;
  const cached = compatibleRanks.get(product);
  if (cached !== undefined) return cached;
  const name = normalize(product.name || product.title);
  const component = /\b(?:odpad|waste|udrzb|maintenance|servisn|zapekac|fixac|fuser|prenosov|transfer|paska|ribbon|cistiac|cip\b)/.test(name);
  const drum = /\b(?:foto)?val(?:ec|ce|ca|cov|com|ci)\b|\b(?:drum|opc|imaging unit|image unit|zobrazovac\w* jednotk\w*)\b/;
  const refill = /\b(?:toner|atrament|napln|kazet|cartridge|ink\b|inkjet)/;
  const categories = !component && !drum.test(name) && !refill.test(name) && Array.isArray(product.categories)
    ? normalize(product.categories.map((cat: any) => cat.name || cat.label || cat.slug || cat.value).join(' ')) : '';
  const isDrum = drum.test(name) || drum.test(categories);
  // A single shared imaging drum (e.g. HP CE314A) can be labelled CMYK.
  const pack = /\b(?:sada|sady|suprava|set|multi[ -]?pack|duopack|dual pack|twin(?:pack)?|[2-9]\s*ks)\b/.test(name)
    || (!isDrum && /\bcmyk\b/.test(name));
  // Toner/ink sets, drum sets, single cartridges, separate drums, then accessories.
  let rank = 4;
  if (!component) {
    if (pack) rank = isDrum ? 1 : 0;
    else if (isDrum) rank = 3;
    else if (refill.test(name) || refill.test(categories)) rank = 2;
  }
  compatibleRanks.set(product, rank);
  return rank;
}

/** An unfinished OEM may name a pack through a printed family alias:
 * CF530A (205A) -> HP 205A CMYK. Require brand AND printer agreement too. */
export function relatedPrefixPacks(products: CatalogProduct[], matches: CatalogProduct[]) {
  const families: { brand: string; code: string; printers: Set<string> }[] = [];
  for (const product of matches) {
    if (isSearchPack(product)) continue;
    for (const match of String(product.name || '').matchAll(/\(([^)]+)\)/g)) {
      const code = compactKey(match[1]);
      if (!/^(?=.*[a-z])(?=.*\d)[a-z0-9]{3,12}$/.test(code)) continue;
      const brand = productBrand(product);
      const printers = new Set(productPrinterValues(product).map(compactKey));
      if (brand && printers.size) families.push({ brand, code, printers });
    }
  }
  if (!families.length) return [];
  return products.filter(product => isSearchPack(product) && families.some(family =>
    productBrand(product) === family.brand
    && referenceAliases(product.name, false).has(family.code)
    && productPrinterValues(product).some(printer => family.printers.has(compactKey(printer)))));
}

/** Rank only already-matched results; a pack must never widen compatibility. */
export function searchPackPriority(product: CatalogProduct, query: string, printerQuery = false) {
  const text = normalize(query);
  const name = normalize(product.name || product.title || '');
  const isPack = isSearchPack(product);
  const singleColor = /\b(?:ciern\w*|cern\w*|black|azur\w*|cyan|purpur\w*|magenta|zlt\w*|yellow|samostatn\w*|jednotliv\w*)\b/.test(text);
  // A full colour-specific OEM (CF530A, TN247BK...) keeps single cartridges
  // first. H/XL are capacity families and can still have matching CMYK packs.
  const specificCode = (text.match(/\b[a-z]+\d+[a-z]+\b/g) || [])
    .some(code => !/(?:\d+h|\d+xl|\d+xxl)$/.test(code));
  if (singleColor) {
    if (isPack) return 0;
    const colors = [/\b(?:ciern\w*|cern\w*|black)\b/, /\b(?:azur\w*|cyan)\b/,
      /\b(?:purpur\w*|magenta)\b/, /\b(?:zlt\w*|yellow)\b/];
    return colors.some(color => color.test(text) && color.test(`${name} ${normalize(product.color || '')}`)) ? 2 : 1;
  }
  // A printer model such as HL-L3220CW also looks like a colour-specific OEM.
  if (specificCode && !printerQuery) return isPack ? 0 : 1;
  if ((product.product_type_key || product.type) === 'compatible') return -compatibleSupplyRank(product);
  return isPack ? 1 : 0;
}

export function productBrand(product: CatalogProduct) {
  if (product && typeof product === "object") {
    const cached = PRODUCT_BRAND_CACHE.get(product);
    if (cached !== undefined) return cached;
  }
  const identity = normalize(productIdentityValue(product));
  const categoryText = Array.isArray(product.categories)
    ? product.categories.map((category: any) => `${category?.name || ""} ${category?.slug || ""}`).join(" ")
    : "";
  const searchable = normalize(`${identity} ${categoryText}`);

  const result = CATALOG_BRANDS.find((brand) => {
    const normalizedBrand = normalize(brand);
    if (normalizedBrand === "hp") return /(^|[^a-z0-9])hp([^a-z0-9]|$)/.test(searchable) || searchable.includes("hewlett packard");
    return searchable.includes(normalizedBrand);
  }) || "";
  if (product && typeof product === "object") PRODUCT_BRAND_CACHE.set(product, result);
  return result;
}

function referenceMatchStrength(reference: string, aliases: Set<string>, allowFamilyPrefix = true) {
  if (aliases.has(reference)) return 3;

  if (/^\d{2,6}$/.test(reference)) {
    // Číselné rodiny atramentov nemajú iba koncovky XL/XXL. Výrobcovia
    // používajú aj X, E a ďalšie písmenové varianty (napr. HP 973X, 924e).
    // Číselnú rodinu rozširujeme iba na alias začínajúci presným číslom a
    // pokračujúci výhradne písmenami. Preto sa 973 nemôže pomýliť s 9730.
    if ([...aliases].some((alias) => alias.startsWith(reference)
      && alias.length > reference.length
      && /^[a-z]{1,4}$/.test(alias.slice(reference.length)))) return 2;
  }

  // Rodina spotrebného materiálu sa rozširuje dátovo, bez zoznamu farieb
  // alebo povolených suffixov. Za prefixom môže byť ľubovoľná alfanumerická
  // koncovka začínajúca písmenom; ďalšia číselná rada sa tým nezachytí.
  if (allowFamilyPrefix && /^(?=.*[a-z])(?=.*\d)[a-z0-9]+\d$/.test(reference)) {
    if ([...aliases].some((alias) => alias.startsWith(reference)
      && alias.length > reference.length
      && /^[a-z][a-z0-9]*$/.test(alias.slice(reference.length)))) return 2;
  }

  return 0;
}

export function exactProductIdentityMatch(product: CatalogProduct, analysis: CatalogQueryAnalysis, allowFamilyPrefix = true, colorVariants: string[] = []) {
  if (!analysis.hasReference) return null;

  const brand = productBrand(product);
  if (analysis.brands.length && !analysis.brands.some((queryBrand) => compactKey(queryBrand) === compactKey(brand))) return null;

  let aliases = product && typeof product === "object" ? PRODUCT_IDENTITY_ALIASES.get(product) : undefined;
  if (!aliases) {
    aliases = referenceAliases(productIdentityValue(product));
    if (product && typeof product === "object") PRODUCT_IDENTITY_ALIASES.set(product, aliases);
  }
  const matchedReferences: string[] = [];
  let score = 0;

  for (const reference of analysis.referenceTokens) {
    const strength = referenceMatchStrength(reference, aliases, allowFamilyPrefix);
    if (!strength) continue;
    matchedReferences.push(reference);
    score = Math.max(score, strength === 3 ? 300 : 255);
  }

  // Browsing a capacity family may include a printed colour suffix, e.g.
  // TN-248XL → TN-248XLY. Confirm it on the current identity; a legacy
  // URL alone must not bring a different family into the results.
  if (colorVariants.length && !matchedReferences.length && colorVariants.some(code => aliases.has(code))) {
    const currentCodes = referenceAliases(`${product.name || ""} ${product.sku || ""} ${productOemIdentityValue(product)}`, false);
    if (colorVariants.some(code => currentCodes.has(code))) {
      matchedReferences.push(analysis.referenceTokens[0]);
      score = 255;
    }
  }
  if (!matchedReferences.length) return null;

  const sku = compactKey(product.sku || "");
  if (sku && analysis.referenceTokens.includes(sku)) score += 80;
  if (analysis.brands.length && brand) score += 50;
  if (product.stock_status === "instock") score += 8;

  return { score, matchedReferences };
}

function hasExplicitNumberedCartridgeReference(product: CatalogProduct, analysis: CatalogQueryAnalysis) {
  if (analysis.referenceTokens.length !== 1) return false;
  const reference = analysis.referenceTokens[0];
  if (!/^\d{2,6}$/.test(reference)) return false;

  const identity = normalize(productIdentityValue(product))
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const marker = new RegExp(`(?:^|\\s)(?:no|nr)\\s*${reference}(?:\\s*(?:x|xl|xxl|e))?(?:\\s|$)|\\(\\s*${reference}(?:x|xl|xxl|e)?\\s*\\)`);
  return marker.test(identity);
}

function hasVisibleBrandNumberedFamilyReference(product: CatalogProduct, analysis: CatalogQueryAnalysis) {
  if (analysis.referenceTokens.length !== 1 || !analysis.brands.length) return false;
  const reference = analysis.referenceTokens[0];
  if (!/^\d{2,6}$/.test(reference)) return false;
  const identity = normalize(productIdentityValue(product)).replace(/[^a-z0-9]+/g, " ").trim();
  return analysis.brands.some((brand) => {
    const brandToken = normalize(brand).replace(/[^a-z0-9]+/g, " ").trim();
    return new RegExp(`(?:^|\\s)${brandToken}\\s*${reference}(?:x|xl|xxl|e)?(?:\\s|$)`, "i").test(identity);
  });
}

export function findExactProductIdentityMatches(products: CatalogProduct[], query: string, options: { includeFamilyColors?: boolean } = {}): ExactCatalogMatch[] {
  const analysis = analyzeCatalogQuery(query);
  if (!analysis.hasReference) return [];

  // Ak je dotaz zároveň presným modelom tlačiarne v katalógu (napr. C301),
  // nesmie sa produktová rodina rozšíriť na C301dn. Pri OEM dotaze (TN247,
  // W1420...) sa naopak prefix rozšíri na všetky reálne suffixy bez znalosti farby.
  const queryIsExactPrinter = products.some((product) =>
    productPrinterValues(product).some((printer) => exactPrinterModelMatch(printer, analysis))
  );

  const [family] = analysis.referenceTokens;
  const colorVariants = options.includeFamilyColors && !queryIsExactPrinter && analysis.referenceTokens.length === 1
    && /^[a-z]{1,6}\d{2,6}(?:h|xx?l)$/.test(family)
    ? ["bk", "k", "c", "m", "y"].map(suffix => family + suffix)
    : [];
  const matches = products
    .map((product) => {
      const match = exactProductIdentityMatch(product, analysis, !queryIsExactPrinter, colorVariants);
      return match ? { product, ...match } : null;
    })
    .filter(Boolean)
    .sort((left: any, right: any) => {
      const scoreDiff = Number(right.score || 0) - Number(left.score || 0);
      if (scoreDiff) return scoreDiff;
      return String(left.product?.name || "").localeCompare(String(right.product?.name || ""), "sk");
    }) as ExactCatalogMatch[];

  // Číselné atramentové rodiny HP (napr. HP 305, 650, 652) sa môžu
  // prekrývať s označeniami laserových tonerov 305A/305X. Ak katalóg
  // obsahuje explicitný zápis „no. 305“, má pred všeobecným číselným
  // aliasom prednosť a do výsledkov sa nedostanú nesúvisiace tonery.
  const explicitFamilyMatches = matches.filter((match) => hasExplicitNumberedCartridgeReference(match.product, analysis));
  const visibleBrandFamilyMatches = matches.filter((match) => hasVisibleBrandNumberedFamilyReference(match.product, analysis));
  // Ak zákazník uviedol značku a číselnú rodinu a tá je priamo viditeľná
  // v názve produktu, slug so zoznamom viacerých rodín nemá rovnakú váhu.
  // Epson 104 preto už nezobrazí Epson 101 len preto, že starý slug obsahuje
  // text „101-102-103-104“.
  if (!explicitFamilyMatches.length && visibleBrandFamilyMatches.length) return visibleBrandFamilyMatches;
  if (!explicitFamilyMatches.length) return matches;
  // Ak existuje presný zápis „no. 924“, zachováme aj reálne označenie
  // „HP 924e“. Naopak HP CD973AE sa pri dotaze HP 973 nevydáva za rodinu
  // 973, pretože medzi značkou a číslom stojí iný katalógový kód.
  return matches.filter((match) => hasExplicitNumberedCartridgeReference(match.product, analysis)
    || hasVisibleBrandNumberedFamilyReference(match.product, analysis));
}

export function printerReferenceMatches(value: unknown, analysis: CatalogQueryAnalysis) {
  if (!analysis.hasReference) return false;
  const aliases = referenceAliases(value);
  return analysis.referenceTokens.some((reference) => referenceMatchStrength(reference, aliases) > 0);
}

function uniqueValues(values: unknown[]) {
  const result = new Map<string, string>();
  values.forEach((value) => {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    const key = compactKey(okiModelIdentity(text));
    if (text && key && !result.has(key)) result.set(key, text);
  });
  return [...result.values()];
}

/**
 * Vráti všetky štruktúrované modely tlačiarní priradené k produktu.
 * Search text zámerne nepoužívame: obsahuje názov, popisy aj OEM kódy a
 * pri krátkych modeloch by vytváral falošné zhody.
 */
export function productPrinterValues(product: CatalogProduct) {
  if (product && typeof product === "object") {
    const cached = PRODUCT_PRINTER_VALUES.get(product);
    if (cached) return cached;
  }
  const values: unknown[] = [
    ...(Array.isArray(product.compatible_printers) ? product.compatible_printers : []),
    ...(Array.isArray(product.printers) ? product.printers : []),
  ];

  // Brand, series and the comma-joined display attribute are not models.
  if (values.length && values.every(value => typeof value === "string" && isOkiModel(value))) {
    const models = uniqueValues(values);
    PRODUCT_PRINTER_VALUES.set(product, models);
    return models;
  }

  const attributes = Array.isArray(product.attributes_all)
    ? product.attributes_all
    : Array.isArray(product.attributes)
      ? product.attributes
      : [];

  attributes.forEach((attribute: any) => {
    const name = normalize(`${attribute?.name || ""} ${attribute?.slug || ""}`);
    if (!/kompat|compat|tlaciar|printer|model|zariaden/.test(name)) return;
    values.push(attribute?.value);
    if (Array.isArray(attribute?.values)) values.push(...attribute.values);
    if (Array.isArray(attribute?.options)) values.push(...attribute.options);
  });

  const result = uniqueValues(values.flatMap((value) => Array.isArray(value) ? value : [value]));
  if (product && typeof product === "object") PRODUCT_PRINTER_VALUES.set(product, result);
  return result;
}

/**
 * Presná zhoda modelu používa celé alfanumerické označenie. Preto C301
 * zodpovedá C301, ale nie C301dn/C3010 a dotaz HP 652 sa nezamení za M652.
 * Medzery a pomlčky sa ignorujú (DCP L2532DW = DCP-L2532DW).
 */
const EXACT_PRINTER_QUERY_MATCHES = new WeakMap<CatalogQueryAnalysis, Map<string, boolean>>();
const PARTIAL_PRINTER_QUERY_MATCHES = new WeakMap<CatalogQueryAnalysis, Map<string, boolean>>();
function memoPrinterQueryMatch(cache: WeakMap<CatalogQueryAnalysis, Map<string, boolean>>, value: unknown, analysis: CatalogQueryAnalysis, match: (value: unknown, analysis: CatalogQueryAnalysis) => boolean) {
  const key = String(value || "");
  let memo = cache.get(analysis);
  if (!memo) { memo = new Map(); cache.set(analysis, memo); }
  const found = memo.get(key);
  if (found !== undefined) return found;
  const result = match(value, analysis);
  if (memo.size < 8192) memo.set(key, result);
  return result;
}

export function exactPrinterModelMatch(value: unknown, analysis: CatalogQueryAnalysis) {
  return memoPrinterQueryMatch(EXACT_PRINTER_QUERY_MATCHES, value, analysis, computeExactPrinterModelMatch);
}
function computeExactPrinterModelMatch(value: unknown, analysis: CatalogQueryAnalysis) {
  if (!analysis.hasReference) return false;

  const printer = printerMatchMetadata(value);
  if (analysis.brands.length && printer.brandKeys.length) {
    const hasSameBrand = analysis.brands.some((queryBrand) => printer.brandKeys.includes(compactKey(queryBrand)));
    if (!hasSameBrand) return false;
  }

  // In exact OKI searches the sign and the second word distinguish variants.
  // Leave incomplete references and multi-term searches to the normal matcher.
  if (typeof value === "string" && isOkiModel(value)) {
    const query = /^oki\s/i.test(analysis.raw) ? analysis.raw : "OKI " + analysis.raw;
    if (isOkiModel(query) && (query.includes("+") || value.includes("+")
      || /\s(?:mfp|lp|elite|plus|turbo|express|neoncolor|pro|ps|system1|dme)$/i.test(query))) {
      return compactKey(okiModelIdentity(query)) === compactKey(okiModelIdentity(value));
    }
  }

  // Pri Xeroxe koncovky B/BI/N/DN/DNI/V označujú výbavu rovnakého modelu,
  // nie inú tonerovú rodinu. Dotaz „Xerox Phaser 3020“ preto musí zahrnúť
  // aj 3020B a 3020BI. HP zjednocuje iba zápisy Pro/MFP; celé koncovky
  // vrátane HP+ e zostávajú súčasťou identity tlačiarne.
  const queryFamily = consumablePrinterFamilyKey(analysis.raw);
  if (queryFamily && queryFamily === printer.family) return true;

  // Bez rozkladania M652 na všeobecné číslo 652. To je kľúčové, aby sa
  // produktové rodiny a modely tlačiarní navzájom nemiešali.
  const aliases = referenceAliases(value, false);
  return analysis.referenceTokens.some((reference) => aliases.has(reference));
}

/**
 * Rozpozná neúplný alfanumerický model tlačiarne (M28 -> M28w,
 * C301 -> C301dn). Čisto číselné označenia zámerne nepovažujeme za prefix:
 * dotaz HP 652 je produktová rodina a nesmie sa zameniť za DeskJet 6520.
 */
export function partialPrinterModelMatch(value: unknown, analysis: CatalogQueryAnalysis) {
  return memoPrinterQueryMatch(PARTIAL_PRINTER_QUERY_MATCHES, value, analysis, computePartialPrinterModelMatch);
}
function computePartialPrinterModelMatch(value: unknown, analysis: CatalogQueryAnalysis) {
  if (!analysis.hasReference) return false;

  const printer = printerMatchMetadata(value);
  if (analysis.brands.length && printer.brandKeys.length) {
    const hasSameBrand = analysis.brands.some((queryBrand) => printer.brandKeys.includes(compactKey(queryBrand)));
    if (!hasSameBrand) return false;
  }

  const aliases = referenceAliases(value, false);
  return analysis.referenceTokens.some((reference) => {
    if (reference.length < 3 || !/\d/.test(reference)) return false;
    if (/[a-z]/.test(reference)) return [...aliases].some((alias) => alias.length > reference.length && alias.startsWith(reference));
    // Pri uvedenej značke je bezpečné doplniť iba písmenovú výbavovú
    // koncovku modelu: Dell 3110 -> Dell 3110CN. Číselný model bez značky
    // naďalej nerozširujeme a 301 sa nikdy nesmie zameniť za 3010.
    if (!analysis.brands.length || !/^\d{3,6}$/.test(reference)) return false;
    return [...aliases].some((alias) => new RegExp(`^${reference}[a-z]{1,4}$`,'i').test(alias));
  });
}

export function findExactPrinterModelMatches(products: CatalogProduct[], query: string): ExactPrinterCatalogMatch[] {
  const analysis = analyzeCatalogQuery(query);
  if (!analysis.hasReference) return [];

  return products
    .map((product) => {
      const matchedPrinters = productPrinterValues(product).filter((printer) => exactPrinterModelMatch(printer, analysis));
      if (!matchedPrinters.length) return null;
      const exactPhrase = matchedPrinters.some((printer) => compactKey(printer) === analysis.compact);
      return {
        product,
        matchedPrinters,
        score: (exactPhrase ? 400 : 340) + (product.stock_status === "instock" ? 8 : 0),
      };
    })
    .filter(Boolean)
    .sort((left: any, right: any) => Number(right.score || 0) - Number(left.score || 0)
      || String(left.product?.name || "").localeCompare(String(right.product?.name || ""), "sk")) as ExactPrinterCatalogMatch[];
}
