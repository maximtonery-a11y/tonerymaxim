import { isMaximGuaranteeVersion } from "./maxim-guarantee-copy.ts";
import { attributionMeta, type OrderAttribution } from "./order-attribution";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { TM_CACHE_ROOT } from './runtime-paths';
import { readSignedJson, writeSignedJson, TM_DATA_ROOT } from "./secure-persistence";
import { updateWooCustomer, wooRequest } from "./woo-client";
import { sendOrderAdminCopyEmail, sendOrderConfirmationEmail } from "./mail";
import { claimPaperReward, reserveLoyaltyDiscount } from "./loyalty";
import { grantThankYouCoupon, markCouponUsed, thankYouCouponCode, type CouponResult } from "./coupons";
import { registerIssuedCoupon } from "./coupon-registry";
import { CheckoutProfiler } from "./checkout-profiler";
import { reviewMeta } from "./review-invitations";
import { sendHeurekaVerifiedOrder } from "./heureka-verified";
import { withOrderIdempotency } from "./order-idempotency";
import { canClaimPaperReward } from "./loyalty-rules";
import { CALENDAR_SOURCE, calendarDiscountRate, calendarDiscountedUnitPrice } from "./calendar-catalog";
import { customerProfileUpdateFromOrder } from "./checkout-customer-rules";
import { calendarWooLineReference } from "./calendar-woo-line";
import { normalizeDpdPickup } from "./dpd-pickup.ts";
import { orderAvailabilityText, type OrderItemAvailability } from "./order-availability";
import { getWooPricingContext, WOO_GROSS_PRICE_CONTRACT } from './woo-pricing-contract';
import { checkoutGrossLines, grossVatTotals } from './checkout-vat';

export type NormalizedCartItem = {
  id: string;
  productId?: string | number;
  product_id?: string | number;
  sku: string;
  name: string;
  image?: string;
  price: number;
  qty: number;
  product_type_key?: string;
  product_type_label?: string;
  loyalty_reward?: boolean;
  source?: string;
  availability?: OrderItemAvailability;
  maxim_guarantee_version?: string;
};

export type CheckoutOrderSource = {
  attribution?: OrderAttribution;
  orderNumber: string;
  paymentId?: string;
  paymentState?: string;
  amountCents?: number;
  originalGoPayAmountCents?: number;
  originalGoPayTotal?: number;
  convertedPaymentFeeLineIds?: number[];
  lastGoPayState?: string;
  currency: string;
  cart: NormalizedCartItem[];
  billing: Record<string, any>;
  delivery: Record<string, any>;
  contact: Record<string, any>;
  orderNote?: string;
  shippingCode: string;
  shippingLabel: string;
  shippingPrice: number;
  paymentCode: string;
  paymentLabel: string;
  paymentPrice: number;
  exitDiscount?: number;
  exitArm?: "offer" | "control";
  loyaltyDiscount?: number;
  loyaltyPointsUsed?: number;
  loyaltyPaperPacks?: number;
  coupon?: CouponResult | null;
  originalSubtotal?: number;
  quantityDiscount?: number;
  subtotal: number;
  total: number;
  createdAt: string;
  termsAcceptedAt?: string;
  termsVersion?: string;
  reviewChoice?: import("./review-invitations").ReviewChoice;
  heurekaOptOut?: boolean;
  heurekaChoiceAt?: string;
  heurekaConsent?: boolean;
  heurekaConsentAt?: string;
  customerId?: number;
  wooOrderId?: number;
  wooOrderNumber?: string;
  processedAt?: string;
};

export type GoPayPayment = {
  id?: string | number;
  state?: string;
  order_number?: string;
  amount?: number;
  currency?: string;
};

const STORE_DIR = join(TM_DATA_ROOT, "gopay-orders");
const LEGACY_STORE_DIR = join(TM_CACHE_ROOT, 'gopay-orders');

function cleanKey(value: string) {
  return String(value || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
}

async function ensureStoreDir() {
  await mkdir(STORE_DIR, { recursive: true });
}

function storePath(paymentId: string) {
  return join(STORE_DIR, `${cleanKey(paymentId)}.json`);
}

function money(value: unknown) {
  const number = typeof value === "number" ? value : Number(String(value ?? "").replace(/\s/g, "").replace("€", "").replace(",", "."));
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : 0;
}

const VAT_RATE = 0.23;

function netFromGross(value: unknown) {
  return money(money(value) / (1 + VAT_RATE));
}

function digits(value: unknown) {
  return String(value || "").replace(/\D/g, "");
}

function isCompatibleDiscountItem(item: NormalizedCartItem) {
  const type = String(item.product_type_key || "").toLowerCase();
  const label = String(item.product_type_label || item.name || "").toLowerCase();
  return type === "compatible" || label.includes("kompatibil");
}

function discountRate(item: NormalizedCartItem) {
  if (String(item.source || "") === CALENDAR_SOURCE) return calendarDiscountRate(item.qty);
  if (!isCompatibleDiscountItem(item)) return 0;
  if (item.qty >= 4) return 0.25;
  if (item.qty >= 2) return 0.10;
  return 0;
}

function discountedLineTotal(item: NormalizedCartItem) {
  const original = money(item.price * item.qty);
  if (String(item.source || "") === CALENDAR_SOURCE) {
    return money(calendarDiscountedUnitPrice(item.price, item.qty) * item.qty);
  }
  const discount = money(original * discountRate(item));
  return money(Math.max(0, original - discount));
}

function splitName(firstName: unknown, lastName: unknown, fallbackName = "") {
  const first = String(firstName || "").trim();
  const last = String(lastName || "").trim();
  if (first || last) return { first, last };

  const parts = String(fallbackName || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { first: parts[0] || "", last: "" };
  return { first: parts.slice(0, -1).join(" "), last: parts.at(-1) || "" };
}

function addressFromOrder(source: CheckoutOrderSource, type: "billing" | "shipping") {
  const billing = source.billing || {};
  const delivery = source.delivery || {};
  const contact = source.contact || {};
  const different = Boolean(delivery.differentAddress);
  const base = type === "shipping" && different ? delivery : billing;
  const names = splitName(base.firstName, base.lastName, contact.name);

  return {
    first_name: names.first,
    last_name: names.last,
    company: String(billing.company || ""),
    address_1: String(base.address || base.street || ""),
    address_2: "",
    city: String(base.city || ""),
    state: "",
    postcode: digits(base.zip || base.postcode || ""),
    country: "SK",
    email: String((type === "billing" ? contact.email : delivery.email) || contact.email || ""),
    phone: String((type === "billing" ? contact.phone : delivery.phone) || contact.phone || ""),
  };
}

const PRODUCT_ID_CACHE = new Map<string, number>();
let STANDARD_TAX_RATE_ID: number | null = null;

async function resolveStandardTaxRateId() {
  if (STANDARD_TAX_RATE_ID !== null && STANDARD_TAX_RATE_ID > 0) return STANDARD_TAX_RATE_ID;

  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const rates = await wooRequest<any[]>("/taxes", { query: { per_page: 100 } });
      const preferred = (Array.isArray(rates) ? rates : []).find((rate: any) =>
        Number(rate?.rate) === 23 &&
        (!rate?.country || String(rate.country).toUpperCase() === "SK") &&
        (!rate?.class || String(rate.class) === "standard")
      ) || (Array.isArray(rates) ? rates : []).find((rate: any) => Number(rate?.rate) === 23);
      const rateId = Number(preferred?.id || 0);
      if (Number.isInteger(rateId) && rateId > 0) {
        STANDARD_TAX_RATE_ID = rateId;
        return rateId;
      }
      lastError = new Error("WooCommerce nevrátil aktívnu 23 % sadzbu DPH.");
    } catch (error) {
      lastError = error;
      console.error(`Woo tax rate lookup failed (attempt ${attempt}/3):`, (error as any)?.message || error);
    }
  }

  // Nulové ID sa nesmie uložiť do cache ani použiť na vytvorenie objednávky.
  // WooCommerce by vtedy mohol uložiť iba ceny bez DPH do natívneho order_total.
  throw new Error(`Objednávku nemožno bezpečne vytvoriť bez sadzby DPH: ${(lastError as any)?.message || lastError || "neznáma chyba"}`);
}

function numericProductId(item: NormalizedCartItem) {
  const raw = (item as any).product_id || (item as any).productId || item.id;
  const number = Number(raw);
  return Number.isInteger(number) && number > 0 ? number : 0;
}

async function resolveProductIdBySku(sku: string) {
  const cleanSku = String(sku || "").trim();
  if (!cleanSku) return 0;
  if (PRODUCT_ID_CACHE.has(cleanSku)) return PRODUCT_ID_CACHE.get(cleanSku) || 0;

  try {
    const products = await wooRequest<any[]>("/products", { query: { sku: cleanSku, per_page: 1 } });
    const id = Number(Array.isArray(products) && products[0]?.id ? products[0].id : 0);
    PRODUCT_ID_CACHE.set(cleanSku, Number.isInteger(id) && id > 0 ? id : 0);
    return PRODUCT_ID_CACHE.get(cleanSku) || 0;
  } catch (error) {
    console.error("Woo product lookup by SKU failed:", cleanSku, (error as any)?.message || error);
    PRODUCT_ID_CACHE.set(cleanSku, 0);
    return 0;
  }
}

async function lineItems(source: CheckoutOrderSource, taxRateId: number) {
  const lines = [];

  for (const item of source.cart) {
    const originalGross = money(item.price * item.qty);
    const finalGross = discountedLineTotal(item);
    const originalNet = netFromGross(originalGross);
    const finalNet = netFromGross(finalGross);
    const originalTax = money(originalGross - originalNet);
    const finalTax = money(finalGross - finalNet);
    const lineDiscountGross = money(originalGross - finalGross);
    const productId = String(item.source || "") === CALENDAR_SOURCE
      ? 0
      : numericProductId(item) || await resolveProductIdBySku(item.sku);

    const line: Record<string, any> = {
      name: item.name,
      quantity: item.qty,
      subtotal: originalNet.toFixed(2),
      subtotal_tax: originalTax.toFixed(2),
      total: finalNet.toFixed(2),
      total_tax: finalTax.toFixed(2),
      tax_status: "taxable",
      ...(taxRateId > 0 ? { taxes: [{ id: taxRateId, subtotal: originalTax.toFixed(2), total: finalTax.toFixed(2) }] } : {}),
      meta_data: [
        { key: "sku", value: item.sku || "" },
        { key: "product_type_key", value: item.product_type_key || "" },
        { key: "product_type_label", value: item.product_type_label || "" },
        { key: "tm_catalog_source", value: item.source || "tonerymaxim" },
        { key: "tm_gross_line_subtotal", value: originalGross.toFixed(2) },
        { key: "tm_gross_line_total", value: finalGross.toFixed(2) },
        { key: "tm_gross_line_discount", value: lineDiscountGross.toFixed(2) },
        { key: "tm_quantity_discount_rate", value: String(discountRate(item)) },
        { key: "tm_loyalty_reward", value: item.loyalty_reward === true ? "yes" : "no" },
        { key: "tm_availability", value: JSON.stringify(item.availability || null) },
        { key: "tm_availability_text", value: orderAvailabilityText(item) },
        ...(isMaximGuaranteeVersion(item.maxim_guarantee_version)
          ? [{ key: "tm_maxim_guarantee_version", value: item.maxim_guarantee_version }] : []),
      ],
    };

    if (productId > 0) {
      line.product_id = productId;
    } else {
      const calendarReference = calendarWooLineReference(item, CALENDAR_SOURCE);
      if (calendarReference) Object.assign(line, calendarReference);
      else if (!item.sku) throw new Error(`ID produktu alebo SKU je povinné: ${item.name}`);
    }

    lines.push(line);
  }

  return lines;
}


function pickupValue(pickup: any, keys: string[]) {
  for (const key of keys) {
    const value = pickup?.[key] ?? pickup?.raw?.[key] ?? pickup?.raw_result?.[key] ?? pickup?.data?.[key];
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return "";
}

function selectedPickup(source: CheckoutOrderSource) {
  const original = source.delivery?.pickup || {};
  const pickup = ["dpd_pickup", "dpd_box"].includes(source.shippingCode)
    ? { ...original, ...normalizeDpdPickup(original, source.shippingCode) } : original;
  const id = pickupValue(pickup, ["pickup_id", "id", "parcelshop_id", "parcelShopId", "parcel_shop_id", "pudo_id", "depot", "code"]);
  const name = pickupValue(pickup, ["pickup_name", "name", "title", "company", "parcelshop_name", "parcelShopName", "shop_name"]);
  const street = pickupValue(pickup, ["pickup_address", "street", "address", "addressText", "address1", "parcelshop_address", "pickupPointAddress"]);
  const city = pickupValue(pickup, ["pickup_city", "city", "town", "municipality"]);
  const postcode = pickupValue(pickup, ["pickup_zip", "zip", "zipCode", "postalcode", "postalCode", "postal_code", "postcode"]);
  const country = pickupValue(pickup, ["pickup_country", "country", "countrycode", "countryCode", "country_code"]) || "SK";
  const isLocker = /box|locker|bal[ií]komat|parcelocker/i.test(`${source.shippingCode} ${pickupValue(pickup, ["type", "name", "description"])} ${pickup?.isparcelocker || ""}`);

  return { id, name, street, city, postcode, country, isLocker, raw: pickup };
}

function pickupLabel(source: CheckoutOrderSource) {
  const p = selectedPickup(source);
  const parts = [p.name, p.street, [p.postcode, p.city].filter(Boolean).join(" ")].filter(Boolean);
  return parts.join(", ");
}

function shippingLine(source: CheckoutOrderSource, taxRateId = 0) {
  const p = selectedPickup(source);
  const carrier = source.shippingCode.startsWith("gls_") ? "gls" : source.shippingCode.startsWith("dpd_") ? "dpd" : "shipping";
  const isPickup = ["gls_pickup", "dpd_pickup", "dpd_box"].includes(source.shippingCode);
  const title = isPickup && pickupLabel(source) ? `${source.shippingLabel} – ${pickupLabel(source)}` : source.shippingLabel || "Doprava";

  const meta = [
    { key: "tm_shipping_code", value: source.shippingCode || "" },
    { key: "tm_shipping_pickup_id", value: p.id },
    { key: "tm_shipping_pickup_name", value: p.name },
    { key: "tm_shipping_pickup_street", value: p.street },
    { key: "tm_shipping_pickup_city", value: p.city },
    { key: "tm_shipping_pickup_postcode", value: p.postcode },
    { key: "tm_shipping_pickup_country", value: p.country },
  ];

  if (carrier === "gls") {
    meta.push(
      { key: "gls_pickup_id", value: p.id },
      { key: "_gls_pickup_id", value: p.id },
      { key: "gls_parcelshop_id", value: p.id },
      { key: "_gls_parcelshop_id", value: p.id },
      { key: "gls_parcelshop_name", value: p.name },
      { key: "gls_parcelshop_address", value: pickupLabel(source) },
    );
  }

  if (carrier === "dpd") {
    meta.push(
      { key: "dpd_pickup_id", value: p.id },
      { key: "_dpd_pickup_id", value: p.id },
      { key: "dpd_parcelshop_id", value: p.id },
      { key: "_dpd_parcelshop_id", value: p.id },
      { key: "dpd_pudo_id", value: p.id },
      { key: "_dpd_pudo_id", value: p.id },
      { key: "dpd_pickup_type", value: p.isLocker ? "box" : "pickup" },
      { key: "dpd_pickup_address", value: pickupLabel(source) },
    );
  }

  const gross = money(source.shippingPrice);
  const net = netFromGross(gross);
  const tax = money(gross - net);

  return {
    method_id: source.shippingCode || "shipping",
    method_title: title,
    total: net.toFixed(2),
    total_tax: tax.toFixed(2),
    ...(taxRateId > 0 ? { taxes: [{ id: taxRateId, total: tax.toFixed(2) }] } : {}),
    meta_data: [
      ...meta,
      { key: "tm_gross_shipping_total", value: gross.toFixed(2) },
    ].filter((item) => item.value !== undefined && item.value !== null && String(item.value).trim() !== ""),
  };
}

function orderSnapshot(source: CheckoutOrderSource, paymentTitle: string) {
  return {
    version: 2,
    termsVersion: source.termsVersion || "",
    orderNumber: source.orderNumber,
    currency: source.currency || "EUR",
    originalSubtotal: money(source.originalSubtotal),
    quantityDiscount: money(source.quantityDiscount),
    subtotal: money(source.subtotal),
    couponDiscount: money(money(source.coupon?.discount) + money(source.exitDiscount)),
    couponCode: String(source.coupon?.code || ""),
    couponLabel: source.exitDiscount ? (source.coupon?.discount ? "Kupón a zľava na dokončenie nákupu" : "Zľava na dokončenie nákupu") : String(source.coupon?.label || "Kupónová zľava"),
    loyaltyDiscount: money(source.loyaltyDiscount),
    loyaltyPointsUsed: Number(source.loyaltyPointsUsed || 0),
    shippingPrice: money(source.shippingPrice),
    shippingLabel: source.shippingLabel || "",
    paymentPrice: money(source.paymentPrice),
    paymentCode: source.paymentCode || "",
    paymentLabel: paymentTitle || source.paymentLabel || "",
    total: money(source.total),
    billing: source.billing || {},
    delivery: ["dpd_pickup", "dpd_box"].includes(source.shippingCode)
      ? { ...source.delivery, pickup: selectedPickup(source).raw } : source.delivery || {},
    contact: source.contact || {},
    orderNote: source.orderNote || "",
    reviewChoice: source.reviewChoice,
    heurekaOptOut: source.heurekaOptOut,
    heurekaChoiceAt: source.heurekaChoiceAt,
    heurekaConsent: source.heurekaConsent === true,
    heurekaConsentAt: source.heurekaConsentAt || "",
    items: source.cart.map((item) => ({
      name: item.name,
      sku: item.sku,
      qty: item.qty,
      unitGross: money(item.price),
      availability: item.availability,
      ...(isMaximGuaranteeVersion(item.maxim_guarantee_version) ? { maxim_guarantee_version: item.maxim_guarantee_version } : {}),
      originalGross: money(item.price * item.qty),
      discountRate: discountRate(item),
      discountGross: money(item.price * item.qty - discountedLineTotal(item)),
      totalGross: discountedLineTotal(item),
    })),
  };
}

function orderMeta(source: CheckoutOrderSource, paymentId: string, isCompany: boolean, payment: ReturnType<typeof wooPaymentMethod>) {
  const p = selectedPickup(source);
  const pickupText = pickupLabel(source);
  const meta = [
    { key: "source", value: "tonerymaxim" },
    { key: "sales_channel", value: "tonerymaxim" },
    ...attributionMeta(source.attribution),
    { key: "created_via", value: source.paymentCode === "gopay" ? "tonerymaxim_astro_gopay" : "tonerymaxim_astro_checkout" },
    { key: "tm_order_number", value: source.orderNumber || "" },
    { key: "gopay_payment_id", value: paymentId },
    { key: "gopay_order_number", value: source.orderNumber || "" },
    { key: "gopay_state", value: String(source.paymentState || "") },
    { key: "tm_payment_amount_cents", value: String(source.amountCents || "") },
    { key: "tm_payment_code", value: source.paymentCode || "" },
    { key: "tm_payment_title", value: payment.title || source.paymentLabel || "" },
    // Fronta stavových e-mailov musí poznať východiskový stav už pri vytvorení.
    // Inak prvú skutočnú zmenu iba inicializuje a zákazníkovi nič neodošle.
    { key: "_tm_email_queue_observed_status", value: payment.status },
    { key: "tm_loyalty_discount", value: money(source.loyaltyDiscount).toFixed(2) },
        { key: "tm_loyalty_points_used", value: String(source.loyaltyPointsUsed || "") },
    { key: "tm_loyalty_paper_packs", value: String(source.loyaltyPaperPacks || "") },
    ...(source.exitArm ? [{ key: "tm_cart_exit_v1_arm", value: source.exitArm }] : []),
    ...(source.exitDiscount ? [{ key: "tm_cart_exit_discount", value: money(source.exitDiscount).toFixed(2) }] : []),
    { key: "tm_coupon_code", value: String(source.coupon?.code || "") },
    { key: "tm_coupon_type", value: String(source.coupon?.type || "") },
    { key: "tm_coupon_discount", value: money(source.coupon?.discount).toFixed(2) },
    { key: "tm_quantity_discount", value: money(source.quantityDiscount).toFixed(2) },
    { key: "tm_original_subtotal", value: money(source.originalSubtotal).toFixed(2) },
    { key: "tm_order_total_gross", value: money(source.total).toFixed(2) },
    { key: "tm_shipping_code", value: source.shippingCode || "" },
    { key: "tm_shipping_title", value: source.shippingLabel || "" },
    { key: "tm_company_order", value: isCompany ? "1" : "0" },
    { key: "tm_ico", value: String(source.billing?.ico || "") },
    { key: "tm_dic", value: String(source.billing?.dic || "") },
    { key: "tm_ic_dph", value: String(source.billing?.icDph || source.billing?.ic_dph || "") },
    { key: "billing_ico", value: String(source.billing?.ico || "") },
    { key: "_billing_ico", value: String(source.billing?.ico || "") },
    { key: "billing_dic", value: String(source.billing?.dic || "") },
    { key: "_billing_dic", value: String(source.billing?.dic || "") },
    { key: "billing_ic_dph", value: String(source.billing?.icDph || source.billing?.ic_dph || "") },
    { key: "_billing_ic_dph", value: String(source.billing?.icDph || source.billing?.ic_dph || "") },
    { key: "tm_customer_email", value: String(source.contact?.email || source.billing?.email || "") },
    { key: "tm_customer_note", value: String(source.orderNote || "") },
    { key: "tm_terms_accepted", value: source.termsAcceptedAt ? "1" : "0" },
    { key: "tm_terms_accepted_at", value: String(source.termsAcceptedAt || "") },
    { key: "tm_terms_version", value: String(source.termsVersion || "") },
    ...reviewMeta(source.reviewChoice, String(source.contact?.email || "")),
    ...(typeof source.heurekaOptOut === "boolean" ? [
      { key: "tm_heureka_opt_out", value: source.heurekaOptOut ? "1" : "0" },
      { key: "tm_heureka_choice_at", value: source.heurekaChoiceAt || "" },
      ...(source.heurekaOptOut ? [{ key: "tm_heureka_status", value: "declined" }] : []),
    ] : []),
    { key: "tm_heureka_consent", value: source.heurekaConsent === true ? "1" : "0" },
    { key: "tm_heureka_consent_at", value: String(source.heurekaConsentAt || "") },
    { key: "tm_shipping_pickup", value: JSON.stringify(p.raw) },
    { key: "tm_shipping_pickup_id", value: p.id },
    { key: "tm_shipping_pickup_text", value: pickupText },
  ];

  if (source.shippingCode.startsWith("gls_")) {
    meta.push(
      { key: "gls_pickup_id", value: p.id },
      { key: "_gls_pickup_id", value: p.id },
      { key: "gls_parcelshop_id", value: p.id },
      { key: "_gls_parcelshop_id", value: p.id },
    );
  }

  if (source.shippingCode.startsWith("dpd_")) {
    meta.push(
      { key: "dpd_pickup_id", value: p.id },
      { key: "_dpd_pickup_id", value: p.id },
      { key: "dpd_parcelshop_id", value: p.id },
      { key: "_dpd_parcelshop_id", value: p.id },
      { key: "dpd_pudo_id", value: p.id },
      { key: "_dpd_pudo_id", value: p.id },
    );
    if (["dpd_pickup", "dpd_box"].includes(source.shippingCode)) {
      meta.push(
        { key: "tm_shipping_pickup_name", value: p.name },
        { key: "tm_shipping_pickup_street", value: p.street },
        { key: "tm_shipping_pickup_city", value: p.city },
        { key: "tm_shipping_pickup_postcode", value: p.postcode },
        { key: "tm_shipping_pickup_country", value: p.country },
        { key: "tm_shipping_carrier", value: "DPD" },
        { key: "tm_shipping_pickup_type", value: p.isLocker ? "box" : "pickup" },
      );
    }
  }

  const snapshot = orderSnapshot(source, payment.title);
  meta.push({ key: "tm_order_snapshot", value: JSON.stringify(snapshot) });
  return meta.filter((item) => item.value !== undefined && item.value !== null && String(item.value).trim() !== "");
}

function feeLines(source: CheckoutOrderSource, taxRateId = 0) {
  const fees: Array<{
    name: string;
    total: string;
    total_tax: string;
    tax_status: string;
    taxes?: Array<{ id: number; total: string }>;
    meta_data: Array<{ key: string; value: string }>;
  }> = [];

  const addGrossFee = (name: string, grossValue: number) => {
    const gross = money(grossValue);
    const sign = gross < 0 ? -1 : 1;
    const absNet = netFromGross(Math.abs(gross));
    const net = money(absNet * sign);
    const tax = money((Math.abs(gross) - absNet) * sign);
    fees.push({
      name,
      total: net.toFixed(2),
      total_tax: tax.toFixed(2),
      tax_status: "taxable",
      ...(taxRateId > 0 ? { taxes: [{ id: taxRateId, total: tax.toFixed(2) }] } : {}),
      meta_data: [{ key: "tm_gross_fee_total", value: gross.toFixed(2) }],
    });
  };

  if (money(source.coupon?.discount) > 0) {
    addGrossFee(source.coupon?.label || `Kupón ${source.coupon?.code || ""}`.trim(), -money(source.coupon?.discount));
  }
  if (source.exitDiscount) addGrossFee("Zľava na dokončenie nákupu", -money(source.exitDiscount));
  if (money(source.loyaltyDiscount) > 0) {
    addGrossFee("Vernostná zľava", -money(source.loyaltyDiscount));
  }
  if (source.paymentPrice > 0) {
    addGrossFee(source.paymentLabel, money(source.paymentPrice));
  }
  return fees;
}

function verifyNativePricing(order: any, source: CheckoutOrderSource) {
  const expected = grossVatTotals(checkoutGrossLines(source));
  if (money(source.total) !== expected.gross || !/^\d+(?:\.\d+)?$/.test(String(order?.total)) || !/^\d+(?:\.\d+)?$/.test(String(order?.total_tax))
    || money(order.total) !== expected.gross || money(order.total_tax) !== expected.tax) {
    throw new Error(`Objednávka ${source.orderNumber}: nesúhlasí overená suma alebo DPH. Kontaktujte nás, prosím.`);
  }
}


function wooPaymentMethod(source: CheckoutOrderSource) {
  switch (source.paymentCode) {
    case "cod":
      return { method: "cod", title: "Dobierka", status: "processing", paid: false };
    case "bank_prepaid":
      return { method: "bacs", title: "Platba prevodom vopred", status: "on-hold", paid: false };
    case "invoice_org":
      return { method: "invoice_org", title: "Prevodný príkaz pre organizácie a firmy", status: "processing", paid: false };
    case "gopay":
    case "applepay":
    case "googlepay": {
      const state = String(source.paymentState || "").toUpperCase();
      const paid = state === "PAID" || state === "AUTHORIZED";
      return {
        method: "gopay",
        title: source.paymentLabel || "GoPay",
        status: paid ? "processing" : "pending",
        paid,
      };
    }
    default:
      return { method: "gopay", title: source.paymentLabel || "GoPay", status: "pending", paid: false };
  }
}

type WooOrderCreationResult = {
  created: boolean;
  orderId: number;
  orderNumber: string;
  raw?: any;
};

function wooMetaValue(order: any, key: string): string {
  const item = (Array.isArray(order?.meta_data) ? order.meta_data : [])
    .find((meta: any) => String(meta?.key || "") === key);
  return String(item?.value || "");
}

async function findExistingWooOrder(source: CheckoutOrderSource): Promise<any | null> {
  const tmOrderNumber = String(source.orderNumber || "").trim();
  const paymentId = String(source.paymentId || "").trim();
  if (!tmOrderNumber && !paymentId) return null;

  // Poistka pre prípad, že Woo objednávka vznikla, ale server sa reštartoval
  // skôr, než sa jej ID stihlo uložiť do lokálneho idempotentného záznamu.
  // Woo creates the record after checkout. Allow a day for clock differences;
  // older queue entries without a timestamp can still be reconciled in full.
  const submitted = Date.parse(source.createdAt);
  const after = Number.isFinite(submitted) ? new Date(Math.min(submitted, Date.now()) - 86_400_000).toISOString() : undefined;
  const pageSize = 100;
  let previousId: number | undefined;
  for (let offset = 0; ; offset += pageSize - 1) {
    const orders = await wooRequest<any[]>("/orders", { cache: 'no-store', query: {
      after, dates_are_gmt: 'true', orderby: 'id', order: 'asc', per_page: pageSize, offset,
      _fields: 'id,number,total,total_tax,transaction_id,meta_data',
      include_meta: 'tm_order_number,gopay_order_number,gopay_payment_id,tm_price_contract',
    } });
    // New IDs append at the end. The one overlapping ID detects an offset
    // shift or ignored pagination before we can create a duplicate order.
    if (!Array.isArray(orders) || (previousId !== undefined && Number(orders[0]?.id) !== previousId)) {
      throw new Error('Zoznam Woo objednávok sa nepodarilo spoľahlivo overiť.');
    }
    const existing = orders.find(order => {
      const storedNumber = wooMetaValue(order, 'tm_order_number') || wooMetaValue(order, 'gopay_order_number');
      const storedPayment = String(order?.transaction_id || '') || wooMetaValue(order, 'gopay_payment_id');
      return (tmOrderNumber && storedNumber === tmOrderNumber) || (paymentId && storedPayment === paymentId);
    });
    if (existing) return existing;
    if (orders.length < pageSize) return null;
    const lastId = Number(orders.at(-1)?.id);
    if (!Number.isSafeInteger(lastId) || lastId <= (previousId ?? 0)) {
      throw new Error('Poradie Woo objednávok sa nepodarilo spoľahlivo overiť.');
    }
    previousId = lastId;
  }
}

async function ensurePaperRewardClaim(source: CheckoutOrderSource, orderId: number | string, profiler?: CheckoutProfiler) {
  const customerId = Number(source.customerId || 0);
  const expectedPacks = Math.max(0, Math.floor(Number(source.loyaltyPaperPacks || 0)));
  if (customerId < 1 || expectedPacks < 1 || !orderId) return;
  // Pri GoPay objednávka vo Woo vzniká už v stave pending. Odmenu spotrebujeme
  // až po potvrdenej platbe, nie po opustenej alebo zamietnutej platbe.
  if (!canClaimPaperReward(source.paymentCode, source.paymentState)) return;
  const run = () => claimPaperReward(customerId, orderId, expectedPacks);
  const rewardClaim = profiler
    ? await profiler.measure("loyalty-paper-claim", run)
    : await run();
  if (rewardClaim.claimed !== expectedPacks) {
    throw new Error("Papierovú vernostnú odmenu sa nepodarilo bezpečne priradiť k objednávke.");
  }
}

async function finalizeCheckoutBenefits(
  source: CheckoutOrderSource,
  orderId: number | string,
  visibleOrderNumber: string,
  profiler?: CheckoutProfiler,
) {
  if (!orderId || !canClaimPaperReward(source.paymentCode, source.paymentState)) return;
  const measured = async <T>(name: string, work: () => Promise<T>): Promise<T> => profiler
    ? profiler.measure(name, work)
    : work();

  if (source.coupon?.ok) {
    await measured("coupon-mark-used", () => markCouponUsed(Number(source.customerId) || undefined, source.coupon || undefined, orderId))
      .catch((error) => console.error("Coupon used meta error:", error?.message || error));
  }

  const rewardCode = thankYouCouponCode(visibleOrderNumber);
  await measured("coupon-register-thank-you", () => registerIssuedCoupon({
    code: rewardCode,
    sourceOrderId: orderId,
    sourceOrderNumber: visibleOrderNumber,
    customerId: Number(source.customerId) || undefined,
  })).catch((error) => console.error("Thank you coupon registry error:", error?.message || error));

  if (Number(source.customerId || 0) > 0) {
    await measured("coupon-grant-thank-you", () => grantThankYouCoupon(Number(source.customerId), orderId, visibleOrderNumber))
      .catch((error) => console.error("Thank you coupon grant error:", error?.message || error));
  }

  if (Number(source.customerId || 0) > 0 && money(source.loyaltyDiscount) > 0) {
    const used = await measured("loyalty-reserve", () => reserveLoyaltyDiscount(Number(source.customerId), orderId, source.loyaltyDiscount)).catch((error) => {
      console.error("Loyalty discount reserve error:", error?.message || error);
      return { discount: 0, pointsUsed: 0 };
    });
    if (used.pointsUsed > 0) {
      await measured("woo-update-loyalty-meta", () => wooRequest<any>(`/orders/${orderId}`, {
        method: "PUT",
        body: { meta_data: [
          { key: "tm_loyalty_discount", value: used.discount.toFixed(2) },
          { key: "tm_loyalty_points_used", value: String(used.pointsUsed) },
        ] },
      })).catch((error) => console.error("Woo loyalty meta update error:", error?.message || error));
    }
  }
}

async function createWooOrderFromCheckoutInternal(source: CheckoutOrderSource, options: {
  gopayPayment?: GoPayPayment;
  customerNote?: string;
  waitForEmail?: boolean;
  sendConfirmationEmail?: boolean;
} = {}) {
  const profiler = new CheckoutProfiler("woo-order", { orderNumber: source.orderNumber, paymentCode: source.paymentCode });
  const billing = addressFromOrder(source, "billing");
  const shipping = addressFromOrder(source, "shipping");
  profiler.mark("prepare-addresses");
  const isCompany = Boolean(source.billing?.company || source.billing?.ico || source.billing?.dic || source.billing?.icDph);
  const payment = wooPaymentMethod(source);
  const paymentId = String(options.gopayPayment?.id || source.paymentId || "");

  const customerEmail = String(source.contact?.email || source.billing?.email || billing.email || "").trim();
  const customerId = Number(source.customerId || 0);
  const billingForCreate = {
    ...billing,
    email: customerEmail || billing.email || "",
  };

  const expectedPricing = grossVatTotals(checkoutGrossLines(source));
  if (expectedPricing.gross !== money(source.total)) throw new Error('Nesúhlasí celková suma objednávky.');
  const pricing = await profiler.measure("woo-tax-rate-resolve", () => getWooPricingContext());
  const taxRateId = pricing.rate_id;
  const lineItemsPayload = await profiler.measure("woo-line-items-resolve", () => lineItems(source, taxRateId));
  const shippingPayload = shippingLine(source, taxRateId);
  const feePayload = feeLines(source, taxRateId);

  const order = await profiler.measure("woo-post-order", () => wooRequest<any>("/orders", {
    method: "POST",
    body: {
      status: payment.status,
      set_paid: payment.paid,
      currency: source.currency || String(options.gopayPayment?.currency || "EUR"),
      payment_method: payment.method,
      payment_method_title: payment.title,
      transaction_id: paymentId || undefined,
      customer_id: customerId > 0 ? customerId : undefined,
      customer_note: String(source.orderNote || ""),
      billing: billingForCreate,
      shipping,
      line_items: lineItemsPayload,
      shipping_lines: [shippingPayload],
      fee_lines: feePayload,
      meta_data: [...orderMeta({ ...source, paymentState: String(options.gopayPayment?.state || source.paymentState || "") }, paymentId, isCompany, payment),
        { key: 'tm_price_contract', value: WOO_GROSS_PRICE_CONTRACT }],
    },
  }));

  verifyNativePricing(order, source);

  if (customerId > 0) {
    await profiler.measure("woo-update-customer-address", () =>
      updateWooCustomer(customerId, customerProfileUpdateFromOrder(source)),
    ).catch((error) => console.error("Woo customer address update error:", error?.message || error));
  }

  const rewardSource = {
    ...source,
    paymentState: String(options.gopayPayment?.state || source.paymentState || ""),
  };
  await finalizeCheckoutBenefits(
    rewardSource,
    order.id,
    String(source.orderNumber || order.number || order.id),
    profiler,
  );
  await ensurePaperRewardClaim(rewardSource, order.id, profiler).catch((error) => {
    throw new Error(`Papierovú vernostnú odmenu sa nepodarilo zaevidovať: ${error?.message || error}`);
  });

  if (customerEmail && (source.heurekaOptOut === false || source.heurekaConsent === true)) {
    const heureka = await profiler.measure("heureka-verified-order", () => sendHeurekaVerifiedOrder(source, Number(order?.id || 0))).catch(() => {
      // Transport failures may include the full URL with the survey key and address.
      console.error("Heureka Overené zákazníkmi request failed");
      return { sent: false, reason: "request-failed" } as const;
    });
    await wooRequest<any>(`/orders/${order.id}`, {
      method: "PUT",
      body: {
        meta_data: [
          { key: "tm_heureka_sent", value: heureka.sent ? "1" : "0" },
          { key: "tm_heureka_sent_at", value: heureka.sent ? heureka.sentAt : "" },
          { key: "tm_heureka_status", value: heureka.sent ? "sent" : heureka.reason },
        ],
      },
    }).catch((error) => console.error("Woo Heureka meta update error:", error?.message || error));
  }

  if (customerEmail && options.sendConfirmationEmail !== false) {
    const emailPromise = sendOrderConfirmationEmail({
      to: customerEmail,
      orderNumber: source.orderNumber,
      source,
      paymentTitle: payment.title,
      shippingTitle: shippingPayload.method_title,
    });
    const adminCopyPromise = sendOrderAdminCopyEmail({
      orderNumber: source.orderNumber,
      source,
      paymentTitle: payment.title,
      shippingTitle: shippingPayload.method_title,
    });

    if (options.waitForEmail) {
      await profiler.measure("order-email-send", () => emailPromise).catch((error) => console.error("ToneryMaxim customer order email error:", error?.message || error));
      await profiler.measure("order-admin-copy-send", () => adminCopyPromise).catch((error) => console.error("ToneryMaxim admin order copy error:", error?.message || error));
    } else {
      profiler.mark("email-dispatch-started");
      emailPromise.catch((error) => console.error("ToneryMaxim customer order email error:", error?.message || error));
      adminCopyPromise.catch((error) => console.error("ToneryMaxim admin order copy error:", error?.message || error));
    }
  }

  profiler.done({ orderId: order?.id, orderNumber: order?.number || order?.id });

  return {
    created: true,
    orderId: Number(order.id),
    orderNumber: String(order.number || order.id || ""),
    raw: order,
  };
}

export async function createWooOrderFromCheckout(source: CheckoutOrderSource, options: {
  gopayPayment?: GoPayPayment;
  customerNote?: string;
  waitForEmail?: boolean;
  sendConfirmationEmail?: boolean;
} = {}): Promise<WooOrderCreationResult> {
  const key = `woo-order-${source.orderNumber || source.paymentId || "unknown"}`;
  const result = await withOrderIdempotency(key, async () => {
    const existing = await findExistingWooOrder(source);
    if (existing?.id) {
      if (wooMetaValue(existing, 'tm_price_contract') === WOO_GROSS_PRICE_CONTRACT) verifyNativePricing(existing, source);
      await ensurePaperRewardClaim(source, existing.id);
      return {
        ok: true,
        status: 200,
        payload: {
          created: false,
          orderId: Number(existing.id),
          orderNumber: String(existing.number || existing.id),
        },
        createdAt: new Date().toISOString(),
      };
    }

    const created = await createWooOrderFromCheckoutInternal(source, options);
    return {
      ok: true,
      status: 201,
      payload: {
        created: true,
        orderId: created.orderId,
        orderNumber: created.orderNumber,
      },
      createdAt: new Date().toISOString(),
    };
  });

  return {
    created: Boolean(result.payload.created),
    orderId: Number(result.payload.orderId || 0),
    orderNumber: String(result.payload.orderNumber || ""),
  };
}

export async function savePendingGoPayOrder(source: CheckoutOrderSource) {
  if (!source.paymentId) throw new Error("Chýba GoPay paymentId pre uloženie objednávky.");
  await ensureStoreDir();
  await writeSignedJson(storePath(source.paymentId), source);
  return source;
}

export async function readPendingGoPayOrder(paymentId: string): Promise<CheckoutOrderSource | null> {
  if (!paymentId) return null;
  const path = storePath(paymentId);
  const value = await readSignedJson<CheckoutOrderSource>(path);
  if (value) return value;

  // Jednorazová bezpečná migrácia starších nepodpísaných dát.
  const legacyPath = join(LEGACY_STORE_DIR, `${cleanKey(paymentId)}.json`);
  try {
    const { readFile, unlink } = await import("node:fs/promises");
    const legacy = JSON.parse(await readFile(legacyPath, "utf8")) as CheckoutOrderSource;
    if (String(legacy?.paymentId || "") === String(paymentId)) {
      await writeSignedJson(path, legacy);
      await unlink(legacyPath).catch(() => undefined);
      return legacy;
    }
  } catch { /* no legacy record */ }

  return null;
}

export async function updateWooOrderPayment(source: CheckoutOrderSource, orderId: number) {
  if (!Number.isInteger(orderId) || orderId <= 0) throw new Error("Chýba WooCommerce objednávka pre zmenu platby.");
  const current = await wooRequest<any>(`/orders/${orderId}`);
  const grossContract = wooMetaValue(current, 'tm_price_contract') === WOO_GROSS_PRICE_CONTRACT;
  const payment = wooPaymentMethod(source);
  const taxRateId = source.paymentPrice > 0 ? (grossContract ? (await getWooPricingContext()).rate_id : await resolveStandardTaxRateId()) : 0;
  const paymentFee = source.paymentPrice > 0
    ? feeLines({ ...source, coupon: null, loyaltyDiscount: 0 }, taxRateId).find((line) => line.name === source.paymentLabel)
    : null;

  if (paymentFee) {
    paymentFee.meta_data.push({ key: "tm_payment_fee", value: "1" });
  }

  const updated = await wooRequest<any>(`/orders/${orderId}`, {
    method: "PUT",
    body: {
      status: payment.status,
      set_paid: false,
      payment_method: payment.method,
      payment_method_title: payment.title,
      transaction_id: "",
      ...(paymentFee ? { fee_lines: [paymentFee] } : {}),
      meta_data: [
        ...(grossContract ? [{ key: 'tm_price_contract', value: WOO_GROSS_PRICE_CONTRACT }] : []),
        { key: "tm_payment_code", value: source.paymentCode },
        { key: "tm_payment_title", value: payment.title },
        { key: "tm_payment_amount_cents", value: String(source.amountCents || "") },
        { key: "tm_order_total_gross", value: money(source.total).toFixed(2) },
        // Stavový e-mail číta tento snapshot prednostne pred Woo poliami.
        // Pri zmene z GoPay na dobierku/prevod preto musí dostať aktuálnu
        // platbu, poplatok aj celkovú sumu pôvodnej objednávky.
        { key: "tm_order_snapshot", value: JSON.stringify(orderSnapshot(source, payment.title)) },
        { key: "gopay_state", value: "CONVERTED_TO_OFFLINE" },
        { key: "tm_gopay_converted_at", value: new Date().toISOString() },
      ],
    },
  });

  if (grossContract) verifyNativePricing(updated, source);

  return {
    orderId: Number(updated?.id || orderId),
    orderNumber: String(updated?.number || source.orderNumber),
    paymentFeeLineIds: Array.isArray(updated?.fee_lines)
      ? updated.fee_lines
          .filter((line: any) => Array.isArray(line?.meta_data) && line.meta_data.some((meta: any) => meta?.key === "tm_payment_fee" && String(meta?.value) === "1"))
          .map((line: any) => Number(line?.id || 0))
          .filter((id: number) => id > 0)
      : [],
  };
}

async function markWooGoPayOrderPaid(source: CheckoutOrderSource, payment: GoPayPayment) {
  const orderId = Number(source.wooOrderId || 0);
  if (!orderId) return null;

  const paymentId = String(payment?.id || source.paymentId || "");
  const convertedFromOffline = String(source.paymentState || "").toUpperCase() === "CONVERTED_TO_OFFLINE";
  const current = convertedFromOffline ? await wooRequest<any>(`/orders/${orderId}`) : null;
  const grossContract = wooMetaValue(current, 'tm_price_contract') === WOO_GROSS_PRICE_CONTRACT;
  const pricingSource: CheckoutOrderSource = convertedFromOffline ? { ...source, paymentCode: 'gopay', paymentLabel: 'GoPay', paymentPrice: 0,
    total: Number(source.originalGoPayTotal || source.total || 0), amountCents: Number(source.originalGoPayAmountCents || source.amountCents || 0) } : source;
  const convertedFeeLines = convertedFromOffline && Array.isArray(source.convertedPaymentFeeLineIds)
    ? source.convertedPaymentFeeLineIds.map((id) => ({ id, total: "0.00", total_tax: "0.00",
      ...(grossContract ? { meta_data: [{ key: 'tm_gross_fee_total', value: '0.00' }] } : {}) }))
    : [];
  const updated = await wooRequest<any>(`/orders/${orderId}`, {
    method: "PUT",
    body: {
      status: "processing",
      set_paid: true,
      transaction_id: paymentId || undefined,
      ...(convertedFromOffline ? {
        payment_method: "gopay",
        payment_method_title: "GoPay",
        ...(convertedFeeLines.length ? { fee_lines: convertedFeeLines } : {}),
      } : {}),
      meta_data: [
        ...(grossContract ? [
          { key: 'tm_price_contract', value: WOO_GROSS_PRICE_CONTRACT },
          { key: 'tm_order_total_gross', value: money(pricingSource.total).toFixed(2) },
          { key: 'tm_payment_title', value: 'GoPay' },
          { key: 'tm_payment_amount_cents', value: String(pricingSource.amountCents || '') },
          { key: 'tm_order_snapshot', value: JSON.stringify(orderSnapshot(pricingSource, 'GoPay')) },
        ] : []),
        { key: "gopay_payment_id", value: paymentId },
        { key: "gopay_state", value: String(payment?.state || "PAID") },
        { key: "tm_payment_paid_at", value: new Date().toISOString() },
        ...(convertedFromOffline ? [
          { key: "tm_payment_code", value: "gopay" },
          { key: "tm_late_gopay_after_offline_conversion", value: "1" },
        ] : []),
      ],
    },
  });

  if (wooMetaValue(updated, 'tm_price_contract') === WOO_GROSS_PRICE_CONTRACT) verifyNativePricing(updated, pricingSource);

  return {
    created: false,
    orderId: Number(updated?.id || orderId),
    orderNumber: String(updated?.number || source.wooOrderNumber || orderId),
  };
}

const GOPAY_PROCESS_LOCKS = new Map<string, Promise<{ created: boolean; orderId: number; orderNumber: string }>>();

async function processPaidGoPayOrderInternal(payment: GoPayPayment) {
  const paymentId = String(payment?.id || "");
  if (!paymentId) throw new Error("Chýba ID GoPay platby.");

  const source = await readPendingGoPayOrder(paymentId);
  if (!source) throw new Error(`Nenájdené uložené dáta objednávky pre GoPay platbu ${paymentId}.`);
  const convertedFromOffline = String(source.paymentState || "").toUpperCase() === "CONVERTED_TO_OFFLINE";
  const paidSource: CheckoutOrderSource = convertedFromOffline ? {
    ...source,
    paymentCode: "gopay",
    paymentLabel: "GoPay",
    paymentPrice: 0,
    total: Number(source.originalGoPayTotal || source.total || 0),
    amountCents: Number(source.originalGoPayAmountCents || source.amountCents || 0),
  } : source;

  if (source.wooOrderId) {
    const paidUpdate = await markWooGoPayOrderPaid(source, payment);
    const updated: CheckoutOrderSource = {
      ...paidSource,
      paymentState: String(payment.state || "PAID"),
      wooOrderId: paidUpdate?.orderId || source.wooOrderId,
      wooOrderNumber: paidUpdate?.orderNumber || source.wooOrderNumber || String(source.wooOrderId),
      processedAt: new Date().toISOString(),
    };
    await finalizeCheckoutBenefits(
      updated,
      paidUpdate?.orderId || source.wooOrderId,
      String(updated.orderNumber || updated.wooOrderNumber || source.wooOrderId),
    );
    await ensurePaperRewardClaim(updated, paidUpdate?.orderId || source.wooOrderId);
    await savePendingGoPayOrder(updated);
    return paidUpdate || {
      created: false,
      orderId: source.wooOrderId,
      orderNumber: source.wooOrderNumber || String(source.wooOrderId),
    };
  }

  const result = await createWooOrderFromCheckout(
    { ...paidSource, paymentState: String(payment.state || "PAID") },
    {
      gopayPayment: payment,
      customerNote: "Objednávka vytvorená automaticky po úspešnej GoPay platbe.",
      // Potvrdzovací e-mail vlastní asynchrónna fronta. Pri súbehu notify +
      // fronta by sa inak mohol odoslať dvakrát.
      sendConfirmationEmail: false,
    }
  );

  let updated: CheckoutOrderSource = {
    ...paidSource,
    paymentState: String(payment.state || "PAID"),
    wooOrderId: result.orderId,
    wooOrderNumber: result.orderNumber,
    processedAt: new Date().toISOString(),
  };

  // Opakovaná GoPay platba môže odkazovať na Woo objednávku, ktorú medzitým
  // vytvorila asynchrónna fronta pod rovnakým interným číslom. Nájdenú
  // objednávku musíme po úspešnej platbe výslovne označiť ako zaplatenú.
  if (!result.created && result.orderId > 0) {
    const paidUpdate = await markWooGoPayOrderPaid(updated, payment);
    updated = {
      ...updated,
      wooOrderId: paidUpdate?.orderId || result.orderId,
      wooOrderNumber: paidUpdate?.orderNumber || result.orderNumber,
    };
    await finalizeCheckoutBenefits(updated, updated.wooOrderId!, updated.orderNumber);
    await ensurePaperRewardClaim(updated, updated.wooOrderId!);
  }

  await savePendingGoPayOrder(updated);

  return {
    created: result.created,
    orderId: result.orderId,
    orderNumber: result.orderNumber,
  };
}

export async function processPaidGoPayOrder(payment: GoPayPayment) {
  const paymentId = String(payment?.id || "");
  if (!paymentId) throw new Error("Chýba ID GoPay platby.");

  const running = GOPAY_PROCESS_LOCKS.get(paymentId);
  if (running) return running;

  const job = processPaidGoPayOrderInternal(payment);
  GOPAY_PROCESS_LOCKS.set(paymentId, job);

  try {
    return await job;
  } finally {
    GOPAY_PROCESS_LOCKS.delete(paymentId);
  }
}

export async function syncWooGoPayPaymentState(source: CheckoutOrderSource, payment: GoPayPayment) {
  const paymentId = String(payment?.id || source.paymentId || "");
  const state = String(payment?.state || source.paymentState || "UNKNOWN").toUpperCase();
  const now = new Date().toISOString();
  if (String(source.paymentState || "").toUpperCase() === "CONVERTED_TO_OFFLINE" && !["PAID", "AUTHORIZED"].includes(state)) {
    await savePendingGoPayOrder({ ...source, paymentId, lastGoPayState: state });
    return {
      created: false,
      orderId: Number(source.wooOrderId || 0),
      orderNumber: String(source.wooOrderNumber || source.orderNumber || ""),
      state,
    };
  }
  const updatedSource: CheckoutOrderSource = {
    ...source,
    paymentId,
    paymentState: state,
  };

  let orderId = Number(source.wooOrderId || 0);
  let orderNumber = String(source.wooOrderNumber || source.orderNumber || orderId || "");

  if (orderId > 0) {
    const metaData: Array<{ key: string; value: string }> = [
      { key: "gopay_payment_id", value: paymentId },
      { key: "gopay_state", value: state },
      { key: "tm_gopay_verified_at", value: now },
    ];
    if (["PAID", "AUTHORIZED"].includes(state)) {
      metaData.push({ key: "tm_payment_paid_at", value: now });
    }

    const body: Record<string, unknown> = {
      transaction_id: paymentId || undefined,
      meta_data: metaData,
    };
    if (["PAID", "AUTHORIZED"].includes(state)) {
      body.status = "processing";
      body.set_paid = true;
    } else if (["CANCELED", "TIMEOUTED", "FAILED"].includes(state)) {
      body.status = "failed";
      body.set_paid = false;
    }

    const woo = await wooRequest<any>(`/orders/${orderId}`, { method: "PUT", body });
    orderId = Number(woo?.id || orderId);
    orderNumber = String(woo?.number || orderNumber);
    updatedSource.wooOrderId = orderId;
    updatedSource.wooOrderNumber = orderNumber;
    if (["PAID", "AUTHORIZED"].includes(state)) {
      await ensurePaperRewardClaim(updatedSource, orderId);
    }
  }

  await savePendingGoPayOrder(updatedSource);
  return { created: false, orderId, orderNumber, state };
}

