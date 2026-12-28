import type { APIRoute } from 'astro';
import { v10OrLegacy, unavailableChannel } from '../lib/feed-v10-release';

export const prerender = false;
export const GET: APIRoute = () => v10OrLegacy('microsoft-feed.txt', unavailableChannel);
