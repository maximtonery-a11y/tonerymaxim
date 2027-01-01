import { chipEvidence } from "./product-chip.ts";
import { MAXIM_GUARANTEE_CURRENT as policy, MAXIM_WARRANTY, maximWarrantyCopy } from "./maxim-guarantee-copy.ts";

// Launch remains off until the merchant has approved the complete terms,
// storefront, durable order email and all distribution channels. Activate
// only by deliberate configuration plus a valid effective date on redeploy.
export function maximGuaranteeEnabled(env: Record<string, string | undefined> = process.env, now = new Date()): boolean {
  const date = env.TM_MAXIM_GUARANTEE_EFFECTIVE_DATE || "";
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bratislava" }).format(now);
  return env.TM_MAXIM_GUARANTEE_ENABLED === "1" && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date && today >= date;
}
export const MAXIM_GUARANTEE_ACTIVE = maximGuaranteeEnabled();

type Product = Record<string, any>;
const fold = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// A pack is not an individual cartridge, even when its title lacks the word "sada".
const PACK = /\b(?:sada|sady|suprava|set|balenie|multi[ -]?pack|duopack|dual pack|twin(?:pack)?|pack|cmyk|(?:[2-9]|[1-9]\d+)\s*(?:ks|x))\b/;
const EXCLUDED = /valec|valcov|optick|drum|odpadov|fuser|prenosov|zapekac|paska|flasa|doplnaci|ecotank|bez[ -]?cip|no[ -]?chip|oem[ -]?cip/;
export function maximIsBundle(product: Product): boolean {
  return product.maxim_bundle_candidate === true || /^SET-/i.test(String(product.sku || "")) || PACK.test(fold(product.name));
}
function validSupply(product: Product): boolean {
  if (product.product_type_key !== "compatible") return false;
  const name = fold(product.name);
  const warranty = fold(product.warranty || product.zaruka);
  if (/dozivot|neobmedzen/.test(warranty)) return false;
  const months = warranty.match(/\b(\d+)\s*(?:mes|mesiac)/);
  const years = warranty.match(/\b(\d+)\s*(?:rok|roky|let)/);
  if ((months && Number(months[1]) > policy.warrantyMonths) || (years && Number(years[1]) * 12 > policy.warrantyMonths)) return false;
  // An explicitly verified set may omit the material in its title (e.g. HP CMYK).
  // Its constituent cartridges prove the material; standalone items still need it.
  if ((!maximIsBundle(product) && !/\b(?:toner|atrament|cartridge|napln|ink)\b|\b(?:atramentov|tonerov)\w+\b/.test(name)) || EXCLUDED.test(name)) return false;
  return Array.isArray(product.compatible_printers) && product.compatible_printers.some((model: unknown) => typeof model === "string" && model.trim().length > 3);
}
function individualEligible(product: Product): boolean {
  return !maximIsBundle(product) && validSupply(product) && chipEvidence(product).value === "S čipom";
}
export function maximGuaranteeEligible(product: Product): boolean {
  return maximIsBundle(product)
    ? validSupply(product) && product.maxim_bundle_verified === true && ["","S čipom"].includes(chipEvidence(product).value)
    : individualEligible(product);
}

// Capture only explicit Woo component identities from the merchant's own
// bundle metadata. Do not equate a name, OEM family or a CMYK badge with proof.
// Three legacy Epson store packs predate the component-ID metadata. Their
// exact Woo ID/SKU, manufacturer's pack code, constituent IDs/SKUs/codes and
// complete matching model sets were verified against the catalogue on 2027-01-01.
// Any future explicit metadata overrides this fallback, even if malformed.
const LEGACY_EPSON: Record<string,{sku:string;code:string;members:[string,string,string][]}> = {
  "36564": {sku:"400",code:"T0715",members:[["36565","401","T0711"],["36562","402","T0712"],["36563","403","T0713"],["36566","404","T0714"]]},
  "36582": {sku:"525",code:"T1285",members:[["36560","513","T1281"],["36561","514","T1282"],["36572","515","T1283"],["36573","516","T1284"]]},
  "36583": {sku:"526",code:"T1295",members:[["36574","517","T1291"],["36575","518","T1292"],["36576","519","T1293"],["36577","520","T1294"]]},
};
const hasCode = (name: unknown, code:string) => String(name??"").toUpperCase().split(/[^A-Z0-9]+/).includes(code);
export type MaximBundleInput = { ids: string[]; count: number | null; legacy?: boolean };
export function maximBundleInput(raw: Product): MaximBundleInput | undefined {
  const entries = Array.isArray(raw.meta_data) ? raw.meta_data : [];
  // Woo import creates empty metadata keys on individual cartridges as well.
  const present = (value: unknown) => Array.isArray(value) ? value.length > 0 : typeof value === "string" ? value.trim().length > 0 : value !== null && value !== undefined && value !== false;
  const bundleEntries = entries.filter((m: Product) => ["tm_bundle_components","tm_bundle_component_ids"].includes(m?.key) && present(m.value));
  const values = bundleEntries.filter((m: Product) => m?.key === "tm_bundle_component_ids").map((m: Product) => m.value);
  const declared = new Set<number>();
  const name = fold(raw.name);
  for (const m of name.matchAll(/\b(\d+)\s*ks\b/g)) declared.add(Number(m[1]));
  const skuCount = String(raw.sku||"").match(/-(\d+)PK$/i);
  if (skuCount) declared.add(Number(skuCount[1]));
  for (const a of Array.isArray(raw.attributes) ? raw.attributes : []) {
    if (!/^(?:pocet kusov v baleni|pocet kusov|pack quantity)$/.test(fold(a?.name))) continue;
    for (const n of Array.isArray(a.options) ? a.options : []) if (/^\d+(?:\s*ks)?$/i.test(String(n).trim())) declared.add(parseInt(n,10));
  }
  const candidate = maximIsBundle(raw) || [...declared].some(n=>n>1) || bundleEntries.length > 0;
  if (!candidate) return undefined;
  // Existing store sets have CSV IDs. Also support an explicit array of IDs.
  // Never pick arbitrary numbers out of unstructured text or ambiguous metadata.
  const list = values.length===1 ? (Array.isArray(values[0]) ? values[0] : typeof values[0]==="string" ? values[0].split(",") : []) : [];
  const legacy = LEGACY_EPSON[String(raw.id)];
  const useLegacy = values.length===0 && !bundleEntries.some((m: Product)=>m?.key==="tm_bundle_components") &&
    legacy && String(raw.sku)===legacy.sku && hasCode(raw.name,legacy.code) && /\bepson\b/.test(name);
  const ids = useLegacy ? legacy.members.map(m=>m[0]) : list.map((id: unknown) => String(id).trim());
  const count = declared.size===1 ? [...declared][0] : declared.size>1 ? -1 : null;
  if (ids.length<2 || ids.length>64 || ids.some(id=>!/^\d+$/.test(id)||Number(id)<1||!Number.isSafeInteger(Number(id))) ||
      new Set(ids).size!==ids.length || (count!==null && count!==ids.length)) return {ids:[],count};
  return {ids,count,...(useLegacy ? {legacy:true} : {})};
}
const modelKey = (name: unknown) => fold(name).replace(/[^a-z0-9]/g, "");

// Called once on the same complete published catalogue generation, after model
// enrichment and before cache/feed publication. Only the derived boolean is
// retained on the public-facing product; transient IDs are not exported.
export function verifyMaximBundles(products: Product[], inputs: ReadonlyMap<string, MaximBundleInput>): void {
  const byId = new Map(products.map(p=>[String(p.id),p]));
  // Identify every candidate first: metadata-only packs cannot qualify as
  // constituents just because their row appears later in the catalogue.
  for (const p of products) {
    delete p.maxim_bundle_candidate;
    if (inputs.has(String(p.id)) || maximIsBundle(p)) p.maxim_bundle_candidate=true;
    delete p.maxim_bundle_verified;
  }
  for (const p of products) {
    const input=inputs.get(String(p.id));
    if (!input && !maximIsBundle(p)) continue;
    if (!input || input.ids.length<2 || input.ids.length>64 || new Set(input.ids).size!==input.ids.length || (input.count!==null && input.count!==input.ids.length) || !validSupply(p)) continue;
    const ownChip=chipEvidence(p).value;
    // Explicit contradictory pack evidence can never be overridden.
    if (ownChip && ownChip!=="S čipom") continue;
    if (!ownChip && /bez[ -]?cip|no[ -]?chip|oem[ -]?cip|originaln\w+\s+cip/.test(fold([p.name,p.catalog_chip,p.description].join(" ")))) continue;
    const members=input.ids.map(id=>byId.get(id));
    if (input.legacy) {
      const legacy=LEGACY_EPSON[String(p.id)];
      if (!legacy || String(p.sku)!==legacy.sku || !hasCode(p.name,legacy.code) ||
        legacy.members.some(([id,sku,code],i)=>input.ids[i]!==id || String(members[i]?.sku)!==sku || !hasCode(members[i]?.name,code))) continue;
    }
    const packModels=p.compatible_printers.map(modelKey).filter(Boolean);
    if (!packModels.length || !members.every(member => member && member!==p && individualEligible(member) &&
      packModels.every((model: string)=>member.compatible_printers.some((value: unknown)=>modelKey(value)===model)))) continue;
    p.maxim_bundle_verified=true;
  }
}
export function maximGuaranteeVersion(product: Product, active = MAXIM_GUARANTEE_ACTIVE): string | undefined {
  return active && maximGuaranteeEligible(product) ? policy.version : undefined;
}

// Public catalogue overlay only. Raw supplier and Woo warranty data are NOT
// mutated. Consumers get a single clear merchant warranty value on eligible
// products and independently retain the supplied warranty when not eligible.
export function publicMaximGuarantee<T extends Product>(product: T, active = MAXIM_GUARANTEE_ACTIVE): T & { warranty?: string; zaruka?: string; maxim_guarantee_version?: string } {
  const version = maximGuaranteeVersion(product, active);
  if (!version) return product;
  const copy: Product = { ...product, warranty: MAXIM_WARRANTY, zaruka: MAXIM_WARRANTY, maxim_guarantee_version: version };
  if (maximIsBundle(product) && !chipEvidence(product).value) copy.catalog_chip_evidence={value:"S čipom",limitation:""};
  for (const field of ["description", "description_html", "short_description_html", "seo_description"]) {
    if (typeof copy[field] === "string") copy[field] = maximWarrantyCopy(copy[field]);
  }
  for (const field of ["attributes", "attributes_all"]) {
    if (Array.isArray(copy[field])) copy[field] = copy[field].map((a: Product) =>
      /^(?:pa[-_])?(?:zaruka|warranty)$/.test(fold(a?.name || a?.slug))
        ? {...a, value:MAXIM_WARRANTY, values:[MAXIM_WARRANTY], options:[MAXIM_WARRANTY]} : a);
  }
  return copy as T & { warranty?: string; zaruka?: string; maxim_guarantee_version?: string };
}
