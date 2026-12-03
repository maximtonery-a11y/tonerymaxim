import { compactKey, normalize, type TmProduct } from "./tm-products-cache.ts";
import { productMaterial } from "./product-alternatives.ts";
import { feedVariantColor, feedSearchCodes } from "./feed-product-fields.ts";
import { productPrinterValues, isSearchPack } from "./catalog-query.ts";
import { publicationEligibleProduct, resolvedPublicationBrand } from "./product-publication-policy.ts";

type Field = "sku" | "id" | "kod" | "model" | "nazov";
type Index = { all: TmProduct[]; by: Record<Field, Map<string, TmProduct[]>> };
const fields: Field[] = ["sku", "id", "kod", "model", "nazov"];
const generations = new WeakMap<TmProduct[], Promise<Index>>();

function key(field: Field, value: unknown) {
  // Interné kódy sú reťazce. Oddeľovač aj úvodné nuly môžu rozlíšiť varianty.
  return field === "id" || field === "sku" ? String(value ?? "").trim().toLowerCase() : compactKey(value);
}

function add(index: Index, field: Field, values: Iterable<unknown>, product: TmProduct) {
  const valuesByKey = new Set([...values].map(value => key(field, value)).filter(Boolean));
  for (const value of valuesByKey) {
    const matches = index.by[field].get(value);
    if (matches) matches.push(product);
    else index.by[field].set(value, [product]);
  }
}

function referenceKeys(product: TmProduct) {
  const codes = feedSearchCodes(product);
  for (const code of [...codes]) {
    const family = compactKey(code).match(/^([a-z]{1,6}\d{2,6}(?:h|xx?l))(?:bk|[kcmy])$/);
    if (family) codes.push(family[1]);
  }
  return codes;
}

function printerKeys(product: TmProduct) {
  const brand = resolvedPublicationBrand(product);
  const models = productPrinterValues(product);
  const keys = [...models];
  for (const model of models) {
    // Customers often copy the complete model code and omit the marketing series.
    // Keep every character of the code, including equipment and HP+ suffixes.
    const printed = model.trim().split(/\s+/).pop() || "";
    if (!/^[a-z\d][a-z\d-]*$/i.test(printed) || !/\d/.test(printed) || !/[a-z]/i.test(printed)) continue;
    keys.push(printed);
    if (brand && model.toLowerCase().startsWith(brand.toLowerCase() + " ")) keys.push(brand + " " + printed);
  }
  return keys;
}

async function buildIndex(products: TmProduct[]): Promise<Index> {
  const index: Index = { all: [], by: { sku: new Map(), id: new Map(), kod: new Map(), model: new Map(), nazov: new Map() } };
  // Keep the merchant's order inside each group, including when a model spans several pages.
  const ordered = [...products.filter(p => p.product_type_key === "compatible"), ...products.filter(p => p.product_type_key !== "compatible")];
  for (const [i, p] of ordered.entries()) {
    if (i && i % 128 === 0) await new Promise<void>(resolve => setImmediate(resolve));
    if (!publicationEligibleProduct(p)) continue;
    index.all.push(p);
    add(index, "sku", [p.sku], p);
    add(index, "id", [p.id], p);
    add(index, "nazov", [p.name], p);
    add(index, "model", printerKeys(p), p);
    add(index, "kod", referenceKeys(p), p);
  }
  return index;
}

const colors: Record<string, string> = {
  black: "cierna", bk: "cierna", k: "cierna", cierny: "cierna",
  cyan: "azurova", c: "azurova", azurovy: "azurova",
  magenta: "purpurova", m: "purpurova", purpurovy: "purpurova",
  yellow: "zlta", y: "zlta", zlty: "zlta",
};
function colorKey(value: unknown) {
  const v = compactKey(value);
  const shade = v.replace(/^verylight|^vsvetl[ao]|^velmisvetl[ao]/, "velmisvetlo")
    .replace(/^matte|^matn[ay]/, "matna").replace(/^light|^svetl[ao]/, "svetlo").replace(/^photo/, "foto");
  const parts = shade.match(/^(velmisvetlo|svetlo|matna|foto)(.+)$/);
  return parts ? parts[1] + (colors[parts[2]] || parts[2]) : colors[v] || v;
}

export async function advisorMatches(products: TmProduct[], params: URLSearchParams) {
  let ready = generations.get(products);
  if (!ready) {
    ready = buildIndex(products);
    generations.set(products, ready);
    ready.catch(() => generations.delete(products));
  }
  const index = await ready;
  const lists = fields.filter(f => params.get(f)?.trim()).map(field =>
    index.by[field].get(key(field, params.get(field))) || []);
  // Combine all supplied identifiers: a conflicting code, model or SKU must return no match.
  lists.sort((a, b) => a.length - b.length);
  const [first = index.all, ...others] = lists;
  const required = others.map(list => new Set(list));
  const type = params.get("typ");
  const brand = compactKey(params.get("znacka"));
  const color = colorKey(params.get("farba"));
  const pack = params.get("balenie");
  const material = params.get("diel");
  return first.filter(p =>
    required.every(set => set.has(p))
    && (!type || type === p.product_type_key)
    && (!brand || brand === compactKey(resolvedPublicationBrand(p)))
    && (!color || color === colorKey(feedVariantColor(p)))
    && (!pack || pack === (isSearchPack(p) ? "sada" : "kus"))
    && (!material || material === productMaterial(p))
  );
}
