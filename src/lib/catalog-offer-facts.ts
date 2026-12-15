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

// Reference codes describe compatibility. Never use them as the alternative's MPN.
export function offerFacts(product: TmProduct) {
  const facts: { name: string; value: string }[] = [];
  if (!['compatible', 'renovated', 'original'].includes(product.product_type_key)) return facts;
  const add = (name: string, value: string) => { if (value) facts.push({name, value}); };
  const oem = field(displayOemCodes(product), 400);
  add(product.product_type_key === 'original' ? 'Označenie kazety alebo dielu' : 'Nahrádza OEM', oem);
  add('Kapacita', field(product.capacity, 300));
  add('Čip', field(product.catalog_chip, 100));
  add('Záruka', field(product.warranty, 100));
  return facts;
}

export function offerSummary(product: TmProduct) {
  return offerFacts(product).map(({name, value}) => name + ': ' + value + '.').join(' ');
}
