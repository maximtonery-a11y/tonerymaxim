import { appendFile, readdir, unlink } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { decryptPrivateLine, encryptPrivateLine, ensurePrivateDir, TM_DATA_ROOT } from './secure-persistence.ts';

const directory = join(TM_DATA_ROOT, 'photo-metrics');
const methods = ['scan', 'local', 'openai'] as const;
const steps = [
  'start',
  'choice',
  'offers',
  'empty',
  'error',
  'timeout',
  'cancel',
  'denied',
  'click',
  'cart',
  'yes',
  'no',
] as const;
export type Method = (typeof methods)[number];
export type Step = (typeof steps)[number];
type Row = { id: string; method: Method; step: Step; time: number; visitor?: string };
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bratislava' });
export const dayKey = (time = Date.now()) => dayFormat.format(time);
function shift(date: string, days: number) {
  return new Date(Date.parse(date + 'T12:00Z') + days * 86400000).toISOString().slice(0, 10);
}

export function parseEvent(raw: string) {
  const x = JSON.parse(raw);
  if (
    !x ||
    Object.keys(x).sort().join() !== 'id,method,step' ||
    typeof x.id !== 'string' ||
    !uuid.test(x.id) ||
    !methods.includes(x.method) ||
    !steps.includes(x.step)
  )
    return null;
  return { id: x.id as string, method: x.method as Method, step: x.step as Step };
}

let cleaned = '';
async function files(dir: string, today: string) {
  const names = (await readdir(dir)).filter((n) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(n));
  const first = shift(today, -89);
  for (const n of names)
    if (n < first) {
      await unlink(join(dir, n)).catch((e) => {
        if (e.code !== 'ENOENT') throw e;
      });
    }
  cleaned = dir + today;
  return names.filter((n) => n >= first).sort();
}

export async function record(row: Row, dir = directory) {
  const today = dayKey(row.time);
  await ensurePrivateDir(dir);
  if (cleaned !== dir + today) await files(dir, today);
  await appendFile(join(dir, today + '.jsonl'), encryptPrivateLine(JSON.stringify(row)) + '\n', { mode: 0o600 });
}

// A confirmed search may have several choices or page loads. Count each attempt once,
// even when keepalive requests arrive out of sequence or a browser restores a tab.
type Attempt = { start?: Row; events: Map<Step, number> };
function totals(attempts: Attempt[]) {
  const visitors = new Set<string>();
  const out = {
    browsers: 0,
    searches: 0,
    offers: 0,
    empty: 0,
    choiceOnly: 0,
    errors: 0,
    denied: 0,
    timeouts: 0,
    cancelled: 0,
    unfinished: 0,
    productClicks: 0,
    cartAdds: 0,
    yes: 0,
    no: 0,
    unrated: 0,
  };
  for (const { start, events: e } of attempts) {
    if (!start?.visitor) continue;
    visitors.add(start.visitor);
    out.searches++;
    if (e.has('offers')) {
      out.offers++;
      if (e.has('click')) out.productClicks++;
      if (e.has('cart')) out.cartAdds++;
      if (!e.has('yes') && !e.has('no')) out.unrated++;
      else if ((e.get('yes') || 0) > (e.get('no') || 0)) out.yes++;
      else out.no++;
    } else {
      const outcomes = {
        empty: 'empty',
        error: 'errors',
        denied: 'denied',
        timeout: 'timeouts',
        cancel: 'cancelled',
        choice: 'choiceOnly',
      } as const;
      const last = (Object.keys(outcomes) as (keyof typeof outcomes)[])
        .filter((s) => e.has(s))
        .sort((a, b) => e.get(b)! - e.get(a)!)[0];
      out[last ? outcomes[last] : 'unfinished']++;
    }
  }
  out.browsers = visitors.size;
  return out;
}

// Run only in the application container. No public read endpoint.
export async function photoReport(days = 7, end = dayKey(), dir = directory, today = dayKey()) {
  if (
    !Number.isInteger(days) ||
    days < 1 ||
    days > 90 ||
    !/^\d{4}-\d\d-\d\d$/.test(end) ||
    shift(end, 0) !== end ||
    end > today ||
    shift(end, 1 - days) < shift(today, -89)
  )
    throw Error('Neplatné obdobie (posledných 90 dní).');
  const from = shift(end, 1 - days);
  const index = new Map<string, Attempt>();
  let unreadable = 0;
  await ensurePrivateDir(dir);
  // Include late outcomes after local midnight, only for searches started in range.
  for (const f of await files(dir, today)) {
    const day = f.slice(0, 10);
    if (day < from || day > shift(end, 1)) continue;
    const input = createReadStream(join(dir, f), { encoding: 'utf8' });
    for await (const line of createInterface({ input, crlfDelay: Infinity })) {
      const plain = decryptPrivateLine(line);
      if (!plain || plain === line) {
        unreadable++;
        continue;
      }
      const row: Row = JSON.parse(plain);
      const key = row.method + row.id;
      const attempt: Attempt = index.get(key) || { events: new Map() };
      if (row.step === 'start') {
        if (day <= end && (!attempt.start || row.time < attempt.start.time)) attempt.start = row;
      } else attempt.events.set(row.step, Math.max(row.time, attempt.events.get(row.step) || 0));
      index.set(key, attempt);
    }
  }
  const all = [...index.values()].filter((a) => a.start);
  for (const a of all)
    for (const [step, time] of a.events) {
      if (Math.abs(time - a.start!.time) > 31 * 60_000) a.events.delete(step);
    }
  return {
    from,
    to: end,
    zone: 'Europe/Bratislava',
    unreadable,
    total: totals(all),
    byMethod: Object.fromEntries(methods.map((m) => [m, totals(all.filter((a) => a.start!.method === m))])),
  };
}
