import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { TM_PRODUCT_CACHE_ROOT } from "./runtime-paths.ts";
import { atomicWriteText } from "./secure-persistence.ts";
import { normalizeWooSiteUrl, syncProductsAfterImport } from "./tm-products-cache.ts";

const markerFile = join(TM_PRODUCT_CACHE_ROOT, "completed-import.txt");
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function publishCompletedImport(version: unknown, file = markerFile, sync = syncProductsAfterImport) {
  if (version === null) return false;
  if (typeof version !== "string" || !uuid.test(version)) throw new Error("Neplatná verzia importu");
  const applied = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return "";
  });
  if (applied === version) return false;
  await sync();
  await atomicWriteText(file, version);
  return true;
}

let started = false;
export function startCatalogImportWorker() {
  const site = normalizeWooSiteUrl(process.env.WOO_URL || import.meta.env?.WOO_URL);
  if (started || !site || process.env.TM_DISABLE_BACKGROUND_WORKERS === "1" || !import.meta.env?.PROD) return;
  started = true;
  let failures = 0;
  async function poll() {
    try {
      const response = await fetch(site + "/wp-json/tonerymaxim/v1/catalog-import", {
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000),
        headers: { Accept: "application/json", "Cache-Control": "no-cache" },
      });
      if (!response.ok) throw new Error("Woo HTTP " + response.status);
      const marker = await response.json();
      if (await publishCompletedImport(marker.version)) console.info("[TM import] Nový katalóg cien a skladov bol zverejnený.", marker.version);
      failures = 0;
    } catch (error) {
      failures++;
      if (failures === 1 || failures % 12 === 0) console.error("[TM import] Kontrola sa zopakuje.", error instanceof Error ? error.message : "Chyba synchronizácie");
    } finally {
      setTimeout(poll, 60_000 * Math.min(5, Math.max(1, failures))).unref();
    }
  }
  void poll();
}
