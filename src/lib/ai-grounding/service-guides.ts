import { adviceArticles } from '../../data/advice.ts';
import { aiKnowledge } from '../../data/ai-knowledge.ts';

export type Guide = {id:string; intent:string; title:string; answer:string[]};
const plain = (s:string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const article = (slug:string) => adviceArticles.find(a=>a.slug===slug);
const patent = article('renovovany-toner-vyhody-a-obmedzenia')?.sections.find(s=>s.heading.includes('Patent Free'));
const guides: Guide[] = [
  {id:'strazca-vymeny',intent:'account',title:'Strážca výmeny tonera',answer:[
    'V účte v časti Moje tlačiarne si nastavíte termín výmeny. Približne mesiac vopred vám pošleme e-mail a potom pripomienku zopakujeme každých 7 dní až do termínu.',
    'Plán môžete posunúť alebo vypnúť. Toner vám automaticky neobjednáme.']},
  {id:'opakovat-objednavku',intent:'account',title:'Opakovanie objednávky',answer:[
    'Po prihlásení otvorte Moje objednávky a pri pôvodnom nákupe vyberte možnosť zopakovať objednávku. Pred potvrdením skontrolujte množstvo, aktuálne ceny a dostupnosť.']},
  {id:'potvrdenie-chyba',intent:'order',title:'Chýbajúce potvrdenie objednávky',answer:[
    'Skontrolujte aj priečinok s nevyžiadanou poštou a po prihlásení časť Moje objednávky. Ak potvrdenie nenájdete, kontaktujte nás pred opätovným odoslaním objednávky, aby nevznikla duplicita.']},
  {id:'metodika-kompatibility',intent:'support',title:'Overenie kompatibility',answer:[
    'Porovnávame celý model tlačiarne vrátane koncovky s označením náplne a zoznamom podporovaných modelov. Podobné číslo alebo rovnaký vzhľad kazety nestačí.']},
  {id:'hladat-fotkou',intent:'support',title:'Vyhľadávanie podľa fotografie',answer:[
    article('ako-najst-napln-fotoaparatom')?.answer || 'Odfotografujte označenie modelu tlačiarne alebo kód náplne.']},
  {id:'odborna-poradna',intent:'support',title:'Odborná poradňa',answer:[
    'V odbornej poradni nájdete návody na výber náplne, porovnanie nákladov aj riešenie problémov s tlačou.']},
  {id:'vytaznost-kazety',intent:'support',title:'Výťažnosť kazety',answer:[article('co-znamena-vytaznost-tonera')?.answer || '']},
  {id:'xl-kapacita',intent:'support',title:'Kapacita XL',answer:[
    'XL označuje náplň s vyššou kapacitou.',article('standardny-alebo-xl-toner')?.answer || '']},
  {id:'patent-free',intent:'support',title:'Patent Free',answer:patent?.paragraphs || []},
  {id:'skvrny-tlac',intent:'diagnostic',title:'Škvrny na papieri',answer:[
    'Pri pravidelne sa opakujúcich škvrnách pomôže zmerať vzdialenosť medzi nimi. Samotná farba škvrny nestačí na určenie chybného dielu.',
    'Aký je presný model vašej tlačiarne?']},
  {id:'zaschnuty-atrament',intent:'diagnostic',title:'Zaschnutý atrament',answer:[
    'Vynechané čiary môžu súvisieť s tryskami alebo s prívodom atramentu. Postup kontroly závisí od zariadenia.',
    'Aký model tlačiarne používate?']},
];
const byId = new Map([...aiKnowledge,...guides].map(g=>[g.id,g]));
export const findGuide = (id:string):Guide|undefined => byId.get(id);

// Distinct signals allow more than one topic in a question. Never derive a
// product, a transaction, a quantity or a delivery quote from these matches.
const signals: [string,RegExp][] = [
  ['toner-opticky-valec',/^(?:prosim,? )?(?:co je|co znamena) (?:to )?(?:toner|opticky valec|valec)[?.! ]*$/],
  ['toner-atrament',/^(?:prosim,? )?(?:co je|co znamena) (?:to )?atrament[?.! ]*$/],
  ['sype-toner',/\b(?:syp|vysyp|unik)\w*.*(?:prasok|prach|toner)|(?:prasok|prach|toner|kazet).*\b(?:syp|vysyp|unik)\w*/],
  ['strazca-vymeny',/\bstrazc\w*.*(?:vymen|toner|napln)|pripom\w*.*vymen/],
  ['opakovat-objednavku',/\bako\b.*(?:z?opakovat|zopakujem).*objednav/],
  ['potvrdenie-chyba',/(?:nepris|nedosta|nevidim|chyba).*potvrden.*objednav/],
  ['metodika-kompatibility',/ako (?:overujete|kontrolujete).*kompatibil/],
  ['hladat-fotkou',/(?:hlad|najst|najdem|vyber).*fot(?:o|k)|fot(?:o|k).*vyhlad/],
  ['odborna-poradna',/\bporadn(?:u|a|i|e)\b/],
  ['patent-free',/\bpatent[ -]?free\b/],
  ['cena-za-stranu-vypocet',/(?:vypoc|ratam|vyrat).*cen\w* (?:za|na) (?:jednu )?stran/],
  ['vytaznost-kazety',/(?:co (?:je|znamena)|vysvetl).*vytaznost/],
  ['xl-kapacita',/(?:co (?:je|znamena)|vysvetl).*\bxl\b/],
  ['skvrny-tlac',/(?:papier|tlac|vytlac).*skvrn|skvrn.*(?:papier|tlac|vytlac)/],
  ['zaschnuty-atrament',/atrament.*zasch|zasch.*atrament/],
  ['recyklacia-tonerov',/spatn\w* odber|recykla\w*.*(?:kaz|toner|napln)/],
  ['vratenie-tovaru',/vrat\w*.*(?:nepouzit|nerozbal)|(?:nepouzit|nerozbal).*vrat/],
  ['cookies-nastavenie',/\bcookies?\b/],
];
export function directGuide(question:string) {
  const n=plain(question);
  const id=signals.find(([,re])=>re.test(n))?.[0];
  const guide=id && findGuide(id);
  return guide && guide.answer.length && guide.answer.every(Boolean) ? guide : undefined;
}
const topics: [string,RegExp][] = [
  ['xerox-region',/\b(?:eeu|weu)\b|\b(?:vychodn|zapadn)\w* norm\w*|(?:xerox.*region|region.*xerox)/],
  ['xerox-region-error',/(?:xerox.*(?:chyb\w* 42|region mismatch|nespravny region|nerozpozn|nepozna)|(?:chyb\w* 42|region mismatch|nespravny region|nerozpozn|nepozna).*xerox)/],
  ['ceska-republika',/\b(?:cesk|praha|brno|cr\b|cz\b)/],
  ['doprava-osobny-odber',/osobn\w* (?:odber|vyzdvih)/],
  ['expedicia-kedy-posleme',/odosl|exped|poslete|odosiel/],
  ['doprava-ceny',/\b(?:doprav|postovn|doruc|kurier|dpd|gls|box|balikomat|pickup|parcelshop)/],
  ['platba-moznosti',/\b(?:platb|platit|zaplat|dobierk|prevod|kartou|gopay)/],
  ['faktura-firma',/faktur|na firmu/],
  ['reklamacia-lehoty',/(?:lehot|dlho|trva).*reklam|reklam.*(?:lehot|trva|dlho)/],
  ['reklamacia-postup',/reklam|poskoden|nespravny produkt/],
  ['odstupenie-vratenie-penazi',/vrat\w*.*peniaz/],
  ['vratenie-tovaru',/vratit|odstup|spatn\w* doprav/],
  ['vernost-body',/vernost|\bbody\b/],
  ['kontakt',/kontakt|telefon|otvoren|otvarac/],
  ['tlaci-pasy',/\b(?:pasy|pruhy|ciary|smuhy)\b/],
  ['bledy-vytlacok',/bled|slab\w* tlac/],
  ['tlaciaren-nepozna-toner',/nepozna|nerozpozna|po vymene.*netlac/],
  ['krutenie-rozmazavanie',/rozmaz|kruti/],
  ['cvakanie-podavaca',/neberie papier|cvaka/],
];
export function guideIds(question:string) {
  const n=plain(question);
  return new Set([...signals,...topics].filter(([,re])=>re.test(n)).map(([id])=>id));
}
