import { MAXIM_GUARANTEE_ACTIVE } from '../maxim-guarantee.ts';
import { MAXIM_GUARANTEE_CURRENT as maxim, MAXIM_GUARANTEE_SECTIONS, MAXIM_WARRANTY_LABEL } from '../maxim-guarantee-copy.ts';
// Only explicitly approved public pages. No user-controlled URL or network fetch.
import shipping from '../../pages/doprava-a-platba.astro?raw';
import terms from '../../pages/obchodne-podmienky.astro?raw';
import claims from '../../pages/reklamacie.astro?raw';
import loyalty from '../../pages/vernostny-program.astro?raw';

import home from '../../pages/index.astro?raw';
import about from '../../pages/o-nas.astro?raw';
import contact from '../../pages/kontakt.astro?raw';
import method from '../../pages/ako-overujeme-kompatibilitu.astro?raw';
import care from '../../pages/toner-bez-starosti.astro?raw';
import business from '../../pages/firemna-tlac.astro?raw';
import calculator from '../../pages/kalkulacka-ceny-tlace.astro?raw';
import recycling from '../../pages/spatny-odber-tonerov.astro?raw';
import withdrawal from '../../pages/odstupenie-od-zmluvy.astro?raw';
import onlineClaim from '../../pages/reklamacia-online.astro?raw';
import privacy from '../../pages/ochrana-osobnych-udajov.astro?raw';
import partners from '../../pages/partneri-a-tretie-strany.astro?raw';
import cookies from '../../pages/cookies.astro?raw';
import { STORE_SERVICES } from '../store-services.ts';
import { faqItems } from '../../data/faq.ts';

export type PublicPageKnowledge = {id:string;title:string;text:string;url:string;kind:'page'};
const pages = [
  ['/doprava-a-platba','Doprava a platba',shipping],
  ['/obchodne-podmienky','Obchodné podmienky',terms],
  ['/reklamacie','Reklamácie',claims],
  ['/vernostny-program','Vernostný program',loyalty],
  ['/','Úvodná stránka',home],
  ['/o-nas','O nás',about],
  ['/kontakt','Kontakt',contact],
  ['/ako-overujeme-kompatibilitu','Ako overujeme kompatibilitu',method],
  ['/toner-bez-starosti','Toner bez starostí',care],
  ['/firemna-tlac','Firemná tlač',business],
  ['/kalkulacka-ceny-tlace','Kalkulačka ceny tlače',calculator],
  ['/spatny-odber-tonerov','Spätný odber tonerov',recycling],
  ['/odstupenie-od-zmluvy','Odstúpenie od zmluvy',withdrawal],
  ['/reklamacia-online','Reklamácia online',onlineClaim],
  ['/ochrana-osobnych-udajov','Ochrana osobných údajov',privacy],
  ['/partneri-a-tretie-strany','Partneri a tretie strany',partners],
  ['/cookies','Cookies',cookies],
] as const;
let cache:PublicPageKnowledge[]|undefined;
export function publicPageKnowledge(): PublicPageKnowledge[] {
  if(cache) return cache;
  const extracted = pages.flatMap(([url,title,raw])=>{
    // Extract static visible prose only; skip dynamic template expressions.
    const html=raw.replace(/^---[\s\S]*?---\s*/,'').replace(/<!--[^]*?-->/g,'').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
    let main=html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]||'';
    // Resolve only the storefront's shared public copy. Never evaluate template code.
    if (url === '/doprava-a-platba' || url === '/kontakt' || url === '/o-nas') {
      for (const [key, value] of Object.entries(STORE_SERVICES)) {
        main = main.replaceAll('{service.' + key + '}', () => value);
      }
    }
    const blocks=Array.from(main.matchAll(/<(h[1-4]|p|li|small|strong)\b[^>]*>([\s\S]*?)<\/\1>/gi))
      .map(m=>({tag:m[1].toLowerCase(),text:m[2].replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()}))
      .filter(b=>b.text&&!/[{}]/.test(b.text));
    const out:PublicPageKnowledge[]=[];
    let heading:string=title, lines:string[]=[];
    const flush=()=>{if(lines.length)out.push({id:url+':'+out.length,title:title+' – '+heading,text:lines.join('\n'),url,kind:'page'});lines=[];};
    for(const b of blocks){if(/^h/.test(b.tag)){flush();heading=b.text;}else{if(lines.join('\n').length+b.text.length>3500)flush();lines.push(b.text.slice(0,3500));}}
    flush();return out;
  });
  cache = [...extracted, ...faqItems.map(f=>({id:'faq:'+f.id,title:f.question,text:f.answer,url:'/faq',kind:'page' as const})),
    ...(MAXIM_GUARANTEE_ACTIVE ? MAXIM_GUARANTEE_SECTIONS.map((section,i)=>({id:maxim.path+':'+i,title:MAXIM_WARRANTY_LABEL+' – '+section.title,text:section.text.join('\n'),url:maxim.path,kind:'page' as const})) : [])];
  cache.forEach(doc=>Object.freeze(doc));
  Object.freeze(cache);
  return cache;
}
