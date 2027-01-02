import { groups, facetLabel, matchesChoice, sameChoice } from "../lib/catalog-choice.ts";
import { productCountLabel } from "../lib/product-presentation.ts";

export function setupPanel(state, apply, category = "") {
  const panel = document.querySelector("#choice-panel");
  const area = panel.querySelector("[data-choices]");
  const confirm = panel.querySelector("[data-confirm]");
  const reset = panel.querySelector("[data-reset]");
  let draft, facets, request, phone = false;
  function refresh() {
    const total = facets.reduce(
      (sum, { row, count }) => sum + (matchesChoice(row, draft) ? count : 0),
      0,
    );
    confirm.textContent = phone ? "Zobraziť " + productCountLabel(total) : "Zobraziť výsledky (" + total + ")";
    confirm.disabled = !total;
    area.querySelectorAll("input").forEach((input) => {
      const key = input.name;
      const n = facets.reduce(
        (sum, { row, count }) =>
          sum +
          (matchesChoice(row, draft, key) &&
          (!input.value || matchesChoice(row, { [key]: [input.value] }))
            ? count
            : 0),
        0,
      );
      input.checked = input.value ? !!draft[key]?.some(v => sameChoice(v, input.value)) : !draft[key]?.length;
      input.disabled = !!input.value && !n && !input.checked;
      input.parentNode.lastChild.textContent = n;
    });
  }
  function render() {
    area.replaceChildren();
    for (const [key, label] of Object.entries(groups)) {
      if (category && key === "category") continue;
      const values = new Set(
        facets.map((item) => item.row[key]).filter(Boolean),
      );
      if (key === "stock" && (values.has("10plus") || phone)) values.add("instock");
      if (phone && key === "type") {
        for (const value of ["compatible","original","renovated",...(draft[key] || []),...values]) values.add(value);
      }
      if (values.size < 2 && !draft[key]?.length && key !== "stock" && !(phone && key === "type")) continue;
      for (const v of draft[key] || []) if (![...values].some(value => sameChoice(value,v))) values.add(v);
      const section = document.createElement("fieldset");
      section.dataset.choiceKey = key;
      const heading = document.createElement("legend");
      heading.textContent = phone && key === "type" ? "Typ náplne" : label;
      section.append(heading);
      const ordered = phone && key === "type"
        ? ["", "compatible", "original", "renovated", ...Array.from(values).filter(v=>!["compatible","original","renovated"].includes(v))]
        : phone && key === "stock" ? ["instock", ...Array.from(values).filter(v=>v!=="instock")] : values;
      for (const value of ordered) {
        const input = document.createElement("input");
        input.type = "checkbox";
        input.name = key;
        input.value = value;
        const line = document.createElement("label");
        const text = document.createElement("span");
        text.textContent = !value ? "Všetky" : phone && key === "stock" && value === "instock" ? "Iba skladom" : facetLabel(value);
        if (phone && key === "type" && value) line.className = "tm-filter-type tm-filter-type--" + value;
        if (key === "color") text.dataset.swatch = value;
        line.append(input, text, document.createElement("small"));
        section.append(line);
      }
      area.append(section);
    }
    refresh();
  }
  area.addEventListener("change", ({ target }) => {
    const { name, value, checked } = target;
    if (!value && name === "type") {
      delete draft.type;
      refresh();
      return;
    }
    const values = new Set(draft[name]);
    if (name === "stock" && checked) values.clear();
    if (checked) values.add(value);
    else for (const v of values) if (sameChoice(v,value)) values.delete(v);
    if (values.size) draft[name] = [...values];
    else delete draft[name];
    refresh();
  });
  document.querySelector("[data-more-filters]").onclick = async () => {
    const { search, printer, picks } = state();
    draft = structuredClone(picks);
    phone = matchMedia("(max-width:760px)").matches;
    area.textContent = "Načítavam možnosti…";
    confirm.disabled = reset.disabled = true;
    confirm.textContent = "Zobraziť výsledky";
    panel.showModal();
    const controller = (request = new AbortController());
    try {
      const params = new URLSearchParams({ search, printer, facets: "1" });
      const response = await fetch("/api/products?" + params, {
        signal: controller.signal,
      });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!Array.isArray(result.facets)) throw Error();
      facets = category ? result.facets.filter(item => item.row.category === category) : result.facets;
      render();
      reset.disabled = false;
    } catch {
      if (!controller.signal.aborted)
        area.textContent = "Filtre sa nepodarilo načítať. Otvorte ich znova.";
    }
  };
  panel.onclose = () => request?.abort();
  panel.querySelector("[data-dismiss]").onclick = () => panel.close();
  panel.onclick = (e) => {
    if (e.target === panel && e.clientX < panel.getBoundingClientRect().left)
      panel.close();
  };
  reset.onclick = () => {
    draft = category ? {category:[category]} : {};
    refresh();
  };
  confirm.onclick = () => {
    panel.close();
    apply(draft);
  };
}
