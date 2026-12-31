import type { TmProduct } from './tm-products-cache.ts';
import { ranges, rangeFor, type Range } from './colour-toner-ranges.ts';
import { colourYields } from './product-information.ts';
import { chipEvidence } from './product-chip.ts';
import { catalogOfferAvailability } from './product-availability.ts';
import { displayOemCodes } from './catalog-offer-facts.ts';
import { parsePageYieldValue } from './ai-page-yield.ts';

const pages = new Intl.NumberFormat('sk-SK');
const euros = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' });
const normalized = (name: string) => name.toLowerCase().replace(/[\s-]/g, '');
const models = (p: TmProduct): string[] => Array.isArray(p.compatible_printers)
  ? p.compatible_printers.filter((v: unknown) => typeof v === 'string').map(normalized).filter(Boolean) : [];
function supports(p: TmProduct, required: string[]) {
  const names = models(p);
  return required.every(m => names.includes(m));
}
const index = new WeakMap<TmProduct[], Map<number, TmProduct>>();
function selectedProducts(products: TmProduct[]) {
  let selected = index.get(products);
  if (!selected) {
    selected = new Map();
    for (const p of products) if (rangeFor(p)) selected.set(Number(p.id), p);
    index.set(products, selected);
  }
  return selected;
}

function offer(p: TmProduct) {
  const availability = catalogOfferAvailability(p);
  const price = Number(p.price);
  if (!p.slug || !(price > 0) || !Number.isFinite(price) ||
      !['in_stock', 'backorder'].includes(availability)) return;
  const chip = chipEvidence(p);
  return {
    id: Number(p.id), href: '/produkt/' + encodeURIComponent(p.slug), price: euros.format(price),
    stock: availability === 'in_stock' ? 'Skladom' : 'Na objednávku',
    chip: chip.value === 'S čipom' && !chip.limitation ? 'S čipom' : '',
  };
}

function option(range: Range, selected: Map<number, TmProduct>, required: string[]) {
  const set = selected.get(range.setId);
  if (!set || !required.length || !supports(set, required)) return;
  const pack = offer(set);
  if (!pack) return;
  const yields = colourYields(String(set.capacity || ''), displayOemCodes(set).split(/[,;|\s]+/), set);
  if (yields.length !== 4) return;
  const rows = [];
  for (const [id, , code] of range.parts) {
    const p = selected.get(id);
    const y = yields.find(row => row.code?.toUpperCase() === code);
    if (!p || !y || p.color !== y.name || !supports(p, required)) return;
    const item = offer(p);
    const count = parsePageYieldValue(p.capacity);
    if (!item || !count || count !== parsePageYieldValue(y.pages)) return;
    if (pack.stock === 'Skladom' && item.stock !== 'Skladom') return;
    rows.push({ ...item, code, colour: y.name, yield: pages.format(count),
      perThousand: euros.format(Number(p.price) * 1000 / count) });
  }
  const capacity = /(?:H|X|XL)$/.test(range.series) ? 'Vysoká kapacita'
    : range.series === 'TN-423' ? '' : 'Štandardná kapacita';
  return { ...pack, capacity, rows, series: range.series, brand: range.brand, family: range.family };
}

// Use the current catalogue generation and exact device suffixes. A filtered page
// cannot introduce items from another category or claim a missing compatibility.
export function colourGuide(products: TmProduct[], current: TmProduct | string) {
  const printer = typeof current === 'string' ? current : '';
  const own = typeof current === 'string' ? undefined : rangeFor(current);
  if (!printer && !own) return;
  const selected = selectedProducts(products);
  if (!selected.size) return;
  const required = typeof current === 'string' ? [normalized(current)] : models(current);
  const options = ranges.filter(r => (!own || r.family === own.family) && selected.has(r.setId))
    .map(r => option(r, selected, required)).filter(o => !!o);
  if (!options.length || new Set(options.map(o => o.family)).size > 1) return;
  const series = options.map(o => o.series).join(' alebo ');
  if (printer) return {
    options, printer, currentId: 0,
    title: 'Tonery pre ' + printer + ' – ' + options.map(o => o.series).join(' a '),
    description: 'Kompatibilné tonery ' + series + ' pre ' + printer +
      '. Porovnajte farby, sady CMYK, výťažnosť a cenu za 1 000 strán.',
  };
  if (typeof current === 'string' || !own) return;
  const active = options.find(o => o.id === own.setId);
  if (!active) return;
  const currentId = Number(current.id);
  const row = active.rows.find(r => r.id === currentId);
  const product = own.brand + ' ' + own.series;
  const label = row ? own.brand + ' ' + row.code + (own.brand === 'HP' ? ' (' + own.series + ')' : '') : product;
  const title = row ? label + ' – kompatibilný toner, ' + row.colour.toLowerCase() + ' farba'
    : label + ' – kompatibilná sada tonerov CMYK (4 ks)';
  const colourYieldsMatch = active.rows.slice(1).every(r => r.yield === active.rows[1].yield);
  const description = row
    ? label + ', ' + row.colour.toLowerCase() + ' farba. Výťažnosť ' + row.yield +
      ' strán. Porovnajte cenu za 1 000 strán a overte si model tlačiarne alebo vyberte sadu CMYK.'
    : 'Kompatibilná sada ' + product + ' obsahuje 4 tonery CMYK. ' +
      (colourYieldsMatch ? 'Výťažnosť čiernej je ' + active.rows[0].yield + ' strán, každej farby ' +
        active.rows[1].yield + ' strán. ' : '') + 'Overte si model tlačiarne.';
  return { options, printer, currentId, title, description };
}
export type ColourGuide = NonNullable<ReturnType<typeof colourGuide>>;
