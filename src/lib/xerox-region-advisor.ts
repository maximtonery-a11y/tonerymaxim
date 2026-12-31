import { xeroxRegionAdvice, XEROX_REGION_SLUG, XEROX_IDENTIFY_SLUG, XEROX_CODES_SLUG, XEROX_ERROR_SLUG } from '../data/xerox-region-advice.ts';
import { advisorLinks } from './ai-advisor-links.ts';
import { hasExplicitCartAddCommand } from './ai-cart-safety.ts';
import { regionOf } from './xerox-region.ts';
import { getCachedPublicProductsCache } from './tm-products-cache.ts';

const plain=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const article=(slug:string)=>xeroxRegionAdvice.find(a=>a.slug===slug)!;

// Only informational region / diagnosis questions. Normal searches, quantities,
// cart commands, price and order questions retain the existing commerce flow.
export function isXeroxRegionQuestion(question:string,page='') {
  const n=plain(question);
  if(hasExplicitCartAddCommand(question) ||
    /\b(?:cena|kolko stoji|kolko zaplatim|skladom|doprava|dorucenie|objednavk\w*|reklamac\w*|zaplat\w*|pridaj\w*|kup\w*|objednaj\w*|heslo|iban|telefon|email)\b/.test(n)) return false;
  const brand=/\bxerox\b/.test(n)||/\/produkt\/xerox-|\/poradna\/(?:xerox-|ako-zistit-region-tlaciarne-xerox)/i.test(page);
  const marker=/\b(?:eeu|weu)\b|\b(?:vychodn|zapadn)\w* norm\w*/.test(n);
  const region=/\bregion\w*\b|\bnorm\w*\b/.test(n);
  const error=/\b(?:chyb\w*\s*42|region mismatch|nespravny region|nerozpozn\w*|nepozna\w*)\b/.test(n);
  const inquiry=question.includes('?')||/\b(?:co|ako|aky|aka|ktory|ktora|preco|znamena|vysvetl\w*|zist\w*|aky)\b/.test(n);
  return (brand&&error) || (inquiry&&(marker||(brand&&region)));
}

export async function xeroxRegionAnswer(question:string,page='') {
  if(!isXeroxRegionQuestion(question,page))return null;
  const n=plain(question);
  const error=/\b(?:chyb\w*\s*42|region mismatch|nespravny region|nerozpozn\w*|nepozna\w*)\b/.test(n);
  const codes=[...new Set(question.toUpperCase().match(/\b\d{3}R\d{5}\b/g)||[])].slice(0,4);
  const faq=error?'xerox-region-error':'xerox-region';
  const answer:string[]=[];
  if(error) answer.push(article(XEROX_ERROR_SLUG).answer);
  if(codes.length) {
    for(const code of codes) {
      // Explicit complete code in the sourced list, never a guess by prefix.
      const hits=article(XEROX_CODES_SLUG).sections.flatMap(section=>(section.bullets||[]).filter(line=>line.includes(code)).map(line=>({heading:section.heading,region:line.startsWith('EEU')?'EEU':line.startsWith('WEU')?'WEU':'spoločný kód'})));
      if(hits.length===1){
        const {heading,region}=hits[0];
        answer.push(`Kód ${code} je v technickom prehľade pre ${heading}: ${region}. ${region==='spoločný kód'?'Sám osebe neurčuje regionálnu verziu tlačiarne.':'Regionálnu verziu potvrdzuje len v spojení so správnym modelom a funkčnou kazetou.'}`);
        continue;
      }
      // Other families are checked against the current published catalogue.
      // No new Woo sync or inferred alternative, and catalogue availability is
      // not a claim that the customer's machine is configured for this region.
      const cache=await getCachedPublicProductsCache().catch(()=>null);
      const matches=(cache?.products||[]).filter(p=>regionOf(p)&&p.name.toUpperCase().match(/\b\d{3}R\d{5}\b/g)?.includes(code));
      const regions=[...new Set(matches.map(regionOf))];
      if(regions.length===1)answer.push(`V našom katalógu je kód ${code} označený ako ${regions[0]}. Porovnajte presný model s kompatibilitou produktu; samotný kód alebo krajina kúpy nezaručuje zhodu.`);
      else answer.push(`Pri kóde ${code} neviem región jednoznačne potvrdiť. Neporovnávajte len podobné čísla.`);
    }
    answer.push('Ak ide o poslednú funkčnú kazetu a model sedí, môžete vybrať rovnaký regionálny variant. Ak si modelom alebo typom kazety nie ste istí, napíšte presný model.');
  } else if(!error) {
    answer.push(/\b(?:ako|kde)\b.*(?:zist|over|najd)/.test(n)?article(XEROX_IDENTIFY_SLUG).answer:article(XEROX_REGION_SLUG).answer);
    answer.push('Ak nepoznáte región, napíšte presný model a úplné označenie poslednej funkčnej kazety. Samotná krajina nákupu ani sériové číslo nestačia.');
  } else answer.push('Napíšte presný model, kód poslednej funkčnej a novej kazety a celé chybové hlásenie. Náhodný reset ani zmenu regiónu neodporúčam.');
  const intent=error?'diagnostic':'compatibility';
  return {answer,products:[],groups:[],intent,faq,confidence:1,unanswered:false,sources:advisorLinks({faq,intent})};
}
