import { mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { models, outputLimit, type VisionModel } from './photo-ai.ts';
import { TM_PRODUCT_CACHE_ROOT } from './runtime-paths.ts';

// Standard API prices in micro-USD per token. No batch discount assumed.
// Reserve before the request; an unknown outcome (timeout/crash) keeps its reservation.
const inputPrice = [1, 2, 8];
type State = { micros: number; counters: Record<string, number> };
export function photoLedger(dir = join(TM_PRODUCT_CACHE_ROOT, 'photo-usage'), date = new Date()) {
  const file = join(dir, date.toISOString().slice(0, 7) + '.json');
  const lock = file + '.lock';
  async function change(delta: number, event: string, cap = Infinity) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    let handle;
    for (let i = 0; i < 30; i++) {
      try {
        handle = await open(lock, 'wx', 0o600);
        break;
      } catch (e: any) {
        if (e.code !== 'EEXIST') throw e;
        await wait(10);
      }
    }
    if (!handle) throw Error('ledger busy');
    try {
      let state: State;
      try {
        state = JSON.parse(await readFile(file, 'utf8'));
      } catch (e: any) {
        if (e.code !== 'ENOENT') throw e;
        state = { micros: 0, counters: {} };
      }
      if (
        !Number.isSafeInteger(state.micros) ||
        state.micros < 0 ||
        !Number.isSafeInteger(state.micros + delta) ||
        state.micros + delta < 0 ||
        !(state.micros + delta <= cap)
      )
        throw Error('budget');
      state.micros += delta;
      state.counters[event] = (state.counters[event] || 0) + 1;
      await writeFile(file + '.tmp', JSON.stringify(state), { mode: 0o600 });
      await rename(file + '.tmp', file);
    } finally {
      await handle.close();
      await unlink(lock);
    }
  }
  return {
    outcome: (event: string) => change(0, event),
    async reserve(model: VisionModel, usd: number) {
      const rate = inputPrice[models.indexOf(model)];
      // At most a 1536px overview and a 1024px crop, bounded catalogue, prompt and output.
      const hold = rate * (15000 + outputLimit * 5);
      if (!Number.isFinite(usd) || usd <= 0) throw Error('budget');
      await change(hold, model, Math.floor(usd * 1e6));
      let done = false;
      return async (usage?: { input_tokens: number; output_tokens: number }) => {
        if (
          done ||
          !usage ||
          !Number.isSafeInteger(usage.input_tokens) ||
          usage.input_tokens <= 0 ||
          !Number.isSafeInteger(usage.output_tokens) ||
          usage.output_tokens < 0
        )
          return;
        done = true;
        const actual = rate * (usage.input_tokens + 5 * usage.output_tokens);
        await change(actual - hold, actual > hold ? 'reservation_exceeded' : 'metered');
      };
    },
  };
}
