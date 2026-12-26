import { entitySlug, printerEntities, type PrinterEntity, type TmProduct } from './seo-catalog.ts';
import { isPrinterSupply } from './printer-offers.ts';

export type PrinterBadge = {
  code: string;
  name: string;
  variants: PrinterEntity[];
  common?: PrinterEntity;
};
const key = (s: string) => s.toUpperCase().replace(/[\s\-‐‑–]/g, '');
const equipment = /(?:D[2-9]T|[DFNTW])+$/i;
const cache = new WeakMap<TmProduct[], ReturnType<typeof indexBadges>>();

// Use complete model numbers from printer assignments only. A shorter panel
// label is a lookup key, never a new Woo product or an inferred OEM number.
export function indexBadges(printers: PrinterEntity[]) {
  const full = new Set<string>();
  const partialNumbers = new Set<string>();
  const groups = new Map<string, PrinterEntity[]>();
  const names = new Map<string, PrinterBadge>();
  const byModel = new Map<string, PrinterEntity>();
  const byProduct = new Map<string, PrinterEntity[]>();
  const byQuery = new Map<string, PrinterBadge[]>();
  for (const printer of printers) {
    const code = printer.name.split(/\s+/).at(-1)!;
    const token = key(code);
    full.add(token);
    for (let i = 1; i < token.length; i++) {
      if (/\d/.test(token[i]) && /\d/.test(token[i - 1])) partialNumbers.add(token.slice(0, i));
    }
    const part = /^([a-z]{1,6}-?[a-z]{0,3}\d{3,6})([a-z][a-z0-9]{0,9})$/i.exec(code);
    if (!part) continue;
    // Keep every digit. Only consider splits before equipment letters, never
    // inside a number or a tray count. Include every sibling at that split.
    for (let n = 0; n < part[2].length; n++) {
      const suffix = part[2].slice(n);
      if (!/^[a-z]/i.test(suffix) || /\d/.test(part[2].slice(0, n))) continue;
      const prefix = key(part[1] + part[2].slice(0, n));
      const siblings = groups.get(prefix) || [];
      siblings.push(printer);
      groups.set(prefix, siblings);
    }
  }
  for (const [prefix, variants] of groups) {
    if (full.has(prefix) || partialNumbers.has(prefix) || variants.length < 2) continue;
    const first = variants[0];
    const code = first.name.split(/\s+/).at(-1)!;
    const short = code.replace(equipment, '');
    // Prefer a complete model stem before equipment letters. For other
    // suffixes accept a number only if distinct letter variants start there.
    const tokens = variants.map((v) => v.name.split(/\s+/).at(-1)!);
    const standard = tokens.every((t) => key(t.replace(equipment, '')) === prefix);
    const endings = tokens.map((t) => key(t).slice(prefix.length));
    const distinct = new Set(endings.map((s) => s[0])).size > 1 && endings.every((s) => /^[A-Z]+$/.test(s));
    if (!standard && !/\d$/.test(prefix)) continue;
    const badge = standard ? short : code.slice(0, prefix.length + (code.includes('-') ? 1 : 0));
    const name = first.name.slice(0, -code.length) + badge;
    const sameSeries = variants.every(
      (v) =>
        v.brand.slug === first.brand.slug &&
        key(v.name.slice(0, v.name.lastIndexOf(' '))) ===
          key(first.name.slice(0, first.name.lastIndexOf(' '))),
    );
    if (!sameSeries || new Set(variants.map((v) => key(v.name))).size !== variants.length) continue;
    const entry: PrinterBadge = { code: badge, name, variants };
    const products = first.products.filter(isPrinterSupply);
    const ids = new Set(products.map((p) => String(p.id)));
    const restricted = first.brand.slug === 'hp' && tokens.some((t) => /e$/i.test(t));
    if (
      (standard || distinct) &&
      !restricted &&
      products.length &&
      ids.size === products.length &&
      products.every((p) => p.id) &&
      variants.every((v) => {
        const offers = v.products.filter(isPrinterSupply);
        return (
          offers.length === ids.size &&
          new Set(offers.map((p) => String(p.id))).size === ids.size &&
          offers.every(
            (p) => ids.has(String(p.id)) && (p.compatible_printers || p.printers || []).includes(v.name),
          )
        );
      })
    ) {
      entry.common = { name, brand: first.brand, slug: entitySlug(name), products };
      byModel.set(first.brand.slug + '/' + entry.common.slug, entry.common);
      for (const id of ids) {
        const list = byProduct.get(id) || [];
        list.push(entry.common);
        byProduct.set(id, list);
      }
    }
    names.set(prefix, entry);
    for (const query of new Set(
      [badge, first.brand.name + ' ' + badge, name, name.slice(first.brand.name.length)].map(key),
    )) {
      const choices = byQuery.get(query) || [];
      choices.push(entry);
      byQuery.set(query, choices);
    }
  }
  return { names, byModel, byProduct, byQuery };
}

export function printerBadges(products: TmProduct[]) {
  let index = cache.get(products);
  if (!index) {
    index = indexBadges(printerEntities(products));
    cache.set(products, index);
  }
  return index;
}

export function printedPrinter(products: TmProduct[], query: string) {
  const badges = printerBadges(products).byQuery.get(key(query));
  return badges?.length === 1 ? badges[0] : undefined;
}
