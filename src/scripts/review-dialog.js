import "../styles/review-dialog.css";

// Keep the optional dialog off the purchase path. All dynamic text is set via textContent.
function createDialog() {
  const template = document.createElement("template");
  template.innerHTML = `<dialog id="tm-reviews" aria-labelledby="review-title">
  <header><h2 id="review-title">Hodnotenie produktu</h2><button type="button" aria-label="Zavrieť hodnotenia" data-close>×</button></header>
  <p data-review-name></p>
  <div data-review-list hidden></div>
  <button type="button" data-load-more hidden>Ďalšie hodnotenia</button>
  <button type="button" data-write hidden>Ohodnotiť produkt</button>
  <form data-write-review hidden>
    <fieldset><legend>Koľko hviezdičiek dávate produktu?</legend>
      <div class="review-stars">
        ${[1, 2, 3, 4, 5].map((i) => `<button type="button" data-score="${i}" aria-label="${i} z 5" aria-pressed="false">★</button>`).join("")}
      </div>
      <strong data-chosen aria-live="polite"></strong>
    </fieldset>
    <label>Vaša skúsenosť (nepovinné)<textarea rows="3" maxlength="1200"></textarea></label>
    <label data-received-label hidden><input type="checkbox" data-received /> Produkt som prevzal/a a vyskúšal/a.</label>
    <small>Neuvádzajte osobné údaje. Hodnotenie zverejníme po schválení bez vášho mena a e-mailu.</small>
    <div data-guest hidden>
      <label>E-mail z objednávky<input type="email" autocomplete="email" maxlength="180" /></label>
      <small>Hodnotiť môžete po prevzatí a vyskúšaní zakúpeného produktu. Pošleme vám osobný odkaz na potvrdenie nákupu.</small>
    </div>
    <button type="submit" disabled>Odoslať hodnotenie</button>
  </form>
  <p data-review-message role="status"></p>
</dialog>`;
  const dialog = template.content.firstElementChild;
  document.body.append(dialog);
  return dialog;
}

export function openReviews(product, token, initial = 0, list = false) {
  const box = document.getElementById("tm-reviews") || createDialog();
  if (!box || box.open) return;
  const q = (s) => box.querySelector(s),
    form = q("form"),
    guest = q("[data-guest]"),
    mail = q("[data-guest] input"),
    received = q("[data-received]"),
    text = q("textarea"),
    send = q("[type=submit]");
  const message = q("[role=status]"),
    feed = q("[data-review-list]"),
    more = q("[data-load-more]"),
    write = q("[data-write]");
  let stars = 0,
    page = 1,
    eligible = false;
  const controller = new AbortController();
  const id = Number(product.id);
  const draftKey = "tm-review-" + id;
  async function api(action, params = {}) {
    const response = await fetch("/api/product-reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, id, ...params }),
      signal: controller.signal,
    });
    if (!response.ok) throw Error();
    return response.json();
  }
  function failed() {
    if (!controller.signal.aborted)
      message.textContent =
        "Hodnotenie sa nepodarilo spracovať. Skúste to neskôr.";
  }
  function rate(n) {
    stars = n;
    for (const button of box.querySelectorAll("[data-score]")) {
      button.classList.toggle("lit", Number(button.dataset.score) <= n);
      button.setAttribute(
        "aria-pressed",
        String(Number(button.dataset.score) === n),
      );
    }
    q("[data-chosen]").textContent = n
      ? n + " z 5"
      : "Vyberte počet hviezdičiek";
  }
  async function showForm() {
    feed.hidden = more.hidden = write.hidden = true;
    form.hidden = false;
    send.disabled = true;
    message.textContent = "Overujeme nákup…";
    try {
      const data = await api("check", { token });
      if (controller.signal.aborted) return;
      eligible = data.eligible;
      guest.hidden = eligible;
      mail.required = !eligible;
      q("[data-received-label]").hidden = !eligible;
      received.required = eligible;
      let draft;
      if (token && eligible) {
        try {
          draft = JSON.parse(sessionStorage.getItem(draftKey));
          sessionStorage.removeItem(draftKey);
        } catch {}
      }
      if (!stars)
        rate(
          draft?.expires > Date.now()
            ? draft.stars
            : data.existing?.rating || 0,
        );
      if (!text.value)
        text.value =
          draft?.expires > Date.now() ? draft.text : data.existing?.text || "";
      message.textContent = eligible
        ? data.existing?.pending
          ? "Vaše hodnotenie čaká na schválenie."
          : "Nákup overený."
        : token
          ? "Odkaz už nie je platný. Vyžiadajte si nový."
          : "";
      send.textContent = eligible
        ? data.existing
          ? "Upraviť hodnotenie"
          : "Odoslať hodnotenie"
        : "Poslať overovací odkaz";
      send.disabled = false;
    } catch {
      failed();
    }
  }
  async function load() {
    more.disabled = true;
    message.textContent = "Načítavame hodnotenia…";
    try {
      const { reviews } = await api("list", { page });
      if (controller.signal.aborted || feed.hidden) return;
      for (const row of reviews) {
        const article = document.createElement("article"),
          score = document.createElement("b"),
          copy = document.createElement("p");
        score.textContent =
          "★".repeat(row.rating) +
          " " +
          row.rating +
          "/5" +
          (row.verified ? " · Overený nákup" : "");
        copy.textContent = row.text;
        article.append(score, copy);
        feed.append(article);
      }
      message.textContent = feed.childElementCount
        ? ""
        : "Zatiaľ bez hodnotení.";
      more.hidden = reviews.length < 10;
      page++;
    } catch {
      failed();
    } finally {
      more.disabled = false;
    }
  }
  box.onclose = () => {
    controller.abort();
    form.reset();
    feed.replaceChildren();
  };
  q("[data-close]").onclick = () => box.close();
  more.onclick = load;
  write.onclick = showForm;
  for (const button of box.querySelectorAll("[data-score]"))
    button.onclick = () => rate(Number(button.dataset.score));
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (send.disabled) return;
    if (!stars) {
      message.textContent = "Vyberte počet hviezdičiek.";
      return;
    }
    if (/[<>]/.test(text.value)) {
      message.textContent = "Vynechajte znaky < a >.";
      return;
    }
    send.disabled = true;
    try {
      if (eligible) {
        await api("save", { stars, text: text.value, token, received: received.checked });
        message.textContent = "Ďakujeme. Hodnotenie čaká na schválenie.";
      } else {
        await api("request", { email: mail.value });
        try {
          sessionStorage.setItem(
            draftKey,
            JSON.stringify({
              stars,
              text: text.value,
              expires: Date.now() + 1800000,
            }),
          );
        } catch {}
        message.textContent =
          "Ak sme našli oprávnenú objednávku s týmto produktom, poslali sme vám odkaz. Otvorte ho do 30 minút a potvrďte hodnotenie.";
      }
      form.hidden = true;
    } catch {
      failed();
      send.disabled = false;
    }
  };
  q("[data-review-name]").textContent = product.name;
  guest.hidden = more.hidden = true;
  feed.hidden = write.hidden = !list;
  form.hidden = list;
  rate(initial);
  box.showModal();
  if (list) load();
  else showForm();
}
