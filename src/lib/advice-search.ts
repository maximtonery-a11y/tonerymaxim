import { adviceArticles, type AdviceArticle } from "../data/advice.ts";
import { adviceBrand, queryAdviceBrands } from "./advice-context.ts";

export const ADVICE_SEARCH_MAX = 150;
export function cleanAdviceQuery(value: unknown): string {
  return String(value ?? "").replace(/[\x00-\x1f\x7f]/g," ").trim().slice(0, ADVICE_SEARCH_MAX).trim();
}

function normalized(value:string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
    .replace(/\bhp\s*(?:\+|[- ]?plus\b)/g,"hpplus")
    .replace(/\b(?:firmware)\b/g,"firmver")
    .replace(/\b(crg|cf|ce|tn|dr|w|q|tk|tl|m|mf|mfc|dcp|hl|t)[ -]+(?=\d)/g,"$1")
    .replace(/[^a-z0-9]+/g," ").trim();
}

const stop = new Set("ako co kto kde kedy preco ci mam nemam ma maju mat mozem moze by som sa si je su sme pri pre do od na o v vo s so z zo a aj alebo ten ta to toto mi moj moja moje mna chcem potrebujem prosim".split(" "));
function stem(word:string): string {
  // Technical terms and common Slovak inflections; never truncate OEM codes,
  // printer models, brand names, or short numeric capacity identifiers.
  if (/\d/.test(word)) return word;
  if (/^firmver/.test(word)) return "firmver";
  if (/^nastav/.test(word)) return "nastav";
  if (/^vypn/.test(word)) return "vypn";
  if (/^kontrol/.test(word)) return "kontrol";
  if (/^originalit/.test(word)) return "originalit";
  if (/^zist/.test(word)) return "zist";
  if (/^aktiv/.test(word)) return "aktiv";
  if (/^aktualizac/.test(word)) return "aktualizac";
  if (/^vymen/.test(word)) return "vymen";
  if (/^(?:nerozpoz|nerozpozn)/.test(word)) return "nerozpoz";
  if (/^tlaciar/.test(word)) return "tlaciar";
  if (/^kompatibiln/.test(word)) return "kompatibiln";
  if (/^originaln/.test(word)) return "originaln";
  if (/^vytazn/.test(word)) return "vytazn";
  if (/^vytlac/.test(word)) return "vytlac";
  if (/^(?:pasy|pasoch|pasov|pruh)/.test(word)) return "pruh";
  if (/^(?:flak|skvrn)/.test(word)) return "skvrn";
  if (/^bled/.test(word)) return "bled";
  if (/^kompatibilit/.test(word)) return "kompatibilit";
  if (/^toner/.test(word)) return "toner";
  if (/^kazet/.test(word)) return "kazet";
  if (/^cip(?:om|u|y|ov|e|mi)?$/.test(word)) return "cip";
  if (/^zaruk/.test(word)) return "zaruk";
  if (/^atrament/.test(word)) return "atrament";
  return word;
}
function tokens(value:string): Set<string> {
  return new Set(normalized(value).split(" ").filter(Boolean).map(stem));
}
type Entry = { article:AdviceArticle; title:string; headline:Set<string>; topics:Set<string>; sections:Set<string>; body:Set<string> };
const index:Entry[] = adviceArticles.map(article => ({
  article,
  title:normalized(article.title),
  headline:tokens(article.title),
  topics:tokens(article.topics.join(" ")),
  sections:tokens([article.description,...article.sections.map(s=>s.heading),...article.faq.map(f=>f.question)].join(" ")),
  body:tokens([article.answer,...article.sections.flatMap(s=>[...s.paragraphs,...(s.bullets||[]),...(s.steps||[]),s.note||""]),...article.faq.map(f=>f.answer)].join(" ")),
}));

export function searchAdviceArticles(query:unknown): AdviceArticle[] {
  const clean=cleanAdviceQuery(query);
  const normal=normalized(clean);
  if (!normal) return [];
  const all=[...tokens(clean)];
  const useful=all.filter(t=>!stop.has(t));
  const terms=(useful.length?useful:all).slice(0,12);
  const brands=queryAdviceBrands(clean);
  if(terms.includes("hpplus")) brands.add("HP");
  const ranked=index.flatMap(({article,title,headline,topics,sections,body})=>{
    const brand=adviceBrand(article.slug);
    if(brands.size===1&&brand&&!brands.has(brand))return [];
    const weights=terms.map(t=>headline.has(t)?12:topics.has(t)?9:sections.has(t)?6:body.has(t)?2:0);
    // Product codes and specific error terms must occur in the article. Generic
    // articles must not be suggested solely because they mention "toner".
    if(weights.some(w=>w===0))return [];
    const phrase=title===normal?25:title.includes(normal)?10:0;
    const directHpPlus=terms.includes("hpplus")&&headline.has("hpplus")?30:0;
    return [{article,score:weights.reduce<number>((a,b)=>a+b,0)+phrase+directHpPlus+(brand&&brands.has(brand)?4:0)}];
  });
  return ranked.sort((a,b)=>b.score-a.score).map(r=>r.article);
}
