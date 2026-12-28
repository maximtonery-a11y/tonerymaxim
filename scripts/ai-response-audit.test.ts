import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseAudit, recordAiAudit, readAiAudit } from '../src/lib/ai-response-audit.ts';

const request = (cookie = '') => new Request('https://www.tonerymaxim.sk/api/ai-events', { headers: { cookie } });
test('audit separates explicit tests and owner, stores text only with consent and skips personal data', () => {
  const turn = { session: randomUUID(), turn: randomUUID(), status: 'answered', question: 'Pasuje TN-2421?', answer: 'Áno, 3000 strán.' };
  const without = parseAudit(request(), 'answer', turn, {});
  assert.equal(without?.status, 'answered');
  assert.equal(without?.question, undefined);
  const withConsent = parseAudit(request('tm_analytics_consent=1'), 'answer', turn, {});
  assert.equal(withConsent?.question, turn.question);
  assert.equal(withConsent?.answer, turn.answer);
  assert.equal(parseAudit(request(), 'answer', { ...turn, test: true }, {})?.test, true);
  assert.equal(parseAudit(request('tm_analytics_owner=1'), 'question', turn, {})?.test, true);
  assert.equal(parseAudit(request(), 'question', { ...turn, session: 'email@example.com' }, {}), null);
  for (const question of ['Môj e-mail test@example.com', 'Telefón 0901 234 567', 'číslo objednávky 123456', 'Moja adresa je Hlavná 1', 'IBAN SK123']) {
    assert.equal(parseAudit(request('tm_analytics_consent=1'), 'answer', { ...turn, question }, {})?.question, undefined);
  }
  assert.equal(parseAudit(request('tm_analytics_consent=1'), 'answer', { ...turn, answer: 'Kontaktujte nás na info@example.com' }, {})?.answer, undefined);
});

test('protected pairs, local weekly ranges, question correlation, no recorded answer and test split', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'tm-ai-audit-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const time = Date.parse('2026-12-20T23:05:00Z'); // Monday 21 December locally
  const session = randomUUID(), turn = randomUUID();
  const base = { session, turn, question: 'Pasuje TN-2421?', answer: 'Áno, 3000 strán.', status: 'answered' };
  const save = async (type: string, value: any, detail: any = {}, when=time) => {
    const row = parseAudit(request('tm_analytics_consent=1'), type, value, detail, when);
    assert.ok(row);
    await recordAiAudit(row,dir);
  };
  await save('answer',base); // answer may arrive before start
  await save('question',base);
  await save('question',base); // retry must not inflate counts
  await save('product_results',base);
  await save('feedback',base,{vote:'down'});
  await save('handoff_sent',base);
  await save('question',{...base,turn:randomUUID()});
  const failed = {...base,turn:randomUUID(),status:'error'};
  await save('question',failed); await save('answer',failed);
  const uncertain = {...base,turn:randomUUID(),status:'uncertain'};
  await save('question',uncertain); await save('answer',uncertain);
  const marked = {...base,test:true,turn:randomUUID(),session:randomUUID()};
  await save('question',marked); await save('answer',marked);
  const prior = {...base,turn:randomUUID()};
  await save('question',prior,{},Date.parse('2026-12-20T22:59:00Z'));
  const r = await readAiAudit(false,dir,'2026-12-28');
  assert.equal(r.periods[0].from,'2026-12-21');
  assert.equal(r.periods[0].to,'2026-12-27');
  assert.deepEqual(r.periods[0].normal,{questions:4,sessions:1,answered:1,uncertain:1,errors:1,noRecordedAnswer:1,withProducts:1,handoffs:1,helpful:0,unhelpful:1,pairsAvailable:3});
  assert.equal(r.periods[0].tests.questions,1);
  assert.equal(r.periods[1].normal.questions,1);
  assert.deepEqual(r.pairs,[]);
  assert.ok(!JSON.stringify(r).includes(base.question));
  assert.ok(!JSON.stringify(r).includes(session));
  const privateReport = await readAiAudit(true,dir,'2026-12-28');
  assert.equal(privateReport.pairs.length,3);
  assert.equal(privateReport.pairs[0].vote,'down');
  assert.equal(privateReport.pairs[0].question,base.question);
  assert.ok(!JSON.stringify(privateReport).includes(turn));
  const encrypted = await readFile(join(dir,'2026-12-21.jsonl'),'utf8');
  assert.ok(!encrypted.includes(base.question) && !encrypted.includes(base.answer) && !encrypted.includes(turn));
  await readAiAudit(false,dir,'2027-02-01');
  assert.deepEqual(await readdir(dir),[]);
});

test('widget and admin integration remains separate from the AI API and protects displayed text', async () => {
  const ui=await readFile(new URL('../src/scripts/ai-sales-assistant.js',import.meta.url),'utf8');
  const admin=await readFile(new URL('../src/pages/admin/ai-tomas-unanswered.astro',import.meta.url),'utf8');
  const event=await readFile(new URL('../src/pages/api/ai-events.ts',import.meta.url),'utf8');
  assert.match(ui,/ai_tomas_test/);
  assert.match(ui,/trackEvent\('question',\{\},auditContext\)/);
  assert.match(ui,/auditAnswer\(auditContext,'error',question/);
  assert.match(ui,/trackEvent\('feedback',\{vote:button.dataset.aiVote\},auditContext\)/);
  assert.match(ui,/removeItem\('tm_ai_audit_session'\)/);
  assert.match(admin,/readAiAudit\(authorized\)/);
  assert.match(admin,/isAdminLocked\(\{/);
  assert.match(admin,/\{authorized && <>.*data\.items/s);
  assert.match(event,/try\{const row=parseAudit.*recordAiAudit\(row\);\}catch\{\}/);
});
