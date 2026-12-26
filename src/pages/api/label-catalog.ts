import type { APIRoute } from 'astro';
import { jsonResponse } from '../../lib/tm-products-cache.ts';
import { labelCatalog } from '../../lib/label-catalog-cache.ts';

export const prerender = false;
export const GET: APIRoute = async ({ url, request }) => {
  try {
    const cached = await labelCatalog();
    const choice = url.searchParams.get('choice');
    if (choice !== null)
      return jsonResponse({ offers: cached.groups.get(choice)?.offers || [] }, 200, 'no-store');
    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=600',
      Vary: 'Accept-Encoding',
    });
    if (/(?:^|,)\s*gzip\s*(?:,|$)/i.test(request.headers.get('accept-encoding') || '')) {
      headers.set('Content-Encoding', 'gzip');
      return new Response(new Uint8Array(cached.compressed), { headers });
    }
    return new Response(cached.dictionary, { headers });
  } catch {
    return jsonResponse({ error: 'Katalóg sa nepodarilo načítať.' }, 503, 'no-store');
  }
};
