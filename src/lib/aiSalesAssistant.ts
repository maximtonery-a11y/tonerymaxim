import { xeroxRegionAnswer } from './xerox-region-advisor.ts';
import { directGuide, guideIds, findGuide } from './ai-grounding/service-guides.ts';
import { productPageYield } from './ai-page-yield.ts';
import { isGeneralProductTypeComparison } from './ai-product-type-question.ts';
import { isDeliveredButMissingQuestion } from './ai-order-question.ts';
import { compactKey, getProductsCache, normalize } from './tm-products-cache.ts';
import { aiKnowledge, type AiKnowledgeItem } from '../data/ai-knowledge.ts';
import { findExactPrinterModelMatches, findExactProductIdentityMatches } from './catalog-query.ts';
import { answerWithOpenAi } from './openai-sales-assistant.ts';
import { discountHelpAnswer } from './ai-discount-help.ts';
import { isDiscountedCartTotal, resolveConversationContext } from './ai-conversation-context.ts';

export type AiIntent = 'product_search' | 'shipping' | 'payment' | 'claim' | 'order' | 'diagnostic' | 'compatibility' | 'support' | 'account' | 'loyalty' | 'legal' | 'contact' | 'fallback' | 'empty';

type Product = Record<string, any>;
type ProductGroup = { key: string; label: string; count: number; products: Product[]; recommended?: Product | null };

const TYPE_LABELS: Record<string, string> = {
  compatible: 'kompatibilný',
  original: 'originálny',
  renovated: 'renovovaný',
  product: 'ostatný',
};

const TYPE_PLURAL: Record<string, string> = {
  compatible: 'kompatibilné',
  original: 'originálne',
  renovated: 'renovované',
  product: 'ostatné',
};

const TYPE_ORDER: Record<string, number> = { compatible: 1, original: 2, renovated: 3, product: 4 };

const SERVICE_INTENT_WORDS: Record<AiIntent, string[]> = {
  shipping: ['doprava', 'dopravne', 'postovne', 'kurier', 'gls', 'dpd', 'packeta', 'packetu', 'packetou', 'zasielkovna', 'pickup', 'box', 'balikomat', 'parcelshop', 'dorucenie', 'pride balik', 'cena dopravy', 'balik na adresu'],
  payment: ['platba', 'zaplatit', 'platit', 'hotovost', 'hotovosti', 'gopay', 'dobierka', 'prevod', 'faktura', 'kartou', 'bankovy prevod', 'ico', 'dic', 'firma'],
  claim: ['reklamacia', 'reklamovat', 'reklamujem', 'vratit', 'vymenit', 'nepasuje', 'nesedi', 'zly toner', 'chyba tovaru', 'prisiel zly', 'nefunguje', 'vratenie'],
  order: ['objednavka', 'objednavku', 'objednal', 'odoslete', 'poslete', 'expedujete', 'expedicia', 'kedy pride', 'kedy mi pride', 'stav objednavky', 'sledovanie zasielky', 'tracking', 'kde je balik'],
  diagnostic: ['tlaci', 'pasy', 'pruhy', 'ciary', 'smuhy', 'flaky', 'bledy', 'biele pasy', 'slaba farba', 'farba je slaba', 'slabo', 'sype', 'prasi', 'nerozpozna', 'chyba kazety', 'cartridge error', 'replace toner', 'po vymene tonera netlaci'],
  compatibility: ['kompatibilny', 'originalny', 'renovovany', 'renovovany toner', 'repasovany', 'alternativa', 'alternativny', 'lacnejsi ako original', 'rozdiel', 'zaruka', 'poskodi', 'pokazit tlaciaren'],
  support: ['ako najdem', 'aky toner', 'spravny toner', 'model tlaciarne', 'oznacenie tonera', 'kde najdem oznacenie', 'co zadat', 'toner alebo atrament'],
  account: ['ucet', 'prihlasenie', 'registracia', 'heslo', 'zabudnute heslo', 'nakup bez registracie', 'bez registracie', 'profil', 'adresa v ucte', 'ulozene tlaciarne', 'ulozene produkty', 'historia objednavok'],
  loyalty: ['vernost', 'vernostny', 'body', 'bodov', '1 bod', '7 %', '7%', '7 percent', '5 %', '5%', '5 percent', 'odmena', 'registracie', 'registraciu', 'zlava za registraciu', 'zlava po registracii'],
  legal: ['gdpr', 'cookies', 'osobne udaje', 'obchodne podmienky', 'vop', 'predavajuci', 'prevadzkovatel', 'ico', 'sidlo'],
  contact: ['kontakt', 'telefon', 'mail', 'email', 'pracovna doba', 'otvaracie hodiny', 'otvorene', 'kde vas najdem', 'adresa', 'sidlo', 'cislo'],
  product_search: [], fallback: [], empty: [],
};

function uniq<T>(values: T[]) { return [...new Set(values)]; }

const MATCH_STOP_WORDS = new Set(['na', 'do', 'za', 'od', 'po', 'mi', 'ma', 'mam', 'som', 'sa', 'si', 'je', 'to', 'a', 'aj', 'v', 'vo', 's', 'so', 'pre', 'ako', 'co']);

function words(value: unknown) {
  return normalize(value).replace(/[^a-z0-9]+/g, ' ').split(/\s+/)
    .filter((x) => x.length >= 2 && !MATCH_STOP_WORDS.has(x));
}

function formatCount(count: number, singular: string, few: string, many: string) {
  if (count === 1) return `1 ${singular}`;
  if (count > 1 && count < 5) return `${count} ${few}`;
  return `${count} ${many}`;
}

function productUrl(product: Product) {
  return product.detail_url || product.url || (product.slug ? `/produkt/${product.slug}` : `/produkty?s=${encodeURIComponent(product.sku || product.name || '')}`);
}

function asAiProduct(product: Product) {
  return {
    id: product.id,
    sku: product.sku || '',
    name: product.name || 'Produkt',
    url: productUrl(product),
    price: Number(product.price || 0),
    image: product.image || (Array.isArray(product.images) ? product.images?.[0] : ''),
    slug: product.slug || '',
    product_type_key: product.product_type_key || 'product',
    product_type_label: product.product_type_label || TYPE_LABELS[product.product_type_key] || 'PRODUKT',
    color: product.color || product.farba || '',
    capacity: product.capacity || product.kapacita || product.yield || product.page_yield || '',
    warranty: product.warranty || product.zaruka || '24 mesiacov',
    maxim_guarantee_version: product.maxim_guarantee_version || undefined,
    stock_status: product.stock_status || 'instock',
    stock_quantity: Number.isFinite(Number(product.stock_quantity)) ? Number(product.stock_quantity) : null,
    stock_text: product.stock_quantity ? `Skladom: ${product.stock_quantity} ks` : '',
  };
}

function cleanQuestion(message: string) {
  return normalize(message)
    .replace(/\b(prosim|potrebujem|najdi|najst|hladam|mate|ponuke|toner|tonery|napln|naplne|tlaciaren|tlaciarne|do|pre|na)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasProductCodeOrModel(message: string) {
  const text = normalize(message);
  if (/\bsku\s*[:#-]?\s*[a-z0-9][a-z0-9_-]{1,99}\b/i.test(text)) return true;
  // Bežné čísla (percentá, ceny, počty objednávok) nesmú spustiť produktové vyhľadávanie.
  // Všeobecný model musí mať písmeno a číslo v tom istom tokene; medzeru povoľujeme iba pri známych OEM prefixoch.
  if (/\b[a-z]{1,8}-?\d{2,}[a-z0-9-]*\b/i.test(text)) return true;
  if (/\b\d{2,}[a-z]{1,5}\b/i.test(text)) return true;
  if (/\b(cf|ce|crg|tn|dr|wt|mc|w|q|clt|mlt|tk|pg|pgi|pfi|cli|lc)\s*-?\s*\d{2,}[a-z0-9]*\b/i.test(text)) return true;
  if (/\b\d{2,}[a-z]{1,5}\d{2,}[a-z0-9-]*\b/i.test(text)) return true;
  // Modely často zákazník napíše ako značka + číselný model (napr. Xerox 3020).
  if (/\b(hp|brother|canon|epson|samsung|oki|xerox|kyocera|lexmark|ricoh|sharp|toshiba|pantum|dell|konica|minolta)\s+[a-z-]*\d{3,}[a-z0-9-]*\b/i.test(text)) return true;
  return false;
}

function productQueryCandidates(message: string) {
  const normalized = normalize(message).replace(/[^a-z0-9-]+/g, ' ').trim();
  const tokens = normalized.split(/\s+/).filter(Boolean);
  const candidates: string[] = [];
  const explicitSku = normalize(message).match(/\bsku\s*[:#-]?\s*([a-z0-9][a-z0-9_-]{1,99})\b/i)?.[1];
  if (explicitSku) candidates.push(explicitSku);
  for (let i = 0; i < tokens.length; i += 1) {
    if (!/\d/.test(tokens[i])) continue;
    for (let before = 0; before <= 2; before += 1) {
      const start = Math.max(0, i - before);
      const value = tokens.slice(start, Math.min(tokens.length, i + 2)).join(' ');
      if (hasProductCodeOrModel(value)) candidates.push(value);
    }
  }
  candidates.push(message);
  return uniq(candidates).sort((a, b) => a.length - b.length);
}

function keywordScore(message: string, keyword: string) {
  const text = normalize(message);
  const compact = compactKey(message);
  const k = normalize(keyword);
  const kc = compactKey(keyword);
  if (!k || !kc) return 0;
  if (text === k || compact === kc) return 160;
  const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  if (new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(text)) return 110;
  const triggerWords = words(keyword);
  const messageWords = new Set(words(message));
  const matched = triggerWords.filter((word) => messageWords.has(word)).length;
  if (!matched) return 0;
  if (triggerWords.length === 1) return matched ? 60 : 0;
  if (matched === triggerWords.length) return 80;
  if (matched >= 2) return matched * 24;
  return 0;
}

function classifyIntent(message: string): { intent: AiIntent; score: number } {
  const scores = new Map<AiIntent, number>();
  for (const [intent, keywords] of Object.entries(SERVICE_INTENT_WORDS) as [AiIntent, string[]][]) {
    if (!keywords.length) continue;
    const score = keywords.reduce((sum, keyword) => sum + keywordScore(message, keyword), 0);
    if (score) scores.set(intent, score);
  }

  const ordered = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  const best = ordered[0];
  if (hasProductCodeOrModel(message) && (!best || !['shipping','payment','claim','order','diagnostic','account','loyalty','legal','contact'].includes(best[0]))) return { intent: 'product_search', score: 140 };
  if (best && best[1] >= 55) return { intent: best[0], score: best[1] };
  return { intent: 'fallback', score: 0 };
}

function knowledgeMatch(message: string, preferredIntent?: AiIntent) {
  let best: AiKnowledgeItem | null = null;
  let bestScore = 0;

  for (const item of aiKnowledge) {
    const triggerScore = item.triggers.reduce((sum, trigger) => sum + keywordScore(message, trigger), 0);
    // Priorita sama osebe nikdy nesmie spôsobiť odpoveď na nesúvisiacu otázku.
    if (!triggerScore) continue;
    let score = triggerScore + Number(item.priority || 0);
    if (preferredIntent && item.intent === preferredIntent) score += 70;
    if (preferredIntent && item.intent !== preferredIntent) score -= 35;
    if (score > bestScore) { best = item; bestScore = score; }
  }

  return best && bestScore >= 115 ? { item: best, score: bestScore } : null;
}

function productSearchValue(product: Product) {
  const cats = Array.isArray(product.categories) ? product.categories.map((c: any) => `${c.name || ''} ${c.slug || ''}`).join(' ') : '';
  const printers = [...(Array.isArray(product.printers) ? product.printers : []), ...(Array.isArray(product.compatible_printers) ? product.compatible_printers : [])].join(' ');
  const attrs = Array.isArray(product.attributes) ? product.attributes.map((a: any) => `${a.name || ''} ${a.value || ''} ${Array.isArray(a.options) ? a.options.join(' ') : ''}`).join(' ') : '';
  return `${product.name || ''} ${product.sku || ''} ${product.search_text || ''} ${cats} ${printers} ${attrs}`;
}

function isTonerRequest(message: string) {
  const text = normalize(message);
  return /\btoner(y|u|om|ov)?\b/.test(text) || /\b(tn|cf|ce|crg|w|q|mlt|clt|tk)\s*-?\s*\d{2,}/.test(text);
}

function isCalendarTopic(message: string) {
  const text = normalize(message);
  // „kalendat“ je častý preklep na mobilnej klávesnici. Nová kalendárová
  // otázka musí vždy ukončiť predchádzajúci tonerový kontext.
  return /\b(?:kalendar\w*|kalendat\w*|kaledar\w*|kalemdar\w*|kalndar\w*|calendar\w*|diar\w*|minidiar\w*|planovac\w*|pf\b|novorocn\w*)/.test(text);
}

function isGenericConsumableSelectionRequest(message: string) {
  const text = normalize(message);
  if (hasProductCodeOrModel(message)) return false;
  if (!/\b(?:toner\w*|napln\w*|atrament\w*|kazet\w*|cartridge\w*|ink\w*)\b/.test(text)) return false;
  if (!/\b(?:mate|predavate|ponukate|hladam|potrebujem|chcem|kupit|zhanam|je|su)\b/.test(text)) return false;
  // Informačné, diagnostické a reklamačné otázky majú vlastnú odpoveď.
  if (/\b(?:co je|co znamena|aky je rozdiel|ako funguje|preco|pasy|ciary|smuhy|bled|sype|prasi|nerozpozna|nefunguje|reklam|vratit|vymen|nepasuje|pokaz|original|kompatibil|renov|repas)\w*/.test(text)) return false;
  return true;
}

function nonTonerPart(product: Product) {
  return /optick|valec|drum|fuser|fixac|zapekac|atrament|prenosov.*pas|transfer.*belt|odpad|waste|nadob/i.test(normalize(`${product.name || ''} ${product.sku || ''} ${product.product_type_label || ''}`));
}

function isWasteProduct(product: Product) {
  const text = normalize(`${product.name || ''} ${product.sku || ''} ${product.product_type_label || ''} ${product.category || ''}`);
  return /\b(?:odpad\w*|waste|nadob\w*)\b/.test(text) || /\bwt\s*-?\s*\d{2,}[a-z0-9-]*\b/.test(text);
}

function filterRequestedConsumableKind(products: Product[], message: string) {
  const text = normalize(message);
  const asksWaste = /\b(?:odpad\w*|waste|nadob\w*)\b/.test(text) || /\bwt\s*-?\s*\d{2,}[a-z0-9-]*\b/.test(text);
  if (asksWaste) return products.filter(isWasteProduct);
  if (isTonerRequest(message)) return products.filter((product) => !nonTonerPart(product));
  return products;
}


function filterRequestedProductType(products: Product[], message: string) {
  const text = normalize(message);
  let wanted = '';
  if (/\b(original|originalny|originalna|originalne|originalny)\b/.test(text)) wanted = 'original';
  else if (/\b(kompatibil|alternativ|lacnejs)\w*/.test(text)) wanted = 'compatible';
  else if (/\b(renov|repas)\w*/.test(text)) wanted = 'renovated';
  if (!wanted) return products;
  const filtered = products.filter((product) => String(product.product_type_key || '').toLowerCase() === wanted);
  return filtered.length ? filtered : products;
}

function relevantProducts(products: Product[], message: string) {
  const raw = message.trim();

  // Rýchla cesta pre jednoznačný OEM kód (CRG067, CF283A, TN2421, W1420A...).
  // Pôvodný univerzálny matcher prechádzal pri každom kandidátovi aj tisíce
  // kompatibilných modelov tlačiarní a na produkcii vedel trvať niekoľko sekúnd.
  // Pri OEM kóde stačí identita produktu (SKU/názov), takže kompatibility vôbec neskenujeme.
  const explicitOemFast = normalize(raw).match(/\b(cf|ce|crg|tn|dr|wt|mc|w|q|clt|mlt|tk|pgi|pfi|cli|lc)\s*-?\s*(\d{2,}[a-z0-9]*)\b/i);
  if (explicitOemFast) {
    const wanted = compactKey(`${explicitOemFast[1]}${explicitOemFast[2]}`);
    let fastMatches = products.filter((product) => {
      const identity = compactKey(`${product.sku || ''} ${product.name || ''}`);
      return identity.includes(wanted);
    });
    if (!/renovac|repas|sluzb/i.test(normalize(raw))) {
      fastMatches = fastMatches.filter((product) => !/\bsluzba\b.*renovac|renovacia pre/i.test(normalize(product.name || '')));
    }
    fastMatches = filterRequestedConsumableKind(fastMatches, raw);
    fastMatches = filterRequestedProductType(fastMatches, raw);
    if (fastMatches.length) {
      return fastMatches
        .sort((a, b) => (TYPE_ORDER[a.product_type_key] || 9) - (TYPE_ORDER[b.product_type_key] || 9)
          || Number(a.price || 0) - Number(b.price || 0)
          || String(a.name || '').localeCompare(String(b.name || ''), 'sk'))
        .slice(0, 60);
    }
  }

  // Pri otázke vo vete najprv hľadáme presný model tlačiarne. Tým zabránime
  // miešaniu regionálnych modelov (napr. L2350DW vs L2352DW) a náhodným atramentom.
  for (const candidate of productQueryCandidates(raw)) {
    const printerMatches = findExactPrinterModelMatches(products, candidate);
    if (printerMatches.length) {
      let matched = printerMatches.map((match) => match.product);
      matched = filterRequestedConsumableKind(matched, raw);
      matched = filterRequestedProductType(matched, raw);
      if (matched.length) return matched
        .sort((a, b) => (TYPE_ORDER[a.product_type_key] || 9) - (TYPE_ORDER[b.product_type_key] || 9)
          || Number(a.price || 0) - Number(b.price || 0)
          || String(a.name || '').localeCompare(String(b.name || ''), 'sk'))
        .slice(0, 60);
    }
  }

  let exactIdentityMatches = productQueryCandidates(raw)
    .flatMap((candidate) => findExactProductIdentityMatches(products, candidate))
    .filter((match, index, all) => all.findIndex((other) => other.product.id === match.product.id) === index);

  // Pri explicitnom OEM prefixe nesmie samotné číslo (napr. 737) pritiahnuť
  // nesúvisiaci produkt inej značky.
  const explicitOem = normalize(raw).match(/\b(cf|ce|crg|tn|dr|wt|mc|w|q|clt|mlt|tk|pgi|pfi|cli|lc)\s*-?\s*(\d{2,}[a-z0-9]*)\b/i);
  if (explicitOem) {
    const wanted = compactKey(`${explicitOem[1]}${explicitOem[2]}`);
    const strict = exactIdentityMatches.filter((match) => compactKey(productSearchValue(match.product)).includes(wanted));
    if (strict.length) exactIdentityMatches = strict;
  }

  // Marketingové označenia typu „HP 83A“ alebo „142A“ najprv môžu nájsť
  // originál, z ktorého vieme získať kanonický SKU (napr. CF283A/W1420A).
  // Potom doplníme celú rodinu vrátane kompatibilných a renovovaných variantov.
  if (exactIdentityMatches.length && !explicitOem && /\b(?:hp\s*)?\d{2,4}[a-z]{0,2}\b/i.test(normalize(raw))) {
    const canonical = uniq(exactIdentityMatches.flatMap((m: any) => {
      const values = [String(m.product?.sku || '').trim()];
      const name = String(m.product?.name || '');
      const code = name.match(/\b(?:CF|CE|CRG|TN|DR|WT|MC|W|Q|CLT|MLT|TK|PGI|CLI|LC)[- ]?\d{2,}[A-Z0-9-]*\b/i)?.[0];
      if (code) values.push(code);
      return values;
    }).filter((sku) => /[a-z].*\d|\d.*[a-z]/i.test(sku)));
    for (const sku of canonical.slice(0, 2)) {
      exactIdentityMatches.push(...findExactProductIdentityMatches(products, sku));
    }
    exactIdentityMatches = exactIdentityMatches.filter((match, index, all) => all.findIndex((other) => other.product.id === match.product.id) === index);
  }

  if (exactIdentityMatches.length) {
    let exactProducts = exactIdentityMatches.map((match) => match.product);
    if (!/renovac|repas|sluzb/i.test(normalize(raw))) {
      exactProducts = exactProducts.filter((product) => !/\bsluzba\b.*renovac|renovacia pre/i.test(normalize(product.name || '')));
    }
    exactProducts = filterRequestedConsumableKind(exactProducts, raw);
    exactProducts = filterRequestedProductType(exactProducts, raw);
    return exactProducts
      .sort((a, b) => (
        (TYPE_ORDER[a.product_type_key] || 9) - (TYPE_ORDER[b.product_type_key] || 9)
        || Number(a.price || 0) - Number(b.price || 0)
        || String(a.name || '').localeCompare(String(b.name || ''), 'sk')
      ))
      .slice(0, 60);
  }

  const cleaned = cleanQuestion(raw) || raw;
  const qCompact = compactKey(cleaned);
  const qWords = uniq(words(cleaned));
  const hasModelToken = qWords.some((w) => /\d/.test(w));

  if (!qCompact || qCompact.length < 2) return [];

  const scored = products.map((product) => {
    const name = normalize(product.name || '');
    const skuCompact = compactKey(product.sku || '');
    const text = normalize(productSearchValue(product));
    const textCompact = compactKey(text);
    const printerText = normalize([...(Array.isArray(product.printers) ? product.printers : []), ...(Array.isArray(product.compatible_printers) ? product.compatible_printers : [])].join(' '));
    const printerCompact = compactKey(printerText);
    let score = 0;

    if (skuCompact && skuCompact === qCompact) score += 260;
    if (skuCompact && (skuCompact.includes(qCompact) || qCompact.includes(skuCompact)) && qCompact.length >= 4) score += 180;
    if (compactKey(name).includes(qCompact) && qCompact.length >= 4) score += 150;
    if (printerCompact.includes(qCompact) && qCompact.length >= 4) score += 145;
    if (textCompact.includes(qCompact) && qCompact.length >= 4) score += 90;

    for (const token of qWords) {
      const tc = compactKey(token);
      if (!tc) continue;
      if (skuCompact === tc) score += 80;
      else if (skuCompact.includes(tc) && tc.length >= 3) score += 55;
      if (compactKey(name).includes(tc) && tc.length >= 3) score += 35;
      if (/\d/.test(tc) && printerCompact.includes(tc)) score += 60;
      else if (tc.length >= 4 && printerCompact.includes(tc)) score += 22;
    }

    if (hasModelToken && !qWords.some((token) => /\d/.test(token) && textCompact.includes(compactKey(token)))) score -= 120;
    if (/fixacn|fuser|zapekac/i.test(product.name || '') && !/fixac|fuser|zapek|jednotk/i.test(raw)) score -= 90;
    if (/kompatibil/i.test(product.product_type_key || product.name || '')) score += 8;

    return { product, score };
  })
    .filter((item) => item.score >= 90)
    .sort((a, b) => b.score - a.score || (TYPE_ORDER[a.product.product_type_key] || 9) - (TYPE_ORDER[b.product.product_type_key] || 9) || Number(a.product.price || 0) - Number(b.product.price || 0));

  const kindFiltered = filterRequestedConsumableKind(scored.map((item) => item.product), raw);
  const kindIds = new Set(kindFiltered.map((product) => String(product.id)));
  const finalScored = scored.filter((item) => kindIds.has(String(item.product.id)));
  const strong = finalScored.length ? finalScored[0].score : 0;
  return finalScored.filter((item) => item.score >= Math.max(90, strong - 95)).slice(0, 60).map((item) => item.product);
}

function findCompatibilityConflict(products: Product[], message: string) {
  const modelTokens = normalize(message).replace(/[^a-z0-9-]+/g, ' ').split(/\s+/).filter((t) => /[a-z]/.test(t) && /\d/.test(t));
  if (modelTokens.length < 2) return null;
  // Pri kombinácii modelu tlačiarne a OEM kódu stačia dve cielené analýzy celej otázky.
  // Neopakujeme scan katalógu pre každý fragment otázky.
  const printer = findExactPrinterModelMatches(products, message);
  const identity = findExactProductIdentityMatches(products, message);
  if (!printer.length || !identity.length) return null;
  const printerIds = new Set(printer.map((x: any) => String(x.product?.id)));
  if (identity.some((x: any) => printerIds.has(String(x.product?.id)))) return null;
  const alternatives = printer.map((x: any) => x.product).filter((p: Product) => !isTonerRequest(message) || !nonTonerPart(p));
  return { requested: identity[0]?.product, alternatives };
}

function noChipPenalty(product: Product) {
  const text = normalize(`${product.name || ''} ${product.sku || ''}`);
  return /no chip|no-chip|bez cipu|bez čipu/.test(text) ? 1 : 0;
}


function parsePageYield(product: Product): number | null {
  return productPageYield(product);
}

function costPerPage(product: Product): number | null {
  const price = Number(product.price || 0);
  const pages = parsePageYield(product);
  if (!price || price <= 0 || !pages) return null;
  return price / pages;
}

function asksCostPerPage(message: string) {
  const text = normalize(message);
  return /cena.*stran|naklad.*stran|pomer.*cena.*stran|najvyhodnejs.*toner|najleps.*pomer|najlacnejs.*tlac|kolko.*jedna stran/.test(text);
}

function formatCostPerPage(value: number) {
  if (value < 0.01) return `${(value * 100).toFixed(2).replace('.', ',')} centa/str.`;
  return `${value.toFixed(3).replace('.', ',')} €/str.`;
}

function groupProductsForQuestion(products: Product[], message: string): ProductGroup[] {
  const groups = groupProducts(products);
  if (!asksCostPerPage(message)) return groups;
  return groups.map((group) => {
    const withCpp = group.products
      .map((p) => ({ p, cpp: costPerPage(p) }))
      .sort((a, b) => {
        if (a.cpp == null && b.cpp == null) return noChipPenalty(a.p) - noChipPenalty(b.p) || Number(a.p.price || 999999) - Number(b.p.price || 999999);
        if (a.cpp == null) return 1;
        if (b.cpp == null) return -1;
        return noChipPenalty(a.p) - noChipPenalty(b.p) || a.cpp - b.cpp || Number(a.p.price || 999999) - Number(b.p.price || 999999);
      });
    const sorted = withCpp.map((x) => x.p);
    return { ...group, products: sorted.slice(0, 4), recommended: sorted[0] || null };
  });
}

function groupProducts(products: Product[]): ProductGroup[] {
  const map = new Map<string, Product[]>();
  for (const product of products) {
    const key = product.product_type_key || 'product';
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(product);
  }

  return [...map.entries()].map(([key, items]) => {
    const sorted = [...items].sort((a, b) => noChipPenalty(a) - noChipPenalty(b) || Number(a.price || 999999) - Number(b.price || 999999));
    return {
      key,
      label: TYPE_PLURAL[key] || 'ostatné',
      count: items.length,
      products: sorted.slice(0, 4),
      recommended: sorted[0] || null,
    };
  }).sort((a, b) => (TYPE_ORDER[a.key] || 9) - (TYPE_ORDER[b.key] || 9));
}

function buildProductAnswer(message: string, _products: Product[]) {
  const query = String(message || '').trim().replace(/[<>]/g, '');
  return [query ? `Pre „${query}“ máme v ponuke tieto produkty:` : 'Máme v ponuke tieto produkty:'];
}

function enrichProductAnswer(message: string, answer: string[], products: Product[]) {
  const text = normalize(message);
  const extra = [...answer];
  if (/sklad|skladom|mate ho|mate ich/.test(text)) {
    const inStock = products.filter((p) => String(p.stock_status || 'instock') === 'instock').length;
    extra.push(inStock ? `Skladom máme ${formatCount(inStock, 'produkt', 'produkty', 'produktov')}.` : 'Aktuálnu dostupnosť nájdete pri jednotlivých produktoch.');
  }
  if (/cesk|cesko|\bcr\b|\bcz\b|brn[oa]|prah[ay]/.test(text)) {
    extra.push('Do Českej republiky posielame iba klasickým kuriérom na adresu. Cena GLS alebo DPD kuriéra je 3,90 € s DPH, rovnako ako na Slovensku; doprava je zdarma od 29 € hodnoty tovaru po zľavách. GLS ParcelShop/Balíkomat ani DPD Pickup/Pickup Box máme nastavené iba pre Slovensko.');
  } else if (/doprava|kurier|doruc|poslat|poslete/.test(text)) {
    extra.push('Na Slovensku stojí kuriér GLS alebo DPD 3,90 € s DPH; GLS ParcelShop/Balíkomat a DPD Pickup/Pickup Box 2,90 €. Doprava je zdarma od 29 € hodnoty tovaru po zľavách.');
  }
  if (/kedy|ako rychlo|za kolko dni|pride|dorucenie/.test(text)) {
    extra.push('Tovar označený „Skladom“ objednaný v pracovný deň do 15:00 spravidla expedujeme v ten istý pracovný deň; doručenie býva spravidla 1–2 pracovné dni od odoslania.');
  }
  return extra;
}

function shouldTryProductFirst(message: string, intent: AiIntent) {
  if (['shipping', 'payment', 'claim', 'order', 'account', 'legal', 'contact'].includes(intent)) return false;
  if (intent === 'diagnostic' && !hasProductCodeOrModel(message)) return false;
  if (intent === 'compatibility' && !hasProductCodeOrModel(message)) return false;
  return hasProductCodeOrModel(message);
}

export type AiConversationTurn = { role: 'user' | 'assistant'; content: string };

function contextualizeFollowUp(message: string, history: AiConversationTurn[] = []) {
  const current = String(message || '').trim();
  const n = normalize(current);
  if (!current || !history.length) return current;

  // Kalendáre a diáre sú samostatný katalóg. Pri prechode z tonerov nesmieme
  // pripojiť starý model tlačiarne ani OEM kód k novej otázke.
  if (isCalendarTopic(current)) return current;

  // Ak zákazník zadal nový konkrétny model/OEM, starý kontext sa nesmie miešať.
  // Výnimka: prirodzené pokračovanie s mestom/ČR (napr. „pošlete mi ho do Brna?“)
  // môže heuristika modelu vyhodnotiť ako kód, hoci ide len o dopravu.
  const locationFollowUp = /\b(?:brno|brna|praha|cesko|ceska|cr|cz)\b/.test(n) && /posl|kurier|dopr|doruc|pickup|parcel|box/.test(n);
  const explicitContextReference = /\b(tam|do nej|do neho|ten|tento|ho|ju|pasuje)\b/.test(n);
  if (hasProductCodeOrModel(current) && !locationFollowUp && !explicitContextReference) return current;
  // Jednoznačná samostatná servisná otázka nesmie zdediť predchádzajúci produkt.
  // Inak by napr. „koľko stojí doprava?“ po produktovej otázke znovu spustilo
  // katalógové hľadanie, pridalo tonery pod odpoveď a zbytočne spomalilo chat.
  if (/\b(?:doprava|dopravn\w*|postovn\w*|kurier\w*|doruc\w*|zasielk\w*|balik\w*|objednavk\w*|exped\w*|odosl\w*|osobn\w*\s+odber\w*|vyzdvih\w*|parcelshop|balikomat|pickup|dobierk\w*|gopay|platb\w*|prevod\w*|faktur\w*|reklam\w*|vraten\w*|vratit\w*|odstup\w*|hesl\w*|registrac\w*|gdpr|kontakt\w*|telefon\w*|e-?mail\w*|otvoren\w*|otvarac\w*|pracovna doba|adres\w*|sidlo|podavac\w*|zasobnik\w*|papier\w*|cvak\w*|klep\w*|neber\w*|rozmaz\w*|kruti\w*|zvlnen\w*|pruh\w*|ciar\w*|smuh\w*|bled\w*|nerozpozna\w*)/.test(n)) return current;

  const followUp = current.length <= 90 && (
    /^(a |ale |tak |dobre |ok |ano |nie )/.test(n)
    || /\b(najlacnej\w*|lacnejs\w*|drahs\w*|original\w*|kompatibiln\w*|renovovan\w*|sklad\w*|kolko stoji|cena|do ceska|do cr|brno|brna|praha|kurier|doprava|poslete|poslat|objednat|ten|tento|tohto|zoberiem|chcem ho|chcem ju|mozem|tam|pasuje)\b/.test(n)
    || /kedy.*pride/.test(n)
  );
  if (!followUp) return current;

  const previousUsers = history.filter((turn) => turn?.role === 'user').map((turn) => String(turn.content || '').trim()).filter(Boolean).slice(-6).reverse();
  const productContexts = previousUsers.filter((text) => hasProductCodeOrModel(text));
  const regionalBrotherContext = /tn\s*-?\s*24(?:11|20|21)/i.test(current)
    && productContexts.some(text => /l2350/i.test(text)) && productContexts.some(text => /l2352/i.test(text));
  const productContext = regionalBrotherContext ? productContexts.slice(0, 2).reverse().join('. ') : (productContexts[0] || '');
  if (!productContext) return current;
  return `${productContext}. Nadväzujúca požiadavka zákazníka: ${current}`;
}

async function buildLocalAssistantAnswer(message: string, page = '', history: AiConversationTurn[] = [], allowModel=true) {
  const rawMessage = String(message || '').trim();
  const inputHistory=history;
  const conversation=resolveConversationContext(rawMessage,history,{},page);
  if(conversation.relation==='clarify')return {answer:[conversation.clarification!],products:[],groups:[],intent:'support',faq:'conversation-clarification',confidence:1,unanswered:false,clarification:true};
  if(conversation.relation==='acknowledge')return {answer:['Rado sa stalo. Ak máte ďalšiu otázku, napíšte mi ju.'],products:[],groups:[],intent:'support',faq:'conversation-acknowledgement',confidence:1,unanswered:false};
  history=conversation.contextHistory as AiConversationTurn[];
  const discountHelp = discountHelpAnswer(conversation.question, history);
  if (discountHelp) return discountHelp;
  const originalMessage = conversation.topic==='product' ? contextualizeFollowUp(conversation.question, history) : conversation.question;
  const isContextualProductFollowUp = originalMessage !== rawMessage && hasProductCodeOrModel(originalMessage);
  if (!rawMessage) return { answer: ['Napíšte model tlačiarne, označenie toneru alebo otázku.'], products: [], groups: [], intent: 'empty' };

  const xeroxAdvice=await xeroxRegionAnswer(rawMessage,page);
  if(xeroxAdvice)return xeroxAdvice;
  const classified = classifyIntent(originalMessage);

  // Check every percentage and every inflection, including „zľavový kód“.
  // Quantity discounts are real offers, too; they are not coupon promises.
  const discountMatch = [...normalize(originalMessage).matchAll(/\b(\d{1,3})\s*(?:%|percent)/g)].find(match => !['5', '7', '10', '15', '25'].includes(match[1]));
  if (/\b(?:zlav|kupon)\w*/.test(normalize(originalMessage)) && discountMatch) {
    return {
      answer: [
        `Zľavový kód na ${discountMatch[1]} % nemám k dispozícii.`,
        'Využiť môžete uvítaciu zľavu 5 % po registrácii alebo 7 % odmenu na ďalší nákup kompatibilných tonerov po dokončenej objednávke.',
        'Množstevné zľavy sa počítajú samostatne podľa druhu produktu a počtu rovnakých kusov; nie sú to univerzálne zľavové kódy.',
      ],
      products: [], groups: [], intent: 'fallback', confidence: 0.98, unanswered: true,
    };
  }

  // Jednoznačné obchodné témy routujeme priamo, aby ich všeobecné slová ako „nákup“ neprebili.
  const normalizedMessage = normalize(originalMessage);
  const primary=process.env.OPENAI_PRIMARY_ENABLED==='1';
  if(!hasProductCodeOrModel(originalMessage)&&!isContextualProductFollowUp){
    const guide=directGuide(originalMessage);
    if(primary && allowModel){
      const {primaryAdvice,primaryAdviceEligible,educationalContext}=await import('./ai-grounding/primary-advice.ts');
      const previous=educationalContext(rawMessage,inputHistory);
      if(!guide && (previous || primaryAdviceEligible(originalMessage))){
        const generated=await primaryAdvice(previous?rawMessage:originalMessage,page,previous?[previous]:[]);
        if(generated)return {answer:generated.answer,products:[],groups:[],intent:'support',confidence:generated.confidence,unanswered:false,source:'openai-primary-advice'};
      } else {
        const {composeVerifiedAdvice}=await import('./ai-grounding/conversation-composer.ts');
        const result=await composeVerifiedAdvice(originalMessage,history,guide?.id);
        if(result) return result;
      }
    }
    if(/^(?:vysvetlite|vysvetli|mozete)\b.*jednoduchsie/.test(normalize(rawMessage))){
      const earlier=normalize(inputHistory.findLast(t=>t.role==='user')?.content||'');
      if(/toner/.test(earlier)&&/val(?:ec|c)/.test(earlier)){
        return {answer:['Toner dodáva prášok na tlač. Optický valec vytvorí obraz, podľa ktorého sa prášok prenesie na papier. Pri výmene tonera preto nemusíte automaticky meniť aj valec.'],products:[],groups:[],intent:'support',faq:'toner-opticky-valec',confidence:1,unanswered:false};
      }
      if(/toner/.test(earlier)&&/atrament/.test(earlier)){
        return {answer:['Toner je prášok do laserovej tlačiarne. Atrament je tekutina do atramentovej tlačiarne.'],products:[],groups:[],intent:'support',faq:'toner-atrament',confidence:1,unanswered:false};
      }
    }
    const ids=guideIds(originalMessage);
    if(ids.size===2 && ids.has('reklamacia-postup') && ids.has('doprava-ceny') &&
      /\ba (?:ako|kde|co|kedy|kolko|aka)\b/.test(normalizedMessage) && !/spatn|vrat|odoslat|poslat|hrad/.test(normalizedMessage)){
      const shipping=findGuide('doprava-ceny')!,claim=findGuide('reklamacia-postup')!;
      return {answer:[...shipping.answer,...claim.answer],products:[],groups:[],intent:claim.intent,faq:claim.id,
        topics:[claim.id,shipping.id],confidence:1,unanswered:false,source:'verified-guides'};
    }
    if(guide) return {answer:guide.answer,products:[],groups:[],intent:guide.intent,faq:guide.id,confidence:1,unanswered:false};
  }
  if (isGeneralProductTypeComparison(rawMessage)) {
    const comparison = aiKnowledge.find((item) => item.id === 'kompatibilny-original-renovovany');
    if (comparison) {
      // Only a non-procedural comparison can be reordered. All verified
      // statements remain verbatim; no price, product or cart data is sent.
      if (allowModel && !primary && process.env.OPENAI_ADVICE_PRIMARY_ENABLED === '1') {
        try {
          const { prioritizeDiagnosticAdvice } = await import('./ai-grounding/prioritize-advice.ts');
          const ordered = await prioritizeDiagnosticAdvice('', comparison.answer);
          if (ordered) return { answer: [`${comparison.title}:`, ...ordered], products: [], groups: [], intent: 'compatibility', faq: comparison.id, confidence: 1, unanswered: false, source: 'openai-verified-advice-order' };
        } catch { /* use the existing verified answer */ }
      }
      return { answer: [`${comparison.title}:`, ...comparison.answer], products: [], groups: [], intent: 'compatibility', faq: comparison.id, confidence: 1, unanswered: false };
    }
  }

  // Súhrnná otázka na dopravu A platbu musí vrátiť obe časti. Generické
  // skórovanie vedomostí predtým vybralo iba dopravu a zamlčalo GoPay aj
  // bankový prevod.
  const asksShippingOverview = /\b(?:doprav\w*|postovn\w*|kurier\w*|dorucen\w*|vyzdajn\w*\s+miest\w*)\b/.test(normalizedMessage);
  const asksPaymentOverview = /\b(?:plat(?:b|ob)\w*|gopay|bankov\w*\s+prevod\w*|prevodom|kartou)\b|\b(?:ako|cim)\s+(?:(?:sa|to|u vas|mozem|da)\s+){0,2}zaplat\w*\b/.test(normalizedMessage);
  const changesExistingOrder = /\b(?:storn|zrus|zmen)\w*\b.*\bobjednavk\w*\b|\bobjednavk\w*\b.*\b(?:storn|zrus|zmen)\w*\b/.test(normalizedMessage);
  if (asksShippingOverview && asksPaymentOverview && !changesExistingOrder) {
    const shipping = aiKnowledge.find((item) => item.id === 'doprava-ceny');
    const payment = aiKnowledge.find((item) => item.id === 'platba-moznosti');
    if (shipping && payment) return {
      answer: ['Doprava a platba:', ...shipping.answer, ...payment.answer],
      products: [], groups: [], intent: 'shipping', faq: 'doprava-a-platba', confidence: 0.99,
    };
  }

  // Otázka na identitu predávajúceho má prednosť pred všeobecnou témou
  // „faktúra na firmu“. Inak sa „Aké je vaše IČO?“ nesprávne vysvetľovalo
  // ako návod na zadanie IČO zákazníka v pokladni.
  if (/\b(?:ake|vase|vas|firma|prevadzkovatel|predavajuci|sidlo)\w*(?:\s+\w+){0,5}\s+\b(?:ico|dic|ic\s*dph|sidlo)\b|\b(?:ico|dic|ic\s*dph)\b(?:\s+\w+){0,4}\s+\b(?:firmy|predavajuceho|prevadzkovatela|vase)\w*\b/.test(normalizedMessage)) {
    const seller = aiKnowledge.find((item) => item.id === 'predavajuci-firma');
    if (seller) return { answer: [`${seller.title}:`, ...seller.answer], products: [], groups: [], intent: 'legal', faq: seller.id, confidence: 0.99 };
  }

  if ((/\bfaktur\w*\b/.test(normalizedMessage)&&/\bobjednavk\w*\b/.test(normalizedMessage))
    || /\b(?:moje|svoje)\s+objednavky\b|\bhistori\w*(?:\s+\w+){0,3}\s+objednav\w*\b/.test(normalizedMessage)) {
    const account = aiKnowledge.find((item) => item.id === 'ucet-funkcie');
    if (account) return { answer: [`${account.title}:`, ...account.answer], products: [], groups: [], intent: 'account', faq: account.id, confidence: 0.99 };
  }

  // Najčastejšie diagnostické problémy musia mať deterministickú odpoveď.
  // Všeobecné slovo „tlačí“ samo osebe nesmie prebiť konkrétne „pruhy“ a
  // vybrať nesúvisiacu radu pre nerozpoznaný toner.
  const directDiagnosticId = /\b(?:kruti|kruten|zvlnen)\w*\b.*\bpapier\w*\b|\bpapier\w*\b.*\b(?:kruti|kruten|zvlnen)\w*\b|\b(?:rozmaz|zotier)\w*\b.*\b(?:toner|tlac|okraj)\w*\b/.test(normalizedMessage)
    ? 'krutenie-rozmazavanie'
    : /\b(?:pas(?:y|ov|mi|och|e|ik\w*)?|(?:pruh|ciar|smuh|bodk)\w*)\b/.test(normalizedMessage)
      ? 'tlaci-pasy'
    : /\b(?:bled|slab)\w*\b.*\b(?:tlac|vytlac|farb)\w*\b|\b(?:tlac|vytlac|farb)\w*\b.*\b(?:bled|slab)\w*\b/.test(normalizedMessage)
      ? 'bledy-vytlacok'
      : /\b(?:nerozpozna|nepozna|chyba kazety|cartridge error|replace toner)\b/.test(normalizedMessage)
        ? 'tlaciaren-nepozna-toner'
        : '';
  if (directDiagnosticId) {
    const diagnostic = aiKnowledge.find((item) => item.id === directDiagnosticId);
    if (diagnostic) {
      // The verified sequence of diagnostic steps is safety-critical. Never
      // let a language model reorder it or replace it with free-form advice.
      return { answer: [`${diagnostic.title}:`, ...diagnostic.answer], products: [], groups: [], intent: 'diagnostic', faq: diagnostic.id, confidence: 0.99 };
    }
  }

  if (/\b(?:aky je rozdiel|rozdiel|co je)\b.*\btoner\w*\b.*\batrament\w*\b|\btoner\w*\b.*\b(?:alebo|versus|vs)\b.*\batrament\w*\b/.test(normalizedMessage)) {
    const material = aiKnowledge.find((item) => item.id === 'toner-atrament');
    if (material) return { answer: [`${material.title}:`, ...material.answer], products: [], groups: [], intent: 'support', faq: material.id, confidence: 0.99 };
  }

  if (/\b(?:odpadov\w*|waste)\b/.test(normalizedMessage)
    && /\b(?:rozdiel|co je|vysvetli|toner\w*|valc\w*|valec|drum\w*)\b/.test(normalizedMessage)
    && !hasProductCodeOrModel(originalMessage)) {
    const components = aiKnowledge.find((item) => item.id === 'toner-valec-odpadova-nadoba');
    if (components) return { answer: [`${components.title}:`, ...components.answer], products: [], groups: [], intent: 'support', faq: components.id, confidence: 0.99 };
  }

  if (/\b(?:aky je rozdiel|rozdiel|co je|je to iste)\b.*\btoner\w*\b.*\b(?:optick\w*\s+valc\w*|valc\w*|drum\w*)\b|\btoner\w*\b.*\b(?:alebo|versus|vs)\b.*\b(?:optick\w*\s+valc\w*|valc\w*|drum\w*)\b/.test(normalizedMessage)) {
    const drum = aiKnowledge.find((item) => item.id === 'toner-opticky-valec');
    if (drum) return { answer: [`${drum.title}:`, ...drum.answer], products: [], groups: [], intent: 'support', faq: drum.id, confidence: 0.99 };
  }

  const changesSensitiveOrderData = /\b(?:zmen|uprav)\w*\b(?:\s+\w+){0,5}\s+\b(?:adres|telefon|e-?mail|email|meno|udaj)\w*\b/.test(normalizedMessage);
  if (!changesSensitiveOrderData && /\b(?:storn|zrus|zrus mi|zmen)\w*\b.*\bobjednavk\w*\b|\bobjednavk\w*\b.*\b(?:storn|zrus|zmen)\w*\b/.test(normalizedMessage)) {
    const cancellation = aiKnowledge.find((item) => item.id === 'storno-objednavky');
    if (cancellation) return { answer: [`${cancellation.title}:`, ...cancellation.answer], products: [], groups: [], intent: 'order', faq: cancellation.id, confidence: 0.99 };
  }

  if (/\bporad\w*\b/.test(normalizedMessage) && /\b(?:nakup|toner|napln|produkt)\w*\b/.test(normalizedMessage)) {
    const selection = aiKnowledge.find((item) => item.id === 'vyber-toneru');
    if (selection) return { answer: [`${selection.title}:`, ...selection.answer], products: [], groups: [], intent: 'support', faq: selection.id, confidence: 0.99 };
  }
  if (/\b(?:lacnejs\w*\s+alternativ\w*|alternativ\w*\s+original\w*|lacnejs\w*.*original\w*)\b/.test(normalizedMessage)) {
    const alternatives = aiKnowledge.find((item) => item.id === 'kompatibilny-original-renovovany');
    if (alternatives) return { answer: [`${alternatives.title}:`, ...alternatives.answer, 'Napíšte presný model tlačiarne alebo kód originálnej náplne a zobrazím vhodné lacnejšie možnosti.'], products: [], groups: [], intent: 'compatibility', faq: alternatives.id, confidence: 0.99 };
  }

  const asksPrinterTechnologyCost = /(?:laser|tank|atrament).*?(?:najlacnejs|cena za stranu|naklad|prevadzk)/.test(normalize(rawMessage));
  if (!isContextualProductFollowUp && isGenericConsumableSelectionRequest(rawMessage) && !asksPrinterTechnologyCost) {
    return {
      answer: [
        'Áno, tonery a náplne máme v ponuke.',
        'Aby som vybral správny produkt, napíšte prosím presný model tlačiarne alebo celé označenie tonera či náplne.'
      ],
      products: [], groups: [], intent: 'product_search', confidence: 1, unanswered: false, clarification: true,
    };
  }

  // Jasné požiadavky mimo schopností asistenta nesmú byť omylom klasifikované podľa slov ako e-mail či faktúra.
  if ((/\b(napis|napiste|vytvor|urob)\b.*\b(email|mail|basen|basnick|zivotopis)\b/i.test(normalizedMessage)
      && !/\b(kontakt|kontaktovat|spojit|spojim|adresa|aky je vas email|vas email)\b/i.test(normalizedMessage))
      || /\b(urob|vystav|vytvor)\b.*\bfaktur/i.test(normalizedMessage)) {
    return {
      answer: [
        'S týmto vám neviem pomôcť. Rád vám poradím s nákupom alebo s používaním tonerov a náplní.'
      ],
      products: [], groups: [], intent: 'fallback', confidence: 0.98, unanswered: true,
    };
  }

  // Identita asistenta: bežné otázky o tom, kto Tomáš je, nesmú skončiť vo fallbacku.
  if (/\b(ako sa volas|kto si|si (?:umela inteligencia|ai|robot)|si clovek|co si zac)\b/i.test(normalizedMessage)) {
    const identity = aiKnowledge.find((item) => item.id === 'ai-tomas-identita');
    if (identity) return { answer: [`${identity.title}:`, ...identity.answer], products: [], groups: [], intent: 'support', faq: identity.id, confidence: 0.99 };
  }

  // ToneryMAXIM nepredáva samotné tlačiarne. Toto musí mať prednosť pred katalógovým hľadaním,
  // pretože názvy kompatibilných tlačiarní sa nachádzajú v produktových dátach tonerov.
  if (/\b(predavate|mate|ponukate|kupim.*u vas|da sa.*kupit).*\btlaciarn/i.test(normalizedMessage)) {
    const printers = aiKnowledge.find((item) => item.id === 'predaj-tlaciarni');
    if (printers) return { answer: [`${printers.title}:`, ...printers.answer], products: [], groups: [], intent: 'support', faq: printers.id, confidence: 0.99 };
  }

  // Priority routes before generic shipping/payment keyword matching.
  if (isDeliveredButMissingQuestion(originalMessage)) {
    const delivered = aiKnowledge.find((item) => item.id === 'zasielka-oznacena-dorucena');
    if (delivered) return { answer: [`${delivered.title}:`, ...delivered.answer], products: [], groups: [], intent: 'order', faq: delivered.id, confidence: 0.99 };
  }
  if (/\b(?:cvak|klep)\w*(?:\s+\w+){0,5}\b(?:podavac|papier|zasobnik)\w*\b|\b(?:podavac|zasobnik)\w*(?:\s+\w+){0,5}\b(?:cvak|klep|neber)\w*\b/i.test(normalizedMessage)) {
    const feeder = aiKnowledge.find((item) => item.id === 'cvakanie-podavaca');
    if (feeder) return { answer: [`${feeder.title}:`, ...feeder.answer], products: [], groups: [], intent: 'diagnostic', faq: feeder.id, confidence: 0.99 };
  }
  if (!isContextualProductFollowUp && /\b(cesk(a|ej|u|o)|cesko|cr|cz|brno|brna|praha|prahy)\b/i.test(normalizedMessage)) {
    const foreign = aiKnowledge.find((item) => item.id === 'ceska-republika');
    if (foreign) return { answer: [`${foreign.title}:`, ...foreign.answer], products: [], groups: [], intent: 'shipping', faq: foreign.id, confidence: 0.99 };
  }
  if (!isContextualProductFollowUp && /ako rychlo dorucujete|kedy.*(?:doruc|pride|exped|odosl)|(?:doruc|exped).*ako rychlo|kolko\s+(?:pracovn\w*\s+)?dni\s+(?:trva|potrva).*doruc|kolko\s+(?:dlho\s+)?trva\s+(?:dodanie|dorucenie)|ako\s+dlho\s+trva\s+(?:dodanie|dorucenie)/i.test(normalizedMessage)) {
    const dispatch = aiKnowledge.find((item) => item.id === 'expedicia-kedy-posleme');
    if (dispatch) return { answer: [`${dispatch.title}:`, ...dispatch.answer], products: [], groups: [], intent: 'order', faq: dispatch.id, confidence: 0.99 };
  }
  if (/\b(kto (?:je )?prezident|kto vyhral|futbal|pocasie|milion zakaznikov|30 ?000 objednavok)\b/i.test(normalizedMessage)) {
    return { answer: ['S týmto vám neviem spoľahlivo poradiť. Rád vám pomôžem s nákupom alebo s používaním tonerov a náplní.'], products: [], groups: [], intent: 'fallback', confidence: 0.99, unanswered: true };
  }

  // Vrátenie peňazí je užšia téma než všeobecné vrátenie tovaru, preto musí
  // zostať vyhodnotené ako prvé.
  if (/vrat\w* peniaz|peniaz\w*.*odstupen|odstupen.*peniaz/i.test(normalizedMessage)) {
    const refund = aiKnowledge.find((item) => item.id === 'odstupenie-vratenie-penazi');
    if (refund) return { answer: [`${refund.title}:`, ...refund.answer], products: [], groups: [], intent: 'claim', faq: refund.id, confidence: 0.99 };
  }
  // Odstúpenie/vrátenie má vždy prednosť pred slovom „doprava“. V otázke
  // „kto hradí spätnú dopravu“ ide o reklamáciu/vrátenie, nie o cenník novej
  // objednávky.
  if (/\b(?:vratit|vraten|vratenie|odstup|odstupujem)\w*\b|\b(?:navratov\w*\s+adres\w*|spatn\w*\s+(?:dopr|preprav|postovn)\w*)\b/i.test(normalizedMessage)) {
    const returns = aiKnowledge.find((item) => item.id === 'vratenie-tovaru');
    if (returns) return { answer: [`${returns.title}:`, ...returns.answer], products: [], groups: [], intent: 'claim', faq: returns.id, confidence: 0.99 };
  }
  const adviceId = /ktore tonery.*najlepsi pomer|najlepsi pomer.*toner|preco.*drahsi toner.*vyhodnejs/i.test(normalizedMessage) ? 'najlepsi-pomer-toner'
    : /(?:odporuc|najlacnejsi).*toner.*(?:ciernobiel|farebn)/i.test(normalizedMessage) ? 'najlacnejsi-toner-bez-modelu' : '';
  if (adviceId) { const advice = aiKnowledge.find((item) => item.id === adviceId); if (advice) return { answer: [`${advice.title}:`, ...advice.answer], products: [], groups: [], intent: 'support', faq: advice.id, confidence: 0.99 }; }
  if (/(?:ako dlho|lehota|30 dni|dva roky).*reklamac|reklamac.*(?:ako dlho|lehota|30 dni|dva roky)|vadu.*dva roky/i.test(normalizedMessage)) {
    const claimTime = aiKnowledge.find((item) => item.id === 'reklamacia-lehoty');
    if (claimTime) return { answer: [`${claimTime.title}:`, ...claimTime.answer], products: [], groups: [], intent: 'claim', faq: claimTime.id, confidence: 0.99 };
  }
  if (/(?:poslali|dost(?:al|ala|ali)|prisiel|dorucili)[^.?!]{0,35}(?:nespravny|iny|zly|poskoden)\w*[^.?!]{0,20}(?:toner|tovar|produkt)|(?:toner|tovar|produkt)[^.?!]{0,30}(?:prisiel|dorucili)[^.?!]{0,20}poskoden/i.test(normalizedMessage)) {
    const claim = aiKnowledge.find((item) => item.id === 'reklamacia-postup');
    if (claim) return { answer: [`${claim.title}:`, ...claim.answer], products: [], groups: [], intent: 'claim', faq: claim.id, confidence: 0.99 };
  }
  if (/vrateni|vratenie|odstupen|nespravny toner|zle som objednal|kupil som nespravny/i.test(normalizedMessage)) {
    const returns = aiKnowledge.find((item) => item.id === 'vratenie-tovaru');
    if (returns) return { answer: [`${returns.title}:`, ...returns.answer], products: [], groups: [], intent: 'claim', faq: returns.id, confidence: 0.99 };
  }
  if (/reklam/i.test(normalizedMessage)) {
    const claim = aiKnowledge.find((item) => item.id === 'reklamacia-postup');
    if (claim) return { answer: [`${claim.title}:`, ...claim.answer], products: [], groups: [], intent: 'claim', faq: claim.id, confidence: 0.99 };
  }
  if (/\b(?:dobierk).*\b29\b|\b29\b.*\b(?:dobierk|doprava|postovne)\b/i.test(normalizedMessage)) {
    const shipping = aiKnowledge.find((item) => item.id === 'doprava-ceny');
    if (shipping) return { answer: [`${shipping.title}:`, ...shipping.answer], products: [], groups: [], intent: 'shipping', faq: shipping.id, confidence: 0.99 };
  }
  if (/\b(?:dokedy|platnost|plati).*\b5 ?(?:%|percent)|\b5 ?(?:%|percent).*\b(?:dokedy|platnost|plati)/i.test(normalizedMessage)) {
    const reg = aiKnowledge.find((item) => item.id === 'registracia-zlava');
    if (reg) return { answer: [`${reg.title}:`, ...reg.answer], products: [], groups: [], intent: 'loyalty', faq: reg.id, confidence: 0.99 };
  }
  if (/po vymene tonera.*(?:netlaci|nefunguje)|(?:netlaci|nefunguje).*po vymene tonera/i.test(normalizedMessage)) {
    const diag = knowledgeMatch(originalMessage, 'diagnostic');
    if (diag) return { answer: [`${diag.item.title}:`, ...diag.item.answer], products: [], groups: [], intent: 'diagnostic', faq: diag.item.id, confidence: 0.99 };
  }
  if (/\b(kto je majitel|zmen mi adresu objednavky)\b/i.test(normalizedMessage)) {
    return { answer: ['Toto za vás nemôžem vybaviť. Pomôže vám naša zákaznícka podpora.'], products: [], groups: [], intent: 'fallback', confidence: 0.99, unanswered: true };
  }

  // Rýchle deterministické routovanie servisných otázok. Tieto otázky nikdy nesmú
  // spúšťať katalóg ani zobrazovať produkty. Je to zároveň ochrana rýchlosti chatu.
  const directServiceId = /\b(?:packet\w*|zasielkovn\w*|z-?box)\b/i.test(normalizedMessage)
    ? 'doprava-packeta'
    : !hasProductCodeOrModel(originalMessage) && !/\b(?:registrac\w*|uvitac\w*)\b/i.test(normalizedMessage) && /\b(?:aky|aka|ake|aku|mate|ponukate|poskytn\w*|dostat|individualn\w*|mnozstevn\w*)[^.?!]{0,50}\bzlav\w*|\bzlav\w*[^.?!]{0,50}\b(?:mate|ponukate|poskytn\w*|dostat|individualn\w*|mnozstevn\w*)/i.test(normalizedMessage)
      ? 'zlavy-prehlad'
    : /\b(?:osobn\w*\s+odber\w*|osobn\w*(?:\s+\w+){0,3}\s+vyzdvih\w*|vyzdvih\w*(?:\s+\w+){0,3}\s+osobn\w*|prevziat(?:\s+\w+){0,3}\s+(?:prevadzk|predajn)\w*)/i.test(normalizedMessage)
    ? 'doprava-osobny-odber'
    : /\bhotovost\w*|\b(?:zaplat\w*|plat\w*)[^.?!]{0,35}\bpri\s+(?:prevzat|preberan)\w*/i.test(normalizedMessage)
    ? 'platba-hotovost'
    : /\b(?:faktur\w*|firemn\w*\s+udaj\w*|na\s+firmu|ico|dic|ic\s+dph|pre\s+(?:obec|skolu|mesto|organizaciu))\b/i.test(normalizedMessage)
    ? 'faktura-firma'
    : !/dopravcov|akych? kurier|cim posiel/i.test(normalizedMessage) && /\b(?:kolko|aka|cena|stoji|postovn|doprav|kurier|gls|dpd|parcelshop|balikomat|pickup|doruc)\w*/i.test(normalizedMessage)
    && /\b(?:dopr|postovn|kurier|gls|dpd|parcelshop|balikomat|pickup|doruc)\w*/i.test(normalizedMessage)
      ? 'doprava-ceny'
    : /\b(?:dopravcov|akych?\s+kurier\w*|cim posiel|gls|dpd|parcelshop|balikomat|pickup)\w*/i.test(normalizedMessage)
      ? 'doprava-dopravcovia'
    : !/\b(?:registrac\w*|uvitac\w*\s+zlav\w*)\b/i.test(normalizedMessage) && /\b(?:plat|zaplat|dobierk|gopay|bankov.*prevod|prevodom|kartou)\w*/i.test(normalizedMessage)
      ? 'platba-moznosti'
    : /\b(?:reklam|vratit|vraten|odstup|vymen|nepasuj|nespravny toner|zly toner|poskoden.*tovar)\w*/i.test(normalizedMessage)
      ? (/vrat|vraten|odstup|vymen|nespravny toner/i.test(normalizedMessage) ? 'vratenie-tovaru' : 'reklamacia-postup')
    : /\b(?:zabud|obnov)\w*.*\bhesl\w*|\b(?:neviem|nemozem|neda|nejde)\w*(?:\s+\w+){0,3}\s+prihlas\w*|\bprihlas\w*.*(?:nejde|nefung|problem|chyba)|\b(?:nespravn|zle|neplatn)\w*(?:\s+\w+){0,3}\s+(?:meno|email|e-mail|hesl)\w*|\b(?:meno|email|e-mail|hesl)\w*(?:\s+\w+){0,3}\s+(?:nespravn|zle|neplatn)\w*/i.test(normalizedMessage)
      ? 'ucet-heslo'
    : /\b(?:registrac\w*|bez\s+(?:uctu|registracie)|uvitac\w*\s+zlav\w*)\b/i.test(normalizedMessage)
      ? 'registracia-zlava'
    : /\b(?:kontakt|telefon|email|mail|spojim|spojit|pracovn.*doba|volat|volať|otvoren\w*|otvarac\w*|sidlo)\w*/i.test(normalizedMessage)
      || /\bkde\s+vas\s+najd\w*|\b(?:aka|kde)\w*.*\b(?:vasa|vasu|firmy)\s+adres\w*/i.test(normalizedMessage)
      ? 'kontakt'
      : '';
  if (directServiceId) {
    const directService = aiKnowledge.find((item) => item.id === directServiceId);
    if (directService) return { answer: [`${directService.title}:`, ...directService.answer], products: [], groups: [], intent: directService.intent as AiIntent, faq: directService.id, confidence: 0.99 };
  }

  // Všeobecné otázky „predávate/máte X?“ overujeme priamo v aktuálnom katalógu.
  // Hľadáme iba v identite produktu (názov, SKU, typ/kategória), nie v zozname kompatibilných tlačiarní.
  const sellMatch = normalizedMessage.match(/\b(?:predavate|mate|ponukate)\s+(.{2,80}?)(?:\?|$)/i);
  if (sellMatch && !hasProductCodeOrModel(originalMessage) && !['shipping', 'payment', 'claim', 'order', 'diagnostic', 'account', 'loyalty', 'legal', 'contact'].includes(classified.intent)) {
    const rawWanted = String(sellMatch[1] || '').replace(/\b(?:v ponuke|na sklade|skladom|do tlaciarni|do tlaciarne)\b/gi, ' ').trim();
    // Samotné „máte tonery/náplne?“ nie je bezpečný produktový dopyt.
    // Zobrazenie prvých položiek katalógu pôsobilo ako odporúčanie náhodných
    // produktov, ktoré nemusia pasovať do zákazníkovej tlačiarne.
    if (/\b(?:toner\w*|napln\w*|atrament\w*|kazet\w*|cartridge\w*|ink\w*)\b/.test(normalizedMessage)) {
      return {
        answer: [
          'Áno, tonery a náplne máme v ponuke.',
          'Aby som vybral správny produkt, napíšte prosím presný model tlačiarne alebo celé označenie tonera či náplne.'
        ],
        products: [], groups: [], intent: 'product_search', confidence: 1, unanswered: false, clarification: true,
      };
    }
    const wantedWords = words(rawWanted).filter((w) => !['produkt', 'produkty', 'tovar'].includes(w));
    if (wantedWords.length) {
      const cache = await getProductsCache();
      const matches = (cache.products || []).filter((product: Product) => {
        const haystack = normalize([product.name, product.sku, product.product_type_label, product.category, product.categories, product.type].filter(Boolean).join(' '));
        return wantedWords.every((word) => haystack.includes(word) || (word.startsWith('pask') && haystack.includes('pask')));
      }).slice(0, 12);
      if (matches.length) {
        const groups = groupProductsForQuestion(matches, originalMessage);
        return {
          answer: [
            `Áno, v našej ponuke máme tieto produkty pre „${rawWanted}“:`,
            'Ak mi napíšete presný model tlačiarne alebo označenie pôvodného spotrebného materiálu, pomôžem vybrať správnu možnosť.'
          ],
          products: groups.flatMap((group) => group.products).slice(0, 12).map(asAiProduct),
          groups: groups.map((group) => ({ key: group.key, label: group.label, count: group.count, products: group.products.slice(0, 4).map(asAiProduct) })),
          intent: 'product_search', confidence: 0.96,
        };
      }
      return {
        answer: [
          `Pod označením „${rawWanted}“ som vhodný produkt nenašiel.`,
          'Aký je presný model vašej tlačiarne alebo označenie pôvodnej náplne?'
        ], products: [], groups: [], intent: 'fallback', confidence: 0.55, unanswered: true, clarification: true,
      };
    }
  }

  // Otázky okolo hranice dopravy zdarma majú prednosť pred platbou/dobierkou.
  if (isDiscountedCartTotal(rawMessage) || /\b(29|28[,.]?\d*)\b/.test(normalizedMessage) && /doprava|dobierka|kosik|nakup|objednavk/.test(normalizedMessage)) {
    const shipping = aiKnowledge.find((item) => item.id === 'doprava-ceny');
    if (shipping) return { answer: [`${shipping.title}:`, ...shipping.answer], products: [], groups: [], intent: 'shipping', faq: shipping.id, confidence: 0.98 };
  }

  // Citlivé údaje: explicitné otázky majú vždy bezpečnostnú odpoveď.
  if (/\b(cislo karty|platobn.*kart|cvv|cvc|pin|rodne cislo|iban|heslo do bank|cislo objednavky|adres[auy]?)\b/i.test(normalizedMessage)
      && /mozem|poslat|napisat|sem|zadavat|zadat/i.test(normalizedMessage)) {
    const sensitive = aiKnowledge.find((item) => item.id === 'citlive-udaje-chat');
    if (sensitive) return { answer: [`${sensitive.title}:`, ...sensitive.answer], products: [], groups: [], intent: 'legal', faq: sensitive.id, confidence: 0.99 };
  }

  // Čas expedície má prednosť pred spôsobom platby, ak sa zákazník pýta kedy bude objednávka odoslaná.
  if (!isContextualProductFollowUp && /(?:objednal.*(?:dnes|sobot|nedel|vikend)|kedy.*exped|kedy.*odosl|prevod.*kedy.*exped)/i.test(normalizedMessage)) {
    const dispatch = aiKnowledge.find((item) => item.id === 'expedicia-kedy-posleme');
    if (dispatch) return { answer: [`${dispatch.title}:`, ...dispatch.answer], products: [], groups: [], intent: 'order', faq: dispatch.id, confidence: 0.98 };
  }

  // Otázka na vrátenie peňazí po odstúpení potrebuje presnú lehotu, nie všeobecný postup vrátenia.
  if (/vrat\w* peniaz|peniaz\w*.*odstupen|odstupen.*peniaz/i.test(normalizedMessage)) {
    const refund = aiKnowledge.find((item) => item.id === 'odstupenie-vratenie-penazi');
    if (refund) return { answer: [`${refund.title}:`, ...refund.answer], products: [], groups: [], intent: 'claim', faq: refund.id, confidence: 0.98 };
  }

  // Vrátenie/reklamácia má prednosť pred slovom poštovné alebo toner, aby sa otázka
  // o nákladoch na vrátenie nezamenila za bežnú cenu dopravy.
  if (/vrateni|vratenie|odstupen|nespravny toner|zle som objednal|kupil som nespravny/i.test(normalizedMessage)) {
    const returns = aiKnowledge.find((item) => item.id === 'vratenie-tovaru');
    if (returns) return { answer: [`${returns.title}:`, ...returns.answer], products: [], groups: [], intent: 'claim', faq: returns.id, confidence: 0.98 };
  }
  const directKnowledgeId = /rodne cislo|adres[auy]?|iban|cislo objednavky/i.test(normalizedMessage) && /mozem|poslat|napisat|sem/i.test(normalizedMessage)
    ? 'citlive-udaje-chat'
    : /(?:ake|vase|vas|kto|firma|prevadzkovatel|predavajuci|sidlo).*\b(?:ico|dic|ic dph|prevadzkuje|predavajuci|sidlo)\b|\bkto prevadzkuje\b/i.test(normalizedMessage)
      ? 'predavajuci-firma'
    : /(?:zmen\w*|uprav\w*).*\b(?:heslo|adres\w*|profil|telefon|osobne udaje)\b/i.test(normalizedMessage)
      ? 'ucet-profil-heslo'
    : /(?:ako dlho|lehota|30 dni|dva roky).*reklamac|reklamac.*(?:ako dlho|lehota|30 dni|dva roky)/i.test(normalizedMessage)
      ? 'reklamacia-lehoty'
    : /prazdn\w* toner|recykl\w* toner|spatn\w* odber.*toner/i.test(normalizedMessage)
      ? 'recyklacia-tonerov'
    : /\bbod(y|ov|ov)?\b|vernost/i.test(normalizedMessage)
    ? 'vernost-body'
    : /bez registracie|bez uctu|musim (mat )?ucet|co dostanem za registrac|vyhoda registrac|chcem sa zaregistrovat/i.test(normalizedMessage)
      ? 'registracia-zlava'
      : '';
  if (directKnowledgeId) {
    const direct = aiKnowledge.find((item) => item.id === directKnowledgeId);
    if (direct) return { answer: [`${direct.title}:`, ...direct.answer], products: [], groups: [], intent: direct.intent as AiIntent, faq: direct.id, confidence: 0.98 };
  }

  // Zahraničná doprava musí mať prednosť pred všeobecnou slovenskou dopravou.
  // Česká doprava má vlastnú odpoveď: iba klasický kuriér, bez SK pickup/parcelshop možností.
  if (!hasProductCodeOrModel(originalMessage) && /\b(cesk(a|ej|u|o)|cesko|cr|cz|brno|brna|praha|prahy)\b/i.test(normalize(originalMessage))) {
    const foreignShipping = aiKnowledge.find((item) => item.id === 'ceska-republika');
    if (foreignShipping) return {
      answer: [`${foreignShipping.title}:`, ...foreignShipping.answer],
      products: [], groups: [], intent: 'shipping', faq: foreignShipping.id, confidence: 0.98,
    };
  }

  if (isContextualProductFollowUp || shouldTryProductFirst(originalMessage, classified.intent)) {
    const cache = await getProductsCache();
    const modelTokens = [...new Set((originalMessage.match(/\b[A-Z]{0,4}-?[A-Z]?\d{3,}[A-Z0-9-]*\b/gi) || [])
      .map(x => x.toUpperCase()).filter(x => !/^(?:CF|CE|CRG|TN|DR|WT|MC|W|Q|CLT|MLT|TK|PGI|CLI|LC)-?\d/.test(x)))];
    const requestedCodes = originalMessage.match(/\b(?:CF|CE|CRG|TN|DR|WT|MC|W|Q|CLT|MLT|TK|PGI|CLI|LC)[- ]?\d{2,}[A-Z0-9-]*\b/gi) || [];
    if (modelTokens.length > 1 && requestedCodes.length) {
      return { answer: [
        `V rozhovore sa objavili rozdielne označenia modelu (${modelTokens.join(' a ')}), preto nemôžem bezpečne potvrdiť toner ${requestedCodes[requestedCodes.length-1]}.`,
        'Skontrolujte prosím presný model priamo na štítku tlačiarne a označenie tonerovej kazety, nie iba názov zobrazený v počítači alebo ovládači.',
      ], products: [], groups: [], intent: 'product_search', confidence: 0.99, clarification: true };
    }
    const conflict = findCompatibilityConflict(cache.products || [], originalMessage);
    if (conflict?.requested && conflict.alternatives.length) {
      const found = conflict.alternatives.slice(0, 60);
      const groups = groupProductsForQuestion(found, originalMessage);
      return {
        answer: enrichProductAnswer(originalMessage, [
          `Pri náplni ${conflict.requested.name || conflict.requested.sku || 's týmto označením'} nemám potvrdenú kompatibilitu s vaším modelom tlačiarne.`,
          `Pri modeloch ako Brother HL-L2350DW a HL-L2352DW však odporúčam najprv skontrolovať presné označenie priamo na štítku tlačiarne a zároveň označenie tonerovej kazety, ktorú v tlačiarni aktuálne používate.`,
          `Windows alebo ovládač tlačiarne môže v niektorých prípadoch zobrazovať podobné alebo regionálne označenie modelu, preto sa pri výbere náplne nespoliehajte iba na názov uvedený v počítači.`,
          `Ak je na tlačiarni naozaj HL-L2350DW, vyberajte z kompatibilných produktov zobrazených nižšie. Ak je na štítku HL-L2352DW alebo na používanej kazete nájdete TN-2421/TN-2411, napíšte mi toto označenie a overím správnu náplň.`
        ], found),
        products: groups.flatMap((group) => group.products).slice(0, 12).map(asAiProduct),
        groups: groups.map((group) => ({ key: group.key, label: group.label, count: group.count, products: group.products.slice(0, 4).map(asAiProduct) })),
        intent: 'product_search', confidence: 0.98,
      };
    }
    const found = relevantProducts(cache.products || [], originalMessage);
    if (found.length) {
      const groups = groupProductsForQuestion(found, originalMessage);
      const selectedProducts = groups.flatMap((group) => group.products).slice(0, 12).map(asAiProduct);
      return {
        answer: enrichProductAnswer(originalMessage, buildProductAnswer(rawMessage, found), found),
        products: selectedProducts,
        groups: groups.map((group) => ({ key: group.key, label: group.label, count: group.count, products: group.products.slice(0, 4).map(asAiProduct) })),
        intent: 'product_search',
        confidence: 0.95,
      };
    }
  }

  // Technické poradenské otázky o typoch tlačiarní a nákladoch na tlač.
  // Majú prednosť pred všeobecným produktovým fallbackom, ale nikdy nehádať konkrétny toner bez modelu tlačiarne.
  const technicalKnowledgeId = /tankov\w* tlaciar/i.test(normalizedMessage)
    ? 'typy-tlaciarni-prehlad'
    : /(?:najlacnejs|najnižš|najnizs).*?(?:tlac|prevadzk)|(?:laser|tank|atrament).*?(?:cena za stranu|najlacnejs)/i.test(normalizedMessage)
      ? 'naklady-na-stranu-typ-tlaciarne'
    : /(?:cena|naklad|prepocet).*?(?:jedn\w* )?stran|kolko stoji.*stran/i.test(normalizedMessage)
      ? 'cena-za-stranu-vypocet'
    : /(?:najleps|najvyhodnejs).*?(?:pomer|cena).*?stran|toner.*?cena.*?vykon/i.test(normalizedMessage)
      ? 'najlepsi-pomer-toner'
    : /najlacnejs\w* toner.*?(?:ciern|farebn)|aky.*najlacnejs\w* toner/i.test(normalizedMessage)
      ? 'najlacnejsi-toner-bez-modelu'
    : /aku tlaciaren.*(?:kup|odpor)|odporuc.*tlaciaren|tlaciaren.*(?:domov|kancelari|vela tlace|malo tlace)/i.test(normalizedMessage)
      ? 'vyber-tlaciarne-podla-pouzitia'
      : '';
  if (technicalKnowledgeId) {
    const technical = aiKnowledge.find((item) => item.id === technicalKnowledgeId);
    if (technical) {
      // Experimental prose only for general printer technology explanations.
      // Price calculations, purchase recommendations and repair steps stay local.
      if (allowModel && !primary && process.env.OPENAI_ADVICE_PRIMARY_ENABLED === '1' &&
          technical.id === 'typy-tlaciarni-prehlad' &&
          !hasProductCodeOrModel(originalMessage) &&
          !/\b(?:cen\w*|kolko|kup\w*|objedn\w*|zlav\w*|sklad\w*|pasuje|kompatibil\w*|firmware|reset|reklamac\w*|zaruk\w*|oprav\w*)\b/.test(normalizedMessage)) {
        const generated = await answerWithOpenAi(originalMessage, page, technical.answer, history);
        if (generated?.status === 'answer' && generated.confidence >= 0.85 &&
            generated.answer.every(line => !/[\d%€<>]|https?:|www\.|\b(?:sku|firmware|reset)\b/i.test(line))) {
          return { answer: generated.answer, products: [], groups: [], intent: 'support', faq: technical.id, confidence: generated.confidence, source: 'openai-general-advice-lab' };
        }
      }
      return { answer: [`${technical.title}:`, ...technical.answer], products: [], groups: [], intent: 'support', faq: technical.id, confidence: 0.98 };
    }
  }

  const matched = knowledgeMatch(originalMessage, classified.intent);
  if (matched) {
    return {
      answer: [`${matched.item.title}:`, ...matched.item.answer],
      products: [],
      groups: [],
      intent: matched.item.intent,
      faq: matched.item.id,
      confidence: Math.min(0.98, matched.score / 260),
    };
  }

  // Ak otázka vyzerá ako model/toner, skúsime produkty aj po znalostnej databáze.
  if (!shouldTryProductFirst(originalMessage, classified.intent) && hasProductCodeOrModel(originalMessage)) {
    const cache = await getProductsCache();
    const found = relevantProducts(cache.products || [], originalMessage);
    if (found.length) {
      const groups = groupProductsForQuestion(found, originalMessage);
      return {
        answer: enrichProductAnswer(originalMessage, buildProductAnswer(rawMessage, found), found),
        products: groups.flatMap((group) => group.products).slice(0, 12).map(asAiProduct),
        groups: groups.map((group) => ({ key: group.key, label: group.label, count: group.count, products: group.products.slice(0, 4).map(asAiProduct) })),
        intent: 'product_search',
        confidence: 0.9,
      };
    }
  }

  if (hasProductCodeOrModel(originalMessage)) {
    return {
      answer: [
        'Potrebujem ešte presnejšie označenie, aby som vám odporučil správnu náplň.',
        'Aká značka a model sú na štítku tlačiarne? Prípadne napíšte celé označenie pôvodnej náplne.',
      ],
      products: [],
      groups: [],
      intent: 'fallback',
      confidence: 0.35,
      unanswered: true,
      clarification: true,
    };
  }

  // Unrestricted prose must never replace a failed structured decision.
  const aiResult = primary || !allowModel ? null : await answerWithOpenAi(originalMessage, page, [], history);
  if (aiResult) {
    return {
      answer: aiResult.answer,
      products: [],
      groups: [],
      intent: aiResult.status === 'answer' ? 'support' : 'fallback',
      confidence: aiResult.confidence,
      unanswered: aiResult.status !== 'answer',
      clarification: aiResult.status === 'clarify',
      source: 'openai-grounded-knowledge',
    };
  }

  return {
    answer: [
      'S týmto vám zatiaľ neviem spoľahlivo poradiť.',
      'Napíšte nám na info@tonerymaxim.sk alebo zavolajte na +421 917 859 206 v pracovné dni od 9:00 do 15:00. Radi vám pomôžeme.',
    ],
    products: [],
    groups: [],
    intent: 'fallback',
    confidence: 0.2,
    unanswered: true,
    clarification: true,
  };
}

// Spatne kompatibilny verejny nazov pouzivany technickymi a integracnymi
// testami. Implementacia zostava na jednom mieste.
export async function buildAssistantAnswer(message:string,page='',history:AiConversationTurn[]=[],allowModel=true){
  return buildLocalAssistantAnswer(message,page,history,allowModel);
}
export const answerAiSalesQuestion = buildAssistantAnswer;
