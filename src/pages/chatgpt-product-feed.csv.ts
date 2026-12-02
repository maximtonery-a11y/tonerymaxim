import type { APIRoute } from "astro";
import { chatGptProductFeedResponse } from "../lib/chatgpt-product-feed";

export const prerender = false;
export const GET: APIRoute = ({ request }) => chatGptProductFeedResponse(request);
