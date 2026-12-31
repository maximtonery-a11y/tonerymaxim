import { candidateProfile, modelRestriction } from './product-alternatives.ts';
import { chipVariant, displayChip } from './product-chip.ts';
import { colourYields } from './product-information.ts';
import { isAvailableNow } from './product-availability.ts';
import { purchaseHint } from './purchase-options.ts';
import type { TmProduct } from './tm-products-cache.ts';

type Profile = ReturnType<typeof candidateProfile>;
type Colour = 'cmyk' | 'black' | 'cyan' | 'magenta' | 'yellow';
type Offer = { p: TmProduct; profile: Profile; colour: Colour; cents: number; pages: number[]; basis: 'pages' | 'ml'; order: number };
export type VariantCInfo = {
  groupKey: string; groupTitle: string; count: number;
  badge?: string; title?: string; text?: string; verifyModel?: boolean;
  recommendedGroup?: boolean; unitPrice?: string;
};
const types = new Set(['compatible', 'renovated']);
const whole = new Intl.NumberFormat('sk-SK');
const euro = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' });
const colours: Record<string, Colour> = { cmyk:'cmyk', cierna:'black', black:'black', bk:'black', azurova:'cyan', cyan:'cyan', purpurova:'magenta', magenta:'magenta', zlta:'yellow', yellow:'yellow' };
const colourOrder: Colour[] = ['cmyk','black','cyan','magenta','yellow'];
const labels: Record<Colour, string> = { cmyk:'Kompletné sady CMYK (4 tonery)', black:'Čierne tonery', cyan:'Azúrové tonery', magenta:'Purpurové tonery', yellow:'Žlté tonery' };
const fold = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const sharesModel = (a: Offer, b: Offer) => [...a.profile.models].some(key => b.profile.models.has(key));
const sameCoverage = (a: Offer,b: Offer) => !modelRestriction(a.profile,b.profile) && !modelRestriction(b.profile,a.profile);
const chipKey = (a: Offer) => displayChip(a.p)?.key || '';
const sameChip = (a: Offer,b: Offer) => chipKey(a) === chipKey(b);
const stocked = (a: Offer) => isAvailableNow(a.p);
const price = (p: TmProduct) => Math.round(Number(p.price)*100);

// A family key never widens the search results or implies compatible printers.
// HP capacity suffixes are intentionally normalized here only for presentation.
function series(profile: Profile) {
  const { brand, code, family } = profile;
  if (brand === 'HP') { const match=code.match(/^((?:cf|ce|cc|cb|w|q)\d+)(?:a|x|xl|xxl)$/); if (match) return match[1]; }
  return family.split(':')[0];
}
function offer(p: TmProduct, order: number): Offer | undefined {
  if (!types.has(p.product_type_key) || !p.sku || !p.slug || p.purchasable === false || p.is_purchasable === false ||
      !Number.isSafeInteger(price(p)) || price(p) <= 0 ||
      !/toner|atrament|ink|náplň|kazeta/i.test(String(p.name)) || chipVariant(p)?.key !== 'ready-chip' ||
      /xerox|\b(?:EEU|WEU)\b|norma|región|bez čipu|hatona/i.test(String(p.name))) return;
  const profile = candidateProfile(p);
  const colour = colours[fold(profile.color)];
  if (!profile.brand || !profile.code || !profile.family || !['toner','ink'].includes(profile.kind) || profile.extras ||
      profile.incomplete || !profile.models.size || !colour ||
      !(profile.size === 1 && colour !== 'cmyk' || profile.size === 4 && colour === 'cmyk')) return;
  let pages: number[] = [];
  let basis: Offer['basis'] = 'pages';
  if (profile.size === 1 && profile.pages) pages = [profile.pages];
  if (profile.size === 1 && !profile.pages && profile.ml && profile.ml>0) { pages=[profile.ml]; basis='ml'; }
  if (profile.size === 4) {
    // All four independently specified yields are required. No summed or guessed yield.
    const ys = colourYields(profile.capacity, []);
    if (ys.length === 4) {
      const byColour = ['black','cyan','magenta','yellow'].map(k => Number(ys.find(y => y.key === k)?.pages.replace(/\s/g,'')));
      if (byColour.every(y => Number.isSafeInteger(y) && y > 0)) pages = byColour;
    }
  }
  return { p, profile, colour, cents:price(p), pages, basis, order };
}
function cheaperPerPage(a: Offer,b: Offer) {
  return a.basis === b.basis && a.pages.length > 0 && a.pages.length === b.pages.length &&
    a.pages.every((n,i) => a.cents * b.pages[i] < b.cents * n);
}
function dominates(a: Offer,b: Offer) {
  return cheaperPerPage(a,b) && (a.colour !== 'cmyk' || sameCoverage(a,b) && sameChip(a,b) && Boolean(chipKey(a)));
}
function deltaText(a: Offer,b: Offer) {
  const n = a.cents-b.cents;
  return n > 0 ? 'Len o '+euro.format(n/100)+' navyše' : n < 0 ? 'O '+euro.format(-n/100)+' lacnejšie' : 'Za rovnakú cenu';
}
function recommendation(a: Offer, rows: Offer[]): Partial<VariantCInfo> | undefined {
  if (!stocked(a) || !a.pages.length || rows.some(b=>stocked(b) && (!b.pages.length || b.basis!==a.basis))) return;
  const others = rows.filter(b => b !== a && b.basis===a.basis && b.pages.length === a.pages.length && sharesModel(a,b));
  // A set must beat every stocked comparable alternative on all 4 colours.
  // For singles, unknown/partial coverage receives a factual price/page tag only.
  const comparable = others.filter(b => a.colour !== 'cmyk' || sameCoverage(a,b) && sameChip(a,b) && Boolean(chipKey(a)));
  if (!comparable.length || comparable.some(b => stocked(b) && !dominates(a,b)) ||
      (a.colour === 'cmyk' && others.some(b => stocked(b) && !comparable.includes(b)))) return;
  const ref = comparable.filter(b => dominates(a,b)).sort((x,y) => x.pages[0]-y.pages[0] || x.cents-y.cents)[0];
  const limited = comparable.some(b => !sameCoverage(a,b) || !sameChip(a,b) || !chipKey(a));
  const onlyStock = comparable.every(b => !stocked(b));
  const betterUnavailable = comparable.some(b => !stocked(b) && dominates(b,a));
  if (betterUnavailable) return {badge:"VÝHODNÁ VOĽBA SKLADOM",title:onlyStock?"Dostupná skladová varianta":"Najnižšie náklady zo skladových variantov",text:"Rýchla expedícia bez čakania na naskladnenie.",verifyModel:limited};
  if (!ref) return;
  if (a.colour === 'cmyk') {
    const gains = a.pages.map((y,i) => y-ref.pages[i]);
    if (gains.every(n => n > 0)) {
      const text = gains[1]===gains[2] && gains[2]===gains[3]
        ? 'Čierna +'+whole.format(gains[0])+' · každá farba +'+whole.format(gains[1])+' strán'
        : 'Čierna +'+whole.format(gains[0])+' · C +'+whole.format(gains[1])+' · M +'+whole.format(gains[2])+' · Y +'+whole.format(gains[3])+' strán';
      return {badge:'NAJVÝHODNEJŠIA SADA',title:deltaText(a,ref),text};
    }
    return {badge:'NAJVÝHODNEJŠIA SADA SKLADOM',title:'Nižšie náklady na každú farbu',text:'Porovnanie deklarovanej výťažnosti všetkých 4 tonerov.'};
  }
  const gain = a.pages[0]-ref.pages[0];
  const saving = Math.floor((1-a.cents*ref.pages[0]/(ref.cents*a.pages[0]))*100+1e-8);
  const badge = limited ? (a.basis==='ml'?'NAJNIŽŠIA CENA / ML':'NAJNIŽŠIA CENA / STR.') : 'NAJVÝHODNEJŠÍ';
  return {badge, title:gain>0?'O '+whole.format(gain)+(a.basis==='ml'?' ml viac · ':' strán viac · ')+deltaText(a,ref).toLocaleLowerCase('sk'):deltaText(a,ref),
    text:(saving>0?'O '+saving+' % nižšie náklady':'Nižšie náklady')+(a.basis==='ml'?' na ml':' na stranu')+' oproti '+ref.profile.code.toUpperCase()+(limited ? '.' : ''),
    verifyModel:limited};
}
function orderedColour(rows: Offer[]) {
  // Availability wins, even if the out-of-stock offer would be cheaper per page.
  // Unknown yields must not receive a made-up ranking. Preserve them after known
  // comparable offers in the same availability class. Sets use Pareto dominance.
  const order: Offer[] = [];
  for (const stock of [true,false]) {
    const remaining = rows.filter(a => stocked(a)===stock);
    while (remaining.length) {
      let best = remaining[0];
      if (best.colour==='cmyk') {
        // Select a non-dominated offer, preserving original order for trade-offs.
        best = remaining.find(a => !remaining.some(b => b!==a && dominates(b,a))) || best;
      } else {
        for (const a of remaining) if (a.pages[0] && (!best.pages[0] || cheaperPerPage(a,best))) best=a;
      }
      order.push(best);
      remaining.splice(remaining.indexOf(best),1);
    }
  }
  return order;
}

/** Presentation order only. The existing matcher determines which products are
 * returned, in particular exact OEM/SKU, chip, model and stock filters. Group
 * only same-type, same brand/series/material/pack-size and overlapping printer
 * models. Other search results keep their original positions. */
export function catalogVariantC<T extends TmProduct>(products: T[], manualSort = false, preservePackOrder = false): { products: T[]; info: Map<TmProduct,VariantCInfo> } {
  const info = new Map<TmProduct,VariantCInfo>();
  if (manualSort || products.length < 2) return {products,info};
  const buckets = new Map<string, Offer[][]>();
  for (const [i,p] of products.entries()) {
    const a=offer(p,i);
    if (!a) continue;
    const key=[p.product_type_key,a.profile.brand,series(a.profile),a.profile.kind,a.profile.slot,preservePackOrder ? a.profile.size : '',a.basis].join('|');
    const groups=buckets.get(key)||[];
    const group=groups.find(g => g.every(b => sharesModel(a,b)));
    if (group) group.push(a); else groups.push([a]);
    buckets.set(key,groups);
  }
  const ordered=[...products];
  for (const [key,groups] of buckets) for (const group of groups) {
    if (group.length < 2) continue;
    const slots=group.map(a=>a.order).sort((a,b)=>a-b);
    const sorted: Offer[]=[];
    for (const colour of colourOrder) {
      const subset=group.filter(a=>a.colour===colour);
      if (!subset.length) continue;
      const rows=orderedColour(subset);
      const winner=recommendation(rows[0],rows);
      const groupKey=key+'|'+slots[0]+'|'+colour;
      for (const [i,row] of rows.entries()) {
        info.set(row.p,{groupKey,groupTitle:row.profile.kind==='ink'?labels[colour].replace('tonery','náplne').replace('4 tonery','4 náplne'):labels[colour],count:rows.length,recommendedGroup:Boolean(winner),unitPrice:row.basis==='ml' && row.pages[0] ? euro.format(row.cents/100/row.pages[0])+' / ml' : undefined,...(i===0?winner:{})});
        sorted.push(row);
      }
    }
    slots.forEach((slot,i)=>{ ordered[slot]=sorted[i].p as T; });
  }
  return {products:ordered,info};
}
export function catalogVariantHint(p: TmProduct, peers: Iterable<TmProduct>, info?: VariantCInfo) {
  if (info?.badge) return undefined;
  const hint=purchaseHint(p,peers);
  return info?.recommendedGroup && !hint?.stockAlternative ? undefined : hint;
}

