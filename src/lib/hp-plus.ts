// EEA supplies, not US codes. HP printer/cartridge matrix ish_2405837-1980674-16,
// model suffixes ish_9790211-9790260-16, requirements ish_5098782-5098911-16.
// The excluded LaserJets are intentionally absent from third-party compatibility lists.
// Never add an excluded model to the list of compatible printers.
type Product = Record<string, any>;
const laser = [
  { code: /\bW1350[AX]\b/i, models: ["M209dwe", "M234dwe", "M234sdne", "M234sdwe"] },
  { code: /\bW1390[AX]\b/i, models: ["3002dne", "3002dwe", "3102fdne", "3102fdwe"] },
  { code: /\bW1420(?:A|XL)\b/i, models: ["M110we", "M140we"] },
  { code: /\bW1490[AX]\b/i, models: ["4002ne", "4002dne", "4002dwe", "4102dwe", "4102fdne", "4102fdwe"] },
];

// HP+ is optional on eligible inkjets. Match the printer line AND a listed
// model, never a cartridge suffix (924E), "ePrinter" or a legacy model like 5540e.
const inkModel = /^(?:HP\s+)?(?:DeskJet(?: Plus)? (?:27|28|41|42)\d{2}|ENVY (?:60|61|64|65)\d{2}|ENVY Inspire (?:72|79)\d{2}|OfficeJet(?: Pro)? (?:801|802|812|813|901|902|911|912|913|972|973)\d)e$/i;
const label = (name: string) => name.trim().replace(/\s+/g, " ");
const suffix = (name: string) => label(name).split(" ").pop()!.toLowerCase();
const modelQuery = (text: string) => label(text).replace(/^(?:HP )?(?:LaserJet (?:Pro )?(?:MFP )?|(?:OfficeJet|DeskJet|ENVY) (?:(?:Pro|Plus|Inspire) )?)?/i, "").replace(/[ -]/g, "").toLowerCase();

export function hpPlusModels(product: Product) {
  if (!/^HP\b/i.test(product.name) || !["compatible", "renovated"].includes(product.product_type_key)) return [];
  const names: string[] = (Array.isArray(product.compatible_printers) && product.compatible_printers.length
    ? product.compatible_printers : Array.isArray(product.printers) ? product.printers : []).filter((x: unknown) => typeof x === "string");
  const series = laser.find(item => item.code.test(product.name));
  if (series) {
    // Limit mixed families to verified counterparts in the catalogue. A listed
    // M207dw alone is not evidence that an M207dwe exists.
    const codes = new Set(names.filter(n => /LaserJet/i.test(n)).map(suffix));
    return series.models.filter(m => codes.has(m.toLowerCase()) || codes.has(m.slice(0, -1).toLowerCase()));
  }
  if (!/atrament|\bink\b|\bsada\b/i.test(product.name)) return [];
  return [...new Set(names.filter(n => inkModel.test(label(n))).map(suffix))];
}

export function hpPlusMessage(models: string[]) {
  if (!models.length) return "";
  const list = (models.length <= 6 ? models : models.slice(0, 3)).join(", ");
  return "Pri aktívnej službe HP+ použite originálnu náplň HP. " +
    (models.length > 6 ? "Týka sa napr. modelov " : "Platí pre ") + list + ".";
}

// Only suppress the family warning for an unambiguous listed standard printer.
// An exact excluded variant must not be suggested as its non-e counterpart.
export function hpPlusSelection(models: string[], names: string[], query: string) {
  const key = modelQuery(query);
  if (!key || !models.length) return "";
  const affected = models.find(m => m.toLowerCase() === key);
  if (affected) return affected;
  return !key.endsWith("e") && names.some(n => modelQuery(n) === key) ? "standard" : "";
}

export function legacy220(product: Product) {
  return /^HP (?:W220[0-3]|220)[AX]\b/i.test(product.name);
}

// Strip only the old supplier's fixed template. Keep the SKU, URL, technical
// limitations, firmware notices and arbitrary product descriptions intact.
export function hpDetailCopy(product: Product) {
  if (!/^HP\b/i.test(product.name) || !["compatible", "renovated"].includes(product.product_type_key)
      || (!legacy220(product) && !hpPlusModels(product).length)) return product;
  const copy = { ...product };
  for (const field of ["name", "description", "seo_description", "short_description_html", "description_html"]) {
    if (typeof copy[field] !== "string" || !copy[field].includes("HP+")) continue;
    copy[field] = copy[field]
      .replace(/<p><strong>Upozornenie HP\+:<\/strong> Produkt nie je určený pre tlačiarne aktivované v programe HP\+\.<\/p>/gi, "")
      .replace(/<li>Vyhotovenie: nefunguje v HP\+<\/li>|<p><strong>Vyhotovenie:<\/strong> nefunguje v HP\+\.<\/p>/gi, "")
      .replace(/,? nefunguje v HP\+(?=\s*\(\d+ ks\)|[.<]|$)/gi, "");
  }
  return copy;
}
