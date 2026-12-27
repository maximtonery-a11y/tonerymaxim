import { indexPrinterModels } from '../scripts/product-printer-check.js';
import { chipVariant } from './product-chip.ts';
import { parsePageYieldValue } from './ai-page-yield.ts';
import { catalogOfferAvailability, isAvailableNow } from './product-availability.ts';
import { resolvedPublicationBrand } from './product-publication-policy.ts';
import { hp85PackPages, specialChipVariantKey, type TmProduct } from './tm-products-cache.ts';

const fold = (value: unknown) => String(value ?? '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const types = ['compatible', 'original', 'renovated'];

export function productMaterial(product: TmProduct) {
  const text = fold([product.name, product.product_type_detail_label, ...(Array.isArray(product.categories) ? product.categories.map((c: any) => c?.name) : [])].join(' '));
  if (/odpadov|waste|maintenance|udrzb/.test(text)) return 'waste';
  if (/prenosov|transfer|belt/.test(text)) return 'belt';
  if (/zapekac|fuser/.test(text)) return 'fuser';
  if (/optick|fotovalec|\bvalce?\b|\bvalec\b|drum|zobrazovac/.test(text)) return 'drum';
  if (/atrament|inkjet|\bink\b/.test(text)) return 'ink';
  if (/toner/.test(text)) return 'toner';
  return '';
}

// Keep the full cartridge designation, including the colour slot, capacity suffix and
// compound references on sets. A supplier SKU or a printer model is not a cartridge code.
function cartridgeCode(product: TmProduct, brand: string) {
  const name = fold(product.name);
  const marker = fold(brand) + ' ';
  if (!name.startsWith(marker)) return '';
  const title = name.slice(marker.length).replace(/^([a-z]{1,4})\s+(?=\d)/, '$1').replace(/\s*\/\s*/g, '/');
  const match = title.match(/^([a-z\d]+(?:[-/][a-z\d]+)*)(?:\s+(xxl|xl)\b)?/);
  if (!match || !/\d/.test(match[1])) return '';
  return (match[1] + (match[2] || '')).replaceAll('-', '');
}

function capacityFamily(code: string, brand: string) {
  // Brother lists these two yields together in the Slovak HL-L2352DW / MFC-L2712DW manuals.
  if (brand === 'Brother' && /^(tn2411|tn2421)$/.test(code)) return 'tn2411/tn2421';
  // Use the scanner's anchored grammar. Keep BK, C, M, Y and photo slots distinct.
  const ref = parseCapacityReference(brand + ' ' + code);
  if (ref) return ref.family;
  if (brand === 'Canon') return code.replace(/^(crg\d+)h(?=bk|[cmyk]$|$)/, '$1');
  if (brand === 'HP') return code.replace(/^((?:cf|ce|cc|cb|w|q)\d+)[ax]$/, '$1').replace(/xl$/, '');
  return code.replace(/x{1,2}l$/, '');
}

const extraCartridge = /\+\s*[a-z]{1,5}[- ]?\d[a-z\d-]*/g;
const packWords = /\b(?:sada|sady|set|suprava|multipack|multi[ -]pack|dual[ -]?pack|duopack|twin(?:pack)?|troj[ -]?pack|cmyk|cmy)\b/;
function packSize(product: TmProduct) {
  const name = fold(product.name);
  const count = name.match(/\b(\d+)\s*(?:ks|kus(?:y|ov)?)\b/);
  if (count) return Number(count[1]);
  if (/\b(?:duopack|dual[ -]?pack|twin(?:pack)?)\b/.test(name)) return 2;
  if (name.match(extraCartridge) || packWords.test(name + ' ' + fold(product.color)) || /\d\s*[x×*]\s*\d/.test(fold(product.capacity || product.page_yield)) || /\b(?:ce|cf|cb|w|q)\d{3,4}(?:ad|xd)\b/.test(name)) return 0;
  return 1;
}

function profile(product: TmProduct) {
  const brand = resolvedPublicationBrand(product);
  const code = cartridgeCode(product, brand);
  const name = fold(product.name);
  const capacity = String(product.capacity || product.kapacita || product.page_yield || product.yield || '').trim();
  const volumeText = capacity.replace(/(\d)[\s\u00a0\u202f]+(?=\d{3}(?:[.,]\d+)?\s*ml\b)/gi, '$1');
  const volumes = [...volumeText.matchAll(/(?:^|[^\d.,])(\d+(?:[.,]\d+)?)\s*ml\b/gi)];
  const hasVolume = /\bml\b|\dml\b/i.test(capacity);
  const ml = volumes.length === 1 && !/\d\s*[-–—+]\s*\d/.test(capacity) ? Number(volumes[0][1].replace(',', '.')) : null;
  const size = packSize(product);
  // Mixed and unverified packs may have separate yields per colour. Never turn
  // these into a single page cost or use them to advertise a price difference.
  const pages = size === 1 ? (parsePageYieldValue(product.page_yield) || parsePageYieldValue(product.yield_pages) || parsePageYieldValue(capacity)) : null;
  const color = fold(product.color || product.farba);
  const slot = name.match(/\b(foto|photo|light|svetl|matn|pigment)\w*/)?.[1] || '';
  const printers = product.compatible_printers || product.printers;
  const labels = Array.isArray(printers) ? printers.map(String) : [];
  const indexed = indexPrinterModels(labels, { product_type_key: product.product_type_key, product_brand: brand });
  return { product, brand, code, family: capacityFamily(code, brand), kind: productMaterial(product), size,
    color: /^(?:neuveden[eay]|n\/a|[-–])$/.test(color) ? '' : color, slot,
    capacity, pages, ml, hasVolume, extras: (name.match(extraCartridge) || []).join('/').replace(/[ -]/g, ''),
    models: new Set<string>(indexed.map(({ key }: { key: string }) => key)),
    incomplete: indexed.length !== labels.length,
  };
}

type Profile = ReturnType<typeof profile>;
// As in the printer index, replacement of the catalogue releases the old rows.
const profiles = new WeakMap<TmProduct, Profile>();
export function candidateProfile(product: TmProduct) {
  let result = profiles.get(product);
  if (!result) {
    result = profile(product);
    profiles.set(product, result);
  }
  return result;
}

function match(current: Profile, candidate: Profile) {
  if (!current.code || !candidate.code || !current.kind || current.brand !== candidate.brand || current.kind !== candidate.kind
    || current.family !== candidate.family || !current.size || current.size !== candidate.size || current.slot !== candidate.slot || current.extras !== candidate.extras) return null;
  if (current.color !== candidate.color || (!current.color && ['toner', 'ink'].includes(current.kind))) return null;
  const exact = current.code === candidate.code;
  if (current.size !== 1 && !exact) return null;
  const shared = [...candidate.models].filter(model => current.models.has(model)).length;
  if (!shared) return null;
  const partial = current.incomplete || shared < current.models.size;
  const sameVolume = !current.hasVolume && !candidate.hasVolume || current.ml !== null && current.ml > 0 && current.ml === candidate.ml;
  const sameYield = current.pages !== null && current.pages === candidate.pages;
  const comparable = !candidate.incomplete && exact && current.size === 1 && !partial && shared === candidate.models.size && sameVolume && (sameYield || (current.ml !== null && !current.pages && !candidate.pages));
  const basis = current.size !== 1 ? null : current.pages && candidate.pages ? 'pages' : !current.pages && !candidate.pages && current.ml && candidate.ml ? 'ml' : null;
  const difference = basis ? candidate[basis]! - current[basis]! : 0;
  const price = cents(candidate.product);
  const reference = cents(current.product);
  const delta = current.size === 1 && price && reference ? price - reference : null;
  const unitSaving = basis && delta !== null
    ? Math.round((1 - (price * current[basis]!) / (reference * candidate[basis]!)) * 1000) / 10 : null;
  return { exact, shared, partial, comparable, basis, difference, delta, unitSaving };
}

// Recognize capacity suffixes within one series and ink/toner slot. HP A/X toner
// codes intentionally stay exact: their supported printer ranges can differ.
const capacityReference = /^(Brother|Canon|HP|Epson)\s+((?:LC|TN|PGI|CLI|PG|CL|CRG)[- ]?\d{2,4}|\d{2,3})[- ]?(XXL|XL|H)?[- ]?(PGBK|BK|GY|PB|[CMY])?[- ]?(XXL|XL)?(?=$|[\s(])/i;
const supplySeries: Record<string, RegExp> = {
  brother: /^(?:LC|TN)\d+$/, canon: /^(?:PGI|CLI|PG|CL|CRG)\d+$/, hp: /^\d{2,3}$/, epson: /^\d{2,3}$/,
};

function parseCapacityReference(text: string) {
  const parts = capacityReference.exec(text);
  if (!parts || (parts[3] && parts[5])) return;
  const brand = parts[1].toLowerCase();
  const stem = parts[2].replace(/[- ]/g, '').toUpperCase();
  const slot = (parts[4] || '').toUpperCase();
  const suffix = (parts[3] || parts[5] || '').toUpperCase();
  if (!supplySeries[brand].test(stem) || (stem.startsWith('LC') && !slot) || (suffix === 'H' && !stem.startsWith('CRG'))) return;
  return { brand, family: stem + ':' + slot, level: suffix === 'XXL' ? 2 : Number(Boolean(suffix)), text: parts[0].trim() };
}

type ScanSupplyRow = { product: TmProduct; brand: string; printers: { key: string }[] };

export function compatibleScanAlternatives<T extends ScanSupplyRow>(query: string, rows: T[]): T[] {
  const target = parseCapacityReference(query);
  if (!target || target.text !== query) return [];
  const exact: T[] = [];
  const variants: T[] = [];
  for (const row of rows) {
    if (row.brand.toLowerCase() !== target.brand) continue;
    const ref = parseCapacityReference(row.product.name || '');
    if (!ref || ref.brand !== target.brand || ref.family !== target.family || specialChipVariantKey(row.product)) continue;
    if (ref.level === target.level) exact.push(row);
    else if (ref.level > target.level && row.product.product_type_key === 'compatible') variants.push(row);
  }
  if (!exact.length || !variants.length) return [];
  // A pack may remain an exact offer, but cannot establish compatibility for a single cartridge.
  const singles = exact.filter(row => packSize(row.product) === 1);
  const references = singles.map(row => profile(row.product));
  const models = new Set(singles.flatMap(row => row.printers.map(p => p.key)));
  const provenBase = singles.some(row => row.product.product_type_key === 'original')
    && singles.every(row => row.printers.length > 0) && models.size > 0
    && [...models].every(model => /[a-z]/i.test(model) && /\d/.test(model));
  if (!provenBase) return [];
  return variants.filter(row => {
    const p = profile(row.product);
    if ((p.kind !== 'ink' && p.kind !== 'toner') || p.size !== 1 || !p.color || p.extras || !(Number(row.product.price) > 0)) return false;
    if (!references.every(r => r.brand === p.brand && r.kind === p.kind && r.color === p.color && r.slot === p.slot && !r.extras)) return false;
    const supported = new Set(row.printers.map(printer => printer.key));
    return [...models].every(model => supported.has(model));
  });
}

function cents(product: TmProduct) {
  const value = Math.round(Number(product.price) * 100);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

// A partially covered product may only become a direct purchase after an exact selection.
export function modelRestriction(current: Profile, variant: Profile) {
  if (!current.incomplete && [...current.models].every(key => variant.models.has(key))) return undefined;
  return JSON.stringify([...current.models].filter(key => variant.models.has(key)));
}

function seriesKey(p: Profile) {
  if (p.brand === 'Brother') return p.code.match(/^((?:tn|lc)\d+)(?:xx?l)?(?:bk|c|m|y)?(?:xx?l)?$/)?.[1];
  if (p.brand === 'Canon') return p.code.match(/^((?:crg|pgi|cli)\d+)/)?.[1];
  if (p.brand === 'HP') return p.code.match(/^((?:cf|ce|cb)\d{2}|w\d{3})[0-3][ax]?$/)?.[1] || p.code.match(/^\d{2,3}(?=xl$|$)/)?.[0];
  if (p.brand === 'Epson') return p.code.match(/^t?\d{2,4}/)?.[0];
}

function relatedGroup(current: Profile, candidate: Profile) {
  if (!['toner', 'ink'].includes(current.kind) || current.brand !== candidate.brand || !candidate.kind
    || ![...candidate.models].some(key => current.models.has(key))) return;
  if (['drum', 'waste', 'belt', 'fuser'].includes(candidate.kind)) return 'maintenance';
  if (current.kind !== candidate.kind) return;
  const family = seriesKey(current);
  const other = seriesKey(candidate);
  if (family && other && family !== other) return;
  if (current.size === 1 && candidate.product.product_type_key !== 'original'
    && (!current.color || !/\b(?:cierna|black|bk|k)\b/.test(current.color) || /cmyk/.test(fold(candidate.product.name + ' ' + candidate.color)))
    && /\b(?:sada|set|multipack)\b/.test(fold(candidate.product.name))
    && /\b(?:cmyk|cmy)\b/.test(fold(candidate.product.name + ' ' + candidate.color))) return 'sets';
  if (candidate.size === 1 && (current.color || current.size !== 1) && candidate.color && current.color !== candidate.color
    && !candidate.extras && candidate.product.product_type_key === current.product.product_type_key
    && (family && family === other || !family && !other && candidate.models.size === current.models.size
      && [...current.models].every(key => candidate.models.has(key)))) return 'colors';
}

export function selectProductAlternatives(current: TmProduct, candidates: Iterable<TmProduct>) {
  const baseline = profile(current);
  const seen = new Set([String(current.id)]);
  const skus = new Set([String(current.sku)]);
  const matches = [];
  const related: Record<'colors' | 'sets' | 'maintenance' | 'special', Profile[]> =
    { colors: [], sets: [], maintenance: [], special: [] };
  for (const product of candidates) {
    const id = String(product.id || '');
    if (!id || seen.has(id) || !product.slug || !product.sku || skus.has(String(product.sku))
      || !types.includes(product.product_type_key) || !cents(product)) continue;
    // Woo keeps published backorders purchasable. Do not rank disabled offers.
    if (product.purchasable === false || product.is_purchasable === false
      || (product.stock_status != null && catalogOfferAvailability(product) === 'unknown')) continue;
    seen.add(id);
    skus.add(String(product.sku));
    const variant = candidateProfile(product);
    const comparison = match(baseline, variant);
    if (specialChipVariantKey(product) || chipVariant(product)?.key === 'no-chip') {
      if (comparison) related.special.push(variant);
      continue;
    }
    if (comparison) matches.push({ variant, ...comparison });
    else {
      const group = relatedGroup(baseline, variant);
      if (group) related[group].push(variant);
    }
  }
  const byPrice = (a: Profile, b: Profile) =>
    Number(isAvailableNow(b.product)) - Number(isAvailableNow(a.product)) || cents(a.product) - cents(b.product);
  for (const group of Object.values(related)) group.sort(byPrice);
  const typeOrder = ['compatible', 'renovated', 'original'];
  const alternatives = matches.sort((a, b) => Number(a.partial) - Number(b.partial)
    || cents(a.variant.product) - cents(b.variant.product)
    || Number(isAvailableNow(b.variant.product)) - Number(isAvailableNow(a.variant.product))
    || typeOrder.indexOf(a.variant.product.product_type_key) - typeOrder.indexOf(b.variant.product.product_type_key)
    || Number(b.exact) - Number(a.exact) || b.shared - a.shared);
  return { baseline, alternatives, related };
}

export function hp85Options(base: Profile, alternatives: ReturnType<typeof selectProductAlternatives>['alternatives'], candidates: Iterable<TmProduct>) {
  const product = base.product;
  const upgrade = base.brand === 'HP' && base.kind === 'toner' && base.code === 'ce285a'
    && base.size === 1 && product.product_type_key === 'compatible'
    ? alternatives.find(row => row.variant.code === 'ce285x' && row.variant.product.product_type_key === 'compatible'
      && row.basis === 'pages' && row.difference > 0 && (row.delta ?? 0) > 0 && (row.unitSaving ?? 0) > 0
      && isAvailableNow(row.variant.product)) : undefined;
  const pages = base.size === 2 && product.product_type_key === 'original' && base.kind === 'toner'
    ? hp85PackPages(product.name, product.page_yield) : 0;
  const packPrice = cents(product);
  let saving = 0;
  if (pages && packPrice && base.models.size && !base.incomplete && base.color) {
    const singles = new Set<number>();
    for (const p of candidates) {
      if (p.product_type_key !== 'original' || !isAvailableNow(p) || p.purchasable === false || p.is_purchasable === false || !cents(p)) continue;
      const one = candidateProfile(p);
      if (one.brand === base.brand && one.kind === base.kind && one.code === 'ce285a' && one.size === 1
        && one.color === base.color && one.pages === pages / 2 && !one.incomplete
        && one.models.size === base.models.size && !modelRestriction(base, one)) singles.add(cents(p));
    }
    if (singles.size) saving = Math.max(0, Math.min(...singles) * 2 - packPrice);
  }
  return { upgrade, pages, saving };
}

export function savingsAgainstOriginal(variant: TmProduct, original: TmProduct) {
  if (!['compatible', 'renovated'].includes(variant.product_type_key) || original.product_type_key !== 'original'
    || specialChipVariantKey(variant) || !match(profile(variant), profile(original))?.comparable) return 0;
  const cheaper = Math.round(Number(variant.price) * 100);
  const reference = Math.round(Number(original.price) * 100);
  return Number.isSafeInteger(cheaper) && Number.isSafeInteger(reference) && cheaper > 0 && reference > cheaper ? (reference - cheaper) / 100 : 0;
}

// A bundle price is only comparable to a complete, unambiguous set of matching singles.
type YieldRow = {key:string;pages:string;code?:string};
export function bundleValues(base:Profile, candidates:Iterable<TmProduct>, yields:YieldRow[]) {
  const product=base.product;
  if (base.size!==4 || !base.models.size || base.incomplete || base.kind!=='toner' ||
    base.color!=='cmyk' || yields.length!==4 || !base.code || !cents(product) ||
    !['compatible','renovated'].includes(product.product_type_key) || specialChipVariantKey(product)) return {};
  const same=[...candidates].filter(p=>p.id!==product.id && p.product_type_key===product.product_type_key &&
    p.sku && p.slug && p.purchasable!==false && p.is_purchasable!==false && cents(p) && !specialChipVariantKey(p) &&
    chipVariant(p)?.key===chipVariant(product)?.key && isAvailableNow(p))
    .map(candidateProfile).filter(v=>v.brand===base.brand && v.kind===base.kind &&
      !modelRestriction(base,v) && v.slot===base.slot && !v.extras);
  const tones:Record<string,string[]>={black:['cierna','black','bk'],cyan:['azurova','cyan'],magenta:['purpurova','magenta'],yellow:['zlta','yellow']};
  const items = yields.map(row=>same.filter(v=>v.size===1 && v.code && v.code===fold(row.code).replace(/[- ]/g,'') &&
    tones[row.key]?.includes(v.color) && v.pages===parsePageYieldValue(row.pages)));
  const total = items.every(group=>group.length===1) && new Set(items.map(group=>group[0].product.sku)).size===4
    ? items.reduce((sum,group)=>sum+cents(group[0].product),0) : 0;
  const higher=same.filter(v=>v.size===4 && v.color===base.color && v.family===base.family && v.code!==base.code);
  return { total:total>cents(product) ? total : 0, higher:higher.length===1 ? higher[0].product : undefined };
}
