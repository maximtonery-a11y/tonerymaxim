import type { APIRoute } from "astro";
import { v10OrLegacy } from '../lib/feed-v10-release';
import { chatGptProductFeedResponse } from "../lib/chatgpt-product-feed";

export const prerender = false;
export const GET: APIRoute = ({ request }) => v10OrLegacy('chatgpt-product-feed.csv', () => chatGptProductFeedResponse(request));
