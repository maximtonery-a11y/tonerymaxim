import { indexPrinterModels } from "./product-printer-check.js";

const format = new Intl.NumberFormat("sk-SK", { maximumFractionDigits: 1 });
const printVolumes = [100, 250, 500, 1000];
const maxMonths = 12;

// Only offer print volumes that yield a meaningful estimate. For larger
// supplies and service parts the customer gets purchase help instead.
export function monthlyOptions(material, estimate) {
  if (!estimate || material === "drum" || estimate.pages > printVolumes[0] * maxMonths) return [];
  return printVolumes;
}

// Never add colour yields, interpret ml as pages or divide a pack total.
export function pageEstimate(material, product) {
  if (!["toner", "ink", "drum"].includes(material)) return null;
  const raw = String(product.page_yield || product.yield_pages || product.yield || product.capacity || "").trim();
  const pack = /pack|sada|súprava|twin|\bset\b|\b\d+\s*(?:ks\b|[x×](?=\s|\d))|CMY/i.test(product.name);
  const number = value => Number(value.replace(/\s/g, ""));
  const per = raw.match(/^(?:[A-Z]+(?:\/[A-Z]+)*:\s*)?(\d[\d\s]*)\s*strán na (?:kazetu|farbu|náplň)$/i);
  if (per && number(per[1])) return { pages: number(per[1]), per: true };
  if (pack) return null;
  const single = raw.match(/^(\d[\d\s]*)\s*strán$/i);
  return single && number(single[1]) ? { pages: number(single[1]), per: false } : null;
}

export function duration(pages, monthly) {
  if (monthly <= 0 || pages > monthly * maxMonths) return null;
  if (pages < monthly) return "Menej ako mesiac";
  const months = Math.round(pages / monthly * 10) / 10;
  const unit = !Number.isInteger(months) ? "mesiaca" : months === 1 ? "mesiac" : months < 5 ? "mesiace" : "mesiacov";
  return format.format(months) + " " + unit;
}

function calculator({pages, per}, material, volumes) {
  const item = per ? "jedna kazeta" : material === "ink" ? "náplň" : "toner";
  const box = document.createElement("section");
  box.className = "pc-duration";
  box.innerHTML = `<h3><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5"/></svg>Ako dlho vám vydrží ${item}?</h3>
    <div><div id="pc-monthly">Koľko strán vytlačíte mesačne?</div>
    <div role="group" aria-labelledby="pc-monthly"></div></div>
    <div class="pc-estimate">Odhad výdrže <output></output></div><small></small>`;
  const group = box.querySelector('[role="group"]');
  const output = box.querySelector("output");
  box.querySelector("small").textContent = format.format(pages) +
    (per ? " strán na kazetu. Spotreba závisí od použitia farby." : " strán. Výdrž závisí od pokrytia tlače.");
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
  choose(volumes[0]);
  return box;
}

function benefits() {
  const box = document.createElement("section");
  box.className = "pc-benefits";
  box.innerHTML = `<h3>Výhody nákupu u nás</h3>
    <ul>
      <li>Na e-mail odpovieme do 24 hodín.</li>
      <li>V účte môžete zopakovať objednávku a využiť vernostné body.</li>
      <li>Reklamáciu podáte online aj bez registrácie.</li>
    </ul>
    <a href="#sluzby-pri-nakupe">Viac o nákupe a podpore ↓</a>`;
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
  if (location.hash === "#overenie-tlaciarne" || !specs) return;

  const panel = check?.querySelector("[data-check-panel]");
  const toggle = check?.querySelector("[data-check-toggle]");
  const field = panel?.querySelector("input");
  const summary = check?.querySelector("[data-check-summary]");
  const estimate = pageEstimate(root.dataset.productMaterial, product);
  const volumes = monthlyOptions(root.dataset.productMaterial, estimate);
  const placeholder = field?.placeholder;
  const guide = root.querySelector(".decision-guide:not(.upgrade)");
  const originalParent = guide?.parentElement;
  let calc, perks, samples, models, direct = false, interacted = false;

  function restoreGuide() {
    if (guide?.parentElement === info) {
      guide.classList.remove("pc-help");
      originalParent.prepend(guide);
    }
  }
  function reset() {
    if (calc?.isConnected) calc.remove();
    if (perks?.isConnected) perks.remove();
    restoreGuide();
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
    if (signal.aborted || interacted || check?.contains(document.activeElement)) return;
    reset();

    const rect = () => info.getBoundingClientRect();
    const before = rect();
    const bottom = before.bottom - parseFloat(getComputedStyle(info).paddingBottom);
    const remaining = () => bottom - Math.max(...Array.from(specs.children, el => el.getBoundingClientRect().bottom));
    const free = remaining();
    if (free < 120 || !before.width) return;
    const fits = el => rect().height <= before.height + 0.5 && el.scrollWidth <= el.clientWidth + 1;
    function fitBenefits() {
      if (remaining() < 114) return false;
      perks ??= benefits();
      info.append(perks);
      for (const size of ["full", "compact", "short"]) {
        perks.dataset.size = size;
        if (fits(perks) && perks.getBoundingClientRect().bottom <= bottom + 1) return true;
      }
      perks.remove();
      return false;
    }
    function fitGuide() {
      // When both specifications and models are sparse, keep the product
      // advice as well, but only if both blocks fit without growing the row.
      if (guide && !check && remaining() >= 300) {
        guide.classList.add("pc-help");
        info.append(guide);
        if (fits(guide) && fitBenefits()) return;
        restoreGuide();
      }
      if (fitBenefits()) return;
      if (!guide || remaining() < 145) return;
      guide.classList.add("pc-help");
      info.append(guide);
      if (!fits(guide) || guide.getBoundingClientRect().bottom > bottom + 1) restoreGuide();
    }
    if (estimate && !volumes.length) return fitGuide();
    if (volumes.length && free >= 145) {
      calc ??= calculator(estimate, root.dataset.productMaterial, volumes);
      calc.classList.remove("pc-compact");
      info.append(calc);
      const within = () => fits(calc) && calc.getBoundingClientRect().bottom <= bottom + 1;
      if (within()) return;
      calc.classList.add("pc-compact");
      if (within()) return;
      calc.remove();
    }
    // With no reliable page count, reuse the existing model check or buying advice.
    if (!check || !field || !panel || !toggle || !summary || !panel.hidden || field.value || summary.hasAttribute("data-model-confirmed")
        || check.clientWidth < 270) return fitGuide();
    models ??= indexPrinterModels(getNames(), product);
    if (!models.length) return fitGuide();
    direct = true;
    check.classList.add("pc-direct");
    field.placeholder = check.clientWidth < 360 ? "Model tlačiarne" : "Zadajte model tlačiarne";
    panel.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    if (free > 145) {
      samples ??= suggestions(models, field);
      panel.append(samples);
      const buttons = Array.from(samples.querySelectorAll("button"));
      buttons.forEach(button => button.hidden = false);
      for (let count = 9; count >= 0 && !fits(check); count -= 3) {
        if (count === 0) samples.remove();
        else buttons.slice(count).forEach(button => button.hidden = true);
      }
    }
    if (!fits(check)) reset();
    if (!direct || remaining() >= 145) fitGuide();
  }

  // ResizeObserver is delivered during layout. The fitting algorithm moves
  // DOM nodes and measures them, so run it outside observer delivery. Store
  // the settled dimensions to avoid refitting due to our own DOM mutations.
  let frame = null, settledGeometry = null;
  function geometry() {
    return [info, ...specs.children].map(el => {
      const { width, height } = el.getBoundingClientRect();
      return `${width}:${height}`;
    }).join("|");
  }
  function scheduleFit() {
    if (signal.aborted || interacted || frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      if (signal.aborted || interacted || check?.contains(document.activeElement)) return;
      if (geometry() === settledGeometry) return;
      fit();
      settledGeometry = geometry();
    });
  }
  function stopFitting() {
    observer.disconnect();
    if (frame !== null) { cancelAnimationFrame(frame); frame = null; }
  }
  // Never collapse or reopen a form the customer has taken control of.
  function manual() {
    interacted = true;
    stopFitting();
    reset();
  }
  const observer = new ResizeObserver(scheduleFit);
  for (const event of ["input", "submit", "keydown"]) {
    check?.addEventListener(event, e => {
      if (event !== "keydown" || e.key === "Escape") manual();
    }, { capture: true, signal });
  }
  toggle?.addEventListener("click", manual, { capture: true, signal });
  root.querySelector("[data-check-from-models]")?.addEventListener("click", manual, { capture: true, signal });
  signal.addEventListener("abort", () => { stopFitting(); reset(); }, { once: true });
  observer.observe(info);
  for (const row of specs.children) observer.observe(row);
}

