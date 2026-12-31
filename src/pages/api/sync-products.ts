import type { APIRoute } from "astro";
import { jsonResponse, syncProductsCache } from "../../lib/tm-products-cache";
import { safeEqual } from "../../lib/security";
import { isStrongSecret } from "../../lib/secret-validation";

export const prerender = false;

function env(name: string) {
  return String(process.env[name] || import.meta.env[name] || "").trim();
}

function isLocalRequest(url: URL, request: Request) {
  const host = url.hostname.toLowerCase();
  const headerHost = String(request.headers.get("host") || "").toLowerCase();

  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    headerHost.startsWith("localhost:") ||
    headerHost.startsWith("127.0.0.1:") ||
    headerHost.startsWith("[::1]:")
  );
}

export const GET: APIRoute = async ({ url, request }) => {
  try {
    const secret = env("SYNC_SECRET");
    const token = url.searchParams.get("token") || request.headers.get("x-sync-token") || "";
    const localRequest = isLocalRequest(url, request);

    if (!localRequest) {
      if (!isStrongSecret(secret, 24)) {
        return jsonResponse(
          { ok: false, error: "SYNC_SECRET nie je v produkcii správne nastavený." },
          503,
          "no-store"
        );
      }
      if (!safeEqual(secret, token)) {
        return jsonResponse(
          { ok: false, error: "Neplatný alebo chýbajúci sync token." },
          401,
          "no-store"
        );
      }
    }

    if (localRequest && secret && token && !safeEqual(secret, token)) {
      return jsonResponse(
        { ok: false, error: "Zadaný sync token je nesprávny." },
        401,
        "no-store"
      );
    }

    const force = url.searchParams.get("force") === "1" || url.searchParams.get("force") === "true";
    const startedAt = Date.now();
    const result = await syncProductsCache({ force });
    const { catalogImageAuditSummary } = await import('../../lib/catalog-image-audit.ts');
    const imageAudit = await catalogImageAuditSummary();

    return jsonResponse(
      {
        ok: true,
        mode: localRequest ? "local-manual" : "protected",
        refreshed: result.refreshed,
        warning: (result as any).warning || "",
        total: result.cache.total,
        generated_at: result.cache.generated_at,
        indexnow: result.indexNow || { status: "skipped", attempted: 0, accepted: 0 },
        image_audit: { queued: result.refreshed && process.env.TM_DISABLE_BACKGROUND_WORKERS !== "1" && process.env.NODE_ENV === "production", last_completed: imageAudit },
        duration_ms: Date.now() - startedAt,
      },
      200,
      "no-store"
    );
  } catch (error: any) {
    return jsonResponse(
      { ok: false, error: error?.message || "Synchronizácia produktov zlyhala." },
      500,
      "no-store"
    );
  }
};
