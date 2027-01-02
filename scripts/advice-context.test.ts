import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adviceArticles, findAdviceArticle } from '../src/data/advice.ts';
import { adviceBrand, adviceScope, relatedAdvice } from '../src/lib/advice-context.ts';
import { maximGuaranteeArticleCopy } from '../src/lib/maxim-guarantee-article.ts';
import { HP_TONER_HELP_PATH } from '../src/lib/hp-toner-help.ts';
import { hpPlusRestriction, supplierCurrentChipGuarantee } from '../src/lib/product-chip.ts';

const read = (p: string) => readFileSync(p, 'utf8');

test('every advice article is unique, related recommendations never cross printer brands, all article links resolve', () => {
  assert.equal(new Set(adviceArticles.map(a=>a.slug)).size, adviceArticles.length);
  for (const article of adviceArticles) {
    const brand = adviceBrand(article.slug);
    if (brand) assert.ok(adviceScope(article.slug)?.includes(brand), article.slug);
    const related = relatedAdvice(article, adviceArticles);
    assert.ok(related.length > 0, article.slug);
    assert.ok(related.length <= 3);
    for (const item of related) {
      assert.notEqual(item.slug, article.slug);
      assert.ok(!adviceBrand(item.slug) || adviceBrand(item.slug) === brand, article.slug+' -> '+item.slug);
    }
    for (const link of [...article.links, ...article.sections.flatMap(s=>s.links||[])]) {
      const match = link.href.match(/^\/poradna\/([^/?#]+)$/);
      if (match) assert.ok(findAdviceArticle(match[1]), article.slug+' -> '+link.href);
      if (link.href === HP_TONER_HELP_PATH) assert.ok(brand === 'HP' || /len pre tlačiarne HP/i.test(link.label));
    }
  }
});

test('HP+ article starts with the scope, practical purchase advice, precise settings and retained mandatory restriction', () => {
  const article = findAdviceArticle('hp-plus-a-kompatibilne-tonery-nastavenie-tlaciarne')!;
  assert.match(adviceScope(article.slug)!, /Len pre tlačiarne HP.*Canon.*Brother.*Epson.*Xerox/);
  assert.match(article.answer, /nemá aktivované HP\+.*vhodné kompatibilné tonery/);
  assert.match(article.answer, /pri niektorých modeloch.*nastavenia/);
  assert.match(article.answer, /aktivovaným HP\+.*originálne kazety HP/);
  assert.ok(article.sources!.length >= 5);
  assert.match(JSON.stringify(article.sections), /Cartridge Policy/);
  assert.match(JSON.stringify(article.sections), /Cartridge Protection/);
  assert.match(JSON.stringify(article.sections), /bezpečnostné opravy/);
  assert.doesNotMatch(maximGuaranteeArticleCopy('toner-bez-cipu-no-chip-co-to-znamena')!.text,/HP\+/);
});

test('the purchase journey does not have a global HP+ link or lead with troubleshooting; specific product restrictions remain', () => {
  for (const file of ['src/components/Footer.astro','src/components/MobileMenu.astro','src/pages/kosik.astro','src/pages/pokladna.astro']) {
    assert.doesNotMatch(read(file), /HP_TONER_HELP_PATH|hp-plus-a-kompatibilne-tonery|HP\+/);
  }
  assert.doesNotMatch(read('src/components/MaximGuaranteeDialog.astro'), /HP\+/);
  assert.match(read('src/components/MaximGuaranteeDialog.astro'), /Úplné podmienky/);
  const service = read('src/components/ProductCustomerService.astro');
  assert.ok(service.indexOf('MAXIM_CHIP_SUPPORT}</p>') > service.indexOf('id="pomoc-s-naplnou"'));
  for (const file of ['src/pages/produkt/[slug].astro','src/scripts/product-detail.js']) assert.match(read(file), /Odborná pomoc aj po nákupe/);
  for (const name of ['Canon CRG-075','Brother TN-2421','Xerox 006R04360','Epson 113']) {
    const product = { name:name+' kompatibilný toner s čipom', product_type_key:'compatible', compatible_printers:[name] };
    assert.equal(hpPlusRestriction(product), '');
  }
  const hp = {name:'HP W1350A kompatibilný toner s čipom',product_type_key:'compatible',compatible_printers:['HP LaserJet M209dw']};
  assert.match(hpPlusRestriction(hp), /HP\+.*M209dwe/);
  assert.equal(hpPlusRestriction({...hp,product_type_key:'original'}),'');
  assert.ok(supplierCurrentChipGuarantee(hp));
  assert.equal(supplierCurrentChipGuarantee({...hp,name:'HP W1350A kompatibilný toner bez čipu'}),'');
});

test('advice notes are calm practical tips by default; specific physical safety cautions remain distinguished', () => {
  const hp = findAdviceArticle('hp-plus-a-kompatibilne-tonery-nastavenie-tlaciarne')!;
  const notes = hp.sections.filter(s=>s.note);
  assert.equal(notes.length,4);
  assert.ok(notes.every(s=>s.noteLabel && s.noteKind !== 'warning'));
  assert.ok(notes.some(s=>s.noteLabel === 'Správny výber tonera' && /AI Tomáš/.test(s.note!)));
  assert.ok(notes.some(s=>s.noteLabel === 'Tip k aktualizáciám' && /bezpečnostné opravy.*aktualizáciu nechajte dokončiť/.test(s.note!)));
  assert.ok(notes.some(s=>s.noteLabel === 'Ak máte aktivované HP+' && /originálnu kazetu HP/.test(s.note!)));
  const warnings = adviceArticles.flatMap(a=>a.sections.filter(s=>s.noteKind==='warning').map(()=>a.slug));
  assert.deepEqual(warnings.sort(), ['ako-bezpecne-vymenit-toner','opakujuce-sa-bodky-na-vytlacku','vysypany-toner-bezpecne-cistenie']);
  assert.match(read('src/components/AdviceArticlePage.astro'), /section.noteKind === "warning".*"advice-note--warning"/);
  assert.match(read('src/styles/advice.css'), /\.advice-note\{[^}]*background:#f1f7fc/);
  assert.match(read('src/styles/advice.css'), /\.advice-note--warning\{[^}]*background:#fff7df/);
});

test('all purchase guides and model suggestions are scoped and the former Canon HP+ regression is gone', async () => {
  const {retrieveTomasKnowledge}=await import('../src/lib/ai-grounding/knowledge.ts');
  const {productAdviceLink,queryAdviceBrands}=await import('../src/lib/advice-context.ts');
  assert.deepEqual([...queryAdviceBrands('Konica Minolta TN423 kompatibilný toner')], ['Konica Minolta']);
  assert.deepEqual([...queryAdviceBrands('TN-423')], []);
  assert.deepEqual([...queryAdviceBrands('TN-2421')], ['Brother']);
  for(const question of ['Mám Canon CRG-075, môžem kúpiť kompatibilný toner?','Bude kompatibilný toner CRG075 fungovať v Canon?','Mám Canon MF a potrebujem tonery 075H, musím meniť nastavenia?','Canon CRG-075 s čipom – čo znamená?','CRG-069H kompatibilný toner']){
    const result=retrieveTomasKnowledge(question,4);
    assert.match(result[0].id,/^canon-kompatibilne-tonery-vyber:/,question);
    assert.ok(result.every(x=>!/^hp-|^legacy:hp-plus/.test(x.id)),question);
  }
  for(const slug of ['hp-3302fdw-tonery-219a-alebo-219x','hp-4302fdw-tonery-220a-alebo-220x']){
    assert.ok(relatedAdvice(findAdviceArticle(slug)!,adviceArticles).every(x=>!/^aky-toner-do-hp-|^hp-142a|^hp-w1420a/.test(x.slug)));
  }
  assert.equal(productAdviceLink({name:'Canon CRG075',compatible_printers:['Canon i-SENSYS MF664Cdw']},'toner')?.href,'/poradna/canon-kompatibilne-tonery-vyber');
  assert.equal(productAdviceLink({name:'HP W1350A',compatible_printers:['HP LaserJet M209dw']},'toner'),undefined);
  assert.equal(productAdviceLink({name:'Xerox toner',compatible_printers:['Xerox C315']},'toner'),undefined);
  assert.equal(productAdviceLink({name:'Brother TN-248',compatible_printers:['Brother DCP-L3520CDW']},'toner')?.href,'/poradna/brother-kompatibilne-tonery-vyber');
});

test('advice-only search prioritizes explicit HP+ and model-specific articles without switching brands', async () => {
  const {searchAdviceArticles,cleanAdviceQuery,ADVICE_SEARCH_MAX}=await import('../src/lib/advice-search.ts');
  const hp='hp-plus-a-kompatibilne-tonery-nastavenie-tlaciarne';
  for(const [query,slug] of [
    ['HP+',hp],['HP plus',hp],['hp +',hp],['HP M255',hp],['HP 207X',hp],
    ['W1350X',hp],['ako vypnúť kontrolu originality HP+',hp],['Ako zistím či mám HP+',hp],
    ['firmvér','aktualizacia-firmveru-a-kompatibilny-toner'],['firmware','aktualizacia-firmveru-a-kompatibilny-toner'],
    ['CRG075','canon-kompatibilne-tonery-vyber'],['CRG-075H','canon-kompatibilne-tonery-vyber'],
    ['Brother TN 2421','brother-kompatibilne-tonery-vyber'],['Supply Memory Error','hp-supply-memory-error-co-robit'],
    ['Xerox východná norma','xerox-vychodna-a-zapadna-norma'],
    ['Tlačiareň nerozpoznala toner','tlaciaren-po-vymene-nerozpoznala-toner'],
    ['pásy na výtlačku','tlaciaren-tlaci-pasy-alebo-bledo'],
  ]) {
    const found=searchAdviceArticles(query);
    assert.equal(found[0]?.slug,slug,query);
    assert.ok(found.every(a=>adviceArticles.includes(a)));
    assert.equal(new Set(found.map(a=>a.slug)).size,found.length);
  }
  for(const q of ['Canon CRG075','CRG-075H','Brother TN-2421','Xerox východná norma'])assert.ok(searchAdviceArticles(q).every(a=>a.slug!==hp),q);
  for(const q of ['', '   ', '<script>alert(1)</script>', 'qwertyxyz', 'Canon HP+']) assert.deepEqual(searchAdviceArticles(q),[],q);
  assert.equal(cleanAdviceQuery('x'.repeat(1000)).length,ADVICE_SEARCH_MAX);
  assert.equal(cleanAdviceQuery('  HP+\n\t  '),'HP+');
});

test('article search form is limited to advice pages and result queries are not indexable or cacheable', () => {
  const form=read('src/components/AdviceSearch.astro');
  assert.match(form,/action="\/poradna#vysledky-poradne" method="get"/);
  assert.match(form,/name="q" type="search"/);
  assert.match(form,/HP\+ a nastavenia/);
  for(const f of ['src/pages/poradna.astro','src/components/AdviceArticlePage.astro','src/components/AdviceCategoryPage.astro'])assert.match(read(f),/<AdviceSearch\b/);
  for(const f of ['src/components/Header.astro','src/components/Footer.astro','src/pages/produkt/[slug].astro','src/pages/kosik.astro','src/pages/pokladna.astro'])assert.doesNotMatch(read(f),/AdviceSearch/);
  const hub=read('src/pages/poradna.astro');
  assert.match(hub,/noindex=\{hasQuery\}/);
  assert.match(hub,/private, no-store, must-revalidate/);
  assert.match(hub,/href=\{\x60\/poradna\/\$\{article.slug\}\x60\}/);
  assert.match(hub,/data-ask-tomas>Opýtať sa AI Tomáša/);
});
