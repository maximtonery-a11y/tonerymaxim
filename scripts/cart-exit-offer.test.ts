import test from 'node:test';
import assert from 'node:assert/strict';
import { cartExitQuote } from '../src/lib/cart-exit-pricing.ts';
import { percentageCouponDiscount } from '../src/lib/checkout-vat.ts';

const line = (product_type_key: string, price: number, qty = 1, name = 'Toner') => ({ product_type_key, price, qty, name });
test('exit offer tops up only eligible lines after existing coupons and quantity pricing', () => {
  const cart = [line('compatible', 42.9), line('renovated', 20), line('original', 74),
    line('compatible', 40, 2), line('compatible', 40, 4), line('renovated', 30, 1, 'Renovovaná sada CMYK')];
  assert.equal(cartExitQuote(cart, null, 0, 0).discount, 5.29);
  for (const [percent, scope, extra] of [[5, 'all', 2.14], [7, 'compatible', 2.29], [12, 'all', 0]] as const) {
    const coupon = { ok:true, percent, scope };
    assert.equal(cartExitQuote(cart, coupon, percentageCouponDiscount(cart, percent, scope), 0).discount, extra);
  }
  assert.equal(cartExitQuote([line('original', 50, 1, 'Originálny produkt')], null, 0, 0).saving, 0);
});
test('free shipping, redeemed points and minimum redemption are respected to the cent', () => {
  assert.equal(cartExitQuote([line('compatible', 30)], null, 0, 0).saving, 0);
  assert.equal(cartExitQuote([line('compatible', 32.22)], null, 0, 0).saving, 3.22);
  assert.equal(cartExitQuote([line('compatible', 42.9)], null, 0, 50).saving, 0);
  assert.equal(cartExitQuote([line('compatible', 10)], null, 0, 9.5).saving, .5);
  assert.equal(cartExitQuote([line('compatible', .21)], null, 0, .21).saving, 0);
});
