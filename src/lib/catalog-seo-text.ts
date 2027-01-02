import type { TmProduct } from "./tm-products-cache";
import { productOemCodes } from "./seo-catalog.ts";
import { normalizeSeoTitle } from "./seo-snippet.ts";
import { resolvedPublicationBrand } from "./product-publication-policy.ts";
import { completeDiscoveryDescription, discoveryBenefitFacts } from "./discovery-benefits.ts";

const SITE_SUFFIX = " | ToneryMaxim.sk";

function clean(value: unknown): string {
  return String(value || "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function productSearchText(product: TmProduct): string {
  const cached = clean(product.search_text);
  if (cached) return cached;
  const categories = Array.isArray(product.categories)
    ? product.categories.map((item: any) => `${item?.name || ""} ${item?.slug || ""}`).join(" ")
    : "";
  return clean([
    product.name,
    product.sku,
    product.slug,
    product.product_type_label,
    product.product_type_detail_label,
    categories,
  ].join(" ")).toLocaleLowerCase("sk");
}

function sentence(value: unknown): string {
  const text = clean(value).replace(/[.,;:]+$/g, "");
  return text ? `${text}.` : "";
}

function truncate(value: string, limit: number): string {
  const text = clean(value);
  if (text.length <= limit) return text;
  const shortened = text.slice(0, limit + 1).replace(/\s+\S*$/, "").replace(/[.,;:–—-]+$/g, "");
  return shortened || text.slice(0, limit).trim();
}

function unique(values: unknown[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const text = clean(value);
    const key = text.toLocaleLowerCase("sk");
    if (!text || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
  }
  return result;
}

export function skCount(value: number, one: string, few: string, many: string): string {
  const count = Math.max(0, Math.floor(Number(value) || 0));
  const form = count === 1 ? one : count >= 2 && count <= 4 ? few : many;
  return `${count} ${form}`;
}

type ProductKind = "toner" | "ink" | "drum" | "waste" | "fuser" | "transfer" | "ribbon" | "maintenance" | "component";

function productKind(product: TmProduct): ProductKind {
  const text = productSearchText(product);
  const name = clean(product.name).toLocaleLowerCase("sk");
  if (/(?:\bpapier\b|obálk|obal|šanón|sanon|škatuľ|skatul|balík|balik)/i.test(name)) return "component";
  if (/\b(?:pilot|frixion|roller)\b/i.test(text)) return "component";
  if (/\b(optick|valec|drum|imaging\s*unit|image\s*unit|zobrazovac)/i.test(text)) return "drum";
  if (/\b(odpad|odp\.?\s*nádob|waste\s*(toner|container|bottle))/i.test(text)) return "waste";
  if (/\b(fuser|zapekac|fixing\s*(unit|assembly)|fixac)/i.test(text)) return "fuser";
  if (/\b(transfer\s*(belt|unit)|prenosov)/i.test(text)) return "transfer";
  if (/\b(ribbon|paska|páska)/i.test(text)
    || /\b(?:EPSON\s+(?:ERC|LQ)|PANASONIC\s+KX-(?:F|FP|P))\s*-?\s*\d+/i.test(productName(product))) return "ribbon";
  if (/\b(maintenance|udrzb|údržb|service\s*kit)/i.test(text)) return "maintenance";
  if (/\b(atrament|inkjet|ink|ink\s*cartridge)/i.test(text)
    || /\b(?:BCI|CLI|PGI|GI|PFI|BT|LC)[\s-]*[A-Z]*\d/i.test(text)
    || /\b(?:epson\s+T\d|no\.?\s*\d{3,4}\b.*(?:pack|black|cyan|magenta|yellow))/i.test(text)
    || (/\b(napln|náplň|cartridge|kazet)/i.test(text) && !/\b(toner|páska|paska|ribbon|label\s*tape)/i.test(text))) return "ink";
  if (/\btoner/i.test(text)
    || /\b(?:CRG|CF|CE|CB|CC|Q|W)\s*-?\s*\d{2,5}[A-Z]*\b/i.test(text)
    || /\b(?:T\s*-?\s*10|C\s*-?\s*EXV\s*\d+)\b/i.test(text)) return "toner";
  return "component";
}

const kindNames: Record<ProductKind, { one: string; many: string; genitive: string }> = {
  toner: { one: "toner", many: "tonery", genitive: "tonerov" },
  ink: { one: "atramentová náplň", many: "atramentové náplne", genitive: "atramentových náplní" },
  drum: { one: "optický valec", many: "optické valce", genitive: "optických valcov" },
  waste: { one: "nádoba na odpadový toner", many: "nádoby na odpadový toner", genitive: "nádob na odpadový toner" },
  fuser: { one: "zapekacia jednotka", many: "zapekacie jednotky", genitive: "zapekacích jednotiek" },
  transfer: { one: "prenosová jednotka", many: "prenosové jednotky", genitive: "prenosových jednotiek" },
  ribbon: { one: "tlačová páska", many: "tlačové pásky", genitive: "tlačových pások" },
  maintenance: { one: "údržbová súprava", many: "údržbové súpravy", genitive: "údržbových súprav" },
  component: { one: "spotrebný materiál", many: "spotrebný materiál", genitive: "produktov" },
};

function colorText(value: unknown): string {
  const text = clean(value);
  if (!text) return "";
  const normalized = text.toLocaleLowerCase("sk");
  if (/black|cier|čier/.test(normalized)) return "Čierna farba";
  if (/cyan|azur|azúr/.test(normalized)) return "Azúrová farba";
  if (/magenta|purpur/.test(normalized)) return "Purpurová farba";
  if (/yellow|zlt|žlt/.test(normalized)) return "Žltá farba";
  if (/cmyk|multipack|farebn|color|colour/.test(normalized)) return "Farebné vyhotovenie";
  return `Farba: ${text}`;
}

function capacityText(product: TmProduct): string {
  const value = clean(product.page_yield || product.capacity);
  if (!value || !/\d/.test(value)) return "";
  if (/\b(str|page|ml|litr)/i.test(value)) return `kapacita ${value}`;
  return `kapacita ${value} strán`;
}

function chipText(product: TmProduct): string {
  const text = productSearchText(product);
  if (/\b(no[ -]?chip|bez\s+c(?:ip|ipu)|bez\s+č(?:ip|ipu))/i.test(text)) return "bez čipu";
  if (/\b(oem[ -]?chip|oem\s+c(?:ip|ipom)|oem\s+č(?:ip|ipom))/i.test(text)) return "s OEM čipom";
  if ((product.product_type_key === "compatible" || product.product_type_key === "renovated") && /\b(smart\s*)?(chip|cip|čip)/i.test(text)) return "s čipom";
  return "";
}

function productName(product: TmProduct): string {
  return clean(product.name) || clean(product.sku) || "Produkt do tlačiarne";
}

type SlovakGender = "masculine" | "feminine";

const masculineColors: Record<string, string> = {
  "čierna": "čierny", cierna: "čierny", black: "čierny",
  "azúrová": "azúrový", azurova: "azúrový", cyan: "azúrový",
  "purpurová": "purpurový", purpurova: "purpurový", magenta: "purpurový",
  "žltá": "žltý", zlta: "žltý", yellow: "žltý",
  "sivá": "sivý", siva: "sivý", gray: "sivý", grey: "sivý",
  "svetlo sivá": "svetlosivý", "svetlosivá": "svetlosivý", "foto sivá": "fotografický sivý",
  "svetlo azúrová": "svetloazúrový", "svetlo purpurová": "svetlopurpurový",
  "červená": "červený", cervena: "červený", red: "červený",
  "modrá": "modrý", modra: "modrý", blue: "modrý",
  "zelená": "zelený", zelena: "zelený", green: "zelený",
  "biela": "biely", white: "biely",
  "farebná": "farebný", farebna: "farebný", color: "farebný", colour: "farebný",
  cmyk: "farebný", cmy: "farebný", multipack: "farebný",
  "foto modrá": "fotografický modrý", "tmavo sivá": "tmavosivý", oranžová: "oranžový",
  "chroma optimizer": "Chroma Optimizer", "optimalizátor lesku": "optimalizátor lesku",
  clear: "číry", "full pack": "farebný", "3-farby": "farebný", "6-farieb": "farebný",
  "(c/m/y)": "farebný", "sada (k/c/m/y)": "farebný", "c/m/y/pc/pm/r": "farebný",
};

const feminineColors: Record<string, string> = {
  "čierna": "čierna", cierna: "čierna", black: "čierna",
  "azúrová": "azúrová", azurova: "azúrová", cyan: "azúrová",
  "purpurová": "purpurová", purpurova: "purpurová", magenta: "purpurová",
  "žltá": "žltá", zlta: "žltá", yellow: "žltá",
  "sivá": "sivá", siva: "sivá", gray: "sivá", grey: "sivá",
  "svetlo sivá": "svetlosivá", "svetlosivá": "svetlosivá", "foto sivá": "fotografická sivá",
  "svetlo azúrová": "svetloazúrová", "svetlo purpurová": "svetlopurpurová",
  "červená": "červená", cervena: "červená", red: "červená",
  "modrá": "modrá", modra: "modrá", blue: "modrá",
  "zelená": "zelená", zelena: "zelená", green: "zelená",
  "biela": "biela", white: "biela",
  "farebná": "farebná", farebna: "farebná", color: "farebná", colour: "farebná",
  cmyk: "farebná", cmy: "farebná", multipack: "farebná",
  "foto modrá": "fotografická modrá", "tmavo sivá": "tmavosivá", oranžová: "oranžová",
  "chroma optimizer": "Chroma Optimizer", "optimalizátor lesku": "optimalizátor lesku",
  clear: "číra", "full pack": "farebná", "3-farby": "farebná", "6-farieb": "farebná",
  "(c/m/y)": "farebná", "sada (k/c/m/y)": "farebná", "c/m/y/pc/pm/r": "farebná",
};

function grammaticalColor(product: TmProduct, gender: SlovakGender): string {
  const name = productName(product);
  let raw = clean(product.color || product.farba).toLocaleLowerCase("sk");
  if (/\blight\s+cyan\b|\bsvetlo\s*az[úu]rov/i.test(name)) raw = "svetlo azúrová";
  else if (/\blight\s+(?:magenta|mag\.?)\b|\bsvetlo\s*purpur/i.test(name)) raw = "svetlo purpurová";
  else if (!raw) {
    const coded = name.match(/\bC\s*-?\s*EXV\s*-?\s*\d+\s*(BK|B|C|M|Y)\b/i)?.[1]?.toUpperCase();
    const short = name.match(/\s-\s*(B|BK|CY|MA|YE)\b/i)?.[1]?.toUpperCase();
    const signal = coded || short || "";
    raw = ({ B: "čierna", BK: "čierna", C: "azúrová", CY: "azúrová", M: "purpurová", MA: "purpurová", Y: "žltá", YE: "žltá" } as Record<string, string>)[signal] || "";
  }
  if (!raw) return "";
  const normalized = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const colors = gender === "masculine" ? masculineColors : feminineColors;
  return colors[raw] || colors[normalized] || (/bk|cyan|magenta|yellow|cmy|fareb|color/i.test(raw) ? colors.farebna : "");
}

function grammaticalType(product: TmProduct, gender: SlovakGender): string {
  const key = clean(product.product_type_key).toLowerCase();
  if (gender === "feminine") {
    if (key === "compatible") return "kompatibilná";
    if (key === "original") return "originálna";
    if (key === "renovated") return "renovovaná";
  } else {
    if (key === "compatible") return "kompatibilný";
    if (key === "original") return "originálny";
    if (key === "renovated") return "renovovaný";
  }
  return "";
}

function titleProductKind(product: TmProduct): { gender: SlovakGender; noun: string; compactNoun: string } {
  const kind = productKind(product);
  const text = productSearchText(product);
  const set = /\b(multipack|multi[ -]?pack|sada|set|[346][ -]?pack)\b/i.test(text)
    || /\b[A-Z]{1,6}-?\d{2,5}[A-Z]*\s*(?:XL|XXL)?\s*\+\s*[A-Z]{1,6}-?\d{2,5}/i.test(productName(product));
  if (set && kind === "ink") return { gender: "feminine", noun: "sada atramentových náplní", compactNoun: "sada náplní" };
  if (set && kind === "toner") return { gender: "feminine", noun: "sada tonerov", compactNoun: "sada tonerov" };
  if (kind === "ink") return { gender: "feminine", noun: "atramentová náplň", compactNoun: "náplň" };
  if (kind === "drum") return { gender: "masculine", noun: "optický valec", compactNoun: "valec" };
  if (kind === "waste") return { gender: "feminine", noun: "odpadová nádobka", compactNoun: "nádobka" };
  if (kind === "fuser") return { gender: "feminine", noun: "zapekacia jednotka", compactNoun: "jednotka" };
  if (kind === "transfer") return { gender: "feminine", noun: "prenosová jednotka", compactNoun: "jednotka" };
  if (kind === "ribbon") return { gender: "feminine", noun: "tlačová páska", compactNoun: "páska" };
  if (kind === "maintenance") return { gender: "feminine", noun: "údržbová súprava", compactNoun: "súprava" };
  if (kind === "toner") return { gender: "masculine", noun: "toner", compactNoun: "toner" };
  return { gender: "masculine", noun: "spotrebný materiál", compactNoun: "materiál" };
}

function normalizedProductCode(value: unknown): string {
  return clean(value)
    .toUpperCase()
    .replace(/^C\s*-?\s*EXV\s*-?\s*/i, "C-EXV ")
    .replace(/^(C-EXV \d+)\s+(BK|B|C|M|Y)$/i, "$1$2")
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s*-\s*/g, "-");
}

function codeFromProductName(product: TmProduct): string {
  const name = productName(product);

  // Sady dvoch rôznych kaziet nesmú v titulku stratiť druhý kód
  // (napr. Canon PG-545 XL + CL-546 XL).
  // Suppliers may label each cartridge's colour between its code and "+".
  const pairName = name.replace(/(?:^|\s)(?:black|colour|color|čierna|čierny|farebná|farebný)(?=\s|$)/gi, ' ');
  const pair = pairName.match(/\b([A-Z]{1,6}-?\d{2,5}[A-Z]*)\s*(XL|XXL)?\s*\+\s*([A-Z]{1,6}-?\d{2,5}[A-Z]*)\s*(XL|XXL)?\b/i);
  if (pair) {
    const first = `${pair[1]}${pair[2] ? ` ${pair[2]}` : ""}`.toUpperCase();
    const second = `${pair[3]}${pair[4] ? ` ${pair[4]}` : ""}`.toUpperCase();
    return `${first} + ${second}`;
  }

  // Katalógové číslo v zátvorke je pri HP, OKI, Xerox a podobných značkách
  // presnejšie než marketingový názov alebo model tlačiarne pred ním.
  const parenthesized = name.match(/\(\s*([A-Z0-9][A-Z0-9-]{5,15})\s*\)/i);
  if (parenthesized && /\d/.test(parenthesized[1])) return normalizedProductCode(parenthesized[1]);

  // Najprv výrobcovské rady, ktoré pôvodný úzky OEM parser nepoznal.
  const known = name.match(/\b(C\s*-?\s*EXV\s*-?\s*\d{1,3}(?:\s*(?:BK|B|C|M|Y))?|(?:BT|LC|BCI|CLI|PGI|PFI|CRG|CF|CE|CB|CC|TN|DR|TK)\s*-?\s*[A-Z0-9-]*\d[A-Z0-9-]*|(?:ERC|LQ|FX|KX-FP?|KX-P)\s*-?\s*\d{1,5}|GI\s*-?\s*\d{2,4}(?:\s*\/\s*GI\s*-?\s*\d{2,4})?|TZE?\s*-?\s*[A-Z]?\d{3,5}|DK\s*-?\s*\d{3,5}|WT\s*-?\s*\d{3,5}[A-Z]*|TNP\s*-?\s*\d{2,4}[A-Z]*|IU\s*-?\s*\d{2,5}[A-Z]*|BP\s*-?\s*[A-Z]{1,3}\d{2,5}|SP\s*-?\s*\d{2,4}|T\s*-?\s*10\b|A0V[A-Z0-9]{3,8}|TL\s*-?\s*\d{3,5}[A-Z]*|\d[A-Z0-9]{5,11})\b/i);
  if (known) return normalizedProductCode(known[1]);

  // Bežné názvy začínajú značkou a hneď za ňou nesú rodinu alebo kód.
  const afterBrand = name.match(/^\s*(?:HP|Canon|Brother|Epson|Xerox|Samsung|Lexmark|Kyocera|OKI|Ricoh|Dell|Utax|Toshiba|Panasonic|Sharp|Pantum|Konica(?:\s+Minolta)?|Develop|Dymo)\s+(?:originál(?:ny|na)?\s+|originál\s+|toner\s+|páska\s+)*([A-Z0-9][A-Z0-9/-]*)/i);
  if (afterBrand && /\d/.test(afterBrand[1])) return normalizedProductCode(afterBrand[1]);

  // Názvy typu „kompatibilná kazeta/toner pre značku KÓD“.
  const afterForBrand = name.match(/\bpre\s+(?:HP|Canon|Brother|Epson|Xerox|Samsung|Lexmark|Kyocera|OKI|Ricoh|Dell|Utax|Toshiba|Panasonic|Sharp|Pantum|Dymo|Konica(?:\s+Minolta)?)\s+([A-Z0-9][A-Z0-9/-]{2,20})/i);
  if (afterForBrand && /\d/.test(afterForBrand[1])) return normalizedProductCode(afterForBrand[1]);

  return "";
}

function readableNameIdentity(product: TmProduct): string {
  const name = productName(product)
    .replace(/^\s*(?:renovovaný\s+(?:toner|valec)\s+HATONA|renovovaný\s+(?:toner|valec)|kompatibilný\s+toner|kompatibilná\s+kazeta|kompatibilná\s+páska|alt\.\s*páska)\s+pre\s+/iu, "")
    .replace(/(?:black|cyan|magenta|yellow|čierny|čierna|azúrový|azúrová|purpurový|purpurová|žltý|žltá)/giu, " ")
    .replace(/(?:kompatibilný|kompatibilná|kompatibilné|originálny|originálna|originálne|originál|renovovaný|renovovaná|tonerová|toner|atramentová|atramentové|náplň|náplne|optický|valec|spotrebný|materiál)/giu, " ")
    .replace(/\d+(?:[.,]\d+)?\s*(?:strán|str\.|ml)\b/giu, " ");
  return truncate(name, 28) || "Produkt do tlačiarne";
}

function productIdentity(product: TmProduct): string {
  // Sady s dvoma samostatnými Brother kódmi nesmú v title stratiť druhý kód.
  const pairedTonerCodes = productName(product).match(/\b(TN\s*-?\s*\d{2,5}[A-Z]*(?:\s*\/\s*TN\s*-?\s*\d{2,5}[A-Z]*)+)\b/i)?.[1];
  if (pairedTonerCodes) return pairedTonerCodes.replace(/\s+/g, "").toUpperCase();
  const nameCode = codeFromProductName(product);
  if (nameCode) return nameCode;
  const oem = productOemCodes(product)[0];
  if (oem) return oem;
  const name = productName(product);
  const brand = clean(product.product_brand);
  if (brand && name.toLocaleLowerCase("sk").startsWith(brand.toLocaleLowerCase("sk"))) {
    const afterBrand = name.slice(brand.length).trim();
    const leadingCode = afterBrand.match(/^([A-Z0-9]+(?:-[A-Z0-9]+)*)(?:\s+(XL|XXL|TWIN))?/i);
    if (leadingCode && /[A-Z]/i.test(leadingCode[1]) && /\d/.test(leadingCode[1])) {
      return `${leadingCode[1]}${leadingCode[2] ? ` ${leadingCode[2].toUpperCase()}` : ""}`.replace(/\s*-\s*/g, "-");
    }
  }
  const cartridge = name.match(/\b(?:Canon\s+)?Cartridge\s+([A-Z0-9-]+)/i);
  if (cartridge) return `CRG ${cartridge[1].toUpperCase()}`;
  const mpn = clean(product.mpn);
  if (mpn) return mpn.toUpperCase();
  return readableNameIdentity(product);
}

function productBrandLabel(product: TmProduct, identity: string): string {
  const name = productName(product);
  const match = name.match(/\b(HP|Canon|Brother|Epson|Xerox|Samsung|Lexmark|Kyocera|OKI|Ricoh|Dell|Utax|Toshiba|Panasonic|Sharp|Pantum|Dymo|IBM|Develop|Konica(?:\s+Minolta)?|Minolta)\b/i);
  let brand = resolvedPublicationBrand(product) || clean(match?.[1] || product.product_brand || product.manufacturer_brand);
  const canonicalBrands: Record<string, string> = {
    hp: "HP", canon: "Canon", brother: "Brother", epson: "Epson", xerox: "Xerox",
    samsung: "Samsung", lexmark: "Lexmark", kyocera: "Kyocera", oki: "OKI", ricoh: "Ricoh",
    dell: "Dell", utax: "Utax", toshiba: "Toshiba", panasonic: "Panasonic", sharp: "Sharp",
    pantum: "Pantum", dymo: "Dymo", ibm: "IBM", develop: "Develop", konica: "Konica Minolta",
    minolta: "Konica Minolta", "konica minolta": "Konica Minolta",
  };
  brand = canonicalBrands[brand.toLocaleLowerCase("sk")] || brand;
  if (!brand || identity.toLocaleLowerCase("sk").startsWith(brand.toLocaleLowerCase("sk"))) return "";
  return brand;
}

function naturalQualifier(product: TmProduct, identity: string): string {
  const name = productName(product);
  const hatona = /\bHATONA\b/i.test(name);
  const packComposition = name.match(/\b([A-Z]{1,3}(?:\/[A-Z]{1,3}){2,})\s+PACK\b/i);
  if (packComposition) return packComposition[1].toUpperCase() + " sada";
  const chip = chipText(product);
  if (chip) return chip + (hatona ? " HATONA" : "");
  if (hatona) return "HATONA";
  if (!/\b(?:XL|XXL)\b/i.test(identity)) {
    const size = name.match(/\b(XXL|XL)\b/i)?.[1];
    if (size) return size.toUpperCase();
  }
  if (/\b(twin|dvojbalenie|dual\s*pack)\b/i.test(name)) return "dvojbalenie";
  const thousandYield = name.match(/(?:^|\s|\()(\d{1,3}(?:[.,]\d+)?)\s*K\b/i)?.[1];
  if (thousandYield) return `${thousandYield.replace(".", ",")} tis. strán`;
  const volume = name.match(/\b(\d+(?:[.,]\d+)?)\s*ml\b/i)?.[1];
  if (volume) return `${volume.replace(".", ",")} ml`;
  const pieces = name.match(/\((\d{1,2})\s*ks\)/i) || name.match(/(?:^|\s)([2-9])\s*x\b/i);
  if (pieces) return pieces[1] + " ks";
  if (/\bCMYK\b/i.test(name)) return "CMYK sada";
  if (/\bCMY\b/i.test(name)) return "CMY sada";
  const pairedCode = name.match(/\b(?:black|čierna?)\s*\+\s*([A-Z]{1,5}-?\d{2,5}[A-Z]*)/i);
  if (pairedCode) return "sada s " + pairedCode[1].toUpperCase();
  return "";
}

function compactCapacity(product: TmProduct): string {
  return clean(product.page_yield || product.capacity)
    .replace(/\s*strán\b/iu, " str.")
    .replace(/\s+/g, " ");
}

const duplicateQualifierCache = new WeakMap<TmProduct[], Map<TmProduct, string>>();

function humanVariantQualifier(product: TmProduct): string {
  const name = productName(product);
  const parenthesized = name.match(/\(\s*([A-Z0-9][A-Z0-9-]{5,15})\s*\)/i)?.[1];
  if (parenthesized) return parenthesized.toUpperCase();
  if (/\blight\s+cyan\b|\bsvetlo\s*az[úu]rov/i.test(name)) return "svetloazúrová";
  if (/\blight\s+(?:magenta|mag\.?)\b|\bsvetlo\s*purpur/i.test(name)) return "svetlopurpurová";
  const thousandYield = name.match(/(?:^|\s|\()(\d{1,3}(?:[.,]\d+)?)\s*K\b/i)?.[1];
  if (thousandYield) return `${thousandYield.replace(".", ",")} tis. strán`;
  const volume = name.match(/\b(\d+(?:[.,]\d+)?)\s*ml\b/i)?.[1];
  if (volume) return `${volume.replace(".", ",")} ml`;
  const splitColorYield = clean(product.page_yield || product.capacity).match(
    /BK:\s*(\d[\d\s.,]*)\s*(?:str\.?|strán);?\s*C\/M\/Y:\s*(\d[\d\s.,]*)\s*(?:str\.?|strán)/iu,
  );
  if (splitColorYield) {
    const compactThousands = (value: string) => {
      const number = Number(value.replace(/\s/g, "").replace(",", "."));
      return Number.isFinite(number) && number >= 1000
        ? `${(number / 1000).toLocaleString("sk-SK", { maximumFractionDigits: 1 })}k`
        : value.replace(/\s/g, "");
    };
    return `CMY ${compactThousands(splitColorYield[2])}`;
  }
  if (/\bDevelop\b/i.test(name)) return "Develop";
  const series = name.match(/\b([A-Z])\s+(\d{3}(?:\/\d{3}){1,8})\b/i);
  if (series) return `${series[1].toUpperCase()} ${series[2]}`;
  return compactCapacity(product);
}

function duplicateQualifier(product: TmProduct, allProducts?: TmProduct[]): string {
  if (!allProducts) return "";
  let cached = duplicateQualifierCache.get(allProducts);
  if (!cached) {
    cached = new Map<TmProduct, string>();
    const groups = new Map<string, TmProduct[]>();
    for (const item of allProducts) {
      const title = baseProductTitle(item);
      const group = groups.get(title) || [];
      group.push(item);
      groups.set(title, group);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const variants = group.map(humanVariantQualifier);
      const distinctVariants = new Set(variants.filter(Boolean).map((value) => value.toLocaleLowerCase("sk")));
      if (distinctVariants.size > 1) {
        group.forEach((item, index) => {
          if (variants[index]) cached!.set(item, variants[index]);
        });
        continue;
      }
      const capacities = new Set(group.map(compactCapacity).filter(Boolean));
      if (capacities.size > 1) {
        for (const item of group) cached.set(item, compactCapacity(item));
      }
    }
    duplicateQualifierCache.set(allProducts, cached);
  }
  return cached.get(product) || "";
}

function productTitleParts(product: TmProduct) {
  const identity = productIdentity(product);
  const brand = productBrandLabel(product, identity);
  const brandedIdentity = [brand, identity].filter(Boolean).join(" ");
  const kind = titleProductKind(product);
  const color = grammaticalColor(product, kind.gender);
  const type = grammaticalType(product, kind.gender);
  const qualifier = naturalQualifier(product, identity);
  const phrase = [color, type, kind.noun, qualifier].filter(Boolean).join(" ");
  const compactPhrase = [color, type, kind.compactNoun, qualifier].filter(Boolean).join(" ");
  return { identity, brandedIdentity, phrase, compactPhrase };
}

function baseProductTitle(product: TmProduct): string {
  const { brandedIdentity, phrase, compactPhrase } = productTitleParts(product);
  const fullCore = `${brandedIdentity} ${phrase}`;
  const compactCore = `${brandedIdentity} ${compactPhrase}`;
  const core = fullCore.length <= 65 ? fullCore : compactCore;
  return normalizeSeoTitle(core.length + SITE_SUFFIX.length <= 65 ? `${core}${SITE_SUFFIX}` : core);
}

function productTitle(product: TmProduct, allProducts?: TmProduct[]): string {
  const base = baseProductTitle(product);
  const qualifier = duplicateQualifier(product, allProducts);
  if (!qualifier) return base;
  const core = base.endsWith(SITE_SUFFIX) ? base.slice(0, -SITE_SUFFIX.length) : base;
  // Identita, farba a typ produktu sú dôležitejšie než dlhý doplnkový
  // rozlišovač. Krátime preto iba rozlišovač, nikdy jadro názvu.
  const availableQualifierLength = 65 - core.length - 3;
  if (availableQualifierLength < 3) return normalizeSeoTitle(core);
  const suffix = " – " + truncate(qualifier, availableQualifierLength);
  return normalizeSeoTitle(core + suffix);
}

// Niektoré sady zdedia farbu prvej kazety. Použi len výslovný údaj o celom balení.
export function compatibleInkPackColor(product: TmProduct): string | undefined {
  if (product.product_type_key !== "compatible" || clean(product.color || product.farba).toLocaleLowerCase("sk") !== "čierna") return;
  const name = productName(product);
  if (!/\bsada\b/iu.test(name) || productKind(product) !== "ink") return;
  return name.match(/(?:^|\s)(CMYK|[2-9]-farebná)(?=\s|$)/u)?.[1];
}

export function buildProductSeo(product: TmProduct, allProducts?: TmProduct[]): { title: string; description: string } {
  const packColor = compatibleInkPackColor(product);
  if (packColor) product = { ...product, color: packColor };
  const name = productName(product);
  const title = productTitle(product, allProducts);
  const preparedDescription = product.seo_description ? clean(product.seo_description) : "";
  if (preparedDescription.length >= 35 && preparedDescription.length <= 158) {
    const names = unique(Array.isArray(product.compatible_printers) ? product.compatible_printers : []);
    if (names.length && !names.some(model => preparedDescription.toLocaleLowerCase("sk").includes(model.toLocaleLowerCase("sk")))) {
      const prepared = /[.!?]$/.test(preparedDescription) ? preparedDescription : preparedDescription + ".";
      for (const model of names) {
        const candidate = prepared + " " + sentence("Pre " + model);
        if (candidate.length <= 158) return { title, description: candidate };
      }
    }
    return { title, description: preparedDescription };
  }
  const kind = productKind(product);
  const printers = unique(Array.isArray(product.compatible_printers) ? product.compatible_printers : []).slice(0, 3);
  const identity = sentence(name);
  const parts = [identity.length <= 158 ? identity : sentence(baseProductTitle(product).replace(SITE_SUFFIX, ""))];
  let descriptionLength = parts[0].length;
  // Keep each fact and printer identifier intact. Cutting a combined string
  // could leave "Canon i-SENSYS." or a colour label without its page yield.
  const append = (value: string): boolean => {
    if (!value || descriptionLength + 1 + value.length > 158) return false;
    parts.push(value);
    descriptionLength += 1 + value.length;
    return true;
  };
  append(sentence(capacityText(product)));
  append(sentence(chipText(product)));
  for (let count = printers.length; count > 0; count--) {
    const selected = printers.slice(0, count);
    if (append(sentence(`Pre ${selected.join(count === 2 ? " a " : ", ")}`))) break;
  }
  const rawColor = clean(product.color || product.farba).toLocaleLowerCase("sk");
  const colorStem = rawColor.length >= 3 ? rawColor.slice(0, 3) : "";
  const colorInName = Boolean(colorStem && name.toLocaleLowerCase("sk").includes(colorStem));
  if (kind !== "waste" && !colorInName) append(sentence(colorText(rawColor)));
  if (product.stock_status === "instock" && Number(product.stock_quantity ?? 1) > 0) append("Skladom.");
  if (parts.length === 1) append(sentence(`Overte aktuálnu cenu, dostupnosť a kompatibilitu`));
  if (descriptionLength < 40) append(sentence(`Overte aktuálnu cenu a dostupnosť`));
  return { title, description: parts.join(" ") };
}

function typeSummary(products: TmProduct[]): string {
  const types = ["compatible", "original", "renovated"].filter(type => products.some(p => p.product_type_key === type));
  const names = types.map(type => ({ compatible: "kompatibilné", original: "originálne", renovated: "renovované" })[type]!);
  if (names.length <= 1) return names[0] || "";
  return names.slice(0, -1).join(", ") + " a " + names.at(-1);
}

export function buildCodeSeo(codeValue: unknown, products: TmProduct[], printers: string[]) {
  const code = clean(codeValue).toUpperCase();
  const kinds = unique(products.map(productKind));
  const primaryKind = kinds.length === 1 ? kindNames[kinds[0] as ProductKind] : null;
  const brands = unique(products.map(resolvedPublicationBrand));
  const brand = brands.length === 1 && products.every(p => resolvedPublicationBrand(p) === brands[0]) ? brands[0] : "";
  // Only presentation changes. The canonical URL, exact entity code and
  // catalogue membership remain unchanged.
  const readableCode = code.replace(/^(CRG|TN|DR|PG|CL|LC|TK)(?=\d)/, "$1-");
  const identity = [brand, readableCode].filter(Boolean).join(" ");
  const titleKind = primaryKind?.many || "spotrebný materiál";
  const variants = typeSummary(products);
  const keyTypes = products.some(p => p.product_type_key === "compatible") && products.some(p => p.product_type_key === "original") && primaryKind && kinds[0] !== "component" ? "kompatibilné a originálne " : "";
  const titleCandidates = [
    `${identity} – ${variants && primaryKind && kinds[0] !== "component" ? variants + " " : ""}${titleKind}${SITE_SUFFIX}`,
    ...(keyTypes ? [`${identity} – ${keyTypes}${titleKind}${SITE_SUFFIX}`, `${identity} – ${keyTypes}${titleKind}`] : []),
    `${identity} – ${titleKind}${SITE_SUFFIX}`,
    `${identity} – ${titleKind}`,
    code + SITE_SUFFIX,
  ];
  const title = titleCandidates.find(value => value.length <= 65) || normalizeSeoTitle(code);
  const heading = products.length === 1 ? productName(products[0]) : `${identity} – ${titleKind}`;
  const stock = products.filter(p => p.stock_status === "instock" && Number(p.stock_quantity ?? 1) > 0).length;
  const printerNames = unique(printers);
  // A set is also an offer; count products rather than pretending every
  // multipack or mixed listing is a single cartridge.
  const countKind = primaryKind && kinds[0] !== "component" && !products.some(p => /\b(?:sada|set|multipack|cmyk|balenie)\b/i.test(productName(p))) ? primaryKind : null;
  const productText = countKind ? skCount(products.length, countKind.one, countKind.many, countKind.genitive)
    : skCount(products.length, "produkt", "produkty", "produktov");
  const facts = discoveryBenefitFacts(products);
  const lead = sentence(`${identity} – ${titleKind}`);
  const modelFact = printerNames[0] ? sentence("Napríklad pre " + printerNames[0]) : "";
  const stockFact = stock > 0 ? sentence(skCount(stock, "produkt je", "produkty sú", "produktov je") + " skladom") : "";
  const variantFact = variants ? sentence(`V ponuke sú ${variants} produkty`) : "";
  const description = completeDiscoveryDescription(lead, [facts.maxim, facts.quantity, modelFact, variantFact, stockFact, facts.shipping, "Porovnajte ceny a dostupnosť."])
    || completeDiscoveryDescription(sentence(code), [facts.maxim, facts.quantity, modelFact, facts.shipping])
    || "Porovnajte ceny, dostupnosť a kompatibilitu produktov.";
  const answer = [sentence(`V ponuke ${products.length >= 2 && products.length <= 4 ? "sú" : "je"} ${productText} s označením ${identity}`), variantFact, modelFact, stockFact, facts.maxim, facts.quantityFull, facts.shipping].filter(Boolean).join(" ");
  return {
    title, heading, description, answer,
    intro: `Porovnajte ceny, parametre a dostupnosť produktov ${identity}. Pred nákupom overte presný model tlačiarne.`,
    kindName: primaryKind?.one || "produkt",
    benefits: facts,
  };
}
