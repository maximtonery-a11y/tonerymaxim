import { resolvedPublicationBrand } from "./product-publication-policy.ts";
import { isAvailableNow } from "./product-availability.ts";
import { catalogCategory } from "./catalog-category.ts";

type Product = Record<string, any>;
export const groups: Record<string, string> = {
  type: "Vyhotovenie",
  color: "Farba",
  pack: "Balenie",
  size: "Kapacita",
  stock: "Dostupnosť",
  brand: "Značka tlačiarne",
  category: "Kategória",
};
const names: Record<string, string> = {
  compatible: "Kompatibilné",
  original: "Originálne",
  renovated: "Renovované",
  cierna: "Čierna",
  cyan: "Azúrová",
  purpurova: "Purpurová",
  yellow: "Žltá",
  multipack: "Sada CMYK",
  set: "Sada",
  single: "Samostatný kus",
  high: "Zvýšená",
  standard: "Štandardná",
  instock: "Skladom",
  "10plus": "Skladom aspoň 10 ks",
  order: "Na objednávku",
  tonery: "Tonery",
  "atramentove-naplne": "Atramentové náplne",
  "opticke-valce": "Optické valce",
  "ostatne-komponenty": "Ostatné komponenty",
};
export const facetLabel = (key: string) =>
  Object.hasOwn(names, key) ? names[key] : key;
export function facetsOf(p: Product) {
  const name = String(p.name || "");
  const color = String(p.color || p.farba || "").trim();
  const pack =
    /\b(sada|set|multipack|cmyk|duopack|twinpack)\b|\([2-9]\d* ks\)/i.test(
      name,
    );
  const category = catalogCategory(p);
  const stocked = isAvailableNow(p);
  return {
    type: p.product_type_key || "",
    color: /^cmyk$/i.test(color)
      ? "multipack"
      : /^(čierna|black|bk)$/i.test(color)
        ? "cierna"
        : /^(azúrová|cyan)$/i.test(color)
          ? "cyan"
          : /^(purpurová|magenta)$/i.test(color)
            ? "purpurova"
            : /^(žltá|yellow)$/i.test(color)
              ? "yellow"
              : /^neuveden/i.test(color)
                ? ""
                : color,
    pack: pack ? "set" : "single",
    // Only classify standard yields for recognised families. A trailing X alone is insufficient.
    size: /\bCRG[- ]?\d{3}H(?:BK|[CMYK])?\b|\dX{1,2}L(?:BK|[CMYK])?\b/i.test(
      name,
    )
      ? "high"
      : /\bCRG[- ]?\d{3}(?:BK|[CMYK])?\b/i.test(name)
        ? "standard"
        : "",
    stock: !stocked
      ? "order"
      : Number(p.stock_quantity) >= 10
        ? "10plus"
        : "instock",
    brand: resolvedPublicationBrand(p) || String(p.product_brand || "").trim(),
    category,
  };
}
export type Picks = Record<string, string[]>;
export function parsePicks(params: URLSearchParams) {
  const result: Picks = {};
  for (const key of Object.keys(groups)) {
    const values = (params.get(key) || "")
      .split("|")
      .map(value => value.trim())
      .filter(Boolean)
      .map(value => key === "brand" || key === "color" ? value : value.toLowerCase())
      .map(value => key === "stock" && value === "expedujeme-dnes" ? "instock" : value)
      .slice(0, 40);
    if (values.length) result[key] = values;
  }
  return result;
}
export const sameChoice = (left: string, right: string) =>
  String(left || "").trim().toLowerCase() === String(right || "").trim().toLowerCase();

export function matchesChoice(
  row: Record<string, string>,
  picks: Picks,
  skip = "",
) {
  return Object.keys(picks).every(
    (k) =>
      k === skip ||
      !picks[k].length ||
      picks[k].some(value => sameChoice(value, row[k])) ||
      (k === "stock" &&
        row.stock === "10plus" &&
        picks.stock.some(value => sameChoice(value, "instock"))),
  );
}
export function refineProducts<T extends Product>(
  products: T[],
  params: URLSearchParams,
) {
  const picks = parsePicks(params);
  const list = Object.keys(picks).length
    ? products.filter((p) => matchesChoice(facetsOf(p), picks))
    : products;
  switch (params.get("sort")) {
    case "cheap":
      return [...list].sort((a, b) => Number(a.price) - Number(b.price));
    case "stock":
      return [...list].sort(
        (a, b) => Number(isAvailableNow(b)) - Number(isAvailableNow(a)),
      );
    default:
      return list;
  }
}
export function facetCounts(products: Product[]) {
  const counts = new Map<string, number>();
  for (const p of products) {
    const key = JSON.stringify(facetsOf(p));
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return Array.from(counts, ([key, count]) => ({
    row: JSON.parse(key),
    count,
  }));
}


// Counts are derived from the exact candidate set, never from a single page.
export type CatalogTypeCounts = { all: number; compatible: number; original: number; renovated: number };
export function catalogTypeCounts(products: Product[]): CatalogTypeCounts {
  const counts: CatalogTypeCounts = { all: products.length, compatible:0, original:0, renovated:0 };
  for (const product of products) {
    const type: unknown = product.product_type_key;
    if (type === "compatible" || type === "original" || type === "renovated") counts[type]++;
  }
  return counts;
}
export function catalogSelectableTypeCounts<T extends Product>(products: T[], selected: T[], params: URLSearchParams, refine: boolean) {
  if (!refine || !parsePicks(params).type?.length) return catalogTypeCounts(selected);
  const other = new URLSearchParams(params);
  other.delete("type"); other.delete("sort");
  return catalogTypeCounts(refineProducts(products, other));
}

/** URL values are deliberate scope; only a newly submitted search clears them.
 * Both old links and refine=1 links have identical filtering semantics. */
export function catalogQueryState(params: URLSearchParams) {
  const rawSearch = String(params.get("s") || params.get("search") || params.get("q") || "").trim();
  const picks = parsePicks(params);
  const legacyComponentSearch = ["ostatné komponenty", "ostatne komponenty", "komponent"].includes(rawSearch.toLowerCase());
  const search = picks.category?.includes("ostatne-komponenty") && legacyComponentSearch ? "" : rawSearch;
  const printer = String(params.get("printer") || "").trim();
  const requestedSort = String(params.get("sort") || "");
  const sort = ["cheap","stock"].includes(requestedSort) ? requestedSort : "";
  return { search, printer, picks, sort };
}
