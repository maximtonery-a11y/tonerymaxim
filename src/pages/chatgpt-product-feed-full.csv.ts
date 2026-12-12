import type { APIRoute } from 'astro';
import { gptCatalogResponse } from '../lib/gpt-catalog';

export const prerender = false;
export const GET: APIRoute = ({ request }) => gptCatalogResponse(request);
