import { isPack, unitLabel } from "../lib/purchase-units.ts";
import { useDetailSpace } from "./product-space.js";
import { lineEstimate } from "./product-estimate.js";
// Keep the existing purchase controls, cart handlers and model verification as the source of truth.
const currency = new Intl.NumberFormat("sk-SK", {
  style: "currency",
  currency: "EUR",
});
const euros = (cents) => currency.format(cents / 100);
function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text != null) node.textContent = text;
  if (tag === "button") node.type = "button";
  return node;
}

export function quantityControls(panel, product, { qtyInput, bulk }, signal) {
  const group = element("div", "pc-quantities tm-detail-quantities");
  group.id = "mnozstevne-zlavy";
  const pack = isPack(product);
  const presets = element("div", "pc-presets");
  presets.setAttribute("role", "group");
  presets.setAttribute("aria-label", "Množstevné zľavy");
  const total = element("div", "pc-total");
  total.setAttribute("aria-live", "polite");
  const unit = n => unitLabel(pack, n);
  if (bulk) {
    const heading = element("div", "tm-quantity-heading");
    heading.append(element("strong", "", "Množstevné zľavy"));
    presets.title = "Jednotkové ceny sú zaokrúhlené.";
    group.append(heading, presets);
    // Display the rounded price per piece / set, not the line total.
    // The existing lineEstimate continues to determine the actual order estimate.
    for (const [n, rate, count] of [[1, 0, "1"], [2, 10, "2–3"], [4, 25, "4+"]]) {
      const button = element("button", "");
      button.append(
        element("span", "tm-tier-count", count + " " + unit(n)),
        ...(rate ? [element("span", "tm-tier-discount", "−" + rate + " %")] : []),
        element("strong", "tm-tier-unit", euros(Math.round(lineEstimate(product.price, n, true).total / n))),
        element("small", "tm-tier-caption", pack ? "za sadu s DPH" : "za kus s DPH"),
      );
      button.dataset.count = String(n);
      button.addEventListener("click", () => {
        qtyInput.value = String(n);
        qtyInput.dispatchEvent(new Event("input"));
      });
      presets.append(button);
    }
  }
  group.append(total);
  function refresh() {
    const { qty, gross, discount } = lineEstimate(product.price, qtyInput.value, bulk);
    for (const btn of presets.children) {
      const target = Number(btn.dataset.count);
      const active = target === (qty >= 4 ? 4 : qty >= 2 ? 2 : 1);
      const pricedQty = active ? qty : target;
      const estimate = lineEstimate(product.price, pricedQty, bulk);
      btn.setAttribute("aria-pressed", String(active));
      btn.querySelector(".tm-tier-unit").textContent = euros(Math.round(estimate.total / pricedQty));
    }
    const label = pack ? (qty === 1 ? "sadu" : unit(qty)) : unit(qty);
    total.hidden = qty === 1;
    total.replaceChildren(
      element("span", "", "Spolu za " + qty + " " + label),
      element("strong", "", euros(gross - discount)),
    );
    if (discount) {
      total.append(element("small", "tm-line-savings",
        euros(Math.round((gross - discount) / qty)) + (pack ? " / sada" : " / ks") + " · Ušetríte " + euros(discount)));
    }
  }
  qtyInput.addEventListener("input", refresh, { signal });
  qtyInput.addEventListener(
    "change",
    () => {
      qtyInput.value = String(
        Math.min(99, Math.max(1, Math.trunc(Number(qtyInput.value) || 1))),
      );
      refresh();
    },
    { signal },
  );
  for (const step of panel.querySelectorAll("[data-qty-plus],[data-qty-minus]"))
    step.addEventListener("click", refresh, { signal });
  refresh();
  return group;
}

function printerList(printers, url) {
  const area = element("div", "pc-models");
  const tools = element("div", "pc-filter");
  const input = element("input", "");
  input.type = "search";
  input.placeholder = "Hľadať model tlačiarne";
  input.setAttribute("aria-label", input.placeholder);
  const series = element("select", "");
  series.setAttribute("aria-label", "Séria tlačiarne");
  series.add(new Option("Všetky série", ""));
  const prefix = (name) => name.match(/^\S+\s+[^\s\d-]+/)?.[0] || "";
  for (const value of new Set(printers.map(prefix).filter(Boolean)))
    series.add(new Option(value, value));
  tools.append(input);
  if (series.length > 2) tools.append(series);
  const results = element("div", "pc-model-links");
  const more = element("button", "pc-show-models");
  const status = element("span", "");
  status.setAttribute("role", "status");
  area.append(tools, results, status, more);
  const norm = (value) => value.toLowerCase().replace(/[^a-z0-9+]/g, "");
  let open = false;
  function render() {
    const term = norm(input.value);
    const matches = printers.filter(
      (x) =>
        (!series.value || prefix(x) === series.value) && norm(x).includes(term),
    );
    const showing = open ? matches : matches.slice(0, 6);
    results.replaceChildren(
      ...showing.map((name) => {
        const a = element("a", "", name);
        a.href = url(name);
        return a;
      }),
    );
    more.hidden = matches.length <= 6;
    more.setAttribute("aria-expanded", String(open));
    more.textContent = open
      ? "Zobraziť menej"
      : "Zobraziť všetky modely (" + matches.length + ")";
    status.textContent = matches.length
      ? ""
      : "Model sa v zozname nenašiel. Skontrolujte aj písmená na konci.";
  }
  function filter() {
    open = false;
    render();
  }
  input.addEventListener("input", filter);
  series.addEventListener("change", filter);
  more.addEventListener("click", () => {
    open = !open;
    render();
  });
  render();
  return area;
}

// Restore the same DOM nodes, values and listeners when leaving desktop layout.
export function setupDesktopDetail(root, product, options) {
  const media = matchMedia(
    "(min-width:1024px) and (hover:hover) and (pointer:fine)",
  );
  let cleanup,
    refresh,
    selected = false,
    pending = false;
  function mount() {
    const q = (s) => root.querySelector(s);
    const hero = q(".detail-hero-card");
    const panel = q(".purchase-panel");
    if (!hero || !panel || !options.qtyInput) return;
    const tasks = [];
    const controller = new AbortController();
    function create(node) {
      tasks.push(() => node.remove());
      return node;
    }
    function move(node, parent, before = null) {
      if (!node || !parent) return;
      const slot = document.createComment("");
      node.before(slot);
      parent.insertBefore(node, before);
      tasks.push(() => slot.replaceWith(node));
    }
    cleanup = () => {
      controller.abort();
      for (const fn of tasks.reverse()) fn();
      delete root.dataset.pcDetail;
      options.refreshDelivery();
      refresh = null;
    };
    const title = create(element("div", "pc-title"));
    hero.prepend(title);
    move(root.closest(".detail-wrap")?.querySelector(".back-link"), title);
    move(q(".tm-rate"), title);
    move(q("#product-heading"), title);
    const gallery = q(".product-gallery");
    move(q(".badge-row"), gallery);
    move(q(".badge-row .tm-maxim-benefits"), gallery);
    const meta = create(element("div", "pc-meta"));
    q(".product-gallery").prepend(meta);
    // Keep individual CMYK yield rows intact. Use a separate pair for sets.
    const specs = q(".decision .pc-spec");
    if (specs && options.productColor && options.productColor !== "Neuvedené") {
      const byTone = specs.classList.contains("by-tone");
      const list = byTone ? create(element("dl", "pc-spec")) : specs;
      if (byTone) specs.before(list);
      const row = create(element("div", "pc-color-row"));
      const color = element("dd", "pc-color", options.productColor);
      const sample = {
        čierna: "#151e2f",
        azúrová: "#008ec7",
        purpurová: "#d51c80",
        žltá: "#ffd400",
        cmyk: "conic-gradient(#09c 25%,#eb008b 25% 50%,#ffe000 50% 75%,#151e2f 75%)",
      }[options.productColor.toLowerCase()];
      if (sample) color.style.setProperty("--sample", sample);
      row.append(element("dt", "", "Farba"), color);
      const first = list.firstElementChild;
      if (first?.querySelector("dt")?.textContent === "Označenie") first.after(row);
      else list.prepend(row);
    }
    if (!options.maximCovered) meta.append(element("span", "pc-warranty", (options.productWarrantyLabel || "Záruka") + " " + options.productWarrantyValue));
    const brand = q("[data-decision] [data-brand]")?.dataset.brand;
    const galleryInfo = create(element("div","gallery-info"));
    galleryInfo.append(element("b","",brand || product.product_type_label),element("span","",q("[data-pack][data-brand]")?.dataset.pack || (product.sku ? "Kód " + product.sku : "")));
    q(".product-gallery").prepend(galleryInfo);
    // Move the entire recommendation panel with the live comparison link.
    const value = q(".tm-variant-wrap");
    if (value) move(value, gallery);
    else if (q(".jump-to-alternatives")) move(q(".jump-to-alternatives"), gallery);
    move(q(".bundle-value"), gallery);
    const hint = create(element("strong", "pc-fit"));
    q(".compat-preview")?.prepend(hint);
    const check = q(".compat-preview");
    const regional = q(".region-check");
    move(q(".delivery-box"), panel, q(".qty-row"));
    move(q(".no-vat"), q(".price-row"));
    move(q(".purchase-status"), panel, q(".price-row").nextSibling);
    const services = create(element("div", "pc-services"));
    hero.after(services);
    move(q(".tm-safe-payment"), services);
    move(q("[data-delivery-gap]"), q(".delivery-method"));
    const actions = create(element("div", "pc-actions"));
    q(".delivery-box").after(actions);
    for (const selector of [".qty-row", ".add-main", ".buy-now"]) move(q(selector), actions);
    for (const link of panel.querySelectorAll(".tm-help-link")) move(link, services);
    const info = q(".pd-info");
    const compat = q("#compatible-printers");
    const notes = create(element("div", "pc-notes"));
    if (info || compat) {
      const split = create(element("div", "pc-information"));
      const left = element("div", "pc-about");
      const right = element("div", "pc-choice");
      if (info) left.append(element("h2", "", "Informácie o produkte"));
      if (compat) right.append(element("h2", "", "Ďalšie možnosti výberu"));
      split.append(left);
      if (compat || q('[data-group="special"]')) split.append(right);
      const first = q(
        "[data-group],.pd-info,#sluzby-pri-nakupe,[data-product-tail]",
      );
      first.before(split);
      move(info, left);
      move(compat, right);
      if (compat && options.printers.length) {
        const list = create(
          printerList(options.printers, options.printerProductsUrl),
        );
        compat.querySelector(".compat-navigation")?.before(list);
      }
      move(q('[data-group="special"]'), right);
      left.append(notes);
      move(q(".decision-guide:not(.upgrade)"), notes);
      const details = element("details", "pc-explain");
      details.append(
        element("summary", "", "Cena, doprava a informácie o variante"),
      );
      notes.append(details);
      for (const selector of [
        ".cost-per-page",
        ".purchase-decision",
        ".purchase-note",
      ])
        move(q(selector), details);
    }

    const table = q("#alternativy");
    const grid = q(".comparison-grid");
    const toggle = create(
      element("button", "pc-compare", "Porovnať v tabuľke"),
    );
    if (table && grid) {
      grid.before(toggle);
      move(q(".print-costs"), table);
      toggle.setAttribute("aria-controls", grid.id);
      toggle.setAttribute("aria-expanded", "false");
      toggle.addEventListener("click", () => {
        const expanded = table.classList.toggle("pc-expanded");
        toggle.textContent = expanded
          ? "Zbaliť porovnanie"
          : "Porovnať v tabuľke";
        toggle.setAttribute("aria-expanded", String(expanded));
      });
      for (const card of grid.querySelectorAll(".offer")) {
        const item = JSON.parse(card.querySelector("[data-buy]").dataset.buy);
        const caption = create(element("div", "pc-caption"));
        const link = card.querySelector("h3 a");
        const kind = {
          compatible: "Kompatibilný",
          original: "Originálny",
          renovated: "Renovovaný",
        }[card.dataset.kind];
        const label = item.name.match(/\b[A-Z]{1,6}-?\d{2,}[A-Z0-9-]*\b/i)?.[0];
        const description =
          label && !product.name.includes(label) && kind
            ? kind + " · " + label
            : kind;
        const type = element(
          link ? "a" : "strong",
          "",
          description || item.name,
        );
        if (link) {
          type.href = link.href;
          type.dataset.compareLink = "";
          type.setAttribute("aria-label", item.name);
        }
        const spec = [item.page_yield || item.capacity];
        if (card.dataset.measure === "pages" && Number(card.dataset.unit) > 0)
          spec.push(
            Number(card.dataset.unit).toLocaleString("sk-SK", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            }) + " € / 1 000 strán",
          );
        caption.append(
          type,
          element("span", "", spec.filter(Boolean).join(" · ")),
        );
        caption.title = item.name;
        card.prepend(caption);
        const price = create(
          element("strong", "pc-price", euros(Number(card.dataset.price))),
        );
        card.append(price);
      }
      tasks.push(() =>
        table.classList.remove("pc-expanded", "pc-many", "pc-four"),
      );
    }
    const parts = q('[data-group="maintenance"] .companion-list');
    const folds = new Map();
    if (parts) {
      for (const link of parts.querySelectorAll("a[data-part]")) {
        const label =
          link.dataset.part === "drum"
            ? Number(link.dataset.size) > 1
              ? "Sady optických valcov"
              : "Optické valce"
            : "Údržba tlačiarne";
        if (!folds.has(label)) {
          const fold = create(element("details", "pc-parts"));
          fold.append(element("summary", ""));
          parts.insertBefore(fold, parts.querySelector("[data-related-id]"));
          folds.set(label, fold);
        }
        move(link, folds.get(label));
      }
    }
    const center = q(".product-info");
    refresh = () => {
      // A printer selection can change which alternatives may be compared.
      if (value && center) {
        const matched = value.querySelector(".tm-compact-original-saving:not([hidden])");
        const parent = matched ? center : gallery;
        if (value.parentElement !== parent) parent.append(value);
      }
      if (check) {
        check.classList.toggle("pc-verified", selected && !regional);
        hint.textContent = selected
          ? (regional ? "Zhodný model tlačiarne" : "Vhodné pre vybranú tlačiareň")
          : pending
            ? "Skontrolujte presné označenie modelu"
            : "Pasuje do vašej tlačiarne?";
      }
      if (grid) {
        const cards = [...grid.querySelectorAll(".offer:not([hidden])")];
        table.classList.toggle("pc-many", cards.length > 4);
        table.classList.toggle("pc-four", cards.length === 4);
      }
      for (const [label, fold] of folds) {
        const rows = [...fold.querySelectorAll("[data-cents]:not([hidden])")];
        fold.hidden = !rows.length;
        if (!rows.length) continue;
        const min = Math.min(...rows.map((row) => Number(row.dataset.cents)));
        fold
          .querySelector("summary")
          .replaceChildren(
            element("span", "", label + " (" + rows.length + ")"),
            element("strong", "", (rows.length > 1 ? "od " : "") + euros(min)),
          );
      }
    };
    tasks.push(() => {
      check?.classList.remove("pc-verified");
    });
    root.dataset.pcDetail = "";
    options.refreshDelivery();
    refresh();
    useDetailSpace(root, product, options.getModelNames, controller.signal);
  }
  function sync() {
    if (media.matches) {
      if (!cleanup) mount();
    } else {
      cleanup?.();
      cleanup = null;
    }
  }
  sync();
  media.addEventListener("change", sync);
  return {
    modelChanged(key, unconfirmed) {
      selected = !!key;
      pending = !!unconfirmed;
      refresh?.();
    },
  };
}
