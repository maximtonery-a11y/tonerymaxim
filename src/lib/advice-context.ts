import type { AdviceArticle } from "../data/advice.ts";
export type PrinterBrand = 'HP'|'Canon'|'Brother'|'Xerox'|'Epson'|'Kyocera'|'Konica Minolta'|'Lexmark'|'OKI'|'Ricoh'|'Samsung'|'Sharp'|'Dell'|'Pantum';
const plain = (value:string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const brandPatterns: [PrinterBrand, RegExp][] = [
  ['HP', /\b(?:hp|hewlett[ -]packard|laserjet|officejet|deskjet|envy)\b|\b(?:cartridge policy|cartridge protection|dynamic security)\b|\b(?:w\d{4}[ax]|cf\d{3}[ax]|ce\d{3}[ax])\b/],
  ['Canon', /\b(?:canon|i[ -]?sensys|imageclass|pixma)\b|\bcrg[ -]?\d{3}[hckmby]*/],
  ['Brother', /\bbrother\b|\b(?:tn[ -]?(?:2411|2421|248|249|2510|2520|243|247|241|245|2320|2310)|dr[ -]?(?:2401|2300|2510)|lc[ -]?(?:3211|3213|421|422|426))(?:xl|xxl|[bckmy])?\b/],
  ['Xerox', /\b(?:xerox|versalink|workcentre|eeu|weu)\b|\b\d{3}r\d{5}\b|\b(?:vychodn\w*|zapadn\w*) norm\w*/],
  ['Epson', /\b(?:epson|ecotank|workforce)\b/], ['Kyocera', /\b(?:kyocera|ecosys|taskalfa)\b|\btk[ -]?\d{3,4}\b/],
  ['Konica Minolta', /\b(?:konica|bizhub|minolta)\b/], ['Lexmark', /\blexmark\b/], ['OKI', /\boki\b/], ['Ricoh',/\bricoh\b/], ['Samsung',/\bsamsung\b/], ['Sharp',/\bsharp\b/], ['Dell',/\bdell\b/], ['Pantum',/\bpantum\b/],
];
/** Only explicit identifiers; advisory scope never grants catalogue compatibility. */
export function queryAdviceBrands(value:string): Set<PrinterBrand> {
  const n=plain(value); return new Set(brandPatterns.filter(([,p])=>p.test(n)).map(([b])=>b));
}
export function adviceBrand(slug: string): PrinterBrand | undefined {
  if (/^hp-|^aky-toner-do-hp-/.test(slug)) return 'HP';
  if (/^canon-/.test(slug)) return 'Canon';
  if (/^brother-/.test(slug)) return 'Brother';
  if (/^xerox-|^ako-zistit-region-tlaciarne-xerox$/.test(slug)) return 'Xerox';
  if (/^epson-/.test(slug)) return 'Epson';
  return undefined;
}
const hpFamilies: [string, RegExp][] = [
  ['142', /\b(?:m10[9]|m11[012]|142a|w1420a)\w*\b/],
  ['219', /\b(?:330[123]|320[123]|219[ax]|w219[0-3][ax])\w*\b/],
  ['220', /\b(?:430[123]|420[123]|220[ax]|w220[0-3][ax])\w*\b/],
  ['207', /\b(?:m255|m282|m283|207[ax]|w221[0-3][ax])\w*\b/],
  ['135', /\b(?:m20[789]|m23[234]|135[ax]|w1350[ax])\w*\b/],
];
export function queryHpFamilies(value:string):Set<string> { const n=plain(value);return new Set(hpFamilies.filter(([,p])=>p.test(n)).map(([id])=>id)); }
export function adviceFamilies(slug:string):Set<string> {
  if (/^aky-toner-do-hp-|^hp-142a|^hp-w1420a/.test(slug)) return new Set(['142']);
  if (/^hp-3302/.test(slug)) return new Set(['219']);
  if (/^hp-4302/.test(slug)) return new Set(['220']);
  return new Set();
}
export function adviceScope(slug: string): string | undefined {
  const brand = adviceBrand(slug);
  if (slug.startsWith("hp-plus-")) return "Len pre tlačiarne HP. Služba HP+ sa netýka tlačiarní Canon, Brother, Epson, Xerox ani iných značiek.";
  if (brand) return `Tento návod je určený pre uvedené modely tlačiarní ${brand}.`;
  if (slug === "toner-bez-cipu-no-chip-co-to-znamena") return "Návod platí iba pre kazety označené „bez čipu“, ktoré čip potrebujú. Hotové náplne s čipom ani výrobky, ktoré čip nepotrebujú, si takúto úpravu nevyžadujú.";
  if (slug === "aktualizacia-firmveru-a-kompatibilny-toner") return "Zmeny rozpoznávania kaziet sa týkajú len niektorých modelov a verzií firmvéru, nie všetkých tlačiarní ani všetkých kompatibilných náplní.";
  return undefined;
}
const purchase = (article:AdviceArticle) => ['vyber-naplne','typy-naplni','podla-znacky','naklady-vytaznost'].includes(article.category);
export function relatedAdvice(article: AdviceArticle, all: AdviceArticle[]): AdviceArticle[] {
  const brand = adviceBrand(article.slug), families=adviceFamilies(article.slug);
  const explicit = new Set([...article.links,...article.sections.flatMap(s=>s.links||[])].map(l=>l.href.split('#')[0]));
  const candidates = all.filter(item => {
    if(item.slug===article.slug) return false;
    const itemBrand=adviceBrand(item.slug), other=adviceFamilies(item.slug);
    if(itemBrand && itemBrand!==brand) return false;
    if(families.size && other.size && ![...families].some(f=>other.has(f))) return false;
    if(brand==='HP' && !families.size && other.size && !explicit.has(`/poradna/${item.slug}`)) return false;
    // Avoid troubleshooting automatically in the shopping journey.
    if(purchase(article) && !purchase(item)) return false;
    return true;
  });
  const score = (item: AdviceArticle) => (explicit.has(`/poradna/${item.slug}`)?20:0) +
    (brand && adviceBrand(item.slug) === brand ? 8 : 0) +
    (item.category === article.category ? 4 : 0) + (purchase(article)===purchase(item)?2:0);
  return candidates.filter(item => score(item) > 0).sort((a,b) => score(b) - score(a)).slice(0,3);
}

/** Product context uses actual compatible printer names, not the retail brand. */
export function productAdviceLink(product:{name?:unknown;compatible_printers?:unknown;product_type_key?:unknown}, kind:string|undefined): {href:string;label:string}|undefined {
  const models=Array.isArray(product.compatible_printers) ? product.compatible_printers.filter(x=>typeof x==='string').join(' ') : '';
  if(!models) return undefined;
  const brands=queryAdviceBrands(models);
  if(kind==='ink') return {href:'/poradna/ako-vybrat-atrament-do-tlaciarne',label:'Ako vybrať správny atrament'};
  if(kind!=='toner'||brands.size!==1) return undefined;
  if(brands.has('Canon')) return {href:'/poradna/canon-kompatibilne-tonery-vyber',label:'Ako vybrať toner Canon'};
  if(brands.has('Brother')) return {href:'/poradna/brother-kompatibilne-tonery-vyber',label:'Ako vybrať toner Brother'};
  return undefined;
}
