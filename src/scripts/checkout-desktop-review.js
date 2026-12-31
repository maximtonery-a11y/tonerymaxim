// Move the live nodes only for desktop review. The mobile bar, price updates
// and submission handler must always point to the same controls.
export function setupDesktopReview() {
  const layout = document.querySelector("[data-checkout-form]");
  const template = layout?.querySelector("template[data-desktop-finish]");
  if (!template) return () => {};
  const desktop = matchMedia("(min-width: 921px) and (hover: hover) and (pointer: fine)");
  const review = layout.querySelector("[data-checkout-review]");
  const discounts = layout.querySelector(".checkout-review-discounts");
  const terms = layout.querySelector("#terms");
  const status = layout.querySelector("[data-order-status]");
  const root = document.documentElement;
  let release;

  function clearTermsError() {
    if (!terms.hasAttribute("aria-invalid")) return;
    terms.removeAttribute("aria-invalid");
    terms.closest(".checkline").classList.remove("is-invalid-line");
    status.textContent = "";
    status.className = "order-status";
  }

  function mount() {
    const finish = template.content.firstElementChild.cloneNode(true);
    const original = new Map();
    function move(node, parent) {
      const marker = document.createComment("checkout");
      node.before(marker);
      original.set(node, marker);
      parent.append(node);
    }

    move(layout.querySelector(".heureka-consent-line"), review);
    const agreement = finish.querySelector(".checkout-finish-terms");
    move(terms.closest(".terms-line"), agreement);
    move(status, agreement);
    status.setAttribute("role", "alert");
    terms.addEventListener("change", clearTermsError);
    move(layout.querySelector(".checkout-final-total"), finish);
    move(layout.querySelector("[data-submit-order]"), finish);
    layout.append(finish);

    for (const node of layout.querySelectorAll(
      "[data-summary-discount-line], [data-exit-discount-row], [data-summary-coupon-line], " +
      "[data-summary-coupon-box], [data-summary-loyalty-line], [data-summary-loyalty-box], [data-member-perks]"
    )) move(node, discounts);
    discounts.hidden = false;
    discounts.open = !!discounts.querySelector("[data-coupon-message].is-error");

    const reserve = new ResizeObserver(() => {
      root.style.setProperty("--checkout-finish-height", finish.offsetHeight + "px");
    });
    reserve.observe(finish);
    return () => {
      reserve.disconnect();
      root.style.removeProperty("--checkout-finish-height");
      terms.removeEventListener("change", clearTermsError);
      clearTermsError();
      status.removeAttribute("role");
      for (const [node, marker] of original) marker.replaceWith(node);
      discounts.open = false;
      discounts.hidden = true;
      finish.remove();
    };
  }

  function sync() {
    if (desktop.matches && layout.classList.contains("is-reviewing")) {
      release ??= mount();
    } else if (release) {
      release();
      release = undefined;
    }
  }
  desktop.addEventListener("change", sync);
  return sync;
}
