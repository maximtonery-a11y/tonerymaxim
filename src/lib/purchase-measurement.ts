import { cartExitQuote } from './cart-exit-pricing.ts';
import { checkoutGrossLines, discountedGrossLine, grossVatParts, grossVatTotals } from './checkout-vat.ts';
import type { CheckoutOrderSource } from './checkout-order';

type Source = Pick<CheckoutOrderSource, 'orderNumber' | 'cart' | 'currency' | 'coupon' | 'loyaltyDiscount' | 'exitDiscount' | 'shippingPrice' | 'paymentPrice' | 'total'>;
const cents = (value: number) => Math.round(value * 100);

// Rounding cumulative shares preserves the exact order total at cent precision.
function allocate(amount: number, weights: number[]): number[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let cumulative = 0, previous = 0;
  return weights.map(weight => {
    cumulative += weight;
    const next = total > 0 ? Math.round(amount * cumulative / total) : 0;
    const share = next - previous;
    previous = next;
    return share;
  });
}

// Use only the server-priced order and send an explicit allowlist to Analytics.
export function purchaseMeasurement(source: Source) {
  const cart = source.cart;
  const gross = cart.map(item => cents(discountedGrossLine(item)));
  const coupon = source.coupon;
  const couponAmount = cents(Number(coupon?.discount || 0));
  const couponWeights = gross.map((amount, index) => {
    const item = cart[index];
    const compatible = item.product_type_key === 'compatible' || /kompatibil/i.test(item.product_type_label || item.name);
    return coupon?.scope === 'compatible' && !compatible ? 0 : amount;
  });
  const couponShares = allocate(couponAmount, couponWeights);
  const remaining = gross.map((amount, index) => Math.max(0, amount - couponShares[index]));
  if (source.exitDiscount) {
    const topUps = new Map<object, number>();
    cartExitQuote(cart, coupon || null, couponAmount / 100, 0, (item, value) => topUps.set(item, value));
    const shares = allocate(cents(source.exitDiscount), cart.map(item => topUps.get(item) || 0));
    shares.forEach((value, index) => { remaining[index] = Math.max(0, remaining[index] - value); });
  }
  const points = allocate(cents(Number(source.loyaltyDiscount || 0)), remaining);
  const netOrder = grossVatTotals(checkoutGrossLines(source), source.total);
  const shipping = grossVatParts(source.shippingPrice).net;
  const fee = grossVatParts(source.paymentPrice).net;
  const netGoods = Math.max(0, cents(netOrder.net) - cents(shipping) - cents(fee));
  const lineValues = allocate(netGoods, remaining.map((value, index) => Math.max(0, value - points[index])));
  return {
    transaction_id: String(source.orderNumber), currency: source.currency,
    value: netGoods / 100, tax: netOrder.tax, shipping,
    items: cart.map((item, index) => ({
      item_id: String(item.sku || item.id).slice(0, 100), item_name: item.name.slice(0, 200),
      item_category: String(item.product_type_label || item.product_type_key || '').slice(0, 100),
      price: Number((lineValues[index] / 100 / item.qty).toFixed(6)), quantity: item.qty,
    })),
  };
}
