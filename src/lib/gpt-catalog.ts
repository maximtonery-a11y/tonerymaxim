import { STOCK_ESTIMATE } from './store-services.ts';
import { offerSummary } from './catalog-offer-facts.ts';
import { setImmediate as yieldToRequests } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { getProductsCache, stripHtml, type TmProduct } from './tm-products-cache.ts';
import { cartridgeIdentifiers, publicationEligibleProduct, resolvedPublicationBrand, storefrontBrand } from './product-publication-policy.ts';
import { cleanGtin, cleanMpn } from './product-identifiers.ts';
import { feedSearchCodes, feedVariantColor } from './feed-product-fields.ts';
import { catalogOfferAvailability, ORDER_DELIVERY_LABEL } from './product-availability.ts';

const origin = 'https://www.tonerymaxim.sk';
const columns = [
  'item_id', 'sku', 'title', 'product_type', 'brand', 'printer_brand', 'search_codes',
  'color', 'capacity', 'condition', 'price_eur', 'availability', 'stock_quantity',
  'delivery_estimate', 'compatible_printers', 'printer_count', 'url', 'image_url',
  'image_is_placeholder', 'description', 'warranty', 'seller_name', 'store_country',
  'gtin', 'mpn', 'return_policy', 'shipping', 'claims', 'as_of', 'seller_url', 'email_response_hours', 'delivery_options',
];

function clean(value: unknown) {
  return String(value ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
}

function cell(value: unknown) {
  const text = clean(value).replace(/"/g, '""');
  return '"' + (/^[=+@-]/.test(text) ? "'" : '') + text + '"';
}

function imageUrl(product: TmProduct) {
  const raw = clean(product.image || product.images?.[0]);
  if (!raw) return '';
  try {
    const url = new URL(raw, origin);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

// Reference data for assistants. This is intentionally separate from the
// OpenAI merchant upload, which requires a verified brand and product image.
export async function buildGptCatalog(products: TmProduct[], generatedAt: string) {
  const rows = [columns.join(',')];
  const ids = new Set<string>();
  let processed = 0;
  for (const product of products) {
    if (++processed % 100 === 0) await yieldToRequests();
    if (!publicationEligibleProduct(product)) continue;
    const id = clean(product.id || product.sku || product.slug);
    const price = Number(product.price);
    if (!id || ids.has(id) || !Number.isFinite(price) || Number(price.toFixed(2)) <= 0) continue;
    ids.add(id);
    const type = product.product_type_key || 'product';
    const original = type === 'original';
    const brand = type === 'product' ? '' : storefrontBrand(product);
    const names = new Map<string, string>();
    for (const model of Array.isArray(product.compatible_printers) ? product.compatible_printers : []) {
      const name = clean(stripHtml(String(model ?? '')));
      if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
    }
    const raw = product.stock_quantity;
    const stock = raw != null && clean(raw) && Number.isFinite(Number(raw)) ? Math.max(0, Math.trunc(Number(raw))) : '';
    const availability = catalogOfferAvailability(product);
    const img = imageUrl(product);
    const own = cartridgeIdentifiers(product);
    rows.push([
      id, product.sku, stripHtml(product.name), type, brand,
      type === 'product' ? '' : resolvedPublicationBrand(product), feedSearchCodes(product).join(' '),
      feedVariantColor(product), product.capacity, type === 'renovated' ? 'refurbished' : 'new',
      price.toFixed(2), availability, stock, availability === 'backorder' ? ORDER_DELIVERY_LABEL : availability === 'in_stock' ? STOCK_ESTIMATE : '',
      Array.from(names.values()).join(' | '), names.size, origin + '/produkt/' + encodeURIComponent(clean(product.slug)),
      img, /placeholder|no-image|image-coming-soon/i.test(img),
      [offerSummary(product), stripHtml(product.description || product.short_description_html || product.description_html || product.name)].filter(Boolean).join(' ').slice(0, 10000),
      product.warranty, 'ToneryMAXIM.sk', 'SK',
      original ? cleanGtin(product.gtin || product.global_unique_id) : own.gtin,
      original ? cleanMpn(product.mpn) : own.mpn, origin + '/odstupenie-od-zmluvy',
      origin + '/doprava-a-platba', origin + '/reklamacia-online', generatedAt,
      origin + '/o-nas', 24, 'DPD, GLS – kuriér, výdajné miesta a boxy vrátane vybraných AlzaBoxov',
    ].map(cell).join(','));
  }
  return { body: '\uFEFF' + rows.join('\r\n') + '\r\n', count: ids.size };
}

type Catalog = { body: string; count: number; etag: string; stamp: string };
const rendered = new WeakMap<TmProduct[], { stamp: string; pending: Promise<Catalog> }>();

async function render(products: TmProduct[], stamp: string): Promise<Catalog> {
  const data = await buildGptCatalog(products, stamp);
  if (!data.count) throw new Error('Empty catalog');
  const etag = '"' + createHash('sha256').update(data.body).digest('hex') + '"';
  return { ...data, etag, stamp };
}

export async function gptCatalogResponse(request: Request) {
  try {
    const cache = await getProductsCache();
    let entry = rendered.get(cache.products);
    if (!entry || entry.stamp !== cache.generated_at) {
      const pending = render(cache.products, cache.generated_at);
      entry = { pending, stamp: cache.generated_at };
      rendered.set(cache.products, entry);
      pending.catch(() => {
        if (rendered.get(cache.products)?.pending === pending) rendered.delete(cache.products);
      });
    }
    const result = await entry.pending;
    const headers = {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="ToneryMAXIM-katalog-GPT.csv"',
      'Cache-Control': 'public, no-cache, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Product-Feed-Items': String(result.count),
      'X-Product-Feed-Generated-At': result.stamp,
      ETag: result.etag,
    };
    const tags = request.headers.get('if-none-match')?.split(',').map(t => t.trim().replace(/^W\//, ''));
    if (tags?.includes('*') || tags?.includes(result.etag)) return new Response(null, { status: 304, headers });
    return new Response(result.body, { headers });
  } catch {
    return new Response('Katalóg je dočasne nedostupný.', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '900' } });
  }
}
