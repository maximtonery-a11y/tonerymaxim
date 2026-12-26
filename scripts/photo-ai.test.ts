import test from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { printedPrinter, printerBadges } from '../src/lib/printer-badges.ts';
import { buildLabelCatalog } from '../src/lib/label-catalog-index.ts';
import { makeMarkIndex, printedMarks, suggestedMarks, markKey } from '../src/lib/label-catalog-match.ts';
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

const panelName = 'Epson WorkForce Pro WF-C579R';
const variants = ['DWF', 'DTWF', 'D2TWF'].map((suffix) => panelName + suffix);
function supply(id: number, printers = variants) {
  return {
    id,
    name: 'Epson T01D' + id + ' čierna atramentová náplň',
    slug: 'epson-ink-' + id,
    product_type_key: 'compatible',
    product_brand: 'Epson',
    price: 18,
    compatible_printers: printers,
  };
}

test('complete panel labels link back from exactly the common products and retain official variants', async () => {
  const products = [supply(1), supply(2), supply(3, ['Epson WorkForce Pro WF-C5790'])];
  const index = printerBadges(products);
  const family = index.names.get('WFC579R')!;
  assert.equal(family.variants.length, 3);
  assert.deepEqual(family.common?.products.map((p) => p.id).sort(), [1, 2]);
  assert.equal(index.byModel.get('epson/epson-workforce-pro-wf-c579r'), family.common);
  for (const id of ['1', '2']) assert.deepEqual(index.byProduct.get(id), [family.common]);
  assert.ok(!index.byProduct.has('3'));
  for (const query of ['WF-C579R', 'wfc579r', 'WorkForce Pro WF-C579R', panelName])
    assert.equal(printedPrinter(products, query), family);
  for (const query of ['WF-C57', 'WF-C579', 'WF-C5790', 'WF-C579RX', 'Canon WF-C579R', ...variants])
    assert.equal(printedPrinter(products, query), undefined);
  const groups = await buildLabelCatalog(products);
  for (const name of variants) assert.equal(groups.get('P|' + name)?.offers[0].title, name);
  const panel = groups.get('P|' + panelName)!;
  assert.equal(panel.offers[0].url, '/tlaciarne/epson/epson-workforce-pro-wf-c579r');
  const local = makeMarkIndex([...groups.values()].map((g) => g.mark));
  const keys = printedMarks([{ text: 'WorkForce Pro WF-C579R', confidence: 94 }], new Set());
  assert.deepEqual(suggestedMarks(local, keys, []), [panel.mark]);
  for (const key of ['WFC579', 'WFC5790', 'WFC579RDWF', 'WFC579RD', 'WFCS79R'])
    assert.ok(!suggestedMarks(local, [key], []).includes(panel.mark));
});

test('different IDs with identical counts require a model choice after a catalogue refresh', async () => {
  const before = [supply(1), supply(2)];
  const after = [supply(1), supply(2, variants.slice(1)), supply(3, [variants[0]])];
  assert.ok(printedPrinter(before, 'WF-C579R')?.common);
  const refreshed = printerBadges(after);
  assert.equal(refreshed.names.get('WFC579R')?.common, undefined);
  assert.equal(refreshed.byProduct.size, 0);
  assert.equal(refreshed.byModel.size, 0);
  const group = (await buildLabelCatalog(after)).get('P|' + panelName)!;
  assert.deepEqual(group.offers.map((offer) => offer.title).sort(), [...variants].sort());
  assert.equal(printedPrinter([...after, supply(4, [panelName])], 'WF-C579R'), undefined);
});

test('general family rule rejects mixed brands, isolated prefixes, partial numbers and HP+ endings', () => {
  const match = (names: string[]) => printedPrinter([supply(1, names)], 'MX-4321');
  assert.ok(match(['Sharp MX-4321A', 'Sharp MX-4321B'])?.common);
  assert.ok(match(['Sharp MX-4321DN', 'Sharp MX-4321DW'])?.common);
  assert.equal(match(['Sharp MX-4321DN', 'Canon MX-4321DW']), undefined);
  assert.equal(match(['Sharp MX-4321DN']), undefined);
  assert.equal(match(['Sharp MX-4321DN', 'Sharp MX-4321DW', 'Sharp MX-43210']), undefined);
  assert.equal(match(['HP MX-4321W', 'HP MX-4321WE'])?.common, undefined);
});

test('photo needs a literal badge read, never a guess from longer catalogue references', async () => {
  const groups = await buildLabelCatalog([supply(1)]);
  const read = (next: string) => resolvePhoto(groups, async (_model, _region, rows) => {
    const reading = label('Epson', rows ? next : 'WF-C579R');
    if (rows) reading.items[0].matches = [1 + rows.findIndex((r) => r.refs.includes(markKey(next)))];
    return reading;
  });
  const result = await read('WF-C579R');
  assert.equal(result.choices.length, 1);
  assert.equal(result.choices[0].name, panelName);
  assert.equal(result.choices[0].badge, true);
  assert.deepEqual((await read('WF-C579RDWF')).choices, []);
  const guess = label('Epson', 'WF-C5790');
  guess.items[0].queries = ['WF-C579R'];
  assert.equal(catalogOptions(guess, groups).some((m) => m.badge), false);
});
