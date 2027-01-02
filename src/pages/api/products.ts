import { displayChip } from "../../lib/product-chip.ts";
import { catalogListQuery, catalogListSelection, catalogListFacets } from "../../lib/catalog-list-query.ts";
import type { APIRoute } from "astro";
import { getProductsCache, jsonResponse, type TmProduct } from "../../lib/tm-products-cache.ts";

export const prerender = false;

type ProductsApiCacheEntry = {
  expiresAt: number;
  body: string;
  bytes: number;
};

const buildEnv = (import.meta as ImportMeta & { env?: Record<string, unknown> }).env || {};
const RESULT_CACHE_TTL_MS = Number(process.env.PRODUCTS_API_CACHE_TTL_MS || buildEnv.PRODUCTS_API_CACHE_TTL_MS || 60_000);
const RESULT_CACHE_MAX_ITEMS = Math.min(100, Math.max(20, Number(process.env.PRODUCTS_API_CACHE_MAX_ITEMS || buildEnv.PRODUCTS_API_CACHE_MAX_ITEMS || 80)));
const RESULT_CACHE_MAX_BYTES = 8 * 1024 * 1024;

const globalStore = globalThis as typeof globalThis & {
  __TM_PRODUCTS_API_RESULT_CACHE__?: Map<string, ProductsApiCacheEntry>;
};

const resultCache = globalStore.__TM_PRODUCTS_API_RESULT_CACHE__ || new Map<string, ProductsApiCacheEntry>();
globalStore.__TM_PRODUCTS_API_RESULT_CACHE__ = resultCache;

function cleanParam(value: string | null) {
  return String(value || "").trim();
}

function canonicalCacheKey(input: Record<string, string | number>) {
  return JSON.stringify(Object.entries(input).sort(([a], [b]) => a.localeCompare(b)));
}

function getCachedBody(key: string) {
  // TTL must release one-off searches too, even if that exact query never repeats.
  for (const [entryKey, entry] of resultCache) if (entry.expiresAt <= Date.now()) resultCache.delete(entryKey);
  const cached = resultCache.get(key);
  if (!cached) return "";
  if (cached.expiresAt <= Date.now()) {
    resultCache.delete(key);
    return "";
  }

  // Obnoví poradie v Map ako jednoduché LRU.
  resultCache.delete(key);
  resultCache.set(key, cached);
  return cached.body;
}

function setCachedBody(key: string, body: string) {
  if (RESULT_CACHE_TTL_MS <= 0) return;
  const bytes = Buffer.byteLength(body);
  if (bytes > RESULT_CACHE_MAX_BYTES) return;
  resultCache.set(key, { body, bytes, expiresAt: Date.now() + RESULT_CACHE_TTL_MS });
  let retainedBytes = [...resultCache.values()].reduce((sum, entry) => sum + entry.bytes, 0);

  while (resultCache.size > RESULT_CACHE_MAX_ITEMS || retainedBytes > RESULT_CACHE_MAX_BYTES) {
    const firstKey = resultCache.keys().next().value;
    if (!firstKey) break;
    retainedBytes -= resultCache.get(firstKey)!.bytes;
    resultCache.delete(firstKey);
  }
}

function slimProduct(product: TmProduct) {
  return {
    id: product.id,
    sku: product.sku || "",
    display_chip: displayChip(product),
    average_rating: product.average_rating,
    rating_count: product.rating_count,
    name: product.name || "",
    slug: product.slug || "",
    price: product.price,
    regular_price: product.regular_price,
    sale_price: product.sale_price,
    lowest_price_30d: product.lowest_price_30d || "",
    lowest_price_30d_valid: product.lowest_price_30d_valid === true,
    price_reduction_started_at: product.price_reduction_started_at || "",
    stock_quantity: product.stock_quantity ?? null,
    stock_status: product.stock_status || "",
    image: product.image || "",
    images: Array.isArray(product.images) ? product.images.slice(0, 1) : [],
    detail_url: product.detail_url || (product.slug ? `/produkt/${product.slug}` : `/produkt/${product.id}`),
    product_type_key: product.product_type_key || "product",
    product_type_label: product.product_type_label || "PRODUKT",
    product_type_detail_label: product.product_type_detail_label || product.product_type_label || "Spotrebný materiál",
    product_type_note: product.product_type_note || "Spotrebný materiál",
    product_type_icon: product.product_type_icon || "dot",
    color: product.color || product.farba || "",
    farba: product.farba || product.color || "",
    capacity: product.capacity || product.kapacita || product.yield || product.page_yield || "",
    kapacita: product.kapacita || product.capacity || product.yield || product.page_yield || "",
    yield: product.yield || product.capacity || product.kapacita || product.page_yield || "",
    page_yield: product.page_yield || "",
    yield_pages: product.yield_pages || "",
    warranty: product.warranty || product.zaruka || "24 mesiacov",
    zaruka: product.zaruka || product.warranty || "24 mesiacov",
    maxim_guarantee_version: product.maxim_guarantee_version || undefined,
    compatible_printers: Array.isArray(product.compatible_printers) ? product.compatible_printers.slice(0, 80) : [],
    printers: Array.isArray(product.printers) ? product.printers.slice(0, 80) : Array.isArray(product.compatible_printers) ? product.compatible_printers.slice(0, 80) : [],
    categories: Array.isArray(product.categories) ? product.categories : [],
    attributes: Array.isArray(product.attributes) ? product.attributes : [],
    attributes_all: Array.isArray(product.attributes_all) ? product.attributes_all : Array.isArray(product.attributes) ? product.attributes : [],
  };
}

import { catalogThumbnail } from "../../lib/catalog-thumbnail.ts";
import { catalogVariantC, catalogVariantHint } from "../../lib/catalog-variant-c.ts";
export const GET: APIRoute = async ({ url }) => {
  try {
    const requestedSkus = [...new Set(cleanParam(url.searchParams.get("skus"))
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean))]
      .slice(0, 30);
    if (requestedSkus.length) {
      const productsCache = await getProductsCache();
      const wanted = new Set(requestedSkus.map((value) => value.toLocaleLowerCase("sk-SK")));
      const products = productsCache.products
        .filter((product) => wanted.has(String(product?.sku || "").trim().toLocaleLowerCase("sk-SK")))
        .map(slimProduct);
      return jsonResponse({
        ok: true,
        source: "local-products-cache-exact-skus",
        cache_generated_at: productsCache.generated_at,
        requested_skus: requestedSkus,
        count: products.length,
        products,
      }, 200, "no-store");
    }
    const pageRaw = Number(url.searchParams.get("page") || 1);
    const perPageRaw = Number(url.searchParams.get("per_page") || 12);
    const page = Number.isFinite(pageRaw) ? Math.max(1, Math.floor(pageRaw)) : 1;
    const perPage = Number.isFinite(perPageRaw) ? Math.min(96, Math.max(1, Math.floor(perPageRaw))) : 12;
    const productsCache = await getProductsCache();
    const query = catalogListQuery(productsCache.products, url.searchParams);
    const { filters, state, choices } = query;
    if (url.searchParams.get("facets") === "1") {
      return new Response(JSON.stringify({facets:catalogListFacets(query), cache_generated_at: productsCache.generated_at}), {
        headers: { "Content-Type":"application/json", "Cache-Control":"no-store" }
      });
    }
    const cacheKey = canonicalCacheKey({ choice: encodeURIComponent(choices.toString()), generation: productsCache.generated_at, ...filters, page, perPage });
    const cachedBody = getCachedBody(cacheKey);
    if (cachedBody) {
      return new Response(cachedBody, {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-TM-Products-Cache": "hit",
        },
      });
    }

    const { selected, typeCounts } = catalogListSelection(query);
    const listing = catalogVariantC(selected, Boolean(state.sort), Boolean(state.search));
    const mainFiltered = listing.products;
    const start = (page - 1) * perPage;
    const batch = mainFiltered.slice(start, start + perPage);
    const products = batch.map(item => ({ ...slimProduct(item), row_thumbnail: catalogThumbnail(item.image), catalog_variant: listing.info.get(item), purchase_hint: catalogVariantHint(item,batch,listing.info.get(item)) }));

    const body = JSON.stringify({
      ok: true,
      source: "local-products-cache",
      cache_generated_at: productsCache.generated_at,
      api_cache_ttl_ms: RESULT_CACHE_TTL_MS,
      page,
      per_page: perPage,
      count: products.length,
      total: mainFiltered.length,
      type_counts: typeCounts,
      total_pages: Math.max(1, Math.ceil(mainFiltered.length / perPage)),
      special_variants: [],
      filters,
      sorted_by: "compatible-original-renovated",
      products,
    });

    setCachedBody(cacheKey, body);

    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-TM-Products-Cache": "miss",
      },
    });
  } catch (error: any) {
    return jsonResponse({ ok: false, error: error?.message || "Chyba produktovej cache" }, 500, "no-store");
  }
};

