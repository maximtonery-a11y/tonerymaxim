import type { APIRoute } from 'astro';
import { randomUUID } from 'node:crypto';
import { parseEvent, record, uuid } from '../../lib/photo-metrics.ts';

export const prerender = false;
export async function receiveMetric(request: Request, dir?: string) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  const reply = (status: number) => new Response(null, { status, headers });
  const h = request.headers;
  const cookie = (key: string) =>
    h
      .get('cookie')
      ?.split(';')
      .map((x) => x.trim())
      .find((x) => x.startsWith(key + '='))
      ?.slice(key.length + 1);
  // Allowed origins and rate limits are enforced by the shop middleware as well.
  if (
    !h.get('origin') ||
    (h.has('sec-fetch-site') && h.get('sec-fetch-site') !== 'same-origin') ||
    h.get('x-tm-analytics-consent') !== '1' ||
    cookie('tm_analytics_consent') !== '1'
  )
    return reply(403);
  const ua = h.get('user-agent');
  if (
    !ua ||
    /bot|crawler|spider|slurp|headless|lighthouse|pagespeed|uptime|monitor|curl|wget|python|facebookexternalhit/i.test(
      ua,
    ) ||
    cookie('tm_analytics_owner') === '1'
  )
    return reply(204);
  if (h.get('content-type') !== 'application/json' || !request.body) return reply(415);
  if (Number(h.get('content-length')) > 256) return reply(413);
  let event;
  try {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > 256) {
        await reader.cancel();
        return reply(413);
      }
      chunks.push(value);
    }
    event = parseEvent(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return reply(400);
  }
  if (!event) return reply(400);
  const row = { ...event, time: Date.now() };
  let visitor;
  if (event.step === 'start') {
    visitor = cookie('tm_photo_id');
    if (!visitor || !uuid.test(visitor)) {
      visitor = randomUUID();
      const secure = new URL(request.url).protocol === 'https:' || h.get('origin')?.startsWith('https:');
      headers.set(
        'Set-Cookie',
        'tm_photo_id=' +
          visitor +
          '; Path=/api/photo-metrics; Max-Age=7776000; HttpOnly; SameSite=Strict' +
          (secure ? '; Secure' : ''),
      );
    }
  }
  try {
    await record({ ...row, visitor }, dir);
  } catch {
    return reply(503);
  }
  return reply(204);
}
export const POST: APIRoute = ({ request }) => receiveMetric(request);
