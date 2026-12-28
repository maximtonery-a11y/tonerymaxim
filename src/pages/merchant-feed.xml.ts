import type { APIRoute } from "astro";
import { v10OrLegacy } from '../lib/feed-v10-release';
import { merchantFeedResponse } from "../lib/merchant-feed";

export const prerender = false;
export const GET: APIRoute = async ({ request }) => v10OrLegacy('merchant-feed.xml', () => merchantFeedResponse(request));
