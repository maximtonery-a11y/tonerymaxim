type Product = Record<string, any>;

const drum = /\b(?:foto)?val(?:ec|ce|cov)\b|\b(?:drums?|imaging unit|image unit|opc drum)\b/i;
const fourDrums = /\b(?:4\s*(?:ks|kusy|valce|drums?)|štvorica valcov)\b/i;
const cmyk = /\bcmyk\b/i;
const colorLabel = /^(?:farba|barva|colou?r)$/i;

// CMYK is reserved for a set of four drums sold together. A shared assembly
// or a single drum for a colour printer is not a set. Never infer a colour
// from yield figures, printer names or the colours mentioned in the manual.
export function isStandaloneDrum(product: Product): boolean {
  const name = String(product.name || product.title || '');
  if (!drum.test(name) && !product.categories?.some?.((c: any) => drum.test(c?.name || c?.slug || c?.label || c))) return false;
  return !(fourDrums.test(name) && /\b(?:sada|set|valce|valcov|drums|multipack)\b/i.test(name));
}

function cleanText(text: string) {
  return text.replace(/<li>\s*Farba\s*[:–-]\s*(?:ČB\s*\/\s*)?CMYK\.?\s*<\/li>\s*/gi, '')
    .split(/(<[^>]*>)/g).map((part, i) => i % 2 ? part : part
      .replace(/Farba\s*[:–-]\s*(?:ČB\s*\/\s*)?CMYK\.?[ \t]*/gi, '')
      .replace(/\bpre\s+CMYK\b/gi, 'pre všetky štyri farby')
      .replace(/(?:ČB\s*\/\s*)?\bCMYK\b[ \t]*/gi, '')
      .replace(/[ \t]+([.,)])/g, '$1')).join('').trim();
}

// Only use on fresh Woo mappings or copies freshly decoded from disk.
// Preserve IDs, URLs, printer matches, stock, price and the source raw HTML tags.
export function applyDrumColorRule(product: Product): Product {
  if (!isStandaloneDrum(product)) return product;
  for (const key of ['name', 'description', 'short_description', 'description_html', 'short_description_html', 'seo_description', 'search_text']) {
    const value = product[key];
    if (typeof value === 'string' && cmyk.test(value)) product[key] = cleanText(value);
  }
  for (const key of ['color', 'farba']) {
    if (cmyk.test(product[key])) product[key] = '';
  }
  for (const key of ['attributes', 'attributes_all']) {
    if (!Array.isArray(product[key])) continue;
    product[key] = product[key].filter((attr: any) => !colorLabel.test(attr?.name || attr?.slug)
      || !cmyk.test([attr.value, attr.values, attr.options].join(' ')));
  }
  return product;
}
