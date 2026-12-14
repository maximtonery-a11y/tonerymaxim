// Only explicitly approved public pages. No user-controlled URL or network fetch.
import shipping from '../../pages/doprava-a-platba.astro?raw';
import terms from '../../pages/obchodne-podmienky.astro?raw';
import claims from '../../pages/reklamacie.astro?raw';
import loyalty from '../../pages/vernostny-program.astro?raw';

export type PublicPageKnowledge = {id:string;title:string;text:string;url:string;kind:'page'};
const pages = [
  ['/doprava-a-platba','Doprava a platba',shipping],
  ['/obchodne-podmienky','Obchodné podmienky',terms],
  ['/reklamacie','Reklamácie',claims],
  ['/vernostny-program','Vernostný program',loyalty],
] as const;
export function publicPageKnowledge(): PublicPageKnowledge[] {
  return pages.flatMap(([url,title,raw])=>{
    // Extract static visible prose only; skip dynamic template expressions.
    const html=raw.replace(/^---[\s\S]*?---\s*/,'').replace(/<!--[^]*?-->/g,'').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
    const main=html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]||'';
    const blocks=Array.from(main.matchAll(/<(h[1-4]|p|li|small|strong)\b[^>]*>([\s\S]*?)<\/\1>/gi))
      .map(m=>({tag:m[1].toLowerCase(),text:m[2].replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()}))
      .filter(b=>b.text&&!/[{}]/.test(b.text));
    const out:PublicPageKnowledge[]=[];
    let heading:string=title, lines:string[]=[];
    const flush=()=>{if(lines.length)out.push({id:url+':'+out.length,title:title+' – '+heading,text:lines.join('\n'),url,kind:'page'});lines=[];};
    for(const b of blocks){if(/^h/.test(b.tag)){flush();heading=b.text;}else{if(lines.join('\n').length+b.text.length>3500)flush();lines.push(b.text.slice(0,3500));}}
    flush();return out;
  });
}
