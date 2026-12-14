// Read-only projection of already resolved public offers. Never search or mutate cart here.
export function productFacts(products: readonly unknown[]): string[] {
  return products.slice(0, 8).flatMap(value => {
    if (!value || typeof value !== 'object') return [];
    const p = value as Record<string, unknown>;
    if (typeof p.sku !== 'string' || !p.sku.trim() || typeof p.name !== 'string' ||
      typeof p.price !== 'number' || !Number.isFinite(p.price) || p.price <= 0) return [];
    const safe = (v: unknown, max = 180) => typeof v === 'string' ? v.slice(0,max) : '';
    const printers = Array.isArray(p.compatible_printers) ? p.compatible_printers.filter(x=>typeof x==='string').slice(0,30).map(x=>safe(x)) : [];
    return [JSON.stringify({sku:safe(p.sku),name:safe(p.name,250),priceEUR:p.price,type:safe(p.type),color:safe(p.color),capacity:safe(p.capacity),stockStatus:safe(p.stock_status),compatiblePrinters:printers,compatibilityListMayBeIncomplete:true})];
  });
}
