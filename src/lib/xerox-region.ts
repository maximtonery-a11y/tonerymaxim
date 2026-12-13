type Cartridge = {
  name?: string;
  color?: string;
  compatible_printers?: string[];
  printers?: string[];
  detail_url?: string;
  price?: number | string;
  slug?: string;
};
export function regionOf(item: Cartridge) {
  const name = item.name || "";
  if (!/^Xerox\b/i.test(name)) return "";
  const east = /\bEEU\b|východn[áa] norma/i.test(name);
  const west = /\bWEU\b|západn[áa] norma/i.test(name);
  return east === west ? "" : east ? "EEU" : "WEU";
}

function code(item: Cartridge) {
  const keys = item.name?.toUpperCase().match(/\b\d{3}R\d{5}\b/g);
  return keys?.length === 1 && !/CMYK|\bsada\b/i.test(item.name || "")
    ? keys[0]
    : undefined;
}
const models = (p: Cartridge) =>
  p.compatible_printers?.length ? p.compatible_printers : p.printers || [];
export function regionalOptions(product: Cartridge, catalog: Cartridge[]) {
  const region = regionOf(product);
  if (!region) return;
  const own = code(product);
  const options = new Map<
    string,
    { region: string; path: string; models: string[] }
  >();
  if (own && product.color) {
    for (const other of catalog) {
      const area = regionOf(other);
      if (!area || other.color !== product.color || !(Number(other.price) > 0))
        continue;
      const key = code(other);
      if (
        !key ||
        key === own ||
        options.has(key) ||
        !other.slug ||
        !/^[a-z0-9-]+$/i.test(other.slug)
      )
        continue;
      const common = models(other).filter((m) => models(product).includes(m));
      if (common.length)
        options.set(key, {
          region: area,
          path: "/produkt/" + other.slug,
          models: common,
        });
    }
  }
  return { region, own, options: Object.fromEntries(options) };
}
