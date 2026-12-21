import { getCustomerMeta, getWooCustomerById, updateWooCustomer, welcomeCouponCode, wooRequest } from "./woo-client";
import type { NormalizedCartItem } from "./checkout-order";
import { getIssuedCoupon, markIssuedCouponUsed, registerIssuedCoupon } from "./coupon-registry";
import { percentageCouponDiscount } from "./checkout-vat";

export type CouponType = "welcome5" | "thankyou7" | "marketing";
export type CouponScope = "all" | "compatible";
export type CouponStatus = "active" | "used" | "expired";

export type StoredCoupon = {
  code: string;
  type: CouponType;
  label: string;
  percent: number;
  scope: CouponScope;
  status: CouponStatus;
  createdAt: string;
  expiresAt?: string;
  sourceOrderId?: number;
  sourceOrderNumber?: string;
  usedAt?: string;
  usedOrderId?: number;
};

export type CouponResult = {
  ok: boolean;
  code: string;
  type?: CouponType;
  label?: string;
  percent?: number;
  scope?: CouponScope;
  discount?: number;
  expiresAt?: string;
  reason?: string;
};

export const CUSTOMER_COUPONS_META = "tm_coupon_wallet";

function isExpired(expiresAt: unknown) {
  if (!expiresAt) return false;
  const time = new Date(String(expiresAt || "")).getTime();
  return !Number.isFinite(time) || time <= Date.now();
}

function safeParseCoupons(value: unknown): StoredCoupon[] {
  if (Array.isArray(value)) return value.filter(Boolean) as StoredCoupon[];
  if (typeof value !== "string" || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function normalizeCouponCode(value: unknown) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, "");
}

export function thankYouCouponCode(orderIdOrNumber: number | string): string {
  return `MAXIM${String(orderIdOrNumber || "").replace(/\D/g, "") || Date.now()}`;
}

export function activeStoredCoupon(coupon: StoredCoupon) {
  return coupon.status === "active" && !isExpired(coupon.expiresAt);
}

export function couponUsageText(coupon: Pick<StoredCoupon, "type" | "scope" | "expiresAt">) {
  if (coupon.type === "thankyou7") return "Platný na ďalšiu objednávku";
  if (coupon.expiresAt) return `Platí do ${new Date(coupon.expiresAt).toLocaleDateString("sk-SK")}`;
  return coupon.scope === "compatible" ? "Platný na kompatibilné tonery" : "Platný na celý sortiment";
}

export async function getBestAutoCoupon(customerId: number | undefined, cart: NormalizedCartItem[]): Promise<CouponResult | null> {
  if (!customerId || !cart.length) return null;

  const customer = await getWooCustomerById(customerId);
  if (!customer) return null;

  const candidates: CouponResult[] = [];
  const expectedWelcome = normalizeCouponCode(welcomeCouponCode(customerId));
  const welcomeUsed = String(getCustomerMeta(customer, "tm_welcome_discount_used") || "no").toLowerCase() === "yes";
  const welcomeExpires = String(getCustomerMeta(customer, "tm_welcome_discount_expires") || "");
  const welcomePercent = Number(getCustomerMeta(customer, "tm_welcome_discount_percent") || 5) || 5;
  if (!welcomeUsed && welcomeExpires && !isExpired(welcomeExpires)) {
    const discount = couponDiscount({ percent: welcomePercent, scope: "all" }, cart);
    if (discount > 0) candidates.push({ ok: true, code: expectedWelcome, type: "welcome5", label: `Uvítacia zľava ${welcomePercent} %`, percent: welcomePercent, scope: "all", discount, expiresAt: welcomeExpires });
  }

  const coupons = await getCustomerStoredCoupons(customerId);
  for (const coupon of coupons.filter(activeStoredCoupon)) {
    const discount = couponDiscount(coupon, cart);
    if (discount > 0) {
      candidates.push({ ok: true, code: coupon.code, type: coupon.type, label: coupon.label, percent: coupon.percent, scope: coupon.scope, discount, expiresAt: coupon.expiresAt });
    }
  }

  candidates.sort((a, b) => Number(b.discount || 0) - Number(a.discount || 0));
  const usage = couponUsageCheck();
  // Display and checkout must agree, including stale customer-wallet entries.
  for (const candidate of candidates) {
    const validated = await validateCheckoutCoupon(customerId, candidate.code, cart, usage);
    if (validated.ok) return validated;
  }
  return null;
}

export async function getCustomerStoredCoupons(customerId: number): Promise<StoredCoupon[]> {
  const customer = await getWooCustomerById(customerId);
  if (!customer) return [];
  const coupons = safeParseCoupons(getCustomerMeta(customer, CUSTOMER_COUPONS_META));
  let changed = false;
  const normalized = coupons.map((coupon) => {
    if (coupon.status === "active" && isExpired(coupon.expiresAt)) {
      changed = true;
      return { ...coupon, status: "expired" as CouponStatus };
    }
    return coupon;
  });
  if (changed) {
    await updateWooCustomer(customerId, { meta_data: [{ key: CUSTOMER_COUPONS_META, value: JSON.stringify(normalized) }] });
  }
  return normalized;
}

export async function getCustomerActiveCoupons(customerId: number): Promise<StoredCoupon[]> {
  const coupons = await getCustomerStoredCoupons(customerId);
  return coupons.filter(activeStoredCoupon);
}

export async function grantThankYouCoupon(customerId: number | undefined, orderId: number | string, orderNumber?: string | number) {
  if (!customerId || !orderId) return null;
  const customer = await getWooCustomerById(customerId);
  if (!customer) return null;

  const coupons = safeParseCoupons(getCustomerMeta(customer, CUSTOMER_COUPONS_META));
  const sourceOrderId = Number(orderId) || undefined;
  if (sourceOrderId && coupons.some((coupon) => Number(coupon.sourceOrderId || 0) === sourceOrderId && coupon.type === "thankyou7")) {
    return coupons.find((coupon) => Number(coupon.sourceOrderId || 0) === sourceOrderId && coupon.type === "thankyou7") || null;
  }

  const visibleNumber = String(orderNumber || orderId);
  const coupon: StoredCoupon = {
    code: thankYouCouponCode(visibleNumber),
    type: "thankyou7",
    label: "Zľava 7 % na kompatibilné tonery",
    percent: 7,
    scope: "compatible",
    status: "active",
    createdAt: new Date().toISOString(),
    sourceOrderId,
    sourceOrderNumber: visibleNumber,
  };

  const updated = [coupon, ...coupons].slice(0, 100);
  await updateWooCustomer(customerId, { meta_data: [{ key: CUSTOMER_COUPONS_META, value: JSON.stringify(updated) }] });
  await registerIssuedCoupon({ code: coupon.code, sourceOrderId: orderId, sourceOrderNumber: visibleNumber, customerId });
  return coupon;
}

function couponDiscount(coupon: Pick<StoredCoupon, "percent" | "scope">, cart: NormalizedCartItem[]) {
  return percentageCouponDiscount(cart, coupon.percent, coupon.scope);
}

function isGuestThankYouCouponCode(code: string) {
  return /^MAXIM\d{4,}$/.test(normalizeCouponCode(code));
}

function guestThankYouCouponResult(code: string, cart: NormalizedCartItem[]): CouponResult {
  const coupon = { percent: 7, scope: "compatible" as CouponScope };
  const discount = couponDiscount(coupon, cart);
  if (discount <= 0) {
    return { ok: false, code, reason: "Kupón platí iba na kompatibilné tonery." };
  }
  return {
    ok: true,
    code: normalizeCouponCode(code),
    type: "thankyou7",
    label: "Zľava 7 % na kompatibilné tonery",
    percent: 7,
    scope: "compatible",
    discount,
  };
}


function orderMeta(order: any, key: string) {
  return order?.meta_data?.find((meta: any) => meta?.key === key)?.value;
}

export function couponRedemptionCommitted(order: any): boolean {
  const status = String(order?.status || '').replace(/^wc-/, '').toLowerCase();
  const state = String(orderMeta(order, 'gopay_state') || '').toUpperCase();
  if (order?.date_paid || order?.date_paid_gmt || ['PAID', 'AUTHORIZED'].includes(state)
    || ['processing', 'completed', 'refunded'].includes(status)) return true;
  const payment = String(orderMeta(order, 'tm_payment_code') || order?.payment_method || '').toLowerCase();
  const online = state !== 'CONVERTED_TO_OFFLINE'
    && (/gopay|applepay|googlepay/.test(payment) || Boolean(orderMeta(order, 'gopay_payment_id')));
  // An unfinished gateway payment has not redeemed a coupon. Accepted offline
  // orders still redeem it, even while waiting for their bank transfer/COD.
  return !online && !['cancelled', 'canceled', 'failed', 'trash'].includes(status);
}

function couponUsageCheck() {
  let pending: Promise<any[]> | undefined;
  return async (code: string) => {
    pending ??= wooRequest<any[]>('/orders', { query: {
      per_page: 100, orderby: 'date', order: 'desc',
      _fields: 'status,date_paid,date_paid_gmt,payment_method,meta_data',
    } });
    const orders = await pending;
    if (!Array.isArray(orders)) throw new Error('Históriu použitia kupónu sa nepodarilo overiť.');
    const matching = orders.filter(order => normalizeCouponCode(orderMeta(order, 'tm_coupon_code')) === code);
    return { used: matching.some(couponRedemptionCommitted),
      unpaidGateway: matching.some(order => !couponRedemptionCommitted(order) &&
        (/gopay|applepay|googlepay/.test(String(orderMeta(order, 'tm_payment_code') || order?.payment_method || '')) || Boolean(orderMeta(order, 'gopay_payment_id')))) };
  };
}

export async function validateCheckoutCoupon(customerId: number | undefined, rawCode: unknown, cart: NormalizedCartItem[], usage = couponUsageCheck()): Promise<CouponResult> {
  const code = normalizeCouponCode(rawCode);
  if (!code) return { ok: false, code: "", reason: "Zadajte kód kupónu." };

  // Public Christmas campaign, valid for one calendar month in Slovakia.
  if (code === "VIANOCE") {
    const expiresAt = "2027-01-21T00:00:00+01:00";
    if (Date.now() < Date.parse("2026-12-21T00:00:00+01:00")) return { ok: false, code, reason: "Kupón ešte nie je platný." };
    if (isExpired(expiresAt)) return { ok: false, code, reason: "Kupón už expiroval." };
    const discount = couponDiscount({ percent: 10, scope: "all" }, cart);
    if (discount <= 0) return { ok: false, code, reason: "Kupón nie je možné použiť na prázdny košík." };
    return { ok: true, code, type: "marketing", label: "Vianočná zľava 10 %", percent: 10, scope: "all", discount, expiresAt };
  }

  // Explicit, time-limited campaign codes; never use the MAXIM guest fallback.
  const marketing = code === "ITWEB10" ? { percent: 10, scope: "compatible" as const, expiresAt: "2026-12-12T00:00:00+01:00" } : null;
  if (marketing) {
    if (isExpired(marketing.expiresAt)) return { ok: false, code, reason: "Kupón už expiroval." };
    // This campaign permits repeated redemptions until its expiry.
    const discount = couponDiscount(marketing, cart);
    if (discount <= 0) return { ok: false, code, reason: "Kupón platí iba na kompatibilné tonery." };
    return { ok: true, code, type: "marketing", label: "Predvianočná zľava 10 %", ...marketing, discount };
  }

  if (customerId) {
    const customer = await getWooCustomerById(customerId);
    if (!customer) return { ok: false, code, reason: "Zákaznícky účet sa nenašiel." };

    const expectedWelcome = normalizeCouponCode(welcomeCouponCode(customerId));
    if (code === expectedWelcome) {
      const expiresAt = String(getCustomerMeta(customer, "tm_welcome_discount_expires") || "");
      const used = String(getCustomerMeta(customer, "tm_welcome_discount_used") || "no").toLowerCase() === "yes";
      const percent = Number(getCustomerMeta(customer, "tm_welcome_discount_percent") || 5) || 5;
      if (!expiresAt || isExpired(expiresAt)) return { ok: false, code, reason: "Uvítací kupón už expiroval." };
      if (used) return { ok: false, code, reason: "Uvítací kupón už bol použitý." };
      const discount = couponDiscount({ percent, scope: "all" }, cart);
      if (discount <= 0) return { ok: false, code, reason: "Kupón nie je možné použiť na prázdny košík." };
      const validUntil = new Date(expiresAt).toLocaleDateString("sk-SK");
      return { ok: true, code, type: "welcome5", label: `Uvítacia zľava ${percent} % · platí do ${validUntil}`, percent, scope: "all", discount, expiresAt };
    }

    const coupons = await getCustomerStoredCoupons(customerId);
    const stored = coupons.find((item) => normalizeCouponCode(item.code) === code);
    if (stored) {
      if (stored.status === "used") return { ok: false, code, reason: "Kupón už bol použitý." };
      const issued = await getIssuedCoupon(code);
      if ((issued?.usedAt && issued.usedOrderId) || (await usage(code)).used) {
        return { ok: false, code, reason: "Kupón už bol použitý." };
      }
      if (!activeStoredCoupon(stored)) return { ok: false, code, reason: "Kupón už expiroval." };
      const discount = couponDiscount(stored, cart);
      if (discount <= 0) return { ok: false, code, reason: stored.scope === "compatible" ? "Kupón platí iba na kompatibilné tonery." : "Kupón nie je možné použiť na prázdny košík." };
      return { ok: true, code: stored.code, type: stored.type, label: stored.label, percent: stored.percent, scope: stored.scope, discount, expiresAt: stored.expiresAt };
    }
  }

  if (isGuestThankYouCouponCode(code)) {
    const issued = await getIssuedCoupon(code);
    if (!issued) {
      if ((await usage(code)).used) return { ok: false, code, reason: "Kupón už bol použitý." };
      return { ok: false, code, reason: "Neplatný alebo neznámy kupón." };
    }
    const history = await usage(code);
    // Older validation poisoned the registry with usedAt, without an order ID,
    // merely after finding an unpaid GoPay order. Recover only with that evidence.
    if (history.used || (issued.usedAt && (issued.usedOrderId || !history.unpaidGateway))) {
      return { ok: false, code, reason: "Kupón už bol použitý." };
    }
    return guestThankYouCouponResult(code, cart);
  }

  if (!customerId) return { ok: false, code, reason: "Neplatný alebo neznámy kupón." };
  return { ok: false, code, reason: "Neplatný alebo neznámy kupón." };
}

export async function markCouponUsed(customerId: number | undefined, coupon: CouponResult | undefined, orderId?: number | string) {
  if (!coupon?.ok || !coupon.type) return;
  // Shared VIANOCE code is not an individual wallet coupon.
  if (coupon.type === "marketing" && normalizeCouponCode(coupon.code) === "VIANOCE") return;
  if (coupon.type === "welcome5") {
    if (customerId) await updateWooCustomer(customerId, { meta_data: [{ key: "tm_welcome_discount_used", value: "yes" }] });
    return;
  }

  await markIssuedCouponUsed(coupon.code, orderId);
  if (!customerId) return;

  const customer = await getWooCustomerById(customerId);
  if (!customer) return;
  const coupons = safeParseCoupons(getCustomerMeta(customer, CUSTOMER_COUPONS_META));
  const code = normalizeCouponCode(coupon.code);
  const updated = coupons.map((item) => {
    if (normalizeCouponCode(item.code) !== code) return item;
    return { ...item, status: "used" as CouponStatus, usedAt: new Date().toISOString(), usedOrderId: Number(orderId) || item.usedOrderId };
  });
  await updateWooCustomer(customerId, { meta_data: [{ key: CUSTOMER_COUPONS_META, value: JSON.stringify(updated) }] });
}
