import { appendFile, readdir, unlink } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { decryptPrivateLine, encryptPrivateLine, ensurePrivateDir, TM_DATA_ROOT } from './secure-persistence.ts';

const directory = join(TM_DATA_ROOT, 'photo-metrics');
export type Step = 'start' | 'offers';
type Row = { id: string; step: Step; time: number; visitor?: string };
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
    Object.keys(x).sort().join() !== 'id,step' ||
    typeof x.id !== 'string' ||
    !uuid.test(x.id) ||
    (x.step !== 'start' && x.step !== 'offers')
  )
    return null;
  return { id: x.id as string, step: x.step as Step };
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
  const starts = new Map<string, Row>();
  const offers = new Map<string, number>();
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
      if (row.step === 'start' && day <= end && row.visitor && !starts.has(row.id)) starts.set(row.id, row);
      if (row.step === 'offers' && !offers.has(row.id)) offers.set(row.id, row.time);
    }
  }
  // Match by attempt, even if requests arrived out of order or the page was reloaded.
  const browsers = new Set<string>();
  const successful = new Set<string>();
  let withResults = 0;
  for (const [id, start] of starts) {
    browsers.add(start.visitor!);
    const result = offers.get(id);
    if (result && Math.abs(result - start.time) <= 31 * 60_000) {
      withResults++;
      successful.add(start.visitor!);
    }
  }
  return {
    from,
    to: end,
    unreadable,
    browsers: browsers.size,
    browsersWithResults: successful.size,
    searches: starts.size,
    withResults,
  };
}
