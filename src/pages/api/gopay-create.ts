import { rememberReviewObjection } from "../../lib/review-invitations";
import { rememberHeurekaObjection } from "../../lib/heureka-verified";
import { MAXIM_GUARANTEE_ACTIVE } from "../../lib/maxim-guarantee.ts";
import { termsVersion } from "../../data/vop-content.ts";
import { requestOrderAttribution } from "../../lib/order-attribution";
import { checkoutCartExit } from "../../lib/cart-exit-assignment";
import { redeemableLoyaltyDiscount } from "../../lib/checkout-vat";
import type { APIRoute } from "astro";
import { readCustomerSession } from "../../lib/auth-session";
import { savePendingGoPayOrder } from "../../lib/checkout-order";
import { enqueueAsyncWooOrder, scheduleAsyncOrderQueue } from "../../lib/async-order-queue";
import { getCustomerLoyalty } from "../../lib/loyalty";
import { validateCheckoutCoupon } from "../../lib/coupons";
import { cartRequestsPaperReward, normalizeSecureCheckoutCart, discountRate, discountedLine } from "../../lib/secure-checkout-cart";
import { getWooPricingContext } from '../../lib/woo-pricing-contract';
import { CheckoutProfiler } from "../../lib/checkout-profiler";
import { nextTmOrderNumber } from "../../lib/order-number";
import { getOrCreateOrderNumber } from "../../lib/order-idempotency";
import { getEnv as env, getGoPayAccessToken, getGoPayHost } from "../../lib/gopay-client";
import { validateCheckoutRequest } from "../../lib/checkout-validation";
import { makePaymentAccessToken, paymentReturnUrl } from "../../lib/payment-access";
import { markCheckoutUnsubmitted, withCheckoutSubmission } from "../../lib/checkout-submission";

export const prerender = false;

const SHIPPING: Record<string, { label: string; price: number }> = {
  dpd_courier: { label: "DPD kuriér na adresu", price: 3.9 },
  dpd_pickup: { label: "DPD Pickup", price: 2.9 },
  dpd_box: { label: "DPD Pickup Box", price: 2.9 },
  gls_courier: { label: "GLS kuriér na adresu", price: 3.9 },
  gls_pickup: { label: "GLS ParcelShop / Balíkomat", price: 2.9 },
  courier: { label: "Kuriér na adresu", price: 3.9 },
  pickup: { label: "Odberné miesto", price: 2.9 },
  box: { label: "Balíkomat", price: 2.9 },
};

const PAYMENT: Record<string, { label: string; price: number; gopayInstrument?: string }> = {
  gopay: { label: "Platba online GoPay", price: 0, gopayInstrument: "PAYMENT_CARD" },
  applepay: { label: "Apple Pay", price: 0, gopayInstrument: "APPLE_PAY" },
  googlepay: { label: "Google Pay", price: 0, gopayInstrument: "GPAY" },
};

const VAT_RATE_PERCENT = 23;

type GoPayItem = {
  type?: "DISCOUNT";
  name: string;
  amount: number;
  count: number;
  vat_rate: number;
};

function toCents(value: unknown) {
  const number = typeof value === "number" ? value : Number(String(value ?? "").replace(/\s/g, "").replace("€", "").replace(",", "."));
  return Number.isFinite(number) ? Math.round(number * 100) : 0;
}

const handlePost = async ({ request, cookies }: Parameters<APIRoute>[0], body: any) => {
  let creationStarted = false;
  const profiler = new CheckoutProfiler("gopay-create");
  try {
    const goid = env("GOPAY_GOID");
    const returnUrl = env("GOPAY_RETURN_URL");
    const notifyUrl = env("GOPAY_NOTIFY_URL");

    if (!goid || !returnUrl || !notifyUrl) {
      return markCheckoutUnsubmitted(new Response(JSON.stringify({
        ok: false,
        error: "Chýba GOPAY_GOID, GOPAY_RETURN_URL alebo GOPAY_NOTIFY_URL v .env.",
      }), {
        status: 500,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      }));
    }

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
      return markCheckoutUnsubmitted(new Response(JSON.stringify({
        ok: false,
        error: "Košík je prázdny.",
      }), {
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

    const items: GoPayItem[] = [
      ...cart.map((item) => {
        const line = discountedLine(item);
        const rate = discountRate(item);
        return {
          name: rate > 0 ? `${item.qty}× ${item.name} - množstevná zľava ${Math.round(rate * 100)} %` : (item.qty > 1 ? `${item.qty}× ${item.name}` : item.name),
          amount: toCents(line.final),
          count: 1,
          vat_rate: 23,
        };
      }),
      {
        name: shipping.label,
        amount: toCents(shippingPrice),
        count: 1,
        vat_rate: 23,
      },
    ];

    if (couponDiscount > 0) {
      items.push({
        type: "DISCOUNT",
        name: coupon?.label || "Kupónová zľava",
        amount: -toCents(couponDiscount),
        count: 1,
        vat_rate: VAT_RATE_PERCENT,
      });
    }

    if (exitDiscount > 0) {
      items.push({ type: "DISCOUNT", name: "Zľava na dokončenie nákupu", amount: -toCents(exitDiscount), count: 1, vat_rate: VAT_RATE_PERCENT });
    }
    if (loyaltyDiscount > 0) {
      items.push({
        name: "Vernostná zľava",
        amount: -toCents(loyaltyDiscount),
        count: 1,
        vat_rate: 23,
      });
    }

    if (paymentPrice > 0) {
      items.push({
        name: payment.label,
        amount: toCents(paymentPrice),
        count: 1,
        vat_rate: 23,
      });
    }

    const totalCents = items.reduce((sum, item) => sum + item.amount, 0);
    const token = await profiler.measure("gopay-oauth-token", () => getGoPayAccessToken("payment-create"));
    const requestId = String(body?.requestId || request.headers.get("x-tm-idempotency-key") || "").trim();
    const orderNumber = requestId
      ? await getOrCreateOrderNumber(`checkout-number-${requestId}`, nextTmOrderNumber)
      : await nextTmOrderNumber();
    const accessToken = makePaymentAccessToken(orderNumber);

    const paymentBody = {
      payer: {
        default_payment_instrument: payment.gopayInstrument || "PAYMENT_CARD",
        contact: {
          first_name: String(checkout.billing.firstName || ""),
          last_name: String(checkout.billing.lastName || ""),
          email: checkout.contact.email,
          phone_number: checkout.contact.phone,
          city: String(checkout.billing.city || ""),
          street: String(checkout.billing.address || ""),
          postal_code: String(checkout.billing.zip || ""),
          country_code: "SVK",
        },
      },
      target: {
        type: "ACCOUNT",
        goid: Number(goid),
      },
      amount: totalCents,
      currency: "EUR",
      order_number: orderNumber,
      order_description: `Objednávka ${orderNumber} - ToneryMaxim.sk`,
      items,
      callback: {
        return_url: paymentReturnUrl(returnUrl, accessToken),
        notification_url: notifyUrl,
      },
      lang: "SK",
    };

    const paymentUrl = `${getGoPayHost()}/api/payments/payment`;

    if (checkout.reviewChoice?.declined) await rememberReviewObjection(checkout.contact.email);
    if (checkout.heurekaOptOut === true) await rememberHeurekaObjection(checkout.contact.email);
    creationStarted = true;
    const paymentResponse = await profiler.measure("gopay-payment-create", () => fetch(paymentUrl, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(paymentBody),
    }));

    const paymentText = await profiler.measure("gopay-payment-read-response", () => paymentResponse.text());

    let paymentData: any = {};
    try {
      paymentData = paymentText ? JSON.parse(paymentText) : {};
    } catch {
      paymentData = { raw: paymentText };
    }

    if (!paymentResponse.ok || !paymentData.gw_url) {
      console.error("GoPay vytvorenie platby chyba:", {
        status: paymentResponse.status,
        orderNumber,
        errorCode: paymentData?.errors?.[0]?.error_code || paymentData?.error_code || null,
      });

      const message =
        paymentData?.errors?.[0]?.message ||
        paymentData?.message ||
        paymentData?.raw ||
        `GoPay platba nebola vytvorená. Status ${paymentResponse.status}`;

      return new Response(JSON.stringify({
        ok: false,
        error: String(message).slice(0, 300),
      }), {
        status: 502,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    const pendingSource = {
      termsVersion: termsVersion(MAXIM_GUARANTEE_ACTIVE),
      attribution: requestOrderAttribution(request, body?.attribution),
      orderNumber,
      paymentId: String(paymentData.id),
      paymentState: "CREATED",
      amountCents: totalCents,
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
      total: Math.round((totalCents / 100) * 100) / 100,
      createdAt: new Date().toISOString(),
      termsAcceptedAt: checkout.termsAcceptedAt,
      reviewChoice: checkout.reviewChoice,
      heurekaOptOut: checkout.heurekaOptOut,
      heurekaChoiceAt: checkout.heurekaChoiceAt,
      heurekaConsent: checkout.heurekaConsent,
      heurekaConsentAt: checkout.heurekaConsentAt,
      customerId: session?.id || undefined,
      paymentAccessRequired: true,
    };

    await profiler.measure("save-pending-gopay-order", () => savePendingGoPayOrder(pendingSource));
    cookies.set('tm_gopay_access', accessToken, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: import.meta.env.PROD,
      maxAge: 24 * 60 * 60,
    });

    // GoPay objednávku zapisujeme do Woo hneď po vytvorení platby aj vtedy,
    // keď zákazník platbu následne zruší alebo sa ju nepodarí dokončiť.
    // Samotné vytvorenie Woo objednávky beží na pozadí, aby sa nezdržiavalo presmerovanie na GoPay.
    await profiler.measure("async-gopay-order-enqueue", () => enqueueAsyncWooOrder(pendingSource));
    scheduleAsyncOrderQueue(Math.max(0, Number(process.env.TM_ASYNC_WOO_INITIAL_DELAY_MS || 500)));

    profiler.done({ paymentId: paymentData.id, orderNumber, cartItems: cart.length, paymentCode });

    return new Response(JSON.stringify({
      ok: true,
      paymentId: paymentData.id,
      orderNumber,
      gwUrl: paymentData.gw_url,
      amount: totalCents,
      currency: "EUR",
      accessToken,
    }), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  } catch (error: any) {
    profiler.fail(error);
    console.error("GoPay create fatal error:", error?.message || error);
    const status = Number(error?.status || 500);

    const response = new Response(JSON.stringify({
      ok: false,
      error: status < 500 ? error?.message : "Nepodarilo sa vytvoriť GoPay platbu. Skúste to znova alebo nás kontaktujte.",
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
  return withCheckoutSubmission(requestId, "gopay", body, async () => handlePost(context, body));
};
