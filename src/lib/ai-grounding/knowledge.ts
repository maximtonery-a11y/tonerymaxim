import { naturalEnabled } from './chat-config.ts';
import { guideIds } from './service-guides.ts';
import { adviceArticles } from '../../data/advice.ts';
import { adviceBrand, adviceFamilies, queryAdviceBrands, queryHpFamilies } from '../advice-context.ts';
import { aiKnowledge } from '../../data/ai-knowledge.ts';

type Knowledge = { id: string; title: string; text: string; url?: string; kind: 'article' | 'legacy' | 'page' };
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const stop = new Set(['ako','co','je','sa','na','mi','mam','pre','pri','do','to','po','ze','prosim','mozem','mate','aky','aka','ake','vas','vase','viete','kto','kde','dnes','vasej','som','ste','funguje','znamena']);
// Conservative domain-specific inflection normalization; do not stem OEM codes.
const families: [RegExp,string][] = [
  [/^reklamac(?:ia|ie|iu|ii|iou|iam|iach|iami)?$/,'reklamacia'],
  [/^toner(?:a|u|om|y|ov|mi|och)?$/,'toner'],
  [/^tlaciar(?:en|ne|ni|nou|nam|nach|nami)?$/,'tlaciaren'],
  [/^doprav(?:a|y|e|u|ou)?$/,'doprava'],
  [/^platb(?:a|y|e|u|ou|am|ach|ami)?$/,'platba'],
  [/^objednavk(?:a|y|e|u|ou|am|ach|ami)?$/,'objednavka'],
  [/^bod(?:y|ov|om|mi|och|u|a)?$/,'bod'],
  [/^kazet(?:a|y|e|u|ou|am|ach|ami)?$/,'kazeta'],
  [/^region(?:u|om|y|ov|och|alne|alna|alny|alnych)?$/,'region'],
  [/^napln(?:e|i|ou|am|ach|ami)?$/,'napln'],
];
const terms = (s: string) => new Set((normalize(s).match(/[a-z0-9]+/g) || [])
  .filter(t => t.length > 1 && !stop.has(t))
  .map(t => families.find(([pattern])=>pattern.test(t))?.[1] ?? t));
// Domain concepts expand only retrieval, never catalogue identity or compatibility.
const concepts: [RegExp,string][] = [
  [/\b(?:reklamac\w*|vadn\w*|chybny|poskoden\w*)\b/,'reklamacia'],
  [/\b(?:doprav\w*|doruc\w*|kurier\w*|postovn\w*|balikomat\w*)\b/,'doprava'],
  [/\b(?:platb\w*|zaplat\w*|dobierk\w*|gopay)\b/,'platba'],
  [/\b(?:renov\w*|repas\w*)\b/,'renovacia'],
  [/\b(?:spatny odber|recykl\w*|prazdne kazety)\b/,'recyklacia'],
  [/\b(?:vernost\w*|bod\w*)\b/,'vernost'],
  [/\b(?:bled\w*|slab\w*|nevýrazn\w*|nevyrazn\w*)\b/,'bledy'],
];
function conceptTerms(s:string) { const n=normalize(s); return new Set(concepts.filter(([pattern])=>pattern.test(n)).map(([,id])=>id)); }
function documents(): Knowledge[] {
  return [
    ...adviceArticles.flatMap(a => {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(a.slug)) return [];
      const url = '/poradna/' + a.slug;
      const base = {url, kind: 'article' as const};
      return [
        {...base,id: a.slug + ':summary',title:a.title,text:[a.description,a.answer,...a.topics].join('\n')},
        ...a.sections.map((s,i)=>({...base,id:a.slug+':section:'+i,title:a.title+' – '+s.heading,text:[...s.paragraphs,...(s.bullets||[]),...(s.steps||[]),s.note||''].join('\n')})),
        ...a.faq.map((f,i)=>({...base,id:a.slug+':faq:'+i,title:a.title+' – '+f.question,text:f.answer}))
      ];
    }),
    ...aiKnowledge.map(k=>({id:'legacy:'+k.id,title:k.title,text:k.answer.join('\n'),kind:'legacy' as const}))
  ];
}
function prepare(doc:Knowledge) {
  return {doc,title:terms(doc.title),body:terms(doc.text),head:conceptTerms(doc.title),concepts:conceptTerms(doc.text)};
}
let index: ReturnType<typeof prepare>[] | undefined;
const pages = new WeakMap<Knowledge[], ReturnType<typeof prepare>[]>();
export function retrieveTomasKnowledge(question:string, limit=4, extra:Knowledge[] = [], approved = new Set<string>()): Knowledge[] {
  index ??= documents().map(prepare);
  let pageIndex=pages.get(extra);
  if(!pageIndex){
    pageIndex=extra.map(prepare);
    if(Object.isFrozen(extra)) pages.set(extra,pageIndex);
  }
  const input=question.slice(0,2000);
  const q=terms(input), qc=conceptTerms(input), preferred=guideIds(input);
  const xeroxCodes = [...normalize(input).matchAll(/\b\d{3}r\d{5}\b/g)].map(m=>m[0]);
  const xeroxRegion = preferred.has('xerox-region') || preferred.has('xerox-region-error');
  const xeroxArticle = (url?:string) => !!url && (/^\/poradna\/xerox-/.test(url) || url==='/poradna/ako-zistit-region-tlaciarne-xerox');
  const brands=queryAdviceBrands(input), hpFamilies=queryHpFamilies(input);
  const diagnostic=/\b(?:nerozpozn|nepozna|netlac|chyba|chybov|firmver|aktualiz|reset|nastaven|bez cipu|no chip|cartridge policy|cartridge protection|hp\+|replace toner|supply memory)\w*/.test(normalize(input));
  const ranked=[];
  for(const x of [...index,...pageIndex]){
    const slug=x.doc.url?.startsWith('/poradna/') ? x.doc.url.slice('/poradna/'.length).split('#')[0] : '';
    // Brand scope belongs to the source itself, not to incidental brand names in its body.
    const scoped=slug ? adviceBrand(slug) : x.doc.id==='legacy:hp-plus-nastavenie' ? 'HP' : x.doc.id.startsWith('legacy:xerox-region') ? 'Xerox' : undefined;
    if(scoped && !brands.has(scoped)) continue;
    if(!diagnostic && (slug.startsWith('hp-plus-') || x.doc.id==='legacy:hp-plus-nastavenie' || /(?:supply-memory-error|replace-toner)/.test(slug))) continue;
    const family=slug ? adviceFamilies(slug) : new Set<string>();
    if(scoped==='HP' && hpFamilies.size && family.size && ![...family].some(f=>hpFamilies.has(f))) continue;
    let score=x.doc.kind==='legacy'&&preferred.has(x.doc.id.slice(7)) ? 30 : 0;
    for(const t of q) score+=(x.title.has(t)?4:0)+(x.body.has(t)?1:0);
    // Exact OEM references must precede generic explanations; the bonus
    // retrieves documented facts, never a compatibility or stock decision.
    if(xeroxArticle(x.doc.url)) {
      if(xeroxRegion && score>0) score+=10;
      if(xeroxCodes.some(code=>x.body.has(code))) score+=45;
    }
    for(const c of qc) score+=(x.head.has(c)?2:0)+(x.concepts.has(c)?0.5:0);
    if(score>0) {
      if(scoped && brands.has(scoped)) score+=8;
      if(family.size && [...family].some(f=>hpFamilies.has(f))) score+=14;
      if(slug.startsWith('hp-plus-') && !diagnostic && !/\be\b|hp\+/.test(normalize(input))) score-=12;
      if(!diagnostic && /(?:nerozpozn|replace-toner|supply-memory|bez-cipu|aktualizacia-firmveru)/.test(slug)) score-=8;
      if(score>0) ranked.push({doc:x.doc,score:score+(approved.has(x.doc.id)?3:0)});
    }
  }
  const sorted=ranked.sort((a,b)=>b.score-a.score || Number(b.doc.kind==='article')-Number(a.doc.kind==='article'));
  // Prefer one useful passage per article before allowing additional passages from it.
  // Do not suppress highly relevant detailed Xerox/diagnostic passages.
  const seen=new Set<string>(), first:typeof sorted=[], rest:typeof sorted=[];
  for(const entry of sorted){ const key=entry.doc.kind==='article' ? entry.doc.url||entry.doc.id : entry.doc.id; (seen.has(key)?rest:first).push(entry);seen.add(key); }
  const wanted=Math.max(0,Math.min(8,Math.floor(limit)||0));
  return [...first,...rest].slice(0,wanted).map(x=>({...x.doc,text:x.doc.text.slice(0,4000)}));
}

export async function groundedSources(question:string,limit=4) {
  if(process.env.OPENAI_WEB_GROUNDING_ENABLED!=='1' && !naturalEnabled()) return [];
  try {
    const {publicPageKnowledge}=await import('./public-pages.ts');
    const sources=publicPageKnowledge();
    const approved=process.env.OPENAI_APPROVED_MEMORY_ENABLED==='1'
      ? await (await import('./approved-memory.ts')).readApprovedKnowledge(sources) : [];
    return retrieveTomasKnowledge(question,limit,sources,new Set(approved.map(x=>x.id)));
  } catch {
    return retrieveTomasKnowledge(question,limit);
  }
}
