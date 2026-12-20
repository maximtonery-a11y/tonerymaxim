// Server-rendered, catalogue-backed links remain usable without JavaScript.
// Filtering is local and never makes a catalogue/network request.
const normalizeBrand = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

for (const picker of document.querySelectorAll("[data-printer-brand-picker]")) {
  const input = picker.querySelector("[data-brand-search]");
  const search = picker.querySelector("[data-brand-search-container]");
  const status = picker.querySelector("[data-brand-search-status]");
  if (!(input instanceof HTMLInputElement) || !search || !status) continue;
  search.hidden = false;
  const filter = () => {
    const query = normalizeBrand(input.value);
    let total = 0;
    for (const group of picker.querySelectorAll("[data-brand-group]")) {
      let count = 0;
      for (const tile of group.querySelectorAll("[data-brand-tile]")) {
        const match = normalizeBrand(tile.dataset.brandName).includes(query);
        tile.hidden = !match;
        if (match) count++;
      }
      group.hidden = !count;
      const label = group.querySelector("[data-brand-group-count]");
      if (label) label.textContent = String(count);
      total += count;
    }
    status.hidden = !query;
    status.textContent = query ? (total ? `Nájdené značky: ${total}` : "Žiadna zodpovedajúca značka.") : "";
  };
  input.addEventListener("input", filter);
  // A missing image must never replace a navigable text label.
  for (const img of picker.querySelectorAll("img")) {
    const fallback = () => {
      img.hidden = true;
      img.closest("[data-brand-tile]")?.classList.add("tm-brand-picker-text-only");
    };
    img.addEventListener("error", fallback);
    if (img.complete && !img.naturalWidth) fallback();
  }
}

const dialog = document.querySelector("[data-brand-modal]");
if (dialog instanceof HTMLDialogElement) {
  let opener = null;
  document.addEventListener("click", event => {
    if (!(event.target instanceof Element)) return;
    const target = event.target.closest("[data-open-brand-modal], [data-open-brand-list]");
    if (!(target instanceof HTMLElement) || typeof dialog.showModal !== "function") return;
    event.preventDefault();
    if (dialog.open) return;
    opener = target;
    dialog.showModal();
  });
  dialog.querySelector("[data-close-brand-modal]")?.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => {
    const input = dialog.querySelector("[data-brand-search]");
    if (input instanceof HTMLInputElement) {
      input.value = "";
      input.dispatchEvent(new Event("input"));
    }
    dialog.querySelector(".tm-brand-dialog-content")?.scrollTo(0, 0);
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  });
}
