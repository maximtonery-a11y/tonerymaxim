import type { APIRoute } from "astro";
import { MAXIM_GUARANTEE_ACTIVE } from "../lib/maxim-guarantee.ts";
import { termsPdfPath, termsVersion } from "../data/vop-content.ts";
export const prerender = false;
export const GET: APIRoute = () => new Response(null, {
  status: 302,
  headers: { Location: "/" + termsPdfPath(termsVersion(MAXIM_GUARANTEE_ACTIVE)), "Cache-Control":"no-store" }
});
