import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtemp, readFile, readdir, rm, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { receiveMetric } from '../src/pages/api/photo-metrics.ts';
import { dayKey, photoReport, record, type Step, type Method } from '../src/lib/photo-metrics.ts';

test('photo stats: require consent twice, ignore owners and crawlers, reject extra fields and store only encrypted events', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'tm-photo-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const id = randomUUID();
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    receiveMetric(
      new Request('https://www.tonerymaxim.sk/api/photo-metrics', {
        method: 'POST',
        headers: {
          origin: 'https://www.tonerymaxim.sk',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
          'x-tm-analytics-consent': '1',
          cookie: 'tm_analytics_consent=1',
          'user-agent': 'Mozilla/5.0',
          ...headers,
        },
        body: JSON.stringify(body),
      }),
      dir,
    );
  const event = { id, step: 'start', method: 'scan' };
  for (const headers of [
    { cookie: '' },
    { 'x-tm-analytics-consent': '0' },
    { 'sec-fetch-site': 'cross-site' },
    { origin: '' },
  ] as Record<string, string>[])
    assert.equal((await post(event, headers)).status, 403);
  assert.equal((await post(event, { cookie: 'tm_analytics_consent=1; tm_analytics_owner=1' })).status, 204);
  assert.equal((await post(event, { 'user-agent': 'Googlebot' })).status, 204);
  for (const body of [
    { ...event, text: 'private' },
    { ...event, id: 'not-an-id' },
    { ...event, method: 'manual' },
    { ...event, step: 'junk' },
    null,
  ])
    assert.equal((await post(body)).status, 400);
  assert.equal((await post('x'.repeat(257))).status, 413);
  assert.deepEqual(await readdir(dir), []);
  const res = await post(event);
  assert.equal(res.status, 204);
  const cookie = res.headers.get('set-cookie')!;
  assert.match(cookie, /Path=\/api\/photo-metrics.*HttpOnly.*SameSite=Strict.*Secure/);
  const again = await post(
    { ...event, id: randomUUID() },
    { cookie: 'tm_analytics_consent=1; ' + cookie.split(';')[0] },
  );
  assert.equal(again.headers.get('set-cookie'), null);
  const data = await readFile(join(dir, dayKey() + '.jsonl'), 'utf8');
  assert(!data.includes(id) && !data.includes('Mozilla') && !data.includes('start'));
  const r = await photoReport(1, dayKey(), dir);
  assert.equal(r.total.searches, 2);
  assert.equal(r.total.browsers, 1);
  assert(!JSON.stringify(r).includes(id));
});
test('photo stats: Bratislava date, retries, choices, cart and feedback do not inflate successful searches', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'tm-photo-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const time = Date.parse('2026-12-24T22:59:55Z'),
    visitor = randomUUID();
  const attempt = async (method: Method, steps: Step[], who = visitor) => {
    const id = randomUUID();
    for (const step of steps)
      await record(
        {
          id,
          method,
          step,
          time: time + (step === 'start' ? 0 : 12000),
          visitor: step === 'start' ? who : undefined,
        },
        dir,
      );
  };
  await attempt('scan', ['offers', 'start', 'click', 'offers', 'start', 'cart', 'cart']);
  await attempt('openai', ['start', 'choice', 'offers', 'no', 'no']);
  await attempt('local', ['start', 'offers', 'yes'], randomUUID());
  await attempt('local', ['start', 'choice']);
  await attempt('openai', ['start', 'empty']);
  await attempt('scan', ['start', 'denied']);
  await attempt('scan', ['start', 'timeout']);
  await attempt('scan', ['start', 'error']);
  await attempt('scan', ['start', 'cancel']);
  await attempt('scan', ['start']);
  await attempt('scan', ['offers', 'yes']);
  await attempt('openai', ['start', 'choice', 'click', 'cart', 'yes']);
  const day = '2026-12-24',
    next = '2026-12-25';
  const report = await photoReport(1, day, dir, next);
  assert.deepEqual(report.total, {
    browsers: 2,
    searches: 11,
    offers: 3,
    choiceOnly: 2,
    empty: 1,
    denied: 1,
    timeouts: 1,
    errors: 1,
    cancelled: 1,
    unfinished: 1,
    productClicks: 1,
    cartAdds: 1,
    unrated: 1,
    yes: 1,
    no: 1,
  });
  assert.equal(report.byMethod.openai.no, 1);
  assert.equal((await photoReport(1, next, dir, next)).total.searches, 0);
  assert.equal(dayKey(Date.parse('2026-06-02T22:01:00Z')), '2026-06-03');
  await assert.rejects(photoReport(91, day, dir, next));
  await appendFile(join(dir, day + '.jsonl'), 'damaged\n');
  assert.equal((await photoReport(1, day, dir, next)).unreadable, 1);
  await photoReport(1, '2027-04-25', dir, '2027-04-25');
  assert.deepEqual(await readdir(dir), []);
});
