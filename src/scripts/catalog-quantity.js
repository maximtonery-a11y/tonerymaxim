import { isPack, unitLabel } from "../lib/purchase-units.ts";
import { lineEstimate } from "./product-estimate.js";
import { netCatalogPrice, pageCostFacts } from "../lib/catalog-row-facts.ts";
import { isAvailableNow } from "../lib/product-availability.ts";

const money = new Intl.NumberFormat("sk-SK", { style: "currency", currency: "EUR" });

function freightLabel(missing) {
  return missing ? "Doprava od 2,90 €" : "Doprava zdarma";
}

export function catalogFreightHtml(product) {
  if (!(Number(product.price) > 0)) return "";
  const { missing } = lineEstimate(product.price, 1, false);
  return '<span class="tm-row-freight"' + (missing ? '' : ' data-free') + '>' + freightLabel(missing) + '</span>';
}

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
  const pack = isPack(product);
  const plural = unitLabel(pack, 2);
  const options = Array.from({length:max}, (_, i) => {
    const qty = i + 1;
    const { total } = lineEstimate(product.price, qty, true);
    return '<option value="' + qty + '">' + qty + ' ' + unitLabel(pack, qty) + ' · ' + money.format(total / 100) + ' spolu' +
      (qty >= 4 ? ' (−25 %)' : qty >= 2 ? ' (−10 %)' : '') + '</option>';
  }).join("");
  return '<details class="tm-row-quantity"><summary>' +
    '<span class="tm-tier-standard">' + (max === 2 ? '2 ' : '2–3 ') + plural + ' <b>−10 %</b></span>' +
    (max >= 4 ? ' <span class="tm-tier-best">4+ ' + plural + ' <b>−25 %</b></span>' : '') +
    '<strong>Vybrať počet <i aria-hidden="true">›</i></strong></summary>' +
    '<div class="tm-row-quantity-controls"><select aria-label="Množstvo a cena s DPH">' +
    options + '</select><button type="button" data-catalog-bulk-add>Do košíka</button></div>' +
    '<small>Spolu s DPH, bez osobných zliav a dopravy.</small></details>';
}

// Desktop purchase controls use the same compatible-line estimate as the cart.
// Stocked orders retain the existing positive-stock limit; orderable lines
// without stock use the same 1–99 bound already enforced by the cart.
const PC_QUERY = "(min-width: 761px) and (hover: hover) and (pointer: fine)";
export function desktopCatalogQuantityModel(product) {
  const price = Number(product.price);
  if (!String(product.sku || "").trim() || !Number.isFinite(price) || price < .01) return null;
  const stock = Number(product.stock_quantity);
  const max = isAvailableNow(product) && Number.isFinite(stock) && stock > 0
    ? Math.max(1, Math.min(99, Math.floor(stock))) : 99;
  const type = String(product.product_type_key || "").toLowerCase();
  const label = String(product.product_type_label || product.name || "").toLowerCase();
  const bulk = type === "compatible" || label.includes("kompatibil");
  return { price, max, bulk };
}

export function desktopCatalogQuantityHtml(product) {
  const model = desktopCatalogQuantityModel(product);
  if (!model) return "";
  const { price, max, bulk } = model;
  const pack = isPack(product);
  const plural = unitLabel(pack, 2);
  const offer = (n, label, rate) => '<button type="button" class="tm-pc-tier" data-pc-qty="' + n +
    '" aria-pressed="false"' + (max < n ? ' disabled title="Nedostatočný počet skladom"' : '') +
    '><span>' + label + '</span><b>' + rate + '</b></button>';
  return '<div class="tm-pc-quantity" data-pc-price="' + price + '" data-pc-max="' + max +
    '" data-pc-bulk="' + (bulk ? '1' : '0') + '" data-pc-selected="1"' + (pack ? ' data-pc-pack' : '') + '>' +
    '<span class="tm-pc-quantity-label">Množstvo</span><div class="tm-pc-quantity-options">' +
    '<div class="tm-pc-stepper"><button type="button" data-pc-step="-1" aria-label="Znížiť množstvo" disabled>−</button>' +
    '<output aria-live="polite" data-pc-qty-value>1 ' + unitLabel(pack, 1) + '</output>' +
    '<button type="button" data-pc-step="1" aria-label="Zvýšiť množstvo"' + (max === 1 ? ' disabled' : '') + '>+</button></div>' +
    (bulk ? offer(2,'2–3 ' + plural,'−10 %') + offer(4,'4+ ' + plural,'−25 %') : '') +
    '</div><span class="tm-pc-saving" data-pc-saving aria-live="polite" hidden></span></div>';
}

export function catalogSelectedQuantity(button) {
  // Mobile shortcut has its existing explicit quantity and remains limited to 4.
  const explicit = Number(button?.dataset.catalogQuantity);
  if (Number.isInteger(explicit) && explicit >= 1 && explicit <= 4) return explicit;
  if (typeof window === "undefined" || !window.matchMedia(PC_QUERY).matches) return 1;
  const control = button?.closest(".tm-product-row")?.querySelector(".tm-pc-quantity");
  return Math.max(1, Math.min(Number(control?.dataset.pcMax) || 1, 99, Math.trunc(Number(control?.dataset.pcSelected) || 1)));
}

function updateDesktopQuantity(control, quantity) {
  const row = control.closest(".tm-product-row");
  if (!row) return;
  const price = Number(control.dataset.pcPrice);
  const max = Number(control.dataset.pcMax);
  const qty = Math.max(1, Math.min(max, 99, Math.trunc(quantity) || 1));
  const bulk = control.dataset.pcBulk === "1";
  const { total, discount, missing } = lineEstimate(price, qty, bulk);
  const roundedUnit = Math.round(total / qty);
  control.dataset.pcSelected = String(qty);
  control.querySelector("[data-pc-qty-value]").textContent = qty + " " + unitLabel(control.hasAttribute("data-pc-pack"), qty);
  control.querySelector('[data-pc-step="-1"]').disabled = qty <= 1;
  control.querySelector('[data-pc-step="1"]').disabled = qty >= max;
  const tier = qty >= 4 ? 4 : qty >= 2 ? 2 : 1;
  control.querySelectorAll("[data-pc-qty]").forEach(b => b.setAttribute("aria-pressed", String(Number(b.dataset.pcQty) === tier)));
  const unitNode = row.querySelector("[data-pc-unit]");
  if (unitNode) unitNode.textContent = money.format(roundedUnit / 100);
  const netNode = row.querySelector(".tm-net-price");
  if (netNode) netNode.textContent = money.format(netCatalogPrice(roundedUnit / 100)) + " bez DPH";
  const totalNode = row.querySelector("[data-pc-total]");
  totalNode.hidden = qty === 1;
  totalNode.textContent = qty > 1 ? "Spolu " + money.format(total / 100) : "";
  const saving = control.querySelector("[data-pc-saving]");
  saving.hidden = discount === 0;
  saving.textContent = discount > 0 ? "Ušetríte " + money.format(discount / 100) : "";
  const freight = row.querySelector(".tm-row-freight");
  if (freight) {
    freight.toggleAttribute("data-free", !missing);
    freight.textContent = freightLabel(missing);
  }
  // Running cost follows the selected unit price when a single verified page
  // capacity is known. Mixed-color kits never receive a fabricated cost.
  const facts = row.querySelector(".tm-pc-specs[data-pc-pages]");
  const pages = Number(facts?.dataset.pcPages);
  if (pages > 0) {
    const cost = pageCostFacts(total / qty / 100, pages);
    if (cost) {
      facts.querySelector("[data-pc-page-cost]").textContent = cost.cents.replace(/ za stranu$/, "");
      facts.querySelector("[data-pc-thousand-cost]").textContent = cost.unit.replace(/ \/ 1 000 strán$/, "");
    }
  }
}

// Installed through the existing cart entry point; delegated so hydration,
// filtering, sort and pagination require no separate per-row listeners.
export function installDesktopCatalogQuantity() {
  if (typeof window === "undefined" || !document.querySelector(".catalog-list")) return;
  const media = window.matchMedia(PC_QUERY);
  document.addEventListener("click", event => {
    const button = event.target.closest("[data-pc-step],[data-pc-qty]");
    if (!media.matches || !button || button.disabled) return;
    const control = button.closest(".tm-pc-quantity");
    if (!control) return;
    const current = Number(control.dataset.pcSelected) || 1;
    updateDesktopQuantity(control, button.hasAttribute("data-pc-step") ? current + Number(button.dataset.pcStep) : Number(button.dataset.pcQty));
  });
  media.addEventListener("change", () => {
    if (!media.matches) document.querySelectorAll(".tm-pc-quantity").forEach(control => {
      if (control.dataset.pcSelected !== "1") updateDesktopQuantity(control, 1);
    });
  });
}
