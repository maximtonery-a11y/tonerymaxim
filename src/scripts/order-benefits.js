import { shippingWindow } from "./dispatch-message.js";
import { isAvailableNow, ORDER_DELIVERY_LABEL } from "../lib/product-availability.ts";
import { isPaperRewardCartItem } from "./paper-reward-cart.js";

// Presentation only. Never infer the delivery day from just the first item.
export function orderWindow(cart, prepaid, date = new Date()) {
  const goods = cart.filter(item => !isPaperRewardCartItem(item));
  const allReady = goods.length && goods.every(item =>
    isAvailableNow(item) && (!Number(item.stock_quantity) || Number(item.qty) <= Number(item.stock_quantity)));
  if (!allReady) return {
    dispatch: "Odošleme po naskladnení",
    detail: prepaid ? "Po skompletizovaní a prijatí platby" : "Všetky položky odošleme spolu",
    arrival: ORDER_DELIVERY_LABEL, option: "Odhad 3–10 pracovných dní",
  };
  if (prepaid) return {
    dispatch: "Odošleme po prijatí platby", detail: "Tovar je skladom",
    arrival: "Doručenie po odoslaní", option: "1–2 pracovné dni od odoslania",
  };
  const { title, detail, eta } = shippingWindow(date);
  return {
    dispatch: title + (title.includes("dnes") ? "" : " " + detail),
    detail: title.includes("dnes") ? detail.charAt(0).toUpperCase() + detail.slice(1) : "Všetko skladom",
    arrival: eta, option: eta.replace("Odhad doručenia", "Odhad"),
  };
}

export function orderBenefits(root, format) {
  const strip = root?.querySelector("[data-order-perks]");
  if (!strip) return () => {};
  const write = (selector, value) => {
    const node = root.querySelector(selector);
    if (node && node.textContent !== value) node.textContent = value;
  };
  // Keep the readable text for the review step, and let the two parts wrap
  // independently. A date or a compact date range is one typographic unit.
  const writeDate = (selector, label, value) => {
    const node = root.querySelector(selector);
    if (!node) return;
    const text = value.replace(/(\d{1,2}\. \d{1,2}\.)(?: – \d{1,2}\. \d{1,2}\.)?/g,
      date => date.replaceAll(" ", "\u00a0")).replace(/^(v|vo) /, "$1\u00a0");
    if (node.textContent === label + " " + text) return;
    const caption = document.createElement("span");
    caption.textContent = label + " ";
    const timing = document.createElement("span");
    timing.className = "order-date";
    timing.textContent = text;
    node.replaceChildren(caption, timing);
  };
  let refresh;
  const tick = () => refresh?.();
  window.setInterval(tick, 60000);
  document.addEventListener("visibilitychange", tick);
  return (cart, totals, verified, loyalty, payment, paidTotal) => {
    strip.hidden = !cart.length;
    refresh = undefined;
    if (!cart.length) return;
    const prepaid = payment === "bank_prepaid";
    const { subtotal, total, missingForFreeShipping: gap } = totals;
    const shipping = !verified ? "Doprava podľa sumy po zľavách" :
      gap === 0 ? "Doprava zadarmo" : "Do dopravy zadarmo chýba " + format(gap).replace(/ (?=€)/, "\u00a0");
    write("[data-freight]", shipping);
    write("[data-bar-freight]", !verified ? "Overujeme dopravu" : gap === 0 ? "Doprava zadarmo" : "Doprava od 2,90 €");
    write("[data-mobile-freight]", verified && !gap ? "Doprava 0 €." : "Box od 2,90 € · kuriér 3,90 € · zdarma od 29 € po zľavách.");
    write("[data-freight-cost]", !verified ? "Po overení zliav" : gap === 0 ? "Zadarmo" : "Box od 2,90 € · kuriér 3,90 €");
    refresh = () => {
      const info = orderWindow(cart, prepaid);
      const delayed = info.dispatch === "Odošleme po naskladnení";
      const arrival = prepaid && !delayed ? info.option : info.arrival;
      strip.classList.toggle("cart-bplus-delayed", delayed);
      writeDate("[data-dispatch]", "Odošleme", info.dispatch.replace(/^Odošleme /, ""));
      write("[data-dispatch-info]", delayed || info.dispatch.endsWith("dnes") ? info.detail : "");
      write("[data-contact-dispatch]", info.dispatch);
      write("[data-contact-arrival]", arrival);
      writeDate("[data-arrival]", "Odhad doručenia", arrival.replace(/^(Odhad doručenia|Predpokladané dodanie) /, ""));
      write("[data-order-eta]", prepaid ? info.dispatch : info.arrival);
      root.querySelectorAll('input[name="shipping"]').forEach(input => {
        const small = input.closest("label")?.querySelector("small:not([data-shipping-description])");
        if (small && small.textContent !== info.option) small.textContent = info.option;
      });
    };
    refresh();
    const saved = Math.round((subtotal - total) * 100) / 100;
    root.querySelectorAll("[data-order-saving]").forEach(node => {
      node.hidden = !verified || saved <= 0;
      if (!node.hidden && root.classList?.contains("cart-bplus")) {
        // Split the already verified amount for emphasis; preserve text and arithmetic.
        const label = document.createElement("span");
        label.textContent = "Na tovare ušetríte ";
        const amount = document.createElement("strong");
        amount.textContent = format(saved);
        node.replaceChildren(label, amount);
      } else {
        node.textContent = !node.hidden ? "Na tovare ušetríte " + format(saved) : "";
      }
    });
    root.querySelectorAll("[data-guest-perks]").forEach(node => {
      node.hidden = !verified || loyalty.ok;
    });
    const member = root.querySelector("[data-member-perks]");
    if (member) {
      member.hidden = !verified || !loyalty.ok;
      if (!member.hidden) {
        const points = Math.floor(Math.round((paidTotal ?? total) * 100) / 100);
        write("[data-balance]", "Stav bodov " + loyalty.points + (loyalty.discountValue > 0 ? " · " + format(loyalty.discountValue) : " · zľava od 20 bodov"));
        const unit = points === 1 ? "bod" : points >= 2 && points <= 4 ? "body" : "bodov";
        write("[data-earned]", (payment ? "Odhad za objednávku" : "Odhad za tovar") + " · " + points + " " + unit);
      }
    }
  };
}


