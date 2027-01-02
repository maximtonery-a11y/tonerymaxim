import { isPack, unitLabel, packContents } from "../lib/purchase-units.ts";
import { catalogSelectedQuantity, installDesktopCatalogQuantity } from "./catalog-quantity.js";
import { previewAttributes } from "./product-previews.js";
import { orderBenefits } from "./order-benefits.js";
import { purchaseBar } from "./mobile-purchase-bar.js";
import { consumeLegacySubmittedCart, resetCheckoutAttempt, saveShoppingCart } from './submitted-order.js';
import { refreshDispatchMessages } from "./dispatch-message.js";
import { LEGACY_PAPER_PRODUCT_SKU, collapsePaperRewardCart, isPaperRewardCartItem, syncPaperRewardCart } from "./paper-reward-cart.js";
import { cartProductUnavailable, markMissingCartProduct, mergeCurrentCartProduct } from "../lib/cart-product-refresh.ts";
import { isAvailableNow, orderFulfilmentText } from "../lib/product-availability.ts";
import { benefitsKey, getCartBenefits, readCartBenefits, readDrawerBenefits, couponDisabled, setCouponDisabled } from './cart-benefits.js';
import { cartGoodsTotals, discountedGrossLine, grossVatTotals, percentageCouponDiscount, redeemableLoyaltyDiscount } from '../lib/checkout-vat.ts';

import { offerGoodsTotals } from './cart-exit-totals.js';
import { setExitPreview, exitStateKey } from './cart-exit-state.js';

(() => {
  installDesktopCatalogQuantity();
  purchaseBar(document.querySelector("[data-cart-mobile-sticky]"));
  const TM_PRODUCT_PLACEHOLDER_IMAGE = "/images/tm-product-placeholder-box.jpg";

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
  let tmCoupon = null;
  let exitAssignment = null;

  let couponCartKey;
  let couponRevision = 0;
  let couponTimer;
  let stationery;
  let benefitStatus = "pending";
  let benefitsUntil = 0;
  let enteredCartCoupon;

  function applyCartBenefits(data) {
    benefitsUntil = Date.now() + 60_000;
    tmLoyalty = data.loyalty;
    tmLoyaltyApply = data.loyalty.ok && data.loyalty.discountValue >= TM_LOYALTY_MIN_DISCOUNT && localStorage.getItem("tm_loyalty_apply") !== "0";
    exitAssignment = data.cartExit || null;
    tmCoupon = data.coupon;
    if (tmCoupon) localStorage.setItem("tm_coupon_v1", JSON.stringify(tmCoupon));
    else localStorage.removeItem("tm_coupon_v1");
    const current = readCart(), updated = syncPaperRewardCart(current, data.loyalty.paperReward);
    if (JSON.stringify(current) !== JSON.stringify(updated)) saveCart(updated);
  }

  function loyaltyDiscountForTotal(total) {
    if (!tmLoyaltyApply || !tmLoyalty.ok) return 0;
    return redeemableLoyaltyDiscount(tmLoyalty.discountValue, tmLoyalty.discountValue, total);
  }


  function pricedCart(cart, publish = false) {
    return offerGoodsTotals(cart, cartPricing(cart), couponDiscountForTotal, loyaltyDiscountForTotal,
      tmCoupon, exitAssignment, benefitStatus === "ready", publish);
  }

  function couponDiscountForTotal(total, cart = readCart()) {
    if (!tmCoupon || !tmCoupon.ok) return 0;

    const percent = Number(tmCoupon.percent || 0);
    const discount = Number.isFinite(percent) && percent > 0
      ? percentageCouponDiscount(cart, percent, tmCoupon.scope)
      : Number(tmCoupon.discount || 0);
    return Math.min(Math.max(0, Number.isFinite(discount) ? discount : 0), Math.max(0, total));
  }

  function validateCouponCode(code) {
    if (couponDisabled()) setCouponDisabled(false);
    enteredCartCoupon = String(code || "").trim();
    couponCartKey = undefined;
    renderCartPage();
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
          <button type="submit" data-coupon-apply>Použiť</button>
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
    document.querySelectorAll("[data-cart-coupon-box]").forEach((box) => {
      if (!box.querySelector("[data-coupon-toggle]")) box.innerHTML = couponFormMarkup();
      setCouponBoxExpanded(box, expanded);
    });
  }

  function syncCouponBoxes(couponDiscount) {
    const couponApplied = Boolean(tmCoupon?.ok && couponDiscount > 0);
    const couponError = Boolean(tmCoupon && !tmCoupon.ok && tmCoupon.reason);

    document.querySelectorAll("[data-cart-coupon-box]").forEach((box) => {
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
        if (couponApplied) message.textContent = `${tmCoupon.label || "Kupón"}: -${formatMoney(couponDiscount)}`;
        else message.textContent = tmCoupon?.reason || "";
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


  function renderCartViews() {
    renderCartPage();
    if (document.body.classList.contains("has-add-cart-drawer")) {
      renderAddCartSummary(document.querySelector("[data-add-cart-drawer]"));
    }
  }

  // The drawer, cart and checkout share one short-lived, account-scoped result.
  function ensureCartBenefits(cart) {
    const key = benefitsKey(cart, enteredCartCoupon);
    if (key === couponCartKey && (benefitStatus !== "ready" || benefitsUntil > Date.now())) return;
    couponCartKey = key;
    const revision = ++couponRevision;
    window.clearTimeout(couponTimer);
    if (!cart.length) { benefitStatus = "ready"; return; }
    const cached = enteredCartCoupon === undefined ? readCartBenefits(cart) : null;
    if (cached) { applyCartBenefits(cached); benefitStatus = "ready"; return; }
    benefitStatus = "pending";
    tmCoupon = null; tmLoyaltyApply = false;
    const enteredCode = enteredCartCoupon;
    couponTimer = window.setTimeout(async () => {
      try {
        const data = await getCartBenefits(readCart(), { enteredCode });
        if (revision !== couponRevision) return;
        applyCartBenefits(data);
        if (enteredCode !== undefined) setCouponBoxesExpanded(Boolean(tmCoupon && !tmCoupon.ok));
        enteredCartCoupon = undefined;
        couponCartKey = benefitsKey(readCart());
        benefitStatus = "ready";
      } catch {
        if (revision !== couponRevision) return;
        benefitStatus = "error";
      }
      renderCartViews();
    }, 0);
  }

  function setMarkup(node, html) {
    if (node && node.__tmMarkup !== html) { node.innerHTML = html; node.__tmMarkup = html; }
  }

  const TM_GENERIC_IMAGE_PATTERNS = [
    "toner-coloriq-kompatible.png",
    "toner-coloriq-renovacie.png",
    "drum-compatible.png",
    "image-coming-soon",
    "no-image",
    "placeholder",
  ];

  function productImageSrc(value) {
    const url = String(value || "").trim();
    if (!url) return TM_PRODUCT_PLACEHOLDER_IMAGE;
    const lower = url.toLowerCase();
    return TM_GENERIC_IMAGE_PATTERNS.some((pattern) => lower.includes(pattern)) ? TM_PRODUCT_PLACEHOLDER_IMAGE : url;
  }

  if (window.__TM_CART_INIT__) return;
  window.__TM_CART_INIT__ = true;

  const CART_KEY = "tm_cart_v1";

  function readCart() {
    try {
      const raw = localStorage.getItem(CART_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return collapsePaperRewardCart(Array.isArray(parsed) ? parsed : []);
    } catch {
      return [];
    }
  }

  function saveCart(cart) {
    saveShoppingCart(cart);
    refreshCartCounters();
    window.dispatchEvent(new CustomEvent("tm:cart-synced", {
      detail: { cart, count: cartCount(cart), source: "storefront" },
    }));
  }

  function cleanQty(value) {
    const number = parseInt(value, 10);
    if (!Number.isFinite(number) || number < 1) return 1;
    if (number > 99) return 99;
    return number;
  }

  function stockLimit(item) {
    const status = String(item?.stock_status || "instock").toLowerCase();
    if (status === "outofstock") return null;
    if (status !== "instock") return null;
    const raw = item?.stock_quantity;
    if (raw === null || raw === undefined || String(raw).trim() === "") return null;
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
  }

  function showStockLimitNotice(item, limit, requested) {
    let notice = document.querySelector("[data-cart-stock-limit-notice]");
    if (!notice) {
      notice = document.createElement("div");
      notice.dataset.cartStockLimitNotice = "";
      notice.setAttribute("role", "alert");
      notice.setAttribute("aria-live", "assertive");
      Object.assign(notice.style, {
        position: "fixed", left: "50%", bottom: "24px", zIndex: "2147483640",
        transform: "translateX(-50%)", width: "min(520px, calc(100vw - 32px))",
        padding: "14px 18px", borderRadius: "14px", background: "#fff2f2",
        border: "1px solid #efb7b7", boxShadow: "0 14px 40px rgba(8,34,74,.22)",
        color: "#b42318", fontWeight: "800", textAlign: "center",
      });
      document.body.appendChild(notice);
    }
    const name = String(item?.name || "Tento produkt").trim();
    notice.textContent = limit > 0
      ? `${name}: ${limit} ks expedujeme zo skladu, zostávajúce ${Math.max(0, requested - limit)} ks dodáme do 3–10 pracovných dní.`
      : `${name}: objednávku dodáme do 3–10 pracovných dní.`;
    notice.hidden = false;
    window.clearTimeout(Number(notice.dataset.hideTimer || 0));
    notice.dataset.hideTimer = String(window.setTimeout(() => { notice.hidden = true; }, 6000));
  }

  function limitedQty(item, value, notify = false) {
    const requested = cleanQty(value);
    const limit = stockLimit(item);
    if (limit === null || requested <= limit) return requested;
    if (notify) showStockLimitNotice(item, limit, requested);
    return requested;
  }


  function esc(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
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

  function firstFilled(...values) {
    for (const value of values) {
      if (value === null || value === undefined) continue;
      const text = String(value).trim();
      if (text && text.toLowerCase() !== "neuvedené") return text;
    }
    return "";
  }

  function productCapacity(product) {
    return firstFilled(product?.capacity, product?.kapacita, product?.yield, product?.page_yield, product?.pageYield, product?.pages, product?.ml, product?.volume);
  }

  function mergeProductData(item, product) {
    if (!product) return item;
    const current = mergeCurrentCartProduct(item, product);
    return {
      ...current,
      product_type_key: item.product_type_key || product.product_type_key || "",
      product_type_label: item.product_type_label || product.product_type_label || product.product_type_detail_label || "",
      color: firstFilled(item.color, item.farba, product.color),
      capacity: productCapacity(item) || productCapacity(product),
      warranty: firstFilled(product.warranty, product.zaruka) || "24 mesiacov",
      maxim_guarantee_version: product.maxim_guarantee_version || "",
    };
  }

  function findProductInSessionCache(sku) {
    const wanted = String(sku || "").trim();
    if (!wanted) return null;
    try {
      for (let index = 0; index < sessionStorage.length; index += 1) {
        const key = sessionStorage.key(index);
        if (!key || (!key.startsWith("tm_catalog_v3") && !key.startsWith("tm_product_detail_v1:"))) continue;
        const raw = sessionStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        const products = Array.isArray(parsed?.data?.products) ? parsed.data.products : (parsed?.product ? [parsed.product] : []);
        const match = products.find((product) => String(product?.sku || "").trim() === wanted);
        if (match) return match;
      }
    } catch {
      return null;
    }
    return null;
  }

  async function fetchProductsBySkus(skus) {
    const wanted = [...new Set((skus || []).map((sku) => String(sku || "").trim()).filter(Boolean))].slice(0, 30);
    if (!wanted.length) return { verified: false, products: new Map() };
    try {
      const response = await fetch(`/api/products?skus=${encodeURIComponent(wanted.join(','))}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data?.ok || !Array.isArray(data.products)) return { verified: false, products: new Map() };
      return {
        verified: true,
        products: new Map(data.products.map((product) => [String(product?.sku || '').trim(), product])),
      };
    } catch {
      return { verified: false, products: new Map() };
    }
  }

  async function hydrateCartProducts() {
    const cart = readCart();
    if (!cart.length) return false;

    let changed = false;
    const hydrated = [];
    // Aktuálne údaje všetkých tonerov načítame pri každom otvorení košíka
    // jedinou požiadavkou. Kalendáre zostávajú vo vlastnom katalógu.
    const cartSkus = cart
      .filter((item) => !isCalendarCartItem(item))
      .map((item) => item.sku);
    // Keep the cart request and its limit. A paid pack is distinct from a loyalty reward.
    if (cartSkus.length && cartSkus.length < 30 && !cart.some(isPaperRewardCartItem)) cartSkus.push(LEGACY_PAPER_PRODUCT_SKU);
    const liveLookup = await fetchProductsBySkus(cartSkus);
    const paper = liveLookup.products.get(LEGACY_PAPER_PRODUCT_SKU);
    stationery = paper?.slug === "kancelarsky-papier-a4-80g-500-harkov" &&
      Number(paper.price) > 0.01 && isAvailableNow(paper) ? paper : null;

    for (let itemIndex = 0; itemIndex < cart.length; itemIndex += 1) {
      const item = cart[itemIndex];
      // Kalendáre majú vlastný katalóg a vlastnú serverovú kontrolu skladu.
      // Nikdy ich nedohľadávame medzi tonermi cez hlavné /api/products.
      if (isCalendarCartItem(item)) {
        const calendarStockStatus = String(item?.stock_status || "instock").toLowerCase();
        const calendarItem = {
          ...item,
          source: "kalendare-2027",
          url: productUrl(item),
          // Staršia verzia košíka mohla kalendár omylom obohatiť údajmi tonera.
          // Pri kalendári preto odstránime iba tonerové atribúty; sklad a cenu
          // pri objednávke aj tak autoritatívne overuje serverový katalóg.
          color: "",
          farba: "",
          capacity: "",
          kapacita: "",
          yield: "",
          page_yield: "",
          pageYield: "",
          pages: "",
          ml: "",
          volume: "",
          product_type_key: "",
          product_type_label: "",
          stock_quantity: null,
          stock_text: calendarStockStatus === "outofstock"
            ? "Nie je skladom"
            : (calendarStockStatus === "onbackorder" ? "Na objednávku" : "Skladom"),
        };
        hydrated.push(calendarItem);
        if (JSON.stringify(calendarItem) !== JSON.stringify(item)) changed = true;
        continue;
      }

      const liveProduct = liveLookup.products.get(String(item.sku || '').trim()) || null;
      const needsData = !productCapacity(item) || !item.url || item.url === "#" || !item.stock_text || item.stock_quantity === null || item.stock_quantity === undefined;
      const fallback = !liveLookup.verified && needsData ? findProductInSessionCache(item.sku) : null;
      const merged = liveProduct
        ? mergeProductData(item, liveProduct)
        : liveLookup.verified
          ? markMissingCartProduct(item)
          : fallback
            ? mergeProductData(item, fallback)
            : { ...item, url: productUrl(item), capacity: productCapacity(item) };
      const availableQty = limitedQty(merged, merged.qty, true);
      if (availableQty > 0) merged.qty = availableQty;
      hydrated.push(merged);

      if (JSON.stringify(merged) !== JSON.stringify(item)) changed = true;
    }

    if (changed) {
      const current = readCart();
      const merged = current.map(item => {
        const fresh = hydrated.find(row => row.sku === item.sku && isPaperRewardCartItem(row) === isPaperRewardCartItem(item));
        return fresh ? { ...fresh, qty: item.qty } : item;
      });
      if (JSON.stringify(current) !== JSON.stringify(merged)) saveCart(merged);
    }
    return true;
  }

  function inferColor(item) {
    const direct = String(item?.color || item?.farba || "").trim();
    if (direct) return direct;
    const text = `${item?.sku || ""} ${item?.name || ""}`.toLowerCase();
    if (/cmyk|multipack/.test(text)) return "CMYK";
    if (/cf54[0123]|203a/.test(text)) {
      if (/cf540/.test(text)) return "čierna";
      if (/cf541/.test(text)) return "azúrová";
      if (/cf542/.test(text)) return "žltá";
      if (/cf543/.test(text)) return "purpurová";
    }
    if (/\b(bk|black|čierna|cierna)\b/.test(text)) return "čierna";
    if (/\b(c|cyan|azúrová|azurova)\b/.test(text)) return "azúrová";
    if (/\b(m|magenta|purpurová|purpurova)\b/.test(text)) return "purpurová";
    if (/\b(y|yellow|žltá|zlta)\b/.test(text)) return "žltá";
    return "Neuvedené";
  }

  function inferCapacity(item) {
    return productCapacity(item) || "Neuvedené";
  }

  function stockText(item) {
    const requested = cleanQty(item?.qty || 1);
    const limit = stockLimit(item);
    if (limit !== null && requested > limit) return orderFulfilmentText(item, requested);
    if (item?.stock_text) return String(item.stock_text);
    if (item?.stock_status === "instock") {
      if (item.stock_quantity !== null && item.stock_quantity !== undefined && item.stock_quantity !== "") return `Skladom ${item.stock_quantity} ks`;
      return "Skladom";
    }
    if (item?.stock_status === "onbackorder" || item?.stock_status === "outofstock") return "Na objednávku · dodanie 3–10 pracovných dní";
    return "Skladom";
  }

  function stockClass(item) {
    const limit = stockLimit(item);
    if (limit !== null && cleanQty(item?.qty || 1) > limit) return "is-backorder";
    if (item?.stock_status === "outofstock" || item?.stock_status === "onbackorder") return "is-backorder";
    return "is-instock";
  }

  function cartStockHtml(item) {
    return `<span class="cart-stock ${stockClass(item)}"><i></i>${esc(stockText(item))}</span>`;
  }

  function cartItemMetaHtml(item) {
    if (isCalendarCartItem(item)) return "";
    const warranty = String(item?.warranty || item?.zaruka || "24 mesiacov").trim();
    return `
      <div class="cart-item-meta" aria-label="Parametre produktu">
        <span>Farba: <strong>${esc(inferColor(item))}</strong></span>
        <span>Kapacita: <strong>${esc(inferCapacity(item))}</strong></span>
        <span>${item.maxim_guarantee_version ? "MAXIM záruka" : "Záruka"}: <strong>${esc(warranty)}</strong></span>
      </div>
    `;
  }

function formatMoney(value) {
    return new Intl.NumberFormat("sk-SK", {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(value || 0));
  }

  function cartCount(cart = readCart()) {
    return cart.reduce((sum, item) => sum + cleanQty(item.qty), 0);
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

  function cartPricing(cart = readCart()) {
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

  function cartDiscountedTotal(cart = readCart()) {
    const totals = cartPricing(cart);
    return Math.max(0, totals.subtotal - totals.discount);
  }

  function addToCart(product) {
    const cart = readCart();
    const sku = String(product.sku || "").trim();

    if (!sku || !Number.isFinite(Number(product.price)) || Number(product.price) < 0.01) return;

    const incomingReward = isPaperRewardCartItem(product);
    const existing = cart.find((item) => item.sku === sku && isPaperRewardCartItem(item) === incomingReward);
    const requestedAddition = cleanQty(product.qty || 1);
    const previousQty = existing ? cleanQty(existing.qty) : 0;

    if (existing) {
      const stockSource = {
        ...existing,
        stock_status: product.stock_status || existing.stock_status || "instock",
        stock_quantity: product.stock_quantity ?? existing.stock_quantity ?? null,
      };
      const requestedTotal = cleanQty(existing.qty) + requestedAddition;
      const acceptedTotal = limitedQty(stockSource, requestedTotal, true);
      if (acceptedTotal <= cleanQty(existing.qty)) return { added: 0, limited: true };
      existing.qty = acceptedTotal;
      if (!existing.product_type_key && (product.product_type_key || product.productTypeKey || product.type)) {
        existing.product_type_key = product.product_type_key || product.productTypeKey || product.type || "";
      }
      if (!existing.product_type_label && (product.product_type_label || product.productTypeLabel)) {
        existing.product_type_label = product.product_type_label || product.productTypeLabel || "";
      }
      if (product.series_pack_key || product.seriesPackKey) existing.series_pack_key = product.series_pack_key || product.seriesPackKey || existing.series_pack_key || "";
      if (product.series_pack_label || product.seriesPackLabel) existing.series_pack_label = product.series_pack_label || product.seriesPackLabel || existing.series_pack_label || "";
      if (product.series_pack_discount_rate || product.seriesPackDiscountRate) existing.series_pack_discount_rate = Number(product.series_pack_discount_rate || product.seriesPackDiscountRate || existing.series_pack_discount_rate || 0);
      existing.url = productUrl({ ...existing, url: existing.url || product.url || product.detail_url });
      existing.slug = existing.slug || product.slug || "";
      existing.color = firstFilled(existing.color, existing.farba, product.color, product.farba);
      existing.capacity = productCapacity(existing) || productCapacity(product);
      existing.warranty = product.warranty || product.zaruka || existing.warranty || "24 mesiacov";
      existing.maxim_guarantee_version = product.maxim_guarantee_version || "";
      existing.stock_status = product.stock_status || existing.stock_status || "instock";
      existing.stock_quantity = product.stock_quantity ?? existing.stock_quantity ?? null;
      existing.stock_text = product.stock_text || existing.stock_text || "";
      if (product.source) existing.source = String(product.source);
    } else {
      const acceptedQty = limitedQty(product, requestedAddition, true);
      if (acceptedQty < 1) return { added: 0, limited: true };
      cart.push({
        sku,
        name: product.name || "Produkt",
        price: Number(product.price || 0),
        image: product.image || "",
        url: productUrl(product),
        slug: product.slug || "",
        qty: acceptedQty,
        product_type_key: product.product_type_key || product.productTypeKey || product.type || "",
        product_type_label: product.product_type_label || product.productTypeLabel || "",
        series_pack_key: product.series_pack_key || product.seriesPackKey || "",
        series_pack_label: product.series_pack_label || product.seriesPackLabel || "",
        series_pack_discount_rate: Number(product.series_pack_discount_rate || product.seriesPackDiscountRate || 0),
        color: product.color || product.farba || "",
        capacity: productCapacity(product),
        warranty: product.warranty || product.zaruka || "24 mesiacov",
        maxim_guarantee_version: product.maxim_guarantee_version || "",
        stock_status: product.stock_status || "instock",
        stock_quantity: product.stock_quantity ?? null,
        stock_text: product.stock_text || "",
        source: String(product.source || ""),
      });
    }

    saveCart(cart);
    const savedItem = cart.find((item) => item.sku === sku && isPaperRewardCartItem(item) === incomingReward);
    const actualAdded = Math.max(0, cleanQty(savedItem?.qty) - previousQty);
    if (typeof window.tmTrackCartAdd === "function") {
      window.tmTrackCartAdd(product, actualAdded);
    }
    return { added: actualAdded, limited: actualAdded < requestedAddition };
  }

  let addCartDrawerTimer = null;

  function ensureAddCartDrawer() {
    let drawer = document.querySelector('[data-add-cart-drawer]');
    if (drawer) return drawer;

    drawer = document.createElement('div');
    drawer.className = 'add-cart-drawer';
    drawer.dataset.addCartDrawer = '';
    drawer.hidden = true;
    drawer.innerHTML = `
      <div class="add-cart-backdrop" data-add-cart-close></div>
      <aside class="add-cart-panel" role="dialog" aria-modal="true" aria-labelledby="add-cart-title">
        <button class="add-cart-close" type="button" data-add-cart-close aria-label="Zavrieť">×</button>
        <div class="add-cart-status" data-add-cart-status></div>
        <div class="add-cart-product" data-add-cart-product></div>
        <div class="add-cart-summary" data-add-cart-summary aria-live="polite"></div>
        <div class="add-cart-actions">
          <a class="btn-primary" href="/pokladna">Do pokladne</a>
          <a class="btn-secondary" href="/kosik">Do košíka</a>
          <button class="btn-link" type="button" data-add-cart-close>Pokračovať v nákupe</button>
        </div>
        <section class="tm-drawer-benefits" aria-label="Výhody registrácie">
          <h3>Výhody registrácie</h3>
          <div><b>5 %</b><span><strong>Zľava za novú registráciu</strong><small>Uvítacia zľava na prvý nákup.</small></span></div>
          <div><b>7 %</b><span><strong>Odmena za dokončenú objednávku</strong><small>7 % zľava na ďalší nákup kompatibilných tonerov.</small></span></div>
          <div><b>★</b><span><strong>Vernostný program</strong><small>Za každé 1 € nákupu získate 1 bod.</small></span></div>
          <div><b>♡</b><span><strong>Vaše tlačiarne a tonery</strong><small>Uložte si ich do účtu a nabudúce ich nájdete rýchlejšie.</small></span></div>
          <a href="/vyhody-registracie">Pozrieť všetky výhody →</a>
        </section>
      </aside>
    `;
    document.body.appendChild(drawer);
    drawer.addEventListener('click', (event) => {
      if (event.target.closest('[data-add-cart-close]')) hideAddCartDrawer();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') hideAddCartDrawer();
    });
    return drawer;
  }

  function hideAddCartDrawer() {
    const drawer = document.querySelector('[data-add-cart-drawer]');
    if (!drawer) return;
    if (addCartDrawerTimer) window.clearTimeout(addCartDrawerTimer);
    addCartDrawerTimer = null;
    drawer.classList.remove('is-open');
    document.body.classList.remove('has-add-cart-drawer');
    window.setTimeout(() => {
      if (!drawer.classList.contains('is-open')) drawer.hidden = true;
    }, 240);
  }

  function addCartMetaRows(item) {
    const rows = [];
    const type = firstFilled(item?.product_type_label, item?.productTypeLabel);
    const color = inferColor(item);
    const capacity = inferCapacity(item);
    const stock = stockText(item);

    if (type) rows.push(`<span>${esc(type)}</span>`);
    if (color && color !== 'Neuvedené') rows.push(`<span>Farba: <strong>${esc(color)}</strong></span>`);
    if (capacity && capacity !== 'Neuvedené') rows.push(`<span>Kapacita: <strong>${esc(capacity)}</strong></span>`);
    if (stock) rows.push(`<span class="cart-stock ${stockClass(item)}"><i></i>${esc(stock)}</span>`);

    return rows.length ? `<div class="add-cart-meta">${rows.join('')}</div>` : '';
  }

  function discountRows({ discount, couponDiscount, loyaltyDiscount, exitDiscount }, coupon = tmCoupon) {
    const percent = Number(coupon?.percent || 0);
    return [
      ["Množstevná / sadová zľava", discount],
      [percent > 0 ? `Kupónová zľava ${percent} %` : "Kupónová zľava", couponDiscount],
      ["Zľava na dokončenie nákupu", exitDiscount],
      ["Vernostná zľava", loyaltyDiscount],
    ].filter(([, amount]) => amount > 0);
  }

  function benefitStatusText() {
    return benefitStatus === "pending" ? "Osobné zľavy ešte overujeme…" : "Osobné zľavy sa nepodarilo overiť. Zobrazená cena zahŕňa množstevnú zľavu.";
  }

  // The account-scoped display preview is never written to the order or used
  // as a verified total. Use the same cent-precise calculation in both views.
  function previewCartTotals(cart, preview) {
    return cartGoodsTotals(cart, cartPricing(cart),
      () => preview.coupon ? percentageCouponDiscount(cart, preview.coupon.percent, preview.coupon.scope || "all") : 0,
      (amount) => localStorage.getItem("tm_loyalty_apply") === "0" ? 0
        : redeemableLoyaltyDiscount(preview.discountValue, preview.discountValue, amount));
  }

  function renderAddCartSummary(drawer) {
    const cart = readCart();
    if (!drawer) return;
    ensureCartBenefits(cart);
    const count = cartCount(cart);
    const summary = drawer.querySelector("[data-add-cart-summary]");
    const line = (label, value) => `<div><span>${label}</span><strong>${value}</strong></div>`;
    let html = line("V košíku", `${count} ${count === 1 ? "produkt" : count >= 2 && count <= 4 ? "produkty" : "produktov"}`);
    const preview = benefitStatus === "ready" ? null : readDrawerBenefits();
    const previewCoupon = preview?.coupon;
    const totals = preview ? previewCartTotals(cart, preview) : pricedCart(cart);
    const discounts = discountRows(totals, preview ? previewCoupon : tmCoupon);
    if (discounts.length) html += line("Tovar pred zľavami", formatMoney(totals.subtotal));
    for (const [label, amount] of discounts) html += line(label, "-" + formatMoney(amount));
    html += line(benefitStatus === "ready" ? "Spolu za tovar" : preview ? "Odhad po zľavách" : "Pred osobnými zľavami", formatMoney(totals.total) + " s DPH");
    if (benefitStatus === "ready") {
      html += totals.missingForFreeShipping > 0
        ? `<p>Do dopravy zdarma chýba ${formatMoney(totals.missingForFreeShipping)}</p>`
        : '<p class="is-free">Dopravu máte zdarma</p>';
    } else {
      html += "<p>Doprava zdarma od 29 € po zľavách</p>";
    }
    setMarkup(summary, html);

  }

  function showAddCartDrawer(product) {
    const drawer = ensureAddCartDrawer();
    const cart = readCart();
    const sku = String(product?.sku || '').trim();
    const item = cart.find((cartItem) => String(cartItem.sku || '').trim() === sku) || product || cart[cart.length - 1] || {};
    const itemGross = Number(item.price || 0);
    const statusEl = drawer.querySelector('[data-add-cart-status]');
    if (statusEl) statusEl.textContent = 'Produkt bol pridaný do košíka';

    const productEl = drawer.querySelector('[data-add-cart-product]');
    if (productEl) {
      productEl.innerHTML = `
        <div class="add-cart-thumb">
          <img ${previewAttributes(productImageSrc(item.image), esc)} alt="${esc(item.name || 'Produkt')}" />
        </div>
        <div class="add-cart-product-info">
          <h2 id="add-cart-title">${esc(item.name || 'Produkt')}</h2>
          ${addCartMetaRows(item)}
          <div class="add-cart-pricebox">
            <strong>${formatMoney(itemGross)}</strong>
            <span>za 1 ks s DPH pred zľavami</span>
          </div>
        </div>
      `;
    }

    if (benefitStatus === "error") couponCartKey = undefined;
    renderAddCartSummary(drawer);

    if (addCartDrawerTimer) window.clearTimeout(addCartDrawerTimer);
    drawer.hidden = false;
    document.body.classList.add('has-add-cart-drawer');
    window.requestAnimationFrame(() => drawer.classList.add('is-open'));
    addCartDrawerTimer = window.setTimeout(() => {
      hideAddCartDrawer();
    }, 10000);
  }

  function updateQty(sku, qty, rewardItem = false) {
    let result = { qty: cleanQty(qty), limited: false };
    let action;
    const cart = readCart().map((item) => {
      if (item.sku === sku && isPaperRewardCartItem(item) === Boolean(rewardItem)) {
        const requested = cleanQty(qty);
        const accepted = limitedQty(item, requested, true);
        result = { qty: Math.max(1, accepted), limited: accepted < requested };
        action = result.limited ? "limited" : result.qty > item.qty ? "increase" : result.qty < item.qty ? "decrease" : undefined;
        return { ...item, qty: result.qty };
      }
      return item;
    });

    saveCart(cart);
    if (action) try { window.tmTrackAnalytics?.("cart_quantity",{meta:{action}}); } catch {}
    return result;
  }

  function removeFromCart(sku, rewardItem = false) {
    saveCart(readCart().filter((item) => item.sku !== sku || isPaperRewardCartItem(item) !== Boolean(rewardItem)));
    try { window.tmTrackAnalytics?.("remove_from_cart"); } catch {}
  }

  function clearCart() {
    const wasEmpty = !readCart().length;
    saveCart([]);
    if (wasEmpty) resetCheckoutAttempt();
    else try { window.tmTrackAnalytics?.("cart_cleared"); } catch {}
  }

  function refreshCartCounters() {
    const count = cartCount();
    document.querySelectorAll("[data-cart-count]").forEach((el) => {
      el.textContent = String(count);
    });
  }

  const displayOrder = orderBenefits(document.querySelector(".cart-page"), formatMoney);
  function showPaper(cart, ready, totals) {
    const paper = stationery;
    const buttons = document.querySelectorAll("[data-paper-offer]");
    const eligible = ready && totals.missingForFreeShipping > 0 && totals.missingForFreeShipping <= 6 && paper
      && !cart.some(item => item.sku === paper.sku || isPaperRewardCartItem(item));
    // Crossing €29 can cancel an accepted exit discount. Never recommend that trade.
    const projected = eligible && pricedCart([...cart, { ...paper, qty: 1 }]);
    const offer = projected && projected.missingForFreeShipping === 0
      && projected.exitDiscount >= totals.exitDiscount;
    for (const button of buttons) {
      button.hidden = !offer;
      button.textContent = offer ? "Pridať papier A4 (500 hárkov) za " + formatMoney(paper.price) + " a získať dopravu zdarma" : "";
    }
  }

  // Cart A2 presentation only. Show the shipping threshold immediately using
  // local prices and a valid account-scoped preview, when available. It is
  // explicitly provisional until the exact benefits arrive; checkout and final
  // shipping estimates still use only verified totals.
  function renderCartA2Amounts(totals, verified, hasUnavailable, hasItems, cart = []) {
    const root = document.querySelector(".cart-page.cart-a2");
    if (!root) return;
    const set = (selector, value) => root.querySelectorAll(selector).forEach(node => {
      if (node.textContent !== value) node.textContent = value;
    });
    const show = (selector, visible) => root.querySelectorAll(selector).forEach(node => { node.hidden = !visible; });
    const ready = hasItems && verified && !hasUnavailable;
    const showProgress = hasItems && !hasUnavailable;
    show("[data-cart-a2-progress]", showProgress);
    show("[data-cart-a2-fulfilment]", hasItems && !hasUnavailable);
    show("[data-cart-a2-mobile-summary], [data-cart-a2-expert]", hasItems);
    root.classList.toggle("cart-a2-price-ready", ready);
    if (!hasItems || !totals) return;
    const { subtotal, total, missingForFreeShipping: gap } = totals;
    set("[data-cart-a2-mobile-subtotal]", formatMoney(subtotal));
    set("[data-cart-a2-mobile-goods]", formatMoney(total));
    set("[data-cart-sticky-caption]", verified ? "Za tovar s DPH" : "Pred osobnými zľavami");
    set("[data-cart-a2-mobile-goods-label]", verified ? "Za tovar s DPH" : "Pred osobnými zľavami");
    const rows = root.querySelector("[data-cart-a2-mobile-discounts]");
    if (rows) setMarkup(rows, discountRows(totals).filter(([label]) => verified || label === "Množstevná / sadová zľava")
      .map(([label, amount]) =>  '<div class="summary-line summary-discount"><span>' + esc(label) + (label.startsWith("Kupónová zľava") ? ' <button class="cart-hybrid-coupon-edit" type="button" data-cart-hybrid-coupon-edit aria-label="Zmeniť kupón">Zmeniť</button>' : '') + '</span><strong>−' + formatMoney(amount) + '</strong></div>').join(""));
    set("[data-cart-a2-freight]", hasUnavailable ? "Skontrolujte dostupnosť" : !verified ? "Po overení zliav" : gap === 0 ? "Zadarmo" : "Box 2,90 € · kuriér 3,90 €");
    set("[data-cart-a2-options]", !verified ? "Výdajné miesto / box 2,90 € · kuriér 3,90 € (pred overením zliav)" : gap === 0 ? "Kuriér, výdajné miesta a boxy · doprava zdarma" : "Výdajné miesto / box 2,90 € · kuriér 3,90 €");
    if (showProgress) {
      // A pending manual code must not display the old coupon's preview.
      const preview = !verified && enteredCartCoupon === undefined ? readDrawerBenefits() : null;
      const progressTotals = preview ? previewCartTotals(cart, preview) : totals;
      const progressGap = progressTotals.missingForFreeShipping;
      const progressTotal = progressTotals.total;
      const block = root.querySelector("[data-cart-a2-progress]");
      block?.classList.toggle("cart-bplus-progress-provisional", !verified);
      block?.classList.toggle("cart-bplus-free-earned", verified && progressGap === 0);
      if (verified) {
        set("[data-cart-a2-progress-title]", progressGap === 0 ? "Dopravu máte zdarma" : "Do dopravy zdarma chýba " + formatMoney(progressGap));
        set("[data-cart-a2-progress-caption]", "Doprava zdarma od 29 € po zľavách");
      } else {
        set("[data-cart-a2-progress-title]", progressGap === 0 ? "Odhad: doprava zdarma" : "Do dopravy zdarma chýba cca " + formatMoney(progressGap));
        set("[data-cart-a2-progress-caption]", benefitStatus === "error"
          ? "Odhad · osobné zľavy neoverené"
          : preview ? "Odhad po zľavách · overujeme" : "Pred osobnými zľavami · overujeme");
      }
      set("[data-cart-a2-progress-current]", formatMoney(progressTotal));
      const progress = root.querySelector("[data-cart-a2-progress-value]");
      if (progress) {
        progress.value = Math.min(29, Math.max(0, progressTotal));
        progress.setAttribute("aria-label", verified ? "Suma po zľavách do dopravy zdarma" : "Predbežná suma do dopravy zdarma");
      }
    }
    if (!ready) return;
    set("[data-freight-cost]", gap === 0 ? "Zadarmo" : "Box 2,90 € · kuriér 3,90 €");
  }

  function cartTypeBadge(item) {
    const key = String(item?.product_type_key || item?.productTypeKey || "").toLowerCase();
    const badges = { compatible: ["compatible", "Kompatibilný"], original: ["original", "Originálny"], renovated: ["renovated", "Renovovaný"] };
    const badge = badges[key];
    return Array.isArray(badge) ? '<span class="cart-a2-type ' + badge[0] + '">' + badge[1] + '</span>' : "";
  }

  function renderCartPage() {
    const list = document.querySelector("[data-cart-list]");
    const empty = document.querySelector("[data-cart-empty]");
    const summary = document.querySelector("[data-cart-summary]");
    const mobileSticky = document.querySelector("[data-cart-mobile-sticky]");
    const mobileTotalEl = document.querySelector("[data-cart-mobile-total]");
    const subtotalEl = document.querySelector("[data-cart-subtotal]");
    const netEl = document.querySelector("[data-cart-net]");
    const vatEl = document.querySelector("[data-cart-vat]");
    const totalEl = document.querySelector("[data-cart-total]");
    const checkoutButtons = document.querySelectorAll('.checkout-button, .cart-mobile-sticky-checkout');

    if (!list) return;

    const cart = readCart();
    ensureCartBenefits(cart);
    const mobileBreakdown = document.querySelector("[data-cart-mobile-breakdown]");
    if (mobileBreakdown) mobileBreakdown.hidden = !cart.length;
    const hasUnavailable = cart.some((item) => !isPaperRewardCartItem(item) && cartProductUnavailable(item));
    if (!cart.length) { setExitPreview(null, null, false); list.innerHTML = ""; delete list.dataset.cartRenderKey; }

    if (cart.length === 0) {
      displayOrder([]);
      renderCartA2Amounts(null, false, false, false);
      document.querySelectorAll(".cart-page [data-guest-perks],.cart-page [data-member-perks],.cart-page [data-order-saving],.cart-page [data-paper-offer]").forEach(node => node.hidden = true);
      document.querySelector("[data-cart-benefits-status]").hidden = true;
      if (empty) empty.hidden = false;
      if (summary) summary.hidden = true;
      if (mobileSticky) mobileSticky.hidden = true;
      refreshCartCounters();
      return;
    }

    if (empty) empty.hidden = true;
    if (summary) summary.hidden = false;
    if (mobileSticky) mobileSticky.hidden = false;

    const renderKey = JSON.stringify(cart);
    if (list.dataset.cartRenderKey !== renderKey) {
    const expandedSkus = new Set(Array.from(
      list.querySelectorAll('[data-bulk-breakdown][aria-expanded="true"]'),
      button => button.closest('.cart-item').dataset.sku
    ));
    list.innerHTML = "";
    // Each eligible line receives its own offer, regardless of other cart items.
    cart.forEach((item) => {
      const isPaperReward = isPaperRewardCartItem(item);
      const unavailable = !isPaperReward && cartProductUnavailable(item);
      const qty = cleanQty(item.qty);
      const maxQty = stockLimit(item);
      const pack = isPack(item);
      const perUnit = pack ? "za sadu" : "/ ks";
      const contents = packContents(item, qty);
      const showBulkTiers = !isPaperReward && !isCalendarCartItem(item) &&
        quantityDiscountRate({ ...item, qty: 2 }) === 0.10 &&
        quantityDiscountRate({ ...item, qty: 4 }) === 0.25;
      const availableForTier = target => !unavailable && isAvailableNow(item) &&
        (maxQty === null || maxQty >= target);
      // Round the actual line total in integer cents before dividing by quantity.
      // This avoids binary floating-point half-cent display differences.
      const unitPrice = (total, count) => Math.round(Math.round(total * 100) / count) / 100;
      const bulkTier = (target, range, action) => {
        const rate = quantityDiscountRate({ ...item, qty: target });
        const active = target === 4 ? qty >= 4 : qty >= 2 && qty < 4;
        const pricedQty = active ? qty : target;
        const savings = quantityLineDiscount({ ...item, qty: pricedQty });
        const lineTotal = Math.round((Number(item.price || 0) * pricedQty - savings) * 100) / 100;
        const unit = unitPrice(lineTotal, pricedQty);
        const available = availableForTier(target);
        const reached = qty >= target;
        const applied = active && !unavailable && savings > 0;
        const status = unavailable ? "Nedostupné" : applied ? '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10l5 5L17 5"></path></svg>Uplatnená'
          : !isAvailableNow(item) ? "Na objednávku" : !available ? "Nedostatok na sklade" : "";
        const addLabel = `Pridať ${target - qty} ${unitLabel(pack, target - qty, true)}`;
        return `<div class="cart-bulk-tier cart-bulk-tier-${target}${applied ? ' is-active' : ''}${!available && !applied ? ' is-limited' : ''}" data-bulk-tier="${target}">
          <div class="cart-bulk-tier-heading"><span>${range}</span><strong>−${Math.round(rate * 100)} %</strong></div>
          <div class="cart-bulk-tier-price"><strong class="cart-bplus-unit-price">${formatMoney(unit)}</strong><span> ${perUnit}</span></div>
          <div class="cart-bulk-tier-total"><span>${pricedQty} ${unitLabel(pack, pricedQty)} spolu <strong>${formatMoney(lineTotal)}</strong></span><small>Úspora ${formatMoney(savings)}</small></div>
          ${available && !reached ? `<button type="button" data-cart-action="${action}" data-sku="${esc(item.sku)}" aria-label="${addLabel} – ${esc(item.name)}, zľava ${Math.round(rate * 100)} %">${addLabel}</button>` : `<span class="cart-bulk-tier-status">${status}</span>`}
        </div>`;
      };
      const qtyMax = 99;
      const itemTotal = Number(item.price || 0) * qty;
      const itemDiscountRate = quantityDiscountRate(item);
      const itemDiscount = quantityLineDiscount(item);
      const itemFinal = Math.max(0, itemTotal - itemDiscount);

      const path = productUrl(item).split(/[?#]/)[0];
      const checkModel = !unavailable && !isPaperReward && !isCalendarCartItem(item) && item.sku !== LEGACY_PAPER_PRODUCT_SKU && /^\/produkt\/[a-zA-Z0-9-]+\/?$/.test(path);
      const row = document.createElement("article");
      row.className = `cart-item${unavailable ? ' is-unavailable' : ''}`;
      row.dataset.sku = item.sku;
      row.dataset.rewardItem = String(isPaperReward);

      row.innerHTML = `
        <a class="cart-item-image" href="${esc(productUrl(item))}">
          ${
            item.image
              ? `<img ${previewAttributes(item.image, esc)} alt="${esc(item.name)}" />`
              : `<img src="${esc(TM_PRODUCT_PLACEHOLDER_IMAGE)}" alt="${esc(item.name)}" />`
          }
        </a>

        <div class="cart-item-main">
          <div class="cart-hybrid-item-head">${cartTypeBadge(item)}${cartStockHtml(item)}</div>
          <a class="cart-item-title" href="${esc(productUrl(item))}">${esc(item.name)}</a>
          <div class="cart-item-sku">Kód: ${esc(item.sku)}</div>
          ${contents ? `<strong class="cart-pack-contents">${esc(contents)}</strong>` : ""}
          ${cartItemMetaHtml(item)}
        </div>
        <div class="cart-hybrid-item-actions">
          ${checkModel ? `<a class="order-check" href="${esc(path)}#overenie-tlaciarne">Overiť moju tlačiareň</a>` : ""}
          ${isPaperReward ? `<strong class="cart-line-discount">Automatická vernostná odmena</strong>` : `<button class="cart-remove" type="button" data-cart-action="remove" data-sku="${esc(item.sku)}">Odstrániť</button>`}
        </div>

        <div class="cart-item-price">${formatMoney(item.price)}</div>

        <div class="cart-item-quantity">
          <div class="qty-control">
            <button type="button" data-cart-action="minus" data-sku="${esc(item.sku)}" data-reward-item="${isPaperReward}" aria-label="Znížiť množstvo" ${isPaperReward || unavailable ? "disabled" : ""}>−</button>
            <input type="number" min="1" max="${qtyMax}" value="${qty}" data-cart-action="input" data-sku="${esc(item.sku)}" data-reward-item="${isPaperReward}" aria-label="Množstvo" ${isPaperReward || unavailable ? "disabled" : ""}/>
            <button type="button" data-cart-action="plus" data-sku="${esc(item.sku)}" data-reward-item="${isPaperReward}" aria-label="Zvýšiť množstvo" ${isPaperReward || unavailable ? "disabled" : ""}>+</button>
          </div>
          <small class="cart-a2-unit">${formatMoney(unitPrice(itemFinal, qty))} ${perUnit} s DPH</small>
        </div>

        <div class="cart-item-total">
          ${itemDiscount > 0 ? `<small class="cart-line-discount">Zľava ${Math.round(itemDiscountRate * 100)} % · -${formatMoney(itemDiscount)}</small>` : ``}
          ${itemDiscount > 0 ? `<del>${formatMoney(itemTotal)}</del>` : ``}
          <strong>${formatMoney(itemFinal)}</strong>
          <small class="cart-hybrid-tax-label">s DPH</small>
        </div>

        ${!isPaperReward && !unavailable && (maxQty !== null && qty > maxQty || !isAvailableNow(item)) ? `<div class="order-delay" data-tm-dispatch-static>${esc(orderFulfilmentText(item, qty))}</div>` : ""}
        ${showBulkTiers ? `<div class="order-bulk order-bulk-tiers" aria-label="Množstevné zľavy">
          <div class="cart-bulk-heading">
            <h3>Množstevné zľavy</h3>
            <button type="button" data-bulk-breakdown aria-expanded="${expandedSkus.has(String(item.sku))}" aria-label="Prepočet zliav – ${esc(item.name)}">Prepočet</button>
          </div>
          <div class="cart-bulk-tier-grid">
            ${qty < 4 ? bulkTier(2, pack ? "2–3 sady" : "2–3 ks", "two") : ""}
            ${bulkTier(4, pack ? "4+ sady" : "4+ ks", "four")}
          </div>
          <small class="cart-bulk-note">Ceny sú s DPH pred osobnými zľavami. Cena za ${pack ? "sadu" : "kus"} je zaokrúhlená.</small>
        </div>` : ""}
      `;

      list.appendChild(row);
    });
    list.dataset.cartRenderKey = renderKey;
    }

    const totals = pricedCart(cart, true);
    const { subtotal, discount, couponDiscount, loyaltyDiscount, total } = totals;
    const verified = benefitStatus === "ready";
    const totalText = formatMoney(total);
    document.querySelector('[data-exit-discount-row]').hidden = !totals.exitDiscount;
    document.querySelector('[data-exit-discount]').textContent = '-' + formatMoney(totals.exitDiscount);

    displayOrder(hasUnavailable ? [] : cart, totals, verified, tmLoyalty);
    renderCartA2Amounts(totals, verified, hasUnavailable, true, cart);
    if (hasUnavailable) {
      document.querySelectorAll(".cart-page [data-order-saving],.cart-page [data-member-perks],.cart-page [data-guest-perks]").forEach(el => el.hidden = true);
      document.querySelector("[data-freight-cost]").textContent = "Skontrolujte dostupnosť";
    }
    showPaper(cart, verified && !hasUnavailable, totals);

    let discountEl = document.querySelector("[data-cart-discount-line]");
    if (summary && !discountEl) {
      const line = document.createElement("div");
      line.className = "summary-line summary-discount";
      line.dataset.cartDiscountLine = "";
      line.innerHTML = `<span>Množstevná / sadová zľava</span><strong data-cart-discount>0,00 €</strong>`;
      summary.insertBefore(line, summary.querySelector(".summary-note"));
      discountEl = line;
    }

    let couponEl = document.querySelector("[data-cart-coupon-line]");
    if (summary && !couponEl) {
      const line = document.createElement("div");
      line.className = "summary-line summary-coupon";
      line.dataset.cartCouponLine = "";
      line.innerHTML = `<span>Kupónová zľava</span><strong data-cart-coupon>0,00 €</strong>`;
      summary.insertBefore(line, summary.querySelector(".summary-note"));
      couponEl = line;
    }

    let couponBox = summary?.querySelector("[data-cart-coupon-box]");
    if (summary && !couponBox) {
      couponBox = document.createElement("form");
      couponBox.className = "summary-note coupon-note";
      couponBox.dataset.cartCouponBox = "";
      couponBox.innerHTML = couponFormMarkup();
      summary.insertBefore(couponBox, summary.querySelector(".order-tax") || summary.querySelector(".summary-total"));
    }

    let loyaltyEl = document.querySelector("[data-cart-loyalty-line]");
    if (summary && !loyaltyEl) {
      const line = document.createElement("div");
      line.className = "summary-line summary-loyalty";
      line.dataset.cartLoyaltyLine = "";
      line.innerHTML = `<span>Vernostná zľava</span><strong data-cart-loyalty>0,00 €</strong>`;
      summary.insertBefore(line, summary.querySelector(".summary-note"));
      loyaltyEl = line;
    }

    let desktopLoyaltyBox = summary?.querySelector("[data-cart-loyalty-box]");
    if (summary && !desktopLoyaltyBox) {
      desktopLoyaltyBox = document.createElement("div");
      desktopLoyaltyBox.className = "summary-note loyalty-note";
      desktopLoyaltyBox.dataset.cartLoyaltyBox = "";
      summary.insertBefore(desktopLoyaltyBox, summary.querySelector(".summary-total"));
    }

    document.querySelectorAll("[data-cart-loyalty-box]").forEach((loyaltyBox) => {
      loyaltyBox.hidden = !tmLoyalty.ok || tmLoyalty.discountValue <= 0;
      if (!loyaltyBox.hidden) {
        setMarkup(loyaltyBox, `<label class="checkline loyalty-toggle-line"><input type="checkbox" data-loyalty-toggle ${tmLoyaltyApply ? "checked" : ""}> <span>Použiť ${tmLoyalty.points} bodov (zľava ${formatMoney(tmLoyalty.discountValue)})</span></label>`);
      } else {
        setMarkup(loyaltyBox, "");
      }
    });

    if (couponEl) couponEl.hidden = !verified || couponDiscount <= 0;
    const couponValueEl = document.querySelector("[data-cart-coupon]");
    if (couponValueEl) couponValueEl.textContent = couponDiscount > 0 ? `-${formatMoney(couponDiscount)}` : "";
    syncCouponBoxes(verified ? couponDiscount : 0);

    if (loyaltyEl) loyaltyEl.hidden = !verified || loyaltyDiscount <= 0;
    document.querySelectorAll("[data-cart-loyalty]").forEach((loyaltyValueEl) => {
      loyaltyValueEl.textContent = loyaltyDiscount > 0 ? `-${formatMoney(loyaltyDiscount)}` : "";
    });

    if (discountEl) discountEl.hidden = discount <= 0;
    if (subtotalEl) subtotalEl.textContent = formatMoney(subtotal);
    const discountValueEl = document.querySelector("[data-cart-discount]");
    if (discountValueEl) discountValueEl.textContent = discount > 0 ? `-${formatMoney(discount)}` : "";
    const vatTotals = grossVatTotals([...cart.map(discountedGrossLine), -couponDiscount, -totals.exitDiscount, -loyaltyDiscount], total);
    if (mobileBreakdown) {
      const rows = discountRows(totals);
      const detail = mobileBreakdown.querySelector("[data-cart-breakdown-discounts]");
      detail.hidden = !rows.length;
      detail.innerHTML = rows.length ? `<div><dt>Tovar pred zľavami</dt><dd>${formatMoney(subtotal)}</dd></div>` +
        rows.map(([label, value]) => `<div><dt>${label}</dt><dd>-${formatMoney(value)}</dd></div>`).join("") : "";
      mobileBreakdown.querySelector("[data-cart-breakdown-net]").textContent = formatMoney(vatTotals.net);
      mobileBreakdown.querySelector("[data-cart-breakdown-vat]").textContent = formatMoney(vatTotals.tax);
      mobileBreakdown.querySelector("[data-cart-breakdown-total]").textContent = totalText;
    }
    if (netEl) netEl.textContent = formatMoney(vatTotals.net);
    if (vatEl) vatEl.textContent = formatMoney(vatTotals.tax);
    if (totalEl) {
      totalEl.textContent = totalText;
      const label = totalEl.closest('.summary-total')?.querySelector('span');
      if (label) label.textContent = verified ? 'Spolu za tovar s DPH' : 'Pred osobnými zľavami';
    }
    if (mobileTotalEl) mobileTotalEl.textContent = totalText;
    document.querySelectorAll("[data-cart-benefits-status]").forEach((box) => {
      box.hidden = verified;
      box.querySelector("span").textContent = verified ? "" : benefitStatusText();
      box.querySelector("button").hidden = benefitStatus !== "error";
    });

    let unavailableNotice = document.querySelector('[data-cart-unavailable-notice]');
    if (summary && !unavailableNotice) {
      unavailableNotice = document.createElement('div');
      unavailableNotice.dataset.cartUnavailableNotice = '';
      unavailableNotice.className = 'summary-note cart-unavailable-notice';
      unavailableNotice.textContent = 'V košíku je vypredaný alebo už nedostupný produkt. Odstráňte ho, aby ste mohli pokračovať do pokladne.';
      summary.insertBefore(unavailableNotice, summary.querySelector('.summary-total'));
    }
    if (unavailableNotice) unavailableNotice.hidden = !hasUnavailable;
    checkoutButtons.forEach((button) => {
      if (hasUnavailable) {
        if (!button.dataset.checkoutHref) button.dataset.checkoutHref = button.getAttribute('href') || '/pokladna';
        button.setAttribute('href', '#');
        button.setAttribute('aria-disabled', 'true');
      } else {
        button.setAttribute('href', button.dataset.checkoutHref || '/pokladna');
        button.removeAttribute('aria-disabled');
      }
    });

    refreshCartCounters();
  }


  document.addEventListener("submit", (event) => {
    const form = event.target.closest("[data-cart-coupon-box]");
    if (!form) return;
    event.preventDefault();
    validateCouponCode(form.querySelector("[data-coupon-input]")?.value || "");
  });

  document.addEventListener("change", (event) => {
    const loyaltyToggle = event.target.closest("[data-loyalty-toggle]");
    if (loyaltyToggle) {
      tmLoyaltyApply = Boolean(loyaltyToggle.checked);
      localStorage.setItem("tm_loyalty_apply", tmLoyaltyApply ? "1" : "0");
      renderCartPage();
    }
  });

  window.addEventListener("tm:exit-accepted", renderCartViews);
  window.addEventListener("storage", event => { if (event.key === exitStateKey) renderCartViews(); });
  window.addEventListener("tm:coupon-choice", () => {
    enteredCartCoupon = undefined; couponCartKey = undefined; ++couponRevision;
    renderCartViews();
  });

  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-cart-coupon-box] [data-coupon-choice]")) {
      event.preventDefault(); setCouponDisabled(!couponDisabled()); return;
    }
    if (event.target.closest("[data-cart-retry-discounts]")) {
      couponCartKey = undefined;
      renderCartViews();
      return;
    }
    const blockedCheckout = event.target.closest('[aria-disabled="true"].checkout-button, [aria-disabled="true"].cart-mobile-sticky-checkout');
    if (blockedCheckout) {
      event.preventDefault();
      document.querySelector('[data-cart-unavailable-notice]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const couponEdit = event.target.closest("[data-cart-hybrid-coupon-edit]");
    if (couponEdit) {
      const box = couponEdit.closest(".cart-summary, .cart-a2-mobile-summary")?.querySelector("[data-cart-coupon-box]");
      if (box) {
        setCouponBoxExpanded(box, true);
        box.querySelector("[data-coupon-input]")?.focus();
      }
      return;
    }
    const couponToggle = event.target.closest("[data-coupon-toggle]");
    if (couponToggle) {
      const box = couponToggle.closest("[data-cart-coupon-box]");
      if (box) setCouponBoxExpanded(box, box.dataset.couponExpanded !== "true");
      return;
    }

    const bulkAdd = event.target.closest("[data-catalog-bulk-add]");
    if (bulkAdd) {
      const row = bulkAdd.closest(".tm-product-row");
      const details = bulkAdd.closest(".tm-row-quantity");
      const primary = row?.querySelector(".tm-row-buy > button");
      const quantity = Number(details?.querySelector("select")?.value);
      if (primary && !primary.disabled && Number.isInteger(quantity) && quantity >= 1 && quantity <= 4) {
        primary.dataset.catalogQuantity = String(quantity);
        try { primary.click(); } finally { delete primary.dataset.catalogQuantity; }
        details.open = false;
        details.querySelector("select").selectedIndex = 0;
      }
      return;
    }
    const addButton = event.target.closest("[data-add-to-cart]");
    if (addButton) {
      const product = {
        sku: addButton.dataset.sku,
        name: addButton.dataset.name,
        price: addButton.dataset.price,
        image: addButton.dataset.image,
        url: addButton.dataset.url,
        slug: addButton.dataset.slug || "",
        qty: catalogSelectedQuantity(addButton),
        product_type_key: addButton.dataset.productTypeKey || addButton.dataset.type || "",
        product_type_label: addButton.dataset.productTypeLabel || "",
        series_pack_key: addButton.dataset.seriesPackKey,
        series_pack_label: addButton.dataset.seriesPackLabel,
        series_pack_discount_rate: addButton.dataset.seriesPackDiscountRate,
        color: addButton.dataset.color || "",
        capacity: addButton.dataset.capacity || addButton.dataset.yield || addButton.dataset.pageYield || addButton.dataset.kapacita || "",
        warranty: addButton.dataset.warranty || "24 mesiacov",
        maxim_guarantee_version: addButton.dataset.maximGuaranteeVersion || "",
        stock_status: addButton.dataset.stockStatus || "instock",
        stock_quantity: addButton.dataset.stockQuantity || null,
        stock_text: addButton.dataset.stockText || "",
      };

      if (addToCart(product)?.added) showAddCartDrawer(product);

      return;
    }

    if (event.target.closest("[data-ask-tomas]")) {
      const launcher = document.querySelector("[data-ai-toggle]");
      if (launcher) {
        event.preventDefault();
        if (launcher.getAttribute("aria-expanded") !== "true") launcher.click();
      }
      return;
    }
    if (event.target.closest("[data-paper-offer]:not([hidden])") && stationery) {
      if (!readCart().some(item => item.sku === stationery.sku || isPaperRewardCartItem(item)))
        addToCart({ ...stationery, url: "/produkt/" + stationery.slug, qty: 1 });
      renderCartPage();
      return;
    }
    const breakdown = event.target.closest("[data-bulk-breakdown]");
    if (breakdown) {
      breakdown.setAttribute("aria-expanded", String(breakdown.getAttribute("aria-expanded") !== "true"));
      return;
    }
    const cartButton = event.target.closest("[data-cart-action]");
    if (!cartButton) return;

    const action = cartButton.dataset.cartAction;
    const sku = cartButton.dataset.sku;

    if (action === "two" || action === "four") {
      const item = readCart().find(entry => entry.sku === sku && !isPaperRewardCartItem(entry));
      const target = action === "two" ? 2 : 4;
      const rate = target === 2 ? 0.10 : 0.25;
      if (item && !isCalendarCartItem(item) && !cartProductUnavailable(item) &&
          isAvailableNow(item) && cleanQty(item.qty) < target &&
          quantityDiscountRate({ ...item, qty: target }) === rate) {
        const limit = stockLimit(item);
        if (limit === null || limit >= target) updateQty(sku, target);
      }
      renderCartPage();
      return;
    }

    if (action === "remove") {
      removeFromCart(sku, cartButton.dataset.rewardItem === "true");
      renderCartPage();
      return;
    }

    if (action === "minus") {
      const item = readCart().find((cartItem) => cartItem.sku === sku);
      updateQty(sku, cleanQty(item?.qty || 1) - 1, cartButton.dataset.rewardItem === "true");
      renderCartPage();
      return;
    }

    if (action === "plus") {
      const item = readCart().find((cartItem) => cartItem.sku === sku);
      updateQty(sku, cleanQty(item?.qty || 1) + 1, cartButton.dataset.rewardItem === "true");
      renderCartPage();
      return;
    }

    if (action === "clear") {
      clearCart();
      renderCartPage();
    }
  });

  document.addEventListener("change", (event) => {
    const input = event.target.closest('input[data-cart-action="input"]');
    if (!input) return;

    updateQty(input.dataset.sku, input.value, input.dataset.rewardItem === "true");
    renderCartPage();
  });

  window.addEventListener("storage", (event) => {
    if (event.key !== null && ![CART_KEY, "tm_coupon_v1", "tm_loyalty_apply", "tm_cart_benefits_epoch"].includes(event.key)) return;
    if (event.key === "tm_cart_benefits_epoch") {
      try { sessionStorage.removeItem("tm_cart_benefits_v1"); } catch {}
      tmLoyalty = { ok: false, points: 0, discountValue: 0 }; tmCoupon = null; couponCartKey = undefined; ++couponRevision;
    }
    if (!event.key || event.key === "tm_coupon_v1") {
      tmCoupon = null;
      enteredCartCoupon = undefined;
      couponCartKey = undefined;
      ++couponRevision;
    }
    if (!event.key || event.key === "tm_loyalty_apply") tmLoyaltyApply = localStorage.getItem("tm_loyalty_apply") !== "0";
    if (!event.key || event.key === CART_KEY) refreshCartCounters();
    renderCartViews();
  });

  document.addEventListener("DOMContentLoaded", async () => {
    consumeLegacySubmittedCart();
    refreshCartCounters();
    renderCartPage();
    refreshDispatchMessages(document);
    const cartPage = document.querySelector("[data-cart-list]");
    if (cartPage && readCart().length) {
      // Odmenu načítame pred hydratáciou. Inak mohla pomalšia hydratácia
      // uložiť staršiu kópiu košíka a práve pridanú odmenu znovu odstrániť.
      const changed = await hydrateCartProducts();
      if (changed) { renderCartPage(); refreshDispatchMessages(document); }
    }
  });

  window.addEventListener("tm:account-preview", renderCartViews);
  window.addEventListener("tm:order-accepted", () => { refreshCartCounters(); renderCartViews(); });
  window.addEventListener("pageshow", event => {
    if (event.persisted) { consumeLegacySubmittedCart(); refreshCartCounters(); renderCartViews(); }
  });
  window.setInterval(() => refreshDispatchMessages(document), 60000);

  window.ToneryMaximCart = {
    readCart,
    saveCart,
    addToCart,
    updateQty,
    removeFromCart,
    clearCart,
    renderCartPage,
    cartPricing,
    cartDiscountedTotal,
    showAddCartDrawer,
    hideAddCartDrawer,
  };
})();


