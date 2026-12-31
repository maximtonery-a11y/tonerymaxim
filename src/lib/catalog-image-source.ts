// A fixed allowlist shared by the browser and the background image worker.
// This is not a general-purpose URL proxy. Only catalogue media on our Woo host.
export function catalogImageSource(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 1500) return;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !['www.coloriq.store', 'coloriq.store'].includes(url.hostname) ||
        url.port || url.username || url.password || url.search || url.hash) return;
    if (!/^\/wp-content\/uploads\/\d{4}\/\d{2}\/[^/]+\.(?:jpe?g|png|webp|gif|avif)$/i.test(url.pathname) ||
        /%2f|%5c|%00/i.test(url.pathname)) return;
    return url.href;
  } catch { return; }
}

export function catalogImageBackupUrl(source: string): string {
  return `/api/catalog-image?url=${encodeURIComponent(source)}`;
}
