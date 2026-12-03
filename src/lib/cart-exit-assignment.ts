import type { AstroCookies } from 'astro';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { authSecret } from './runtime-secret';
import { cartExitQuote } from './cart-exit-pricing';
import type { NormalizedCartItem } from './checkout-order';
import type { CouponResult } from './coupons';

const cookieName = 'tm_cart_offer_v1';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const week = 7 * 86400;
const mac = (value: string) => createHmac('sha256', authSecret()).update('cart-exit-v1:' + value).digest();
export type CartExitArm = 'offer' | 'control';
const armFor = (browser: string, customerId: number): CartExitArm => mac('group:' + (customerId || browser))[0] < 128 ? 'offer' : 'control';

export function prepareCartExit(cookies: AstroCookies, cartId: unknown, customerId = 0) {
  if (typeof cartId !== 'string' || !uuid.test(cartId)) return null;
  let browser = cookies.get(cookieName)?.value || '';
  if (!uuid.test(browser)) {
    browser = randomUUID();
    cookies.set(cookieName, browser, { path: '/', httpOnly: true, secure: import.meta.env.PROD, sameSite: 'lax', maxAge: 90 * 86400 });
  }
  const until = Math.floor(Date.now() / 1000) + week;
  const payload = cartId + '.' + until;
  return { cartId, arm: armFor(browser, customerId), enabled: process.env.TM_CART_EXIT_OFFERS !== '0', until, ticket: payload + '.' + mac(browser + ':' + customerId + ':' + payload).toString('base64url') };
}

export function checkoutCartExit(cookies: AstroCookies, input: any, cart: NormalizedCartItem[],
  coupon: CouponResult | null, baseCoupon: number, points: number, customerId = 0) {
  const ordinary = { valid: true, discount: 0, arm: undefined as CartExitArm | undefined };
  if (!input) return ordinary;
  const browser = cookies.get(cookieName)?.value || '';
  const [cartId, until, tag, ...rest] = String(input.ticket || '').slice(0, 256).split('.');
  const expired = Number(until) <= Date.now() / 1000;
  const invalid = { ...ordinary, valid: input.accepted !== true };
  if (!uuid.test(browser) || !uuid.test(cartId) || !/^\d{10}$/.test(until) || expired || rest.length || !/^[\w-]{43}$/.test(tag || '')) return invalid;
  const expected = mac(browser + ':' + customerId + ':' + cartId + '.' + until);
  if (!timingSafeEqual(expected, Buffer.from(tag, 'base64url'))) return invalid;
  const arm = armFor(browser, customerId);
  const measured = input.measured === true ? arm : undefined;
  if (input.accepted !== true) return { ...ordinary, arm: measured };
  if (arm !== 'offer') return invalid;
  const quote = cartExitQuote(cart, coupon, baseCoupon, points);
  return { valid: Number.isInteger(input.cents) && input.cents === Math.round(quote.discount * 100), discount: quote.discount, arm: measured };
}
