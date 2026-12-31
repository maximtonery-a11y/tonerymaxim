const INDEXNOW_KEY = 'b644885797ef9b9be11adeb1873d7a12';
const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
const SITE_ORIGIN = 'https://www.tonerymaxim.sk';
const MAX_SUBMITTED_URLS = 9500;
const CHUNK_SIZE = 1000;

type Product = Record<string, any>;

export type IndexNowResult = {
  attempted: number;
  accepted: number;
  status: 'skipped' | 'accepted' | 'partial' | 'failed';
  error?: string;
  omitted?: number;
};

function productKey(product: Product): string {
  return String(product.id || product.slug || product.sku || '').trim();
}

function printerNames(product: Product): string[] {
  const values = Array.isArray(product.compatible_printers) ? product.compatible_printers
    : Array.isArray(product.printers) ? product.printers : [];
  return [...new Set<string>(values.map((name: unknown) => String(name || '').trim().replace(/\s+/g, ' ')).filter(Boolean))].sort();
}

function productSignature(product: Product): string {
  return JSON.stringify([
    product.slug,
    product.name,
    product.sku,
    product.product_type_key,
    product.product_brand,
    product.oem_codes,
    product.date_modified_gmt || product.date_modified,
    product.price,
    product.regular_price,
    product.sale_price,
    product.stock_status,
    product.stock_quantity,
    product.image,
    JSON.stringify(printerNames(product)),
  ].map((value) => String(value ?? '')));
}

function productUrl(product: Product): string {
  const slug = String(product.slug || '').trim();
  return slug ? `${SITE_ORIGIN}/produkt/${encodeURIComponent(slug)}` : '';
}

async function changedUrls(previous: Product[], current: Product[]): Promise<string[]> {
  const before = new Map<string, Product>();
  const after = new Map<string, Product>();
  for (const product of previous) {
    const key = productKey(product);
    if (key) before.set(key, product);
  }
  for (const product of current) {
    const key = productKey(product);
    if (key) after.set(key, product);
  }

  const affected: Product[] = [];
  const urls = new Set<string>();
  const addProduct = (product: Product) => {
    affected.push(product);
    const url = productUrl(product);
    if (url) urls.add(url);
  };
  for (const [key, product] of after) {
    const old = before.get(key);
    if (!old || productSignature(old) !== productSignature(product)) {
      if (old) addProduct(old);
      addProduct(product);
    }
  }
  for (const [key, product] of before) {
    if (!after.has(key)) addProduct(product);
  }
  if (!affected.length) return [];

  [
    '/', '/produkty', '/tonery', '/atramentove-naplne', '/kompatibilne-tonery',
    '/originalne-tonery', '/renovovane-tonery', '/tlaciarne', '/znacky',
  ].forEach((path) => urls.add(`${SITE_ORIGIN}${path}`));

  // Import lazily: seo-catalog uses the cache module that invokes this notifier.
  // Resolve only actual catalogue entities using the same canonical identities
  // as the sitemap, with the old assignments too (removed pages/relationships).
  const { SEO_BRANDS, brandProducts, canonicalPrinterEntitySlug, printerBrandForName,
    productOemCodes, validIndexableProduct } = await import('./seo-catalog.ts');
  const { consumablePrinterFamilyKey } = await import('./printer-model-family.ts');
  const eligible = affected.filter(validIndexableProduct);
  const families = new Set<string>();
  const printerUrls = new Set<string>();
  const addPrinter = (name: string) => {
    const brand = printerBrandForName(name);
    const slug = canonicalPrinterEntitySlug(name);
    if (brand && slug && /\d/.test(name)) {
      printerUrls.add(`${SITE_ORIGIN}/tlaciarne/${brand.slug}/${slug}`);
    }
  };

  for (const brand of SEO_BRANDS) {
    if (brandProducts(eligible, brand).length) {
      urls.add(`${SITE_ORIGIN}/znacky/${brand.slug}`);
      urls.add(`${SITE_ORIGIN}/tlaciarne/${brand.slug}`);
    }
  }
  for (const product of eligible) {
    for (const code of productOemCodes(product)) urls.add(`${SITE_ORIGIN}/oem/${code.toLowerCase()}`);
    for (const name of printerNames(product)) {
      addPrinter(name);
      const family = consumablePrinterFamilyKey(name);
      if (family) families.add(family);
    }
  }

  // Related HP, Samsung and Xerox entities use the same verified family
  // membership as printerEntities; scan existing names, never invent aliases.
  if (families.size) {
    const checked = new Set<string>();
    for (const snapshot of [previous, current]) {
      for (const product of snapshot) {
        if (!validIndexableProduct(product)) continue;
        for (const name of printerNames(product)) {
          if (checked.has(name)) continue;
          checked.add(name);
          const family = consumablePrinterFamilyKey(name);
          if (family && families.has(family)) addPrinter(name);
        }
      }
    }
  }
  for (const url of printerUrls) urls.add(url);
  return [...urls];
}

async function submitChunk(urlList: string[]): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host: 'www.tonerymaxim.sk',
        key: INDEXNOW_KEY,
        keyLocation: `${SITE_ORIGIN}/${INDEXNOW_KEY}.txt`,
        urlList,
      }),
      signal: controller.signal,
    });
    return response.ok || response.status === 202;
  } finally {
    clearTimeout(timeout);
  }
}

export async function notifyIndexNowAfterProductSync(previous: Product[], current: Product[]): Promise<IndexNowResult> {
  // Testy a lokálne overenie katalógu nesmú posielať produkčné indexačné
  // notifikácie. Produkcia ostáva zapnutá, pokiaľ nie je poistka výslovne
  // nastavená na hodnotu 1.
  if (process.env.TM_DISABLE_INDEXNOW === '1') {
    return { attempted: 0, accepted: 0, status: 'skipped' };
  }
  const discovered = await changedUrls(previous, current);
  const urls = discovered.slice(0, MAX_SUBMITTED_URLS);
  const omitted = discovered.length - urls.length;
  if (!urls.length) return { attempted: 0, accepted: 0, status: 'skipped' };

  let accepted = 0;
  let failed = false;
  let error = '';
  for (let index = 0; index < urls.length; index += CHUNK_SIZE) {
    const chunk = urls.slice(index, index + CHUNK_SIZE);
    try {
      if (await submitChunk(chunk)) accepted += chunk.length;
      else failed = true;
    } catch (cause: any) {
      failed = true;
      error = String(cause?.message || cause || 'IndexNow request failed').slice(0, 300);
    }
  }
  return {
    attempted: urls.length,
    accepted,
    status: !failed && !omitted ? 'accepted' : accepted ? 'partial' : 'failed',
    ...(omitted ? { omitted } : {}),
    ...(error ? { error } : {}),
  };
}
