import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adviceArticles, findAdviceArticle } from '../src/data/advice.ts';
import { XEROX_REGION_SLUG, XEROX_IDENTIFY_SLUG, XEROX_CODES_SLUG, XEROX_ERROR_SLUG, xeroxRegionAdvice } from '../src/data/xerox-region-advice.ts';
import { retrieveTomasKnowledge } from '../src/lib/ai-grounding/knowledge.ts';
import { advisorLinks } from '../src/lib/ai-advisor-links.ts';
import { guideIds } from '../src/lib/ai-grounding/service-guides.ts';
import { regionalOptions, regionOf } from '../src/lib/xerox-region.ts';

const slugs = [XEROX_REGION_SLUG,XEROX_IDENTIFY_SLUG,XEROX_CODES_SLUG,XEROX_ERROR_SLUG];
test('Four articles are published, interlinked, readable and cite documentation', () => {
  assert.equal(xeroxRegionAdvice.length,4);
  for (const slug of slugs) {
    const a=findAdviceArticle(slug)!;
    assert.ok(a && a.answer.length>100 && a.faq.length>=3 && a.sources!.length>=3);
    assert.equal(adviceArticles.filter(x=>x.slug===slug).length,1);
    for(const other of slugs.filter(s=>s!==slug)) assert.ok(a.links.some(l=>l.href==='/poradna/'+other));
    assert.ok(a.sources!.every(s=>s.href.startsWith('https://')));
  }
});
test('Regional OEM questions retrieve the specific documented family, not only generic advice',()=>{
  for(const [q,code,region] of [
    ['Na Xerox C310 som používal 006R04360. Je to východná norma?','006R04360','EEU'],
    ['Xerox C320 006R04835 ktorý región?','006R04835','EEU'],
    ['Mám toner Xerox 106R03488 aký región?','106R03488','EEU'],
    ['Xerox 006R04364 západná norma?','006R04364','WEU'],
    ['Mám Xerox C235 a toner 006R04398. Ktorá norma?','006R04398','EEU'],
    ['Čo je 006R04725 za regionálny toner Xerox?','006R04725','WEU'],
  ]) {
    const results=retrieveTomasKnowledge(q,4);
    assert.ok(results.some(r=>r.kind==='article' && r.url?.includes(XEROX_CODES_SLUG) && r.text.split('\n').some(line=>line.includes(code)&&line.includes(region))), q);
  }
  assert.ok(retrieveTomasKnowledge('Ako zistím región tlačiarne Xerox C315?',4).some(r=>r.url?.includes(XEROX_IDENTIFY_SLUG)&&r.text.includes('Testovacie stránky')));
  assert.ok(guideIds('Mám chybu 42 na Xerox C310').has('xerox-region-error'));
  assert.ok(retrieveTomasKnowledge('Mám chybu 42 na Xerox C310',4).some(r=>r.id==='legacy:xerox-region-error'));
  assert.ok(!guideIds('Máte skladom HP 207A?').has('xerox-region'));
});
test('AI article links are specific allowed internal routes',()=>{
  for(const faq of ['xerox-region','xerox-region-error']) {
    const urls=advisorLinks({faq,intent:'compatibility'}).map(a=>a.url);
    assert.ok(urls.length===3&&urls.every(u=>slugs.includes(u.replace('/poradna/',''))));
  }
});
test('Product block is concise and still supports optional code check without changing catalogue',()=>{
  const component=readFileSync(new URL('../src/components/XeroxRegion.astro',import.meta.url),'utf8');
  assert.match(component,/region-help-links/);
  assert.match(component,/data-ask-tomas/);
  assert.match(component,/XEROX_REGION_SLUG/);
  assert.match(component,/XEROX_IDENTIFY_SLUG/);
  assert.match(component,/<summary>Overiť kód tonera<\/summary>/);
  assert.doesNotMatch(component,/printerGuides|data-guide-models|Testovacie stránky kvality/);
  const a={name:'Xerox 006R04360 čierny renovovaný toner Patent Free – východná norma (EEU)',color:'Čierna',price:60.65,slug:'xerox-e',compatible_printers:['Xerox C315']};
  const b={...a,name:'Xerox 006R04364 čierny renovovaný toner Patent Free – západná norma (WEU)',slug:'xerox-w'};
  assert.equal(regionOf(a),'EEU');assert.equal(regionOf(b),'WEU');
  assert.equal(regionalOptions(a,[b])?.options['006R04364']?.path,'/produkt/xerox-w');
  assert.equal(regionalOptions({name:'Brother TN-2411 čierny toner'},[]),undefined);
});

test('Offline assistant answers regional questions rather than recommending a different cartridge',async()=>{
  const {xeroxRegionAnswer,isXeroxRegionQuestion}=await import('../src/lib/xerox-region-advisor.ts');
  for(const [question,expected] of [
    ['Mám Xerox C310, toner 006R04360, je EEU?',/006R04360.*EEU/],
    ['Čo znamená WEU?',/západná norma/],
    ['Xerox C310 hlási chybu 42, čo robiť?',/42/],
    ['Xerox C320 006R04835 ktorý región?',/006R04835.*EEU/],
  ] as const){
    const result=await xeroxRegionAnswer(question);
    assert.ok(result,question);
    assert.match(result.answer.join(' '),expected);
    assert.equal(result.products.length,0);
    assert.ok(result.sources.length>=2);
  }
  assert.equal(isXeroxRegionQuestion('Chcem kúpiť toner Xerox C310 EEU'),false);
  assert.equal(isXeroxRegionQuestion('Koľko stojí Xerox 006R04360 EEU?'),false);
  assert.equal(isXeroxRegionQuestion('Aký región?', '/produkt/xerox-c310-006r04360'),true);
});
