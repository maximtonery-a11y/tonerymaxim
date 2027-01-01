// Reuse the live controls across steps and breakpoints. The mobile bar, price updates
// and submission handler must always point to the same controls.
export function setupDesktopReview() {
  const layout = document.querySelector("[data-checkout-form]");
  const template = layout?.querySelector("template[data-desktop-finish]");
  if (!template) return () => {};
  const desktop = matchMedia("(min-width: 921px) and (hover: hover) and (pointer: fine)");
  const discounts = layout.querySelector(".checkout-review-discounts");
  const terms = layout.querySelector("#terms");
  const status = layout.querySelector("[data-order-status]");
  const root = document.documentElement;
  const mobileTerms = layout.querySelector(".checkout-review-terms");
  const expand = layout.querySelector("[data-review-expand]");
  function setExpanded(open) {
    layout.classList.toggle("review-expanded", open);
    expand.setAttribute("aria-expanded", String(open));
    expand.querySelector("[data-review-action]").textContent = open ? "Zbaliť" : "Rozpis";
  }
  expand.addEventListener("click", () => setExpanded(!layout.classList.contains("review-expanded")));
  let release, mountedDesktop;

  function clearTermsError() {
    if (!terms.hasAttribute("aria-invalid")) return;
    terms.removeAttribute("aria-invalid");
    terms.closest(".checkline").classList.remove("is-invalid-line");
    status.textContent = "";
    status.className = "order-status";
  }

  function mount(onDesktop) {
    const finish = template.content.firstElementChild.cloneNode(true);
    const original = new Map();
    function move(node, parent) {
      const marker = document.createComment("checkout");
      node.before(marker);
      original.set(node, marker);
      parent.append(node);
    }

    const agreement = onDesktop ? finish.querySelector(".checkout-finish-terms") : mobileTerms;
    mobileTerms.hidden = onDesktop;
    move(terms.closest(".terms-line"), agreement);
    move(status, agreement);
    status.setAttribute("role", "alert");
    terms.addEventListener("change", clearTermsError);
    if (onDesktop) {
      move(layout.querySelector(".checkout-final-total"), finish);
      move(layout.querySelector("[data-submit-order]"), finish);
      layout.append(finish);
    }

    for (const node of layout.querySelectorAll(
      "[data-summary-discount-line], [data-exit-discount-row], [data-summary-coupon-line], " +
      "[data-summary-coupon-box], [data-summary-loyalty-line], [data-summary-loyalty-box], [data-member-perks]"
    )) move(node, discounts);
    discounts.hidden = false;
    discounts.open = !!discounts.querySelector("[data-coupon-message].is-error");

    const reserve = new ResizeObserver(() => {
      root.style.setProperty("--checkout-finish-height", finish.offsetHeight + "px");
    });
    if (onDesktop) reserve.observe(finish);
    setExpanded(discounts.open);
    return () => {
      reserve.disconnect();
      root.style.removeProperty("--checkout-finish-height");
      terms.removeEventListener("change", clearTermsError);
      clearTermsError();
      status.removeAttribute("role");
      for (const [node, marker] of original) marker.replaceWith(node);
      discounts.open = false;
      discounts.hidden = true;
      mobileTerms.hidden = true;
      setExpanded(false);
      finish.remove();
    };
  }

  function sync() {
    const reviewing = layout.classList.contains("is-reviewing");
    if (release && (!reviewing || mountedDesktop !== desktop.matches)) {
      release();
      release = undefined;
    }
    if (reviewing && !release) {
      mountedDesktop = desktop.matches;
      release = mount(mountedDesktop);
    }
  }
  desktop.addEventListener("change", sync);
  return sync;
}
