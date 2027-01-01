export function normalizePrinter(value: unknown) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/^(toner|kazeta|náplň|napln|produkt)\s+(je\s+)?(kompatibiln[ýáéy]|vhodn[ýáéy])\s+(s|pre)\s+(tlačiarňami|tlaciarnami|tlačiarne|tlaciarne)?\s*/i, "")
    .replace(/^(kompatibiln[éey]|kompatibilne|vhodn[éey]|vhodne|pre|modely|tlačiarne|tlaciarne|printers?|models?)\s*:?-?\s*/i, "")
    .replace(/\s*(a\s+ďalšie|a\s+dalsie|a\s+iné|a\s+ine|and\s+other).*$/i, "")
    .replace(/[.。]+$/g, "")
    .trim();
}

function isRealPrinterModel(text: string) {
  if (text.length < 4 || text.length > 90) return false;
  if (!/\d/.test(text)) return false;
  if (/\b(toner|kazeta|náplň|napln|produkt|strán|stran|pages|záruka|zaruka|skladom|kompatibiln[ýáéy])\b/i.test(text)) return false;
  return /\b(HP|Brother|Canon|Epson|Xerox|Samsung|Lexmark|Dell|Kyocera|OKI|Ricoh|Konica|Minolta|Utax|Panasonic|Toshiba|LaserJet|OfficeJet|DeskJet|PIXMA|i-SENSYS|DCP|MFC|HL|WorkForce|EcoTank|Expression)\b/i.test(text) ||
    /\b[A-Z]{1,5}[- ]?[A-Z]?\d{2,5}[A-Z0-9-]*\b/.test(text);
}

// Count only assigned printer names. Short page slugs and verified family
// aliases are useful for navigation but do not represent additional models.
export function productPrinterNames(product: Record<string, unknown>) {
  const candidates = [
    product.compatible_printers,
    product.printers,
    product.compatibility,
    product.compatible_models,
    product.printer_models,
    product.models,
  ];

  const values: unknown[] = [];

  for (const item of candidates) {
    if (Array.isArray(item) && item.length) {
      item.forEach((x) => values.push(typeof x === "string" ? x : x?.name || x?.title || x?.model));
    }
    if (typeof item === "string" && item.trim()) {
      item.split(/[,;\n]/).forEach((x) => values.push(x));
    }
  }

  const seen = new Set<string>();
  return values
    .map(normalizePrinter)
    .filter(isRealPrinterModel)
    .filter((value) => {
      const key = value.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function drumNotice(product: Record<string, any>) {
  const name = String(product.name || "");
  return /(?:optick[ýéých]*\s+val(?:ec|ce|cov)|fotovalec|\bdrum\b)/i.test(name)
    && !/toner(?:om|ov|y|\b)/i.test(name) ? "Optický valec · Neobsahuje toner" : "";
}

export function productCountLabel(n: number) {
  const unit = n === 1 ? "produkt" : n > 1 && n < 5 ? "produkty" : "produktov";
  return n.toLocaleString("sk-SK") + " " + unit;
}

export function productRating(p: Record<string, any>) {
  const count = Number(p.rating_count);
  const average = Number(p.average_rating);
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    !(average >= 1 && average <= 5)
  )
    return null;
  const unit =
    count === 1 ? "hodnotenie" : count < 5 ? "hodnotenia" : "hodnotení";
  return {
    count,
    average,
    label:
      average.toFixed(1).replace(".", ",") + "/5 (" + count + " " + unit + ")",
  };
}

export function compactYield(raw: unknown) {
  const value = String(raw || "").trim();
  const parts = value.split(/\s*;\s*/);
  if (
    parts.length === 4 &&
    ["Čierna", "Azúrová", "Purpurová", "Žltá"].every((name, i) =>
      parts[i].startsWith(name + ":"),
    )
  ) {
    const numbers = parts.map((p) => p.split(":")[1].trim());
    if (numbers[1] === numbers[2] && numbers[2] === numbers[3])
      return "Čierna " + numbers[0] + "\nC, M, Y po " + numbers[1];
  }
  return value;
}

export function printerCountLabel(n: number) {
  if (!n) return "Pomoc s výberom";
  const unit = n === 1 ? "tlačiareň" : n < 5 ? "tlačiarne" : "tlačiarní";
  return `Vhodné pre ${n} ${unit}`;
}

export function knownSpec(value: unknown) {
  return !/^(?:neuveden.|n\/a|[-–—])?$/i.test(String(value ?? "").trim());
}

// Substitutes are for the storefront only. Never publish them as verified product photos.
export function storefrontImage(url: string, type: string, name: string) {
  if (url === "/images/tm-ink-placeholder-box.jpg") return "/images/ink-symbol.svg";
  if (url === "/images/tm-product-placeholder-box.jpg" && type === "renovated" && /toner/i.test(name) && !/valec|valcov|odpadov/i.test(name))
    return "https://www.coloriq.store/wp-content/uploads/2026/12/univerzal-renovovany-toner-motyl.jpg";
  return url;
}

export function illustration(url: string) {
  return /(?:ink-symbol\.svg|univerzal-renovovany-toner-motyl\.jpg|tm-product-placeholder-box\.jpg)$/.test(url);
}
