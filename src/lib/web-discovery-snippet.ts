import { discoveryBenefitFacts, completeDiscoveryDescription, DISCOVERY_BENEFITS } from './discovery-benefits.ts';
import { SEARCH_MODEL_PRIORITY } from '../data/search-model-priority.ts';
import { hpPlusModels } from './hp-plus.ts';
import { supplierCurrentChipGuarantee } from './product-chip.ts';
import { normalizeSeoTitle, SEO_SITE_SUFFIX, SEO_TITLE_LIMIT } from './seo-snippet.ts';
import { printerBrandForName } from './seo-catalog.ts';
import type { TmProduct } from './tm-products-cache.ts';

const LIMIT = 158;
const key = (value: string) => value.toLocaleLowerCase('sk').normalize('NFD').replace(/[^a-z0-9]/g, '');
const clean = (value: unknown) => String(value ?? '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const sentence = (value: string) => value ? value.replace(/[.,;:]+$/, '') + '.' : '';
const join = (...parts: string[]) => parts.filter(Boolean).join(' ');
const fits = (value: string) => value.length <= LIMIT;

// Directly reproduced AI discovery failures are prioritized for their
// existing compatible products, then the observed model-demand ordering.
// Neither list can add a model to a product.
const benchmark = ['brotherdcpl2532dw', 'canonisensysmf667cdw', 'hpcolorlaserjetpromfp4302fdw'];
const rank = new Map<string, number>();
for (const model of [...benchmark, ...SEARCH_MODEL_PRIORITY]) {
  if (!rank.has(model)) rank.set(model, rank.size);
}

export function discoveryPrinterNames(product: TmProduct): string[] {
  const excluded = new Set(hpPlusModels(product).map(key));
  const names = new Map<string, string>();
  for (const raw of Array.isArray(product.compatible_printers) ? product.compatible_printers : []) {
    const model = clean(raw);
    if (!/\d/.test(model) || !printerBrandForName(model) || excluded.has(key(model.split(' ').at(-1) || ''))) continue;
    if (!names.has(key(model))) names.set(key(model), model);
  }
  return [...names.values()].sort((a, b) => {
    const series = (x: string) => /\b(?:series|séria|rad)\b/i.test(x) ? 1 : 0;
    return series(a) - series(b) || (rank.get(key(a)) ?? rank.size) - (rank.get(key(b)) ?? rank.size);
  });
}

// Keep exact assigned model labels; only omit a repeated printer brand or
// series prefix already present in the same sentence, never change a code.
function modelClause(core: string, names: string[]) {
  if (!names.length) return '';
  const firstBrand = printerBrandForName(names[0]);
  const omitBrand = firstBrand && core.toLocaleLowerCase('sk').startsWith(firstBrand.name.toLocaleLowerCase('sk') + ' ');
  const firstPrefix = names[0].slice(0, names[0].lastIndexOf(' ') + 1);
  const sharedPrefix = firstPrefix && names.every(name => name.slice(0, name.lastIndexOf(' ') + 1) === firstPrefix);
  const labels = names.map((name, i) => {
    if (i > 0 && sharedPrefix) return name.slice(firstPrefix.length);
    return omitBrand && name.toLocaleLowerCase('sk').startsWith(firstBrand!.name.toLocaleLowerCase('sk') + ' ')
      ? name.slice(firstBrand!.name.length + 1) : name;
  });
  return sentence('Pre ' + labels.join(', '));
}

function simpleCapacity(product: TmProduct): string {
  // Avoid a total/single-cartridge yield claim on multipacks and mixed sets.
  if (/\b(?:sada|sady|multipack|dualpack|[2-9]\s*[x×])\b|\b[2-9]\s*ks\b|CMYK/i.test(clean(product.name))) return '';
  const raw = clean(product.page_yield || product.capacity);
  return /^\d[\d\s.,]*(?:strán|strany|ml)\.?$/iu.test(raw) ? sentence(raw) : '';
}

/** Only explicitly named, complete HP sets with a currently verified chip
 * claim and the exact benchmark printer assigned in the catalogue. Web head
 * only: never substitute the Woo title, shared SEO, feed, or Product name. */
export function webProductTitle(product: TmProduct, base: { title: string }): string {
  if (product.product_type_key !== 'compatible' || !supplierCurrentChipGuarantee(product)) return base.title;
  const set = clean(product.name).match(/^HP\s+(219|220)([AX])\s*\/\s*W(219|220)0-1-2-3([AX])\s+CMYK\s*[-–—]\s*kompatibilná sada\s*\(4\s*ks\)$/iu);
  if (!set || set[1] !== set[3] || set[2].toUpperCase() !== set[4].toUpperCase()) return base.title;
  const model = set[1] === '219' ? '3302fdw' : '4302fdw';
  if (!discoveryPrinterNames(product).some(name => key(name) === key('HP Color LaserJet Pro MFP ' + model))) return base.title;
  const title = `HP ${set[1]}${set[2].toUpperCase()} CMYK kompatibilná sada tonerov s čipom – ${model}`;
  const branded = title + SEO_SITE_SUFFIX;
  return branded.length <= SEO_TITLE_LIMIT ? branded : title.length <= SEO_TITLE_LIMIT ? title : base.title;
}

/** Web head only. Preserve existing catalogue SEO used by Merchant and Product JSON-LD. */
export function webProductDescription(product: TmProduct, base: { title: string; description: string }): string {
  if (product.product_type_key !== 'compatible') return base.description;
  const rawName = clean(product.name);
  const identity = rawName.length <= 65 && /kompatibiln/i.test(rawName) ? rawName : clean(base.title).replace(SEO_SITE_SUFFIX, '');
  const core = sentence(identity);
  if (!core || !/kompatibiln/i.test(core)) return base.description;
  const chip = supplierCurrentChipGuarantee(product) ? 'Dodávateľ garantuje aktuálny čip.' : '';
  const support = chip ? 'Pomoc aj po nákupe.' : 'Pomoc aj po nákupe, online reklamácia.';
  const reply = 'Odpoveď e-mailom do 24 h.';
  const names = discoveryPrinterNames(product);
  let selected: string[] = [];
  for (const name of names) {
    if (selected.length >= 3) break;
    const candidate = [...selected, name];
    if (fits(join(core, modelClause(core, candidate), chip, support))) selected = candidate;
  }
  let description = join(core, modelClause(core, selected), chip, support);
  if (!fits(description)) return base.description;
  for (const fact of [reply, simpleCapacity(product), chip ? 'Online reklamácia.' : '']) {
    const candidate = join(description, fact);
    if (fact && fits(candidate)) description = candidate;
  }
  return description;
}

// HP prints a short commercial toner code (e.g. 220X) alongside the
// individual W-code. Only read an explicitly named alias from existing offers;
// never derive one from an OEM prefix or a printer number.
export function hpMarketingTonerCodes(products: TmProduct[]): string[] {
  const aliases = new Set<string>();
  for (const product of products) {
    const name = clean(product.name).toUpperCase();
    const match = name.match(/^HP\s+(\d{3}[AX])\s*\/\s*W\d{4}(?:[AX]|-)/)
      || name.match(/^HP\s+W\d{4}[AX]\s*\((\d{3}[AX])\)/);
    if (match) aliases.add(match[1]);
  }
  return [...aliases].sort((a, b) => Number(b.endsWith('X')) - Number(a.endsWith('X')));
}

type ModelKind = 'toner' | 'ink' | 'other';
/** The caller provides compatible-only, kind-specific codes actually on this model page. */
export function webModelDescription(fallback: string, printer: string, kind: ModelKind, compatibleCodes: string[], hasCompatible: boolean): string {
  if (!hasCompatible || !clean(printer)) return fallback;
  const prefix = kind === 'toner' ? 'Kompatibilné tonery' : kind === 'ink' ? 'Kompatibilné atramentové náplne' : 'Kompatibilný spotrebný materiál';
  const base = prefix + ' pre ' + clean(printer);
  const service = kind === 'toner' ? 'Pomoc pri nerozpoznaní tonera, online reklamácia.' : 'Odborná pomoc aj po nákupe, online reklamácia.';
  const reply = 'Odpoveď e-mailom do 24 h.';
  const codes: string[] = [];
  for (const value of compatibleCodes.slice(0, 4)) {
    const code = clean(value);
    if (!code || codes.includes(code)) continue;
    const candidate = [...codes, code];
    if (fits(join(sentence(base + ': ' + candidate.join(', ')), service, reply))) codes.push(code);
  }
  const identity = sentence(base + (codes.length ? ': ' + codes.join(', ') : ''));
  const complete = join(identity, service, reply);
  if (fits(complete)) return complete;
  const short = join(identity, 'Odborná pomoc, online reklamácia.');
  return fits(short) ? short : fallback;
}

/** Model title: keep the complete model and catalogue codes when they fit.
 * Do not hand a partial OEM list to the generic word truncator. */
export function webModelTitle(headingValue: string, primaryCodes: string[], additionalCodes: string[] = []): string {
  const heading = clean(headingValue);
  const compact = heading.replace(/^(Tonery|Atramentové náplne|Spotrebný materiál) pre /, '$1 ');
  const uniqueCodes = (values: string[]) => [...new Map(values.map(clean).filter(Boolean).map(code => [key(code), code])).values()];
  const primary = uniqueCodes(primaryCodes);
  const combined = uniqueCodes([...primary, ...additionalCodes]);
  const full = (base: string, codes: string[]) => base + (codes.length ? ' – ' + codes.join(', ') : '') + SEO_SITE_SUFFIX;
  for (const codes of [combined, primary]) {
    if (!codes.length) continue;
    for (const base of [heading, compact]) {
      const candidate = full(base, codes);
      if (candidate.length <= SEO_TITLE_LIMIT) return candidate;
    }
  }
  // If the complete list does not fit, retain whole verified codes in
  // catalogue order. Never drop every OEM just because the fourth one is long.
  let best: { title: string; codes: number } | undefined;
  for (const base of [heading, compact]) {
    const selected: string[] = [];
    for (const code of combined) {
      if (full(base, [...selected, code]).length <= SEO_TITLE_LIMIT) selected.push(code);
    }
    if (selected.length && (!best || selected.length > best.codes)) {
      best = { title: full(base, selected), codes: selected.length };
    }
  }
  if (best) return best.title;
  for (const base of [heading, compact]) {
    const candidate = full(base, []);
    if (candidate.length <= SEO_TITLE_LIMIT) return candidate;
  }
  // Prefer the complete printer identity to an optional shop suffix.
  if (compact.length <= SEO_TITLE_LIMIT) return compact;
  // With a very long model name, preserve it rather than spending the
  // remaining characters on the shop suffix.
  return normalizeSeoTitle(compact);
}

/** Visible product summary only. Replace a generated single-model tail with
 * demand-ranked examples from the same assigned list. Preserve the existing
 * identity, yield, warranty, price/availability and shared SEO/feeds. */
export function webProductIntro(product: TmProduct, base: { description: string }): string {
  const original = base.description;
  if (product.product_type_key !== 'compatible') return original;
  const names = discoveryPrinterNames(product);
  if (names.length < 2) return original;
  const match = original.match(/^(.*?\.) Pre ([^.]+)\.$/u);
  if (!match || !names.some(name => key(name) === key(match[2]))) return original;
  const prepared = clean(product.seo_description || '');
  // Do not replace an explicitly authored sentence.
  if (prepared && sentence(prepared) === original) return original;
  const prefix = match[1];
  for (let count = Math.min(2, names.length); count >= 1; count--) {
    const examples = names.slice(0, count);
    const candidate = join(prefix, sentence((names.length > examples.length ? 'Napr. pre ' : 'Pre ') + examples.join(', ')));
    if (fits(candidate)) return candidate;
  }
  return original;
}


// Organic head only: factual commercial value, not Merchant copy or price.
// Authored guides still supply the exact identity; preserve it and prefer one
// verified model to an arbitrarily truncated list.
export function organicProductDescription(product: TmProduct, base: { title: string; description: string }, authored?: string): string {
  const prior = authored || webProductDescription(product, base);
  const benefits = discoveryBenefitFacts([product]);
  const rawName = clean(product.name);
  const core = sentence(rawName.length <= 75 ? rawName : clean(base.title).replace(SEO_SITE_SUFFIX, ""));
  if (!core || !fits(core)) return prior;
  const names = discoveryPrinterNames(product);
  const model = modelClause(core, names.slice(0, 1));
  const restriction = hpPlusModels(product).length ? "Nie pre nepodporované HP+ modely." : "";
  const maxim = benefits.hasMaxim ? `MAXIM garancia, ${DISCOVERY_BENEFITS.warranty_months}-mesačná záruka.` : "";
  const quantity = benefits.hasCompatible ? benefits.quantity.replace("rovnakých kompatibilných kusoch", "rovnakých kusoch") : "";
  const chip = supplierCurrentChipGuarantee(product) ? "Dodávateľ garantuje aktuálny čip." : "";
  return completeDiscoveryDescription(core, [restriction, maxim, model, quantity, chip, simpleCapacity(product), benefits.shipping, "AI Tomáš poradí s výberom."]) || prior;
}
