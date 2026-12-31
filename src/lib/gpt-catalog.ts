import { STORE_SERVICES } from './store-services.ts';
import { productDelivery } from './product-delivery.ts';
import { shippingWindow } from '../scripts/dispatch-message.js';
import { chipEvidence, hpPlusRestriction } from './product-chip.ts';
import { offerSummary, packContents, catalogPrinterSentence } from './catalog-offer-facts.ts';
import { setImmediate as yieldToRequests } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { getProductsCache, stripHtml, type TmProduct } from './tm-products-cache.ts';
import { cartridgeIdentifiers, publicationEligibleProduct, resolvedPublicationBrand, storefrontBrand } from './product-publication-policy.ts';
import { cleanGtin, cleanMpn } from './product-identifiers.ts';
import { feedSearchCodes, feedVariantColor } from './feed-product-fields.ts';

const origin = 'https://www.tonerymaxim.sk';
const columns = [
  'item_id', 'sku', 'title', 'product_type', 'brand', 'printer_brand', 'search_codes',
  'color', 'capacity', 'condition', 'price_eur', 'availability', 'stock_quantity',
  'delivery_estimate', 'compatible_printers', 'printer_count', 'url', 'image_url',
  'image_is_placeholder', 'description', 'warranty', 'seller_name', 'store_country',
  'gtin', 'mpn', 'return_policy', 'shipping', 'claims', 'as_of', 'seller_url', 'email_response_hours', 'delivery_options',
  'chip', 'chip_limitation', 'compatibility_restriction', 'pack_contents', 'estimated_dispatch_date', 'estimated_delivery_from', 'estimated_delivery_to', 'support_help', 'store_reviews',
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
export async function buildGptCatalog(products: TmProduct[], generatedAt: string, window = shippingWindow()) {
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
    const delivery = productDelivery(product, window, generatedAt);
    const chip = chipEvidence(product);
    const img = imageUrl(product);
    const own = cartridgeIdentifiers(product);
    rows.push([
      id, product.sku, stripHtml(product.name), type, brand,
      type === 'product' ? '' : resolvedPublicationBrand(product), feedSearchCodes(product).join(' '),
      feedVariantColor(product), product.capacity, type === 'renovated' ? 'refurbished' : 'new',
      price.toFixed(2), delivery.availability, stock, delivery.deliveryEstimate,
      Array.from(names.values()).join(' | '), names.size, origin + '/produkt/' + encodeURIComponent(clean(product.slug)),
      img, /placeholder|no-image|image-coming-soon/i.test(img),
      [offerSummary(product) || catalogPrinterSentence(product), stripHtml(product.description || product.short_description_html || product.description_html || product.name)].filter(Boolean).join(' ').slice(0, 10000),
      product.warranty, 'ToneryMAXIM.sk', 'SK',
      original ? cleanGtin(product.gtin || product.global_unique_id) : own.gtin,
      original ? cleanMpn(product.mpn) : own.mpn, origin + '/odstupenie-od-zmluvy',
      origin + '/doprava-a-platba', origin + '/reklamacia-online', generatedAt,
      origin + '/o-nas', 24, 'DPD, GLS – kuriér, výdajné miesta a boxy vrátane vybraných AlzaBoxov',
      chip.value, chip.limitation, hpPlusRestriction(product), packContents(product),
      delivery.dispatchDate, delivery.arrivalFrom, delivery.arrivalTo,
      STORE_SERVICES.problem + ' ' + origin + '/poradna/kategoria/riesenie-problemov',
      'https://obchody.heureka.sk/tonerymaxim-sk/recenze/',
    ].map(cell).join(','));
  }
  return { body: '\uFEFF' + rows.join('\r\n') + '\r\n', count: ids.size };
}

type Catalog = { body: string; count: number; etag: string; stamp: string };
const rendered = new WeakMap<TmProduct[], { stamp: string; pending: Promise<Catalog> }>();

async function render(products: TmProduct[], stamp: string, window: ReturnType<typeof shippingWindow>): Promise<Catalog> {
  const data = await buildGptCatalog(products, stamp, window);
  if (!data.count) throw new Error('Empty catalog');
  const etag = '"' + createHash('sha256').update(data.body).digest('hex') + '"';
  return { ...data, etag, stamp };
}

export async function gptCatalogResponse(request: Request) {
  try {
    const cache = await getProductsCache();
    const window = shippingWindow();
    const key = cache.generated_at + ':' + window.dispatchDate;
    let entry = rendered.get(cache.products);
    if (!entry || entry.stamp !== key) {
      const pending = render(cache.products, cache.generated_at, window);
      entry = { pending, stamp: key };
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
