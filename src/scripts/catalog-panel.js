import { groups, facetLabel, matchesChoice } from "../lib/catalog-choice.ts";

export function setupPanel(state, apply, category = "") {
  const panel = document.querySelector("#choice-panel");
  const area = panel.querySelector("[data-choices]");
  const confirm = panel.querySelector("[data-confirm]");
  const reset = panel.querySelector("[data-reset]");
  let draft, facets, request;
  function refresh() {
    const total = facets.reduce(
      (sum, { row, count }) => sum + (matchesChoice(row, draft) ? count : 0),
      0,
    );
    confirm.textContent = "Zobraziť výsledky (" + total + ")";
    confirm.disabled = !total;
    area.querySelectorAll("input").forEach((input) => {
      const key = input.name;
      const n = facets.reduce(
        (sum, { row, count }) =>
          sum +
          (matchesChoice(row, draft, key) &&
          matchesChoice(row, { [key]: [input.value] })
            ? count
            : 0),
        0,
      );
      input.checked = !!draft[key]?.includes(input.value);
      input.disabled = !n && !input.checked;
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
      if (key === "stock" && values.has("10plus")) values.add("instock");
      if (values.size < 2 && !draft[key]?.length && key !== "stock") continue;
      for (const v of draft[key] || []) values.add(v);
      const section = document.createElement("fieldset");
      const heading = document.createElement("legend");
      heading.textContent = label;
      section.append(heading);
      for (const value of values) {
        const input = document.createElement("input");
        input.type = "checkbox";
        input.name = key;
        input.value = value;
        const line = document.createElement("label");
        const text = document.createElement("span");
        text.textContent = facetLabel(value);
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
    const values = new Set(draft[name]);
    if (name === "stock" && checked) values.clear();
    if (checked) values.add(value);
    else values.delete(value);
    if (values.size) draft[name] = [...values];
    else delete draft[name];
    refresh();
  });
  document.querySelector("[data-more-filters]").onclick = async () => {
    const { search, printer, picks } = state();
    draft = structuredClone(picks);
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
