import test from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { markKey } from '../src/lib/label-catalog-match.ts';
import {
  models,
  resolvePhoto,
  parseReading,
  catalogOptions,
  visionBody,
  type Catalog,
  type Reading,
} from '../src/lib/photo-ai.ts';
import { photoLedger } from '../src/lib/photo-budget.ts';
import { receivePhoto } from '../src/lib/photo-input.ts';
import { photoConfig } from '../src/lib/photo-config.ts';

const catalog: Catalog = new Map();
for (const [brand, name, kind, color] of [
  ['HP', 'M110w', 'Tlačiareň', ''],
  ['HP', 'M110we', 'Tlačiareň', ''],
  ['Canon', 'CRG-075H', 'Toner', 'Čierna'],
  ['Canon', 'CRG-075H', 'Toner', 'Žltá'],
  ['Konica Minolta', 'TN-324C', 'Toner', 'Azúrová'],
  ['Develop', 'TN-324C', 'Toner', 'Azúrová'],
  ['Brother', 'DR-2300', 'Optický valec', 'Čierna'],
  ['Pantum', 'TL-5125HC', 'Toner', 'Čierna'],
]) {
  const id = [brand, name, kind, color].join('|');
  catalog.set(id, { mark: { brand, name, kind, color, id, refs: [markKey(name)] }, offers: [] });
}
function label(
  brand = 'HP',
  code = 'M110we',
  kind: Reading['items'][number]['kind'] = 'printer',
  color: Reading['items'][number]['color'] = 'unknown',
): Reading {
  return {
    reason: 'clear',
    region: [40, 50, 900, 230],
    items: [{ brand, code, kind, color, complete: true, queries: [], matches: [] }],
  };
}
test('blur and unrelated input do not spend a second request or repeat arbitrary text', async () => {
  let calls = 0;
  const res = await resolvePhoto(catalog, async () => {
    calls++;
    return { ...label('not in catalog'), reason: 'blur' };
  });
  assert.deepEqual(res, { reason: 'blur', brand: '', choices: [] });
  assert.equal(calls, 1);
});
test('no storage, strict typed result, no tools or external image URL', () => {
  const body = JSON.parse(visionBody(models[0], [Buffer.from('test')], ''));
  assert.equal(body.store, false);
  assert.equal(body.tools, undefined);
  assert.equal(body.text.format.strict, true);
  assert.match(body.input[0].content[1].image_url, /^data:image\/jpeg;base64,/);
  const payload = (r: Reading) => ({
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(r) }] }],
  });
  assert.deepEqual(parseReading(payload(label())), label());
  assert.throws(() => parseReading(payload(label('HP', '<script>'))));
  assert.throws(() => parseReading(payload({ ...label(), region: [-1, 0, 500, 700] })));
  assert.throws(() => parseReading({ status: 'incomplete', output: [] }));
  assert.throws(() =>
    parseReading({ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal' }] }] }),
  );
});
test('JPEG re-encoding strips metadata and rejects undecodable, oversized and disguised input', async () => {
  const input = (b: Buffer, type = 'image/jpeg') =>
    new Request('http://localhost/api/ai-photo', {
      method: 'POST',
      headers: { 'content-type': type },
      body: new Uint8Array(b),
    });
  const image = await sharp({ create: { width: 1700, height: 800, channels: 3, background: 'white' } })
    .withExif({ IFD0: { Artist: 'private' } })
    .jpeg()
    .toBuffer();
  const prepare = await receivePhoto(input(image));
  const images = await prepare([80, 100, 820, 320]);
  assert.equal(images.length, 2);
  assert.equal((await sharp(images[0]).metadata()).width, 1536);
  assert.equal((await sharp(images[1]).metadata()).width, 1024);
  for (const image of images) assert.equal((await sharp(image).metadata()).exif, undefined);
  await assert.rejects(receivePhoto(input(Buffer.from('not a photo'))));
  await assert.rejects(receivePhoto(input(Buffer.alloc(950001))));
  await assert.rejects(receivePhoto(input(image, 'image/svg+xml')));
});
test('monthly reservations survive restart, are atomic and fail closed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tm-photo-'));
  const date = new Date('2026-12-26T00:00:00Z');
  try {
    const ledger = photoLedger(dir, date);
    const attempts = await Promise.allSettled([
      ledger.reserve(models[0], 0.02),
      photoLedger(dir, date).reserve(models[0], 0.02),
    ]);
    assert.equal(attempts.filter((x) => x.status === 'fulfilled').length, 1);
    for (const x of attempts)
      if (x.status === 'fulfilled') {
        await x.value({ input_tokens: 1000, output_tokens: 100 });
        await x.value({ input_tokens: 1000, output_tokens: 100 });
      }
    const state = JSON.parse(await readFile(join(dir, '2026-12.json'), 'utf8'));
    assert.equal(state.micros, 1500);
    await assert.rejects(ledger.reserve(models[2], 0.01));
    await assert.rejects(ledger.reserve(models[1], NaN));
    await photoLedger(dir, new Date('2027-01-01T00:00:00Z')).reserve(models[0], 0.02);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test('disabled by default even if text advisor has a key', () => {
  const previous = process.env.TM_PHOTO_AI_ENABLED;
  try {
    delete process.env.TM_PHOTO_AI_ENABLED;
    assert.equal(photoConfig().enabled, false);
  } finally {
    if (previous !== undefined) process.env.TM_PHOTO_AI_ENABLED = previous;
  }
});

function lookup(input: Reading, row: number, code = input.items[0].code): Reading {
  const result = structuredClone(input);
  result.items[0].matches = [row];
  result.items[0].code = code;
  return result;
}

test('even a unique exact model needs live visual selection. No chat or first guess can choose the product', async () => {
  let calls = 0;
  const result = await resolvePhoto(catalog, async (model, region, marks) => {
    assert.equal(model, models[calls++]);
    if (!marks) {
      assert.deepEqual(region, []);
      return label();
    }
    assert.deepEqual(region, label().region);
    const rows = JSON.parse(
      JSON.parse(visionBody(model, [Buffer.from('x')], '', marks)).input[0].content[0].text,
    );
    assert.ok(rows.some((x: any) => x.model === 'M110we') && rows.some((x: any) => x.model === 'M110w'));
    assert.ok(rows.every((x: any) => !x.id && !x.price && !x.url));
    return lookup(label(), rows.find((x: any) => x.model === 'M110we').row);
  });
  assert.equal(calls, 2);
  assert.deepEqual(
    result.choices.map((x) => x.name),
    ['M110we'],
  );
  const no = await resolvePhoto(catalog, async (_m, _r, marks) =>
    marks ? { ...label(), reason: 'missing' } : label(),
  );
  assert.equal(no.reason, 'missing');
  assert.deepEqual(no.choices, []);
});

test('two arbitrary new manufacturer aliases are retrieved from the model and require an independent final selection', async () => {
  const data: Catalog = new Map();
  for (const name of ['FN-891-Z', 'ZR9099', 'FN-891-X']) {
    data.set(name, {
      mark: { brand: 'Futura', name, id: name, kind: 'Toner', color: 'Čierna', refs: [markKey(name)] },
      offers: [],
    });
  }
  for (const name of ['FN-891-Z', 'ZR9099']) {
    const photo = label('Futura', '88Y', 'toner', 'black');
    assert.equal(catalogOptions(photo, data).length, 0);
    photo.items[0].queries = [name];
    let calls = 0;
    const run = await resolvePhoto(data, async (_model, _region, rows) => {
      calls++;
      if (!rows) return photo;
      return lookup(photo, 1 + rows.findIndex((x) => x.id === name));
    });
    assert.equal(run.choices[0].id, name);
    assert.equal(calls, 3);
  }
});

test('failed search can be repeated on new AI queries without adding manufacturer rules', async () => {
  const view = label('HP', 'A98', 'printer');
  const result = await resolvePhoto(catalog, async (model, _region, rows) => {
    if (!rows) return view;
    if (model === models[1]) {
      const retry = structuredClone(view);
      retry.reason = 'missing';
      retry.items[0].queries = ['M110we'];
      return retry;
    }
    return lookup(view, rows.findIndex((x) => x.name === 'M110we') + 1);
  });
  assert.deepEqual(
    result.choices.map((x) => x.name),
    ['M110we'],
  );
});

test('disagreement, invented indices, blank choices and wrong colours fail safely', async () => {
  const photo = label('Canon', 'CRG-075H', 'toner', 'black');
  for (const incorrect of [0, 32, 2]) {
    const rejected = await resolvePhoto(catalog, async (_model, _region, marks) =>
      marks ? lookup(photo, incorrect) : photo,
    );
    assert.equal(rejected.choices.length, 0);
  }
  const rejected = await resolvePhoto(catalog, async (model, _r, rows) => {
    if (!rows) return label();
    return model === models[1] ? lookup(label(), 2, 'M110w') : lookup(label(), 1);
  });
  assert.equal(rejected.reason, 'conflict');
  assert.equal(rejected.choices.length, 0);
});
test('all visible items need a selection and alternatives remain separate customer choices', async () => {
  const multi = label('', 'TN-324C', 'toner', 'cyan');
  const a = await resolvePhoto(catalog, async (_m, _r, rows) => {
    const view = structuredClone(multi);
    if (rows) view.items[0].matches = rows.map((_, i) => i + 1);
    return view;
  });
  assert.equal(a.reason, 'ambiguous');
  assert.deepEqual(a.choices.map((x) => x.brand).sort(), ['Develop', 'Konica Minolta']);
  const photo = label();
  photo.items.push(...label('Brother', 'DR-2300', 'drum').items);
  const partial = await resolvePhoto(catalog, async (_m, _r, rows) => (rows ? lookup(photo, 1) : photo));
  assert.deepEqual(partial.choices, []);
});
test('malformed provider output cannot inject IDs, URLs or arbitrary queries', () => {
  const parse = (input: Reading) =>
    parseReading({
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(input) }] }],
    });
  for (const row of [-1, 0, 33, 1.3]) assert.throws(() => parse(lookup(label(), row)));
  const attempt = label();
  attempt.items[0].queries = ['https://example.net'];
  assert.throws(() => parse(attempt));
});
