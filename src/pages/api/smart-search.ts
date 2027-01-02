import { okiModelIdentity } from "../../lib/oki-printer-model.ts";
import type { APIRoute } from "astro";
import { compactKey, explicitlyRequestsSpecialChipVariant, filterProducts, getProductsCache, isSpecialChipVariantProduct, jsonResponse, normalize, sortProducts } from "../../lib/tm-products-cache.ts";
import { analyzeCatalogQuery, findExactPrinterModelMatches, findExactProductIdentityMatches, partialPrinterModelMatch, partialProductCodeMatch, productPrinterValues, relatedPrefixPacks, searchPackPriority } from "../../lib/catalog-query.ts";
import { printedPrinter } from "../../lib/printer-badges.ts";
import { entitySlug, printerBrandForName } from "../../lib/seo-catalog.ts";
import { exactLabelOffers, labelCandidates, matchesPrintedToner, printedTonerCodes } from "../../lib/label-search.ts";

import { compatibleScanAlternatives } from "../../lib/product-alternatives.ts";

export const prerender = false;

const BRANDS = ["HP", "Canon", "Brother", "Epson", "Xerox", "Samsung", "Lexmark", "Kyocera", "OKI", "Ricoh", "Utax", "Toshiba", "Panasonic", "Dell", "Konica Minolta", "Sharp", "Pantum", "Philips", "IBM"];
const NORMALIZED_BRANDS = BRANDS.map(brand => ({ brand, text: normalize(brand) }));
const CATEGORIES = [
  { label: "Tonery", value: "tonery" },
  { label: "Atramentové náplne", value: "atramentove-naplne" },
  { label: "Optické valce", value: "opticke-valce" },
  { label: "Ostatné komponenty", value: "ostatne-komponenty" },
];
const TYPE_ORDER: Record<string, number> = { compatible: 1, original: 2, renovated: 3, product: 4 };
const TYPE_LABEL: Record<string, string> = { compatible: "Kompatibilné", original: "Originálne", renovated: "Renovované", product: "Ostatné" };

const RESULT_CACHE_TTL_MS = Number(process.env.SMART_SEARCH_CACHE_TTL_MS || import.meta.env?.SMART_SEARCH_CACHE_TTL_MS || 90_000);
const RESULT_CACHE_MAX_ITEMS = Math.min(120, Math.max(20, Number(process.env.SMART_SEARCH_CACHE_MAX_ITEMS || import.meta.env?.SMART_SEARCH_CACHE_MAX_ITEMS || 80)));
const MAX_PREFIX_BUCKET = Number(process.env.SMART_SEARCH_MAX_PREFIX_BUCKET || import.meta.env?.SMART_SEARCH_MAX_PREFIX_BUCKET || 1200);

const globalStore = globalThis as typeof globalThis & {
  __TM_SMART_SEARCH_INDEX__?: SearchIndexCache;
  __TM_SMART_SEARCH_INDEX_BUILD__?: {
    generatedAt: string;
    promise: Promise<SearchIndexCache>;
  };
  __TM_SMART_SEARCH_RESULT_CACHE__?: Map<string, ResultCacheEntry>;
};

type ResultCacheEntry = {
  expiresAt: number;
  data: SmartSearchResponse;
};

type SearchIndexCache = {
  generatedAt: string;
  items: IndexedProduct[];
  printers: IndexedPrinter[];
  prefixMap: Map<string, number[]>;
  codes: Map<string, string>;
};

type QueryInfo = {
  raw: string;
  normalized: string;
  compact: string;
  tokens: string[];
  modelTokens: string[];
  brandTokens: string[];
};

type IndexedPrinter = {
  title: string;
  key: string;
  text: string;
  compact: string;
  tokens: string[];
};

type IndexedProduct = {
  product: any;
  index: number;
  brand: string;
  text: string;
  compact: string;
  tokens: string[];
  printers: IndexedPrinter[];
  candidateTokens?: string[];
};

type SmartSearchResponse = {
  ok: true;
  source?: string;
  cache_generated_at?: string;
  api_cache_ttl_ms?: number;
  query: string;
  printers: any[];
  productGroups: any[];
  products: any[];
  brands: any[];
  categories: any[];
  didYouMean?: { label: string; query: string; url: string } | null;
  warning?: string;
};

const resultCache = globalStore.__TM_SMART_SEARCH_RESULT_CACHE__ || new Map<string, ResultCacheEntry>();
globalStore.__TM_SMART_SEARCH_RESULT_CACHE__ = resultCache;

function productBrand(product: any) {
  const text = normalize(`${product.name || ""} ${product.sku || ""} ${(product.categories || []).map((cat: any) => `${cat.name || ""} ${cat.slug || ""}`).join(" ")}`);
  return NORMALIZED_BRANDS.find(brand => text.includes(brand.text))?.brand || "";
}

function words(value: unknown) {
  return normalize(value)
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 2);
}

function uniqueWords(value: unknown) {
  return [...new Set(words(value))];
}

function queryInfo(query: string): QueryInfo {
  const analysis = analyzeCatalogQuery(query);
  const tokens = uniqueWords([
    query,
    ...analysis.brands,
    ...analysis.referenceTokens,
  ].join(" "));
  const brandTokens = analysis.brands.map((brand) => normalize(brand));
  return {
    raw: query,
    normalized: normalize(query),
    compact: compactKey(query),
    tokens,
    modelTokens: tokens.filter(isModelToken),
    brandTokens,
  };
}

function levenshtein(a: string, b: string, limit = 2) {
  if (a === b) return 0;
  if (!a || !b) return Math.max(a.length, b.length);
  if (Math.abs(a.length - b.length) > limit) return limit + 1;

  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  const current = new Array(b.length + 1).fill(0);

  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    let rowMin = current[0];

    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      rowMin = Math.min(rowMin, current[j]);
    }

    if (rowMin > limit) return limit + 1;
    for (let j = 0; j <= b.length; j += 1) previous[j] = current[j];
  }

  return previous[b.length];
}

function fuzzyTokenScore(queryToken: string, targetToken: string) {
  if (!queryToken || !targetToken) return 0;
  if (targetToken === queryToken) return 26;
  if (queryToken.length >= 3 && targetToken.startsWith(queryToken)) return 20;
  if (queryToken.length >= 3 && targetToken.includes(queryToken)) return 14;

  const allowedDistance = queryToken.length >= 7 ? 2 : 1;
  if (queryToken.length >= 4 && levenshtein(queryToken, targetToken, allowedDistance) <= allowedDistance) return 10;

  return 0;
}

function isModelToken(token: string) {
  return /\d/.test(token) && token.length >= 2;
}

function modelTokenScore(queryToken: string, targetCompact: string, targetTokens: string[]) {
  if (!isModelToken(queryToken)) return 0;

  const queryCompact = compactKey(queryToken);
  if (!queryCompact) return 0;

  // Dlhé čisto číselné SKU sa nesmú správať ako rodina. Dotaz 99999
  // napríklad nie je zhoda pre interné SKU 9999999999999 vernostného papiera.
  // Kratšie číselné rodiny náplní (305, 652...) zostávajú bez zmeny.
  const strictNumeric = /^\d{5,}$/.test(queryCompact);
  let best = !strictNumeric && targetCompact.includes(queryCompact) ? 70 : 0;
  for (const token of targetTokens) {
    const tokenCompact = compactKey(token);
    if (!/\d/.test(tokenCompact)) continue;
    if (tokenCompact === queryCompact) best = Math.max(best, 110);
    else if (tokenCompact.startsWith(queryCompact)) {
      const suffix = tokenCompact.slice(queryCompact.length);
      if (strictNumeric && /^\d+$/.test(tokenCompact)) continue;
      // M28a/M28w sú prirodzenejšie doplnenia M28 než samostatná rada M280/M281.
      if (/^[a-z]{1,3}$/.test(suffix)) best = Math.max(best, 100);
      else if (/^\d/.test(suffix)) best = Math.max(best, 78);
      else best = Math.max(best, 90);
    }
    else if (tokenCompact.includes(queryCompact) || queryCompact.includes(tokenCompact)) best = Math.max(best, 70);
    else if (levenshtein(queryCompact, tokenCompact, queryCompact.length >= 5 ? 2 : 1) <= (queryCompact.length >= 5 ? 2 : 1)) best = Math.max(best, 46);
  }

  return best;
}

function searchableValue(product: any) {
  const categories = Array.isArray(product.categories) ? product.categories.map((cat: any) => `${cat.name || ""} ${cat.slug || ""}`).join(" ") : "";
  const printers = productPrinterValues(product).join(" ");
  const attributes = (Array.isArray(product.attributes_all) ? product.attributes_all : Array.isArray(product.attributes) ? product.attributes : [])
    .map((attribute: any) => [attribute?.name, attribute?.slug, attribute?.value, ...(attribute?.values || []), ...(attribute?.options || [])].filter(Boolean).join(" "))
    .join(" ");
  // Nášepkávač nepotrebuje indexovať dlhé marketingové popisy zo search_text.
  // Indexujeme iba identitu produktu, kategórie, štruktúrované atribúty a
  // kompatibilné tlačiarne. Výrazne to zrýchli cold/warm index bez straty
  // relevantných tonerových, OEM a modelových zhôd.
  return String(product.search_text || "").trim()
    || `${product.name || ""} ${product.sku || ""} ${product.slug || ""} ${categories} ${attributes} ${printers}`;
}

function makeIndexedProduct(product: any, index: number, printerIntern: Map<string, IndexedPrinter>): IndexedProduct {
  const searchValue = searchableValue(product);
  // Niektoré staršie Woo záznamy majú viac modelov uložených v jednej hodnote
  // oddelenej čiarkami. V našepkávači musia byť samostatnými tlačiarňami.
  const printerNames = [...new Set(productPrinterValues(product)
    .flatMap((value) => String(value || "").split(/[,;|\n]+/))
    .map((value) => value.replace(/\s+/g, " ").trim())
    .filter(Boolean))];
  const printers = printerNames
    .map((printer: any) => {
      const title = String(printer || "").trim();
      const key = compactKey(okiModelIdentity(title));
      const existing = printerIntern.get(key);
      if (existing) return existing;
      const indexed = {
        title,
        key,
        text: normalize(title),
        compact: key,
        tokens: uniqueWords(title),
      };
      if (key) printerIntern.set(key, indexed);
      return indexed;
    })
    .filter((printer) => printer.title);

  const identityValue = `${product.name || ""} ${product.sku || ""} ${product.slug || ""} ${product.mpn || ""} ${printerNames.join(" ")}`;
  const tokens = uniqueWords(identityValue);
  // Prefix index musí poznať aj celé reálne katalógové kódy (OEM/MPN/atribúty),
  // nie iba tokeny rozdelené na pomlčkách. Napr. TN-247BK sa pri words() rozdelí
  // na "tn" + "247bk"; bez celého "tn247bk" bucket pre dotaz TN247 neexistoval
  // a search padal na drahý full-scan. Zároveň týmto nič nevieme o farbách:
  // indexujeme ľubovoľné reálne hodnoty z katalógu.
  const structuredValues = [
    product.name,
    product.sku,
    product.mpn,
    ...(Array.isArray(product.attributes_all) ? product.attributes_all : Array.isArray(product.attributes) ? product.attributes : [])
      .flatMap((attribute: any) => [attribute?.value, ...(attribute?.values || []), ...(attribute?.options || [])]),
  ].filter(Boolean);
  const structuredCodes = structuredValues.flatMap((value) => {
    const raw = String(value || "");
    return [
      compactKey(raw),
      ...raw.split(/\s+/).map((part) => compactKey(part)),
    ];
  });

  const candidateTokens = [...new Set([
    ...tokens,
    ...structuredCodes,
    // Model tlačiarne musí byť v prefixovom indexe aj ako jeden kompaktný
    // kód. Vďaka tomu sú MFP4102, MFP 4102 a MFP-4102 rovnaký rýchly dotaz
    // a nespúšťajú full-scan celého katalógu.
    ...printers.flatMap((printer) => {
      const values = [printer.compact];
      const parts = printer.tokens.map((token) => compactKey(token)).filter(Boolean);
      for (let start = 0; start < parts.length; start += 1) {
        let joined = "";
        for (let end = start; end < Math.min(parts.length, start + 3); end += 1) {
          joined += parts[end];
          if (/\d/.test(joined) && /[a-z]/.test(joined)) values.push(joined);
        }
      }
      return values;
    }),
    compactKey(product.sku || ""),
    compactKey(product.slug || ""),
  ].filter((token) => token && token.length >= 2))];

  return {
    product,
    index,
    brand: productBrand(product),
    text: normalize(searchValue),
    compact: compactKey(identityValue),
    tokens,
    printers,
    candidateTokens,
  };
}

function addPrefix(prefixMap: Map<string, number[]>, prefix: string, index: number) {
  if (prefix.length < 2) return;
  const current = prefixMap.get(prefix);
  if (!current) {
    prefixMap.set(prefix, [index]);
    return;
  }
  if (current[current.length - 1] !== index && current.length < MAX_PREFIX_BUCKET) current.push(index);
}

// Malá dávka drží najdlhší CPU úsek hlboko pod timeoutom reverznej proxy
// aj na slabšom VPS. Celkový index je rovnaký, medzi dávkami iba pustíme I/O.
const INDEX_BUILD_BATCH_SIZE = 25;
const INDEX_BUILD_MAX_CPU_MS = 8;

function yieldToRequests() {
  return new Promise<void>((resolve) => setImmediate(resolve));
}

async function buildPrefixMap(items: IndexedProduct[]) {
  const prefixMap = new Map<string, number[]>();
  let sliceStarted = performance.now();

  for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
    const item = items[itemIndex];
    for (const token of item.candidateTokens || []) {
      // makeIndexedProduct already compacts every candidate token (including
      // printer fragments). Avoid normalizing the same token a second time.
      const compact = token;
      if (compact.length < 2) continue;
      const max = Math.min(10, compact.length);
      for (let len = 2; len <= max; len += 1) addPrefix(prefixMap, compact.slice(0, len), item.index);

      // Modelové kódy ľudia často zadávajú bez začiatku alebo s pomlčkou, preto pridáme aj celý kompaktný token.
      if (/\d/.test(compact)) addPrefix(prefixMap, compact, item.index);
    }
    if ((itemIndex + 1) % INDEX_BUILD_BATCH_SIZE === 0 && performance.now() - sliceStarted >= INDEX_BUILD_MAX_CPU_MS) {
      await yieldToRequests();
      sliceStarted = performance.now();
    }
  }

  return prefixMap;
}

async function buildSearchIndex(cache: any): Promise<SearchIndexCache> {
  const printerMap = new Map<string, IndexedPrinter>();
  const sortedProducts = sortProducts(cache.products);
  const items: IndexedProduct[] = [];
  let sliceStarted = performance.now();
  for (let index = 0; index < sortedProducts.length; index += 1) {
    items.push(makeIndexedProduct(sortedProducts[index], index, printerMap));
    if ((index + 1) % INDEX_BUILD_BATCH_SIZE === 0 && performance.now() - sliceStarted >= INDEX_BUILD_MAX_CPU_MS) {
      await yieldToRequests();
      sliceStarted = performance.now();
    }
  }
  const printers = [...printerMap.values()];
  const prefixMap = await buildPrefixMap(items);
  const codes = new Map<string, string>();
  sliceStarted = performance.now();
  for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
    const item = items[itemIndex];
    const product = item.product || {};
    const attrs = Array.isArray(product.attributes_all) ? product.attributes_all : Array.isArray(product.attributes) ? product.attributes : [];
    const rawValues = [product.sku, product.mpn, product.name, ...attrs.flatMap((attribute: any) => [attribute?.value, ...(attribute?.values || []), ...(attribute?.options || [])])].filter(Boolean);
    for (const rawValue of rawValues) {
      const raw = String(rawValue || '');
      // Kód vyberáme po jednotlivých tokenoch, nie spolu so značkou pred ním.
      // Pôvodný regex z názvu "Canon CRG-067 ..." vytvoril kľúč
      // "canoncrg067", takže dotaz CRG068 nemal šancu nájsť CRG067.
      // Zachováme ľubovoľné alfanumerické OEM/modelové kódy bez zoznamu farieb.
      const matches = raw.match(/(?<![A-Za-z0-9])[A-Za-z]{1,10}(?:[-\s]?\d{2,7})[A-Za-z0-9-]*/g) || [];
      for (const match of matches) {
        const clean = match.trim().replace(/\s+/g, '-').replace(/--+/g, '-');
        const key = compactKey(clean);
        if (key.length < 4 || !/[a-z]/.test(key) || !/\d/.test(key)) continue;
        if (!codes.has(key)) codes.set(key, clean);
      }
    }
    if ((itemIndex + 1) % INDEX_BUILD_BATCH_SIZE === 0 && performance.now() - sliceStarted >= INDEX_BUILD_MAX_CPU_MS) {
      await yieldToRequests();
      sliceStarted = performance.now();
    }
  }
  // Kandidátske tokeny sú potrebné iba počas zostavenia prefixovej mapy.
  // Ich ďalšie držanie v RAM zdvojuje časť vyhľadávacieho indexu.
  for (const item of items) delete item.candidateTokens;
  const nextIndex: SearchIndexCache = { generatedAt: cache.generated_at, items, printers, prefixMap, codes };
  globalStore.__TM_SMART_SEARCH_INDEX__ = nextIndex;
  resultCache.clear();
  return nextIndex;
}

async function getSearchIndex(cache: any): Promise<SearchIndexCache> {
  const currentIndex = globalStore.__TM_SMART_SEARCH_INDEX__;
  if (currentIndex && currentIndex.generatedAt === cache.generated_at) return currentIndex;

  const activeBuild = globalStore.__TM_SMART_SEARCH_INDEX_BUILD__;
  if (activeBuild && activeBuild.generatedAt === cache.generated_at) return activeBuild.promise;

  const promise = buildSearchIndex(cache).finally(() => {
    if (globalStore.__TM_SMART_SEARCH_INDEX_BUILD__?.promise === promise) {
      delete globalStore.__TM_SMART_SEARCH_INDEX_BUILD__;
    }
  });
  globalStore.__TM_SMART_SEARCH_INDEX_BUILD__ = { generatedAt: cache.generated_at, promise };
  return promise;
}

export async function warmSmartSearchIndex() {
  const cache = await getProductsCache();
  const index = await getSearchIndex(cache);
  return { generatedAt: index.generatedAt, products: index.items.length, printers: index.printers.length };
}

function cachedResultKey(generatedAt: string, query: string) {
  return `${generatedAt}:${normalize(query)}`;
}

function getCachedResult(key: string) {
  const cached = resultCache.get(key);
  if (!cached) return null;
  if (cached.expiresAt <= Date.now()) {
    resultCache.delete(key);
    return null;
  }
  resultCache.delete(key);
  resultCache.set(key, cached);
  return cached.data;
}

function setCachedResult(key: string, data: SmartSearchResponse) {
  if (RESULT_CACHE_TTL_MS <= 0) return;
  resultCache.set(key, { data, expiresAt: Date.now() + RESULT_CACHE_TTL_MS });
  while (resultCache.size > RESULT_CACHE_MAX_ITEMS) {
    const firstKey = resultCache.keys().next().value;
    if (!firstKey) break;
    resultCache.delete(firstKey);
  }
}

function queryPrefixes(query: QueryInfo) {
  const prefixes = new Set<string>();
  for (const token of query.tokens) {
    const compact = compactKey(token);
    if (compact.length >= 2) prefixes.add(compact.slice(0, Math.min(10, compact.length)));
    if (compact.length >= 4) prefixes.add(compact);
  }
  if (query.compact.length >= 2) prefixes.add(query.compact.slice(0, Math.min(10, query.compact.length)));
  if (query.compact.length >= 4) prefixes.add(query.compact);
  return [...prefixes].filter(Boolean);
}

function getCandidateItems(index: SearchIndexCache, query: QueryInfo) {
  // Pri dotaze „HP M28“, „Brother L2350“, „Canon 054“ atď. nesmie široký
  // brandový bucket (HP/Canon/Brother) zaliať úzky modelový bucket. Pôvodná
  // verzia zjednotila oba buckety, narazila na MAX_PREFIX_BUCKET a následne
  // spustila drahé presné/fuzzy porovnávanie nad celými 7k+ produktmi.
  // To spôsobovalo 2–2,5 s pri PRVOM unikátnom dotaze, hoci RAM index bol warm.
  const modelPrefixes = [...new Set(query.modelTokens
    .map((token) => compactKey(token))
    .filter((token) => token.length >= 2))];

  if (modelPrefixes.length) {
    const modelCandidates = new Set<number>();
    for (const prefix of modelPrefixes) {
      const bucket = index.prefixMap.get(prefix);
      if (!bucket) continue;
      for (const itemIndex of bucket) modelCandidates.add(itemIndex);
    }

    if (modelCandidates.size) {
      let items = [...modelCandidates].map((itemIndex) => index.items[itemIndex]).filter(Boolean);

      // Značku používame až ako lacný filter nad úzkym modelovým bucketom.
      // Ak by historické dáta značku pri produkte nemali, výsledok radšej
      // ponecháme než aby sme vytvorili false-negative.
      if (query.brandTokens.length) {
        const branded = items.filter((item) => query.brandTokens.some((brand) =>
          item.text.includes(brand) || item.printers.some((printer) => printer.text.includes(brand))
        ));
        if (branded.length) items = branded;
      }

      return items;
    }
  }

  const candidates = new Set<number>();
  for (const prefix of queryPrefixes(query)) {
    const bucket = index.prefixMap.get(prefix);
    if (!bucket) continue;
    for (const itemIndex of bucket) candidates.add(itemIndex);
  }

  if (!candidates.size) return index.items;
  const items = [...candidates].map((itemIndex) => index.items[itemIndex]).filter(Boolean);

  // Pri všeobecnom texte bez modelu zachovávame pôvodný bezpečný fallback.
  return items.length >= MAX_PREFIX_BUCKET ? index.items : items;
}

function hasTokenPrefixMatch(query: QueryInfo, tokens: string[]) {
  return query.tokens.some((queryToken) => {
    if (queryToken.length < 3 && !isModelToken(queryToken)) return false;
    return tokens.some((targetToken) => targetToken.startsWith(queryToken) || targetToken.includes(queryToken));
  });
}

function isLikelyCandidate(item: IndexedProduct, query: QueryInfo) {
  if (query.compact.length >= 4 && item.compact.includes(query.compact)) return true;
  if (query.normalized.length >= 3 && item.text.includes(query.normalized)) return true;

  if (query.modelTokens.length) {
    const hasModel = query.modelTokens.some((token) =>
      modelTokenScore(token, item.compact, item.tokens) >= 46
      || item.printers.some((printer) => modelTokenScore(token, printer.compact, printer.tokens) >= 46)
    );
    if (!hasModel) return false;

    const hasBrand = !query.brandTokens.length || query.brandTokens.some((brand) => item.text.includes(brand) || item.printers.some((printer) => printer.text.includes(brand)));
    if (hasBrand) return true;

    return hasTokenPrefixMatch(query, item.tokens) || item.printers.some((printer) => hasTokenPrefixMatch(query, printer.tokens));
  }

  return hasTokenPrefixMatch(query, item.tokens) || item.printers.some((printer) => hasTokenPrefixMatch(query, printer.tokens));
}

function relevanceScore(item: IndexedProduct, query: QueryInfo) {
  const product = item.product;
  const title = normalize(product.name || "");
  const sku = normalize(product.sku || "");

  let score = 0;

  if (sku && sku === query.normalized) score += 160;
  if (sku && compactKey(sku) === query.compact) score += 150;
  if (title.includes(query.normalized)) score += 120;
  if (item.text.includes(query.normalized)) score += 100;
  if (query.compact.length >= 4 && item.compact.includes(query.compact)) score += 95;
  if (title.startsWith(query.normalized)) score += 30;

  if (item.brand && query.tokens.includes(normalize(item.brand))) score += 35;

  for (const token of query.modelTokens) score += modelTokenScore(token, item.compact, item.tokens);

  for (const queryToken of query.tokens) {
    let best = 0;
    for (const targetToken of item.tokens) {
      best = Math.max(best, fuzzyTokenScore(queryToken, targetToken));
      if (best >= 26) break;
    }
    score += best;
  }

  const matchedTokens = query.tokens.filter((queryToken) => {
    if (isModelToken(queryToken)) return modelTokenScore(queryToken, item.compact, item.tokens) >= 46;
    return item.tokens.some((targetToken) => fuzzyTokenScore(queryToken, targetToken) >= 10);
  }).length;

  if (query.tokens.length > 0) {
    const ratio = matchedTokens / query.tokens.length;
    if (ratio >= 0.75) score += 45;
    else if (ratio >= 0.5 && query.modelTokens.length) score += 30;
    else if (ratio < 0.34) score -= 60;
  }

  if (query.modelTokens.length && !query.modelTokens.some((token) => modelTokenScore(token, item.compact, item.tokens) >= 46)) score -= 120;

  return score;
}

function printerScore(printer: IndexedPrinter, query: QueryInfo) {
  let score = 0;

  if (printer.text.includes(query.normalized)) score += 150;
  if (query.compact.length >= 4 && printer.compact.includes(query.compact)) score += 130;

  for (const token of query.modelTokens) score += modelTokenScore(token, printer.compact, printer.tokens);

  for (const queryToken of query.tokens) {
    let best = 0;
    for (const printerToken of printer.tokens) {
      best = Math.max(best, fuzzyTokenScore(queryToken, printerToken));
      if (best >= 26) break;
    }
    score += best;
  }

  const matchedTokens = query.tokens.filter((queryToken) => {
    if (isModelToken(queryToken)) return modelTokenScore(queryToken, printer.compact, printer.tokens) >= 46;
    return printer.tokens.some((printerToken) => fuzzyTokenScore(queryToken, printerToken) >= 10);
  }).length;

  if (query.tokens.length) {
    const ratio = matchedTokens / query.tokens.length;
    if (ratio >= 0.75) score += 55;
    else if (ratio >= 0.5 && query.modelTokens.length) score += 35;
    else if (ratio < 0.34) score -= 80;
  }

  if (query.modelTokens.length && !query.modelTokens.some((token) => modelTokenScore(token, printer.compact, printer.tokens) >= 46)) score -= 150;

  return score;
}

function productItem(item: IndexedProduct, relevance: number, includeOem: boolean) {
  const product = item.product;
  const categoryText = Array.isArray(product.categories) ? product.categories.map((cat: any) => cat.name || cat.slug || "").filter(Boolean).join(", ") : "";
  return {
    id: product.id,
    sku: product.sku || "",
    ...(includeOem ? { oem: String(product.oem_codes || "").slice(0, 256) } : {}),
    title: product.name || "Produkt",
    subtitle: [item.brand, categoryText, product.product_type_label].filter(Boolean).join(" · "),
    url: `/produkt/${product.slug || product.id}`,
    image: product.image || "",
    price: Number(product.price || 0),
    type: product.product_type_key || "product",
    typeLabel: product.product_type_label || "PRODUKT",
    relevance,
    printers: [...new Set([
      ...(Array.isArray(product.printers) ? product.printers : []),
      ...(Array.isArray(product.compatible_printers) ? product.compatible_printers : []),
    ])].slice(0, 80),
    brand: item.brand,
    categories: Array.isArray(product.categories) ? product.categories.map((cat: any) => ({ label: cat.name || cat.slug || "", value: cat.slug || cat.name || "" })).filter((cat: any) => cat.label) : [],
  };
}


function alphaPrefix(value: string) {
  return (compactKey(value).match(/^[a-z]+/) || [''])[0];
}

function didYouMeanCode(index: SearchIndexCache, rawQuery: string) {
  const query = compactKey(rawQuery);
  if (query.length < 4 || !/[a-z]/.test(query) || !/\d/.test(query) || index.codes.has(query)) return null;
  const prefix = alphaPrefix(query);
  const queryNumber = Number((query.match(/\d+/) || [''])[0] || NaN);
  let best: { key: string; label: string; distance: number; prefixLen: number; numericDelta: number; numericValue: number } | null = null;
  for (const [key, label] of index.codes) {
    if (Math.abs(key.length - query.length) > 2) continue;
    const distance = levenshtein(query, key, 2);
    if (distance > 2) continue;
    // Pri vzdialenosti 1 povoľ aj preklep v písmene prefixu (TM2421 -> TN2421).
    // Pri vzdialenosti 2 už vyžadujeme rovnaký písmenový prefix, aby návrhy
    // nepreskakovali medzi nesúvisiacimi tonerovými rodinami.
    if (prefix && alphaPrefix(key) !== prefix && distance > 1) continue;
    let prefixLen = 0;
    while (prefixLen < query.length && prefixLen < key.length && query[prefixLen] === key[prefixLen]) prefixLen += 1;
    const numericValue = Number((key.match(/\d+/) || [''])[0] || NaN);
    const numericDelta = Number.isFinite(queryNumber) && Number.isFinite(numericValue) ? Math.abs(queryNumber - numericValue) : Number.POSITIVE_INFINITY;
    if (!best
      || distance < best.distance
      || (distance === best.distance && numericDelta < best.numericDelta)
      || (distance === best.distance && numericDelta === best.numericDelta && numericValue < best.numericValue)
      || (distance === best.distance && numericDelta === best.numericDelta && numericValue === best.numericValue && prefixLen > best.prefixLen)
      || (distance === best.distance && numericDelta === best.numericDelta && numericValue === best.numericValue && prefixLen === best.prefixLen && key.length < best.key.length)) {
      best = { key, label, distance, prefixLen, numericDelta, numericValue };
    }
  }
  if (!best) return null;
  return { label: best.label.toUpperCase(), query: best.label, url: `/produkty?s=${encodeURIComponent(best.label)}` };
}

function filteredStaticSuggestions(query: QueryInfo) {
  const brands = BRANDS.filter((brand) => {
    const normalizedBrand = normalize(brand);
    return normalizedBrand.includes(query.normalized) || compactKey(brand).includes(query.compact) || query.tokens.some((token) => fuzzyTokenScore(token, normalizedBrand) >= 10);
  }).slice(0, 8).map((brand) => ({ title: brand, subtitle: "Značka", url: `/produkty?brand=${encodeURIComponent(brand)}` }));

  const categories = CATEGORIES.filter((category) => normalize(category.label).includes(query.normalized) || normalize(category.value).includes(query.normalized) || compactKey(category.label).includes(query.compact)).slice(0, 6).map((category) => ({ title: category.label, subtitle: "Kategória", url: `/produkty?category=${encodeURIComponent(category.value)}` }));
  return { brands, categories };
}

function sortSuggestionProducts(items: any[], query: string, printerQuery = false) {
  return [...items].sort((a, b) => {
    const typeDiff = (TYPE_ORDER[a.type] || 99) - (TYPE_ORDER[b.type] || 99);
    if (!explicitlyRequestsSpecialChipVariant(query) && typeDiff) return typeDiff;
    const packDiff = searchPackPriority(b, query, printerQuery) - searchPackPriority(a, query, printerQuery);
    if (packDiff) return packDiff;
    const relevanceDiff = Number(b.relevance || 0) - Number(a.relevance || 0);
    if (relevanceDiff) return relevanceDiff;
    if (typeDiff) return typeDiff;
    return String(a.title || "").localeCompare(String(b.title || ""), "sk");
  });
}

function makeProductGroups(items: any[], query: string, exactPrinterQuery = false) {
  return ["compatible", "original", "renovated", "product"].map((type) => {
    const count = items.filter((item) => item.type === type).length;
    if (!count) return null;
    const label = TYPE_LABEL[type] || "Ostatné";
    const printerBrand = exactPrinterQuery ? printerBrandForName(query) : null;
    const url = printerBrand
      ? `/tlaciarne/${printerBrand.slug}/${entitySlug(query)}?typ=${encodeURIComponent(type)}#produkty`
      : `/produkty?s=${encodeURIComponent(query)}&type=${encodeURIComponent(type)}`;
    return { title: `${label} (${count})`, subtitle: `${count} produkt${count === 1 ? "" : count < 5 ? "y" : "ov"} · zobraziť`, url, type, count };
  }).filter(Boolean);
}

function findPrinterSuggestions(printers: IndexedPrinter[], query: QueryInfo) {
  const bestByPrinter = new Map<string, { title: string; score: number }>();

  for (const printer of printers) {
    if (query.modelTokens.length && !query.modelTokens.some((token) => printer.compact.includes(compactKey(token)))) continue;
    if (query.brandTokens.length && !query.brandTokens.some((brand) => printer.text.includes(brand))) continue;

    const score = printerScore(printer, query);
    if (score < 55) continue;
    const current = bestByPrinter.get(printer.key);
    if (!current || score > current.score) bestByPrinter.set(printer.key, { title: printer.title, score });
  }

  return [...bestByPrinter.values()]
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, "sk"))
    .slice(0, 8)
    .map((item) => {
      const brand = printerBrandForName(item.title);
      const url = brand
        ? `/tlaciarne/${brand.slug}/${entitySlug(item.title)}`
        : `/produkty?printer=${encodeURIComponent(item.title)}`;
      return { title: item.title, subtitle: "Tlačiareň · zobraziť kompatibilné produkty", url, relevance: item.score };
    });
}

function findProductSuggestions(items: IndexedProduct[], query: QueryInfo, relatedPackIds = new Set<number>(), includeOem = false, printerQuery = false) {
  const candidates = items.filter((item) => relatedPackIds.has(item.product.id) || isLikelyCandidate(item, query));
  return sortSuggestionProducts(
    candidates
      .map((item) => productItem(item, Math.max(relatedPackIds.has(item.product.id) ? 65 : 0, relevanceScore(item, query)), includeOem))
      .filter((item) => item.relevance >= 65),
    query.raw, printerQuery,
  );
}

export const GET: APIRoute = async ({ url }) => {
  const q = String(url.searchParams.get("q") || url.searchParams.get("search") || "").trim();

  // Nevykonávame drahé fuzzy hľadanie pre dvojznakový medzistav počas písania.
  // Klient odošle výsledný dotaz až od troch znakov.
  if (q.length < 3) return jsonResponse({ ok: true, query: q, printers: [], productGroups: [], products: [], brands: [], categories: [] }, 200, "public, max-age=60, s-maxage=600");

  try {
    const cache = await getProductsCache();
    const index = await getSearchIndex(cache);
    if (q === "__tm_warm__") {
      return jsonResponse({ ok: true, query: "", warmed: true, printers: [], productGroups: [], products: [], brands: [], categories: [] }, 200, "private, max-age=30");
    }
    const query = queryInfo(q);
    const queryAnalysis = analyzeCatalogQuery(q);
    const includeOem = url.searchParams.get("label") === "1";
    const scannerPrinter = includeOem && url.searchParams.get("kind") === "printer";
    const resultKey = cachedResultKey(index.generatedAt, q) + (scannerPrinter ? ":label-printer" : includeOem ? ":label" : "");
    const cached = getCachedResult(resultKey);
    if (cached) return jsonResponse({ ...cached, source: "smart-search-result-cache" }, 200, "public, max-age=60, s-maxage=600, stale-while-revalidate=3600");

    // A captured printer model needs only its exact printer pages. Avoid scoring
    // every compatible supply, and keep both brands when the badge is shared.
    if (scannerPrinter && q.length <= 64) {
      const model = labelCandidates([{text:q, confidence:100}]).find(item => item.kind === 'printer');
      if (model) {
        const code = compactKey(model.code);
        const links = index.printers.filter(printer => printer.compact.includes(code)).flatMap(printer => {
          const brand = printerBrandForName(printer.title);
          return brand ? [{title:printer.title, url:`/tlaciarne/${brand.slug}/${entitySlug(printer.title)}`}] : [];
        });
        const printers = exactLabelOffers(model, {printers:links});
        if (!printers.length && links.length > 1) {
          const common = printedPrinter(cache.products, q)?.common;
          if (common) printers.push(...exactLabelOffers(model, { printers: [
            { title: common.name, url: `/tlaciarne/${common.brand.slug}/${common.slug}` },
          ] }));
        }
        const data: SmartSearchResponse = { ok:true, query:q, printers, products:[], productGroups:[], brands:[], categories:[] };
        setCachedResult(resultKey, data);
        return jsonResponse(data, 200, 'public, max-age=60, s-maxage=600');
      }
    }

    const printed = includeOem && q.length <= 96 && /^Brother TN-/i.test(q) ? printedTonerCodes(q) : [];
    if (printed.length > 1) {
      const matches = index.items.filter(({ brand, product }) => brand === 'Brother'
        && matchesPrintedToner(printed, product.name || '', product.oem_codes || '') && !isSpecialChipVariantProduct(product));
      const data: SmartSearchResponse = { ok: true, query: q, products: matches.slice(0,24).map(item => productItem(item, 100, true)),
        printers: [], productGroups: [], categories: [], brands: [] };
      setCachedResult(resultKey, data);
      return jsonResponse(data, 200, 'public, max-age=60, s-maxage=600');
    }

    // Regular text search and the results page must share the authoritative
    // catalogue matcher, including visibility, exact/partial OEM and printer
    // rules. The indexed fuzzy path remains only for the label/photo workflow.
    const catalogProducts = includeOem ? null : filterProducts(cache.products, { search: q });
    const prefixCandidates = includeOem ? getCandidateItems(index, query) : [];
    const candidateProducts = catalogProducts ?? prefixCandidates.map((item) => item.product);
    const exactIdentityMatches = findExactProductIdentityMatches(candidateProducts, q, { includeFamilyColors: !includeOem });
    const exactPrinterMatches = findExactPrinterModelMatches(candidateProducts, q);
    const exactProducts = new Set(exactIdentityMatches.map((match) => match.product));
    const exactPrinterProducts = new Set(exactPrinterMatches.map((match) => match.product));
    const hasAlphaNumericModel = queryAnalysis.referenceTokens.some((token) => /[a-z]/.test(token) && /\d/.test(token));
    const partialPrinterProducts = new Set(hasAlphaNumericModel && !exactPrinterProducts.size
      ? includeOem
        ? prefixCandidates.filter(item => item.printers.some(printer => partialPrinterModelMatch(printer.title, queryAnalysis))).map(item => item.product)
        : candidateProducts.filter(product => productPrinterValues(product).some(printer => partialPrinterModelMatch(printer, queryAnalysis)))
      : []);
    let products: ReturnType<typeof productItem>[];
    if (catalogProducts) {
      // Do not score away a valid catalogue match. Only the preview is limited;
      // the type badges below count the entire unpaginated candidate set.
      products = catalogProducts.slice(0, 12).map(product => {
        const item = index.items.find(entry => entry.product === product);
        return productItem(item ?? makeIndexedProduct(product, -1, new Map()), 100, false);
      });
    } else {
      const hasStructuredMatches = exactProducts.size > 0 || exactPrinterProducts.size > 0 || partialPrinterProducts.size > 0;
      const candidateItems = hasStructuredMatches
        ? index.items.filter((item) => exactProducts.has(item.product) || exactPrinterProducts.has(item.product) || partialPrinterProducts.has(item.product))
        : prefixCandidates;
      const relatedPacks = !hasStructuredMatches && queryAnalysis.referenceTokens.length === 1 && /\d$/.test(queryAnalysis.referenceTokens[0])
        ? relatedPrefixPacks(cache.products, candidateProducts.filter(product => partialProductCodeMatch(product, queryAnalysis)))
        : [];
      const relatedPackIds = new Set<number>(relatedPacks.map(product => product.id));
      const suggestionItems = relatedPackIds.size
        ? [...new Set([...candidateItems, ...index.items.filter(item => relatedPackIds.has(item.product.id))])]
        : candidateItems;
      const printerQuery = exactPrinterProducts.size > 0 || partialPrinterProducts.size > 0;
      const suggestedProducts = findProductSuggestions(suggestionItems, query, relatedPackIds, includeOem, printerQuery);
      products = explicitlyRequestsSpecialChipVariant(q)
        ? suggestedProducts
        : suggestedProducts.filter((item: any) => {
            const indexed = index.items.find((entry) => String(entry.product?.id) === String(item.id));
            return !indexed || !isSpecialChipVariantProduct(indexed.product);
          });
    }
    // Use complete model lists from the server index, before the response trims them.
    // Preserve original OEM aliases and results for all regular text queries.
    let labelProducts = products;
    if (includeOem && !scannerPrinter && q.length <= 64) {
      const compatible = compatibleScanAlternatives(q, index.items);
      if (compatible.length) {
        const compatibleIds = new Set(compatible.map(row => row.product.id));
        const alternatives = compatible.map(item => ({ ...productItem(item, 90, true), verifiedForLabel: q }));
        labelProducts = sortSuggestionProducts([...products.filter(p => !compatibleIds.has(p.id)), ...alternatives], q);
      }
    }
    const staticResults = filteredStaticSuggestions(query);
    // Ak názov/SKU presne obsahuje hľadané označenie náplne, modely tlačiarní
    // s podobným číslom (6520, M652...) nesmú prekryť správne produkty.
    const hasPartialPrinterModel = index.printers.some((printer) => partialPrinterModelMatch(printer.title, queryAnalysis));
    const printerItems = exactPrinterProducts.size || !exactProducts.size || hasPartialPrinterModel
      ? findPrinterSuggestions(index.printers, query)
      : [];

    if (printerItems.length > 1 && !exactPrinterProducts.size && /[a-z][-a-z]*\d{3}/i.test(q)) {
      const common = printedPrinter(cache.products, q)?.common;
      if (common) {
        printerItems.unshift({title:common.name, subtitle:"Tlačiareň · zobraziť kompatibilné produkty",
          url:`/tlaciarne/${common.brand.slug}/${common.slug}`, relevance: 101});
        printerItems.splice(8);
      }
    }

    const brandMap = new Map<string, { title: string; subtitle: string; url: string }>();
    staticResults.brands.forEach((brand) => brandMap.set(compactKey(brand.title), brand));
    products.forEach((product: any) => {
      if (!product.brand || brandMap.has(compactKey(product.brand))) return;
      brandMap.set(compactKey(product.brand), { title: product.brand, subtitle: "Značka", url: `/produkty?brand=${encodeURIComponent(product.brand)}` });
    });

    const categoryMap = new Map<string, { title: string; subtitle: string; url: string }>();
    staticResults.categories.forEach((category) => categoryMap.set(compactKey(category.title), category));
    products.forEach((product: any) => {
      (product.categories || []).forEach((category: any) => {
        const title = category.label;
        const value = category.value;
        if (!title || categoryMap.has(compactKey(title))) return;
        categoryMap.set(compactKey(title), { title, subtitle: "Kategória", url: `/produkty?category=${encodeURIComponent(value)}` });
      });
    });

    const data: SmartSearchResponse = {
      ok: true,
      source: exactProducts.size
        ? exactPrinterProducts.size
          ? "local-products-cache-product-and-printer-identity"
          : "local-products-cache-exact-product-identity"
        : exactPrinterProducts.size
          ? "local-products-cache-exact-printer-model"
        : catalogProducts ? "local-products-cache-shared-catalog-search" : "local-products-cache-ram-prefix-fuzzy",
      cache_generated_at: cache.generated_at,
      api_cache_ttl_ms: RESULT_CACHE_TTL_MS,
      query: q,
      printers: printerItems,
      productGroups: makeProductGroups(catalogProducts
        ? catalogProducts.map(product => ({ type: product.product_type_key || "product" }))
        : products, q, includeOem && exactPrinterProducts.size > 0),
      products: labelProducts.slice(0, 12),
      brands: [...brandMap.values()].slice(0, 8),
      categories: [...categoryMap.values()].slice(0, 8),
      didYouMean: products.length === 0 && printerItems.length === 0 ? didYouMeanCode(index, q) : null,
    };

    setCachedResult(resultKey, data);
    return jsonResponse(data, 200, "public, max-age=60, s-maxage=600, stale-while-revalidate=3600");
  } catch (error: any) {
    const fallback = filteredStaticSuggestions(queryInfo(q));
    return jsonResponse({ ok: true, query: q, printers: [], productGroups: [], products: [], brands: fallback.brands, categories: fallback.categories, warning: error?.message || "Smart search fallback" }, 200, "no-store");
  }
};
