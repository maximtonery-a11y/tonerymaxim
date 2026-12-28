import type { APIRoute } from "astro";
import { v10OrLegacy } from '../lib/feed-v10-release';
import { merchantFeedResponse } from "../lib/merchant-feed";

// Spätná kompatibilita pre starú URL. Google/Merchant používa rovnaký overený feed
// ako /merchant-feed.xml; AI poradca má používať /ai-product-feed.xml.
export const prerender = false;
export const GET: APIRoute = async ({ request }) => v10OrLegacy('merchant-feed.xml', () => merchantFeedResponse(request));
