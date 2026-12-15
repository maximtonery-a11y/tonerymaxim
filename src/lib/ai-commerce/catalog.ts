import { filterProducts, getProductsCache } from '../tm-products-cache.ts';
import { analyzeCatalogQuery, findExactPrinterModelMatches, findExactProductIdentityMatches, productPrinterValues } from '../catalog-query.ts';
import { consumablePrinterFamilyKey } from '../printer-model-family.ts';

export type CommerceProduct = {
  id: number | string; sku: string; name: string; price: number; stock_status: string;
  stock_quantity: number | null; type: string; image: string; url: string;
  color: string; capacity: string; compatible_printers: string[]; purchasable: boolean;
};

function textAttribute(p: any, names: string[]) {
  const attrs = Array.isArray(p?.attributes) ? p.attributes : [];
  const hit = attrs.find((a: any) => names.some(n => String(a?.name || '').toLowerCase().includes(n)));
  return hit ? String((hit.options || [])[0] || '') : '';
}

function normalizedColor(value: unknown) {
  const raw = String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/(?:\bblack\b|cier)/.test(raw) || /(?:^|[-_\s])bk(?:$|[-_\s])/.test(raw)) return 'black';
  if (/(?:\bcyan\b|azur)/.test(raw)) return 'cyan';
  if (/(?:\bmagenta\b|purpur)/.test(raw)) return 'magenta';
  if (/(?:\byellow\b|zlt)/.test(raw)) return 'yellow';
  return '';
}

export function productColor(p: any) {
  // Kompaktná runtime cache zámerne neobsahuje celé Woo atribúty. Farba je
  // už normalizovaná v priamom poli produktu, preto ju musíme použiť ako
  // prvý a autoritatívny zdroj. Inak sa farebná tlačiareň vydávala za mono.
  const direct = normalizedColor(p?.color || p?.farba || p?.colour);
  if (direct) return direct;
  const identity=`${p?.name||''} ${p?.sku||''}`;const ni=identity.toLowerCase();
  if (/(?:\bblack\b|čier|\bcier)/.test(ni) || /(?:^|[-_\s])bk(?:$|[-_\s])/.test(ni)) return 'black';
  if (/(?:\bcyan\b|azúr|\bazur)/.test(ni)) return 'cyan';
  if (/(?:\bmagenta\b|purpur)/.test(ni)) return 'magenta';
  if (/(?:\byellow\b|žlt|\bzlt)/.test(ni)) return 'yellow';
  const raw = `${identity} ${textAttribute(p,['farba','color','colour'])}`; const n=raw.toLowerCase();
  if (/(?:\bblack\b|čier|\bcier)/.test(n) || /(?:^|[-_\s])bk(?:$|[-_\s])/.test(n)) return 'black';
  if (/(?:\bcyan\b|azúr|\bazur)/.test(n) || /[-_\s]c(?:$|[-_\s])/.test(n)) return 'cyan';
  if (/(?:\bmagenta\b|purpur)/.test(n) || /[-_\s]m(?:$|[-_\s])/.test(n)) return 'magenta';
  if (/(?:\byellow\b|žlt|\bzlt)/.test(n) || /[-_\s]y(?:$|[-_\s])/.test(n)) return 'yellow';
  const hp=raw.match(/\b(?:HP\s+)?(?:CF|CE)(\d{2})([0-3])([AX])\b/i);if(hp)return ({'0':'black','1':'cyan','2':'yellow','3':'magenta'} as Record<string,string>)[hp[2]]||'';
  return '';
}

export function productCapacity(p: any) {
  // Rovnako ako farba zostáva kapacita v kompaktnej cache v priamom poli.
  // Atribúty sú iba záložný zdroj pre staršiu alebo nekompaktnú cache.
  return String(
    p?.capacity || p?.kapacita || p?.yield || p?.page_yield
    || textAttribute(p,['kapacita','výťažnosť','vytaznost','yield']) || ''
  ).trim();
}

function stockQuantity(p: any) {
  const value = p?.stock_quantity;
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function productType(p: any) {
  const key = String(p.product_type_key || '').toLowerCase();
  if (key) return key;
  const n = String(p.name || '').toLowerCase();
  if (n.includes('origin')) return 'original';
  if (n.includes('renov') || n.includes('repas')) return 'renovated';
  return 'compatible';
}

export function asCommerceProduct(p: any): CommerceProduct {
  return {
    id: Number(p.id || 0), sku: String(p.sku || ''), name: String(p.name || 'Produkt'),
    price: Number(p.price || 0), stock_status: String(p.stock_status || ''),
    stock_quantity: stockQuantity(p),
    type: productType(p), image: String(p.image || p.images?.[0]?.src || ''),
    url: String(p.detail_url || p.url || (p.slug ? `/produkt/${p.slug}` : '/produkty')),
    color: productColor(p), capacity: productCapacity(p),
    compatible_printers: productPrinterValues(p),
    purchasable: purchasable(p),
  };
}

function isValidOffer(p: any) {
  const text = `${p?.name || ''} ${p?.sku || ''} ${p?.slug || ''} ${p?.description || ''} ${p?.short_description || ''}`
    .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const excluded = /sluzba\s+renovacia|hatona|bez\s+cipu|bezcip|no[\s_-]*chip|without[\s_-]*chip|s\s+oem\s+cipom|oem\s+cip|oem[\s_-]*chip/.test(text);
  return Number(p.price || 0) > 0 && !excluded;
}

function purchasable(p: any) {
  return isValidOffer(p);
}

function isPrinterDevice(p: any) {
  const text = `${p?.name || ''} ${p?.product_type_label || ''}`.toLowerCase();
  return (text.includes('tlačiareň') || text.includes('tlaciaren') || /\bprinter\b/.test(text)) && !/\b(toner|cartridge|kazeta|atrament|ink)\b/.test(text);
}

type AiPrinterIndex = { exact: Map<string, any[]>; family: Map<string, any[]> };
const AI_PRINTER_ASSIGNMENT_INDEX = new WeakMap<any[], AiPrinterIndex>();
function compactPrinterKey(value: unknown) {
  return String(value || '').toLocaleLowerCase('sk-SK').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}
function printerSeriesTokens(value: unknown) {
  const ignored = new Set(['hp','canon','brother','epson','lexmark','samsung','kyocera','xerox','oki','konica','minolta','ricoh','dell','pantum','sharp','toshiba','utax','panasonic','xpress','sl','mfp','color','colour']);
  return String(value || '').toLocaleLowerCase('sk-SK').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/)
    .filter((token) => token && !ignored.has(token) && !/\d/.test(token));
}
function samePrinterSeries(product: any, query: string) {
  const required = printerSeriesTokens(query);
  if (!required.length) return true;
  return productPrinterValues(product).some((printer) => {
    const text = String(printer || '').toLocaleLowerCase('sk-SK').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return required.every((token) => new RegExp(`(?:^|[^a-z0-9])${token}(?:$|[^a-z0-9])`).test(text));
  });
}
function printerAssignmentIndex(products: any[]) {
  const cached = AI_PRINTER_ASSIGNMENT_INDEX.get(products);
  if (cached) return cached;
  const index: AiPrinterIndex = { exact: new Map(), family: new Map() };
  for (const product of products) for (const printer of productPrinterValues(product)) {
    const key = compactPrinterKey(printer);
    if (key) {
      const entries = index.exact.get(key) || [];
      entries.push(product);
      index.exact.set(key, entries);
    }
    const family = consumablePrinterFamilyKey(printer);
    if (family) {
      const entries = index.family.get(family) || [];
      entries.push(product);
      index.family.set(family, entries);
    }
  }
  AI_PRINTER_ASSIGNMENT_INDEX.set(products, index);
  return index;
}

export async function resolveCommerceProducts(query: string, snapshot?: Awaited<ReturnType<typeof getProductsCache>>) {
  const cache = snapshot || await getProductsCache();
  // AI musí poznať aj platné produkty, ktoré momentálne nie sú skladom. Iba tak
  // vie podať úplnú ponuku a ponúknuť zistenie dostupnosti. Do košíka sa naďalej
  // smú dostať len skladové produkty (kontroluje UI aj serverová validácia).
  // Rovnaký výber produktov používa stránka /produkty aj API /api/products.
  // AI už nesmie udržiavať vlastný zoznam prefixov (ten napr. nepoznal CL-586),
  // preto zdieľa celý katalógový parser a filter s hlavným vyhľadávaním.
  const allProducts = cache.products || [];
  const normalizedQuery = compactPrinterKey(query);
  // Úplné interné SKU je jednoznačnejšie než rodina OEM alebo číslo modelu.
  // Napr. DR-1050-KOM-13968 sa nesmie rozšíriť na produkty, ktoré iba
  // obsahujú 1050 alebo 13968, a optický valec sa nesmie odfiltrovať ako
  // vedľajší diel, keď ho zákazník hľadá presným SKU.
  const exactSku = allProducts.filter((product: any) => compactPrinterKey(product?.sku) === normalizedQuery)
    .filter(isValidOffer)
    .filter((product: any) => !isPrinterDevice(product));
  if (exactSku.length) {
    const products = exactSku.sort((a: any, b: any) => Number(!purchasable(a)) - Number(!purchasable(b)))
      .map(asCommerceProduct);
    return { products, source: 'product' };
  }
  // Textový index slúži iba ako rýchly predvýber pre skrátené používateľské
  // zápisy. Presný model zároveň vyberieme z izolovaného AI indexu všetkých
  // štruktúrovaných priradení, takže produkt nemôže vypadnúť iba preto, že
  // jeho skrátený search_text neobsahuje celý model.
  const loose = filterProducts(allProducts, { search: query });
  const assignmentIndex = printerAssignmentIndex(allProducts);
  const directlyAssigned = assignmentIndex.exact.get(normalizedQuery) || [];
  // "Epson 102" is a named ink family, not a shortened XP-102 printer.
  // A fully assigned numeric printer such as Xerox 700 remains authoritative;
  // product titles containing that printer may also name drums or spare parts.
  const explicitNumericFamily = /^\s*(?:hp|brother|canon|epson|samsung|oki|xerox|kyocera|lexmark|ricoh)\s+\d{2,4}[a-z]{0,3}\s*$/i.test(query);
  const familyIdentities = explicitNumericFamily && !directlyAssigned.length
    ? findExactProductIdentityMatches(allProducts, query).map(m => m.product)
      .filter(isValidOffer).filter((product: any) => !isPrinterDevice(product))
    : [];
  const familyAssigned = assignmentIndex.family.get(consumablePrinterFamilyKey(query)) || [];
  const structuredLoose = findExactPrinterModelMatches(loose, query).map(m => m.product);
  // Širší rodinný alias musí zachovať produktovú radu. Samsung C430W sa má
  // spojiť so Samsung Xpress SL-C430W, no HP Apollo P-2100 sa nesmie spojiť
  // s HP LaserJet 2100 iba preto, že zdieľajú číslo 2100.
  const familyFallback = familyAssigned.filter((product: any) => samePrinterSeries(product, query));
  const structuredFallback = structuredLoose.filter((product: any) => samePrinterSeries(product, query));
  const printer = familyIdentities.length ? [] : [...new Map([...directlyAssigned, ...familyFallback, ...structuredFallback].map((p: any) => [String(p.id), p])).values()]
    .filter(isValidOffer)
    .filter((product: any) => !isPrinterDevice(product));
  // Presné štruktúrované priradenie tlačiarne je autoritatívne. Predošlá
  // implementácia ho síce vypočítala, ale následne omylom zobrazila širší
  // výsledok textového vyhľadávania. To pridávalo produkty pre podobné modely
  // a pri veľkých rodinách časť správnych produktov vynechalo.
  // Štruktúrované OEM vyhľadávanie nesmie závisieť od voľného textového
  // predvýberu. Pri vete s dvoma rodinami (BT6000 + BT5000) môže fulltext
  // vrátiť iba prvú časť alebo nič, zatiaľ čo katalógový parser pozná oba
  // presné kódy aj značku.
  const exactIdentity = familyIdentities.length ? familyIdentities : printer.length ? [] : findExactProductIdentityMatches(allProducts, query).map(m => m.product)
    .filter(isValidOffer).filter((product: any) => !isPrinterDevice(product));
  // Pri presnom OEM kóde doplníme rovnocenné typy pre tie isté tlačiarne.
  // Typický príklad: kompatibilný/renovovaný Samsung MLT-D111L a originálny
  // MLT-D111S majú odlišnú koncovku, ale patria k rovnakým modelom. Bez tohto
  // rozšírenia AI originál v ponuke vôbec neukázala.
  const exactPrinterKeys = new Set(exactIdentity.flatMap((product: any) => productPrinterValues(product).map(compactPrinterKey)).filter(Boolean));
  const exactColors = new Set(exactIdentity.map((product: any) => productColor(product)).filter(Boolean));
  const exactTypes = new Set(exactIdentity.map((product:any)=>productType(product)).filter(Boolean));
  const isConsumableOffer = (product:any) => {
    const text=`${product?.name||''} ${product?.product_type_label||''}`.normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    return !isPrinterDevice(product) && !/\b(valec|optick|drum|fuser|fixac|prenosov.*pas|transfer.*belt|odpadov|waste|nádob|nadob)/i.test(text);
  };
  const exactContainsComponent = exactIdentity.some((product:any) => !isConsumableOffer(product));
  const hasStrongReference = analyzeCatalogQuery(query).referenceTokens
    .some((token) => /[a-z]/i.test(token) && /\d/.test(token));
  const equivalentTypes = exactPrinterKeys.size && hasStrongReference && !exactContainsComponent ? allProducts.filter((product:any) => {
    if(!isValidOffer(product)||!isConsumableOffer(product))return false;
    // Rozšírenie slúži iba na doplnenie chýbajúceho typu. Varianty typu,
    // ktorý už presný OEM výsledok obsahuje, nesmieme rozšíriť o inú kapacitu.
    if(exactTypes.has(productType(product)))return false;
    const color=productColor(product);
    if(exactColors.size&&color&&!exactColors.has(color))return false;
    return productPrinterValues(product).some((printer)=>exactPrinterKeys.has(compactPrinterKey(printer)));
  }) : [];
  const exact = [...new Map([...exactIdentity,...equivalentTypes].map((product:any)=>[String(product.id),product])).values()];
  const fallback = !printer.length && !exact.length
    ? loose.filter(isValidOffer).filter((product: any) => !isPrinterDevice(product))
    : [];
  const isConsumable = isConsumableOffer;
  const matched = printer.length ? printer : exact.length ? exact : fallback;
  const consumables = matched.filter(isConsumable);
  // Pri modeli tlačiarne odpovedáme na otázku o náplniach, preto optický
  // valec ani servisný diel nesmie byť náhradou za prázdny zoznam tonerov.
  // Pri explicitnom produktovom kóde však nechávame aj valec/fuser, aby Tomáš
  // vedel nájsť každý samostatne hľadaný produkt.
  const found = printer.length ? consumables : exactContainsComponent ? exactIdentity : consumables.length ? consumables : matched;
  const queryAnalysis = analyzeCatalogQuery(query);
  const visibleReferenceRank = (product:any) => {
    const name = compactPrinterKey(product?.name || '');
    const branded = queryAnalysis.brands.some((brand) => queryAnalysis.referenceTokens
      .some((reference) => name.includes(`${compactPrinterKey(brand)}${reference}`)));
    if (branded) return 2;
    return queryAnalysis.referenceTokens.some((reference) => name.includes(reference)) ? 1 : 0;
  };
  const unique = [...new Map(found.map((p: any) => [String(p.id), p])).values()]
    .sort((a: any, b: any) => {
      const order: Record<string, number> = { compatible: 1, original: 2, renovated: 3 };
      return Number(!purchasable(a)) - Number(!purchasable(b)) || visibleReferenceRank(b) - visibleReferenceRank(a) ||
        (order[productType(a)] || 9) - (order[productType(b)] || 9) || Number(a.price || 0) - Number(b.price || 0);
    })
    // API musí poznať celú priradenú rodinu. UI si môže výsledok dávkovať,
    // ale typový výber a následný nákup nesmú produkt potichu stratiť.
    .slice(0, 120)
    .map(asCommerceProduct);
  return { products: unique, source: printer.length ? 'printer' : exact.length ? 'product' : unique.length ? 'product' : 'none' };
}
