// Experimental read-only retrieval; not connected to production request handlers.
import { adviceArticles } from '../../data/advice.ts';
import { aiKnowledge } from '../../data/ai-knowledge.ts';

type Knowledge = { id: string; title: string; text: string; url?: string; kind: 'article' | 'legacy' | 'page' };
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const stop = new Set(['ako','co','je','sa','na','mi','mam','pre','pri','do','to','po','ze','prosim','mozem']);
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
let index: {doc:Knowledge; title:Set<string>; body:Set<string>}[] | undefined;
export function retrieveTomasKnowledge(question:string, limit=4, extra: Knowledge[] = []): Knowledge[] {
  if (!index) index=documents().map(doc=>({doc,title:terms(doc.title),body:terms(doc.text)}));
  const q=terms(question.slice(0,2000));
  const qc=conceptTerms(question.slice(0,2000));
  return [...index,...extra.map(doc=>({doc,title:terms(doc.title),body:terms(doc.text)}))].map(x=>({doc:x.doc,score:[...q].reduce((n,t)=>n+(x.title.has(t)?4:0)+(x.body.has(t)?1:0),0)+[...qc].reduce((n,c)=>n+(conceptTerms(x.doc.title).has(c)?2:0)+(conceptTerms(x.doc.text).has(c)?0.5:0),0)}))
    .filter(x=>x.score>0).sort((a,b)=>b.score-a.score || Number(b.doc.kind==='article')-Number(a.doc.kind==='article'))
    .slice(0,Math.max(0,Math.min(8,Math.floor(limit)||0))).map(x=>({...x.doc,text:x.doc.text.slice(0,4000)}));
}
