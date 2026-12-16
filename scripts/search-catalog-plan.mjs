import {addTonerChoices} from './search-catalog-cf217.mjs';
import {addInkChoices, isInkFamily} from './search-catalog-ink.mjs';
import {refineIntent} from './search-catalog-intent.mjs';
import {reviewedGroupCopy} from './search-catalog-reviewed-copy.mjs';
import {assemble, bestseller, bestsellerAd} from './search-catalog-bestsellers.mjs';

const prefix = 'SK | Katalóg | ';
const identity = word => word.toLowerCase().replace(/[-\s]+/g, ' ').trim();

export function groupName(product) {
  const priority = bestseller(product);
  if (priority?.drum) return prefix + 'Brother | DR-2300 | optický valec';
  if (priority?.compare) return prefix + 'HP | CF217 | ' + (priority.model || 'výber tonerov');
  if (priority?.choice) return prefix + 'HP | ' + priority.code + ' | výber náplní';
  if (priority?.series && !priority.set) return prefix + 'HP | ' + priority.code + ' | ' + priority.color.toLowerCase() + ' náplň';
  if (priority) return prefix + product.brand + ' | ' + priority.code + (priority.set ? ' | sada' : ' | čierny toner');
  return standardGroup(product);
}

function standardGroup(product) {
  const family = product.kind === 'ink' ? 'atramentové náplne' : 'tonery';
  const type = product.refurbished ? 'Renovované' : 'Kompatibilné';
  return prefix + product.brand + ' | ' + type + ' ' + (product.isSet ? 'sady – ' : '') + family;
}
export const isCatalogGroup = name => name.startsWith(prefix);

// Keep existing direct keywords in their original group during review. New, unclaimed
// terms can already be submitted with the new ad. Never move a keyword back on re-review.
export function keywordRoute(selection, owned, ads) {
  const existing = new Set(owned.map(r => r.adGroup.name + '\n' + r.adGroupCriterion.keyword.text));
  const routes = new Map();
  for (const [term, p] of selection) {
    const name = groupName(p);
    if (!bestseller(p)?.stage) continue;
    const fallback = standardGroup(p);
    if (!existing.has(fallback + '\n' + term)) continue;
    const rows = ads.filter(r => r.adGroup.name === name && r.adGroupAd.status === 'ENABLED');
    const ad = rows[0]?.adGroupAd;
    if (rows.length !== 1 || ad.policySummary?.approvalStatus !== 'APPROVED' ||
        ad.primaryStatus !== 'ELIGIBLE' || !sameProductAd(ad.ad, searchAd(p, name).ad)) {
      routes.set(term, fallback);
    }
  }
  return (term, p) => routes.get(term) ?? groupName(p);
}

export function sameProductAd(actual, expected) {
  const assets = parts => (parts || []).map(p => (p.pinnedField || 'UNSPECIFIED') + ':' + p.text).sort().join('\n');
  return actual?.finalUrls?.length === 1 && actual.finalUrls[0] === expected.finalUrls[0] &&
    ['headlines', 'descriptions'].every(k => assets(actual.responsiveSearchAd?.[k]) === assets(expected.responsiveSearchAd[k]));
}

export function selectKeywords(products, reserved = []) {
  const taken = new Set(reserved.map(identity));
  const alternatives = new Map();
  for (const product of products) {
    for (const term of product.terms) {
      if (!alternatives.has(term)) alternatives.set(term, []);
      alternatives.get(term).push(product);
    }
  }
  const choices = new Map();
  for (const p of products) {
    const terms = p.terms.filter(term => {
      if (isInkFamily(term) || taken.has(identity(term))) return false;
      const peers = alternatives.get(term);
      // A printer series alone must not arbitrarily pick a colour or a bundle.
      return peers.every(x => x.color === p.color && x.isSet === p.isSet && x.kind === p.kind);
    });
    choices.set(p.id, terms);
  }
  const owner = new Map();
  const ordered = [...products].sort((a, b) => choices.get(a.id).length - choices.get(b.id).length);
  // One exact term per product, avoiding duplicate auctions and preserving unambiguous queries.
  function assign(product, visited) {
    for (const term of choices.get(product.id)) {
      if (visited.has(term)) continue;
      visited.add(term);
      const current = owner.get(term);
      if (!current || assign(current, visited)) {
        owner.set(term, product);
        return true;
      }
    }
    return false;
  }
  for (const p of ordered) assign(p, new Set());
  const assigned = new Set([...owner.keys(), ...reserved].map(identity));
  for (const product of products) {
    for (const term of bestseller(product)?.queries || []) {
      if (!assigned.has(identity(term))) {
        owner.set(term, product);
        assigned.add(identity(term));
      }
    }
  }
  refineIntent(products, owner, alternatives, assigned, identity);
  addInkChoices(products, owner, assigned, identity);
  addTonerChoices(products, owner, assigned, identity);
  return owner;
}

export function searchAd(product, group) {
  const priority = bestseller(product);
  const copy = reviewedGroupCopy[groupName(product)];
  if (priority && copy) return assemble(product, group, {...copy, pinDescription:true});
  if (priority) return bestsellerAd(product, group, priority);
  const {brand, isSet, refurbished} = product;
  const ink = product.kind === 'ink';
  const type = refurbished ? 'Renovované' : 'Kompatibilné';
  const noun = ink ? 'atramentové náplne' : 'tonery';
  const headline = isSet ? (ink ? 'Sady atramentových náplní' : 'Sady tonerov')
    : ink ? 'Atramentové náplne' : 'Tonery';
  const title = isSet ? 'sady' : ink ? 'náplne' : 'tonery';
  const catalog = new URL('https://www.tonerymaxim.sk/produkty');
  catalog.searchParams.set('brand', brand);
  catalog.searchParams.set('type', refurbished ? 'renovated' : 'compatible');
  catalog.searchParams.set('category', ink ? 'atramentove-naplne' : 'tonery');
  if (copy) {
    if (isSet) catalog.searchParams.set('s', 'sada');
    return assemble({...product, url:catalog.href}, group, {...copy, pinDescription:true});
  }
  const brandHeadline = (headline + ' pre ' + brand).length <= 30
    ? headline + ' pre ' + brand : 'Náplne pre ' + brand;
  const typedTitle = type + ' ' + title;
  const typedBrand = typedTitle + ' pre ' + brand;
  const firstHeadline = typedBrand.length <= 30 ? typedBrand : typedTitle;
  const secondHeadline = firstHeadline === typedTitle ? null : typedTitle;
  const headlines = [
    firstHeadline, ...(secondHeadline ? [secondHeadline] : []), brandHeadline, 'ToneryMAXIM.sk', 'Doprava zdarma od 29 €',
    'Vyberte podľa modelu tlačiarne', 'Overte si kód náplne', 'Doručenie aj do boxu',
    isSet ? 'Vyberte si sadu kaziet' : 'Vyberte si správnu farbu',
  ];
  const what = isSet ? (ink ? 'sadu atramentových náplní' : 'sadu tonerov')
    : ink ? 'atramentovú náplň' : 'toner';
  const descriptions = [
    `Hľadáte ${what} pre tlačiareň ${brand}? Vyberte si podľa kódu na kazete.`,
    isSet ? `${type} sady pre tlačiarne ${brand}. Overte si farby a počet kaziet v balení.`
      : `${type} ${noun} pre tlačiarne ${brand}. Overte si farbu a dostupnosť.`,
    'Pri objednávke od 29 € po zľavách máte dopravu zdarma. Vyberte si kuriéra alebo box.',
    'Na ToneryMAXIM.sk si pred objednaním skontrolujete cenu aj modely tlačiarní.',
  ];
  for (const [parts, max] of [[headlines, 30], [descriptions, 90]]) {
    if (new Set(parts).size !== parts.length || parts.some(s => [...s].length > max)) {
      throw new Error('Duplicate or oversized Search text for ' + groupName(product));
    }
  }
  return {adGroup: group, status: 'ENABLED', ad: {finalUrls: [catalog.href], responsiveSearchAd: {
    headlines: headlines.map(text => text === firstHeadline || text === secondHeadline ? {text, pinnedField:'HEADLINE_1'} : {text}),
    descriptions: descriptions.map(text => ({text})),
  }}};
}
