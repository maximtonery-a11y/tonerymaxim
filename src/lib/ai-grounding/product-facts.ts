// Read-only projection of already resolved public offers. Never mutate cart.
export function productFacts(products: readonly unknown[], requestedPrinter = ''): string[] {
  const normalize = (s:string) => s.normalize('NFC').trim().toLowerCase();
  const requested = normalize(requestedPrinter);
  return products.slice(0, 8).flatMap(value => {
    if (!value || typeof value !== 'object') return [];
    const p = value as Record<string, unknown>;
    if (typeof p.sku !== 'string' || !p.sku.trim() || p.sku.length > 180 || typeof p.name !== 'string' ||
      typeof p.price !== 'number' || !Number.isFinite(p.price) || p.price <= 0) return [];
    const safe = (v: unknown, max = 180) => typeof v === 'string' ? v.slice(0,max) : '';
    const allPrinters = Array.isArray(p.compatible_printers) ? [...new Set(p.compatible_printers.filter((x):x is string=>typeof x==='string' && !!x.trim() && x.length<=180))] : [];
    const exact = requested ? allPrinters.filter(x=>normalize(x)===requested) : [];
    const printers = [...new Set([...exact,...allPrinters])].slice(0,30);
    const url = typeof p.url==='string' && /^\/produkt\/[a-zA-Z0-9_-]+\/?$/.test(p.url) ? p.url : '';
    return [JSON.stringify({sku:p.sku,name:safe(p.name,250),priceEUR:p.price,type:safe(p.type),color:safe(p.color),capacity:safe(p.capacity),warranty:safe(p.warranty),maximGuaranteeVersion:safe(p.maxim_guarantee_version),stockStatus:safe(p.stock_status),url,compatiblePrinters:printers,compatibilityListMayBeIncomplete:true})];
  });
}
