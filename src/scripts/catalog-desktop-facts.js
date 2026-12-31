import { knownSpec, compactYield } from "../lib/product-presentation.ts";
import { pageCostFacts } from "../lib/catalog-row-facts.ts";

const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));

export function desktopPageYield(product) {
    for (const candidate of [product?.yield_pages, product?.page_yield, /\b(stran|strán|pages?)\b/i.test(String(product?.yield || "")) ? product.yield : undefined]) {
      const raw = String(candidate ?? "").trim();
      if (!raw || /\b(ml|cl|dl|l|liter|litre|g|kg)\b/i.test(raw)) continue;
      if (!/^\d[\d\s.,]*$/.test(raw) && !/\b(stran|strán|pages?)\b/i.test(raw)) continue;
      const packText = `${product?.name || ""} ${product?.color || product?.farba || ""} ${raw}`.replace(/HP\s*\+/gi, "HP");
      if (/CMYK|CMY|C\/M\/Y|multipack|troj[ -]?pack|VAL(?:BP)?|RBWBP|\+/i.test(packText)) continue;
      const multiplier = raw.match(/(\d[\d\s.,]*)\s*(?:x|×|\*)\s*(\d[\d\s.,]*)\s*(?:stran|strán|pages?)/i);
      if (multiplier) {
        const count = Number(multiplier[1].replace(/\s/g, "").replace(",", "."));
        const perItem = Number(multiplier[2].replace(/\s/g, "").replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", "."));
        const productName = String(product?.name || "");
        const confirmedSameCartridgePack = count === 2 && (/(?:dual\s*pack|duopack|twin|\b2\s*ks\b|\(2\s*ks\)|2\s*x\s*(?:origináln|kompatibiln|renovovan).*toner)/i.test(productName) || /\b(?:CB|CE|CF|Q|W)\d{3,4}(?:A?D|XD)\b/i.test(productName));
        if (confirmedSameCartridgePack && Number.isFinite(perItem) && perItem > 0) return count * perItem;
        continue;
      }
      const match = raw.replace(/\s/g, "").match(/(\d[\d.,]*)/);
      const parsed = match ? Number(match[1].replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", ".")) : 0;
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return 0;
  }

// The same HTML is used for model pages, initial search and filtered search.
export function desktopCatalogFactsHtml(product, swatch) {
  const color = product.color || "Neuvedené";
  // Prefer explicitly described capacity (including ml and mixed-colour sets).
  const capacity = [product.yield, product.capacity, product.kapacita, product.page_yield, product.yield_pages].find(knownSpec);
  const pages = desktopPageYield(product);
  const facts = pageCostFacts(product.price, pages);
  const colorValue = knownSpec(color) ? '<i style="--swatch:' + esc(swatch) + '"></i>' + esc(color) : "—";
  const displayCapacity = compactYield(capacity);
  // A verified bare page count is displayed with its actual unit, not an
  // ambiguous number. Keep other units and multi-colour capacities as supplied.
  const value = !knownSpec(capacity) ? "—" : pages > 0 && /^\d[\d\s.,]*$/.test(displayCapacity)
    ? esc(new Intl.NumberFormat("sk-SK").format(pages) + " strán") : esc(displayCapacity);
  const fallback = !facts && product.catalog_variant?.unitPrice;
  const wideCapacity = /CMYK/i.test(color) || /[\r\n;]/.test(displayCapacity);
  return '<div class="tm-pc-specs"' + (facts ? ' data-pc-pages="' + pages + '"' : '') +
    (String(color).length > 8 ? ' data-long-color' : '') +
    (wideCapacity ? ' data-pc-wide-capacity' : '') + '>' +
    '<span>Farba</span><b class="tm-pc-color">' + colorValue + '</b>' +
    '<span>Výťažnosť</span><b>' + value + '</b>' +
    (facts ? '<div class="tm-pc-spec-divider"></div><span>Cena za stranu</span><b data-pc-page-cost>' +
      esc(facts.cents.replace(/ za stranu$/, "")) + '</b><span>Za 1 000 strán</span><b data-pc-thousand-cost>' +
      esc(facts.unit.replace(/ \/ 1 000 strán$/, "")) + '</b>' :
      fallback ? '<div class="tm-pc-spec-divider"></div><span>Cena tlače</span><b>' + esc(fallback) + '</b>' : '') + '</div>';
}

// Keep the full catalogue title, including the real HP+ compatibility warning.
export function desktopCatalogueNameHtml(name) {
  const value = String(name ?? "");
  const warning = value.match(/^(.*?)(\s+nefunguje\s+v\s+HP\+\s*)$/i);
  return warning ? esc(warning[1]) + '<span class="tm-pc-hp-warning">' + esc(warning[2]) + '</span>' : esc(value);
}
