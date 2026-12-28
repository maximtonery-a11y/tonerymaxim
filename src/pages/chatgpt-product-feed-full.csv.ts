import type { APIRoute } from 'astro';
import { v10OrLegacy } from '../lib/feed-v10-release';
import { gptCatalogResponse } from '../lib/gpt-catalog';

export const prerender = false;
export const GET: APIRoute = ({ request }) => v10OrLegacy("chatgpt-product-feed-full.csv", () => gptCatalogResponse(request));

