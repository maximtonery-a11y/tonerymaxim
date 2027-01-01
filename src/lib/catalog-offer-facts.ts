import { chipEvidence, hpPlusRestriction, supplierCurrentChipGuarantee } from './product-chip.ts';
import { colourYields } from './product-information.ts';
import { productOemIdentityValue } from './catalog-query.ts';
import { stripHtml, type TmProduct } from './tm-products-cache.ts';

function field(value: unknown, limit: number) {
  if (!value) return '';
  const text = String(value);
  const raw = (/[<&]/.test(text) ? stripHtml(text) : text).replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim();
  return raw.length <= limit && !/^(?:-|n\/a|null|undefined|neuveden[éáý])$/iu.test(raw) ? raw : '';
}

// Woo may project the same OEM list in value, values and options. Preserve
// the first list verbatim (including spaces in codes) only for exact repeats.
// Do not change the separate lookup index or infer codes from the product name.
export function displayOemCodes(product: TmProduct) {
  const raw = productOemIdentityValue(product).trim();
  if (!raw || raw.length > 5000) return raw;
  const tokens = [...raw.matchAll(/[^,;|\s]+/g)];
  for (let n = 1; n <= tokens.length / 2; n++) {
    if (tokens.length % n || tokens[n][0] !== tokens[0][0]) continue;
    if (tokens.every((token, i) => token[0] === tokens[i % n][0])) {
      const last = tokens[n - 1];
      return raw.slice(0, last.index! + last[0].length);
    }
  }
  return raw;
}

export function packContents(product: TmProduct) {
  const capacity = field(product.capacity, 300);
  if (!capacity || !/\b(?:CMYK)\b/i.test(String(product.color || product.name || '')) ||
      !/\b(?:sada|set|multipack)\b/i.test(String(product.name || '')) || /valec|valcov|drum|odpadov|p[aá]ska/i.test(String(product.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) return '';
  const codes = displayOemCodes(product).split(/[,;|\s]+/).filter(Boolean);
  const rows = colourYields(capacity, codes, product);
  if (rows.length !== 4 || rows.some(row => !row.code) || new Set(rows.map(row => row.code)).size !== 4) return '';
  return rows.map(row => row.name + ' ' + row.code + ' (' + row.pages + ' strán)').join('; ');
}


// Only names declared by this product, never printer names borrowed from a
// sibling SKU, a different capacity or a search query. Keep complete suffixes.
export function catalogPrinterNames(product: TmProduct): string[] {
  const values = Array.isArray(product.compatible_printers) ? product.compatible_printers : [];
  const names = new Map<string, string>();
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const name = field(value, 200);
    if (name && !/^0+$/.test(name) && !names.has(name.toLocaleLowerCase('sk'))) names.set(name.toLocaleLowerCase('sk'), name);
  }
  return [...names.values()];
}

export function catalogPrinterList(product: TmProduct, max = 1800, count = Infinity): string {
  const names: string[] = [];
  let length = 0;
  for (const name of catalogPrinterNames(product)) {
    if (names.length >= count || length + name.length + (names.length ? 2 : 0) > max) break;
    names.push(name);
    length += name.length + (names.length > 1 ? 2 : 0);
  }
  return names.join(', ');
}

export function catalogPrinterSentence(product: TmProduct, max = 1800, count = Infinity): string {
  const names = catalogPrinterList(product, max, count);
  if (!names) return '';
  // "Medzi uvedené" also makes a bounded list honest. HP+ restrictions are
  // separate product facts, not an unconditional chip/firmware guarantee.
  return 'Medzi uvedené modely tlačiarní patria: ' + names + '.';
}

// Reference codes describe compatibility. Never use them as the alternative's MPN.
export function offerFacts(product: TmProduct) {
  const facts: { name: string; value: string }[] = [];
  if (!['compatible', 'renovated', 'original'].includes(product.product_type_key)) return facts;
  const add = (name: string, value: string) => { if (value) facts.push({name, value}); };
  const oem = field(displayOemCodes(product), 400);
  add(product.product_type_key === 'original' ? 'Označenie kazety alebo dielu' : 'Nahrádza OEM', oem);
  add('Kapacita', field(product.capacity, 300));
  const chip = chipEvidence(product);
  add('Čip', field(chip.value, 100));
  add('Verzia čipu', supplierCurrentChipGuarantee(product));
  add('Obmedzenie čipu', field(chip.limitation, 100));
  add('HP+', hpPlusRestriction(product));
  add('Obsah sady', packContents(product));
  add(product.maxim_guarantee_version ? 'MAXIM záruka' : 'Záruka', field(product.warranty, 100));
  add('Modely tlačiarní', catalogPrinterList(product));
  return facts;
}

export function offerSummary(product: TmProduct) {
  return offerFacts(product).map(({name, value}) => name + ': ' + value + '.').join(' ');
}
