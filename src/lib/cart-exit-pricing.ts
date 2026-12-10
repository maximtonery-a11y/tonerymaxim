import { discountedGrossLine, redeemableLoyaltyDiscount } from './checkout-vat.ts';
import { isSearchPack } from './catalog-query.ts';

type Item = Record<string, any>;
type Coupon = { ok?: boolean; percent?: number; scope?: string; discount?: number } | null;
const cents = (amount: number) => Math.round(amount * 100);

export function cartExitQuote(cart: Item[], coupon: Coupon, couponDiscount: number, points: number, onLine?: (item: Item, topUpCents: number) => void) {
  let subtotal = 0, extra = 0, couponBase = 0;
  let compatible = false, renovated = false;
  const percent = coupon?.ok ? Number(coupon.percent || 0) : 0;
  // A fixed discount cannot be allocated safely between eligible and original lines.
  if (couponDiscount > 0 && !percent) return { discount: 0, saving: 0, compatible, renovated };
  // The secure checkout normalises calendars before Woo lines. Allocate coupon
  // rounding in a stable SKU order on both sides.
  const sorted = [...cart].sort((a, b) => String(a.sku || a.id || '').localeCompare(String(b.sku || b.id || '')));
  for (const item of sorted) {
    const gross = cents(discountedGrossLine(item));
    subtotal += gross;
    const key = String(item.product_type_key || item.productTypeKey || '').toLowerCase();
    const label = String(item.product_type_label || item.productTypeLabel || item.name || '').toLowerCase();
    const type = key || (/originál|original/.test(label) ? 'original' : /renovovan/.test(label) ? 'renovated' : /kompatibil/.test(label) ? 'compatible' : '');
    const matchesCoupon = coupon?.scope !== 'compatible' || type === 'compatible' ||
      String(item.product_type_label || item.productTypeLabel || item.name || '').toLowerCase().includes('kompatibil');
    const before = Math.round(couponBase * percent / 100);
    if (matchesCoupon) couponBase += gross;
    const couponOnLine = Math.round(couponBase * percent / 100) - before;
    const rate = type === 'compatible' ? 10 : type === 'renovated' ? 5 : 0;
    if (!rate || item.loyalty_reward || item.source === 'kalendare-2027' || isSearchPack(item) || /(?:^|[-_])SET(?:[-_]|$)/i.test(String(item.sku || ''))) continue;
    const original = cents(Number(item.price) * Number(item.qty || item.quantity || 1));
    const topUp = Math.max(0, Math.round(original * rate / 100) - (original - gross) - couponOnLine);
    if (topUp > 0) {
      onLine?.(item, topUp);
      extra += topUp;
      compatible ||= rate === 10;
      renovated ||= rate === 5;
    }
  }
  const afterCoupon = Math.max(0, subtotal - cents(couponDiscount));
  const goods = (amount: number) => amount - cents(redeemableLoyaltyDiscount(points, points, amount / 100));
  const oldGoods = goods(afterCoupon), newGoods = goods(Math.max(0, afterCoupon - extra));
  const saving = oldGoods - newGoods;
  // The cart has no shipping method yet. Preserve any free delivery already earned.
  if (saving <= 0 || (oldGoods >= 2900 && newGoods < 2900)) extra = 0;
  return { discount: extra / 100, saving: extra ? saving / 100 : 0, compatible, renovated };
}
