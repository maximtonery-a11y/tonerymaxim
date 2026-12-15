import type { TmProduct } from './tm-products-cache.ts';

// Importers can update post metadata (price or stock) without touching post_modified_gmt.
// Preserve the observed change across subsequent no-op syncs. Never date the entire
// catalogue with the current time on initial load.
export function trackOfferChanges(previous: TmProduct[], products: TmProduct[], published: string) {
  const prior = new Map(previous.filter(p => p.id).map(p => [String(p.id), p]));
  for (const p of products) {
    const old = prior.get(String(p.id));
    if (!old) continue;
    if (Number(old.price) !== Number(p.price) || old.stock_status !== p.stock_status ||
        String(old.stock_quantity ?? '') !== String(p.stock_quantity ?? '')) {
      p.offer_changed_at = published;
    } else if (old.offer_changed_at) {
      p.offer_changed_at = old.offer_changed_at;
    }
  }
}

export function lastProductChange(wooDate: unknown, gmt: boolean, observed?: string) {
  const raw = String(wooDate || '').trim();
  const day = raw.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  const stamp = gmt && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?$/.test(raw)
    ? Date.parse(raw.replace(/Z?$/, 'Z')) : NaN;
  const source = Number.isFinite(stamp) ? new Date(stamp).toISOString() : day;
  return observed && (!source || observed > source) ? observed : source;
}
