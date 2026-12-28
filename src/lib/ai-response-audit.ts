import { appendFile, readdir, stat, unlink } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { decryptPrivateLine, encryptPrivateLine, ensurePrivateDir, TM_DATA_ROOT } from './secure-persistence.ts';

const directory = join(TM_DATA_ROOT, 'ai', 'response-audit');
const maximumDayBytes = 4 * 1024 * 1024;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const localDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bratislava' });
const dayKey = (time = Date.now()) => localDay.format(time);
const shift = (date: string, days: number) => new Date(Date.parse(date + 'T12:00Z') + days * 86400000).toISOString().slice(0, 10);
const types = ['question', 'answer', 'product_results', 'handoff_sent', 'feedback'] as const;
type Kind = typeof types[number];
type Status = 'answered' | 'uncertain' | 'error';
type Row = { time: number; type: Kind; session: string; turn: string; test: boolean; status?: Status; vote?: 'up' | 'down'; question?: string; answer?: string };

const cookie = (request: Request, name: string) => request.headers.get('cookie')?.split(';').map(x => x.trim()).find(x => x.startsWith(name + '='))?.slice(name.length + 1);
// Free text cannot be guaranteed anonymous. Exclude risky topics entirely, rather
// than retaining an address, order history, payment information or contact details.
function safePair(question: unknown, answer: unknown) {
  if (typeof question !== 'string' || typeof answer !== 'string' || !question.trim() || !answer.trim()) return {};
  const pair = question + '\n' + answer;
  const normalized = pair.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/@|https?:|www\.|(?:\+\d[\d ()-]{7,}|\b\d{7,}\b|\b0[29]\d[\d ()-]{6,}|\b\d{3}\s\d{2}\b)|\b(?:iban|bic|swift|pin|heslo|password|token|rodne|obciansk|cestovny pas|ico|dic|ic dph|psc|ulica|adresa|telefon|email|e-mail|kontaktujte|moje meno|volam sa|meno a priezvisko|priezvisko|faktur|objednavk[ayue]\s*(?:c\.?|cislo|#|\d)|cislo objednavky|stav objednavky|moja objednavka|mojej objednavky|sledovanie zasielky|tracking|cislo uctu|platobna karta|cislo karty)\w*/i.test(normalized)) return {};
  const clean = (x: string, n: number) => x.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g,' ').trim().slice(0,n);
  return { question: clean(question, 600), answer: clean(answer, 2400) };
}

export function parseAudit(request: Request, type: string, raw: any, detail: any, time = Date.now()): Row | null {
  if (!types.includes(type as Kind) || !raw || typeof raw.session !== 'string' || typeof raw.turn !== 'string' || !uuid.test(raw.session) || !uuid.test(raw.turn)) return null;
  const test = raw.test === true || cookie(request, 'tm_analytics_owner') === '1';
  const row: Row = { time, type: type as Kind, session: raw.session, turn: raw.turn, test };
  if (type === 'answer') {
    row.status = raw.status === 'error' ? 'error' : raw.status === 'uncertain' ? 'uncertain' : 'answered';
    if (cookie(request, 'tm_analytics_consent') === '1' || test) Object.assign(row, safePair(raw.question, raw.answer));
  }
  if (type === 'feedback' && (detail?.vote === 'up' || detail?.vote === 'down')) row.vote = detail.vote;
  return row;
}

let lastCleanup = '';
async function files(dir: string, today: string) {
  const names = (await readdir(dir)).filter(n => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(n));
  const oldest = shift(today, -29);
  for (const n of names) if (n.slice(0, 10) < oldest) await unlink(join(dir, n)).catch(() => {});
  lastCleanup = dir + today;
  return names.filter(n => n.slice(0,10) >= oldest).sort();
}

export async function recordAiAudit(row: Row, dir = directory) {
  const today = dayKey(row.time);
  await ensurePrivateDir(dir);
  if (lastCleanup !== dir + today) await files(dir, today);
  const target = join(dir, today + '.jsonl');
  if (((await stat(target).catch(() => null))?.size ?? 0) >= maximumDayBytes) return;
  await appendFile(target, encryptPrivateLine(JSON.stringify(row)) + '\n', { mode: 0o600 });
}

function weekRanges(today: string) {
  const weekday = new Date(today + 'T12:00Z').getUTCDay();
  const monday = shift(today, -((weekday + 6) % 7));
  return [{ from: shift(monday,-7),to:shift(monday,-1) }, {from:shift(monday,-14),to:shift(monday,-8)}, {from:monday,to:today}];
}

export async function readAiAudit(includePairs = false, dir = directory, today = dayKey()) {
  await ensurePrivateDir(dir);
  const days = await files(dir, today);
  const ranges = weekRanges(today);
  const rows: Row[] = [];
  let unreadable = 0, limited = false;
  for (const name of days) {
    if (name.slice(0,10) < ranges[1].from) continue;
    const target = join(dir, name);
    if ((await stat(target)).size >= maximumDayBytes) limited = true;
    const lines = createInterface({ input: createReadStream(target), crlfDelay: Infinity });
    for await (const line of lines) {
      try {
        const plain = decryptPrivateLine(line);
        if (!plain || plain === line) throw new Error('invalid');
        const row = JSON.parse(plain) as Row;
        if (!types.includes(row.type) || !uuid.test(row.turn) || !uuid.test(row.session) || !Number.isFinite(row.time)) throw new Error('invalid');
        rows.push(row);
      } catch { unreadable++; }
    }
  }
  // Match events by turn, independent of their arrival order. Never expose session or turn IDs.
  const answers = new Map<string, Row>(), feedback = new Map<string, Row>(), products = new Set<string>(), starts = new Map<string, Row>();
  for (const row of rows) {
    if (row.type === 'question' && !starts.has(row.turn)) starts.set(row.turn, row);
    if (row.type === 'answer' && !answers.has(row.turn)) answers.set(row.turn, row);
    if (row.type === 'feedback' && row.vote && !feedback.has(row.turn)) feedback.set(row.turn, row);
    if (row.type === 'product_results') products.add(row.turn);
  }
  const inRange = (row: Row, range: {from:string;to:string}) => {const day = dayKey(row.time); return day >= range.from && day <= range.to;};
  const summarize = (range: {from:string;to:string}, test: boolean) => {
    const questions = [...starts.values()].filter(r => r.test === test && inRange(r,range));
    const matching = questions.map(r => answers.get(r.turn)).filter((r): r is Row => Boolean(r));
    const votes = [...feedback.values()].filter(r => r.test === test && inRange(r,range));
    return {
      questions: questions.length, sessions: new Set(questions.map(r=>r.session)).size,
      answered: matching.filter(r=>r.status==='answered').length,
      uncertain: matching.filter(r=>r.status==='uncertain').length,
      errors: matching.filter(r=>r.status==='error').length,
      noRecordedAnswer: questions.length - matching.length,
      withProducts: questions.filter(r=>products.has(r.turn)).length,
      handoffs: rows.filter(r=>r.test===test&&r.type==='handoff_sent'&&inRange(r,range)).length,
      helpful: votes.filter(r=>r.vote==='up').length, unhelpful: votes.filter(r=>r.vote==='down').length,
      pairsAvailable: matching.filter(r=>r.question&&r.answer).length
    };
  };
  const periods = ranges.map(range=>({...range, normal:summarize(range,false), tests:summarize(range,true)}));
  const pairs = includePairs ? [...starts.values()].filter(r=>!r.test && inRange(r,ranges[0]) && answers.get(r.turn)?.question && answers.get(r.turn)?.answer)
    .sort((a,b)=>Number(feedback.get(b.turn)?.vote==='down')-Number(feedback.get(a.turn)?.vote==='down') || b.time-a.time)
    .slice(0,20).map(r=>({ question: answers.get(r.turn)!.question!, answer: answers.get(r.turn)!.answer!, status: answers.get(r.turn)!.status, vote: feedback.get(r.turn)?.vote || '' })) : [];
  return { periods, pairs, firstDay:days[0]?.slice(0,10)||null, unreadable, limited };
}
