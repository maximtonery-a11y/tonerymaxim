import { MAXIM_GUARANTEE_CURRENT, MAXIM_COMPATIBILITY_LABEL, MAXIM_WARRANTY, MAXIM_COMPATIBILITY_PATH, MAXIM_WARRANTY_PATH } from "./maxim-guarantee-copy.ts";

/** Links remain usable without JavaScript. The two conditions have separate destinations. */
export function maximBenefitLinks(version: unknown, surface: "detail" | "catalog", bundle = false): string {
  if (version !== MAXIM_GUARANTEE_CURRENT.version) return "";
  const link = (topic: "compatibility" | "warranty", href: string, label: string, last: string) =>
    `<a class="tm-maxim-benefit tm-maxim-benefit--${topic}" href="${href}" data-maxim-guarantee-open="${topic}" aria-label="${label} – podmienky"><span class="tm-maxim-benefit-mark" aria-hidden="true"></span><strong class="tm-maxim-benefit-copy">${label.slice(0, -last.length)}<span>${last}</span></strong><span class="tm-maxim-benefit-arrow" aria-hidden="true">›</span></a>`;
  return `<div class="tm-maxim-benefits tm-maxim-benefits--${surface}"${bundle ? " data-maxim-set" : ""} role="group" aria-label="Výhody MAXIM">${link("compatibility", MAXIM_COMPATIBILITY_PATH, MAXIM_COMPATIBILITY_LABEL, "kompatibility")}${link("warranty", MAXIM_WARRANTY_PATH, "MAXIM záruka " + MAXIM_WARRANTY, MAXIM_WARRANTY)}</div>`;
}
