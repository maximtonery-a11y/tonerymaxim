import type { APIRoute } from "astro";
import { v10OrLegacy } from "../lib/feed-v10-release";
import { aiProductFeedResponse } from "../lib/ai-product-feed";

export const prerender = false;
export const GET: APIRoute = async ({ request }) => v10OrLegacy("product-feed.xml", () => aiProductFeedResponse(request), "ai-product-feed.xml");

