import { chipEvidence } from "./product-chip.ts";
import { MAXIM_GUARANTEE_V1 as policy, MAXIM_WARRANTY, maximWarrantyCopy } from "./maxim-guarantee-copy.ts";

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

// Both compact and full Woo records must meet positive evidence; never infer a
// chip from the fallback search badge, a price, or the user's cart. Initial
// rollout is intentionally conservative: individually identified new cartridges,
// verified included chip, exact model; packs require a separate constituent audit.
export function maximGuaranteeEligible(product: Product): boolean {
  if (product.product_type_key !== "compatible") return false;
  const name = fold(product.name);
  // Never shorten an explicitly more generous existing commercial warranty.
  const warranty = fold(product.warranty || product.zaruka);
  if (/dozivot|neobmedzen/.test(warranty)) return false;
  const months = warranty.match(/\b(\d+)\s*(?:mes|mesiac)/);
  const years = warranty.match(/\b(\d+)\s*(?:rok|roky|let)/);
  if ((months && Number(months[1]) > policy.warrantyMonths) || (years && Number(years[1]) * 12 > policy.warrantyMonths)) return false;
  if (!/\b(?:toner|atrament|cartridge|napln|ink)\b|\batramentov\w+\b/.test(name)) {
    if (!/\btonerov\w+\b/.test(name)) return false;
  }
  if (/\b(?:sada|sady|suprava|set|balenie|multi[ -]?pack|duopack|dual pack|twin(?:pack)?|pack|cmyk|(?:[2-9]|[1-9]\d+)\s*(?:ks|x))\b/.test(name)
    || /valec|valcov|optick|drum|odpadov|fuser|prenosov|zapekac|paska|flasa|doplnaci|ecotank|bez[ -]?cip|no[ -]?chip|oem[ -]?cip/.test(name)) return false;
  const models = Array.isArray(product.compatible_printers) ? product.compatible_printers : [];
  return models.some((model: unknown) => typeof model === "string" && model.trim().length > 3)
    && chipEvidence(product).value === "S čipom";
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
