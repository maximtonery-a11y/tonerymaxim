import { MAXIM_GUARANTEE_V1, MAXIM_WARRANTY_LABEL } from "../lib/maxim-guarantee-copy.ts";
import { isPack } from "../lib/purchase-units.ts";
import { parsePicks, groups, facetLabel } from "../lib/catalog-choice.ts";
import { setupPanel } from "./catalog-panel.js";
import { okiModelIdentity } from "../lib/oki-printer-model.ts";
import { saveShoppingCart } from './submitted-order.js';
import { chipVariant, displayChip } from "../lib/product-chip.ts";
import { drumNotice, storefrontImage, illustration, productCountLabel, printerCountLabel, knownSpec, compactYield, productRating } from "../lib/product-presentation.ts";
import { catalogDelivery, netCatalogPrice, pageCostFacts } from "../lib/catalog-row-facts.ts";
import { catalogQuantityHtml, desktopCatalogQuantityHtml, catalogSelectedQuantity } from "./catalog-quantity.js";
import { desktopCatalogFactsHtml, desktopCatalogueNameHtml } from "./catalog-desktop-facts.js";
import { isAvailableNow, storefrontStockClass, storefrontStockText } from "../lib/product-availability.ts";

(() => {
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


  function ensureCatalogImageFitStyles() {
    if (document.getElementById("tm-catalog-image-fit-styles")) return;
    const style = document.createElement("style");
    style.id = "tm-catalog-image-fit-styles";
    style.textContent = `
      .tm-row-photo {
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
      }
      .tm-row-photo img {
        width: 100%;
        height: 100%;
        max-width: 160px;
        max-height: 124px;
        object-fit: contain;
        object-position: center;
        display: block;
        margin: auto;
      }
      @media (max-width: 760px) {
        .tm-row-photo img {
          max-width: 120px;
          max-height: 104px;
        }
      }
    `;
    document.head.appendChild(style);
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

  function desktopProductImageSrc(value, product) {
    const src = storefrontImage(productImageSrc(value, product), product.product_type_key, product.name);
    if (src.includes("/231-1.jpg")) return "/images/products/brother-lc-123xlm-clean.webp";
    if (src.includes("/232-1.jpg")) return "/images/products/brother-lc-123xly-clean.webp";
    return src;
  }

  function lowestPriceHtml(product) {
    if (product?.lowest_price_30d_valid !== true || !(Number(product?.lowest_price_30d) > 0)) return "";
    return `<small class="tm-lowest-price">Najnižšia cena za posledných 30 dní: <b>${money(product.lowest_price_30d)}</b></small>`;
  }

  function numericPageYield(product) {
    for (const candidate of [product?.yield_pages, product?.page_yield]) {
      const raw = String(candidate ?? "").trim();
      if (!raw || /\b(ml|cl|dl|l|liter|litre|g|kg)\b/i.test(raw)) continue;
      if (!/^\d[\d\s.,]*$/.test(raw) && !/\b(stran|strán|pages?)\b/i.test(raw)) continue;
      const packText = `${product?.name || ""} ${product?.color || product?.farba || ""} ${raw}`;
      if (/CMYK|CMY|C\/M\/Y|multipack|troj[ -]?pack|VAL(?:BP)?|RBWBP|\+/i.test(packText)) continue;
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
      const parsed = match ? Number(match[1].replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", ".")) : 0;
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return 0;
  }

  function costPerPageHtml(product) {
    const pages = numericPageYield(product);
    const price = Number(product?.price || 0);
    const facts=pageCostFacts(price,pages);
    return facts ? `<small class="tm-cost-per-page">${esc(facts.unit)}<span class="tm-page-cents">${esc(facts.cents)}</span></small>` : "";
  }

  const CART_KEY = "tm_cart_v1";

  const CATALOG_CACHE_VERSION = "tm_catalog_v11_gold";
  const CATALOG_CACHE_TTL = 10 * 60 * 1000;

  let currentPage = 1;
  let totalPages = 1;
  let currentSearch = "";
  function syncHeaderQuery(query) {
    const input = document.querySelector(".header-search input[name=s]");
    if (input) input.value = query;
  }
  let currentPrinter = "";
  let picks = {};
  let sort = "";
  let revision = 0;
  let modalInstalled = false;

  function catalogCacheKey() {
    return JSON.stringify([CATALOG_CACHE_VERSION,currentPage,currentSearch,currentPrinter,picks,sort]);
  }

  function readCatalogCache() {
    try {
      const cached = JSON.parse(sessionStorage.getItem(catalogCacheKey()) || "null");
      if (!cached || !cached.time || !cached.data) return null;
      if (Date.now() - cached.time > CATALOG_CACHE_TTL) return null;
      return cached.data;
    } catch {
      return null;
    }
  }

  function writeCatalogCache(data) {
    try {
      sessionStorage.setItem(catalogCacheKey(), JSON.stringify({
        time: Date.now(),
        data,
      }));
    } catch {
      // sessionStorage môže byť vypnutý, výpis funguje aj bez cache
    }
  }

  function productDetailCacheKey(product) {
    const slug = String(product?.slug || product?.detail_url || "").split("/").filter(Boolean).pop() || String(product?.id || "");
    return slug ? `tm_product_detail_v1:${slug}` : "";
  }

  function writeProductDetailCache(product) {
    try {
      const key = productDetailCacheKey(product);
      if (!key) return;
      sessionStorage.setItem(key, JSON.stringify({
        time: Date.now(),
        product,
      }));
    } catch {
      // Detail produktu sa načíta aj bez rýchlej cache.
    }
  }

  function setChoices(params) {
    for (const key of Object.keys(groups)) {
      if (picks[key]?.length) params.set(key,picks[key].join("|"));
      else params.delete(key);
    }
    if (sort) params.set("sort",sort); else params.delete("sort");
    if (sort || Object.keys(picks).length) params.set("refine","1"); else params.delete("refine");
  }

  function setUrlState() {
    const url = new URL(window.location.href);
    const setOrDelete = (key, value) => {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    };

    setOrDelete("s", currentSearch);
    setOrDelete("printer", currentPrinter);
    setChoices(url.searchParams);
    if (currentPage > 1) url.searchParams.set("page", String(currentPage));
    else url.searchParams.delete("page");
    url.searchParams.delete("search");
    url.searchParams.delete("q");
    url.searchParams.delete("q");
    window.history.replaceState({}, "", url.toString());
  }

  function updateFilterButtons() {
    document.querySelectorAll("[data-filter]").forEach(button=>{
      const {filter,filterValue} = button.dataset;
      const active = filterValue ? !!picks[filter]?.includes(filterValue) : !picks[filter]?.length;
      button.classList.toggle("is-active",active);
      button.setAttribute("aria-pressed",String(active));
    });
    const activeBadge = document.querySelector("[data-filter-active]");
    if (activeBadge) {
      const n = Object.values(picks).reduce((sum, values) => sum + values.length, 0);
      activeBadge.hidden = !n;
      activeBadge.textContent = n ? String(n) : "";
    }
    const target = document.querySelector("[data-active-filters]");
    target.replaceChildren();
    function chip(text,remove,choice=false) {
      const button = document.createElement("button");
      button.type="button";
      button.className="catalog-filter-chip"+(choice?" tm-choice-chip":"");
      button.textContent=text+" ×";
      button.setAttribute("aria-label","Zrušiť filter "+text);
      button.onclick=()=>{remove(); currentPage=1; loadProducts()};
      target.append(button);
    }
    for (const [key,values] of Object.entries(picks)) {
      for (const value of values) chip(groups[key]+" · "+facetLabel(value),()=>{
        picks[key]=values.filter(v=>v!==value);
        if (!picks[key].length) delete picks[key];
      },true);
    }
    if (target.childElementCount>1) chip("Vymazať filtre",()=>{ picks={} },true);
    if (currentPrinter) chip(currentPrinter,()=>{currentPrinter=""});
    if (currentSearch) {
      chip(currentSearch,()=>{
        currentSearch="";
        document.querySelector("[data-catalog-search]").value="";
        syncHeaderQuery("");
        document.querySelector("[data-catalog-bottom-search-input]").value="";
      });
      target.lastElementChild.classList.add("query-copy");
    }
  }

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

  function money(value) {
    return new Intl.NumberFormat("sk-SK", {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(value || 0));
  }

  function esc(value) {
    return String(value ?? "").replace(/[&<>"]/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
    }[char]));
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
    if (direct.startsWith("/")) return direct;
    if (direct.startsWith("/produkt/")) return `${direct}`;
    if (direct.startsWith("produkt/")) return `/${direct}`;
    if (direct && direct !== "#") return direct;
    const slug = String(product?.slug || product?.id || "").trim();
    if (slug) return `/produkt/${encodeURIComponent(slug)}`;
    return "/produkty";
  }

  function addToCart(product, quantity = 1) {
    if (window.ToneryMaximCart && typeof window.ToneryMaximCart.addToCart === "function") {
      const cartProduct = { ...product, qty: quantity };
      if (window.ToneryMaximCart.addToCart(cartProduct)?.added && typeof window.ToneryMaximCart.showAddCartDrawer === "function") window.ToneryMaximCart.showAddCartDrawer(cartProduct);
      return;
    }

    const cart = readCart();
    const id = String(product.id || product.sku || product.name);
    const existing = cart.find((item) => String(item.id) === id);

    if (existing) {
      existing.qty = Math.min(99, Number(existing.qty || 1) + quantity);
      existing.url = existing.url && existing.url !== "#" ? existing.url : cartProductUrl(product);
      existing.slug = existing.slug || product.slug || "";
      existing.color = existing.color || product.color || "";
      existing.capacity = existing.capacity || cartProductCapacity(product);
      existing.yield = existing.yield || product.yield || "";
      existing.page_yield = existing.page_yield || product.page_yield || "";
      existing.warranty = product.warranty || existing.warranty || "24 mesiacov";
      existing.maxim_guarantee_version = product.maxim_guarantee_version || "";
      existing.stock_status = product.stock_status || existing.stock_status || "";
      existing.stock_quantity = product.stock_quantity ?? existing.stock_quantity ?? null;
      existing.stock_text = existing.stock_text || (typeof stockText === "function" ? stockText(product) : "");
    } else {
      cart.push({
        id,
        sku: product.sku || "",
        name: product.name,
        price: Number(product.price || 0),
        image: product.image || "",
        url: cartProductUrl(product),
        slug: product.slug || "",
        qty: quantity,
        product_type_key: product.product_type_key || "",
        product_type_label: product.product_type_label || product.product_type_detail_label || "",
        color: product.color || "",
        capacity: cartProductCapacity(product),
        yield: product.yield || "",
        page_yield: product.page_yield || "",
        warranty: product.warranty || "24 mesiacov",
        maxim_guarantee_version: product.maxim_guarantee_version || "",
        stock_status: product.stock_status || "",
        stock_quantity: product.stock_quantity ?? null,
        stock_text: stockText(product),
      });
    }

    saveCart(cart);
  }

  function stockText(product) {
    return storefrontStockText(product);
  }

  function stockClass(product) {
    return storefrontStockClass(product);
  }

  function mobileGroupInfo(key) {
    if (key === "compatible") return { title: "Kompatibilné", key };
    if (key === "original") return { title: "Originálne", key };
    if (key === "renovated") return { title: "Renovované", key };
    return { title: "Ostatné produkty", key: "product" };
  }

  function dispatchInfo(product) {
    return catalogDelivery(isAvailableNow(product));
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
        item.forEach((x) => values.push(typeof x === "string" ? x : x.name || x.title || x.model));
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

  function productParams(product) {
    const params = [];
    const color = product.color || "Neuvedené";

    if (knownSpec(color)) params.push(`<span class="tm-meta-color"><i style="--swatch:${colorHex(color)}"></i>${esc(color)}</span>`);

    if (knownSpec(product.yield || product.page_yield || product.capacity || product.kapacita)) params.push(`
      <span class="tm-yield">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l4 4v14H7z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>${esc(compactYield(product.yield || product.page_yield || product.capacity || product.kapacita || "Neuvedené"))}</span>
    `);

    if (product.maxim_guarantee_version === MAXIM_GUARANTEE_V1.version) {
      params.push(`<a class="tm-list-maxim-guarantee" href="${MAXIM_GUARANTEE_V1.path}" aria-label="${esc(MAXIM_WARRANTY_LABEL + " – podmienky")}">✓ ${esc(MAXIM_WARRANTY_LABEL)}</a>`);
    } else {
      params.push(`
        <span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 20 6v6c0 5-3.4 8.4-8 9-4.6-.6-8-4-8-9V6z"/><path d="m8.5 12 2.2 2.2 4.8-5"/></svg>
          ${esc(product.warranty || "24 mesiacov")}
        </span>
      `);
    }

    return params.join("");
  }

  function colorHex(color) {
    const c = String(color || "").toLowerCase();
    if (c.includes("žlt") || c.includes("zlt") || c.includes("yellow")) return "#facc15";
    if (c.includes("azú") || c.includes("azur") || c.includes("cyan")) return "#06b6d4";
    if (c.includes("purp") || c.includes("magenta")) return "#d946ef";
    if (c.includes("čier") || c.includes("cier") || c.includes("black")) return "#111827";
    if (c.includes("cmyk") || c.includes("multi")) return "linear-gradient(90deg,#06b6d4,#d946ef,#facc15,#111827)";
    return "#94a3b8";
  }

  function typeData(product) {
    const key = product.product_type_key || "product";

    if (key === "original") {
      return {
        key,
        label: "ORIGINÁL",
        note: "🏅 Originálna kvalita výrobcu",
        iconImage: "/design-icons/icon-original.png",
      };
    }

    if (key === "compatible") {
      return {
        key,
        label: "KOMPATIBILNÝ",
        note: "Alternatíva k originálu",
        iconImage: "/design-icons/icon-compatible.png",
      };
    }

    if (key === "renovated") {
      return {
        key,
        label: "RENOVOVANÝ",
        note: "🏢 Ekologická voľba pre kancelárie",
        iconImage: "/design-icons/icon-renovated.png",
      };
    }

    return {
      key,
      label: product.product_type_label || "PRODUKT",
      note: product.product_type_note || "Spotrebný materiál",
      iconImage: "",
    };
  }

  function printerProductsUrl(printer) {
    const clean = String(printer || "").replace(/\s+/g, " ").trim();
    const normalized = clean.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
    const brands = [
      ["konica minolta", "konica-minolta"], ["hewlett packard", "hp"], ["brother", "brother"],
      ["samsung", "samsung"], ["lexmark", "lexmark"], ["panasonic", "panasonic"], ["toshiba", "toshiba"],
      ["philips", "philips"], ["pantum", "pantum"], ["kyocera", "kyocera"], ["xerox", "xerox"],
      ["canon", "canon"], ["epson", "epson"], ["ricoh", "ricoh"], ["sharp", "sharp"],
      ["utax", "utax"], ["dell", "dell"], ["oki", "oki"], ["ibm", "ibm"], ["hp", "hp"],
    ];
    const brand = brands.find(([name]) => normalized === name || normalized.startsWith(`${name} `));
    if (brand && /\d/.test(clean)) {
      const slug = okiModelIdentity(clean).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      return `/tlaciarne/${brand[1]}/${slug}`;
    }
    const url = new URL("/produkty", window.location.origin);
    url.searchParams.set("printer", clean);
    return `${url.pathname}?${url.searchParams.toString()}`;
  }

  function compatibilityPreview(product) {
    const printers = getPrinters(product);
    if (!printers.length) return "Overíme vhodnosť podľa modelu.";
    return printers.slice(0, 4).join(", ");
  }

  function ensureModal() {
    if (modalInstalled) return;
    modalInstalled = true;

    const modal = document.createElement("dialog");
    modal.className = "tm-printer-modal";
    modal.innerHTML = `
      <div class="tm-printer-modal-card">
        <button class="tm-modal-close" type="button" aria-label="Zavrieť">×</button>
        <h2>Všetky kompatibilné modely tlačiarní</h2>
        <p data-modal-subtitle>Táto skupina produktov je vhodná pre tieto modely.</p>
        <div class="tm-modal-printer-grid" data-modal-printers></div>
      </div>
    `;
    document.body.appendChild(modal);

    modal.querySelector(".tm-modal-close").addEventListener("click", () => modal.close());
    modal.addEventListener("click", (event) => {
      if (event.target === modal) modal.close();
    });
  }

  function openPrinterModal(product) {
    ensureModal();
    const modal = document.querySelector(".tm-printer-modal");
    const grid = modal.querySelector("[data-modal-printers]");
    const printers = getPrinters(product);

    grid.innerHTML = printers.length
      ? printers.map((printer) => `<a href="${printerProductsUrl(printer)}">${esc(printer)}</a>`).join("")
      : `<span>Overíme vhodnosť podľa modelu.</span>`;

    if (modal instanceof HTMLDialogElement) modal.showModal();
  }

  function ensureAvailabilityModal() {
    let modal = document.querySelector(".tm-availability-modal");
    if (modal) return modal;

    modal = document.createElement("dialog");
    modal.className = "tm-availability-modal";
    modal.innerHTML = `
      <form class="tm-availability-card" method="dialog" data-availability-form>
        <button class="tm-modal-close" type="button" data-availability-close aria-label="Zavrieť">×</button>
        <p class="tm-availability-eyebrow">Overenie dostupnosti</p>
        <h2>Opýtať sa na produkt</h2>
        <label>
          Produkt
          <input type="text" name="product" data-availability-product readonly>
        </label>
        <label>
          Otázka
          <textarea name="message" rows="4" data-availability-message>Poprosím o overenie dostupnosti daného produktu.</textarea>
        </label>
        <div class="tm-availability-grid">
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
        <button class="tm-availability-submit" type="submit">Odoslať otázku</button>
        <p class="tm-availability-note">Formulár otvorí pripravený e-mail pre zákaznícku podporu.</p>
      </form>
    `;
    document.body.appendChild(modal);

    modal.querySelector("[data-availability-close]").addEventListener("click", () => modal.close());
    modal.addEventListener("click", (event) => {
      if (event.target === modal) modal.close();
    });
    modal.querySelector("[data-availability-form]").addEventListener("submit", (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      const product = String(data.get("product") || "");
      const message = String(data.get("message") || "");
      const name = String(data.get("name") || "");
      const email = String(data.get("email") || "");
      const phone = String(data.get("phone") || "");
      const body = [
        message,
        "",
        `Produkt: ${product}`,
        `Meno: ${name}`,
        `E-mail: ${email}`,
        phone ? `Mobil: ${phone}` : "Mobil: neuvedený",
      ].join("\n");
      window.location.href = `mailto:info@tonerymaxim.sk?subject=${encodeURIComponent(`Overenie dostupnosti: ${product}`)}&body=${encodeURIComponent(body)}`;
      modal.close();
    });

    return modal;
  }

  function openAvailabilityModal(product) {
    const modal = ensureAvailabilityModal();
    modal.querySelector("[data-availability-product]").value = product?.name || "";
    modal.querySelector("[data-availability-message]").value = "Poprosím o overenie dostupnosti daného produktu.";
    if (modal instanceof HTMLDialogElement) modal.showModal();
  }


  function renderProducts(products, specialVariants = []) {
    ensureCatalogImageFitStyles();
    const list = document.querySelector("[data-catalog-grid]");
    const status = document.querySelector("[data-catalog-status]");

    if (!list) return;

    list.innerHTML = "";

    if (!products.length) {
      status.textContent = "Nenašli sa žiadne produkty.";
      const searched = String(currentSearch || currentPrinter || "").trim();
      list.innerHTML = `
        <section class="tm-no-results" data-no-results>
          <div class="tm-no-results-copy">
            <p class="tm-no-results-eyebrow">Pomôžeme vám nájsť správnu náplň</p>
            <h2>Nenašli ste správny toner alebo náplň?</h2>
            <p>Je možné, že produkt máme pod iným označením alebo ho vieme zabezpečiť. Pošlite nám označenie náplne alebo presný model tlačiarne.</p>
            <div class="tm-no-results-contact">
              <a class="tm-support-ai" href="/poradna" data-ask-tomas>Poradiť sa s AI Tomášom</a>
              <a href="mailto:info@tonerymaxim.sk">info@tonerymaxim.sk</a>
              <a href="tel:+421917859206">+421 917 859 206 <small class="tm-support-phone-hours">Pracovné dni 9:00–15:00</small></a>
            </div>
            <div class="tm-no-results-alternative" data-no-results-alternative hidden></div>
          </div>
          <form class="tm-no-results-form" data-no-results-form>
            <label>Model tlačiarne alebo označenie náplne<input name="query" value="${esc(searched)}" required></label>
            <div class="tm-no-results-grid">
              <label>Meno<input name="name" required autocomplete="name"></label>
              <label>E-mail<input name="email" type="email" required autocomplete="email"></label>
            </div>
            <label>Telefón <span>voliteľné</span><input name="phone" type="tel" autocomplete="tel"></label>
            <label>Poznámka <span>voliteľné</span><textarea name="note" rows="3"></textarea></label>
            <label class="tm-no-results-privacy"><input name="privacy" type="checkbox" value="yes" required> Súhlasím so spracovaním údajov na vybavenie tejto požiadavky.</label>
            <button type="submit">Pomôžte mi nájsť správnu náplň</button>
            <p class="tm-no-results-message" data-no-results-message aria-live="polite"></p>
          </form>
        </section>`;
      const alternative = list.querySelector("[data-no-results-alternative]");
      const photoFallback = document.getElementById("tm-photo-fallback");
      if (searched && !specialVariants.length && photoFallback) alternative.before(photoFallback.content.cloneNode(true));
      if (searched && alternative) {
        fetch(`/api/smart-search?q=${encodeURIComponent(searched)}`, { headers: { Accept: "application/json" } })
          .then((response) => response.ok ? response.json() : null)
          .then((data) => {
            if (!data?.didYouMean) return;
            alternative.innerHTML = `<strong>Možno ste mysleli:</strong> <a href="${esc(data.didYouMean.url)}">${esc(data.didYouMean.label)}</a>`;
            alternative.hidden = false;
          })
          .catch(() => {});
      }
      const form = list.querySelector("[data-no-results-form]");
      form?.addEventListener("submit", async (event) => {
        event.preventDefault();
        const message = form.querySelector("[data-no-results-message]");
        const button = form.querySelector('button[type="submit"]');
        const data = new FormData(form);
        const query = String(data.get("query") || "").trim();
        const note = String(data.get("note") || "").trim();
        const payload = new FormData();
        payload.set("name", String(data.get("name") || ""));
        payload.set("email", String(data.get("email") || ""));
        payload.set("phone", String(data.get("phone") || ""));
        payload.set("type", "Pomoc s výberom náplne");
        payload.set("message", `Hľadané označenie/model: ${query}${note ? `\n\nPoznámka: ${note}` : ""}`);
        payload.set("privacy", String(data.get("privacy") || ""));
        if (button) button.disabled = true;
        if (message) message.textContent = "Odosielam požiadavku...";
        try {
          const response = await fetch("/api/contact", { method: "POST", body: payload });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.message || "Odoslanie sa nepodarilo.");
          if (message) message.textContent = "Ďakujeme. Ozveme sa vám a pomôžeme nájsť správnu náplň.";
          form.reset();
          const queryInput = form.querySelector('[name="query"]');
          if (queryInput) queryInput.value = searched;
        } catch (error) {
          if (message) message.textContent = error?.message || "Odoslanie sa nepodarilo. Skúste to znova alebo nám napíšte na info@tonerymaxim.sk.";
        } finally {
          if (button) button.disabled = false;
        }
      });
      return;
    }

    // Server zoradí celý výpis pred stránkovaním aj pri zmene filtrov.
    status.textContent = "";

    let previousMobileGroup = "";
    let previousSubgroup = "";

    products.forEach((product, index) => {
      if (!Number.isFinite(Number(product.price)) || Number(product.price) < 0.01) return;
      const type = typeData(product);
      const chip = displayChip(product);
      const mobileGroupKey = type.key || "product";

      if (!sort && mobileGroupKey !== previousMobileGroup) {
        previousMobileGroup = mobileGroupKey;
        const group = mobileGroupInfo(mobileGroupKey);
        const heading = document.createElement("h2");
        heading.className = `tm-mobile-product-group tm-mobile-product-group--${group.key}`;
        heading.textContent = group.title;
        list.appendChild(heading);
      }

      const variant = product.catalog_variant;
      if (!sort && variant?.groupKey && previousSubgroup !== variant.groupKey) {
        const heading = document.createElement("h3");
        heading.className = `tm-variant-c-subgroup tm-mobile-product-group--${mobileGroupKey}`;
        heading.innerHTML = `<span>${esc(variant.groupTitle)}</span><small>${esc(variant.count)} ${variant.count === 1 ? "variant" : variant.count < 5 ? "varianty" : "variantov"}</small>`;
        list.appendChild(heading);
      }
      previousSubgroup = variant?.groupKey || "";
      const printers = getPrinters(product);
      const rating = productRating(product);
      const dispatch = dispatchInfo(product);
      const net=netCatalogPrice(product.price);
      const photo = product.row_thumbnail || storefrontImage(productImageSrc(product.image, product), product.product_type_key, product.name);
      const row = document.createElement("article");
      const tip = product.purchase_hint;
      const notice = drumNotice(product);
      row.className = `tm-product-row tm-product-row--${type.key} tm-variant-c-layout tm-compact-mobile-card${!sort && ["compatible","original","renovated"].includes(type.key) ? " tm-grouped-type" : ""}${variant?.badge ? " tm-variant-c-recommended" : ""}`;

      row.innerHTML = `
        <div class="tm-row-accent" aria-hidden="true"></div>

        <div class="tm-row-identity">
        <div class="tm-row-type">
          <div class="tm-row-symbol" aria-hidden="true">
            ${type.iconImage ? `<img src="${esc(type.iconImage)}" alt="" loading="lazy" decoding="async" fetchpriority="low">` : `<span>•</span>`}
          </div>
          <div class="tm-row-type-copy">
            <span class="tm-type-badge">${esc(type.label)}</span>
            ${chip ? `<span class="tm-chip-variant tm-chip-variant--${esc(chip.key)}" title="${esc(chip.note)}">${esc(chip.label)}</span>` : ""}
            ${variant?.badge ? `<span class="tm-variant-c-badge">★ ODPORÚČAME · ${esc(variant.badge)}</span>` : ""}
            <p>${type.note}</p>
          </div>
        </div>

        <a href="${esc(cartProductUrl(product))}" class="tm-row-photo" aria-label="Otvoriť produkt">
          <picture>
            <source media="(min-width: 761px)" srcset="${esc(product.row_thumbnail || desktopProductImageSrc(product.image, product))}">
            <img src="${esc(photo)}" ${photo !== product.image ? `data-preview-original="${esc(product.image)}"` : ""} alt="${esc(product.name)}" ${index === 0 ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"'} decoding="async" class="tm-product-fit-image">
          </picture>
          ${illustration(photo) ? '<small class="tm-illustration">Ilustračné</small>' : ""}
        </a>

        <div class="tm-row-main">
          <h2 aria-label="${esc(product.name)}"><a href="${esc(cartProductUrl(product))}">${desktopCatalogueNameHtml(product.name)}</a>
            ${notice ? `<small class="part-note">${esc(notice)}</small>` : ""}
            ${tip ? `<a class="offer-link" ${tip.stockAlternative ? "data-alternative" : ""} href="/produkt/${esc(encodeURIComponent(tip.slug))}"><b>${esc(tip.title)} →</b> ${esc(tip.text)}</a>` : ""}
          </h2>
          ${variant?.badge ? `<div class="tm-variant-c-reason" ${variant.title === "Dostupná skladová varianta" && !variant.verifyModel ? "data-pc-stock-reason" : ""}><b>${esc(variant.title)}</b><span>${esc(variant.text)}</span>${variant.verifyModel ? '<span class="tm-variant-c-check"> Overte svoj model a údaj o čipe.</span>' : ""}</div>` : ""}
          ${rating ? `<a class="item-stars" href="${esc(cartProductUrl(product))}#recenzie">★ ${esc(rating.label)}</a>` : ""}
          <p class="tm-row-printers">${esc(compatibilityPreview(product))}</p>
          <div class="tm-row-info-line">
            <div class="tm-row-meta">${productParams(product)}</div>
            <div class="tm-row-compat">
              ${printers.length ? `<button type="button" data-open-printers>${printerCountLabel(printers.length)}</button>` : '<a class="tm-fit-help" href="/poradna" data-ask-tomas>Poradí AI Tomáš</a>'}
            </div>
          </div>
        </div>
        </div>
        ${desktopCatalogFactsHtml(product, colorHex(product.color))}
        <div class="tm-row-delivery">
          <span class="tm-stock-dot ${stockClass(product)}">${esc(stockText(product))}</span>
              <span class="tm-dispatch">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z"/><path d="M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/></svg>
                <span class="tm-dispatch-copy" ${isAvailableNow(product) ? "data-instock-dispatch" : ""}>
                  <strong>${esc(dispatch.title)}</strong>
                  ${dispatch.detail ? `<small>${esc(dispatch.detail)}</small>` : ""}
                </span>
              </span>
              <span class="tm-catalog-eta"><small>Predpoklad doručenia</small><b>${esc(dispatch.estimate)}</b></span>
        </div>
        <div class="tm-row-buy">
          <strong><span data-pc-unit>${money(product.price)}</span>${Number(product.price)>=29 ? '<small class="row-free">Doprava zdarma</small>' : ""}</strong>
          <small>s DPH<span class="tm-pc-per-unit"> / ${isPack(product) ? "sada" : "ks"}</span>${net!==null ? `<span class="tm-net-price">${money(net)} bez DPH</span>` : ""}</small>
          ${variant?.unitPrice ? `<small class="tm-cost-per-page">${esc(variant.unitPrice)}</small>` : costPerPageHtml(product)}
          ${lowestPriceHtml(product)}
          <button type="button" ${!String(product.sku || "").trim() || !(Number(product.price) > 0) ? "disabled" : ""} aria-label="Pridať do košíka ${esc(product.name)}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h16l-2 8H7zM5 6 4 3H2M8 20a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM18 20a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z"/></svg>Do košíka
          </button>
          <span class="tm-pc-total" data-pc-total hidden></span>
          ${Number(product.price)>=29 ? '<span class="tm-pc-free">Doprava zdarma</span>' : ""}
          ${desktopCatalogQuantityHtml(product)}
        </div>
        ${catalogQuantityHtml(product)}
      `;

      row.querySelector("[data-open-printers]")?.addEventListener("click", () => openPrinterModal(product));

      row.querySelectorAll("a[href]").forEach((link) => {
        link.addEventListener("mouseenter", () => writeProductDetailCache(product), { once: true });
        link.addEventListener("mousedown", () => writeProductDetailCache(product));
        link.addEventListener("click", () => writeProductDetailCache(product));
      });

      row.querySelector(".tm-row-buy button").addEventListener("click", () => {
        const btn = row.querySelector(".tm-row-buy button");

        addToCart(product, catalogSelectedQuantity(btn));
        btn.classList.add("added");
        btn.textContent = "Pridané ✓";
        setTimeout(() => {
          btn.classList.remove("added");
          btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h16l-2 8H7zM5 6 4 3H2M8 20a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM18 20a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z"/></svg>Do košíka`;
        }, 900);
      });

      list.appendChild(row);
    });

    const groups = [
      { key: "no-chip", label: "Bez čipu", note: "Cenovo výhodnejší variant pre zákazníkov, ktorí vedia použiť pôvodný čip." },
      { key: "oem-chip", label: "S OEM čipom", note: "Renovovaný variant s originálnym OEM čipom." },
      { key: "hatona", label: "Hatona", note: "Alternatívny renovovaný variant Hatona." },
    ].map((group) => ({ ...group, products: specialVariants.filter((product) => chipVariant(product)?.key === group.key) })).filter((group) => group.products.length);

    if (groups.length) {
      const box = document.createElement("section");
      box.className = "tm-special-variants-box";
      box.setAttribute("aria-label", "Ďalšie dostupné varianty");
      box.innerHTML = `<div class="tm-special-variants-head"><strong>Ďalšie dostupné varianty</strong></div><div class="tm-special-variants-list">${groups.map((group) => `<div class="tm-special-variants-group tm-special-variants-group--${esc(group.key)}"><div><strong>${esc(group.label)}</strong><small>${esc(group.note)}</small></div><div class="tm-special-variants-links">${group.products.slice(0,8).map((product) => `<a href="${esc(cartProductUrl(product))}">${esc(product.name)}<b>${money(product.price)}</b></a>`).join("")}</div></div>`).join("")}</div>`;
      list.appendChild(box);
    }
  }

  function updatePagination() {
    document.querySelector("[data-page-info]").textContent = `Strana ${currentPage} / ${totalPages}`;
    const pageUrl = (page) => {
      const url = new URL(window.location.href);
      if (page > 1) url.searchParams.set("page", String(page));
      else url.searchParams.delete("page");
      return `${url.pathname}${url.search}`;
    };
    const prev = document.querySelector("[data-prev-page]");
    const next = document.querySelector("[data-next-page]");
    prev.href = pageUrl(Math.max(1, currentPage - 1));
    next.href = pageUrl(Math.min(totalPages, currentPage + 1));
    prev.classList.toggle("is-disabled", currentPage <= 1);
    next.classList.toggle("is-disabled", currentPage >= totalPages);
    prev.setAttribute("aria-disabled", String(currentPage <= 1));
    next.setAttribute("aria-disabled", String(currentPage >= totalPages));
  }

  function showCount(data) {
    const n = Number(data.total);
    document.querySelectorAll("[data-type-count]").forEach(node=>{
      const count=data.type_counts?.[node.dataset.typeCount];
      node.hidden=!Number.isSafeInteger(count);
      node.textContent=node.hidden?"":count.toLocaleString("sk-SK");
    });
    document.querySelector(".mobile-count").textContent = productCountLabel(n);
    const phoneCount = document.querySelector("[data-filter-count-label]");
    if(phoneCount) phoneCount.textContent=productCountLabel(n);
    document.querySelector(".catalog-hero h1").textContent=currentSearch ? 'Výsledky pre „'+currentSearch+'“' : 'Vyberte správnu náplň';
    document.querySelector(".catalog-hero .lead").textContent="Počet produktov "+Number(data.total).toLocaleString("sk-SK");
  }

  function applyCatalogData(data) {
    showCount(data);
    totalPages = Math.max(1, Number(data.total_pages || 1));
    writeCatalogCache(data);
    renderProducts(data.products, data.special_variants || []);
    updatePagination();
  }

  function scrollCatalogToStart() {
    const mobile = matchMedia("(max-width:760px)").matches;
    const target = (mobile && document.querySelector(".choice-toolbar")) ||
      document.querySelector("[data-catalog-status]") || document.querySelector("[data-catalog-grid]");
    if (!target) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const headerOffset = mobile ? 65 : 118;
      const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - headerOffset);
      window.scrollTo({ top, behavior: "auto" });
    }));
  }

  async function loadProducts(options = {}) {
    const version=++revision;
    updateFilterButtons();
    setUrlState();
    const status = document.querySelector("[data-catalog-status]");
    const list = document.querySelector("[data-catalog-grid]");
    const cached = readCatalogCache();
    const hasCachedProducts = cached?.ok && Array.isArray(cached.products) && cached.products.length > 0;

    if (hasCachedProducts) {
      totalPages = Math.max(1, Number(cached.total_pages || 1));
      showCount(cached);
      renderProducts(cached.products, cached.special_variants || []);
      updatePagination();
      status.textContent = "Produkty načítané z rýchlej cache. Aktualizujem...";
    } else if (!options.silent) {
      status.textContent = "Načítavam produkty...";
      list.innerHTML = `
        <article class="tm-product-row tm-product-row--skeleton"></article>
        <article class="tm-product-row tm-product-row--skeleton"></article>
        <article class="tm-product-row tm-product-row--skeleton"></article>
      `;
    }

    try {
      const params = new URLSearchParams({
        per_page: "12",
        page: String(currentPage),
      });

      if (currentSearch) params.set("search", currentSearch);
      if (currentPrinter) params.set("printer", currentPrinter);
      setChoices(params);

      const response = await fetch(`/api/products?${params.toString()}`, {
        headers: { Accept: "application/json" },
      });
      const data = await response.json();

      if (!response.ok || !data.ok) {
        throw new Error(data.error?.message || data.error || "Nepodarilo sa načítať produkty.");
      }

      if (version!==revision) return;
      applyCatalogData(data);
      if (options.scrollToCatalog) scrollCatalogToStart();
    } catch (error) {
      if (version!==revision) return;
      if (!hasCachedProducts) {
        status.textContent = error.message || "Chyba načítania produktov.";
        totalPages = 1;
        updatePagination();
      } else {
        status.textContent = "Zobrazené produkty z cache. Aktualizácia sa nepodarila.";
      }
    }
  }

  function initCatalog() {
    updateCartBadge();

    const url = new URL(window.location.href);
    currentSearch = (url.searchParams.get("s") || url.searchParams.get("search") || url.searchParams.get("q") || "").trim();
    currentPrinter = (url.searchParams.get("printer") || "").trim();
    picks=parsePicks(url.searchParams);
    if (picks.category?.includes("ostatne-komponenty") && ["ostatné komponenty","ostatne komponenty","komponent"].includes(currentSearch.toLowerCase())) currentSearch="";
    if (currentSearch && !url.searchParams.has("refine")) {
      currentPrinter="";
      picks = picks.type ? {type:picks.type} : {};
    }
    const select=document.querySelector("[data-sort]");
    const phone = matchMedia("(max-width:760px)");
    const orderLabel = select.options[0].textContent;
    const sizeLabel = () => { select.options[0].textContent = phone.matches ? "Odporúčané" : orderLabel; };
    sizeLabel();
    phone.addEventListener("change", sizeLabel);
    select.value=url.searchParams.get("sort") || "";
    sort=select.value;
    select.onchange=()=>{sort=select.value;currentPage=1;loadProducts()};
    setupPanel(()=>({search:currentSearch,printer:currentPrinter,picks}),next=>{
      picks=next;currentPage=1;loadProducts();
    });

    const searchInput = document.querySelector("[data-catalog-search]");
    if (searchInput && currentSearch) searchInput.value = currentSearch;
    syncHeaderQuery(currentSearch);
    const bottomSearchInput = document.querySelector("[data-catalog-bottom-search-input]");
    if (bottomSearchInput && currentSearch) bottomSearchInput.value = currentSearch;

    let usedInitialCatalog = false;
    const initialDataNode = document.getElementById("tm-catalog-initial-data");
    if (initialDataNode?.textContent) {
      try {
        const initialData = JSON.parse(initialDataNode.textContent);
        if (initialData?.ok && Array.isArray(initialData.products)) {
          currentPage = Math.max(1, Number(initialData.page || 1));
          totalPages = Math.max(1, Number(initialData.total_pages || 1));
          showCount(initialData);
          renderProducts(initialData.products, initialData.special_variants || []);
          updatePagination();
          updateFilterButtons();
          writeCatalogCache(initialData);
          usedInitialCatalog = true;
        }
      } catch {
        // Pri neplatných počiatočných dátach zostáva pôvodné API načítanie.
      }
    }

    if (!usedInitialCatalog) loadProducts();

    window.addEventListener("tm:catalog-search", async (event) => {
      const query = String(event?.detail?.query || "").trim();
      if (!query) return;

      currentPage = 1;
      currentSearch = query;
      currentPrinter = "";
      picks={};
      sort=select.value="";
      const version=++revision;

      const mainInput = document.querySelector("[data-catalog-search]");
      const bottomInput = document.querySelector("[data-catalog-bottom-search-input]");
      if (mainInput) mainInput.value = query;
      syncHeaderQuery(query);
      if (bottomInput) bottomInput.value = query;
      updateFilterButtons();
      setUrlState();

      const status = document.querySelector("[data-catalog-status]");
      if (status) status.textContent = `Hľadám „${query}“...`;

      try {
        const data = await event.detail.catalogPromise;
        if(version!==revision) return;
        applyCatalogData(data);
        if (matchMedia("(max-width:760px)").matches) scrollCatalogToStart();
        else window.scrollTo({ top: document.querySelector("[data-catalog-grid]")?.offsetTop || 0, behavior: "smooth" });
      } catch {
        if(version===revision) loadProducts();
      }
    });

    document.querySelector("[data-catalog-form]")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const query = document.querySelector("[data-catalog-search]").value.trim();
      if (!query) return;
      window.location.href = `/produkty?s=${encodeURIComponent(query)}`;
    });

    document.querySelectorAll("[data-filter]").forEach(button=>{
      button.onclick=()=>{
        const {filter,filterValue}=button.dataset;
        if (!filterValue || (filter==="stock" && picks.stock?.includes(filterValue))) delete picks[filter];
        else picks[filter]=[filterValue];
        currentPage=1;
        loadProducts();
      };
    });

    document.querySelector("[data-prev-page]")?.addEventListener("click", (event) => {
      event.preventDefault();
      if (currentPage <= 1) return;
      currentPage -= 1;
      loadProducts({ scrollToCatalog: true });
    });

    document.querySelector("[data-next-page]")?.addEventListener("click", (event) => {
      event.preventDefault();
      if (currentPage >= totalPages) return;
      currentPage += 1;
      loadProducts({ scrollToCatalog: true });
    });
  }

  // Module scripts run after parsing. Do not wait for unrelated modules to finish.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initCatalog, { once: true });
  else initCatalog();
})();

