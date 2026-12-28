import type { APIRoute } from "astro";
import { v10OrLegacy } from '../lib/feed-v10-release';
import { heurekaFeedResponse } from "../lib/heureka-feed";

export const prerender = false;
export const GET: APIRoute = async ({ request }) => v10OrLegacy('heureka.xml', () => heurekaFeedResponse(request));
