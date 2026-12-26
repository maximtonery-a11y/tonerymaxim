// Private QA manifests only. Run from the repository root with a local catalog cache.
// Default: check upload + matching against *injected* reference labels without network access.
// --live sends the approved photo corpus to OpenAI, never the expected labels.
import assert from 'node:assert/strict';
import { readFile, mkdtemp, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const live = process.argv.includes('--live');
const manifest = process.argv[2];
assert.ok(manifest && !manifest.startsWith('--'), 'Expected path to a private JSON manifest');
const cases = JSON.parse(await readFile(manifest, 'utf8'));
assert.ok(Array.isArray(cases) && cases.length > 0);
const sources = new Set();
const latencies = [];
let exact = 0,
  ambiguous = 0,
  unreadable = 0,
  wrong = 0;
let observation;
const kinds = { Toner: 'toner', 'Atramentová náplň': 'ink', 'Optický valec': 'drum', Tlačiareň: 'printer' };
const colors = { Čierna: 'black', Azúrová: 'cyan', Purpurová: 'magenta', Žltá: 'yellow' };
const snapshot = resolve(process.env.TM_CACHE_DIR || '.tm-cache', 'products.json');
if (live) {
  assert.ok(
    process.env.TM_PHOTO_AI_ENABLED === '1' && process.env.OPENAI_API_KEY && process.env.TM_PHOTO_MONTHLY_USD,
    'Live QA requires explicit opt-in, a server key and a budget.',
  );
} else {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(options.body);
    assert.equal(body.store, false);
    for (const image of body.input[0].content.slice(1)) {
      assert.match(image.image_url, /^data:image\/jpeg;base64,/);
      const m = await sharp(Buffer.from(image.image_url.split(',')[1], 'base64')).metadata();
      assert.ok(!m.exif && m.width <= 1536 && m.height <= 1536 && m.format === 'jpeg');
    }
    const response = structuredClone(observation);
    const message = body.input[0].content[0].text;
    if (message.startsWith('[')) {
      // Simulate an exact-code reader, without consulting the expected row ID.
      const rows = JSON.parse(message);
      const item = response.items[0];
      item.matches = rows
        .filter(
          (row) =>
            row.references.includes(item.code) &&
            (item.color === 'unknown' || colors[row.colour] === item.color),
        )
        .map((row) => row.row);
      if (!item.matches.length) response.reason = 'missing';
    }
    return Response.json({
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(response) }] }],
      usage: { input_tokens: 2050, output_tokens: 180 },
    });
  };
}
const temp = live ? null : await mkdtemp(join(tmpdir(), 'tm-photos-'));
try {
  if (temp) {
    await copyFile(snapshot, join(temp, 'products.json'));
    Object.assign(process.env, {
      TM_CACHE_DIR: temp,
      TM_PERSISTENT_DATA_DIR: '',
      TM_PHOTO_AI_ENABLED: '1',
      TM_PHOTO_MONTHLY_USD: '10',
      OPENAI_API_KEY: 'synthetic-credential-for-isolated-test',
    });
  }
  const { photoRequest } = await import('../src/pages/api/ai-photo.ts');
  for (const { path, mark } of cases) {
    const source = await readFile(path);
    const digest = createHash('sha256').update(source).digest('hex');
    assert.ok(!sources.has(digest), 'Duplicate image');
    sources.add(digest);
    assert.ok(mark.id && mark.refs?.length && kinds[mark.kind]);
    let data;
    for (const quality of [92, 83, 72, 58, 45]) {
      data = await sharp(source, { limitInputPixels: 64_000_000 })
        .rotate()
        .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: 'white' })
        .jpeg({ quality })
        .toBuffer();
      if (data.length <= 950_000) break;
    }
    if (!live)
      observation = {
        reason: 'clear',
        region: [200, 150, 700, 400],
        items: [
          {
            brand: mark.brand,
            kind: kinds[mark.kind],
            code: mark.refs[0],
            color: colors[mark.color] || 'unknown',
            complete: true,
            queries: [],
            matches: [],
          },
        ],
      };
    const start = performance.now();
    const res = await photoRequest(
      new Request('http://127.0.0.1/api/ai-photo', {
        method: 'POST',
        headers: {
          origin: 'http://127.0.0.1',
          'content-type': 'image/jpeg',
          'x-tm-photo': 'send',
          'sec-fetch-site': 'same-origin',
        },
        body: data,
      }),
    );
    if (!res.ok) throw Error('Photo ' + sources.size + ' returned HTTP ' + res.status + '. Stopping QA.');
    const { choices } = await res.json();
    latencies.push(performance.now() - start);
    if (!choices.length) unreadable++;
    else if (!choices.some((x) => x.id === mark.id)) wrong++;
    else if (choices.length === 1) exact++;
    else ambiguous++;
  }
  latencies.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      mode: live ? 'LIVE' : 'INJECTED_LABELS',
      images: sources.size,
      exact,
      ambiguous,
      unreadable,
      wrong,
      medianMs: Math.round(latencies[Math.floor(0.5 * latencies.length)]),
      p95Ms: Math.round(latencies[Math.floor(0.95 * latencies.length)]),
    }),
  );
  if (wrong || unreadable || (live && (cases.length < 200 || exact / cases.length < 0.98)))
    process.exitCode = 1;
} finally {
  if (temp) await rm(temp, { recursive: true, force: true });
}
