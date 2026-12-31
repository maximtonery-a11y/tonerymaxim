import { lineEstimate } from "./product-estimate.js";
import { isAvailableNow } from "../lib/product-availability.ts";

const money = new Intl.NumberFormat("sk-SK", { style: "currency", currency: "EUR" });

// A compact purchase shortcut, only for products eligible for the cart's
// compatible quantity discount and immediately available tier quantities.
export function catalogQuantityHtml(product) {
  const type = String(product.product_type_key || "").toLowerCase();
  const label = String(product.product_type_label || product.name || "").toLowerCase();
  if ((type !== "compatible" && !label.includes("kompatibil")) ||
      !String(product.sku || "").trim() || !(Number(product.price) > 0) || !isAvailableNow(product)) return "";
  const stock = Number(product.stock_quantity);
  const max = Number.isFinite(stock) && stock > 0 ? Math.min(4, Math.floor(stock)) : 4;
  if (max < 2) return "";
  const options = Array.from({length:max}, (_, i) => {
    const qty = i + 1;
    const { total } = lineEstimate(product.price, qty, true);
    return '<option value="' + qty + '">' + qty + ' ks · ' + money.format(total / 100) + ' spolu' +
      (qty >= 4 ? ' (−25 %)' : qty >= 2 ? ' (−10 %)' : '') + '</option>';
  }).join("");
  return '<details class="tm-row-quantity"><summary><span>2–3 ks −10 %' +
    (max >= 4 ? ' <b>· 4+ ks −25 %</b>' : '') +
    '</span><strong>Vybrať počet ›</strong></summary>' +
    '<div class="tm-row-quantity-controls"><select aria-label="Množstvo a cena s DPH">' +
    options + '</select><button type="button" data-catalog-bulk-add>Do košíka</button></div>' +
    '<small>Spolu s DPH, bez osobných zliav a dopravy.</small></details>';
}
