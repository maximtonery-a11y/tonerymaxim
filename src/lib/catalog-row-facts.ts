import { shippingWindow } from "../scripts/dispatch-message.js";
import { grossVatParts } from "./checkout-vat.ts";

const decimal = new Intl.NumberFormat("sk-SK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateLabel = (iso: string) => {
  const [y,m,d] = iso.split("-").map(Number);
  return `${d}. ${m}. ${y}`;
};
export function catalogDelivery(stocked: boolean, date = new Date()) {
  if (!stocked) return { title:"3–10 pracovných dní", detail:"", estimate:"3–10 pracovných dní" };
  const window = shippingWindow(date);
  return { title:window.title, detail:window.detail, estimate:`${dateLabel(window.arrivalFrom)} – ${dateLabel(window.arrivalTo)}` };
}
export function netCatalogPrice(value: unknown) {
  const number=Number(value);
  return Number.isFinite(number) && number>0 ? grossVatParts(number).net : null;
}
export function pageCostFacts(price: unknown, pages: number) {
  const value=Number(price);
  if (!Number.isFinite(value)||value<=0||!Number.isFinite(pages)||pages<=0) return null;
  const perPage=100*value/pages;
  // Avoid rounding a real positive cost to zero.
  return { unit:`${decimal.format(1000*value/pages)} € / 1 000 strán`, cents:perPage<0.005?"Menej ako 0,01 centa za stranu":`${decimal.format(perPage)} centa za stranu` };
}
