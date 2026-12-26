import type { APIRoute } from 'astro';
import { labelCatalog } from '../../lib/label-catalog-cache.ts';
import { photoConfig } from '../../lib/photo-config.ts';
import { photoLedger } from '../../lib/photo-budget.ts';
import { receivePhoto } from '../../lib/photo-input.ts';
import { knownBrand, parseReading, resolvePhoto, visionBody } from '../../lib/photo-ai.ts';

export const prerender = false;
const reply = (status: number, body: object = { ok: false }) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
let inFlight = 0,
  backoffUntil = 0;

export async function photoRequest(request: Request) {
  const { enabled, key, usd } = photoConfig();
  if (!enabled) return reply(503);
  // Origin and IP limits are also checked in the shop middleware.
  if (
    request.headers.get('x-tm-photo') !== 'send' ||
    !request.headers.get('origin') ||
    (request.headers.has('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin')
  )
    return reply(403);
  if (inFlight >= 3 || Date.now() < backoffUntil) return reply(429);
  inFlight++;
  const ledger = photoLedger();
  try {
    const images = await receivePhoto(request).catch(() => null);
    if (!images) return reply(400);
    const { groups } = await labelCatalog();
    if (!groups.size) return reply(503);
    const previous = knownBrand((request.headers.get('x-tm-brand') || '').slice(0, 36), groups);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(32_000)]);
    const result = await resolvePhoto(groups, async (model, region, candidates) => {
      const body = visionBody(model, await images(region), previous, candidates);
      signal.throwIfAborted();
      const settle = await ledger.reserve(model, usd);
      // The photo service has its own cooldown so that rate limits never disable text chat.
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body,
        signal,
        redirect: 'error',
      });
      if (!response.ok) {
        if (response.status === 429)
          backoffUntil = Date.now() + Math.max(30, Number(response.headers.get('retry-after')) || 30) * 1000;
        await ledger.outcome('http_' + response.status);
        throw Error('provider');
      }
      const payload = await response.json();
      await settle(payload.usage);
      return parseReading(payload);
    });
    await ledger.outcome(result.reason);
    return reply(200, { ok: true, ...result });
  } catch {
    await ledger.outcome('unavailable').catch(() => {});
    return reply(503);
  } finally {
    inFlight--;
  }
}
export const POST: APIRoute = ({ request }) => photoRequest(request);
