import { hpPlusMessage, hpPlusModels } from "./hp-plus.ts";
const fold = (value: unknown) => String(value ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// Keep the existing variant classification for search and alternative ordering.
// It is not evidence that a cartridge contains a chip.
export function chipVariant(product: Record<string, any>) {
  const key = String(product?.product_type_key || "");
  if (key !== "compatible" && key !== "renovated") return null;
  const text = fold(`${product?.name || ""} ${product?.slug || ""} ${product?.description || ""}`);
  if (/bez[ -]?cip|no[ -]?chip(?!\s+required)/.test(text)) return { key: "no-chip", label: "BEZ ČIPU", note: "Vyžaduje pôvodný čip" };
  if (/hatona/.test(text)) return { key: "hatona", label: "HATONA", note: "Renovovaný variant Hatona" };
  if (/oem[ -]?cip/.test(text)) return { key: "oem-chip", label: "S OEM ČIPOM", note: "Originálny čip" };
  return { key: "ready-chip", label: "S ČIPOM", note: "Pripravený na použitie" };
}

type ChipEvidence = { value: string; limitation: string };
const empty = (): ChipEvidence => ({ value: "", limitation: "" });

function cartridge(product: Record<string, any>) {
  const name = fold(product.name);
  return ["compatible", "renovated", "original"].includes(product.product_type_key)
    && (/toner|atrament|cartridge|napln|\bink\b/.test(name) || /\b(?:sada|set)\b/.test(name) && /\bCMYK\b/i.test(name))
    && !/valec|valcov|optick|drum|odpadov|fuser|prenosov|zapekac|paska|ecotank|\bgi[- ]?\d|bottle|universal ink|flasa|doplnaci atrament/.test(name);
}

// Use the named cartridge, a public catalogue attribute, or an explicit
// product declaration. A comparison, SKU suffix or a general FAQ is insufficient.
// Preserve only these short facts in the compact cache, never the full HTML.
export function deriveChipEvidence(product: Record<string, any>): ChipEvidence {
  if (!cartridge(product)) return empty();
  const attributes = Array.isArray(product.attributes_all) && product.attributes_all.length ? product.attributes_all : product.attributes;
  const chipAttribute = Array.isArray(attributes) && attributes.find(a => a && a.visible !== false && /^(?:pa[-_])?(?:cip|chip)$/.test(fold(a.name || a.slug)));
  const declaredAttribute = product.catalog_chip || (chipAttribute && (chipAttribute.value || chipAttribute.values?.join(', ') || chipAttribute.options?.join(', ')));
  const sources = [product.name, declaredAttribute, product.description, product.short_description_html, product.description_html]
    .map(v => fold(v).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, " ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, " ")
      .replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim());
  const [name, attribute, ...copy] = sources;
  const declared = [name, attribute];
  // Long descriptions often discuss other variants. Accept a chip declaration
  // only at a labelled field or a direct positive/negative product statement.
  for (const text of copy) {
    if (/^(?:s\s+(?:(?:novym|oem|originalnym|povodnym)\s+)?cipom|bez\s+cipu)[.!]?$/.test(text)) declared.push(text);
    for (const match of text.matchAll(/\b(?:vyhotovenie|cip|typ cipu)\s*:\s*((?:s\s+(?:(?:novym|oem|originalnym|povodnym)\s+)?cipom|bez\s+cipu|ano|nie|oem\s+cip|originalny\s+cip))\b/g)) {
      declared.push(match[1] === "ano" ? "s cipom" : match[1] === "nie" ? "bez cipu" : match[1]);
    }
    // A standalone factual sentence (as in the Woo toner pack template).
    for (const match of text.matchAll(/(?:^|[.!?]\s+)((?:s\s+(?:(?:novym|oem|originalnym|povodnym)\s+)?cipom|bez\s+cipu))(?=[.!]\s|[.!]?$)/g)) declared.push(match[1]);
    // A direct declaration in the short description is also useful.
    if (text === copy[0] && /^.{0,220}\b(?:toner|napln|kazeta|sada)\s+(?:je\s+)?(?:dodavan[ay]|vybaven[ay])?\s*(?:s\s+(?:(?:novym|oem|originalnym|povodnym)\s+)?cipom|bez cipu)\b/.test(text)) {
      declared.push(text.match(/\b(?:s\s+(?:(?:novym|oem|originalnym|povodnym)\s+)?cipom|bez cipu)\b/)![0]);
    }
  }
  if (/^(?:ano|sucast kazety|sucast balenia)$/.test(attribute)) declared.push("s cipom");
  if (/^nie$/.test(attribute)) declared.push("bez cipu");
  const no = declared.some(t => /\b(?:bez[ -]cipu|no[ -]chip(?!\s+required)|neobsahuje cip)\b/.test(t));
  const oem = declared.some(t => /\b(?:s\s+(?:oem|originalnym|povodnym)\s+cipom|(?:oem|originalny)\s+cip)\b/.test(t));
  const yes = oem || declared.some(t => /\b(?:s[ -](?:novym[ -])?(?:cipom|chipom)|with[ -]chip|obsahuje (?:novy )?cip)\b/.test(t));
  // Contradictory declarations are withheld for verification.
  if (no && yes) return empty();
  const value = no ? "Bez čipu" : oem ? "S OEM čipom" : yes ? "S čipom" : "";
  const limitation = value && [name, attribute, copy[0]].some(t => /\b(?:nezobrazuje|neukazuje)\s+(?:stav|hladinu|uroven)(?:\s+(?:zvysneho|zostavajuceho))?\s+(?:tonera|atramentu|naplne)\b/.test(t))
    ? "Nezobrazuje hladinu náplne" : "";
  return { value, limitation };
}

export function chipEvidence(product: Record<string, any>): ChipEvidence {
  if (!cartridge(product)) return empty();
  // Facts computed from the full Woo product are retained in the same catalogue
  // generation consumed by feeds and storefront. Legacy detail entries may
  // still provide positive evidence until the next successful catalogue sync.
  if (product.catalog_chip_evidence && typeof product.catalog_chip_evidence.value === "string")
    return product.catalog_chip_evidence;
  return deriveChipEvidence(product);
}

export function displayChip(product: Record<string, any>) {
  if (Object.hasOwn(product, "display_chip")) return product.display_chip as ReturnType<typeof chipVariant>;
  if (!["compatible","renovated"].includes(product.product_type_key)) return null;
  const { value, limitation } = chipEvidence(product);
  if (value === "Bez čipu") return { key: "no-chip", label: "BEZ ČIPU", note: "Čip nie je súčasťou" };
  if (value === "S OEM čipom") return { key: "oem-chip", label: "S OEM ČIPOM", note: limitation || "Originálny čip" };
  if (value === "S čipom") return { key: "ready-chip", label: "S ČIPOM", note: limitation || "Čip je súčasťou" };
  // Hatona is a brand, not a chip claim.
  if (cartridge(product) && /hatona/.test(fold(product.name))) return { key: "hatona", label: "HATONA", note: "Renovovaný variant Hatona" };
  return null;
}

export function hpPlusRestriction(product: Record<string, any>) {
  return cartridge(product) ? hpPlusMessage(hpPlusModels(product)) : "";
}

// The merchant confirms its supplier guarantees the current chip version.
// Apply the guarantee only where the catalogue positively identifies a chip
// in a compatible cartridge, never from the generic search variant fallback.
export function supplierCurrentChipGuarantee(product: Record<string, any>): string {
  if (product.product_type_key !== "compatible") return "";
  const { value } = chipEvidence(product);
  return value === "S čipom" ? "Dodávateľ garantuje aktuálnu verziu čipu" : "";
}
