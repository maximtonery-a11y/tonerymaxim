import { isPack, unitLabel, packContents } from "../lib/purchase-units.ts";
import { checkoutAttribution } from "./order-attribution-client.ts";
import { previewAttributes } from "./product-previews.js";
import { orderBenefits } from "./order-benefits.js";
import { purchaseBar } from "./mobile-purchase-bar.js";
import { setupDesktopReview } from "./checkout-desktop-review.js";
import { acceptSubmittedOrder, consumeLegacySubmittedCart, readSubmittedOrder, submittedOrderUrl } from './submitted-order.js';
import { getCartBenefits, readCartBenefits, couponDisabled, setCouponDisabled, invalidateCartBenefits } from "./cart-benefits.js";
import { collapsePaperRewardCart, syncPaperRewardCart } from "./paper-reward-cart.js";
import { orderFulfilmentText } from "../lib/product-availability.ts";
import { normalizeDpdPickup as normalizeDpdPoint } from "../lib/dpd-pickup.ts";
import { discountedGrossLine, grossVatTotals, percentageCouponDiscount, redeemableLoyaltyDiscount } from '../lib/checkout-vat.ts';

import { offerGoodsTotals } from './cart-exit-totals.js';
import { orderCartExit, setExitPreview, updateCartExit, readCartExit, exitStateKey } from './cart-exit-state.js';

(() => {
  if (window.__TM_CHECKOUT_INIT__) return;
  window.__TM_CHECKOUT_INIT__ = true;

  // Best-effort diagnostics: no form values, no raw error text, no await.
  function trackCheckout(type, meta = {}) {
    try { window.tmTrackAnalytics?.(type, { meta }); } catch {}
  }
  const CART_KEYS = ["tm_cart_v1", "tonerymaxim_cart", "cart", "tm_cart"];
  const CHECKOUT_INTENT_KEY = "tm_checkout_intent_v2";
  const SUBMITTED_GOPAY_KEY = "tm_submitted_gopay_v1";
  const SUBMITTED_GOPAY_MAX_AGE_MS = 24 * 60 * 60 * 1000;

  function checkoutCartSignature(cart) {
    return JSON.stringify((Array.isArray(cart) ? cart : []).map((item) => ({
      id: String(item?.id ?? item?.productId ?? item?.product_id ?? ""),
      sku: String(item?.sku || ""),
      qty: Math.max(1, Number(item?.qty ?? item?.quantity ?? 1) || 1),
      price: Number(item?.price ?? item?.unitPrice ?? 0) || 0,
      source: String(item?.source || ""),
    })));
  }

  function readJsonStorage(key) {
    try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; }
  }

  function submittedGoPayForCart(cart) {
    const submitted = readJsonStorage(SUBMITTED_GOPAY_KEY);
    const submittedAt = Number(submitted?.submittedAt || 0);
    if (!submitted?.requestId || !submittedAt || Date.now() - submittedAt > SUBMITTED_GOPAY_MAX_AGE_MS) {
      localStorage.removeItem(SUBMITTED_GOPAY_KEY);
      return null;
    }
    if (submitted.cartCommitted || submitted.cartSignature !== checkoutCartSignature(cart)) return null;
    return submitted;
  }

  function isOnlinePayment(code) {
    return ["gopay", "applepay", "googlepay"].includes(String(code || ""));
  }

  function isCalendarCartItem(item) {
    const source = String(item?.source || "").trim();
    const id = String(item?.id ?? item?.productId ?? item?.product_id ?? "").trim().toLowerCase();
    const url = String(item?.url || item?.href || "").trim();
    let calendarUrl = false;
    try {
      calendarUrl = new URL(url || "/", window.location.origin).pathname.startsWith("/kalendare/");
    } catch {
      calendarUrl = false;
    }
    return source === "kalendare-2027" || id.startsWith("calendar:") || calendarUrl;
  }
  let tmLoyalty = { ok: false, points: 0, discountValue: 0 };
  const TM_LOYALTY_MIN_DISCOUNT = 0.2;
  // Vernostná zľava je pre prihláseného zákazníka predvolene zapnutá.
  // Hodnota "0" vznikne iba po jeho vedomom odškrtnutí voľby.
  let tmLoyaltyApply = localStorage.getItem("tm_loyalty_apply") !== "0";
  let couponRevision = 0;
  let couponLoadPromise;
  let tmCoupon = null;
  let exitAssignment = null;
  let tmBenefitsReady = false;

  function syncPaperReward(reward) {
    const cart = syncPaperRewardCart(readCart(), reward);
    localStorage.setItem("tm_cart_v1", JSON.stringify(cart));
  }

  let goPayWarmupStarted = false;
  function warmGoPay() {
    if (goPayWarmupStarted) return;
    goPayWarmupStarted = true;
    fetch("/api/gopay-warmup", {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
      cache: "no-store",
      keepalive: true,
    }).catch(() => {});
  }

  function applyCheckoutBenefits(data) {
    tmBenefitsReady = true;
    const note = document.querySelector("[data-checkout-benefits-status]");
    if (note) note.hidden = true;
    tmLoyalty = data.loyalty;
    tmLoyaltyApply = data.loyalty.ok && data.loyalty.discountValue >= TM_LOYALTY_MIN_DISCOUNT && localStorage.getItem("tm_loyalty_apply") !== "0";
    syncPaperReward(data.loyalty.paperReward);
    exitAssignment = data.cartExit || null;
    tmCoupon = data.coupon;
    if (tmCoupon) localStorage.setItem("tm_coupon_v1", JSON.stringify(tmCoupon));
    else localStorage.removeItem("tm_coupon_v1");
  }

  function loyaltyDiscountForTotal(total) {
    if (!tmLoyaltyApply || !tmLoyalty.ok) return 0;
    return redeemableLoyaltyDiscount(tmLoyalty.discountValue, tmLoyalty.discountValue, total);
  }


  function pricedCart(cart, publish = false) {
    return offerGoodsTotals(cart, cartPricing(cart), couponDiscountForTotal, loyaltyDiscountForTotal,
      tmCoupon, exitAssignment, tmBenefitsReady && !tmOrderSubmitting && !submittedGoPayForCart(cart), publish);
  }

  function couponDiscountForTotal(total, cart = readCart()) {
    if (!tmCoupon || !tmCoupon.ok) return 0;

    const percent = Number(tmCoupon.percent || 0);
    const discount = Number.isFinite(percent) && percent > 0
      ? percentageCouponDiscount(cart, percent, tmCoupon.scope)
      : Number(tmCoupon.discount || 0);
    return Math.min(Math.max(0, Number.isFinite(discount) ? discount : 0), Math.max(0, total));
  }

  function loadCheckoutBenefits(enteredCode, force = false) {
    const task = refreshCheckoutCoupon(enteredCode, force);
    couponLoadPromise = task;
    void task.finally(() => {
      if (couponLoadPromise === task) couponLoadPromise = undefined;
    });
    return task;
  }

  async function refreshCheckoutCoupon(enteredCode, force = false) {
    tmBenefitsReady = false;
    setExitPreview(null, null, false);
    const revision = ++couponRevision;
    try {
      const data = await getCartBenefits(readCart(), { enteredCode, force });
      if (revision !== couponRevision) return;
      applyCheckoutBenefits(data);
      if (enteredCode !== undefined) {
        trackCheckout('coupon_result',{state:tmCoupon?.ok?'accepted':'rejected'});
        setCouponBoxesExpanded(Boolean(tmCoupon && !tmCoupon.ok));
      }
    } catch {
      if (revision !== couponRevision) return;
      tmBenefitsReady = false;
      const note = document.querySelector("[data-checkout-benefits-status]");
      if (note) { note.hidden = false; note.textContent = "Osobné zľavy sa nepodarilo overiť. Skúste to o chvíľu znova."; }
      if (enteredCode) {
        trackCheckout('coupon_result',{state:'unavailable'});
        tmCoupon = { ok: false, code: enteredCode, reason: "Kupón sa nepodarilo overiť." };
        setCouponBoxesExpanded(true);
      }
    }
    renderCheckoutSummary();
  }

  function couponFormMarkup() {
    return `
      <button class="coupon-toggle" type="button" data-coupon-toggle aria-expanded="false">
        <span data-coupon-toggle-label>Máte zľavový kupón?</span>
        <span class="coupon-toggle-icon" aria-hidden="true">+</span>
      </button>
      <div class="coupon-fields" data-coupon-fields hidden>
        <div class="coupon-inline">
          <input type="text" data-coupon-input placeholder="Zadajte kód kupónu" autocomplete="off">
          <button type="submit">Použiť</button>
        </div>
        <small data-coupon-message></small>
      </div>
      <button type="button" class="coupon-toggle" data-coupon-choice hidden>Nepoužiť kupón</button>
    `;
  }

  function setCouponBoxExpanded(box, expanded) {
    if (!box) return;
    box.dataset.couponExpanded = expanded ? "true" : "false";
    box.classList.toggle("is-open", expanded);
    const toggle = box.querySelector("[data-coupon-toggle]");
    const fields = box.querySelector("[data-coupon-fields]");
    const icon = box.querySelector(".coupon-toggle-icon");
    if (toggle) toggle.setAttribute("aria-expanded", String(expanded));
    if (fields) fields.hidden = !expanded;
    if (icon) icon.textContent = expanded ? "−" : "+";
  }

  function setCouponBoxesExpanded(expanded) {
    document.querySelectorAll("[data-summary-coupon-box]").forEach((box) => {
      if (!box.querySelector("[data-coupon-toggle]")) box.innerHTML = couponFormMarkup();
      setCouponBoxExpanded(box, expanded);
    });
  }

  function syncCouponBoxes(couponDiscount) {
    const couponApplied = Boolean(tmCoupon?.ok && couponDiscount > 0);
    const couponError = Boolean(tmCoupon && !tmCoupon.ok && tmCoupon.reason);

    document.querySelectorAll("[data-summary-coupon-box]").forEach((box) => {
      if (!box.querySelector("[data-coupon-toggle]")) box.innerHTML = couponFormMarkup();
      box.hidden = false;
      box.classList.toggle("has-active-coupon", couponApplied);

      const label = box.querySelector("[data-coupon-toggle-label]");
      if (label) {
        label.textContent = couponApplied
          ? `Kupón ${tmCoupon?.code || ""} je uplatnený`.trim()
          : "Máte zľavový kupón?";
      }

      const input = box.querySelector("[data-coupon-input]");
      if (input && document.activeElement !== input) input.value = tmCoupon?.code || "";

      const message = box.querySelector("[data-coupon-message]");
      if (message) {
        if (couponApplied) {
          const validity = tmCoupon?.expiresAt
            ? ` · platí do ${new Date(tmCoupon.expiresAt).toLocaleDateString("sk-SK")}`
            : " · jednorazový, bez časového obmedzenia";
          message.textContent = `${tmCoupon.label || "Kupón"}: -${money(couponDiscount)}${validity}`;
        } else {
          message.textContent = tmCoupon?.reason || "";
        }
        message.className = couponApplied ? "is-success" : (couponError ? "is-error" : "");
      }

      const choice = box.querySelector("[data-coupon-choice]");
      if (choice) {
        choice.hidden = !tmCoupon && !couponDisabled();
        choice.textContent = couponDisabled() ? "Použiť automatickú zľavu" : "Nepoužiť kupón";
      }

      const expanded = box.dataset.couponExpanded === "true" || couponError;
      setCouponBoxExpanded(box, expanded);
    });
  }

  const DPD_WIDGET_KEY = "iwzhr18lr8fiwp8xz68oicw1jv6vpow5";

  // Verejný GLS Map Widget API key z implementačnej príručky GLS.
  // Po dodaní vlastného kľúča od GLS stačí vymeniť túto hodnotu.
  const GLS_WIDGET_KEY = "A13D8A67AC46781E04A04C5D0F3B53EA248088022DD62DA5D800EB3B395B0E61DD88C281F1FF0FCCC276B26B5EA7AE70A9A39BFF2137FD6F1859760C3ADBF975";

  const SHIPPING = {
    dpd_courier: { carrier: "DPD", type: "courier", label: "DPD kuriér na adresu", price: 3.9 },
    dpd_pickup: { carrier: "DPD", type: "pickup", label: "DPD Pickup", price: 2.9 },
    dpd_box: { carrier: "DPD", type: "box", label: "DPD Pickup Box", price: 2.9 },
    gls_courier: { carrier: "GLS", type: "courier", label: "GLS kuriér na adresu", price: 3.9 },
    gls_pickup: { carrier: "GLS", type: "pickup_or_box", label: "GLS ParcelShop / Balíkomat", price: 2.9 },
  };

  let selectedDpdPickup = null;
  let selectedGlsPickup = null;
  let glsWidgetLoading = null;

  const PAYMENT = {
    gopay: { label: "Online platba cez GoPay", price: 0, gopayInstrument: "PAYMENT_CARD" },
    applepay: { label: "Apple Pay", price: 0, gopayInstrument: "APPLE_PAY" },
    googlepay: { label: "Google Pay", price: 0, gopayInstrument: "GPAY" },
    cod: { label: "Dobierka", price: 1.2 },
    bank_prepaid: { label: "Platba prevodným príkazom vopred", price: 0 },
    invoice_org: { label: "Prevodný príkaz pre organizácie a firmy", price: 0 },
  };

  const CHECKOUT_SELECTION_KEY = "tm_checkout_selection_v1";

  let requestedWallet = "";
  let paymentChangedByCustomer = false;
  let walletCheckStarted = false;

  function applePayAvailable() {
    try { return Boolean(window.ApplePaySession?.canMakePayments?.()); }
    catch { return false; }
  }

  function loadAvailableWallets() {
    if (walletCheckStarted || !readCart().length) return;
    walletCheckStarted = true;
    fetch("/api/gopay-methods", { headers: { Accept: "application/json" }, credentials: "same-origin", cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (!Array.isArray(data?.wallets)) return;
        for (const [code, instrument] of [["googlepay", "GPAY"], ["applepay", "APPLE_PAY"]]) {
          const method = data.wallets.find(item => item?.instrument === instrument);
          const tile = document.querySelector(`[data-wallet-option="${code}"]`);
          const input = tile?.querySelector("input");
          if (!input || !method || (code === "applepay" && !applePayAvailable())) continue;
          input.disabled = tmOrderSubmitting;
          tile.hidden = false;
          const logo = tile.querySelector("[data-wallet-logo]");
          if (logo && typeof method.image === "string") {
            try {
              const url = new URL(method.image);
              if (url.protocol === "https:" && /(^|\.)gopay\.(cz|com|sk)$/i.test(url.hostname) && !url.username && !url.password) {
                logo.addEventListener("load", () => { logo.hidden = false; }, { once: true });
                logo.addEventListener("error", () => { logo.hidden = true; }, { once: true });
                logo.src = url.href;
              }
            } catch {}
          }
        }
        // Restore only if the customer has not selected something else during the request.
        if (requestedWallet && !paymentChangedByCustomer && !tmOrderSubmitting && !reviewing && getSelected("payment") === "gopay") {
          const input = document.querySelector(`[name="payment"][value="${CSS.escape(requestedWallet)}"]`);
          if (input && !input.disabled) {
            input.checked = true;
            saveCheckoutSelection();
            renderCheckoutSummary();
            refreshCheckoutProgress();
          }
        }
      }).catch(() => { /* regular online and offline options remain available */ });
  }

  function setRadioValue(name, value) {
    const input = document.querySelector(`input[name="${name}"][value="${CSS.escape(String(value || ""))}"]`);
    if (input?.disabled && name === "payment" && ["applepay", "googlepay"].includes(value)) {
      requestedWallet = String(value);
      const fallback = document.querySelector('[name="payment"][value="gopay"]');
      if (fallback) fallback.checked = true;
      return;
    }
    if (input && !input.disabled) input.checked = true;
  }

  function surveyChoice() {
    const input = document.querySelector('[data-checkout-review] #heureka-opt-out');
    if (!(input instanceof HTMLInputElement) || input.type !== "checkbox" || input.disabled) return undefined;
    if (input.checked) return true;
    return input.getClientRects().length && getComputedStyle(input).visibility === "visible" ? false : undefined;
  }

  function saveCheckoutSelection() {
    try {
      localStorage.setItem(CHECKOUT_SELECTION_KEY, JSON.stringify({
        shipping: getSelected("shipping"),
        payment: getSelected("payment") || "gopay",
        savedAt: new Date().toISOString(),
      }));
    } catch {
      // noop
    }
  }

  function restoreCheckoutSelection() {
    try {
      const raw = localStorage.getItem(CHECKOUT_SELECTION_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (data?.shipping && SHIPPING[data.shipping]) setRadioValue("shipping", data.shipping);
      if (data?.payment && PAYMENT[data.payment]) setRadioValue("payment", data.payment);
    } catch {
      // noop
    }
  }

  function writeInput(selectorOrName, value, overwrite = false) {
    const input = selectorOrName.startsWith("#")
      ? document.querySelector(selectorOrName)
      : document.querySelector(`[name="${selectorOrName}"]`);
    if (!input) return;
    const text = String(value ?? "").trim();
    if (!text) return;
    if (!overwrite && String(input.value || "").trim()) return;
    input.value = text;
    input.classList.remove("is-invalid");
  }

  function normalizePhone(value) {
    const text = String(value || "").trim();
    if (!text) return "";
    return text;
  }

  function hasUsableShippingAddress(address = {}) {
    return Boolean(String(address?.address_1 || "").trim() && String(address?.city || "").trim() && String(address?.postcode || "").trim());
  }

  function customerMeta(customer, keys = []) {
    const meta = Array.isArray(customer?.meta_data) ? customer.meta_data : [];
    for (const key of keys) {
      const found = [...meta].reverse().find((item) => item?.key === key);
      if (found && String(found.value ?? "").trim()) return String(found.value).trim();
    }
    return "";
  }

  function customerMetaValue(customer, key) {
    const meta = Array.isArray(customer?.meta_data) ? customer.meta_data : [];
    return [...meta].reverse().find((item) => item?.key === key)?.value;
  }

  function savedShippingAddresses(customer) {
    let raw = customerMetaValue(customer, "tm_shipping_addresses");
    if (typeof raw === "string") {
      try { raw = JSON.parse(raw); } catch { raw = []; }
    }
    if (!Array.isArray(raw)) raw = [];
    const saved = raw.filter((address) => address && address.address_1 && address.city && address.postcode).slice(0, 20);
    if (saved.length) return saved;
    const fallback = customer?.shipping || {};
    return hasUsableShippingAddress(fallback)
      ? [{ ...fallback, id: "default-shipping", label: "Predvolená dodacia adresa", is_default: true }]
      : [];
  }

  function useSavedShippingAddress(address) {
    const billing = window.__TM_CHECKOUT_CUSTOMER__?.billing || {};
    writeInput("delivery_first_name", address.first_name || billing.first_name || "", true);
    writeInput("delivery_last_name", address.last_name || billing.last_name || "", true);
    writeInput("delivery_street", address.address_1 || "", true);
    writeInput("delivery_zip", address.postcode || "", true);
    writeInput("delivery_city", address.city || "", true);
    writeInput("delivery_phone", normalizePhone(address.phone || billing.phone || ""), true);
    writeInput("delivery_email", window.__TM_CHECKOUT_CUSTOMER__?.email || billing.email || "", true);
    const different = document.querySelector("#different_address");
    if (different) different.checked = true;
    updateVisibility();
    refreshCheckoutProgress();
  }

  function renderSavedShippingAddresses(customer) {
    const box = document.querySelector("[data-checkout-saved-addresses]");
    const list = document.querySelector("[data-checkout-saved-address-list]");
    if (!box || !list) return;
    const addresses = savedShippingAddresses(customer);
    box.hidden = addresses.length === 0;
    if (!addresses.length) {
      list.innerHTML = "";
      return;
    }
    const escText = (value) => String(value ?? "").replace(/[&<>'\"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '\"': "&quot;" })[char] || char);
    list.innerHTML = addresses.map((address, index) => {
      const parts = [address.address_1, [address.postcode, address.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      return `<button type="button" class="checkout-saved-address${address.is_default ? " is-default" : ""}" data-checkout-saved-address="${index}">
        <span>${address.is_default ? "Predvolená" : "Uložená adresa"}</span>
        <strong>${escText(address.label || `Dodacia adresa ${index + 1}`)}</strong>
        <small>${escText(parts)}</small>
      </button>`;
    }).join("");
    list.querySelectorAll("[data-checkout-saved-address]").forEach((button) => {
      button.addEventListener("click", () => {
        const index = Number(button.dataset.checkoutSavedAddress);
        const selected = addresses[index];
        if (!selected) return;
        list.querySelectorAll(".checkout-saved-address").forEach((item) => item.classList.remove("is-selected"));
        button.classList.add("is-selected");
        useSavedShippingAddress(selected);
      });
    });
  }

  function hydrateCheckoutFromCustomer(customer) {
    if (!customer) return null;
    window.__TM_CHECKOUT_CUSTOMER__ = customer;

    const billing = customer.billing || {};
    const shipping = customer.shipping || {};
    const firstName = customer.first_name || billing.first_name || "";
    const lastName = customer.last_name || billing.last_name || "";
    const fullName = [firstName, lastName].filter(Boolean).join(" ") || customer.email || "zákazník";

    const subtitle = document.querySelector("[data-contact-intro]");
    if (subtitle) subtitle.textContent = `Nakupujete ako prihlásený zákazník ${fullName}. Údaje sme doplnili z účtu.`;
    document.querySelector("[data-checkout-login]")?.setAttribute("hidden", "");

    writeInput("#email", customer.email || billing.email || "", true);
    writeInput("#phone", normalizePhone(billing.phone || shipping.phone || customer.phone || ""), true);

    writeInput("first_name", billing.first_name || firstName, true);
    writeInput("last_name", billing.last_name || lastName, true);
    const savedIco = customerMeta(customer, ["tm_ico", "billing_ico", "_billing_ico"]);
    const savedDic = customerMeta(customer, ["tm_dic", "billing_dic", "_billing_dic"]);
    const savedIcDph = customerMeta(customer, ["tm_ic_dph", "billing_ic_dph", "_billing_ic_dph"]);

    writeInput("company", billing.company || "", true);
    writeInput("ico", savedIco, true);
    writeInput("dic", savedDic, true);
    writeInput("icdph", savedIcDph, true);
    writeInput("address", billing.address_1 || billing.address || "", true);
    writeInput("zip", billing.postcode || billing.zip || "", true);
    writeInput("city", billing.city || "", true);

    const companyEnabled = document.querySelector("#company_enabled");
    if (companyEnabled && [billing.company, savedIco, savedDic, savedIcDph].some((value) => String(value || "").trim())) companyEnabled.checked = true;

    const different = document.querySelector("#different_address");

    if (hasUsableShippingAddress(shipping)) {
      writeInput("delivery_first_name", shipping.first_name || billing.first_name || firstName, true);
      writeInput("delivery_last_name", shipping.last_name || billing.last_name || lastName, true);
      writeInput("delivery_street", shipping.address_1 || shipping.address || "", true);
      writeInput("delivery_zip", shipping.postcode || shipping.zip || "", true);
      writeInput("delivery_city", shipping.city || "", true);
      writeInput("delivery_phone", normalizePhone(shipping.phone || billing.phone || ""), true);
      writeInput("delivery_email", customer.email || billing.email || "", true);
    }
    if (different) different.checked = false;

    renderSavedShippingAddresses(customer);

    updateVisibility();
    renderCheckoutSummary();
    return customer;
  }

  async function loadLoggedInCustomerToCheckout() {
    try {
      if (window.__TM_CHECKOUT_CUSTOMER__) {
        return hydrateCheckoutFromCustomer(window.__TM_CHECKOUT_CUSTOMER__);
      }

      const response = await fetch("/api/auth/me", {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok || !data.customer) return null;

      return hydrateCheckoutFromCustomer(data.customer);
    } catch {
      return null;
    }
  }

  function normalizeNumber(value) {
    if (typeof value === "number") return value;
    if (typeof value === "string") {
      const cleaned = value.replace(/\s/g, "").replace("€", "").replace(",", ".");
      const number = Number(cleaned);
      return Number.isFinite(number) ? number : 0;
    }
    return 0;
  }

  function cleanQty(value) {
    const number = parseInt(String(value ?? ""), 10);
    if (!Number.isFinite(number) || number < 1) return 1;
    if (number > 99) return 99;
    return number;
  }

  function esc(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function firstFilled(...values) {
    for (const value of values) {
      if (value === null || value === undefined) continue;
      const text = String(value).trim();
      if (text && text.toLowerCase() !== "neuvedené") return text;
    }
    return "";
  }

  function productCapacity(item) {
    return firstFilled(
      item?.capacity,
      item?.kapacita,
      item?.yield,
      item?.page_yield,
      item?.pageYield,
      item?.pages,
      item?.ml,
      item?.volume
    );
  }

  function productUrl(item) {
    const direct = String(item?.url || item?.detail_url || "").trim();

    if (direct && direct !== "#") {
      if (direct.startsWith("/")) return direct;
      if (direct.startsWith("/produkt/")) return `${direct}`;
      if (direct.startsWith("produkt/")) return `/${direct}`;

      try {
        const parsed = new URL(direct, window.location.origin);
        if (parsed.origin === window.location.origin && parsed.pathname.startsWith("/produkt/")) {
          return `${parsed.pathname}${parsed.search}${parsed.hash}`;
        }
      } catch {
        // Neplatná URL sa nahradí cestou vytvorenou zo slugu.
      }

      return direct;
    }

    const slug = String(item?.slug || "").trim();
    if (slug) return `/produkt/${encodeURIComponent(slug)}`;
    return "/produkty";
  }

  function stockText(item) {
    const requested = Math.max(1, Number.parseInt(String(item?.qty ?? item?.quantity ?? 1), 10) || 1);
    const stock = Number(item?.stock_quantity);
    if (item?.stock_status === "instock" && Number.isFinite(stock) && stock > 0 && requested > stock) {
      return orderFulfilmentText(item, requested);
    }
    if (item?.stock_text) return String(item.stock_text);
    if (item?.stock_status === "instock") {
      if (item.stock_quantity !== null && item.stock_quantity !== undefined && item.stock_quantity !== "") return `Skladom ${item.stock_quantity} ks`;
      return "Skladom";
    }
    if (item?.stock_status === "onbackorder" || item?.stock_status === "outofstock") return "Na objednávku · dodanie 3–10 pracovných dní";
    return "Dostupnosť neznáma";
  }

  function normalizeCartItem(item, index) {
    if (!item || typeof item !== "object") return null;

    const price =
      normalizeNumber(item.price) ||
      normalizeNumber(item.unitPrice) ||
      normalizeNumber(item.regular_price) ||
      normalizeNumber(item.sale_price) ||
      normalizeNumber(item.amount);

    const name =
      item.name ||
      item.title ||
      item.productName ||
      item.product_name ||
      `Produkt ${index + 1}`;

    const qty =
      item.qty ??
      item.quantity ??
      item.count ??
      item.pocet ??
      1;

    if (!name || price <= 0) return null;

    const source = String(item.source || "");
    const isCalendarItem = isCalendarCartItem(item);
    const stockStatus = String(item.stock_status || item.stockStatus || "instock");

    return {
      id: String(item.product_id || item.productId || item.id || item.sku || item.code || name),
      productId: String(item.productId || item.product_id || item.id || ""),
      product_id: String(item.product_id || item.productId || item.id || ""),
      sku: String(item.sku || item.code || ""),
      name: String(name),
      price,
      qty: cleanQty(qty),
      image: item.image || item.img || item.thumbnail || "",
      url: productUrl(item),
      slug: String(item.slug || ""),
      color: isCalendarItem ? "" : firstFilled(item.color, item.farba),
      capacity: isCalendarItem ? "" : productCapacity(item),
      stock_status: stockStatus,
      stock_quantity: isCalendarItem ? null : (item.stock_quantity ?? item.stockQuantity ?? null),
      stock_text: isCalendarItem
        ? (["outofstock", "onbackorder"].includes(stockStatus) ? "Na objednávku · dodanie 3–10 pracovných dní" : "Skladom")
        : String(item.stock_text || item.stockText || ""),
      product_type_key: isCalendarItem ? "" : String(item.product_type_key || item.productTypeKey || item.type || ""),
      product_type_label: isCalendarItem ? "" : String(item.product_type_label || item.productTypeLabel || ""),
      series_pack_key: String(item.series_pack_key || item.seriesPackKey || ""),
      series_pack_label: String(item.series_pack_label || item.seriesPackLabel || ""),
      series_pack_discount_rate: Number(item.series_pack_discount_rate || item.seriesPackDiscountRate || 0),
      loyalty_reward: item.loyalty_reward === true,
      // Zdroj musí zostať zachovaný až po serverovú validáciu. Bez neho by sa
      // kalendár hľadal vo WooCommerce katalógu tonerov a objednávka by zlyhala.
      source: isCalendarItem ? "kalendare-2027" : source,
    };
  }

  function readCart() {
    for (const key of CART_KEYS) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;

        const parsed = JSON.parse(raw);

        let items = [];

        if (Array.isArray(parsed)) {
          items = parsed;
        } else if (Array.isArray(parsed.items)) {
          items = parsed.items;
        } else if (Array.isArray(parsed.products)) {
          items = parsed.products;
        } else if (parsed && typeof parsed === "object") {
          items = Object.values(parsed);
        }

        const normalized = collapsePaperRewardCart(items
          .map((item, index) => normalizeCartItem(item, index))
          .filter(Boolean));

        if (key === "tm_cart_v1" && Array.isArray(parsed) && parsed.length === 0) return [];
        if (normalized.length > 0) {
          localStorage.setItem("tm_cart_v1", JSON.stringify(normalized));
          return normalized;
        }
      } catch {
        // pokračujeme na ďalší možný kľúč
      }
    }

    return [];
  }

  function money(value) {
    return new Intl.NumberFormat("sk-SK", {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(value || 0));
  }

  function isCompatibleDiscountItem(item) {
    const type = String(item?.product_type_key || item?.productTypeKey || "").toLowerCase();
    const label = String(item?.product_type_label || item?.productTypeLabel || item?.name || "").toLowerCase();
    return type === "compatible" || label.includes("kompatibil");
  }

  function quantityDiscountRate(item) {
    if (isCalendarCartItem(item)) {
      const qty = cleanQty(item.qty);
      if (qty >= 21) return 0.15;
      if (qty >= 3) return 0.05;
      return 0;
    }
    if (!isCompatibleDiscountItem(item)) return 0;
    const qty = cleanQty(item.qty);
    if (qty >= 4) return 0.25;
    if (qty >= 2) return 0.10;
    return 0;
  }

  function quantityLineDiscount(item) {
    const qty = cleanQty(item.qty);
    const original = Math.round(Number(item.price || 0) * qty * 100) / 100;
    const rate = quantityDiscountRate(item);
    if (isCalendarCartItem(item) && rate > 0) {
      const discountedUnit = Math.round(Number(item.price || 0) * (1 - rate) * 100) / 100;
      const final = Math.round(discountedUnit * qty * 100) / 100;
      return Math.max(0, Math.round((original - final) * 100) / 100);
    }
    return Math.round(original * rate * 100) / 100;
  }

  function cartPricing(cart) {
    const totals = (cart || []).reduce((acc, item) => {
      const qty = cleanQty(item.qty);
      const lineOriginal = Number(item.price || 0) * qty;
      const lineDiscount = quantityLineDiscount(item);
      acc.subtotal += lineOriginal;
      acc.discount += lineDiscount;
      return acc;
    }, { subtotal: 0, discount: 0 });

    totals.discount = Math.round(totals.discount * 100) / 100;
    return totals;
  }

  function getSelected(name) {
    const checked = document.querySelector(`input[name="${name}"]:checked`);
    return checked ? checked.value : "";
  }

  function getInput(name) {
    return document.querySelector(`[name="${name}"]`);
  }

  function setValue(name, value) {
    const input = getInput(name);
    if (input && value !== undefined && value !== null && String(value).trim() !== "") {
      input.value = String(value);
      input.classList.remove("is-invalid");
    }
  }

  function isDpdPickupShipping(shipping) {
    return shipping === "dpd_pickup" || shipping === "dpd_box";
  }

  function isGlsPickupShipping(shipping) {
    return shipping === "gls_pickup";
  }

  function needsPickupShipping(shipping) {
    return isDpdPickupShipping(shipping) || isGlsPickupShipping(shipping);
  }

  function updateVisibility() {
    const shipping = getSelected("shipping");
    const companyCheckbox = document.querySelector("#company_enabled");
    if (companyCheckbox && getSelected("payment") === "invoice_org") companyCheckbox.checked = true;
    const company = companyCheckbox?.checked;
    const needsPickup = needsPickupShipping(shipping);
    // All five shipping options remain visible. Move only the pickup selector
    // directly below the chosen radio, to keep the selected point in context.
    const selectedLabel = document.querySelector('input[name="shipping"]:checked')?.closest("label");
    const picker = document.querySelector("[data-pickup-box]");
    if (picker && selectedLabel && needsPickup) selectedLabel.after(picker);
    document.querySelectorAll("[data-customer-type]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.customerType === (company ? "company" : "person"))));
    for (const name of ["ico", "company"]) {
      const field = getInput(name);
      if (field) {
        field.required = Boolean(company);
        if (!company) { field.classList.remove("is-invalid"); renderFieldError(field, ""); }
      }
    }
    const pickupBox = document.querySelector("[data-pickup-box]");

    if (pickupBox) {
      pickupBox.hidden = !needsPickup;
      pickupBox.classList.toggle("is-visible", needsPickup);
    }

    if (!isDpdPickupShipping(shipping) || (selectedDpdPickup && (selectedDpdPickup.delivery_type === "box") !== (shipping === "dpd_box"))) {
      selectedDpdPickup = null;
      const input = document.querySelector("#DPDPickupPointResult");
      if (input) input.value = "";
    }

    if (!isGlsPickupShipping(shipping)) {
      selectedGlsPickup = null;
      const input = document.querySelector("#GLSPickupPointResult");
      if (input) input.value = "";
    }

    if (needsPickup) {
      const different = document.querySelector("#different_address");
      if (different) different.checked = false;
    }

    const differentAddressLine = document.querySelector("#different_address")?.closest(".checkline");
    if (differentAddressLine) differentAddressLine.hidden = needsPickup;
    const savedAddressPicker = document.querySelector("[data-checkout-saved-addresses]");
    if (savedAddressPicker) savedAddressPicker.toggleAttribute("hidden", needsPickup || !savedAddressPicker.querySelector("[data-checkout-saved-address]"));

    renderPickupSummary();
    document.querySelector("[data-company-box]")?.toggleAttribute("hidden", !company);

    const deliveryBox = document.querySelector("[data-delivery-address]");
    const deliveryToggle = document.querySelector("#different_address");
    const hideDelivery = needsPickup || !Boolean(deliveryToggle?.checked);
    if (deliveryBox) {
      deliveryBox.hidden = hideDelivery;
      deliveryBox.style.display = hideDelivery ? "none" : "";
      deliveryBox.setAttribute("aria-hidden", String(hideDelivery));
      deliveryBox.querySelectorAll('input[name="delivery_zip"], input[name="delivery_city"], input[name="delivery_street"], input[name="delivery_first_name"], input[name="delivery_last_name"]').forEach((input) => {
        input.required = !hideDelivery;
        if (hideDelivery) {
          input.classList.remove("is-invalid");
          renderFieldError(input, "");
        }
      });
    }
    if (deliveryToggle) deliveryToggle.setAttribute("aria-expanded", String(!hideDelivery));
  }

  const displayOrder = orderBenefits(document.querySelector(".checkout-page"), money);
  function renderCheckoutSummary() {
    const list = document.querySelector("[data-checkout-items]");
    if (!list) return;

    const cart = readCart();
    const empty = document.querySelector("[data-checkout-empty]");
    const form = document.querySelector("[data-checkout-form]");
    const mobileGuide = document.querySelector("[data-checkout-mobile-guide]");
    const mobileSticky = document.querySelector("[data-checkout-mobile-sticky]");
    if (mobileGuide) mobileGuide.hidden = cart.length === 0;
    if (mobileSticky && cart.length === 0) mobileSticky.hidden = true;

    if (!cart.length) { displayOrder([]); setExitPreview(null, null, false); list.innerHTML = ""; list.__tmCartKey = ""; }

    if (cart.length === 0) {
      if (empty) empty.hidden = false;
      if (form) form.hidden = true;
      return;
    }

    if (empty) empty.hidden = true;
    if (form) form.hidden = false;

    const renderKey = JSON.stringify(cart);
    if (list.__tmCartKey !== renderKey) {
    list.innerHTML = "";
    cart.forEach((item) => {
      const qty = cleanQty(item.qty);
      const lineFinal = Number(item.price || 0) * qty;
      const row = document.createElement("div");
      row.className = "checkout-product";
      const attrs = [item.color, item.capacity, stockText(item)].filter(Boolean).map(esc).join(" · ");
      row.innerHTML = `
        <a class="checkout-product-thumb" href="${esc(item.url)}" aria-label="Otvoriť detail produktu ${esc(item.name)}">${item.image ? `<img ${previewAttributes(item.image, esc)} alt="${esc(item.name)}" />` : "TM"}</a>
        <div>
          <a class="checkout-product-name" href="${esc(item.url)}">${esc(item.name)}</a>
          <span class="${qty === 1 && !isPack(item) ? "single-unit" : ""}">${qty} × ${money(item.price)}</span>
          ${isPack(item) ? `<small>${esc(packContents(item, qty) || (qty + " " + unitLabel(true, qty)))}</small>` : ""}
          ${attrs ? `<small class="checkout-product-attrs">${attrs}</small>` : ""}
        </div>
        <b>${money(lineFinal)}</b>
      `;
      list.appendChild(row);
    });
    list.__tmCartKey = renderKey;
    }

    const { subtotal, discount, couponDiscount, exitDiscount, loyaltyDiscount, total: goodsAfterDiscounts, missingForFreeShipping } = pricedCart(cart, true);
    document.querySelector('[data-exit-discount-row]').hidden = !exitDiscount;
    document.querySelector('[data-exit-discount]').textContent = '-' + money(exitDiscount);
    const shipping = SHIPPING[getSelected("shipping") || "dpd_courier"] || SHIPPING.dpd_courier;
    const payment = PAYMENT[getSelected("payment") || "gopay"] || PAYMENT.gopay;

    const securePaymentNote = document.querySelector("[data-secure-payment-note]");
    if (securePaymentNote) {
      securePaymentNote.textContent = isOnlinePayment(getSelected("payment"))
        ? "🔒 Bezpečná online platba cez GoPay"
        : "🔒 Bezpečné odoslanie objednávky";
    }

    const paymentPrice = payment.price;
    const shippingPrice = missingForFreeShipping === 0 ? 0 : shipping.price;
    const total = Math.max(0, goodsAfterDiscounts + shippingPrice + paymentPrice);

    displayOrder(cart, { subtotal, total: goodsAfterDiscounts, missingForFreeShipping },
      tmBenefitsReady, tmLoyalty, getSelected("payment") || "gopay", total);
    updateShippingOptionPrices(goodsAfterDiscounts);

    document.querySelector("[data-summary-subtotal]").textContent = money(subtotal);
    const reviewSaving = document.querySelector("[data-review-discount]");
    const savedCents = Math.round((subtotal - goodsAfterDiscounts) * 100);
    if (reviewSaving) reviewSaving.textContent = savedCents > 0 ? "−" + money(savedCents / 100) : "";
    // Review uses the exact cart amounts, including free shipping and paid methods.
    document.querySelector("[data-review-saving]").textContent =
      savedCents > 0 ? "Zľava −" + money(savedCents / 100) : "";
    document.querySelector("[data-review-fees]").textContent =
      (shippingPrice ? "Doprava " + money(shippingPrice) : "Doprava zdarma") +
      (paymentPrice ? " · Platba " + money(paymentPrice) : "");
    const discountLine = document.querySelector("[data-summary-discount-line]");
    if (discountLine) discountLine.hidden = discount <= 0;
    const discountValue = document.querySelector("[data-summary-discount]");
    if (discountValue) discountValue.textContent = discount > 0 ? `-${money(discount)}` : "";
    document.querySelector("[data-summary-shipping-label]").textContent = shipping.label;
    document.querySelector("[data-summary-shipping]").textContent = shippingPrice === 0 ? "Zdarma" : money(shippingPrice);
    document.querySelector("[data-summary-payment-label]").textContent = getSelected("payment") === "bank_prepaid" ? "Bankový prevod" : payment.label;
    document.querySelector("[data-summary-payment]").textContent = paymentPrice === 0 ? "Bez poplatku" : money(paymentPrice);
    let couponLine = document.querySelector("[data-summary-coupon-line]");
    const sticky = document.querySelector(".summary-sticky");
    if (sticky && !couponLine) {
      couponLine = document.createElement("div");
      couponLine.className = "summary-line summary-coupon";
      couponLine.dataset.summaryCouponLine = "";
      couponLine.innerHTML = `<span>Kupónová zľava</span><strong data-summary-coupon>-0,00 €</strong>`;
      sticky.insertBefore(couponLine, document.querySelector(".summary-total"));
    }
    let couponBox = document.querySelector("[data-summary-coupon-box]");
    if (sticky && !couponBox) {
      couponBox = document.createElement("form");
      couponBox.className = "summary-note coupon-note";
      couponBox.dataset.summaryCouponBox = "";
      couponBox.innerHTML = couponFormMarkup();
      sticky.insertBefore(couponBox, document.querySelector(".summary-total"));
    }

    let loyaltyLine = document.querySelector("[data-summary-loyalty-line]");
    if (sticky && !loyaltyLine) {
      loyaltyLine = document.createElement("div");
      loyaltyLine.className = "summary-line summary-loyalty";
      loyaltyLine.dataset.summaryLoyaltyLine = "";
      loyaltyLine.innerHTML = `<span>Vernostná zľava</span><strong data-summary-loyalty>-0,00 €</strong>`;
      sticky.insertBefore(loyaltyLine, document.querySelector(".summary-total"));
    }
    let loyaltyBox = document.querySelector("[data-summary-loyalty-box]");
    if (sticky && !loyaltyBox) {
      loyaltyBox = document.createElement("div");
      loyaltyBox.className = "summary-note loyalty-note";
      loyaltyBox.dataset.summaryLoyaltyBox = "";
      sticky.insertBefore(loyaltyBox, document.querySelector(".summary-total"));
    }
    if (loyaltyBox) {
      loyaltyBox.hidden = !tmLoyalty.ok || tmLoyalty.discountValue <= 0;
      if (!loyaltyBox.hidden) {
        loyaltyBox.innerHTML = `<strong>Vernostné body</strong><span>Máte ${tmLoyalty.points} bodov = zľava ${money(tmLoyalty.discountValue)}.</span><label class="checkline"><input type="checkbox" data-loyalty-toggle ${tmLoyaltyApply ? "checked" : ""}> Použiť zľavu</label>`;
      } else {
        loyaltyBox.innerHTML = "";
      }
    }
    if (couponLine) couponLine.hidden = couponDiscount <= 0;
    const couponValue = document.querySelector("[data-summary-coupon]");
    if (couponValue) couponValue.textContent = couponDiscount > 0 ? `-${money(couponDiscount)}` : "";
    syncCouponBoxes(couponDiscount);

    if (loyaltyLine) loyaltyLine.hidden = loyaltyDiscount <= 0;
    const loyaltyValue = document.querySelector("[data-summary-loyalty]");
    if (loyaltyValue) loyaltyValue.textContent = loyaltyDiscount > 0 ? `-${money(loyaltyDiscount)}` : "";

    const vatTotals = grossVatTotals([...cart.map(discountedGrossLine), shippingPrice, paymentPrice, -couponDiscount, -exitDiscount, -loyaltyDiscount], total);
    const summaryNet = document.querySelector("[data-summary-net]");
    if (summaryNet) summaryNet.textContent = money(vatTotals.net);
    const summaryVat = document.querySelector("[data-summary-vat]");
    if (summaryVat) summaryVat.textContent = money(vatTotals.tax);
    document.querySelector("[data-summary-total]").textContent = money(total);

    const goodsValue = document.querySelector("[data-summary-goods]");
    if(goodsValue) goodsValue.textContent = money(goodsAfterDiscounts);
    const goodsCaption = document.querySelector("[data-goods-caption]");
    if(goodsCaption) goodsCaption.textContent = tmBenefitsReady ? "Za tovar s DPH" : "Pred osobnými zľavami";
    const presented = tmBenefitsReady && form?.dataset?.costMode === "final" ? total : goodsAfterDiscounts;
    const mobileTotal = document.querySelector("[data-mobile-total]");
    if (mobileTotal) mobileTotal.textContent = money(presented);

    const mobileSummaryTotal = document.querySelector("[data-mobile-summary-total]");
    if (mobileSummaryTotal) mobileSummaryTotal.textContent = money(presented);
    const topTotal = document.querySelector("[data-checkout-top-total]");
    if (topTotal) topTotal.textContent = money(presented);
    const guideTotal = document.querySelector("[data-guide-total]");
    if (guideTotal) guideTotal.textContent = money(presented);
    const contactDispatch = document.querySelector("[data-contact-dispatch]");
    const contactArrival = document.querySelector("[data-contact-arrival]");
    if (contactDispatch) contactDispatch.textContent = document.querySelector("[data-dispatch]")?.textContent || "";
    if (contactArrival) contactArrival.textContent = document.querySelector("[data-arrival]")?.textContent || "";
    const itemCount = document.querySelector("[data-checkout-item-count]");
    if (itemCount) {
      const count = cart.reduce((sum, item) => sum + cleanQty(item.qty), 0);
      itemCount.textContent = count + " " + unitLabel(cart.length > 0 && cart.every(isPack), count);
    }
    document.querySelector("[data-review-count]").textContent = itemCount?.textContent || "";
    const walletNote = document.querySelector("[data-wallet-note]");
    if (walletNote) walletNote.textContent = isOnlinePayment(getSelected("payment"))
      ? "Po potvrdení objednávky prejdete na zvolenú platbu v bezpečnej bráne GoPay."
      : getSelected("payment") === "cod" ? "Platba pri prevzatí zásielky · poplatok 1,20 €."
      : getSelected("payment") === "bank_prepaid" ? "Odošleme po prijatí úhrady."
      : "Prevodný príkaz pre firmy a organizácie s platným IČO.";
    const groupPickupPrice = document.querySelector("[data-group-pickup-price]");
    const summaryPickupRate = document.querySelector("[data-summary-pickup-rate]");
    const summaryCourierRate = document.querySelector("[data-summary-courier-rate]");
    const groupCourierPrice = document.querySelector("[data-group-courier-price]");
    if (groupPickupPrice) groupPickupPrice.textContent = tmBenefitsReady && !missingForFreeShipping ? "Zadarmo" : "2,90 €";
    if (summaryPickupRate) summaryPickupRate.textContent = tmBenefitsReady && !missingForFreeShipping ? "Zadarmo" : "2,90 €";
    if (summaryCourierRate) summaryCourierRate.textContent = tmBenefitsReady && !missingForFreeShipping ? "Zadarmo" : "3,90 €";
    if (groupCourierPrice) groupCourierPrice.textContent = tmBenefitsReady && !missingForFreeShipping ? "Zadarmo" : "3,90 €";

    if (mobileSticky) mobileSticky.hidden = cart.length === 0;
    if (typeof refreshCheckoutCostPresentation === "function") refreshCheckoutCostPresentation();

    const freeBox = document.querySelector("[data-free-shipping]");
    if (freeBox) {
      freeBox.hidden = !tmBenefitsReady;
      if (missingForFreeShipping === 0) {
        freeBox.className = "free-shipping-box is-free";
        freeBox.textContent = "🎉 Dopravu máte zdarma";
      } else {
        freeBox.className = "free-shipping-box";
        freeBox.textContent = `Do dopravy zdarma vám chýba ${money(missingForFreeShipping)}`;
      }
    }
  }

  function updateShippingOptionPrices(discountedSubtotal) {
    const hasFreeShipping = tmBenefitsReady && Number(discountedSubtotal || 0) >= 29;
    document.querySelectorAll('input[name="shipping"]').forEach((input) => {
      const code = input.value;
      const shipping = SHIPPING[code];
      const label = input.closest("label");
      if (!shipping || !label) return;
      const priceEl = label.querySelector("[data-shipping-option-price], b");
      if (!priceEl) return;
      priceEl.textContent = hasFreeShipping ? "Zadarmo" : money(shipping.price);
      priceEl.classList.toggle("is-free", hasFreeShipping);
      label.classList.toggle("has-free-shipping", hasFreeShipping);
    });
  }

  function fieldErrorMessage(input) {
    const value = input.value.trim();
    if (input.required && !value) return "Toto pole je povinné.";
    if (input.type === "email" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return "Zadajte platnú e-mailovú adresu.";
    if (input.type === "tel" && value && value.replace(/\D/g, "").length < 9) return "Zadajte platné telefónne číslo.";
    if (input.name === "ico" && input.required && value.replace(/\D/g, "").length !== 8) return "IČO musí obsahovať 8 číslic.";
    if ((input.name === "zip" || input.name === "delivery_zip") && value && value.replace(/\D/g, "").length !== 5) return "PSČ musí obsahovať 5 číslic.";
    return "";
  }

  function renderFieldError(input, message) {
    const label = input.closest("label");
    if (!label) return;
    let error = label.querySelector(":scope > .checkout-field-error");
    if (!error) {
      error = document.createElement("span");
      error.className = "checkout-field-error";
      error.setAttribute("role", "alert");
      label.appendChild(error);
    }
    error.id = `${input.name || input.id}-error`;
    error.textContent = message;
    error.hidden = !message;
    input.setAttribute("aria-invalid", message ? "true" : "false");
    if (message) input.setAttribute("aria-describedby", error.id);
    else input.removeAttribute("aria-describedby");
  }

  function validateField(input) {
    const message = fieldErrorMessage(input);
    const valid = !message;
    input.classList.toggle("is-invalid", !valid);
    renderFieldError(input, message);
    return valid;
  }

  function validateCheckout() {
    const requiredFields = document.querySelectorAll("[data-checkout-form] input[required]");
    let valid = true;

    requiredFields.forEach((input) => {
      if (!validateField(input)) valid = false;
    });

    const shippingType = getSelected("shipping");
    const missingDpdPickup = isDpdPickupShipping(shippingType) && !selectedDpdPickup;
    const missingShipping = !SHIPPING[shippingType];
    if (missingShipping) valid = false;
    const missingGlsPickup = isGlsPickupShipping(shippingType) && !selectedGlsPickup;

    if (missingDpdPickup || missingGlsPickup) {
      document.querySelector("[data-pickup-box]")?.classList.add("is-invalid-pickup");
      valid = false;
    } else {
      document.querySelector("[data-pickup-box]")?.classList.remove("is-invalid-pickup");
    }

    const terms = document.querySelector("#terms");
    if (terms && !terms.checked) {
      terms.closest(".checkline").classList.add("is-invalid-line");
      if (valid && terms.closest(".checkout-desktop-finish, .checkout-review-terms")) {
        trackCheckout("checkout_validation_error", { step: "summary", reason: "terms_missing" });
        terms.setAttribute("aria-invalid", "true");
        terms.focus({ preventScroll: true });
        showMobileOrderError();
        return false;
      }
      valid = false;
    } else if (terms) {
      terms.closest(".checkline").classList.remove("is-invalid-line");
    }

    document.querySelector("[data-checkout-validation-summary]")?.remove();
    if (!valid) {
      const summary = document.createElement("div");
      summary.className = "checkout-validation-summary";
      summary.dataset.checkoutValidationSummary = "1";
      summary.setAttribute("role", "alert");
      summary.innerHTML = "<strong>Objednávku nie je možné odoslať.</strong><span>Skontrolujte červenou označené polia a doplňte chýbajúce údaje.</span>";
      document.querySelector("[data-checkout-form]")?.prepend(summary);
      const firstInvalid = document.querySelector(".is-invalid, .is-invalid-pickup, .is-invalid-line") || (missingShipping ? document.querySelector("[data-delivery-part=shipping]") : null);
      trackCheckout("checkout_validation_error", { step: firstInvalid?.closest("[data-checkout-step]")?.dataset.checkoutStep || "summary", reason: missingDpdPickup || missingGlsPickup ? "pickup_missing" : terms && !terms.checked ? "terms_missing" : "required_fields" });
      {
        const owningStep = firstInvalid?.closest?.("[data-checkout-step]");
        if (owningStep?.dataset.checkoutStep) {
          openCheckoutStep(owningStep.dataset.checkoutStep, false);
        } else if (firstInvalid?.closest?.(".checkout-summary")) {
          openCheckoutStep("summary", false);
        }
      }
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (isCheckoutMobileLayout()) {
            scrollToCheckoutElement(firstInvalid || summary);
          } else {
            (firstInvalid || summary).scrollIntoView({ behavior: "smooth", block: "center" });
            if (firstInvalid instanceof HTMLInputElement) firstInvalid.focus({ preventScroll: true });
          }
        });
      });
    }

    return valid;
  }

  async function loadCompanyByIco() {
    const icoInput = document.querySelector('[name="ico"]');
    const status = document.querySelector("[data-company-status]");
    const button = document.querySelector("[data-load-company]");
    const ico = String(icoInput?.value || "").replace(/\D/g, "");

    if (ico.length !== 8) {
      status.textContent = "Zadajte IČO v tvare 8 číslic.";
      status.className = "company-status is-error";
      return;
    }

    button.disabled = true;
    status.textContent = "Načítavam firmu...";
    status.className = "company-status";

    try {
      const response = await fetch(`/api/company?ico=${encodeURIComponent(ico)}`);
      const data = await response.json();

      if (!response.ok || !data.ok) {
        throw new Error(data.error || data.detail || "Firmu sa nepodarilo načítať.");
      }

      const company = data.company || {};

      setValue("company", company.name);
      setValue("dic", company.dic);
      setValue("icdph", company.icDph);

      if (company.address) {
        setValue("address", company.address.street);
        setValue("city", company.address.city);
        setValue("zip", company.address.zip);

      }

      status.textContent = company.name ? "Firma bola načítaná." : "";
      status.className = "company-status is-success";
      refreshCheckoutProgress();
    } catch (error) {
      status.textContent = error.message || "Nepodarilo sa načítať firmu.";
      status.className = "company-status is-error";
    } finally {
      button.disabled = false;
    }
  }


  function buildDpdWidgetUrl(mode) {
    const params = new URLSearchParams();
    params.set("key", DPD_WIDGET_KEY);
    params.set("lang", "sk");
    params.set("countries", "SK");
    params.set("enabledCountries", "SK");
    params.set("hideFeatures", "true");
    params.set("hideCloseButton", "true");

    if (mode === "pickup") {
      params.set("disableLockers", "true");
    }

    return `https://api.dpd.cz/widget/latest/index.html?${params.toString()}`;
  }

  function normalizeDpdPickup(widgetData) {
    return normalizeDpdPoint(widgetData, getSelected("shipping"));
  }

  function normalizeGlsPickup(point) {
    const isLocker = Boolean(point?.isparcellocker);

    return {
      carrier: "GLS",
      delivery_type: isLocker ? "box" : "pickup",
      pickup_id: String(point?.id || point?.oldId || "").trim(),
      pickup_name: String(point?.title || "GLS výdajné miesto").trim(),
      pickup_address: String(point?.street || point?.address || "").trim(),
      pickup_city: String(point?.city || "").trim(),
      pickup_zip: String(point?.postalcode || "").trim(),
      pickup_country: String(point?.countrycode || "SK").trim(),
      pickup_lat: "",
      pickup_lng: "",
      cod_allowed: null,
      raw_type: isLocker ? "parcel_locker" : "parcel_shop",
      raw_result: JSON.stringify(point || {}),
      selected_at: new Date().toISOString(),
    };
  }

  function getSelectedPickup() {
    const shipping = getSelected("shipping");
    if (isDpdPickupShipping(shipping)) return selectedDpdPickup;
    if (isGlsPickupShipping(shipping)) return selectedGlsPickup;
    return null;
  }

  function renderPickupSummary() {
    const box = document.querySelector("[data-pickup-box]");
    const summary = document.querySelector("[data-pickup-summary]");
    const button = document.querySelector("[data-open-pickup-widget]");
    const shipping = getSelected("shipping");
    const needsPickup = needsPickupShipping(shipping);
    const selectedPickup = getSelectedPickup();

    if (!box || !summary || !button) return;
    const advance = document.querySelector('[data-checkout-next="billing"]');
    const confirmed = document.querySelector("[data-confirmed-shipping]");
    if (confirmed) {
      confirmed.hidden = !shipping || (needsPickup && !selectedPickup);
      const title = confirmed.querySelector("[data-confirmed-shipping-title]");
      const address = confirmed.querySelector("[data-confirmed-shipping-address]");
      if (title) title.textContent = SHIPPING[shipping]?.label || "";
      if (address) address.textContent = selectedPickup ? [selectedPickup.pickup_name, selectedPickup.pickup_address, selectedPickup.pickup_zip, selectedPickup.pickup_city].filter(Boolean).join(" · ") : "Doručenie na vašu adresu";
    }
    if (advance) {
      const action = needsPickup && !selectedPickup
        ? (shipping === "dpd_box" ? "Vybrať DPD box" : isGlsPickupShipping(shipping) ? "Vybrať miesto GLS" : "Vybrať miesto DPD")
        : deliveryPhase === "shipping" ? "Prejsť na platbu" : "Pokračovať na fakturačné údaje";
      advance.textContent = action + " →";
      advance.disabled = !shipping;
      const activeBar = document.querySelector('[data-bar-next][data-step="delivery"]');
      if (activeBar) { activeBar.textContent = action; activeBar.disabled = !shipping; }
    }

    if (!needsPickup) {
      box.hidden = true;
      box.classList.remove("is-visible", "is-invalid-pickup");
      summary.innerHTML = `
        <strong>Výdajné miesto zatiaľ nie je vybrané</strong>
        <p>Vyberte výdajné miesto alebo box cez mapu dopravcu.</p>
      `;
      button.textContent = "Vybrať na mape";
      return;
    }

    box.hidden = false;
    box.classList.add("is-visible");

    if (!selectedPickup) {
      const carrier = isGlsPickupShipping(shipping) ? "GLS" : "DPD";
      const label =
        shipping === "dpd_box" ? "DPD box zatiaľ nie je vybraný" :
        shipping === "dpd_pickup" ? "DPD Pickup miesto zatiaľ nie je vybrané" :
        "GLS ParcelShop / Balíkomat zatiaľ nie je vybraný";

      summary.innerHTML = `
        <strong>${label}</strong>
        <p>Výber je povinný pre tento spôsob doručenia.</p>
      `;
      button.textContent = carrier === "DPD" ? "Vybrať miesto alebo box" : `Vybrať ${carrier} mapu`;
      return;
    }

    const addressLine = [selectedPickup.pickup_address, selectedPickup.pickup_zip, selectedPickup.pickup_city]
      .filter(Boolean)
      .join(", ");

    summary.innerHTML = `
      <strong>${esc(selectedPickup.pickup_name || "Vybrané výdajné miesto")}</strong>
      <p>${esc(addressLine || selectedPickup.raw_result || "Adresa bude uložená k objednávke.")}</p>
      ${selectedPickup.pickup_id ? `<small>ID: ${esc(selectedPickup.pickup_id)}</small>` : ""}
    `;
    button.textContent = "Zmeniť miesto";
    box.classList.remove("is-invalid-pickup");
  }

  function savePickupState() {
    try {
      localStorage.setItem("tm_checkout_dpd_pickup", JSON.stringify(selectedDpdPickup));
      localStorage.setItem("tm_checkout_gls_pickup", JSON.stringify(selectedGlsPickup));
    } catch {
      // noop
    }
  }

  function restorePickupState() {
    try {
      const rawDpd = localStorage.getItem("tm_checkout_dpd_pickup");
      if (rawDpd) {
        const parsed = JSON.parse(rawDpd);
        if (parsed && parsed.carrier === "DPD" && parsed.pickup_id) {
          selectedDpdPickup = normalizeDpdPoint(parsed, parsed.delivery_type === "box" ? "dpd_box" : "dpd_pickup");
          const input = document.querySelector("#DPDPickupPointResult");
          if (input) input.value = selectedDpdPickup.raw_result || selectedDpdPickup.pickup_id || "";
        }
      }

      const rawGls = localStorage.getItem("tm_checkout_gls_pickup");
      if (rawGls) {
        const parsed = JSON.parse(rawGls);
        if (parsed && parsed.carrier === "GLS" && parsed.pickup_id) {
          selectedGlsPickup = parsed;
          const input = document.querySelector("#GLSPickupPointResult");
          if (input) input.value = parsed.raw_result || parsed.pickup_id || "";
        }
      }
    } catch {
      selectedDpdPickup = null;
      selectedGlsPickup = null;
    }
  }

  function openPickupWidget() {
    const shipping = getSelected("shipping");

    if (isDpdPickupShipping(shipping)) {
      openDpdWidget();
      return;
    }

    if (isGlsPickupShipping(shipping)) {
      openGlsWidget();
    }
  }

  function getWidgetZip() {
    const deliveryZip = String(getInput("delivery_zip")?.value || "").replace(/\D/g, "");
    const billingZip = String(getInput("zip")?.value || "").replace(/\D/g, "");
    return deliveryZip.length === 5 ? deliveryZip : (billingZip.length === 5 ? billingZip : "");
  }

  let dpdListRequest = null;
  let dpdListRevision = 0;
  let dpdPreviousFocus = null;

  function setDpdView(view) {
    const modal = document.querySelector("[data-dpd-modal]");
    const panel = modal?.querySelector("[data-dpd-list-panel]");
    const iframe = modal?.querySelector("[data-dpd-iframe]");
    if (!modal || !panel || !iframe || modal.hidden) return;
    modal.querySelectorAll("[data-dpd-view]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.dpdView === view)));
    panel.hidden = view !== "list";
    iframe.hidden = view !== "map";
    if (view === "map" && !iframe.hasAttribute("src")) iframe.src = buildDpdWidgetUrl(getSelected("shipping") === "dpd_box" ? "box" : "pickup");
  }

  function acceptDpdPickup(widgetData) {
    const normalized = normalizeDpdPickup(widgetData);
    if (!normalized.pickup_id || !normalized.pickup_address || !normalized.pickup_zip || !normalized.pickup_city) return false;
    selectedDpdPickup = normalized;
    trackCheckout("pickup_selected", { label:"dpd" });
    const input = document.querySelector("#DPDPickupPointResult");
    if (input) input.value = normalized.raw_result || normalized.pickup_id;
    savePickupState();
    renderPickupSummary();
    refreshCheckoutProgress();
    closeDpdWidget();
    return true;
  }

  async function loadDpdList(query) {
    const modal = document.querySelector("[data-dpd-modal]");
    const status = modal?.querySelector("[data-dpd-status]");
    const list = modal?.querySelector("[data-dpd-results]");
    const listPanel = modal?.querySelector("[data-dpd-list]");
    if (!modal || modal.hidden || !status || !list || !listPanel) return;
    const revision = ++dpdListRevision;
    dpdListRequest?.abort();
    list.replaceChildren();
    listPanel.setAttribute("aria-busy","false");
    const q = String(query || "").trim();
    if (q.length < 2) {status.textContent = "Zadajte mesto alebo PSČ. Mapu môžete otvoriť kedykoľvek."; return;}
    const mode = getSelected("shipping") === "dpd_box" ? "box" : "pickup";
    const controller = new AbortController();
    dpdListRequest = controller;
    status.textContent = "Načítavame výdajné miesta DPD…";
    listPanel.setAttribute("aria-busy","true");
    try {
      const response = await fetch("/api/dpd-pickup-points?" + new URLSearchParams({ q, mode }), { signal: controller.signal, credentials: "same-origin", cache:"no-store" });
      const data = await response.json();
      if (revision !== dpdListRevision) return;
      if (!response.ok || !data?.ok || !Array.isArray(data.points)) throw new Error("unavailable");
      if (!data.points.length) {status.textContent = "Nenašli sme žiadne miesta. Skúste názov mesta, iné PSČ alebo mapu."; return;}
      status.textContent = data.count > data.points.length ? `Zobrazených ${data.points.length} z ${data.count} miest – spresnite hľadanie.` : `Nájdené miesta: ${data.points.length}`;
      for (const point of data.points) {
        const normalized = normalizeDpdPickup(point);
        if (!normalized.pickup_id || !normalized.pickup_address || !normalized.pickup_zip || !normalized.pickup_city) continue;
        const item = document.createElement("button");
        item.type = "button";
        item.className = "checkout-dpd-result";
        item.dataset.dpdPointId = normalized.pickup_id;
        const symbol = document.createElement("span");
        symbol.className = "checkout-dpd-result-icon";
        symbol.textContent = point.type === "locker" ? "▦" : "⌂";
        symbol.setAttribute("aria-hidden","true");
        const content = document.createElement("span");
        const name = document.createElement("strong");
        name.textContent = normalized.pickup_name;
        const address = document.createElement("small");
        address.textContent = [normalized.pickup_address, normalized.pickup_zip + " " + normalized.pickup_city].join(", ");
        const meta = document.createElement("small");meta.className="checkout-dpd-meta";
        meta.textContent = point.type === "locker" ? "DPD Pickup Box" : "DPD Pickup";
        const action = document.createElement("span");action.className="checkout-dpd-select";action.textContent="Vybrať →";
        content.append(name,address,meta);item.append(symbol,content,action);
        item.addEventListener("click",()=>acceptDpdPickup(point));
        list.append(item);
      }
    } catch {
      if (revision !== dpdListRevision || controller.signal.aborted) return;
      status.textContent = "Zoznam sa nepodarilo načítať. Skúste znova alebo otvorte mapu DPD.";
    } finally {if(revision===dpdListRevision)listPanel.setAttribute("aria-busy","false");}
  }

  function openDpdWidget() {
    const shipping = getSelected("shipping");
    if (!isDpdPickupShipping(shipping)) return;
    const modal = document.querySelector("[data-dpd-modal]");
    const iframe = document.querySelector("[data-dpd-iframe]");
    const subtitle = document.querySelector("[data-dpd-modal-subtitle]");
    const search = document.querySelector("#checkout-dpd-query");
    if (!modal || !iframe) return;
    if (subtitle) subtitle.textContent = shipping === "dpd_box" ? "DPD Pickup Box na Slovensku" : "DPD Pickup miesto na Slovensku";
    dpdPreviousFocus = document.activeElement;
    iframe.removeAttribute("src");
    modal.hidden = false;
    document.body.classList.add("has-dpd-modal");
    setDpdView("list");
    if (search) {
      if(!search.value) search.value=getWidgetZip();
      if(search.value.trim().length<2) fetch("/api/dpd-pickup-points?mode="+(shipping==="dpd_box"?"box":"pickup")+"&q=",{credentials:"same-origin",cache:"no-store"}).catch(()=>{});
      loadDpdList(search.value);
    }
    modal.querySelector("[data-close-dpd-widget]")?.focus({preventScroll:true});
  }

  function closeDpdWidget() {
    ++dpdListRevision;
    dpdListRequest?.abort();
    const modal = document.querySelector("[data-dpd-modal]");
    const iframe = document.querySelector("[data-dpd-iframe]");
    if (modal) modal.hidden = true;
    if (iframe) iframe.removeAttribute("src");
    document.body.classList.remove("has-dpd-modal");
    if (dpdPreviousFocus instanceof HTMLElement && dpdPreviousFocus.isConnected) dpdPreviousFocus.focus({preventScroll:true});
    dpdPreviousFocus = null;
  }

  function loadGlsWidgetScript() {
    if (window.GlsWidget) return Promise.resolve();
    if (glsWidgetLoading) return glsWidgetLoading;

    glsWidgetLoading = new Promise((resolve, reject) => {
      const existing = document.querySelector("script[data-gls-widget-script]");
      if (existing) {
        existing.addEventListener("load", () => resolve(), { once: true });
        existing.addEventListener("error", reject, { once: true });
        return;
      }

      const script = document.createElement("script");
      script.async = true;
      script.dataset.glsWidgetScript = "true";
      script.src = `https://plugin.gls-slovakia.sk/v1/${GLS_WIDGET_KEY}`;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("GLS widget sa nepodarilo načítať."));
      document.head.appendChild(script);
    });

    return glsWidgetLoading;
  }

  async function fetchGlsPickupPoints(query) {
    const search = String(query || "").trim();
    if (search.length < 2) return [];

    const body = new URLSearchParams({
      _request: "App\\Requests\\Frontend\\PickupPlugin\\GetPickupPoints",
      act: "itemsubmit",
      class: "mainclass",
      iid: "1",
      lng: "default",
      tset: "default",
      tname: "default",
      itemclickparam: "filter",
      fulltext: search,
      ctrcode: "SK",
    });

    const response = await fetch(
      `https://plugin.gls-slovakia.sk/?api=${encodeURIComponent(GLS_WIDGET_KEY)}&lang=sk&find=1&noHeader=1&ctrCode=SK&ptFilter=0`,
      {
        method: "POST",
        mode: "cors",
        credentials: "omit",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: body.toString(),
      },
    );

    if (!response.ok) throw new Error("GLS výdajné miesta sa nepodarilo načítať.");
    const payload = await response.json();
    return Array.isArray(payload?.points) ? payload.points : [];
  }

  function mountGlsMobilePickupList(root, initialQuery) {
    if (!window.matchMedia?.("(max-width: 720px)").matches) return;

    root.querySelector("[data-gls-mobile-results]")?.remove();

    const panel = document.createElement("section");
    panel.className = "gls-mobile-results";
    panel.dataset.glsMobileResults = "true";
    panel.setAttribute("aria-label", "Rolovateľný zoznam GLS výdajných miest");

    const searchForm = document.createElement("form");
    searchForm.className = "gls-mobile-results-search";
    searchForm.setAttribute("role", "search");

    const searchLabel = document.createElement("label");
    searchLabel.className = "gls-mobile-results-label";
    searchLabel.textContent = "Výdajné miesta v okolí";

    const searchRow = document.createElement("span");
    searchRow.className = "gls-mobile-results-search-row";

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.inputMode = "search";
    searchInput.autocomplete = "postal-code";
    searchInput.placeholder = "PSČ alebo mesto";
    searchInput.value = String(initialQuery || "");
    searchInput.setAttribute("aria-label", "PSČ alebo mesto pre GLS výdajné miesto");

    const searchButton = document.createElement("button");
    searchButton.type = "submit";
    searchButton.textContent = "Hľadať";

    searchRow.append(searchInput, searchButton);
    searchLabel.append(searchRow);
    searchForm.append(searchLabel);

    const list = document.createElement("div");
    list.className = "gls-mobile-results-list";
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-live", "polite");

    panel.append(searchForm, list);
    root.append(panel);

    let requestId = 0;

    const renderStatus = (message, isError = false) => {
      list.replaceChildren();
      const status = document.createElement("p");
      status.className = `gls-mobile-results-status${isError ? " is-error" : ""}`;
      status.textContent = message;
      list.append(status);
    };

    const selectPoint = (point) => {
      const normalized = normalizeGlsPickup({
        ...point,
        isparcellocker: Boolean(point?.isParcelLocker),
      });
      if (!normalized.pickup_id) return;

      normalized.pickup_lat = String(point?.lat || "");
      normalized.pickup_lng = String(point?.lng || "");
      normalized.cod_allowed = typeof point?.isCodHandler === "boolean" ? point.isCodHandler : null;

      selectedGlsPickup = normalized;
      trackCheckout("pickup_selected", { label:"gls" });
      const input = document.querySelector("#GLSPickupPointResult");
      if (input) input.value = normalized.raw_result || normalized.pickup_id;
      savePickupState();
      renderPickupSummary();
      refreshCheckoutProgress();
      closeGlsWidget();
    };

    const renderPoints = (points) => {
      list.replaceChildren();

      if (!points.length) {
        renderStatus("Pre zadané miesto sme nenašli GLS ParcelShop ani Balíkomat.", true);
        return;
      }

      points.forEach((point) => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "gls-mobile-result";
        item.setAttribute("role", "option");

        const icon = document.createElement("span");
        icon.className = `gls-mobile-result-icon${point?.isParcelLocker ? " is-locker" : " is-shop"}`;
        icon.textContent = point?.isParcelLocker ? "▦" : "⌂";
        icon.setAttribute("aria-hidden", "true");

        const content = document.createElement("span");
        content.className = "gls-mobile-result-content";

        const title = document.createElement("strong");
        title.textContent = String(point?.title || "GLS výdajné miesto");

        const address = document.createElement("small");
        address.textContent = String(point?.address || "Adresa bude uvedená po výbere");

        const meta = document.createElement("span");
        meta.className = "gls-mobile-result-meta";
        const type = point?.isParcelLocker ? "Balíkomat" : "ParcelShop";
        const distance = String(point?.distance || "").trim();
        meta.textContent = distance && distance !== "0,0" ? `${type} · ${distance} km` : type;

        const arrow = document.createElement("span");
        arrow.className = "gls-mobile-result-arrow";
        arrow.textContent = "›";
        arrow.setAttribute("aria-hidden", "true");

        content.append(title, address, meta);
        item.append(icon, content, arrow);
        item.addEventListener("click", () => selectPoint(point));
        list.append(item);
      });
    };

    const loadPoints = async (query) => {
      const currentRequest = ++requestId;
      const search = String(query || "").trim();

      if (search.length < 2) {
        renderStatus("Zadajte PSČ alebo mesto a zobrazíme najbližšie výdajné miesta.");
        return;
      }

      renderStatus("Načítavam najbližšie GLS výdajné miesta...");

      try {
        const points = await fetchGlsPickupPoints(search);
        if (currentRequest !== requestId) return;
        renderPoints(points);
      } catch {
        if (currentRequest !== requestId) return;
        renderStatus("Zoznam sa nepodarilo načítať. Skontrolujte pripojenie alebo skúste hľadanie znova.", true);
      }
    };

    searchForm.addEventListener("submit", (event) => {
      event.preventDefault();
      loadPoints(searchInput.value);
    });

    loadPoints(searchInput.value);
  }

  async function openGlsWidget() {
    const shipping = getSelected("shipping");

    if (!isGlsPickupShipping(shipping)) return;

    const modal = document.querySelector("[data-gls-modal]");
    const subtitle = document.querySelector("[data-gls-modal-subtitle]");
    const root = document.querySelector("#gls-widget-root");

    if (!modal || !root) return;

    modal.hidden = false;
    document.body.classList.add("has-gls-modal");
    root.innerHTML = `<div class="gls-widget-loading">Načítavam GLS mapu...</div>`;

    const isMobileGlsWidget = Boolean(
      window.matchMedia && window.matchMedia("(max-width: 720px)").matches,
    );
    const zip = getWidgetZip();

    if (subtitle) {
      subtitle.textContent = isMobileGlsWidget
        ? "Vyhľadajte PSČ alebo mesto a vyberte výdajné miesto"
        : "Vyberte GLS ParcelShop alebo Balíkomat na Slovensku";
    }

    // Na mobile používame iba vlastný prehľadný zoznam. Oficiálny GLS widget
    // by zobrazil druhé vyhľadávanie aj druhý zoznam nad naším výberom.
    if (isMobileGlsWidget) {
      root.innerHTML = "";
      root.classList.add("is-mobile-list-only");
      mountGlsMobilePickupList(root, zip);
      return;
    }

    root.classList.remove("is-mobile-list-only");

    try {
      await loadGlsWidgetScript();

      if (!window.GlsWidget || typeof window.GlsWidget.open !== "function") {
        throw new Error("GLS widget nie je dostupný.");
      }

      root.innerHTML = "";

      const options = {
        lang: "sk",
        renderTo: "#gls-widget-root",
        find: 1,
        noHeader: 0,
        ctrCode: "SK",
      };

      if (zip) {
        options.location = zip;
      }

      window.GlsWidget.open((point) => {
        const normalized = normalizeGlsPickup(point);
        if (!normalized.pickup_id) return;

        selectedGlsPickup = normalized;
        trackCheckout("pickup_selected", { label:"gls" });
        const input = document.querySelector("#GLSPickupPointResult");
        if (input) input.value = normalized.raw_result || normalized.pickup_id;
        savePickupState();
        renderPickupSummary();
        refreshCheckoutProgress();

        if (window.GlsWidget && typeof window.GlsWidget.close === "function") {
          window.GlsWidget.close();
        }

        closeGlsWidget();
      }, options);

    } catch (error) {
      root.innerHTML = `
        <div class="gls-widget-error">
          <strong>GLS mapu sa nepodarilo načítať.</strong>
          <p>${error.message || "Skúste to znova alebo zvoľte kuriéra na adresu."}</p>
        </div>
      `;
    }
  }

  function closeGlsWidget() {
    const modal = document.querySelector("[data-gls-modal]");
    const root = document.querySelector("#gls-widget-root");

    try {
      if (window.GlsWidget && typeof window.GlsWidget.close === "function") {
        window.GlsWidget.close();
      }
    } catch {
      // noop
    }

    if (modal) modal.hidden = true;
    if (root) {
      root.innerHTML = "";
      root.classList.remove("is-mobile-list-only");
    }
    document.body.classList.remove("has-gls-modal");
  }

  function setupPickupWidgets() {
    document.querySelector("[data-open-pickup-widget]")?.addEventListener("click", openPickupWidget);

    document.querySelector("[data-close-dpd-widget]")?.addEventListener("click", closeDpdWidget);
    document.querySelectorAll("[data-dpd-view]").forEach(button => button.addEventListener("click", () => setDpdView(button.dataset.dpdView)));
    document.querySelector("[data-dpd-search]")?.addEventListener("submit", event => {
      event.preventDefault();
      loadDpdList(document.querySelector("#checkout-dpd-query")?.value);
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && document.body.classList.contains("has-dpd-modal")) {event.preventDefault();closeDpdWidget();}
    });
    document.querySelector("[data-dpd-modal]")?.addEventListener("click", (event) => {
      if (event.target.matches("[data-dpd-modal]")) closeDpdWidget();
    });

    document.querySelector("[data-close-gls-widget]")?.addEventListener("click", closeGlsWidget);
    document.querySelector("[data-gls-modal]")?.addEventListener("click", (event) => {
      if (event.target.matches("[data-gls-modal]")) closeGlsWidget();
    });

    window.addEventListener("message", (event) => {
      const data = event.data;
      if (!data || !data.dpdWidget) return;

      if (data.dpdWidget.message === "widgetClose") {
        closeDpdWidget();
        return;
      }

      const normalized = normalizeDpdPickup(data.dpdWidget);
      if (!normalized.pickup_id) return;

      selectedDpdPickup = normalized;
      trackCheckout("pickup_selected", { label:"dpd" });
      const input = document.querySelector("#DPDPickupPointResult");
      if (input) input.value = normalized.raw_result || normalized.pickup_id;
      savePickupState();
      renderPickupSummary();
      refreshCheckoutProgress();
      closeDpdWidget();
    }, false);

    renderPickupSummary();
  }

  let tmOrderSubmitting = false;

  function checkoutRequestId(cart) {
    const cartSignature = checkoutCartSignature(cart);
    try {
      const stored = readJsonStorage(CHECKOUT_INTENT_KEY);
      const acceptedRequestId = readSubmittedOrder()?.requestId;
      let value = stored?.cartSignature === cartSignature ? String(stored.requestId || "") : "";
      if (!value && !stored) value = sessionStorage.getItem("tm_checkout_request_id") || "";
      // Keep retries of uncertain submissions stable, but never reuse a known
      // accepted order's ID for a new shopping cart.
      if (value === acceptedRequestId) value = "";
      if (!value) {
        value = `checkout-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      }
      sessionStorage.setItem("tm_checkout_request_id", value);
      localStorage.setItem(CHECKOUT_INTENT_KEY, JSON.stringify({ requestId: value, cartSignature, savedAt: Date.now() }));
      return value;
    } catch {
      return `checkout-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    }
  }

  function setSubmitDisabled(disabled) {
    document.querySelectorAll("[data-submit-order], [data-mobile-submit-order]").forEach((button) => {
      button.disabled = disabled;
      button.setAttribute("aria-busy", disabled ? "true" : "false");
    });
    document.querySelectorAll('[name="shipping"], [name="payment"]').forEach((control) => {
      control.disabled = disabled || Boolean(control.closest("[data-wallet-option]")?.hidden);
    });
  }

  function setSubmitProgress(visible, message = "Prosím, chvíľu počkajte a nezatvárajte túto stránku.") {
    const overlay = document.querySelector("[data-checkout-submit-overlay]");
    const messageNode = document.querySelector("[data-checkout-submit-message]");
    const checkout = document.querySelector("[data-checkout-form]");
    if (messageNode) messageNode.textContent = message;
    if (overlay) overlay.hidden = !visible;
    checkout?.setAttribute("aria-busy", visible ? "true" : "false");
    document.body.classList.toggle("has-checkout-submit-overlay", visible);
  }

  // The final action stays fixed on a phone even when the customer is
  // reading the first item. Surface any changed price or failure above it.
  function showMobileOrderError() {
    const mobileTerms = document.querySelector(".checkout-review-terms:not([hidden])");
    if (mobileTerms) requestAnimationFrame(() => mobileTerms.scrollIntoView({
      block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
    }));
  }

  async function submitOrder(event) {
    event?.preventDefault?.();
    if (tmOrderSubmitting) return;
    const status = document.querySelector("[data-order-status]");
    renderCheckoutSummary();

    let cart = readCart();

    if (cart.length === 0) {
      trackCheckout("checkout_validation_error", { step:"summary", reason:"empty_cart" });
      status.textContent = "Košík je prázdny. Vráťte sa späť do košíka.";
      status.className = "order-status is-error";
      return;
    }

    const resumeOnlinePayment = submittedGoPayForCart(cart) && isOnlinePayment(getSelected("payment") || "gopay");
    if (!resumeOnlinePayment) {
      if (!validateCheckout()) {
        status.textContent = document.querySelector('#terms[aria-invalid="true"]')
          ? "Potvrďte oboznámenie sa s podmienkami."
          : "Skontrolujte zvýraznené povinné údaje.";
        status.className = "order-status is-error";
        return;
      }

      trackCheckout("checkout_step", { step:"details_valid", action:"completed" });
      const pendingBenefits = couponLoadPromise || (!tmBenefitsReady ? loadCheckoutBenefits() : undefined);
      const submittedBenefitsRevision = couponRevision;
      if (pendingBenefits) await pendingBenefits;
      if (tmOrderSubmitting || submittedBenefitsRevision !== couponRevision) {
        if (!tmOrderSubmitting) trackCheckout("checkout_submit_error", { step:"summary", reason:"benefits_changed" });
        return;
      }
      if (!tmBenefitsReady) {
        trackCheckout("checkout_submit_error", { step:"summary", reason:"benefits_unavailable" });
        status.textContent = "Osobné zľavy sa nepodarilo overiť. Skúste odoslanie o chvíľu znova.";
        status.className = "order-status is-error";
        showMobileOrderError();
        return;
      }
      if (pendingBenefits) {
        cart = readCart();
        if (!cart.length || !validateCheckout()) return;
      }
    }

    const selectedPayment = getSelected("payment") || "gopay";
    const alreadySubmitted = submittedGoPayForCart(cart);
    if (alreadySubmitted && isOnlinePayment(selectedPayment)) {
      tmOrderSubmitting = true;
      setSubmitDisabled(true);
      status.textContent = "Táto objednávka už bola odoslaná. Otváram jej platbu a stav...";
      status.className = "order-status is-success";
      setSubmitProgress(true, "Objednávku už evidujeme. Novú objednávku nevytvárame.");
      const statusUrl = alreadySubmitted.paymentId
        ? `/platba-dokoncena?id=${encodeURIComponent(alreadySubmitted.paymentId)}`
        : String(alreadySubmitted.gwUrl || "/platba-dokoncena");
      window.location.href = statusUrl;
      return;
    }

    const offerTotals = pricedCart(cart);
    const orderPreview = {
      cartExit: orderCartExit(exitAssignment, offerTotals.exitDiscount),
      ...(offerTotals.exitDiscount > 0 ? { exitDiscount: offerTotals.exitDiscount } : {}),
      cart,
      pricing: cartPricing(cart),
      contact: {
        email: document.querySelector("#email").value,
        phone: document.querySelector("#phone").value,
      },
      billing: {
        companyEnabled: document.querySelector("#company_enabled")?.checked || false,
        ico: document.querySelector('[name="ico"]')?.value || "",
        dic: document.querySelector('[name="dic"]')?.value || "",
        icDph: document.querySelector('[name="icdph"]')?.value || "",
        company: document.querySelector('[name="company"]')?.value || "",
        firstName: document.querySelector('[name="first_name"]')?.value || "",
        lastName: document.querySelector('[name="last_name"]')?.value || "",
        address: document.querySelector('[name="address"]')?.value || "",
        city: document.querySelector('[name="city"]')?.value || "",
        zip: document.querySelector('[name="zip"]')?.value || "",
      },
      delivery: {
        differentAddress: needsPickupShipping(getSelected("shipping")) ? false : (document.querySelector("#different_address")?.checked || false),
        firstName: document.querySelector('[name="delivery_first_name"]')?.value || "",
        lastName: document.querySelector('[name="delivery_last_name"]')?.value || "",
        email: document.querySelector('[name="delivery_email"]')?.value || "",
        phone: document.querySelector('[name="delivery_phone"]')?.value || "",
        street: document.querySelector('[name="delivery_street"]')?.value || "",
        city: document.querySelector('[name="delivery_city"]')?.value || "",
        zip: document.querySelector('[name="delivery_zip"]')?.value || "",
      },
      shipping: {
        method: getSelected("shipping"),
        ...(SHIPPING[getSelected("shipping")] || SHIPPING.dpd_courier),
        pickup: getSelectedPickup(),
      },
      payment: getSelected("payment"),
      orderNote: document.querySelector("#order_note")?.value || "",
      coupon: tmCoupon?.ok ? { code: tmCoupon.code, label: tmCoupon.label || "Kupónová zľava", discount: couponDiscountForTotal(cartPricing(cart).subtotal - cartPricing(cart).discount) } : null,
      loyalty: {
        apply: tmLoyaltyApply,
        discount: offerTotals.loyaltyDiscount,
      },
      termsAccepted: document.querySelector("#terms")?.checked === true,
      // An absent or undisplayed control must never release the order to Heureka.
      heurekaOptOut: surveyChoice(),
      createdAt: new Date().toISOString(),
      requestId: checkoutRequestId(cart),
    };

    localStorage.setItem("tm_last_order_preview", JSON.stringify(orderPreview));

    const onlinePaymentSelected = isOnlinePayment(orderPreview.payment);
    const isGoPayRecovery = Boolean(alreadySubmitted?.paymentId && !onlinePaymentSelected);

    let diagnosticFailure = "network";
    try {
      tmOrderSubmitting = true;
      setSubmitDisabled(true);
      status.textContent = onlinePaymentSelected ? "Vytváram GoPay platbu..." : (isGoPayRecovery ? "Mením spôsob platby..." : "Ukladám objednávku...");
      status.className = "order-status";
      const endpoint = onlinePaymentSelected
        ? "/api/gopay-create"
        : (isGoPayRecovery ? "/api/gopay-change-payment" : "/api/order-create");
      const requestOptions = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-TM-Idempotency-Key": orderPreview.requestId,
        },
        body: JSON.stringify({ ...orderPreview, attribution: checkoutAttribution() }),
      };
      if (isGoPayRecovery) {
        requestOptions.body = JSON.stringify({ ...orderPreview, paymentId: alreadySubmitted.paymentId });
      }
      trackCheckout("shipping_select", { label: getSelected("shipping") });
      trackCheckout("payment_select", { label: orderPreview.payment });
      trackCheckout("order_submit");
      const response = await fetch(endpoint, requestOptions);
      diagnosticFailure = response.status >= 500 ? "server" : response.status >= 400 ? "validation" : onlinePaymentSelected ? "payment" : "unknown";

      const data = await response.json();
      if (!response.ok && data.code === 'EXIT_OFFER_CHANGED' && data.orderCreated === false) {
        diagnosticFailure = 'offer_changed';
        updateCartExit(readCartExit()?.id, { accepted:false });
        await loadCheckoutBenefits(undefined, true);
        throw new Error(data.error);
      }
      if (!response.ok && data.code === "COUPON_UNAVAILABLE" && data.orderCreated === false) {
        diagnosticFailure = "coupon_unavailable";
        localStorage.removeItem("tm_coupon_v1");
        invalidateCartBenefits();
        await loadCheckoutBenefits(undefined, true);
        throw new Error("Kupón už nie je dostupný. Zľavy a celkovú sumu sme aktualizovali. Skontrolujte sumu a odošlite objednávku znova, prípadne zvoľte Nepoužiť kupón.");
      }

      if (onlinePaymentSelected) {
        if (!response.ok || !data.ok || !data.gwUrl) {
          throw new Error(data.error || "Nepodarilo sa vytvoriť GoPay platbu.");
        }

        trackCheckout('order_created',{label:orderPreview.payment});
        localStorage.removeItem("tm_coupon_v1");
        localStorage.removeItem("tm_loyalty_apply");
        status.textContent = "Presmerujem vás na GoPay...";
        status.className = "order-status is-success";
        setSubmitProgress(true, "Objednávka je pripravená. Presmerujeme vás na bezpečnú platbu GoPay.");
        try {
          acceptSubmittedOrder(cart, {
            requestId: orderPreview.requestId,
            paymentId: String(data.paymentId || ""),
            orderNumber: String(data.orderNumber || ""),
            gwUrl: String(data.gwUrl || ""),
          });
        } catch {}
        window.location.href = data.gwUrl;
        return;
      }

      if (!response.ok || !data.ok || !data.orderId) {
        throw new Error(data.error || "Nepodarilo sa uložiť objednávku.");
      }

      trackCheckout("order_created",{label:orderPreview.payment});
      localStorage.removeItem(exitStateKey);
      localStorage.setItem("tm_cart_v1", "[]");
      for (const alias of ["tonerymaxim_cart", "cart", "tm_cart"]) localStorage.removeItem(alias);
      localStorage.removeItem("tm_coupon_disabled_v1");
      invalidateCartBenefits();
      localStorage.removeItem("tm_coupon_v1");
      localStorage.removeItem("tm_loyalty_apply");
      localStorage.removeItem(CHECKOUT_INTENT_KEY);
      localStorage.removeItem(SUBMITTED_GOPAY_KEY);
      status.textContent = "Objednávka bola uložená. Presmerujem vás na potvrdenie...";
      status.className = "order-status is-success";
      setSubmitProgress(true, "Objednávka bola úspešne uložená. Otvárame potvrdenie objednávky.");
      try { sessionStorage.removeItem("tm_checkout_request_id"); } catch {}
      try {
        if (data.purchase && data.purchase.transaction_id === String(data.orderNumber)) {
          sessionStorage.setItem("tm_purchase_receipt", JSON.stringify({ purchase: data.purchase, total: data.total }));
        }
        sessionStorage.setItem("tm_confirmed_order", String(data.orderNumber || ""));
      } catch {}
      window.location.href = `/platba-dokoncena?order=${encodeURIComponent(data.orderNumber || "—")}&method=${encodeURIComponent(orderPreview.payment)}`;
    } catch (error) {
      trackCheckout("checkout_submit_error", { step:"summary", reason:diagnosticFailure });
      status.textContent = error.message || "Nepodarilo sa dokončiť objednávku.";
      status.className = "order-status is-error";
      setSubmitDisabled(false);
      setSubmitProgress(false);
      tmOrderSubmitting = false;
      openCheckoutStep("summary", !isCheckoutMobileLayout());
      showMobileOrderError();
    }
  }



  function isCheckoutMobileLayout() {
    return window.matchMedia("(max-width: 920px), (hover: none) and (pointer: coarse)").matches;
  }

  function checkoutScrollOffset() {
    const header = document.querySelector(".checkout-page .site-header");
    const guide = isCheckoutMobileLayout() ? document.querySelector("[data-checkout-mobile-guide]") : null;
    const bottom = Math.max(header?.getBoundingClientRect().bottom || 0, guide?.getBoundingClientRect().bottom || 0);
    return Math.max(16, Math.ceil(bottom) + 12);
  }

  function scrollToCheckoutElement(element, behavior = "smooth") {
    if (!(element instanceof Element)) return;
    const label = isCheckoutMobileLayout() && element.matches("input.is-invalid,select.is-invalid,textarea.is-invalid")
      ? element.closest("label") : null;
    const top = Math.max(0, window.scrollY + (label || element).getBoundingClientRect().top - checkoutScrollOffset());
    window.scrollTo({ top, behavior });
  }

  const bar = document.querySelector("[data-checkout-mobile-sticky]");
  const syncDesktopReview = setupDesktopReview();
  const followAction = purchaseBar(bar);
  const barNext = bar?.querySelector("[data-bar-next]");
  let reviewing = false;
  let deliveryPhase = "shipping";

  function refreshCheckoutCostPresentation(stepName) {
    const layout = document.querySelector("[data-checkout-form]");
    if (!layout) return;
    const step = stepName || (reviewing ? "summary" : document.querySelector("[data-checkout-step].is-active")?.dataset.checkoutStep || "contact");
    const shippingConfirmed = step === "billing" || step === "summary" || (step === "delivery" && deliveryPhase === "payment");
    const isFinal = tmBenefitsReady && shippingConfirmed && deliverySelectionIsComplete()
      && (step === "billing" || step === "summary" || paymentChangedByCustomer);
    layout.dataset.costMode = isFinal ? "final" : shippingConfirmed && tmBenefitsReady ? "shipping" : "goods";
    const caption = isFinal ? (step === "summary" ? "Celkom na úhradu" : "Celkom s DPH") : tmBenefitsReady ? "Za tovar s DPH" : "Pred osobnými zľavami";
    const amount = document.querySelector(isFinal ? "[data-summary-total]" : "[data-summary-goods]")?.textContent || "—";
    for (const selector of ["[data-bar-caption]","[data-top-total-caption]","[data-guide-total-caption]"]) {
      const el = document.querySelector(selector); if (el) el.textContent = caption;
    }
    for (const selector of ["[data-mobile-total]","[data-mobile-summary-total]","[data-checkout-top-total]","[data-guide-total]"]) {
      const el = document.querySelector(selector); if (el) el.textContent = amount;
    }
  }

  function showBarStep(stepName) {
    if (!barNext) return;
    const final = stepName === "summary" && reviewing && getCompletedCheckoutSteps() === 3;
    const active = stepName === "summary" ? ["contact", "delivery", "billing"][Math.min(2,getCompletedCheckoutSteps())] : stepName;
    const next = document.querySelector(`[data-checkout-step="${active}"] [data-checkout-next]`);
    const order = bar.querySelector("[data-mobile-submit-order]");
    bar.classList.toggle("is-checkout-final", final);
    order.hidden = !final;
    barNext.hidden = final;
    refreshCheckoutCostPresentation(stepName);
    if (!final && next) {
      barNext.dataset.step = active;
      barNext.textContent = next.textContent.replace("→","").trim();
      barNext.disabled = next.disabled;
    }
    followAction(final ? document.querySelector("[data-submit-order]") : next);
  }
  barNext?.addEventListener("click", () => {
    const step = barNext.dataset.step;
    const section = document.querySelector(`[data-checkout-step="${step}"]`);
    if (!section?.classList.contains("is-active") || reviewing) return openCheckoutStep(step);
    section.querySelector("[data-checkout-next]")?.click();
  });

  let lastTrackedProgress = -1;
  function updateMobileCheckoutGuide(stepName) {
    const guide = document.querySelector("[data-checkout-mobile-guide]");
    if (!guide) return;
    const details = {
      contact: { index: 1, title: "Kontaktné údaje" },
      delivery: { index: 2, title: "Doprava a platba" },
      billing: { index: 3, title: "Fakturačné údaje" },
      summary: { index: 4, title: "Kontrola objednávky" },
    };
    const current = details[stepName] || details.contact;
    const label = guide.querySelector("[data-checkout-mobile-step-label]");
    const title = guide.querySelector("[data-checkout-mobile-step-title]");
    const progress = guide.querySelector("[data-checkout-mobile-progress]");
    const progressTrack = guide.querySelector("[data-checkout-mobile-progress-track]");
    const completedSteps = getCompletedCheckoutSteps();
    if (completedSteps !== lastTrackedProgress) {
      try { if (window.tmTrackAnalytics?.('checkout_progress',{ meta:{step:['none','contact','delivery','billing'][completedSteps]} })) lastTrackedProgress = completedSteps; } catch {}
    }
    if (label) label.textContent = `Krok ${current.index} zo 4`;
    const back = guide.querySelector("[data-checkout-back]");
    if (back) back.textContent = stepName === "contact" ? "← Košík" : "← Späť";
    if (title) title.textContent = current.title;
    if (progress) progress.style.width = `${(current.index / 4) * 100}%`;
    if (progressTrack) {
      progressTrack.setAttribute("aria-valuenow", String(current.index));
      progressTrack.setAttribute("aria-valuetext", `Krok ${current.index} zo 4`);
    }
    showBarStep(stepName);
    document.querySelectorAll("[data-desktop-step]").forEach(button => {
      const name = button.dataset.desktopStep;
      const index = details[name]?.index || 1;
      button.classList.toggle("is-active", name === stepName);
      button.classList.toggle("is-done", index < current.index);
      button.disabled = index > current.index;
      if(name===stepName) button.setAttribute("aria-current","step");
      else button.removeAttribute("aria-current");
    });
  }

  let tmDeliveryStepConfirmed = false;

  function checkoutFieldsAreComplete(stepName) {
    const step = document.querySelector(`[data-checkout-step="${stepName}"]`);
    if (!step) return false;
    return Array.from(step.querySelectorAll("input[required]")).every((input) => !fieldErrorMessage(input));
  }

  function deliverySelectionIsComplete() {
    if (!tmDeliveryStepConfirmed || !getSelected("shipping") || !getSelected("payment")) return false;
    const shippingType = getSelected("shipping");
    if (isDpdPickupShipping(shippingType)) return Boolean(selectedDpdPickup);
    if (isGlsPickupShipping(shippingType)) return Boolean(selectedGlsPickup);
    return true;
  }

  function getCompletedCheckoutSteps() {
    let completed = 0;
    if (!checkoutFieldsAreComplete("contact")) return completed;
    completed = 1;
    if (!deliverySelectionIsComplete()) return completed;
    completed = 2;
    if (!checkoutFieldsAreComplete("billing")) return completed;
    return 3;
  }

  function refreshCheckoutProgress() {
    const activeStep = document.querySelector("[data-checkout-step].is-active")?.dataset.checkoutStep || "contact";
    const summaryOpen = reviewing && document.querySelector(".checkout-summary")?.classList.contains("is-open");
    if (summaryOpen) renderReviewDetails();
    updateMobileCheckoutGuide(summaryOpen ? "summary" : activeStep);
  }

  function syncMobileCheckoutGuidePosition() {
    // Desktop does not display the mobile guide or use its CSS offsets.
    if (!isCheckoutMobileLayout()) return;
    const guide = document.querySelector("[data-checkout-mobile-guide]");
    const header = document.querySelector(".checkout-page .site-header");
    if (!guide || !header) return;
    // Read all geometry before writing styles; the trust bar extends below the header.
    const bar = header.querySelector(".tm-trust-bar");
    const bottom = Math.max(header.getBoundingClientRect().bottom, bar?.getBoundingClientRect().bottom || 0);
    const top = `${Math.ceil(bottom)}px`;
    const height = `${Math.max(0, Math.ceil(guide.getBoundingClientRect().height))}px`;
    const rootStyle = document.documentElement.style;
    if (guide.style.getPropertyValue("--checkout-mobile-guide-top") !== top) {
      guide.style.setProperty("--checkout-mobile-guide-top", top);
    }
    if (rootStyle.getPropertyValue("--checkout-mobile-guide-height") !== height) {
      rootStyle.setProperty("--checkout-mobile-guide-height", height);
    }
  }

  function setupCheckoutGuideGeometry() {
    const media = window.matchMedia("(max-width: 920px), (hover: none) and (pointer: coarse)");
    const header = document.querySelector(".checkout-page .site-header");
    const trustBar = header?.querySelector(".tm-trust-bar");
    const guide = document.querySelector("[data-checkout-mobile-guide]");
    if (!header || !guide) return;
    let frame = null;
    let observing = false;
    function schedule() {
      if (!media.matches || frame !== null) return;
      // Never change layout during ResizeObserver delivery (notably in WebKit).
      frame = window.requestAnimationFrame(() => {
        frame = null;
        syncMobileCheckoutGuidePosition();
        // Reserve the fixed bar once, including its safe area and wrapped labels.
        if (bar) {
          const rootStyle = document.documentElement.style;
          const height = bar.offsetHeight + "px";
          if (rootStyle.getPropertyValue("--checkout-bar-height") !== height)
            rootStyle.setProperty("--checkout-bar-height", height);
        }
      });
    }
    const observer = "ResizeObserver" in window ? new ResizeObserver(schedule) : null;
    function refresh() {
      if (!media.matches) {
        if (observing) { observer.disconnect(); observing = false; }
        if (frame !== null) { window.cancelAnimationFrame(frame); frame = null; }
        return;
      }
      if (observer && !observing) {
        observer.observe(header);
        if (trustBar) observer.observe(trustBar);
        observer.observe(guide);
        if (bar) observer.observe(bar, { box: "border-box" });
        observing = true;
      }
      schedule();
    }
    // Preserve the initial mobile geometry before the first customer interaction.
    syncMobileCheckoutGuidePosition();
    refresh();
    window.addEventListener("resize", refresh, { passive: true });
    media.addEventListener("change", refresh);
  }

  function renderReviewDetails() {
    const write = (selector, value) => {
      const node = document.querySelector(selector);
      if (node) node.textContent = value;
    };
    const field = name => getInput(name)?.value?.trim() || "";
    const pickup = getSelectedPickup();
    const shipping = SHIPPING[getSelected("shipping")]?.label || "";
    const company = document.querySelector("#company_enabled")?.checked;
    const different = !pickup && document.querySelector("#different_address")?.checked;
    write("[data-review-contact]", [field("email"), field("phone")].filter(Boolean).join(" · "));
    write("[data-review-shipping]", [shipping, pickup?.pickup_name, pickup?.pickup_address, pickup?.pickup_city].filter(Boolean).join(" · "));
    const dispatch = document.querySelector("[data-dispatch]")?.textContent;
    const arrival = document.querySelector("[data-arrival]")?.textContent;
    write("[data-review-eta]", dispatch || arrival || "");
    if (dispatch && arrival) {
      const detail = document.createElement("span");
      detail.className = "review-arrival";
      detail.textContent = " · " + arrival;
      document.querySelector("[data-review-eta]")?.append(detail);
    }
    write("[data-review-payment]", getSelected("payment") === "bank_prepaid" ? "Bankový prevod vopred" : PAYMENT[getSelected("payment")]?.label || "");
    write("[data-review-billing]", [company ? field("company") : "", field("first_name") + " " + field("last_name"), field("address"), field("zip") + " " + field("city")].filter(Boolean).join(" · "));
    write("[data-review-address]", different ? "Doručenie: " + [field("delivery_first_name") + " " + field("delivery_last_name"), field("delivery_street"), field("delivery_zip") + " " + field("delivery_city")].join(" · ") : "");
  }

  function setSummaryOpen(open) {
    document.querySelector(".checkout-summary")?.classList.toggle("is-open", open);
    document.querySelector("[data-mobile-summary-toggle]")?.setAttribute("aria-expanded", String(open));
    document.querySelector("[data-checkout-top-summary]")?.setAttribute("aria-expanded", String(open));
  }

  function setDeliveryPhase(phase, shouldScroll = true) {
    deliveryPhase = phase;
    const section = document.querySelector('[data-checkout-step="delivery"]');
    if (!section) return;
    section.classList.toggle("is-payment-phase", phase === "payment");
    renderPickupSummary();
    refreshCheckoutProgress();
    if (shouldScroll) window.requestAnimationFrame(() => scrollToCheckoutElement(section));
  }

  function openCheckoutStep(stepName, shouldScroll = true, phase = "shipping") {
    const steps = Array.from(document.querySelectorAll("[data-checkout-step]"));
    if (!steps.length) return;

    trackCheckout("checkout_step", { step:stepName, action:"opened" });
    reviewing = stepName === "summary";
    const layout = document.querySelector("[data-checkout-form]");
    layout?.classList.toggle("is-reviewing", reviewing);
    syncDesktopReview();
    const review = document.querySelector("[data-checkout-review]");
    // A single checkbox keeps the same choice when editing contact details or resizing.
    const survey = layout?.querySelector("[data-heureka-survey]");
    const slot = reviewing ? review : layout?.querySelector("[data-survey-contact]");
    if (survey && slot && survey.parentElement !== slot) slot.append(survey);
    if (review) review.hidden = !reviewing;
    if (reviewing) renderReviewDetails();
    else setSummaryOpen(false);
    const target = steps.find((step) => step.dataset.checkoutStep === (reviewing ? "billing" : stepName)) || steps[0];
    steps.forEach((step) => step.classList.toggle("is-active", step === target));
    if (stepName === "delivery") setDeliveryPhase(phase, false);

    if (stepName === "summary") {
      const summary = document.querySelector(".checkout-summary");
      setSummaryOpen(true);
      updateMobileCheckoutGuide("summary");
      if (shouldScroll) window.requestAnimationFrame(() => {
        // The fixed mobile guide gets shorter on review. Let its observer settle
        // without animating to an obsolete offset from the billing step.
        if (isCheckoutMobileLayout()) window.scrollTo({ top: 0, behavior: "instant" });
        else scrollToCheckoutElement(document.querySelector(".checkout-progress") || review || summary);
      });
      return;
    }

    updateMobileCheckoutGuide(stepName);
    if (shouldScroll) {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => scrollToCheckoutElement(target));
      });
    }
  }

  function setupMobileCheckoutSteps() {
    const steps = Array.from(document.querySelectorAll("[data-checkout-step]"));
    if (!steps.length) return;

    if (!steps.some((step) => step.classList.contains("is-active"))) {
      steps[0].classList.add("is-active");
    }

    document.querySelectorAll("[data-checkout-step-head]").forEach((head) => {
      head.addEventListener("click", () => {
        if (!isCheckoutMobileLayout()) return;
        const step = head.closest("[data-checkout-step]");
        if (!step) return;
        openCheckoutStep(step.dataset.checkoutStep, true);
      });
    });

    document.querySelectorAll("[data-checkout-next]").forEach((button) => {
      button.addEventListener("click", () => {
        const currentStep = button.closest("[data-checkout-step]");
        if (currentStep?.dataset.checkoutStep === "delivery" && needsPickupShipping(getSelected("shipping")) && !getSelectedPickup()) {
          const chooser = document.querySelector("[data-open-pickup-widget]");
          if (chooser && !chooser.disabled) {
            trackCheckout("checkout_validation_error", { step:"delivery", reason:"pickup_missing" });
            chooser.click();
            return;
          }
        }
        if (currentStep && !validateMobileCheckoutStep(currentStep)) return;
        if (currentStep?.dataset.checkoutStep === "delivery" && deliveryPhase === "shipping") {
          if (!getSelected("shipping")) return;
          setDeliveryPhase("payment");
          return;
        }
        if (currentStep) trackCheckout("checkout_step", { step:currentStep.dataset.checkoutStep, action:"completed" });
        if (currentStep?.dataset.checkoutStep === "delivery") { tmDeliveryStepConfirmed = true; paymentChangedByCustomer = true; }
        refreshCheckoutProgress();
        openCheckoutStep(button.dataset.checkoutNext || "contact", true);
      });
    });

    const backStep = () => {
      const active = document.querySelector("[data-checkout-step].is-active")?.dataset.checkoutStep || "contact";
      if (reviewing) return openCheckoutStep("billing");
      if (active === "billing") return openCheckoutStep("delivery", true, "payment");
      if (active === "delivery" && deliveryPhase === "payment") return setDeliveryPhase("shipping");
      if (active === "delivery") return openCheckoutStep("contact");
      window.location.href = "/kosik";
    };
    document.querySelector("[data-checkout-back]")?.addEventListener("click", backStep);
    document.querySelector("[data-checkout-back-desktop]")?.addEventListener("click",backStep);
    document.querySelector("[data-change-delivery]")?.addEventListener("click",()=>setDeliveryPhase("shipping"));
    document.querySelectorAll("[data-desktop-step]").forEach(button=>button.addEventListener("click",()=>openCheckoutStep(button.dataset.desktopStep)));
    document.querySelectorAll("[data-review-edit]").forEach(button => button.addEventListener("click", () => {
      const target = button.dataset.reviewEdit;
      openCheckoutStep(target === "payment" ? "delivery" : target, true, target === "payment" ? "payment" : "shipping");
    }));
    document.querySelector("[data-checkout-top-summary]")?.addEventListener("click", () => {
      if (reviewing) return scrollToCheckoutElement(document.querySelector(".checkout-summary"));
      const open = !document.querySelector(".checkout-summary")?.classList.contains("is-open");
      setSummaryOpen(open);
      if (open) window.requestAnimationFrame(() => scrollToCheckoutElement(document.querySelector(".checkout-summary")));
    });

    document.querySelectorAll("[data-customer-type]").forEach(button => button.addEventListener("click", () => {
      const checkbox = document.querySelector("#company_enabled");
      if (!checkbox) return;
      checkbox.checked = button.dataset.customerType === "company";
      if (!checkbox.checked && getSelected("payment") === "invoice_org") {
        const card = document.querySelector('[name="payment"][value="gopay"]');
        if (card) { card.checked = true; card.dispatchEvent(new Event("change", { bubbles: true })); }
      }
      checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    }));
    const active = steps.find((step) => step.classList.contains("is-active")) || steps[0];
    updateMobileCheckoutGuide(active.dataset.checkoutStep || "contact");

    setupCheckoutGuideGeometry();

  }

  function validateMobileCheckoutStep(step) {
    let valid = true;
    step.querySelectorAll("input[required]").forEach((input) => {
      if (!validateField(input)) valid = false;
    });

    if (step.dataset.checkoutStep === "delivery") {
      const shippingType = getSelected("shipping");
      if (!getSelected("shipping")) valid = false;
      const missingPickup = (isDpdPickupShipping(shippingType) && !selectedDpdPickup)
        || (isGlsPickupShipping(shippingType) && !selectedGlsPickup);
      const pickupBox = document.querySelector("[data-pickup-box]");
      pickupBox?.classList.toggle("is-invalid-pickup", missingPickup);
      if (missingPickup) valid = false;
    }

    if (!valid) {
      const firstInvalid = step.querySelector(".is-invalid, .is-invalid-pickup");
      trackCheckout("checkout_validation_error", { step:step.dataset.checkoutStep, reason:step.querySelector(".is-invalid-pickup") ? "pickup_missing" : "required_fields" });
      window.requestAnimationFrame(() => scrollToCheckoutElement(firstInvalid || step));
    }

    return valid;
  }

  document.addEventListener("submit", (event) => {
    const form = event.target.closest("[data-summary-coupon-box]");
    if (!form) return;
    event.preventDefault();
    if (couponDisabled()) setCouponDisabled(false);
    loadCheckoutBenefits((form.querySelector("[data-coupon-input]")?.value || "").trim());
  });

  window.addEventListener("tm:exit-accepted", renderCheckoutSummary);
  window.addEventListener("storage", event => { if (event.key === exitStateKey) renderCheckoutSummary(); });
  window.addEventListener("tm:coupon-choice", () => {
    tmCoupon = null; tmBenefitsReady = false;
    loadCheckoutBenefits();
  });

  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-summary-coupon-box] [data-coupon-choice]")) {
      event.preventDefault(); setCouponDisabled(!couponDisabled()); return;
    }
    const couponToggle = event.target.closest("[data-coupon-toggle]");
    if (!couponToggle) return;
    const box = couponToggle.closest("[data-summary-coupon-box]");
    if (box) setCouponBoxExpanded(box, box.dataset.couponExpanded !== "true");
  });

  document.addEventListener("change", (event) => {
    const loyaltyToggle = event.target.closest("[data-loyalty-toggle]");
    if (loyaltyToggle) {
      tmLoyaltyApply = Boolean(loyaltyToggle.checked);
      localStorage.setItem("tm_loyalty_apply", tmLoyaltyApply ? "1" : "0");
      renderCheckoutSummary();
    }
  });

  function resumeAcceptedOrder() {
    const receipt = consumeLegacySubmittedCart() || readSubmittedOrder();
    if (receipt?.cartCommitted && !readCart().length) {
      window.location.replace(submittedOrderUrl(receipt));
      return true;
    }
    return false;
  }

  window.addEventListener("storage", event => {
    if (tmOrderSubmitting) return;
    if (event.key === "tm_cart_v1" && !resumeAcceptedOrder()) renderCheckoutSummary();
    if (event.key === "tm_cart_benefits_epoch") {
      tmCoupon = null; tmLoyaltyApply = false; tmBenefitsReady = false;
      loadCheckoutBenefits();
    }
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted && !resumeAcceptedOrder()) renderCheckoutSummary();
  });

  function initCheckoutPage() {
    if (resumeAcceptedOrder()) return;
    if (document.documentElement.dataset.tmCheckoutReady === "1") return;
    document.documentElement.dataset.tmCheckoutReady = "1";

    restoreCheckoutSelection();
    try {
      const rawHandoff = localStorage.getItem("tm_ai_checkout_handoff_v1");
      if (rawHandoff) {
        const h = JSON.parse(rawHandoff);
        const fresh = Number(h?.createdAt || 0) > Date.now() - 30 * 60 * 1000;
        if (fresh) {
          writeInput("email", h.email || "", true);
          writeInput("phone", h.phone || "", true);
          writeInput("first_name", h.first_name || "", true);
          writeInput("last_name", h.last_name || "", true);
          writeInput("address", h.address || "", true);
          writeInput("zip", h.zip || "", true);
          writeInput("city", h.city || "", true);
          const companyEnabled = document.querySelector("#company_enabled");
          if (companyEnabled) companyEnabled.checked = Boolean(h.companyEnabled);
          writeInput("company", h.company || "", true);
          writeInput("ico", h.ico || "", true);
          writeInput("dic", h.dic || "", true);
          writeInput("icdph", h.icdph || "", true);
          const differentAddress = document.querySelector("#different_address");
          if (differentAddress) differentAddress.checked = Boolean(h.differentAddress);
          if (h.differentAddress && h.delivery) {
            const deliveryParts = String(h.delivery.name || "").trim().split(/\s+/);
            writeInput("delivery_first_name", deliveryParts.shift() || "", true);
            writeInput("delivery_last_name", deliveryParts.join(" "), true);
            writeInput("delivery_street", h.delivery.street || "", true);
            writeInput("delivery_zip", h.delivery.zip || "", true);
            writeInput("delivery_city", h.delivery.city || "", true);
            writeInput("delivery_phone", h.delivery.phone || h.phone || "", true);
            writeInput("delivery_email", h.email || "", true);
          }
          setRadioValue("shipping", h.shipping || "gls_courier");
          setRadioValue("payment", h.payment || "cod");
          saveCheckoutSelection();
        }
        localStorage.removeItem("tm_ai_checkout_handoff_v1");
      }
    } catch {
      try { localStorage.removeItem("tm_ai_checkout_handoff_v1"); } catch {}
    }
    restorePickupState();
    loadAvailableWallets();
    if (["gopay", "applepay", "googlepay"].includes(getSelected("payment"))) warmGoPay();
    const cachedBenefits = readCartBenefits(readCart());
    if (cachedBenefits) applyCheckoutBenefits(cachedBenefits);
    else { const note = document.querySelector("[data-checkout-benefits-status]"); if (note) note.hidden = false; }
    renderCheckoutSummary();
    loadCheckoutBenefits();
    updateVisibility();
    setupPickupWidgets();
    setupMobileCheckoutSteps();

    // Delegovaný listener funguje aj v produkčnom builde a po prípadnom nahradení DOM.
    document.addEventListener("change", (event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement)) return;
      if (!input.matches('input[name="shipping"], input[name="payment"], #company_enabled, #different_address')) return;
      if (input.name === "payment") {
        paymentChangedByCustomer = true;
        if (input.value === "invoice_org") {
          const company = document.querySelector("#company_enabled");
          if (company) company.checked = true;
        }
      }
      if (input.name === "shipping" || input.name === "payment") {
        saveCheckoutSelection();
        if (input.checked) trackCheckout(input.name === "shipping" ? "shipping_select" : "payment_select", { label:input.value });
      }
      if (input.name === "shipping") { tmDeliveryStepConfirmed = false; paymentChangedByCustomer = false; }
      if (input.name === "payment") tmDeliveryStepConfirmed = true;
      if (input.name === "payment" && ["gopay", "applepay", "googlepay"].includes(input.value)) warmGoPay();
      updateVisibility();
      renderCheckoutSummary();
      refreshCheckoutProgress();
    });

    document.addEventListener("click", (event) => {
      if (event.target.matches('input[name="payment"]:checked')) {
        paymentChangedByCustomer = true; tmDeliveryStepConfirmed = true; refreshCheckoutProgress();
      }
      const toggle = event.target.closest("#different_address");
      if (!toggle) return;
      window.requestAnimationFrame(() => {
        updateVisibility();
        document.querySelector("[data-delivery-address]")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    });

    document.querySelectorAll("[data-checkout-form] input").forEach((input) => {
      input.addEventListener("blur", () => {
        validateField(input);
        refreshCheckoutProgress();
      });
      input.addEventListener("input", () => {
        if (input.classList.contains("is-invalid")) validateField(input);
        if (!document.querySelector(".is-invalid, .is-invalid-pickup, .is-invalid-line")) {
          document.querySelector("[data-checkout-validation-summary]")?.remove();
        }
        refreshCheckoutProgress();
      });
    });

    loadLoggedInCustomerToCheckout().finally(() => {
      refreshCheckoutProgress();
      syncMobileCheckoutGuidePosition();
    });

    document.querySelector("[data-mobile-summary-toggle]")?.addEventListener("click", (event) => {
      const summary = event.currentTarget.closest(".checkout-summary");
      const open = !summary?.classList.contains("is-open");
      if (reviewing) return;
      setSummaryOpen(open);
      if (isCheckoutMobileLayout()) {
        updateMobileCheckoutGuide(reviewing ? "summary" : (document.querySelector("[data-checkout-step].is-active")?.dataset.checkoutStep || "billing"));
      }
    });

    document.querySelector("[data-load-company]")?.addEventListener("click", loadCompanyByIco);
    document.querySelector("[data-submit-order]")?.addEventListener("click", submitOrder);
    document.querySelector("[data-mobile-submit-order]")?.addEventListener("click", submitOrder);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initCheckoutPage, { once: true });
  } else {
    initCheckoutPage();
  }
})();
