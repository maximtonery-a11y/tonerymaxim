import { compactKey, normalize, type TmProduct } from "./tm-products-cache.ts";
import { productMaterial } from "./product-alternatives.ts";
import { feedVariantColor } from "./feed-variant-color.ts";
import { oemCodes } from "./merchant-products.ts";
import { productOemIdentityValue, productPrinterValues, isSearchPack } from "./catalog-query.ts";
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
  const explicit = productOemIdentityValue(product).split(/[\s,;|/]+/).filter(code => /\d/.test(code));
  const codes = [...oemCodes(product), ...explicit];
  for (const match of String(product.name || "").matchAll(/\((?:no\.?\s*)?(\d{2,12})\)/gi)) codes.push(match[1]);
  for (const code of [...codes]) {
    // Shared cartridges can print two complete references separated by a slash.
    // A shortened trailing digit on a pack is not an independent reference.
    if (code.includes("/")) codes.push(...code.split("/").filter(part => /[a-z]/i.test(part) && /\d/.test(part)));
  }
  // Čisto číselné názvy, napr. HP 305 a Epson 664, musia zostať vyhľadateľné
  // aj bez priradenej OEM vlastnosti. Vyber číslo len na začiatku za značkou.
  const brand = resolvedPublicationBrand(product);
  const title = normalize(product.name);
  if (title.startsWith(normalize(brand) + " ")) {
    const numeric = title.slice(brand.length).trimStart().match(/^(?:no\.?\s*)?(\d{2,8})(?=\s|$)/i);
    if (numeric) codes.push(numeric[1]);
  }
  for (const code of [...codes]) {
    const family = compactKey(code).match(/^([a-z]{1,6}\d{2,6}(?:h|xx?l))(?:bk|[kcmy])$/);
    if (family) codes.push(family[1]);
  }
  return codes;
}

async function buildIndex(products: TmProduct[]): Promise<Index> {
  const index: Index = { all: [], by: { sku: new Map(), id: new Map(), kod: new Map(), model: new Map(), nazov: new Map() } };
  for (const [i, p] of products.entries()) {
    if (i && i % 128 === 0) await new Promise<void>(resolve => setImmediate(resolve));
    if (!publicationEligibleProduct(p)) continue;
    index.all.push(p);
    add(index, "sku", [p.sku], p);
    add(index, "id", [p.id], p);
    add(index, "nazov", [p.name], p);
    add(index, "model", productPrinterValues(p), p);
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
  const shade = v.replace(/^verys?light|^vsvetl[ao]|^velmisvetl[ao]/, "velmisvetlo")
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
