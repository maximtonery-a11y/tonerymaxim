import type { APIRoute } from 'astro';
import { saveAnalyticsEvent } from '../../lib/tm-analytics.ts';

export const prerender = false;
const MAX_BODY_BYTES = 16_000;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

// Keep the retired /api/analytics route blocked. This opt-in storefront
// collector goes through existing origin and bounded rate-limit middleware.
export const POST: APIRoute = async ({ request }) => {
  const enabled = String(process.env.TM_ANALYTICS_ENABLED ?? import.meta.env?.TM_ANALYTICS_ENABLED ?? 'true').trim().toLowerCase() === 'true';
  if (!enabled) return json({ ok: true, ignored: true });
  const cookie = request.headers.get('cookie') || '';
  if (request.headers.get('x-tm-analytics-consent') !== '1' || !/(?:^|;\s*)tm_analytics_consent=1(?:;|$)/.test(cookie)) {
    return json({ ok: true, ignored: true });
  }
  if (!(request.headers.get('content-type') || '').includes('application/json')) {
    return json({ ok: false }, 415);
  }
  const length = Number(request.headers.get('content-length') || 0);
  if (length > MAX_BODY_BYTES) return json({ ok: false }, 413);
  const reader = request.body?.getReader();
  if (!reader) return json({ ok: false }, 400);
  try {
    let count = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return json({ ok: false }, 413);
      }
      chunks.push(value);
    }
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const result = await saveAnalyticsEvent(request, payload);
    return json(result);
  } catch {
    return json({ ok: false }, 400);
  }
};
