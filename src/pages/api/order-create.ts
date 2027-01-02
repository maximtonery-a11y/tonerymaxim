import { rememberReviewObjection } from "../../lib/review-invitations";
import { rememberHeurekaObjection } from "../../lib/heureka-verified";
import { MAXIM_GUARANTEE_ACTIVE } from "../../lib/maxim-guarantee.ts";
import { termsVersion } from "../../data/vop-content.ts";
import { requestOrderAttribution } from "../../lib/order-attribution";
import { purchaseMeasurement } from "../../lib/purchase-measurement";
import { checkoutCartExit } from "../../lib/cart-exit-assignment";
import { redeemableLoyaltyDiscount } from "../../lib/checkout-vat";
import type { APIRoute } from "astro";
import { readCustomerSession } from "../../lib/auth-session";
import { createWooOrderFromCheckout } from "../../lib/checkout-order";
import { enqueueAsyncWooOrder, scheduleAsyncOrderQueue } from "../../lib/async-order-queue";
import { getCustomerLoyalty } from "../../lib/loyalty";
import { validateCheckoutCoupon } from "../../lib/coupons";
import { cartRequestsPaperReward, normalizeSecureCheckoutCart, discountedLine } from "../../lib/secure-checkout-cart";
import { CheckoutProfiler } from "../../lib/checkout-profiler";
import { nextTmOrderNumber } from "../../lib/order-number";
import { getOrCreateOrderNumber } from "../../lib/order-idempotency";
import { validateCheckoutRequest } from "../../lib/checkout-validation";
import { markCheckoutUnsubmitted, withCheckoutSubmission } from "../../lib/checkout-submission";
import { getWooPricingContext } from '../../lib/woo-pricing-contract';

const SHIPPING: Record<string, { label: string; price: number }> = {
  dpd_courier: { label: "DPD kuriér na adresu", price: 3.9 },
  dpd_pickup: { label: "DPD Pickup", price: 2.9 },
  dpd_box: { label: "DPD Pickup Box", price: 2.9 },
  gls_courier: { label: "GLS kuriér na adresu", price: 3.9 },
  gls_pickup: { label: "GLS ParcelShop / Balíkomat", price: 2.9 },
};

const PAYMENT: Record<string, { label: string; price: number }> = {
  cod: { label: "Dobierka", price: 1.2 },
  bank_prepaid: { label: "Platba prevodným príkazom vopred", price: 0 },
  invoice_org: { label: "Prevodný príkaz pre organizácie a firmy", price: 0 },
};

export const prerender = false;

const handlePost = async ({ request, cookies }: Parameters<APIRoute>[0], body: any) => {
  let creationStarted = false;
  const profiler = new CheckoutProfiler("order-create");
  try {
    const session = readCustomerSession(cookies);
    profiler.mark("session");
    const checkout = validateCheckoutRequest(body, new Set(Object.keys(PAYMENT)));
    const hasPaperReward = cartRequestsPaperReward(body?.cart);
    const loyaltyLookup = session?.id && (body?.loyalty?.apply || hasPaperReward)
      ? profiler.measure("loyalty-load", () => getCustomerLoyalty(session.id))
      : null;
    const [loyalty, cart] = await Promise.all([
      loyaltyLookup,
      profiler.measure("normalize-cart", async () => normalizeSecureCheckoutCart(body.cart, {
        customerId: session?.id,
        loyalty: hasPaperReward ? await loyaltyLookup : null,
      })),
      Array.isArray(body.cart) && body.cart.length > 0
        ? profiler.measure('pricing-context', () => getWooPricingContext())
        : null,
    ]);

    if (cart.length === 0) {
      return markCheckoutUnsubmitted(new Response(JSON.stringify({ ok: false, error: "Košík je prázdny." }), {
        status: 400,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      }));
    }

    const { shippingCode, paymentCode } = checkout;
    const shipping = SHIPPING[shippingCode];
    const payment = PAYMENT[paymentCode];
    const originalSubtotal = cart.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.qty || 1), 0);
    const subtotal = cart.reduce((sum, item) => sum + discountedLine(item).final, 0);
    const quantityDiscount = Math.max(0, Math.round((originalSubtotal - subtotal) * 100) / 100);
    const paymentPrice = payment.price;
    let coupon = null as Awaited<ReturnType<typeof validateCheckoutCoupon>> | null;
    let couponDiscount = 0;
    const couponCode = String(body?.coupon?.code || body?.coupon || "").trim();
    if (couponCode) {
      coupon = await profiler.measure("coupon-validate", () => validateCheckoutCoupon(session?.id, couponCode, cart));
      if (!coupon.ok) {
        return markCheckoutUnsubmitted(new Response(JSON.stringify({ ok: false, code: "COUPON_UNAVAILABLE", orderCreated: false, error: coupon.reason || "Kupón nie je platný." }), {
          status: 400,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        }));
      }
      couponDiscount = Math.min(Number(coupon.discount || 0), Math.max(0, subtotal));
      coupon.discount = Math.round(couponDiscount * 100) / 100;
    }
    const offer = checkoutCartExit(cookies, body.cartExit, cart, coupon, couponDiscount,
      body?.loyalty?.apply ? Number(loyalty?.discountValue || 0) : 0, session?.id);
    if (!offer.valid) return markCheckoutUnsubmitted(Response.json({
      ok: false, code: 'EXIT_OFFER_CHANGED', orderCreated: false,
      error: 'Ponuka sa zmenila. Skontrolujte aktualizovanú cenu pred odoslaním objednávky.',
    }, { status: 409 }));
    const exitDiscount = offer.discount;
    let loyaltyDiscount = 0;
    if (loyalty && body?.loyalty?.apply) {
      loyaltyDiscount = redeemableLoyaltyDiscount(body.loyalty.discount, loyalty.discountValue, subtotal - couponDiscount - exitDiscount);
    }
    const goodsAfterDiscounts = Math.max(0, Math.round((subtotal - couponDiscount - exitDiscount - loyaltyDiscount) * 100) / 100);
    const shippingPrice = goodsAfterDiscounts >= 29 ? 0 : shipping.price;
    const total = Math.max(0, Math.round((subtotal + shippingPrice + paymentPrice - couponDiscount - exitDiscount - loyaltyDiscount) * 100) / 100);
    const requestId = String(body?.requestId || request.headers.get("x-tm-idempotency-key") || "").trim();
    const orderNumber = requestId
      ? await getOrCreateOrderNumber(`checkout-number-${requestId}`, nextTmOrderNumber)
      : await nextTmOrderNumber();

    const orderSource = {
      termsVersion: termsVersion(MAXIM_GUARANTEE_ACTIVE),
      attribution: requestOrderAttribution(request, body?.attribution),
      orderNumber,
      currency: "EUR",
      cart,
      billing: checkout.billing,
      delivery: checkout.delivery,
      contact: checkout.contact,
      orderNote: checkout.orderNote,
      shippingCode,
      shippingLabel: shipping.label,
      shippingPrice,
      paymentCode,
      paymentLabel: payment.label,
      paymentPrice,
      coupon,
      exitDiscount,
      exitArm: offer.arm,
      loyaltyDiscount,
      loyaltyPointsUsed: Math.round(loyaltyDiscount * 100),
      loyaltyPaperPacks: cart.filter((item) => item.loyalty_reward).reduce((sum, item) => sum + Number(item.qty || 0), 0),
      originalSubtotal: Math.round(originalSubtotal * 100) / 100,
      quantityDiscount,
      subtotal: Math.round(subtotal * 100) / 100,
      total,
      amountCents: Math.round(total * 100),
      createdAt: new Date().toISOString(),
      termsAcceptedAt: checkout.termsAcceptedAt,
      reviewChoice: checkout.reviewChoice,
      heurekaOptOut: checkout.heurekaOptOut,
      heurekaChoiceAt: checkout.heurekaChoiceAt,
      heurekaConsent: checkout.heurekaConsent,
      heurekaConsentAt: checkout.heurekaConsentAt,
      customerId: session?.id || undefined,
    };

    if (checkout.reviewChoice?.declined) await rememberReviewObjection(checkout.contact.email);
    if (checkout.heurekaOptOut === true) await rememberHeurekaObjection(checkout.contact.email);
    creationStarted = true;
    const asyncEnabled = process.env.TM_FORCE_SYNC_WOO_ORDERS !== "1";

    if (asyncEnabled) {
      const queued = await profiler.measure("async-order-enqueue", () => enqueueAsyncWooOrder(orderSource));
      profiler.done({ queued: true, queueId: queued.queueId, orderNumber: queued.orderNumber, cartItems: cart.length, paymentCode });
      scheduleAsyncOrderQueue(Math.max(0, Number(process.env.TM_ASYNC_WOO_INITIAL_DELAY_MS || 500)));

      return new Response(JSON.stringify({
        ok: true,
        queued: true,
        orderId: queued.queueId,
        orderNumber: queued.orderNumber,
        total, purchase: purchaseMeasurement(orderSource),
        message: "Objednávka bola prijatá a spracuje sa na pozadí.",
      }), {
        status: 202,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    const result = await profiler.measure("woo-create-order-total", () => createWooOrderFromCheckout(orderSource));

    profiler.done({ orderId: result.orderId, orderNumber, cartItems: cart.length, paymentCode });

    return new Response(JSON.stringify({
      ok: true,
      orderId: result.orderId,
      total, purchase: purchaseMeasurement(orderSource),
      orderNumber,
    }), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  } catch (error: any) {
    profiler.fail(error);
    const status = Number(error?.status || 500);
    console.error("Order create error:", error?.message || error);
    const response = new Response(JSON.stringify({
      ok: false,
      error: status < 500 ? error?.message : "Nepodarilo sa vytvoriť objednávku. Skúste to znova alebo nás kontaktujte.",
      validationErrors: status === 400 ? error?.validationErrors || undefined : undefined,
    }), {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
    return creationStarted ? response : markCheckoutUnsubmitted(response);
  }
};

export const POST: APIRoute = async (context) => {
  const body = await context.request.json().catch(() => ({}));
  const requestId = String(body?.requestId || context.request.headers.get("x-tm-idempotency-key") || "").trim();
  return withCheckoutSubmission(requestId, "order", body, async () => handlePost(context, body));
};
