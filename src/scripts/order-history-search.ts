// Read only the signed-in history. Never include a search term in a URL or storage.
const finder = document.querySelector<HTMLElement>(".history-find");
const input = finder?.querySelector<HTMLInputElement>("#order-query");
if (finder && input) {
  const clean = (s = "") => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
  const cards = Array.from(document.querySelectorAll<HTMLElement>("[data-order-key]"));
  const status = finder.querySelector<HTMLElement>("[data-order-count]")!;
  const links = finder.querySelector<HTMLElement>("[data-order-links]")!;
  const more = finder.querySelector<HTMLButtonElement>("[data-order-older]");
  const pages = Number(finder.dataset.pages);
  let page = 1;
  let active: AbortController | undefined;
  function refresh() {
    active?.abort();
    links.replaceChildren();
    page = 1;
    const term = clean(input!.value);
    let count = 0;
    for (const card of cards) {
      card.hidden = !clean(card.dataset.orderKey).includes(term);
      if (!card.hidden) count++;
    }
    status.textContent = term ? "Na tejto strane nájdené objednávky – " + count : "";
    if (more) {
      more.disabled = false;
      more.hidden = !term;
      more.textContent = "Prehľadať aj ďalšie strany";
    }
  }
  input.addEventListener("input", refresh);
  more?.addEventListener("click", async () => {
    const term = clean(input.value);
    if (!term || more.disabled) return;
    active = new AbortController();
    const {signal} = active;
    more.disabled = true;
    more.textContent = "Hľadám…";
    try {
      // Bound the number of requests even for a customer with years of orders.
      for (let n = 0; page <= pages && n < 5; page++) {
        if (page === Number(finder.dataset.page)) continue;
        n++;
        const url = "/ucet/objednavky?page=" + page;
        const result = await fetch(url, {signal, cache:"no-store", redirect:"error", mode:"same-origin"});
        if (!result.ok) throw new Error();
        const template = document.createElement("template");
        template.innerHTML = await result.text();
        if (signal.aborted) return;
        const rows = template.content.querySelectorAll<HTMLElement>("[data-order-key]");
        if (!rows.length) throw new Error();
        for (const row of rows) {
          if (!clean(row.dataset.orderKey).includes(term) || !/^nakup-\d+$/.test(row.id)) continue;
          const link = document.createElement("a");
          link.href = url + "#" + row.id;
          link.textContent = [row.querySelector("h3")?.textContent,row.querySelector(".order-date-total strong")?.textContent,row.querySelector(".order-item span")?.textContent?.trim().split("\n")[0]].filter(Boolean).join(" · ");
          links.append(link);
        }
      }
      more.hidden = page > pages;
      more.textContent = "Pokračovať v hľadaní";
      status.textContent = "Výsledky z iných strán – " + links.childElementCount + (more.hidden ? " · Hľadanie dokončené" : "");
    } catch {
      if (!signal.aborted) more.textContent = "Stranu sa nepodarilo načítať. Skúsiť znova";
    } finally {
      if (!signal.aborted) more.disabled = false;
    }
  });
}
