import { normalize, stripHtml, type TmProduct } from "./tm-products-cache.ts";

const shade = /(?:veľmi\s+|v\.\s*)?svetl[áo]\s*(?:čierna|azúrová|purpurová|sivá)|(?:foto\s*|matná\s+)(?:čierna|azúrová|purpurová|sivá)/iu;

/** The compact storefront colour can group distinct photo inks into one base colour. */
export function feedVariantColor(product: TmProduct): string {
  const base = String(product.color || product.farba || "").trim();
  if (!["cierna", "azurova", "purpurova", "siva"].includes(normalize(base))) return base;
  const text = stripHtml(String(product.description || product.short_description_html || "").slice(0, 1000));
  const labelled = text.match(/(?:^|\s)Farba:\s*([^:;|]{1,60})/iu)?.[1]?.trim() || "";
  const fromLabel = labelled.match(shade);
  const match = fromLabel?.index === 0 ? fromLabel[0] : String(product.name || "").match(shade)?.[0];
  return match && normalize(match).endsWith(normalize(base)) ? match : base;
}
