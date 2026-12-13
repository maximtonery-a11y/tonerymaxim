export function bindRegion(root) {
  const box = root.querySelector(".region-check");
  if (!box) return;
  const { code, region } = box.dataset;
  const options = JSON.parse(box.dataset.options);
  const status = box.querySelector("[role=status]");
  const link = box.querySelector("[data-other-toner]");
  const form = box.querySelector("form");
  const field = form.querySelector("input");
  const guides = [...box.querySelectorAll("[data-guide-models]")].map(node =>
    ({ node, models: JSON.parse(node.dataset.guideModels) }));
  function reset() {
    const selected = root.querySelector("[data-model-confirmed]")?.textContent;
    for (const guide of guides) guide.node.hidden = !!selected && !guide.models.includes(selected);
    delete box.dataset.state;
    status.textContent = "";
    link.hidden = true;
    link.removeAttribute("href");
  }
  function check(key) {
    reset();
    const model = root.querySelector("[data-model-confirmed]")?.textContent;
    if (
      root
        .querySelector(".printer-check [role=status]")
        ?.matches('[data-state="unknown"],[data-state="choose"]')
    ) {
      status.textContent = "Najprv overte presný model tlačiarne.";
      return;
    }
    if (key === code) {
      box.dataset.state = "ok";
      status.textContent = model
        ? "Kód aj model súhlasia. Tento toner je vhodný pre " + model + "."
        : "Kód sedí. Ak táto kazeta vo vašej tlačiarni fungovala, vybrali ste správnu náhradu.";
      form.hidden = true;
      return;
    }
    const match = Object.hasOwn(options, key) && options[key];
    if (!match || (model && !match.models.includes(model))) {
      status.textContent =
        "Túto kombináciu nevieme potvrdiť. Pošlite nám fotku štítku a model tlačiarne.";
      box.querySelector("details").open = true;
      return;
    }
    if (match.region !== region) {
      box.dataset.state = "wrong";
      status.textContent =
        "Kód " +
        key +
        " patrí do regiónu " +
        match.region +
        ". Tento variant nevyberajte.";
    } else
      status.textContent =
        "Región sedí, označenie sa líši. Skontrolujte presnú náhradu.";
    link.href = match.path;
    link.textContent = "Zobraziť toner " + key + " (" + match.region + ") →";
    link.hidden = false;
  }
  box
    .querySelector("[data-code-yes]")
    ?.addEventListener("click", () => check(code));
  box.querySelector("[data-code-other]")?.addEventListener("click", () => {
    reset();
    form.hidden = false;
    field.value = "";
    field.focus();
  });
  field.addEventListener("input", reset);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    check(field.value.toUpperCase().replace(/[\s-]/g, ""));
  });
  return reset;
}
