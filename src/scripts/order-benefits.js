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
  // Cart variant B: a separate date line, without changing any delivery calculation
  // or the wording used by the checkout and drawer.
  const writeArrival = (value) => {
    const node = root.querySelector("[data-arrival]");
    const date = root.classList?.contains("cart-variant-b") && /^Odhad doručenia (.+)$/.exec(value);
    if (!node || !date) { write("[data-arrival]", value); return; }
    if (node.textContent.replace(/\u00a0/g, " ") === value && node.querySelector(".cart-b-arrival-date")) return;
    const line = document.createElement("span");
    line.className = "cart-b-arrival-date";
    // Keep each day/month together even on the smallest mobile screen.
    line.textContent = date[1].replace(/(\d{1,2}\.) (\d{1,2}\.)/g, "$1\u00a0$2");
    node.replaceChildren(document.createTextNode("Odhad doručenia "), line);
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
      gap === 0 ? "Doprava zadarmo" : "Do dopravy zadarmo chýba " + format(gap);
    write("[data-freight]", shipping);
    write("[data-bar-freight]", !verified ? "Overujeme dopravu" : gap === 0 ? "Doprava zadarmo" : "Doprava od 2,90 €");
    write("[data-mobile-freight]", verified && !gap ? "Doprava 0 €." : "Box od 2,90 € · kuriér 3,90 € · zdarma od 29 € po zľavách.");
    write("[data-freight-cost]", !verified ? "Po overení zliav" : gap === 0 ? "Zadarmo" : "Box od 2,90 € · kuriér 3,90 €");
    refresh = () => {
      const info = orderWindow(cart, prepaid);
      if (root.classList?.contains("cart-bplus")) {
        strip.classList.toggle("cart-bplus-delayed", info.dispatch === "Odošleme po naskladnení");
      }
      write("[data-dispatch]", info.dispatch);
      write("[data-dispatch-info]", info.detail);
      write("[data-contact-dispatch]", info.dispatch);
      write("[data-contact-arrival]", prepaid && info.arrival === "Doručenie po odoslaní" ? info.option : info.arrival);
      writeArrival(prepaid && info.arrival === "Doručenie po odoslaní" ? info.option : info.arrival);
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


