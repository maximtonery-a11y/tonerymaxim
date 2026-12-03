import { cartGoodsTotals } from '../lib/checkout-vat.ts';
import { cartExitQuote } from '../lib/cart-exit-pricing.ts';
import { activeCartExit, setExitPreview } from './cart-exit-state.js';

export function offerGoodsTotals(cart, pricing, couponFor, loyaltyFor, coupon, assignment, ready, publish = false) {
  const ordinary = cartGoodsTotals(cart, pricing, couponFor, loyaltyFor);
  const quote = ready && assignment ? cartExitQuote(cart, coupon, ordinary.couponDiscount, ordinary.loyaltyDiscount) : null;
  if (publish) setExitPreview(assignment, quote && { ...quote, goods: Math.round((ordinary.total - quote.saving) * 100) / 100 }, ready);
  if (!quote?.discount || !activeCartExit(assignment)) return ordinary;
  return cartGoodsTotals(cart, pricing, couponFor, loyaltyFor, quote.discount);
}
