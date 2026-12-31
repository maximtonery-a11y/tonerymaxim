import { isPack, unitLabel } from "./purchase-units.ts";

export const ORDER_DELIVERY_LABEL = "Predpokladané dodanie 3–10 pracovných dní";

type ProductLike = Record<string, any> | null | undefined;

export function isAvailableNow(product: ProductLike) {
  if (String(product?.stock_status || "").toLowerCase() !== "instock") return false;
  const quantity = product?.stock_quantity;
  if (quantity === null || quantity === undefined || String(quantity).trim() === "") return true;
  const parsed = Number(quantity);
  return Number.isFinite(parsed) && parsed > 0;
}

// Published products with no available units can still be purchased through checkout.
export function catalogOfferAvailability(product: ProductLike) {
  if (isAvailableNow(product)) return "in_stock";
  const status = String(product?.stock_status || "").trim().toLowerCase();
  if (status === "preorder") return "pre_order";
  if (["instock", "outofstock", "onbackorder"].includes(status)) return "backorder";
  return "unknown";
}

export function storefrontStockText(product: ProductLike) {
  if (!isAvailableNow(product)) return "Na objednávku";
  const quantity = product?.stock_quantity;
  return quantity !== null && quantity !== undefined && String(quantity).trim() !== ""
    ? `Skladom ${quantity} ks`
    : "Skladom";
}

export function storefrontStockClass(product: ProductLike) {
  return isAvailableNow(product) ? "is-instock" : "is-backorder";
}

export function orderFulfilmentText(product: ProductLike, requestedQuantity: unknown) {
  const requested = Math.max(1, Math.min(99, Number.parseInt(String(requestedQuantity ?? 1), 10) || 1));
  const rawStock = product?.stock_quantity;
  const parsedStock = Number(rawStock);
  const stock = String(product?.stock_status || "").toLowerCase() === "instock"
    && rawStock !== null
    && rawStock !== undefined
    && String(rawStock).trim() !== ""
    && Number.isFinite(parsedStock)
      ? Math.max(0, Math.floor(parsedStock))
      : 0;

  const unit = (qty: number) => unitLabel(isPack(product), qty);
  if (stock <= 0) return `${requested} ${unit(requested)} na objednávku · dodanie 3–10 pracovných dní`;
  if (requested <= stock) return `Skladom ${stock} ${unit(stock)}`;
  if (isPack(product)) {
    const rest = requested - stock;
    return `Skladom ${stock} ${unit(stock)} · ${rest} ${unitLabel(true, rest, true)} dodáme do 3–10 pracovných dní`;
  }
  if (requested - stock === 1) return `${stock} ks skladom · zostávajúci 1 ks dodáme do 3–10 pracovných dní`;
  return `${stock} ks skladom · zostávajúce ${requested - stock} ks dodáme do 3–10 pracovných dní`;
}
