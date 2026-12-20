import {reviewedOffer, reviewedCopy} from './search-catalog-cf217.mjs';
import {inkOffer, inkCopy} from './search-catalog-ink.mjs';
import {reviewedCatalogCopy} from './search-catalog-reviewed-copy.mjs';
// Only use this copy for the verified paid offer. A renamed or recycled SKU falls back to catalog copy.
const offers = {
  '37617': {
    slug: 'hp-cf226a-kompatibilny-toner', code: 'CF226A', name: '26A',
    models: ['LaserJet Pro M402dn', 'LaserJet Pro M402dw'], pages: '3 100',
    stage: true, headline: 'Kompatibilný toner HP CF226A', queries: ['toner hp 26a', 'toner hp cf226a pre m402dn'],
  },
  '37717': {
    slug: 'hp-w1350a-135a-kompatibilny-toner', code: 'W1350A', name: '135A',
    models: ['LaserJet M207dw', 'LaserJet M209dw'], pages: '1 100',
    stage: true, excludePlus: true, queries: ['hp w1350a', 'toner hp 135a pre m207dw'],
  },
  '39951': {
    slug: 'hp-w1420a-no-142a-kompatibilny-toner', code: 'W1420A', name: '142A',
    models: ['LaserJet M110w', 'LaserJet M109w'], pages: '950',
    stage: true, excludePlus: true, queries: ['hp w1420a', 'toner hp 142a pre m110w'],
  },
  '37649': {
    slug: 'hp-cf244a-44a-kompatibilny-toner', code: 'CF244A', name: '44A',
    models: ['LaserJet Pro M15a', 'LaserJet Pro M15w'], pages: '1 000',
    queries: ['čierny toner hp 44a', 'toner cf244a pre hp m15w'],
  },
  '39953': {
    slug: 'hp-cf244x-no-44x-kompatibilny-toner', code: 'CF244X', name: '44X',
    models: ['LaserJet Pro M15a', 'LaserJet Pro M15w'], pages: '2 000',
    queries: ['čierny toner hp 44x', 'toner cf244x pre hp m15w'],
  },
  '37662': {
    slug: 'hp-w1106a-106a-kompatibilny-toner', code: 'W1106A', name: '106A',
    models: ['Laser 107a', 'Laser 107w'], pages: '1 000',
    queries: ['čierny toner w1106a', 'toner hp 106a pre laser 107w', 'hp laser mfp 135a toner'],
  },
  '37716': {
    slug: 'hp-w1106x-106x-kompatibilny-toner', code: 'W1106X', name: '106X',
    models: ['Laser 107a', 'Laser 107w'], pages: '3 000',
    queries: ['čierny toner w1106x', 'toner hp 106x pre laser 107w'],
  },
  '37510': {
    slug: 'brother-tn-423bk-cierny-kompatibilny-toner', code: 'TN-423BK',
    models: ['HL-L8260CDW', 'DCP-L8410CDW'], pages: '6 500',
    queries: ['čierny toner tn423bk', 'toner brother tn423bk čierny'],
  },
  '44043': {
    slug: 'brother-tn-2320-kompatibilny-toner', code: 'TN-2320',
    models: ['DCP-L2500D', 'DCP-L2520DW'], pages: '2 600',
    queries: ['čierny toner tn2320', 'toner tn2320 pre brother dcp l2500d'],
  },
  '43977': {
    slug: 'canon-crg-728-kompatibilny-toner', code: 'CRG-728',
    models: ['i-SENSYS FAX-L150', 'i-SENSYS FAX-L170'], pages: '2 100',
    queries: ['čierny toner crg728', 'toner canon 728 pre fax l150'],
  },
  '43851': {
    slug: 'canon-crg-057h-kompatibilny-toner', code: 'CRG-057H',
    models: ['i-SENSYS LBP223dw', 'i-SENSYS LBP226dw'], pages: '10 000',
    queries: ['čierny toner crg057h', 'toner canon 057h pre lbp223dw'],
  },
  '51892': {
    slug: 'brother-tn-247-cmyk-kompatibilna-sada-tonerov', code: 'TN-247', set: true,
    models: ['DCP-L3510CDW', 'DCP-L3550CDW'], highlight: 'Štyri farby v jednom balení',
    details: 'V sade je čierny, azúrový, purpurový a žltý toner. Každú kazetu vymeníte zvlášť.',
    summary: 'Kompatibilná sada štyroch tonerov TN-247 pre farebné tlačiarne Brother.',
    queries: ['sada štyroch tonerov brother tn247', 'sada tonerov tn247 cmyk'],
  },
  '51897': {
    slug: 'brother-tn-423-cmyk-kompatibilna-sada-tonerov', code: 'TN-423', set: true,
    models: ['HL-L8260CDW', 'DCP-L8410CDW'], highlight: 'Štyri tonery v jednom balení',
    details: 'V sade je čierny, azúrový, purpurový a žltý toner. Každú kazetu vymeníte zvlášť.',
    summary: 'Kompatibilná sada štyroch tonerov TN-423 pre farebné tlačiarne Brother.',
    queries: ['sada štyroch tonerov brother tn423', 'sada tonerov tn423 cmyk'],
  },
  '53008': {
    slug: 'epson-26xl-5-farebna-kompatibilna-sada-atramentovych-naplni-5-ks', code: '26XL', set: true,
    models: ['Expression Premium XP-510', 'Expression Premium XP-520'], highlight: 'Päť náplní v jednom balení',
    details: 'Jedným balením doplníte päť atramentových náplní do tlačiarne Epson Expression Premium.',
    summary: 'Kompatibilná sada 26XL obsahuje päť atramentových náplní pre tlačiarne Epson.',
    queries: ['sada piatich náplní epson 26xl', 'epson 26xl sada 5 kaziet'],
  },
};

export function bestseller(product) {
  const reviewed = reviewedOffer(product);
  if (reviewed) return reviewed;
  if (product.choice) return {brand:'HP', series:product.series, code:product.series, choice:true};
  const ink = inkOffer(product);
  if (ink) return ink;
  const offer = offers[product.id];
  if (!offer || product.refurbished || product.isSet !== Boolean(offer.set)) return;
  if (new URL(product.url).pathname.replace(/\/$/, '') !== '/produkt/' + offer.slug) return;
  if (product.brand.toLowerCase() !== offer.slug.split('-')[0] || product.kind !== (product.id === '53008' ? 'ink' : 'toner')) return;
  if (!offer.set && product.color !== 'Čierna') return;
  return offer;
}

export function bestsellerAd(product, group, offer) {
  const updatedCopy = reviewedCatalogCopy[product.id];
  if (updatedCopy) return assemble(product, group, {pinnedHeadlines: 3, pinDescription: true, ...updatedCopy});
  if (offer.compare || offer.drum || offer.cf217) return assemble(product, group, reviewedCopy(offer));
  if (offer.series) return assemble(product, group, inkCopy(offer));
  const {code, models, set, pages} = offer;
  const brand = product.brand;
  const modelHeadline = models[0].replace('Expression Premium ', '').replace('i-SENSYS ', '');
  const noun = set ? 'kompatibilná sada' : 'kompatibilný toner';
  const identity = (brand === 'HP' || brand === 'Epson' ? brand + ' ' : '') + (offer.name || code);
  const headlines = [
    offer.headline || identity + ' – ' + noun, set ? 'Sada ' + code + ' pre ' + brand : 'Náhrada za ' + brand + ' ' + code,
    'Pre model ' + modelHeadline, set ? offer.highlight : 'Približne ' + pages + ' strán',
    set ? 'Objednajte si celú sadu' : 'Objednajte si čierny toner',
    'Overte si svoj model', 'Doprava zdarma od 29 €', 'ToneryMAXIM.sk',
  ];
  const descriptions = [
    set ? offer.summary : 'Kompatibilný čierny toner ' + (offer.name ? offer.name + ' (' + code + ')' : code)
      + ' pre tlačiarne ' + brand + ' vytlačí približne ' + pages + ' strán.',
    'Hodí sa do tlačiarní ' + brand + ' ' + models[0] + ' a ' + models[1] + '.',
    set ? offer.details : 'Porovnajte kód ' + code + ' s označením na pôvodnej kazete a vyberte si správny toner.',
    'Pri objednávke od 29 € po zľavách máte dopravu zdarma.',
  ];
  if (offer.headline) headlines[1] = 'Náhrada za HP ' + offer.name;
  if (offer.excludePlus) {
    descriptions[0] = 'Čierny toner ' + offer.name + ' (' + code + ') na približne ' + pages + ' strán. Nefunguje v tlačiarňach HP+.';
  }
  return assemble(product, group, {headlines, descriptions, pinDescription:offer.excludePlus});
}

export function assemble(product, group, {headlines, descriptions, pinDescription, pinnedHeadlines = 1}) {
  for (const [parts, max] of [[headlines, 30], [descriptions, 90]]) {
    if (new Set(parts).size !== parts.length || parts.some(s => [...s].length > max)) {
      throw new Error('Invalid Search assets for ' + product.id + ': ' + parts.filter(s => [...s].length > max).join(' / '));
    }
  }
  return {adGroup: group, status: 'ENABLED', ad: {finalUrls: [product.url], responsiveSearchAd: {
    headlines: headlines.map((text, i) => i < pinnedHeadlines ? {text, pinnedField: 'HEADLINE_1'} : {text}),
    descriptions: descriptions.map((text, i) => pinDescription && i === 0 ? {text, pinnedField:'DESCRIPTION_1'} : {text}),
  }}};
}
