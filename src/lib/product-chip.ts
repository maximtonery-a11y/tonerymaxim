export function chipVariant(product: Record<string, any>) {
  const key = String(product?.product_type_key || "");
  if (key !== "compatible" && key !== "renovated") return null;
  const text = `${product?.name || ""} ${product?.slug || ""} ${product?.description || ""}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/bez[ -]?cip|no[ -]?chip/.test(text)) return { key: "no-chip", label: "BEZ ČIPU", note: "Vyžaduje pôvodný čip" };
  if (/hatona/.test(text)) return { key: "hatona", label: "HATONA", note: "Renovovaný variant Hatona" };
  if (/oem[ -]?cip/.test(text)) return { key: "oem-chip", label: "S OEM ČIPOM", note: "Originálny čip" };
  return { key: "ready-chip", label: "S ČIPOM", note: "Pripravený na použitie" };
}

// A missing chip declaration must not become a promise that a chip is included.
// Compute this on the server while the product description is still available.
export function displayChip(product: Record<string, any>) {
  if (Object.hasOwn(product, "display_chip")) return product.display_chip as ReturnType<typeof chipVariant>;
  const name = String(product.name || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/valec|valcov|optick|drum|odpadov|fuser|prenosov|zapekac|paska|ecotank|\bgi[- ]?\d|bottle|universal ink|flasa|doplnaci atrament/.test(name)) return null;
  const chip = chipVariant(product);
  if (!chip || chip.key !== "ready-chip") return chip;
  const text = [name,product.description].join(" ").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return /\b(?:s[ -](?:novym[ -])?(?:cipom|chipom)|with[ -]chip|obsahuje (?:novy )?cip|cip\s*:\s*ano)\b/.test(text) ? chip : null;
}
