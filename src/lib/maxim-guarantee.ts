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
// HP's parenthesized commercial X designation is an OEM alias, not a
// quantity. Match only known full-code/alias pairs in the catalogue. An
// additional "2x", "4 ks", pack SKU or Woo component declaration still wins.
const HP_X_ALIAS: Readonly<Record<string, string>> = {
  ce255x:"55x", ce390x:"90x", ce400x:"507x", cf214x:"14x", cf226x:"26x",
  cf230x:"30x", cf237x:"37x", cf244x:"44x", cf256x:"56x", cf259x:"59x",
  cf279x:"79x", cf281x:"81x", cf283x:"83x", cf287x:"87x", cf289x:"89x",
  cf294x:"94x", cf325x:"25x", q2612x:"12x", q7551x:"51x",
  cf360x:"508x", cf361x:"508x", cf362x:"508x", cf363x:"508x",
  cf410x:"410x", cf411x:"410x", cf412x:"410x", cf413x:"410x",
  cf540x:"203x", cf541x:"203x", cf542x:"203x", cf543x:"203x",
  w1106x:"106x", w1331x:"331x", w1335x:"335x", w1350x:"135x", w1390x:"139x",
  w1470x:"147x", w1490x:"149x", w1530x:"153x",
  w2030x:"415x", w2031x:"415x", w2032x:"415x", w2033x:"415x",
  w2120x:"212x", w2121x:"212x", w2122x:"212x", w2123x:"212x",
  w2130x:"213x", w2131x:"213x", w2132x:"213x", w2133x:"213x",
  w2190x:"219x", w2191x:"219x", w2192x:"219x", w2193x:"219x",
  w2200x:"220x", w2201x:"220x", w2202x:"220x", w2203x:"220x",
  w2210x:"207x", w2211x:"207x", w2212x:"207x", w2213x:"207x",
};
function bundleTitle(name: string): string {
  return name
    .replace(/\bhp\s+([a-z]{1,2}\d{3,4}x)\s*\(\s*(?:(?:no|c)\.?\s*)?(\d{2,3}x)\s*\)/g,
      (match, code: string, alias: string) => HP_X_ALIAS[code] === alias ? "hp " + code : match)
    // Pantum's TL-410X and TL-425X are single-cartridge model codes.
    .replace(/\bpantum\s+tl[- ](410|425)x\b/g, "pantum tl$1x");
}
// A missing chip declaration is NOT evidence that a cartridge is complete.
// Exact model families are limited to independently documented mechanical /
// tank designs. No manufacturer-wide exception, substring match, or fake chip.
const MISSING_CHIP = /bez[ -]?(?:cipu|chipu)|no[ -]?chip(?!\s+required)|without[ -]?chip|oem[ -]?cip|originaln\w+\s+cip/;
const CHIP_TRANSFER = /\b(?:prenies|preniest|preloz|presun|premiestn|pouzit|vyzaduje|potrebuj)\w*(?:\s+\w+){0,5}\s+(?:povodn\w+\s+|originaln\w+\s+)?cip\b|cip\s+(?:nie je sucastou|sa musi)/;
const CARTRIDGE = /\b(?:toner|atrament|cartridge|napln|ink)\b|\b(?:atramentov|tonerov)\w+\b/;
const PASSIVE_PART = /valec|valcov|optick|drum|odpadov|fuser|prenosov|zapekac|paska|flas|doplnaci|ecotank/;
// Known older Brother mechanical/reset-gear toner families. TN-24xx, TN-25xx,
// TN-62x/other unknown families are not blanket exempted.
const BROTHER_TONER = /^brother\s+tn[- ]?(?:1030|1050|1090|2000|2010|2110|2120|2210|2220|2310|2320|3130|3170|3230|3280|3330|3380|3390|3430|3480|3512|3520|210|230|241|245|320|325|326|328|421|423|426|427|910)(?:bk|[kcmy])?\b/;
const BROTHER_DRUM = /^brother\s+dr[- ]?(?:1030|1050|1090|2000|2100|2200|2300|2400|2401|241cl|243cl|248(?:cl)?|2590|3000|3100|3200|3300|3350|3400)\b/;
const BROTHER_INK = /^brother\s+lc[- ]?(?:525|529|970|980|985|1000|1100|1240|1280)(?:xl)?(?:bk|[kcmy])?\b/;
const BOTTLE = /^(?:brother\s+bt[- ]?(?:5000[ cmy]?|6000bk|d60bk)|epson\s+(?:101|102|103|104|t664[1-4])|hp\s+(?:m0h5[4-7]ae|gt5[12])|canon\s+gi[- ]?(?:41|490|51|590)(?:pgbk|bk|[kcmy])?)\b/;
export type MaximReadyEvidence = "chip" | "chip_not_required" | "verified_mixed_set";
export function maximIsBundle(product: Product): boolean {
  if (product.maxim_bundle_candidate === true || /^SET-/i.test(String(product.sku || ""))) return true;
  const name=fold(product.name);
  if (!PACK.test(name)) return false;
  return !/\b(?:hp|pantum)\b/.test(name) || PACK.test(bundleTitle(name));
}
function validSupply(product: Product): boolean {
  if (product.product_type_key !== "compatible") return false;
  const name = fold(product.name);
  const warranty = fold(product.warranty || product.zaruka);
  if (/dozivot|neobmedzen/.test(warranty)) return false;
  const months = warranty.match(/\b(\d+)\s*(?:mes|mesiac)/);
  const years = warranty.match(/\b(\d+)\s*(?:rok|roky|let)/);
  if ((months && Number(months[1]) > policy.warrantyMonths) || (years && Number(years[1]) * 12 > policy.warrantyMonths)) return false;
  if (MISSING_CHIP.test(name) || /sluzba renovacia|prazdn\w+\s+kazet|samotn\w+\s+cip|reseter|resetovacie koliesko|nahradny cip/.test(name)) return false;
  return Array.isArray(product.compatible_printers) && product.compatible_printers.some((model: unknown) => typeof model === "string" && model.trim().length > 3);
}
function blockedChip(product: Product): boolean {
  const name = fold(product.name);
  const sku = fold(product.sku);
  const chip = chipEvidence(product).value;
  const declared = fold(product.catalog_chip);
  // A positive declaration cannot override a missing required chip or transfer
  // instruction. Avoid scanning general marketing or comparisons for bare "bez čipu".
  const transferCopy = fold(product.description).split(/[.!?;\n]/).some(s => !/^(?:oproti|na rozdiel|variant|alternativ)/.test(s.trim()) && CHIP_TRANSFER.test(s));
  return chip === "Bez čipu" || chip === "S OEM čipom" || MISSING_CHIP.test(name) ||
    /(?:^|[-_])(?:bez[-_]?cipu?|no[-_]?chip|oem[-_]?cip)(?:$|[-_])/.test(sku) ||
    MISSING_CHIP.test(declared) || /^(?:nie|no)$/.test(declared.trim()) || transferCopy;
}
function individualReadyEvidence(product: Product): MaximReadyEvidence | undefined {
  if (maximIsBundle(product) || !validSupply(product) || blockedChip(product)) return;
  const name = fold(product.name);
  const evidence = chipEvidence(product);
  if (evidence.value === "S čipom" && CARTRIDGE.test(name) && !PASSIVE_PART.test(name)) return "chip";
  // A supplier's explicit structured declaration can cover newly imported
  // models. A missing value, a generic chipless label or inferred brand cannot.
  const explicit = /^(?:cip nie je potrebny|nevyzaduje cip|nepotrebuje cip|chip not required|no chip required|bez potreby cipu)$/;
  const notRequired = explicit.test(fold(product.catalog_chip).trim());
  // Reject ambiguous aliases mixing different Brother models; a prefix match
  // on one mechanical family is not evidence for the entire listing.
  const brotherCodes = [...name.matchAll(/\b(?:tn|dr|lc)[- ]?\d+[a-z0-9]*\b/g)].map(m=>m[0].replace(/[- ]/g,""));
  const singleBrotherCode = new Set(brotherCodes).size <= 1;
  const known = singleBrotherCode && ((BROTHER_TONER.test(name) && /\btoner\b/.test(name) && !PASSIVE_PART.test(name)) ||
    (BROTHER_DRUM.test(name) && /valec|drum/.test(name)) ||
    (BROTHER_INK.test(name) && /atrament/.test(name)) || (BOTTLE.test(name) && /atrament/.test(name)));
  if ((notRequired || known) && (CARTRIDGE.test(name) || PASSIVE_PART.test(name))) return "chip_not_required";
}
export function maximReadyEvidence(product: Product): MaximReadyEvidence | undefined {
  if (!maximIsBundle(product)) return individualReadyEvidence(product);
  if (!validSupply(product) || blockedChip(product) || product.maxim_bundle_verified !== true || /zapekac|fuser|odpadov|prenosov/.test(fold(product.name))) return;
  // V2's verified boolean proved every constituent had its own chip. V3
  // additionally records passive and mixed sets without claiming a chip.
  const state = product.maxim_bundle_readiness || "chip";
  return ["chip","chip_not_required","verified_mixed_set"].includes(state) ? state : undefined;
}
function individualEligible(product: Product): boolean { return Boolean(individualReadyEvidence(product)); }
export function maximGuaranteeEligible(product: Product): boolean { return Boolean(maximReadyEvidence(product)); }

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
    delete p.maxim_bundle_readiness;
  }
  for (const p of products) {
    const input=inputs.get(String(p.id));
    if (!input && !maximIsBundle(p)) continue;
    if (!input || input.ids.length<2 || input.ids.length>64 || new Set(input.ids).size!==input.ids.length || (input.count!==null && input.count!==input.ids.length) || !validSupply(p)) continue;
    // Explicit contradictory pack evidence can never be overridden.
    if (blockedChip(p)) continue;
    const members=input.ids.map(id=>byId.get(id));
    if (input.legacy) {
      const legacy=LEGACY_EPSON[String(p.id)];
      if (!legacy || String(p.sku)!==legacy.sku || !hasCode(p.name,legacy.code) ||
        legacy.members.some(([id,sku,code],i)=>input.ids[i]!==id || String(members[i]?.sku)!==sku || !hasCode(members[i]?.name,code))) continue;
    }
    const packModels=p.compatible_printers.map(modelKey).filter(Boolean);
    if (!packModels.length || !members.every(member => member && member!==p && individualEligible(member) &&
      packModels.every((model: string)=>member.compatible_printers.some((value: unknown)=>modelKey(value)===model)))) continue;
    // A verified set can include chip-based and passive consumables.
    // Avoid reinterpreting a fuser/accessory title merely from toner components.
    const states=members.map(member=>individualReadyEvidence(member!));
    const state=states.every(s=>s==="chip") ? "chip" : states.every(s=>s==="chip_not_required") ? "chip_not_required" : "verified_mixed_set";
    if (/zapekac|fuser|odpadov|prenosov/.test(fold(p.name))) continue;
    p.maxim_bundle_verified=true;
    p.maxim_bundle_readiness=state;
  }
}
export function maximGuaranteeVersion(product: Product, active = MAXIM_GUARANTEE_ACTIVE): string | undefined {
  return active && maximGuaranteeEligible(product) ? policy.version : undefined;
}

// Public catalogue overlay only. Raw supplier and Woo warranty data are NOT
// mutated. Consumers get a single clear merchant warranty value on eligible
// products and independently retain the supplied warranty when not eligible.
export function publicMaximGuarantee<T extends Product>(product: T, active = MAXIM_GUARANTEE_ACTIVE): T & { warranty?: string; zaruka?: string; maxim_guarantee_version?: string } {
  const evidence = active ? maximReadyEvidence(product) : undefined;
  if (!evidence) return product;
  const version = policy.version;
  const copy: Product = { ...product, warranty: MAXIM_WARRANTY, zaruka: MAXIM_WARRANTY, maxim_guarantee_version: version, maxim_ready_evidence: evidence };
  if (maximIsBundle(product) && evidence === "chip" && !chipEvidence(product).value) copy.catalog_chip_evidence={value:"S čipom",limitation:""};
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
