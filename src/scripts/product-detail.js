import { MAXIM_GUARANTEE_V1, MAXIM_WARRANTY_LABEL } from "../lib/maxim-guarantee-copy.ts";
import { isPack } from "../lib/purchase-units.ts";
import { previewAttributes, gallerySource } from "./product-previews.js";
import { observeAction } from "./mobile-purchase-bar.js";
import { bindRegion } from "./region-check.js";
import { productRating, compactYield } from "../lib/product-presentation.ts";
import { okiModelIdentity } from "../lib/oki-printer-model.ts";
import { setupDesktopDetail, quantityControls } from "./product-desktop.js";
import { bindComparisons } from "./product-comparisons.js";
import { saveShoppingCart } from './submitted-order.js';
import { storefrontImage, illustration, knownSpec } from "../lib/product-presentation.ts";
import { displayChip, hpPlusRestriction } from "../lib/product-chip.ts";
import { bindPrinterCheck } from "./product-printer-check.js";
import { shippingWindow, getDispatchMessage, refreshDispatchMessages, backorderDispatchLabel, estimatedBackorderDispatchDate } from "./dispatch-message.js";
import { lineEstimate } from "./product-estimate.js";
import { orderFulfilmentText, isAvailableNow, catalogOfferAvailability, ORDER_DELIVERY_LABEL, storefrontStockText } from "../lib/product-availability.ts";

(() => {
  // The list can update filters and pagination via replaceState. Use its final
  // same-origin URL, never a return URL supplied in the product query.
  function setupCatalogReturn() {
    const link = document.querySelector(".detail-wrap .back-link");
    if (!link || !document.referrer) return;
    const source = new URL(document.referrer);
    if (source.origin !== location.origin ||
        !/^\/(?:produkty|tlaciarne(?:\/[\w-]+){0,2}|tonery|kompatibilne-tonery|originalne-tonery|renovovane-tonery|atramentove-naplne|opticke-valce|komponenty-do-tlaciarni)\/?$/.test(source.pathname)) return;
    link.href = source.href;
    // Use native restoration (including scroll and bfcache) only for the
    // exact adjacent entry. New tabs and older browsers retain a normal link.
    link.addEventListener("click", event => {
      if (event.defaultPrevented || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const nav = window.navigation;
      const previous = nav?.entries()[nav.currentEntry?.index - 1];
      if (previous?.url === link.href && nav.canGoBack) {
        event.preventDefault();
        history.back();
      }
    });
  }
  setupCatalogReturn();

  const TM_PRODUCT_PLACEHOLDER_IMAGE = "/images/tm-product-placeholder-box.jpg";
  const TM_INK_PLACEHOLDER_IMAGE = "/images/tm-ink-placeholder-box.jpg";

  const TM_GENERIC_IMAGE_PATTERNS = [
    "toner-coloriq-kompatible",
    "toner-coloriq-renovacie",
    "drum-compatible",
    "remanufactured-drum",
    "image-coming-soon",
    "no-image",
    "placeholder",
  ];

  const TM_INK_IMAGE_PATTERNS = [
    "ink-remanufactured",
    "compatible-ink-coloriq",
  ];


  function ensureProductImageFitStyles() {
    if (document.getElementById("tm-product-image-fit-styles")) return;
    const style = document.createElement("style");
    style.id = "tm-product-image-fit-styles";
    style.textContent = `
      .tm-row-photo {
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
      }
      .tm-row-photo img,
      .main-image img {
        width: 100%;
        height: 100%;
        max-width: 100%;
        max-height: 100%;
        object-fit: contain;
        object-position: center;
        display: block;
      }
      .tm-row-photo img {
        max-height: 124px;
      }
      .main-image {
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
      }
      .image-zoom-modal[hidden] {
        display: none !important;
      }
      .image-zoom-modal:not([hidden]) {
        position: fixed;
        inset: 0;
        z-index: 9999;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
      }
      .image-zoom-backdrop {
        position: absolute;
        inset: 0;
        background: rgba(13, 28, 51, 0.72);
      }
      .image-zoom-card {
        position: relative;
        z-index: 1;
        width: min(920px, calc(100vw - 48px));
        height: min(720px, calc(100vh - 48px));
        background: #fff;
        border-radius: 24px;
        padding: 42px;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        box-shadow: 0 24px 80px rgba(13, 28, 51, 0.28);
      }
      .image-zoom-card img {
        width: 100%;
        height: 100%;
        max-width: 100%;
        max-height: 100%;
        object-fit: contain;
        object-position: center;
        display: block;
      }
      .image-zoom-close {
        position: absolute;
        top: 16px;
        right: 16px;
        z-index: 2;
      }
    `;
    document.head.appendChild(style);
  }

  function lowestPriceHtml(product) {
    if (product?.lowest_price_30d_valid !== true || !(Number(product?.lowest_price_30d) > 0)) return "";
    return `<small class="tm-lowest-price-detail">Najnižšia cena za posledných 30 dní: <b>${money(product.lowest_price_30d)}</b></small>`;
  }

  function isMissingValue(value) {
    const text = String(value || "").trim().toLowerCase();
    return !text || text === "neuvedené" || text === "neuvedene" || text === "n/a" || text === "-";
  }

  function isInkProduct(product) {
    const attrs = Array.isArray(product?.attributes_all) ? product.attributes_all : Array.isArray(product?.attributes) ? product.attributes : [];
    const attrText = attrs.map((attr) => `${attr?.name || ""} ${attr?.slug || ""} ${attr?.value || ""}`).join(" ");
    const categoryText = Array.isArray(product?.categories) ? product.categories.map((cat) => `${cat?.name || ""} ${cat?.slug || ""}`).join(" ") : "";
    const text = `${product?.name || ""} ${product?.slug || ""} ${product?.sku || ""} ${product?.product_type_label || ""} ${product?.product_type_detail_label || ""} ${categoryText} ${attrText}`.toLowerCase();
    return text.includes("atrament") || text.includes("ink") || text.includes("nápl") || text.includes("napl") || text.includes("kazeta") || text.includes("cartridge");
  }

  function productImageSrc(value, product) {
    const url = String(value || "").trim();
    const lower = url.toLowerCase();
    const inkProduct = isInkProduct(product);
    if (!url) return inkProduct ? TM_INK_PLACEHOLDER_IMAGE : TM_PRODUCT_PLACEHOLDER_IMAGE;
    if (lower.includes("tm-ink-placeholder-box")) return TM_INK_PLACEHOLDER_IMAGE;
    if (lower.includes("tm-product-placeholder-box") && inkProduct) return TM_INK_PLACEHOLDER_IMAGE;
    if (lower.includes("tm-product-placeholder-box")) return TM_PRODUCT_PLACEHOLDER_IMAGE;
    if (TM_INK_IMAGE_PATTERNS.some((pattern) => lower.includes(pattern))) return TM_INK_PLACEHOLDER_IMAGE;
    return TM_GENERIC_IMAGE_PATTERNS.some((pattern) => lower.includes(pattern)) ? TM_PRODUCT_PLACEHOLDER_IMAGE : url;
  }

  const CART_KEY = "tm_cart_v1";

  function readCart() {
    try {
      const parsed = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveCart(cart) {
    saveShoppingCart(cart);
    window.dispatchEvent(new CustomEvent("tm-cart-updated"));
    updateCartBadge();
  }

  function updateCartBadge() {
    const cart = readCart();
    const count = cart.reduce((sum, item) => sum + Number(item.qty || 0), 0);
    document.querySelectorAll("[data-cart-count]").forEach((el) => {
      el.textContent = String(count);
    });
  }

  // Detail obsahuje cenu a sklad. Dlhá session cache by po dennom importe
  // mohla v otvorenom prehliadači držať včerajší údaj.
  const DETAIL_CACHE_TTL = 60 * 1000;

  function productDetailCacheKey(slug) {
    return `tm_product_detail_v3:${String(slug || "")}`;
  }

  function readCachedProduct(slug) {
    try {
      const cached = JSON.parse(sessionStorage.getItem(productDetailCacheKey(slug)) || "null");
      if (!cached || !cached.product || !cached.time) return null;
      if (Date.now() - cached.time > DETAIL_CACHE_TTL) return null;
      return cached.product;
    } catch {
      return null;
    }
  }

  function writeCachedProduct(slug, product) {
    try {
      if (!slug || !product) return;
      sessionStorage.setItem(productDetailCacheKey(slug), JSON.stringify({
        time: Date.now(),
        product,
      }));
    } catch {
      // Detail funguje aj bez sessionStorage cache.
    }
  }

  function esc(value) {
    return String(value ?? "").replace(/[&<>\"]/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
    }[char]));
  }

  function money(value) {
    return new Intl.NumberFormat("sk-SK", {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(value || 0));
  }

  function moneyPlain(value) {
    return new Intl.NumberFormat("sk-SK", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(value || 0));
  }

  function stockText(product) {
    return storefrontStockText(product);
  }

  function dispatchText(product) {
    if (isAvailableNow(product)) return getDispatchMessage();
    const date = catalogOfferAvailability(product) === "backorder" ? backorderDispatchLabel(document.querySelector("[data-product-root]")?.dataset.backorderDispatchDate) : "";
    return ORDER_DELIVERY_LABEL + (date ? " · odhad odoslania " + date : "");
  }


  function isProductInStock(product) {
    return isAvailableNow(product);
  }

  function bindDeliveryEstimate(root, product, qtyInput) {
    const box = root.querySelector(".delivery-box");
    const method = box.querySelector("select");
    const stock = root.querySelector(".purchase-status [data-tm-dispatch-message]");
    const bulk = hasCompatibleBulkDiscount(product);
    const phone = matchMedia("(max-width:760px)");
    const choices = box.querySelector(".delivery-choices");
    const link = box.querySelector("a");
    // All layouts share the same selection, prices and change handler.
    const buttons = Array.from(method.options, option => {
      const button = document.createElement("button");
      button.type = "button";
      button.append(option.text, document.createElement("b"));
      button.addEventListener("click", () => {
        method.value = option.value;
        method.dispatchEvent(new Event("change", { bubbles: true }));
      });
      choices.append(button);
      return button;
    });
    function updateNetwork() {
      if (method.selectedIndex === 0) {
        link.replaceChildren("Výdajné miesta DPD Pickup a GLS ParcelShop", document.createElement("br"),
          "GLS Balíkomaty, DPD Pickup Boxy a dostupné AlzaBoxy");
      } else {
        link.textContent = "Kuriér DPD alebo GLS doručí zásielku na vašu adresu.";
      }
    }
    function refresh() {
      const { qty, total, discount, missing } = lineEstimate(product.price, qtyInput.value, bulk);
      const shipping = missing ? Number(method.value) : 0;
      const amount = cents => moneyPlain(cents / 100) + " €";
      root.querySelector("[data-dock-count]").textContent = String(qty);
      root.querySelector("[data-dock-total]").textContent = amount(total);
      root.querySelector("[data-dock-shipped]").textContent = amount(total + shipping);
      root.querySelector("[data-dock-method]").textContent = shipping
        ? (method.selectedIndex === 0 ? "S dopravou od" : "S kuriérom") : "Doprava zdarma";
      root.querySelector(".dock-total").classList.toggle("is-free", !missing);
      root.querySelector("[data-dock-label]").textContent = (missing ? "Tovar s DPH" : "Spolu s DPH") + (discount ? " · zľava " + amount(discount) : "");
      root.querySelector("[data-dock-minus]").disabled = qty <= 1;
      root.querySelector("[data-dock-plus]").disabled = qty >= 99;
      const desktop = root.hasAttribute("data-pc-detail");
      const useButtons = desktop || phone.matches;
      method.hidden = useButtons;
      choices.hidden = !useButtons;
      buttons.forEach((button, index) => {
        button.setAttribute("aria-pressed", String(index === method.selectedIndex));
        button.lastElementChild.textContent = missing ? amount(Number(method.options[index].value)) : "Zadarmo";
      });
      box.querySelector("[data-delivery-gap]").textContent = missing
        ? "Do dopravy zdarma chýba " + amount(missing)
        : desktop ? "od 29 € po zľavách" : "Doprava zdarma od 29 € po zľavách";
      box.toggleAttribute("data-free-shipping", !missing);
      box.querySelector("[data-delivery-total]").textContent = amount(total + shipping);
      box.querySelector("[data-delivery-fee]").textContent = shipping ? amount(shipping) : "Zadarmo";
      if (isProductInStock(product)) {
        const available = Number(product.stock_quantity);
        const split = available > 0 && qty > available;
        // This estimate has its own refresh so the generic timer cannot overwrite split deliveries.
        stock.setAttribute("data-tm-dispatch-static", "");
        const schedule = shippingWindow();
        const eta = root.querySelector("[data-eta]");
        eta.hidden = split;
        if (split) {
          stock.textContent = orderFulfilmentText(product, qty);
          eta.textContent = "";
        } else if (useButtons) {
          const title = document.createElement("b");
          title.textContent = schedule.title;
          const date = document.createElement("time");
          date.dateTime = schedule.dispatchDate;
          date.textContent = desktop ? "(" + schedule.dispatchLabel + ")" : schedule.dispatchLabel;
          stock.replaceChildren(title, " ", date);
          if (schedule.title.includes("dnes")) {
            const cutoff = document.createElement("small");
            cutoff.textContent = schedule.detail;
            stock.append(" ", cutoff);
          }
          const dates = document.createElement("b");
          dates.textContent = schedule.eta.replace(/^Odhad doručenia /, "");
          eta.replaceChildren("Odhad doručenia ", dates);
        } else {
          stock.textContent = schedule.title + " (" + schedule.dispatchLabel + ")" +
            (schedule.title.includes("dnes") ? " · " + schedule.detail : "");
          eta.textContent = schedule.productEta;
        }
      }
    }
    window.setInterval(refresh,60000);
    document.addEventListener("visibilitychange",refresh);
    phone.addEventListener("change", refresh);
    method.addEventListener("change", updateNetwork);
    method.addEventListener("change", refresh);
    updateNetwork();
    qtyInput.addEventListener("input", refresh);
    qtyInput.addEventListener("change", refresh);
    root.querySelectorAll("[data-qty-plus],[data-qty-minus]").forEach(btn => btn.addEventListener("click", refresh));
    refresh();
    return refresh;
  }

  function hasCompatibleBulkDiscount(product) {
    const type = String(product?.product_type_key || "").toLowerCase();
    const detail = String(product?.product_type_detail_label || product?.product_type_label || product?.name || "").toLowerCase();
    return type === "compatible" || detail.includes("kompatibil");
  }

  function bulkDiscountNoticeHtml(product) {
    if (!hasCompatibleBulkDiscount(product)) return "";
    return `
      <div class="bulk-discount-strip">
        <span class="bulk-discount-icon">%</span>
        <p><strong>Pri nákupe od 2 ks zľava 10 %, od 4 ks zľava 25 %.</strong><br><small>Zľava sa uplatní automaticky v košíku aj pokladni.</small></p>
      </div>
    `;
  }

  // Keep the value proposition even when no confirmed comparison exists.
  function variantValueHtml(product, theme, material, hasAlternatives) {
    const toner = material === "toner" || material === "ink";
    const copy = {
      compatible: ["Odporúčame", "Výhodná kompatibilná alternatíva", "Overte presný model tlačiarne a porovnajte cenu a výťažnosť."],
      original: ["Originál od výrobcu", "Originál je originál", "Originálny spotrebný materiál pre zákazníkov, ktorí uprednostňujú náplň priamo od výrobcu."],
      renovated: ["Renovácia · ekologická voľba", toner ? "Druhý život kazety" : "Opätovné využitie materiálu", "Pri renovácii sa opätovne využíva pôvodné telo. Voľba pre zákazníkov, ktorým záleží aj na životnom prostredí."],
    }[theme.key];
    if (!copy) return hasAlternatives ? '<a class="jump-to-alternatives" href="#alternativy">Porovnať alternatívy ↓</a>' : "";
    const fallback = '<div class="tm-variant-static"><b class="tm-static-reason">' + esc(copy[0]) + '</b><strong>' + esc(copy[1]) + '</strong><span>' + esc(copy[2]) + '</span></div>';
    return '<div class="tm-variant-wrap pc-offer">' +
      (hasAlternatives ? '<a class="jump-to-alternatives" href="#alternativy">Porovnať alternatívy ↓</a>' : "") +
      fallback + '</div>';
  }

  function purchaseDecisionHtml(product) {
    const type = String(product?.product_type_key || "");
    const warranty = esc(productWarranty(product));
    if (type === "compatible") return `<div class="purchase-decision"><strong>Prečo zvoliť tento variant</strong><span>Alternatíva k originálnej náplni.</span><span>Určený pre modely uvedené v kompatibilite.</span><span>Záruka ${warranty}; pri neistote výber pred objednaním overíme.</span></div>`;
    if (type === "original") return `<div class="purchase-decision"><strong>Prečo zvoliť tento variant</strong><span>Originálny spotrebný materiál výrobcu zariadenia.</span><span>Voľba pre tlač, kde je prioritou predvídateľnosť výrobcu.</span><span>Pred objednaním skontrolujte celý OEM kód, farbu a kapacitu.</span></div>`;
    if (type === "renovated") return `<div class="purchase-decision"><strong>Prečo zvoliť tento variant</strong><span>Odborne obnovená kazeta s opätovne použitým telom.</span><span>Alternatíva medzi novým kompatibilným a originálnym produktom.</span><span>Záruka ${warranty}; kompatibilitu overte podľa presného modelu.</span></div>`;
    return `<div class="purchase-decision"><strong>Kontrola pred objednaním</strong><span>Porovnajte typ dielu, celý kód a presný model tlačiarne.</span><span>Ak si nie ste istí, výber vám bezplatne overíme.</span></div>`;
  }



  function cartFirstFilled(...values) {
    for (const value of values) {
      if (value === null || value === undefined) continue;
      const text = String(value).trim();
      if (text && text.toLowerCase() !== "neuvedené") return text;
    }
    return "";
  }

  function cartProductCapacity(product) {
    return cartFirstFilled(product?.capacity, product?.kapacita, product?.yield, product?.page_yield, product?.pageYield, product?.pages, product?.ml, product?.volume);
  }

  function cartProductUrl(product) {
    const direct = String(product?.url || product?.detail_url || "").trim();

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

    const slug = String(product?.slug || "").trim();
    if (slug) return `/produkt/${encodeURIComponent(slug)}`;
    return "/produkty";
  }

  function addToCart(product, qty) {
    const quantity = Math.max(1, Math.min(99, Number(qty || 1)));

    if (window.ToneryMaximCart && typeof window.ToneryMaximCart.addToCart === "function") {
      const cartProduct = { ...product, qty: quantity };
      window.ToneryMaximCart.addToCart(cartProduct);
      if (typeof window.ToneryMaximCart.showAddCartDrawer === "function") window.ToneryMaximCart.showAddCartDrawer(cartProduct);
      return;
    }

    const cart = readCart();
    const id = String(product.id || product.sku || product.name);
    const existing = cart.find((item) => String(item.id) === id);

    if (existing) {
      existing.qty = Number(existing.qty || 1) + quantity;
      existing.url = existing.url && existing.url !== "#" ? existing.url : cartProductUrl({ ...product, url: product.detail_url || window.location.pathname });
      existing.slug = existing.slug || product.slug || "";
      existing.color = existing.color || product.color || "";
      existing.capacity = existing.capacity || cartProductCapacity(product);
      existing.yield = existing.yield || product.yield || "";
      existing.page_yield = existing.page_yield || product.page_yield || "";
      existing.warranty = product.warranty || existing.warranty || "";
      existing.maxim_guarantee_version = product.maxim_guarantee_version || "";
      existing.stock_status = product.stock_status || existing.stock_status || "";
      existing.stock_quantity = product.stock_quantity ?? existing.stock_quantity ?? null;
      existing.stock_text = existing.stock_text || (typeof stockText === "function" ? stockText(product) : "");
    }
    else {
      cart.push({
        id,
        sku: product.sku || "",
        name: product.name,
        price: Number(product.price || 0),
        image: product.image || "",
        url: cartProductUrl({ ...product, url: product.detail_url || window.location.pathname }),
        slug: product.slug || "",
        qty: quantity,
        product_type_key: product.product_type_key || "",
        product_type_label: product.product_type_label || product.product_type_detail_label || "",
        series_pack_key: product.series_pack_key || "",
        series_pack_label: product.series_pack_label || "",
        series_pack_discount_rate: Number(product.series_pack_discount_rate || 0),
        color: product.color || "",
        capacity: cartProductCapacity(product),
        yield: product.yield || "",
        page_yield: product.page_yield || "",
        warranty: product.warranty || "",
        maxim_guarantee_version: product.maxim_guarantee_version || "",
        stock_status: product.stock_status || "",
        stock_quantity: product.stock_quantity ?? null,
        stock_text: stockText(product),
      });
    }

    saveCart(cart);
  }

  function ensureAvailabilityModal() {
    let modal = document.querySelector(".pd-availability-modal");
    if (modal) return modal;

    modal = document.createElement("dialog");
    modal.className = "pd-availability-modal";
    modal.innerHTML = `
      <form class="pd-availability-card" method="dialog" data-pd-availability-form>
        <button class="pd-modal-close" type="button" data-pd-availability-close aria-label="Zavrieť">×</button>
        <p class="pd-availability-eyebrow">Overenie dostupnosti</p>
        <h2>Opýtať sa na produkt</h2>
        <label>
          Produkt
          <input type="text" name="product" data-pd-availability-product readonly>
        </label>
        <label>
          Otázka
          <textarea name="message" rows="4" data-pd-availability-message>Poprosím o overenie dostupnosti daného produktu.</textarea>
        </label>
        <div class="pd-availability-grid">
          <label>
            Meno
            <input type="text" name="name" required placeholder="Vaše meno">
          </label>
          <label>
            E-mail
            <input type="email" name="email" required placeholder="vas@email.sk">
          </label>
        </div>
        <label>
          Mobil <span>voliteľné</span>
          <input type="tel" name="phone" placeholder="+421 9xx xxx xxx">
        </label>
        <button class="pd-availability-submit" type="submit">Odoslať otázku</button>
        <p class="pd-availability-note">Formulár otvorí pripravený e-mail pre zákaznícku podporu.</p>
      </form>
    `;
    document.body.appendChild(modal);

    modal.querySelector("[data-pd-availability-close]").addEventListener("click", () => modal.close());
    modal.addEventListener("click", (event) => {
      if (event.target === modal) modal.close();
    });
    modal.querySelector("[data-pd-availability-form]").addEventListener("submit", (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      const productName = String(data.get("product") || "");
      const message = String(data.get("message") || "");
      const name = String(data.get("name") || "");
      const email = String(data.get("email") || "");
      const phone = String(data.get("phone") || "");
      const body = [
        message,
        "",
        `Produkt: ${productName}`,
        `Meno: ${name}`,
        `E-mail: ${email}`,
        phone ? `Mobil: ${phone}` : "Mobil: neuvedený",
      ].join("\n");
      window.location.href = `mailto:info@tonerymaxim.sk?subject=${encodeURIComponent(`Overenie dostupnosti: ${productName}`)}&body=${encodeURIComponent(body)}`;
      modal.close();
    });

    return modal;
  }

  function openAvailabilityModal(product) {
    const modal = ensureAvailabilityModal();
    modal.querySelector("[data-pd-availability-product]").value = product?.name || "";
    modal.querySelector("[data-pd-availability-message]").value = "Poprosím o overenie dostupnosti daného produktu.";
    if (modal instanceof HTMLDialogElement) modal.showModal();
  }

  function productTheme(product) {
    const key = product.product_type_key || "product";
    if (key === "original") {
      return { key, label: "ORIGINÁL", note: "Originálna kvalita výrobcu", icon: "🏅" };
    }
    if (key === "compatible") {
      return { key, label: "KOMPATIBILNÝ", note: "Výhodná alternatíva", icon: "⭐" };
    }
    if (key === "renovated") {
      return { key, label: "RENOVOVANÝ", note: "Ekologická voľba", icon: "♻️" };
    }
    return { key: "other", label: product.product_type_label || "PRODUKT", note: "Spotrebný materiál", icon: "✓" };
  }

  function colorEmoji(color) {
    const c = String(color || "").toLowerCase();
    if (c.includes("žlt") || c.includes("zlt") || c.includes("yellow")) return "🟡";
    if (c.includes("azú") || c.includes("azur") || c.includes("cyan")) return "🔵";
    if (c.includes("purp") || c.includes("magenta")) return "🟣";
    if (c.includes("čier") || c.includes("cier") || c.includes("black")) return "⚫";
    if (c.includes("cmyk") || c.includes("multi")) return "🌈";
    return "●";
  }

  function normalizeYield(product) {
    return product.yield || product.page_yield || product.capacity || product.kapacita || "Neuvedené";
  }

  function numericPageYield(product) {
    for (const candidate of [product?.yield_pages, product?.page_yield]) {
      const raw = String(candidate ?? "").trim();
      if (!raw || /\b(ml|cl|dl|l|liter|litre|g|kg)\b/i.test(raw)) continue;
      if (!/^\d[\d\s.,]*$/.test(raw) && !/\b(stran|strán|pages?)\b/i.test(raw)) continue;
      const packText = `${product?.name || ""} ${product?.color || product?.farba || ""} ${raw}`;
      const mixedColorPack = /CMYK|CMY|C\/M\/Y|multipack|troj[ -]?pack|VAL(?:BP)?|RBWBP|\+/i.test(packText);
      if (mixedColorPack) continue;
      const multiplier = raw.match(/(\d[\d\s.,]*)\s*(?:x|×|\*)\s*(\d[\d\s.,]*)\s*(?:stran|strán|pages?)/i);
      if (multiplier) {
        const count = Number(multiplier[1].replace(/\s/g, "").replace(",", "."));
        const perItem = Number(multiplier[2].replace(/\s/g, "").replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", "."));
        const productName = String(product?.name || "");
        const confirmedSameCartridgePack = count === 2 && (/(?:dual\s*pack|duopack|twin|\b2\s*ks\b|\(2\s*ks\)|2\s*x\s*(?:origináln|kompatibiln|renovovan).*toner)/i.test(productName) || /\b(?:CB|CE|CF|Q|W)\d{3,4}(?:A?D|XD)\b/i.test(productName));
        if (confirmedSameCartridgePack && Number.isFinite(perItem) && perItem > 0) return count * perItem;
        continue;
      }
      const match = raw.replace(/\s/g, "").match(/(\d[\d.,]*)/);
      if (!match) continue;
      const parsed = Number(match[1].replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", "."));
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return 0;
  }

  function costPerPageHtml(product) {
    const pages = numericPageYield(product);
    const price = Number(product?.price || 0);
    if (!pages || !Number.isFinite(price) || price <= 0) return "";
    const euros = price / pages;
    const cents = euros * 100;
    const precision = cents < 1 ? 2 : 1;
    const euroValue = euros.toLocaleString("sk-SK", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
    const centValue = cents.toLocaleString("sk-SK", { minimumFractionDigits: precision, maximumFractionDigits: precision });
    return `<div class="cost-per-page"><strong>${esc(euroValue)} € / strana</strong><small>${esc(centValue)} centa. Orientačne: cena s DPH ÷ deklarovaná výťažnosť. Skutočná spotreba závisí od pokrytia tlače.</small></div>`;
  }

  function productWarranty(product) {
    const value = product.warranty || product.zaruka || product.guarantee || "";
    return isMissingValue(value) ? "24 mesiacov" : value;
  }


  function productSafetyHtml(product) {
    const rows = [
      ["Výrobca produktu", product?.manufacturer_name],
      ["Poštová adresa výrobcu", product?.manufacturer_address],
      ["Elektronický kontakt výrobcu", product?.manufacturer_contact],
      ["Zodpovedný hospodársky subjekt v EÚ", product?.eu_responsible_person],
      ["Bezpečnostné informácie a upozornenia", product?.safety_information],
    ].filter(([, value]) => String(value || "").trim());

    if (!rows.length) return "";
    return `
      <section class="product-safety-card" aria-labelledby="product-safety-title">
        <div>
          <span class="section-eyebrow">Bezpečnosť výrobku</span>
          <h2 id="product-safety-title">Výrobca a bezpečnostné informácie</h2>
        </div>
        <dl>
          ${rows.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("")}
        </dl>
      </section>
    `;
  }
  function normalizedAttributeKey(value) {
    return String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  }

  function rawProductAttributes(product) {
    return Array.isArray(product.attributes_all) ? product.attributes_all : Array.isArray(product.attributes) ? product.attributes : [];
  }

  function productAttributeValue(product, acceptedKeys) {
    const wanted = new Set(acceptedKeys.map(normalizedAttributeKey));
    for (const attribute of rawProductAttributes(product)) {
      const key = normalizedAttributeKey(attribute?.slug || attribute?.name || "");
      if (!wanted.has(key)) continue;
      const value = String(attribute?.value || (Array.isArray(attribute?.values) ? attribute.values.join(", ") : "")).trim();
      if (value) return value;
    }
    return "";
  }

  function printerManufacturer(product) {
    const direct = productAttributeValue(product, ["Výrobca tlačiarne", "Výrobca tlačiarní", "Printer manufacturer", "Manufacturer"]);
    if (direct) return direct.split(/[,;|]/)[0].trim();
    const first = getPrinters(product)[0] || "";
    const known = first.match(/^(HP|Brother|Canon|Epson|Xerox|Samsung|Lexmark|Dell|Kyocera|OKI|Ricoh|Konica Minolta|Konica|Minolta|Utax|Panasonic|Toshiba)\b/i);
    return known ? known[0] : "";
  }

  function printerSeries(product) {
    const direct = productAttributeValue(product, ["Séria tlačiarne", "Séria tlačiarní", "Printer series", "Series"]);
    if (!direct) return [];
    const seen = new Set();
    return direct.split(/[,;|\n]/).map((value) => value.trim()).filter(Boolean).filter((value) => {
      const key = value.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function compatibilityLink(value) {
    return printerProductsUrl(value);
  }

  function compatibilitySeriesLink(value) {
    const url = new URL("/produkty", window.location.origin);
    url.searchParams.set("printer", String(value || "").trim());
    return `${url.pathname}?${url.searchParams.toString()}`;
  }

  function compatibilityNavigationHtml(product) {
    const manufacturer = printerManufacturer(product);
    const series = printerSeries(product);
    const printers = getPrinters(product);
    const visiblePrinters = printers.slice(0, 8);

    return `
      <div class="compat-navigation">
        <div class="compat-nav-group compat-nav-manufacturer">
          <span class="compat-nav-label">Výrobca tlačiarne</span>
          ${manufacturer ? `<a class="manufacturer-card" href="${compatibilityLink(manufacturer)}"><span class="manufacturer-mark">${esc(manufacturer.slice(0, 2).toUpperCase())}</span><span><strong>${esc(manufacturer)}</strong><small>Zobraziť všetky náplne výrobcu</small></span><b aria-hidden="true">→</b></a>` : `<p class="compat-empty">Výrobca nie je uvedený.</p>`}
        </div>

        <div class="compat-nav-group">
          <span class="compat-nav-label">Séria tlačiarne</span>
          <div class="series-links">
            ${series.length ? series.map((item) => `<a href="${compatibilitySeriesLink(item)}">${esc(item)}<span aria-hidden="true">→</span></a>`).join("") : `<span class="compat-empty">Séria nie je uvedená.</span>`}
          </div>
        </div>

        <div class="compat-nav-group compat-nav-models">
          <div class="compat-model-head"><span class="compat-nav-label">Modely tlačiarní</span><small>${printers.length ? `${printers.length} kompatibilných modelov` : "Kompatibilita bude doplnená"}</small></div>
          <div class="model-links">
            ${visiblePrinters.map((printer) => `<a href="${compatibilityLink(printer)}">${esc(printer)}<span aria-hidden="true">→</span></a>`).join("")}
            ${printers.length > visiblePrinters.length ? `<button type="button" data-show-compatible>+ Zobraziť všetkých ${printers.length} modelov</button>` : ""}
          </div>
        </div>
      </div>
    `;
  }

  function normalizePrinter(value) {
    return String(value || "")
      .replace(/\s+/g, " ")
      .replace(/^(toner|kazeta|náplň|napln|produkt)\s+(je\s+)?(kompatibiln[ýáéy]|vhodn[ýáéy])\s+(s|pre)\s+(tlačiarňami|tlaciarnami|tlačiarne|tlaciarne)?\s*/i, "")
      .replace(/^(kompatibiln[éey]|kompatibilne|vhodn[éey]|vhodne|pre|modely|tlačiarne|tlaciarne|printers?|models?)\s*:?-?\s*/i, "")
      .replace(/\s*(a\s+ďalšie|a\s+dalsie|a\s+iné|a\s+ine|and\s+other).*$/i, "")
      .replace(/[.。]+$/g, "")
      .trim();
  }

  function isRealPrinterModel(value) {
    const text = normalizePrinter(value);
    if (text.length < 4 || text.length > 90) return false;
    if (!/\d/.test(text)) return false;
    if (/\b(toner|kazeta|náplň|napln|produkt|strán|stran|pages|záruka|zaruka|skladom|kompatibiln[ýáéy])\b/i.test(text)) return false;
    return /\b(HP|Brother|Canon|Epson|Xerox|Samsung|Lexmark|Dell|Kyocera|OKI|Ricoh|Konica|Minolta|Utax|Panasonic|Toshiba|LaserJet|OfficeJet|DeskJet|PIXMA|i-SENSYS|DCP|MFC|HL|WorkForce|EcoTank|Expression)\b/i.test(text) ||
      /\b[A-Z]{1,5}[- ]?[A-Z]?\d{2,5}[A-Z0-9-]*\b/.test(text);
  }

  function getPrinters(product) {
    const candidates = [
      product.compatible_printers,
      product.printers,
      product.compatibility,
      product.compatible_models,
      product.printer_models,
      product.models,
    ];

    const values = [];

    for (const item of candidates) {
      if (Array.isArray(item) && item.length) {
        item.forEach((x) => values.push(typeof x === "string" ? x : x?.name || x?.title || x?.model));
      }
      if (typeof item === "string" && item.trim()) {
        item.split(/[,;\n]/).forEach((x) => values.push(x));
      }
    }

    const seen = new Set();
    return values
      .map(normalizePrinter)
      .filter(isRealPrinterModel)
      .filter((value) => {
        const key = value.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }

  function isPrinterRelatedProduct(product) {
    if (getPrinters(product).length) return true;
    const type = String(product?.product_type_key || "").toLowerCase();
    if (["compatible", "original", "renovated"].includes(type)) return true;
    const categories = Array.isArray(product?.categories)
      ? product.categories.map((category) => `${category?.name || ""} ${category?.slug || ""}`).join(" ")
      : "";
    const text = `${product?.name || ""} ${product?.slug || ""} ${product?.product_type_label || ""} ${product?.product_type_detail_label || ""} ${categories}`.toLowerCase();
    return /\b(toner|tonery|atrament|náplň|napln|kazeta|cartridge|optick[ýy]\s+valec|fotovalec|drum|fuser|zapekac)/i.test(text);
  }

  function printerProductsUrl(printer) {
    const clean = normalizePrinter(printer);
    const brands = [
      ["konica minolta", "konica-minolta"], ["hewlett packard", "hp"], ["kyocera", "kyocera"],
      ["brother", "brother"], ["samsung", "samsung"], ["lexmark", "lexmark"], ["panasonic", "panasonic"],
      ["toshiba", "toshiba"], ["philips", "philips"], ["pantum", "pantum"], ["xerox", "xerox"],
      ["canon", "canon"], ["epson", "epson"], ["ricoh", "ricoh"], ["sharp", "sharp"],
      ["utax", "utax"], ["dell", "dell"], ["oki", "oki"], ["ibm", "ibm"], ["hp", "hp"],
    ];
    const normalized = clean.toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
    const match = brands.find(([name]) => normalized === name || normalized.startsWith(`${name} `));
    if (match && /\d/.test(clean)) {
      const slug = okiModelIdentity(clean).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      return `/tlaciarne/${match[1]}/${slug}`;
    }
    const url = new URL("/produkty", window.location.origin);
    url.searchParams.set("printer", printer);
    return `${url.pathname}?${url.searchParams.toString()}`;
  }

  function compatibilitySummary(product) {
    const printers = getPrinters(product);
    if (!printers.length) return "Kompatibilné modely tlačiarní doplníme.";
    const shown = printers.slice(0, 2).join(", ");
    const rest = printers.length - 2;
    return rest > 0 ? shown + (rest === 1 ? " a 1 ďalší model" : rest < 5 ? ` a ${rest} ďalšie modely` : ` a ďalších ${rest} modelov`) : shown;
  }

  function printersListHtml(product) {
    const printers = getPrinters(product);
    if (!printers.length) return `<p>Kompatibilita bude doplnená.</p>`;
    return `<div class="compat-grid">${printers.map((printer) => `<a href="${printerProductsUrl(printer)}">${esc(printer)}</a>`).join("")}</div>`;
  }

  function render(product) {
    ensureProductImageFitStyles();
    const root = document.querySelector("[data-product-root]");
    if (!root) return;

    const rawImages = product.images?.length ? product.images : product.image ? [product.image] : [];
    const images = Array.from(new Set((rawImages.length ? rawImages : [TM_PRODUCT_PLACEHOLDER_IMAGE]) .map((image) => storefrontImage(productImageSrc(image, product), product.product_type_key, product.name)).filter(Boolean)));
    const theme = productTheme(product);
    const material = root.dataset.productMaterial;
    const restriction = hpPlusRestriction(product);
    const chip = material === "toner" || material === "ink" ? displayChip(product) : null;
    const productColor = product.color || "Neuvedené";
    const productYield = normalizeYield(product);
    const shortYield = knownSpec(productYield) ? compactYield(productYield) : "";
    const quickPages = numericPageYield(product);
    const quickCost = quickPages > 0 && Number(product.price) > 0 ? money(Number(product.price) * 1000 / quickPages) : "";
    const pageCost = costPerPageHtml(product);
    const rating = productRating(product);
    const productWarrantyValue = productWarranty(product);
    const maximCovered = product.maxim_guarantee_version === MAXIM_GUARANTEE_V1.version;
    const productWarrantyLabel = maximCovered ? "MAXIM záruka" : "Záruka";
    const priceWithoutVat = Number(product.price || 0) / 1.23;
    const printers = getPrinters(product);
    const printerRelated = isPrinterRelatedProduct(product);

    root.className = `tm-detail product-theme-${theme.key}`;
    root.setAttribute("aria-busy", "false");

    root.querySelector("[data-product-head]").innerHTML = `
      <section class="detail-hero-card">
        <div class="product-gallery">
          <div class="thumbs" role="group" aria-label="Galéria produktu">
            ${images.slice(0, 8).map((image, index) => `
              <button type="button" data-image="${esc(image)}" class="${index === 0 ? "active" : ""}" aria-label="Zobraziť obrázok produktu ${index + 1}" aria-pressed="${index === 0 ? "true" : "false"}">
                <img ${previewAttributes(image, esc)} alt="" width="72" height="72" loading="lazy" decoding="async">
              </button>
            `).join("")}
          </div>

          <div class="main-image">
            <picture>
              ${gallerySource(images[0], esc)}
              <img src="${esc(images[0] || TM_PRODUCT_PLACEHOLDER_IMAGE)}" alt="${esc(product.name)}" class="tm-product-fit-image" width="640" height="640" loading="eager" decoding="async" fetchpriority="high">
            </picture>
            ${illustration(images[0]) ? '<small class="tm-illustration">Ilustračný obrázok</small>' : ""}
            <button type="button" class="zoom-button" data-zoom-image aria-label="Zväčšiť obrázok">
              <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
            </button>
          </div>
          <div class="tm-mobile-facts">
            ${shortYield ? '<div><strong>' + esc(shortYield) + '</strong><small>Výťažnosť / kapacita</small></div>' : ""}
            ${quickCost ? '<div><strong>' + esc(quickCost) + '</strong><small>Za 1 000 strán</small></div>' : ""}
            <div><strong>${esc(productWarrantyValue)}</strong><small>${productWarrantyLabel}</small></div>
          </div>
        </div>

        <div class="product-info">
          <div class="badge-row">
            <span class="type-badge">${esc(theme.label)}</span>
            ${chip ? `<span class="chip-variant chip-variant--${esc(chip.key)}" title="${esc(chip.note)}">${esc(chip.label)}<small>${esc(chip.note)}</small></span>` : ""}
            ${maximCovered ? `<a class="tm-maxim-guarantee-badge" data-maxim-guarantee-open href="${MAXIM_GUARANTEE_V1.path}" aria-label="${esc(MAXIM_WARRANTY_LABEL)} – podmienky">✓ ${esc(MAXIM_WARRANTY_LABEL)}</a>` : ""}
            <span class="type-note">${theme.icon} ${esc(theme.note)}</span>
          </div>

          <h1 id="product-heading">${esc(product.name)}</h1>
          ${Number(product.price)>0 && !/kalendár/i.test(product.name) ? `<div class="tm-rate">
            ${rating ? `<div class="star-pick" role="group" aria-label="Ohodnotiť produkt">
              ${[1,2,3,4,5].map(n=>`<button type="button" data-pick="${n}" style="--fill:${Math.max(0,Math.min(1,rating.average-n+1))*100}%" aria-label="${n} z 5">☆</button>`).join("")}
            </div>` : ""}
            ${rating ? `<button class="item-stars" type="button" data-read-reviews>${esc(rating.label)}</button>` : ""}
            <button type="button" data-write-review-open>${rating ? "Ohodnotiť produkt" : '<span class="no-review-label">Zatiaľ bez hodnotenia · </span>Ohodnotiť' }</button>
          </div>` : ""}

          <p class="summary-subtitle">${esc(product.product_type_detail_label || product.description || "Spotrebný materiál pre vašu tlačiareň.")}</p>
          ${restriction ? '<p class="tm-chip-limit"><span>' + esc(restriction) + ' <a href="/poradna/hp-plus-a-kompatibilne-tonery-nastavenie-tlaciarne">Viac o HP+</a></span></p>' : ""}

          ${printerRelated && printers.length ? `<div class="compat-preview">
            <span data-check-heading>Kompatibilné s</span>
            <strong data-check-summary>${esc(compatibilitySummary(product))}</strong>
            <div class="printer-check" id="overenie-tlaciarne" data-printer-check>
              <div class="printer-check-actions">
                <button type="button" data-check-toggle aria-expanded="false" aria-controls="printer-check-panel" aria-label="Overiť moju tlačiareň">Overiť <span class="check-long">moju </span>tlačiareň</button>
                ${printers.length ? `<button type="button" data-show-compatible aria-label="Všetky modely (${printers.length})"><span class="check-long">Všetky </span>modely (${printers.length})</button>` : ""}
              </div>
              <div id="printer-check-panel" data-check-panel hidden>
                <form>
                  <label for="printer-check-model">Model tlačiarne</label>
                  <div class="printer-check-input">
                    <input id="printer-check-model" name="model" type="search" maxlength="90" autocomplete="off" spellcheck="false" placeholder="Označenie zo štítku tlačiarne">
                    <button type="submit">Overiť</button>
                  </div>
                </form>
                <p role="status" tabindex="-1"></p>
                <div class="printer-check-options" data-check-options></div>
                <a data-check-catalog hidden>Vyhľadať tento model v katalógu →</a>
              </div>
            </div>
          </div>` : printerRelated ? `<div class="fit-help"><b>Overíme vhodnosť pre vašu tlačiareň</b><p>Skontrolujte model podľa štítku tlačiarne.</p><a href="/hladat-fotkou?produkt=${esc(encodeURIComponent(product.sku || ""))}#skenovat">Vyhľadať podľa fotky</a> <a href="/poradna" data-ask-tomas>Poradí AI Tomáš</a> <a href="/kontakt?produkt=${esc(encodeURIComponent(product.sku || ""))}#tm-contact-form">Opýtať sa na produkt</a></div>` : ""}

          <div class="chips chips-inline">
            ${knownSpec(productColor) ? `<span class="chip chip-color">${colorEmoji(productColor)} ${esc(productColor)}</span>` : ""}
            ${knownSpec(productYield) ? `<span class="chip chip-yield">📄 ${esc(productYield)}</span>` : ""}
            <span class="chip">🛡️ ${esc(productWarrantyValue)}</span>
          </div>

          <div class="stock-line ${isProductInStock(product) ? "is-available" : "is-unavailable"}">
            <strong>${esc(stockText(product))}</strong>
            <span data-tm-dispatch-message${isProductInStock(product) ? "" : " data-tm-dispatch-static"}>${esc(dispatchText(product))}</span>
          </div>

          ${bulkDiscountNoticeHtml(product)}
          ${variantValueHtml(product, theme, material, !!document.querySelector("[data-alternatives-section]"))}
          ${purchaseDecisionHtml(product)}
        </div>

        <aside class="purchase-panel">
          <span class="vat-label">Cena s DPH</span>
          <div class="price-row"><strong>${money(product.price)}</strong><span>s DPH${isPack(product) ? " / sada" : hasCompatibleBulkDiscount(product) ? " / ks" : ""}</span>
            <span class="tm-mobile-stock ${isProductInStock(product) ? "is-available" : "is-unavailable"}">${esc(stockText(product))}</span>
            <small class="tm-mobile-vat">bez DPH ${moneyPlain(priceWithoutVat)} €</small>
            ${shortYield && shortYield.length <= 78 ? '<span class="mobile-yield">' + esc(shortYield) + '</span>' : ""}
          </div>
          ${pageCost}
          ${lowestPriceHtml(product)}
          <small class="no-vat">bez DPH ${moneyPlain(priceWithoutVat)} €</small>

          <div class="purchase-status ${isProductInStock(product) ? "is-available" : "is-unavailable"}">
            <strong>${esc(stockText(product))}</strong>
            <span data-tm-dispatch-message${isProductInStock(product) ? "" : " data-tm-dispatch-static"}>${esc(dispatchText(product))}</span>
            <small data-eta hidden></small>
          </div>

          <div class="delivery-box">
            <div class="delivery-method">
              <b class="delivery-heading">Doprava</b>
              <select aria-label="Spôsob dopravy pre odhad ceny">
                <option value="290">Výdajné miesto / box</option>
                <option value="390">Kuriér na adresu</option>
              </select>
              <b data-delivery-fee></b>
            </div>
            <div class="delivery-choices" role="group" aria-label="Spôsob dopravy pre odhad ceny" hidden></div>
            <small><a href="/doprava-a-platba"></a></small>
            <div aria-live="polite">
              <b data-delivery-gap></b>
              <div class="delivery-estimate">Spolu s dopravou <strong data-delivery-total></strong></div>
            </div>
            <small>Odhad bez osobných zliav. Pri prevode odosielame po prijatí platby.</small>
          </div>

          <label for="tm-product-quantity">Množstvo</label>
          <div class="qty-row">
            <button type="button" data-qty-minus aria-label="Znížiť množstvo">-</button>
            <input id="tm-product-quantity" type="number" data-qty value="1" min="1" max="99" aria-label="Množstvo produktu">
            <button type="button" data-qty-plus aria-label="Zvýšiť množstvo">+</button>
          </div>

          <button type="button" class="add-main" data-add-main>
            <svg viewBox="0 0 24 24"><path d="M6 6h15l-2 9H8L6 6z"/><path d="M6 6L5 3H2"/><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/></svg>Pridať do košíka
          </button>

          <button type="button" class="buy-now" data-buy-now>Kúpiť ihneď</button>
          <div class="tm-safe-payment"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg> Bezpečná platba · GoPay · Visa · Mastercard</div>

          <div class="tm-help-link"><a href="/poradna" class="tm-support-ai" data-ask-tomas>Poradí AI Tomáš</a> · <a href="mailto:info@tonerymaxim.sk">info@tonerymaxim.sk</a> (odpoveď do 24 hodín)</div>
          <a class="tm-help-link tm-product-problem-link" href="#pomoc-s-naplnou">${material === "toner" || material === "ink" ? "Tlačiareň náplň nerozpoznala? Pomôžeme vám." : "Pomoc po nákupe"}</a>
          <div data-purchase-rating></div>
          <div class="purchase-note">
            <a href="#sluzby-pri-nakupe">Doprava, zľavy a pomoc s nákupom</a>
            <a href="/reklamacia-online">Reklamácia online aj bez registrácie</a>
          </div>
        </aside>
      </section>
      <section class="tm-product-benefits" aria-label="Výhody nákupu v ToneryMAXIM">
        <a href="/doprava-a-platba"><strong>Doprava zdarma od 29 €</strong><small>Po započítaní zliav</small></a>
        <a href="#sluzby-pri-nakupe"><strong>5 % za registráciu</strong><small>Na prvý nákup do 30 dní</small></a>
        <a href="#pomoc-s-naplnou"><strong>Pomoc aj po nákupe</strong><small>Podpora e-mailom do 24 h</small></a>
        <div data-benefit-rating><strong>Overené recenzie obchodu</strong><small>Hodnotenia zákazníkov na Heureke</small></div>
      </section>

    `;

    const shopRating = root.querySelector("[data-service-rating]")?.cloneNode(true);
    if (shopRating) {
      shopRating.removeAttribute("data-service-rating");
      shopRating.className = "heureka-mini purchase-heureka";
      shopRating.setAttribute("aria-label", "Recenzie obchodu ToneryMAXIM na Heureke");
      const shopRatingBox = root.querySelector("[data-purchase-rating]");
      const label = document.createElement("small");
      label.textContent = "Hodnotenie obchodu";
      label.className = "tm-store-rating-label";
      shopRatingBox.append(label, shopRating);
      const benefit = root.querySelector("[data-benefit-rating]");
      const ratingLink = shopRating.cloneNode(true);
      ratingLink.className = "tm-benefit-rating-link";
      benefit?.replaceChildren(ratingLink, Object.assign(document.createElement("small"), { textContent: "Recenzie obchodu na Heureke" }));
    }

    const problemDetails = root.querySelector("#pomoc-s-naplnou");
    root.querySelector(".tm-product-problem-link")?.addEventListener("click", () => {
      if (problemDetails) problemDetails.open = true;
    });
    if (location.hash === "#pomoc-s-naplnou" && problemDetails) problemDetails.open = true;

    root.querySelector("[data-product-tail]").innerHTML = `
      ${productSafetyHtml(product)}

      ${printerRelated && printers.length ? `<section class="compat-section compat-section-modern" id="compatible-printers">
        <div class="section-head compat-section-head">
          <div>
            <span class="section-eyebrow">Jednoduchý výber podľa tlačiarne</span>
            <h2>Kompatibilné tlačiarne</h2>
          </div>
          <p>${printers.length ? `Produkt je vhodný pre ${printers.length} modelov tlačiarní.` : "Kompatibilita bude doplnená."}</p>
        </div>
        ${compatibilityNavigationHtml(product)}
        <a class="printer-check-jump" data-check-from-models href="#overenie-tlaciarne">Overiť moju tlačiareň</a>
      </section>` : ""}

      ${printerRelated && printers.length ? `<dialog class="compat-modal" data-compat-modal aria-labelledby="tm-compat-title">
        <div class="compat-modal-card">
          <div class="compat-modal-head">
            <h2 id="tm-compat-title">Všetky kompatibilné modely tlačiarní</h2>
            <button type="button" class="modal-close" data-close-compatible aria-label="Zavrieť zoznam kompatibilných tlačiarní">×</button>
          </div>
          <p>Kliknutím na model otvoríte výpis produktov pre danú tlačiareň.</p>
          ${printersListHtml(product)}
        </div>
      </dialog>` : ""}

      <div class="image-zoom-modal" data-image-zoom-modal hidden>
        <div class="image-zoom-backdrop" data-close-zoom></div>
        <div class="image-zoom-card" role="dialog" aria-modal="true" aria-label="Zväčšený obrázok produktu">
          <button type="button" class="image-zoom-close" data-close-zoom aria-label="Zavrieť zväčšený obrázok">×</button>
          <img alt="${esc(product.name)}" data-zoom-modal-image class="tm-product-fit-image">
        </div>
      </div>

      <div class="product-mobile-sticky-cart is-visible" data-mobile-sticky-cart>
        <a class="product-mobile-search-shortcut" href="/produkty" aria-label="Hľadať toner alebo tlačiareň">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>
        </a>
        <div class="dock-total" aria-live="polite" aria-atomic="true">
          <span data-dock-label></span><strong data-dock-total></strong>
          <span data-dock-method></span><strong data-dock-shipped></strong>
        </div>
        <div class="dock-step" role="group" aria-label="Množstvo">
          <button type="button" data-dock-minus aria-label="Odobrať jeden kus">−</button>
          <b data-dock-count>1</b>
          <button type="button" data-dock-plus aria-label="Pridať jeden kus">+</button>
        </div>
        <div class="dock-price">
          <strong>${money(product.price)}</strong>
          <span class="${isProductInStock(product) ? "in-stock" : "on-order"}">${esc(stockText(product))}</span>
        </div>
        <button type="button" data-mobile-sticky-add>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 3h3l3 13h11l3-10H6"/><circle cx="10" cy="20" r="1.25"/><circle cx="18" cy="20" r="1.25"/></svg>
          Pridať do košíka
        </button>
        <a href="#product-heading" class="return-to-product" hidden>Späť k produktu</a>
      </div>
    `;

    root.querySelectorAll("[data-image]").forEach((button) => {
      button.addEventListener("click", () => {
        const image = button.dataset.image || "";
        const display = button.dataset.displayImage || image;
        const mainImage = root.querySelector(".main-image");
        if (!mainImage) return;
        mainImage.innerHTML = `
          <picture>
            ${display === image ? gallerySource(image, esc) : ""}
            <img src="${esc(display)}" data-catalog-original="${esc(image)}" alt="${esc(product.name)}" class="tm-product-fit-image" width="640" height="640" decoding="async">
          </picture>
          <button type="button" class="zoom-button" data-zoom-image aria-label="Zväčšiť obrázok">
            <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          </button>
        `;
        root.querySelectorAll("[data-image]").forEach((btn) => btn.classList.remove("active"));
        root.querySelectorAll("[data-image]").forEach((btn) => btn.setAttribute("aria-pressed", "false"));
        button.classList.add("active");
        button.setAttribute("aria-pressed", "true");
      });
    });

    function openZoomModal() {
      const modal = root.querySelector("[data-image-zoom-modal]");
      const modalImage = root.querySelector("[data-zoom-modal-image]");
      const mainImage = root.querySelector(".main-image img");
      if (!modal || !modalImage || !mainImage || mainImage.dataset.photoUnavailable === "true") return;
      modalImage.dataset.catalogOriginal = mainImage.dataset.catalogOriginal || "";
      modalImage.src = mainImage.getAttribute("src") || TM_PRODUCT_PLACEHOLDER_IMAGE;
      modalImage.alt = product.name || "Produkt";
      modal.hidden = false;
      document.body.classList.add("image-zoom-open");
    }

    function closeZoomModal() {
      const modal = root.querySelector("[data-image-zoom-modal]");
      if (!modal) return;
      modal.hidden = true;
      document.body.classList.remove("image-zoom-open");
    }

    root.addEventListener("click", (event) => {
      const target = event.target;
      if (target?.closest?.("[data-zoom-image]")) openZoomModal();
      if (target?.closest?.("[data-close-zoom]")) closeZoomModal();
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeZoomModal();
    });

    const qtyInput = root.querySelector("[data-qty]");

    root.querySelector("[data-qty-minus]")?.addEventListener("click", () => {
      qtyInput.value = String(Math.max(1, Number(qtyInput.value || 1) - 1));
    });

    root.querySelector("[data-qty-plus]")?.addEventListener("click", () => {
      qtyInput.value = String(Math.min(99, Number(qtyInput.value || 1) + 1));
    });

    if (pageCost) {
      const rate = root.querySelector(".purchase-panel .cost-per-page strong");
      const summary = root.querySelector(".price-row .mobile-yield");
      if (rate && summary) summary.append(document.createElement("br"), rate.textContent);
    }
    const decision = root.querySelector("[data-decision]");
    if (decision) root.querySelector(".chips-inline").before(decision);
    const refreshDelivery = bindDeliveryEstimate(root, product, qtyInput);
    // The same preset group remains mounted across viewport changes. It uses
    // the existing quantity input, estimates, cart, and sticky dock handlers.
    const purchasePanel = root.querySelector(".purchase-panel");
    purchasePanel.querySelector(".qty-row").before(quantityControls(
      purchasePanel, product, { qtyInput, bulk: hasCompatibleBulkDiscount(product) }
    ));
    // One quantity and one pricing path for the inline controls and fixed mobile dock.
    for (const step of ["minus", "plus"]) {
      root.querySelector(`[data-dock-${step}]`).addEventListener("click", () => {
        root.querySelector(`[data-qty-${step}]`).click();
      });
    }
    const mobile = matchMedia("(max-width:760px)");
    const fold = (item, title) => {
      if (!item || !item.textContent.trim()) return;
      const details = document.createElement("details");
      details.className = "mobile-facts";
      const summary = document.createElement("summary");
      summary.textContent = title;
      details.append(summary);
      item.before(details);
      details.append(item);
      return details;
    };
    const syncFacts = () => {
      if (mobile.matches) {
        const [first, ...more] = decision?.querySelectorAll(":scope > dl") || [];
        const facts = fold(first, decision?.querySelector("h2")?.textContent);
        facts?.append(...more);
        // The shared quantity presets are visible and interactive on mobile.
      } else {
        for (const section of root.querySelectorAll(".mobile-facts")) section.replaceWith(...Array.from(section.children).slice(1));
      }
    };
    syncFacts();
    mobile.addEventListener("change", syncFacts);

    function addCurrentProductAndConfirm(button) {
      addToCart(product, qtyInput.value);
      if (!button) return;
      const original = button.innerHTML;
      button.textContent = "Pridané do košíka ✓";
      setTimeout(() => {
        button.innerHTML = original;
      }, 1200);
    }

    root.querySelector("[data-add-main]")?.addEventListener("click", (event) => {
      addCurrentProductAndConfirm(event.currentTarget);
    });

    root.querySelector("[data-mobile-sticky-add]")?.addEventListener("click", () => {
      // The drawer confirms the addition without changing the dock's label or width.
      addCurrentProductAndConfirm();
    });

    const stickyCart = root.querySelector("[data-mobile-sticky-cart]");
    // Keep the dock fixed through the hero, comparison shortcut and inline purchase
    // controls. Only actual alternatives have their own, different purchase targets.
    const comparison = document.querySelector("[data-alternatives-section]");
    if (stickyCart && comparison) {
      const add = stickyCart.querySelector("[data-mobile-sticky-add]");
      const back = stickyCart.querySelector(".return-to-product");
      const showComparison = (active) => {
        stickyCart.classList.toggle("is-visible", !active);
        add.hidden = active;
        back.hidden = !active;
      };
      if ("IntersectionObserver" in window) {
        observeAction(comparison, showComparison, { top: 58, bottom: 100, full: false });
      } else {
        const update = () => {
          const rect = comparison.getBoundingClientRect();
          showComparison(rect.bottom >= 58 && rect.top <= innerHeight - 100);
        };
        window.addEventListener("scroll", update, { passive: true });
        window.addEventListener("resize", update);
        update();
      }
    }

    root.querySelector("[data-buy-now]")?.addEventListener("click", () => {
      addToCart(product, qtyInput.value);
      window.location.href = "/pokladna";
    });

    if (window.location.hash === "#compatible-printers") {
      window.requestAnimationFrame(() => root.querySelector("#compatible-printers")?.scrollIntoView({ block: "start" }));
    }

    const ratingBar = root.querySelector(".tm-rate");
    if (ratingBar || printers.length) {
      const links = document.createElement("div");
      links.className = "tm-detail-quick-links";
      if (ratingBar) ratingBar.before(links);
      else root.querySelector(".product-info").append(links);
      if (printers.length && root.querySelector("[data-compat-modal]")) {
        const models = document.createElement("button");
        models.type = "button";
        models.className = "tm-quick-compatible";
        models.setAttribute("data-show-compatible", "");
        models.textContent = "Vhodné pre " + printers.length + (printers.length === 1 ? " tlačiareň" : printers.length < 5 ? " tlačiarne" : " tlačiarní") + " ›";
        links.append(models);
      }
      if (ratingBar) links.append(ratingBar);
    }
    if (ratingBar) {
      const hash = location.hash;
      let token = "";
      document.dispatchEvent(new CustomEvent("tm:review-token", {detail: value => { token = value; }}));
      const open = (stars, list) => import("./review-dialog.js")
        .then(m => m.openReviews(product, token, stars, list))
        .catch(() => { ratingBar.querySelector("[data-write-review-open]").textContent="Skúsiť hodnotenie znova"; });
      ratingBar.addEventListener("click", event => {
        const button = event.target.closest("button");
        if (button) open(Number(button.dataset.pick)||0, button.hasAttribute("data-read-reviews"));
      });
      if (token || hash === "#hodnotit" || hash === "#recenzie") {
        history.replaceState(history.state, "", location.pathname + location.search);
        open(0, hash === "#recenzie");
      }
    }

    const updateComparisons = bindComparisons(root, product, addToCart);
    const regional = root.querySelector("#tm-region")?.content.firstElementChild;
    if (regional) root.querySelector(".compat-preview,.fit-help")?.after(regional.cloneNode(true));
    const resetRegion = regional ? bindRegion(root) : undefined;
    const getModelNames = () => {
      const labels = product.compatible_printers?.length ? product.compatible_printers : product.printers;
      return getPrinters({ compatible_printers: labels });
    };
    const desktop = setupDesktopDetail(root, product, {
      getModelNames,
      printers, printerProductsUrl, productYield, productColor, productWarrantyValue, productWarrantyLabel, refreshDelivery,
      bulk: hasCompatibleBulkDiscount(product), qtyInput,
    });

    const upgradeGuide = decision?.querySelector(".upgrade");
    const allowedModels = upgradeGuide?.dataset.upgradeModels;
    const upgradeModels = allowedModels ? new Set(JSON.parse(allowedModels)) : null;
    bindPrinterCheck(root, getModelNames, product, chip, printerProductsUrl, (key, unconfirmed) => {
      resetRegion?.();
      updateComparisons(key, unconfirmed);
      upgradeGuide?.toggleAttribute("hidden", !!unconfirmed || !!(key && upgradeModels && !upgradeModels.has(key)));
      desktop.modelChanged(key, unconfirmed);
    });

    const modal = root.querySelector("[data-compat-modal]");
    if (modal) {
      let opener;
      const close = modal.querySelector("[data-close-compatible]");
      root.querySelectorAll("[data-show-compatible]").forEach(button => {
        button.addEventListener("click", () => {
          if (modal.open) return;
          opener = button;
          modal.showModal();
          document.body.classList.add("tm-modal-open");
          close.focus({ preventScroll: true });
        });
      });
      close.addEventListener("click", () => modal.close());
      modal.addEventListener("click", event => {
        if (event.target === modal) modal.close();
      });
      modal.addEventListener("close", () => {
        document.body.classList.remove("tm-modal-open");
        opener?.focus({ preventScroll: true });
      });
    }
  }

  function bindProductDescription() {
    const dialog = document.getElementById("pd-info-dialog");
    if (!dialog || typeof dialog.showModal !== "function") return;
    const panel = dialog.closest(".pd-info-intro");
    const details = panel.querySelector(".pd-info-reading");
    const button = panel.querySelector(".pd-info-pop");
    const slot = details.querySelector(".pd-info-slot");
    const copy = slot.querySelector(".pd-info-copy");
    const body = dialog.querySelector(".pd-info-dialog-body");

    button.hidden = false;
    button.addEventListener("click", () => {
      if (dialog.open) return;
      if (details.open) slot.style.minHeight = slot.getBoundingClientRect().height + "px";
      body.append(copy);
      dialog.showModal();
      body.scrollTop = 0;
    });
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    });
    dialog.addEventListener("close", () => {
      if (dialog.open) return;
      slot.append(copy);
      slot.style.minHeight = "";
      button.focus({ preventScroll: true });
    });
  }

  async function loadProduct() {
    const page = document.querySelector("[data-product-slug]");
    const slug = page?.dataset.productSlug || "";
    const root = document.querySelector("[data-product-root]");
    let embeddedProduct = null;
    const embeddedNode = document.getElementById("tm-product-initial-data");
    if (embeddedNode?.textContent) {
      try {
        embeddedProduct = JSON.parse(embeddedNode.textContent);
      } catch {
        embeddedProduct = null;
      }
    }
    const cachedProduct = embeddedProduct || readCachedProduct(slug);

    if (cachedProduct) {
      render(cachedProduct);
      // Persist the fallback after the purchase controls have rendered.
      const persist = () => writeCachedProduct(slug, cachedProduct);
      if ("requestIdleCallback" in window) window.requestIdleCallback(persist, {timeout: 1000});
      else setTimeout(persist, 0);
      return;
    }

    try {
      const response = await fetch(`/api/product?slug=${encodeURIComponent(slug)}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const data = await response.json();

      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Produkt sa nepodarilo načítať.");
      }

      root.dataset.backorderDispatchDate = catalogOfferAvailability(data.product) === "backorder" ? estimatedBackorderDispatchDate(data.cache_generated_at) : "";
      writeCachedProduct(slug, data.product);
      render(data.product);
    } catch (error) {
      if (cachedProduct) return;

      root.className = "product-detail-error";
      root.setAttribute("aria-busy", "false");
      root.innerHTML = `
        <h1>Produkt sa nepodarilo načítať</h1>
        <p>${esc(error.message || "Skúste to prosím znova.")}</p>
        <a href="/produkty">Späť na produkty</a>
      `;
    }
  }

  // This deferred module runs after parsing. The product does not depend on other widgets.
  loadProduct();
  document.addEventListener("DOMContentLoaded", () => {
    const catalog = document.querySelector('.product-seo-relations');
    if (catalog) {
      // The server-rendered links stay available without JS and on wide screens.
      catalog.querySelectorAll('.catalog-toggle').forEach(button => {
        button.addEventListener('click', () => {
          const opening = button.getAttribute('aria-expanded') !== 'true';
          button.setAttribute('aria-expanded', String(opening));
          if (opening && (button.getBoundingClientRect().bottom > window.innerHeight - 280)) button.scrollIntoView({ block: 'start', behavior: 'instant' });
        });
      });
      const search = catalog.querySelector('.catalog-model-filter input');
      if (search) {
        const normalize = value => value.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
        const links = Array.from(search.closest('.catalog-links').querySelectorAll('a'),
          link => ({ link, name: normalize(link.textContent) }));
        const status = catalog.querySelector('[role="status"]');
        search.addEventListener('input', () => {
          const term = normalize(search.value);
          let found = 0;
          for (const { link, name } of links) {
            const match = name.includes(term);
            link.classList.toggle('is-filtered', !match);
            if (match) found++;
          }
          status.textContent = !term ? '' : found ? `Počet výsledkov: ${found}` : 'Model sa v zozname nenašiel. Skúste kratší kód.';
        });
      }
      catalog.classList.add('is-ready');
    }
    bindProductDescription();
    updateCartBadge();
    refreshDispatchMessages(document);
    window.setInterval(() => refreshDispatchMessages(document), 60000);
    window.setTimeout(() => refreshDispatchMessages(document), 250);
  });
})();
