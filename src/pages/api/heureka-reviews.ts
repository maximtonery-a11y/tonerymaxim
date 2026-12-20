import type { APIRoute } from "astro";
import { refreshHeureka } from "../../lib/heureka-reviews";

export const prerender = false;
export const GET: APIRoute = async () => {
  try {
    const data = await refreshHeureka();
    const stale = data.profileStatus !== "live" || Date.now() - Date.parse(data.updatedAt) >= 30 * 60_000;
    return Response.json(data, { headers: {
      "Cache-Control": stale ? "public, max-age=300" : "public, max-age=900, s-maxage=1800, stale-while-revalidate=86400",
      ...(stale ? { "X-Heureka-Data": "stale-cache" } : {}),
    } });
  } catch {
    return Response.json({ ok: false, source: "unavailable", averageRating: 0, reviewCount: 0,
      recommendationPercent: 0, profileVerifiedAt: null, profileStatus: "unavailable", profileDiagnostic: "unavailable", exportSample: null, reviews: [], updatedAt: new Date().toISOString(),
      error: "Heureka údaje sa nepodarilo načítať." }, {
      status: 503, headers: { "Cache-Control": "public, max-age=300" },
    });
  }
};
