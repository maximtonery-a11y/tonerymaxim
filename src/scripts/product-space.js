import { indexPrinterModels } from "./product-printer-check.js";

const format = new Intl.NumberFormat("sk-SK", { maximumFractionDigits: 1 });
const volumes = [100, 250, 500, 1000];

export function singleYield(material, product) {
  if (material !== "toner" || !/čiern|\bblack\b/i.test(product.color || product.name)) return 0;
  if (/pack|sada|súprava|twin|\bset\b|\d+\s*(ks|[x×])\b|CMY/i.test(product.name)) return 0;
  const raw = String(product.page_yield || product.yield_pages || "").trim();
  return /^\d[\d\s]*\s*strán$/i.test(raw) ? Number(raw.replace(/\D/g, "")) : 0;
}

export function duration(pages, monthly) {
  if (pages < monthly) return "Menej ako mesiac";
  const months = Math.round(pages / monthly * 10) / 10;
  const unit = !Number.isInteger(months) ? "mesiaca" : months === 1 ? "mesiac" : months < 5 ? "mesiace" : "mesiacov";
  return format.format(months) + " " + unit;
}

function calculator(pages) {
  const box = document.createElement("section");
  box.className = "pc-duration";
  box.innerHTML = `<h3><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5"/></svg>Ako dlho vám vydrží toner?</h3>
    <div><div id="pc-monthly">Koľko strán vytlačíte mesačne?</div>
    <div role="group" aria-labelledby="pc-monthly"></div></div>
    <div class="pc-estimate">Odhad výdrže <output></output></div><small></small>`;
  const group = box.querySelector('[role="group"]');
  const output = box.querySelector("output");
  box.querySelector("small").textContent = "Pri výťažnosti " + format.format(pages) +
    " strán. Skutočná spotreba závisí od pokrytia tlače.";
  function choose(n) {
    volumes.forEach((v, i) => group.children[i].setAttribute("aria-pressed", String(v === n)));
    output.textContent = duration(pages, n);
  }
  for (const n of volumes) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = format.format(n);
    button.addEventListener("click", () => choose(n));
    group.append(button);
  }
  choose(250);
  return box;
}

// Only the existing checker confirms a match. Short labels are for display only.
function suggestions(models, field) {
  const box = document.createElement("div");
  box.className = "pc-samples";
  box.textContent = "Alebo vyberte svoj model zo zoznamu";
  const grid = document.createElement("div");
  for (const { name } of models.slice(0, 12)) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name.replace(/^Brother |^Epson WorkForce Pro |^Epson |^HP LaserJet (Pro )?|^Canon i-SENSYS /i, "");
    button.title = name;
    button.setAttribute("aria-label", name);
    button.addEventListener("click", () => {
      field.value = name;
      field.form.requestSubmit();
    });
    grid.append(button);
  }
  box.append(grid);
  return box;
}

export function useDetailSpace(root, product, getNames, signal) {
  const info = root.querySelector(".product-info");
  const check = info?.querySelector(".compat-preview");
  const specs = info?.querySelector(".decision");
  if (location.hash === "#overenie-tlaciarne" || !check || !specs || info.querySelector(".by-tone,.region-check,[data-pack]:not([data-pack=''])") ||
      /\bsada\b|\bset\b|pack|CMY|súprava|twin|\d+\s*ks\b/i.test(product.name) ||
      /azúrov|purpurov|žlt[áý]|farebn|modr[ýá]|červen[ýá]|zelen[ýá]|CMY|cyan|magenta|yellow/i.test(product.name + " " + product.color)) return;

  const panel = check.querySelector("[data-check-panel]");
  const toggle = check.querySelector("[data-check-toggle]");
  const field = panel.querySelector("input");
  const summary = check.querySelector("[data-check-summary]");
  const pages = singleYield(root.dataset.productMaterial, product);
  const placeholder = field.placeholder;
  let calc, samples, models, direct = false, interacted = false;

  function reset() {
    if (calc?.isConnected) calc.remove();
    if (!direct) return;
    direct = false;
    samples?.remove();
    check.classList.remove("pc-direct");
    field.placeholder = placeholder;
    if (!interacted) {
      panel.hidden = true;
      toggle.setAttribute("aria-expanded", "false");
    }
  }

  function fit() {
    if (signal.aborted || interacted || check.contains(document.activeElement)) return;
    reset();
    if (!panel.hidden || field.value || summary.hasAttribute("data-model-confirmed")) return;
    const rect = () => info.getBoundingClientRect();
    const before = rect();
    const bottom = before.bottom - parseFloat(getComputedStyle(info).paddingBottom);
    const free = bottom - Math.max(...Array.from(specs.children, el => el.getBoundingClientRect().bottom));
    if (free < 130 || !before.width) return;
    const fits = el => rect().height <= before.height + 0.5 && el.scrollWidth <= el.clientWidth + 1;
    if (pages && free >= 220) {
      calc ??= calculator(pages);
      info.append(calc);
      if (fits(calc) && calc.getBoundingClientRect().bottom <= bottom + 1) return;
      calc.remove();
    }
    models ??= indexPrinterModels(getNames(), product);
    if (!models.length || check.clientWidth < 270) return;
    direct = true;
    check.classList.add("pc-direct");
    field.placeholder = check.clientWidth < 360 ? "Model tlačiarne" : "Zadajte model tlačiarne";
    panel.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    if (free > 185) {
      samples ??= suggestions(models, field);
      samples.classList.toggle("pc-short", free <= 245 || check.clientWidth < 490);
      panel.append(samples);
      if (!fits(check)) samples.remove();
    }
    if (!fits(check)) reset();
  }

  // Never collapse or reopen a form the customer has taken control of.
  function manual() {
    interacted = true;
    reset();
    observer.disconnect();
  }
  const observer = new ResizeObserver(fit);
  for (const event of ["input", "submit", "keydown"]) {
    check.addEventListener(event, e => {
      if (event !== "keydown" || e.key === "Escape") manual();
    }, { capture: true, signal });
  }
  toggle.addEventListener("click", manual, { capture: true, signal });
  root.querySelector("[data-check-from-models]")?.addEventListener("click", manual, { capture: true, signal });
  signal.addEventListener("abort", () => { observer.disconnect(); reset(); }, { once: true });
  observer.observe(info);
  for (const row of specs.children) observer.observe(row);
}
