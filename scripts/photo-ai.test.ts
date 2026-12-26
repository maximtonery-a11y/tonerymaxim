import test from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { labelCandidates, candidateText } from '../src/lib/label-search.ts';
import { markKey } from '../src/lib/label-catalog-match.ts';
import {
  models,
  resolvePhoto,
  parseReading,
  matchPhoto,
  visionBody,
  type Catalog,
  type Reading,
} from '../src/lib/photo-ai.ts';
import { photoLedger } from '../src/lib/photo-budget.ts';
import { receivePhoto } from '../src/lib/photo-input.ts';
import { photoConfig } from '../src/lib/photo-config.ts';

for (const [label, expected] of [
  ['Konica Minolta TN-324C', 'Konica Minolta TN-324C'],
  ['Konica Minolta\nTN-512M', 'Konica Minolta TN-512M'],
  ['Develop TN-324C', 'Develop TN-324C'],
  ['Canon CRG-075 H', 'Canon CRG-075H'],
  ['Canon CRG-075\nH', 'Canon CRG-075H'],
  ['Canon PG-545\nXL', 'Canon PG-545XL'],
  ['HP LaserJet M110w e', 'HP M110WE'],
  ['HP LaserJet M110w\ne', 'HP M110WE'],
  ['HP W2190 X', 'HP W2190X'],
  ['Pantum TL-5125HC', 'Pantum TL-5125HC'],
])
  test('local OCR: ' + expected + ' from ' + label.replace('\n', ' / '), () => {
    assert.deepEqual(
      labelCandidates(label.split('\n').map((text) => ({ text, confidence: 98 }))).map(candidateText),
      [expected],
    );
  });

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
  return { reason: 'clear', region: [40, 50, 900, 230], items: [{ brand, code, kind, color, complete: true }] };
}
test('never trim a suffix, guess a shared brand, conflate drum and toner or silently change color', () => {
  assert.equal(matchPhoto(label(), catalog).choices[0].name, 'M110we');
  assert.equal(matchPhoto(label('HP', 'M110'), catalog).choices.length, 0);
  assert.equal(matchPhoto(label('', 'TN-324C', 'toner'), catalog).reason, 'ambiguous');
  assert.equal(matchPhoto(label('Brother', 'TN-324C', 'toner'), catalog).choices.length, 0);
  assert.equal(matchPhoto(label('Brother', 'DR-2300', 'toner'), catalog).choices.length, 0);
  assert.equal(matchPhoto(label('Canon', 'CRG-075H', 'toner', 'cyan'), catalog).choices.length, 0);
  assert.equal(matchPhoto(label('Canon', 'CRG-075H', 'toner', 'yellow'), catalog).choices[0].color, 'Žltá');
  assert.equal(matchPhoto(label('Canon', 'CRG-075H', 'toner'), catalog).choices.length, 2);
  const partial = label();
  partial.items[0].complete = false;
  assert.equal(matchPhoto(partial, catalog).choices.length, 0);
});
test('several separate items need catalog evidence for each', () => {
  const x = label();
  x.items.push(...label('Brother', 'DR-2300', 'drum').items);
  assert.equal(matchPhoto(x, catalog).choices.length, 2);
  x.items[1].code = 'DR-230';
  assert.equal(matchPhoto(x, catalog).choices.length, 0);
});
test('two readings, third tie break, no automatic result on conflicts', async () => {
  let count = 0;
  const results = [label(), label('HP', 'M110w'), label()];
  const answer = await resolvePhoto(catalog, async (model, region) => {
    assert.equal(model, models[count]);
    assert.deepEqual(region, count === 0 ? [] : results[0].region);
    return results[count++];
  });
  assert.equal(answer.choices[0].name, 'M110we');
  assert.equal(count, 3);
  count = 0;
  results[2] = label('HP', 'M110');
  assert.deepEqual((await resolvePhoto(catalog, async () => results[count++])).choices, []);
  count = 0;
  const res = await resolvePhoto(catalog, async () => {
    count++;
    return label('Pantum', 'TL-5125HC', 'toner');
  });
  assert.equal(res.choices.length, 1);
  assert.equal(count, 1);
});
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
    await photoLedger(dir, new Date('2027-01-01T00:00:00Z')).reserve(models[0], 0.017);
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

test('Canon packaging keeps a separate capacity suffix, colour dot and part type', () => {
  const data: Catalog = new Map();
  for (const [name, kind, color] of [
    ['CRG-055HBK', 'Toner', 'Čierna'],
    ['CRG-055HC', 'Toner', 'Azúrová'],
    ['CRG-055BK', 'Toner', 'Čierna'],
    ['034BK', 'Optický valec', 'Čierna'],
    ['034BK', 'Toner', 'Čierna'],
    ['C-EXV-34M', 'Optický valec', 'Purpurová'],
    ['T10M', 'Toner', 'Purpurová'],
  ]) {
    const id = name + kind;
    data.set(id, { mark: { brand: 'Canon', name, id, refs: [markKey(name)], kind, color }, offers: [] });
  }
  assert.equal(matchPhoto(label('Canon', '055 H', 'toner', 'black'), data).choices[0].name, 'CRG-055HBK');
  assert.equal(matchPhoto(label('Canon', '055H', 'toner'), data).choices.length, 2);
  assert.equal(matchPhoto(label('Canon', '055', 'toner', 'black'), data).choices[0].name, 'CRG-055BK');
  assert.equal(matchPhoto(label('Canon', '034', 'drum', 'black'), data).choices[0].kind, 'Optický valec');
  assert.equal(matchPhoto(label('Canon', 'T10', 'toner', 'magenta'), data).choices[0].name, 'T10M');
  assert.equal(matchPhoto(label('Canon', 'C-EXV 34', 'drum', 'magenta'), data).choices[0].name, 'C-EXV-34M');
  assert.equal(matchPhoto(label('Canon', 'C-EXV 34', 'toner', 'magenta'), data).choices.length, 0);
  assert.equal(matchPhoto(label('Canon', '055H', 'toner', 'yellow'), data).choices.length, 0);
  assert.equal(matchPhoto(label('HP', '055H', 'toner', 'black'), data).choices.length, 0);
});

test('Canon 075 H groups catalog aliases by colour and keeps IDs for fresh offers', () => {
  const data: Catalog = new Map();
  for (const [suffix, color] of [
    ['C', 'Azúrová'],
    ['M', 'Purpurová'],
    ['Y', 'Žltá'],
    ['BK', 'Čierna'],
  ]) {
    for (const [index, key] of ['CRG075H', 'CRG075H', 'CRG075H' + suffix].entries()) {
      const id = color + index;
      data.set(id, { mark: { brand: 'Canon', name: key, id, refs: [key], kind: 'Toner', color }, offers: [] });
    }
  }
  const options = matchPhoto(label('Canon', '075 H', 'toner'), data);
  assert.equal(options.choices.length, 4);
  assert.equal(options.reason, 'ambiguous');
  const cyan = matchPhoto(label('Canon', '075 H', 'toner', 'cyan'), data);
  assert.equal(cyan.choices.length, 1);
  assert.equal(cyan.choices[0].name, 'CRG-075H');
  assert.deepEqual(cyan.choices[0].sameLabel, ['Azúrová1', 'Azúrová2']);
});
