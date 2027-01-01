import { MAXIM_GUARANTEE_CURRENT, MAXIM_COMPATIBILITY_LABEL, MAXIM_WARRANTY_LABEL, MAXIM_COMPATIBILITY_PATH, MAXIM_WARRANTY_PATH, MAXIM_COMPATIBILITY_CAPTION, MAXIM_WARRANTY_CAPTION } from "./maxim-guarantee-copy.ts";

/** Two distinct promises, same eligibility and version in both render paths. */
export function maximBenefitLinks(version: unknown, surface: "detail" | "catalog"): string {
  if (version !== MAXIM_GUARANTEE_CURRENT.version) return "";
  const link = (topic: "compatibility" | "warranty", href: string, label: string, title: string, caption: string) =>
    `<a class="tm-maxim-benefit tm-maxim-benefit--${topic}" href="${href}"${surface === "detail" ? ` data-maxim-guarantee-open="${topic}"` : ""} aria-label="${label} – podmienky"><span class="tm-maxim-benefit-mark" aria-hidden="true">✓</span><span class="tm-maxim-benefit-copy"><strong>${title}</strong><small>${caption}</small></span><span class="tm-maxim-benefit-arrow" aria-hidden="true">›</span></a>`;
  return `<div class="tm-maxim-benefits tm-maxim-benefits--${surface}" aria-label="Výhody MAXIM">${link("compatibility", MAXIM_COMPATIBILITY_PATH, MAXIM_COMPATIBILITY_LABEL, MAXIM_COMPATIBILITY_LABEL, MAXIM_COMPATIBILITY_CAPTION)}${link("warranty", MAXIM_WARRANTY_PATH, MAXIM_WARRANTY_LABEL, "MAXIM predĺžená záruka", MAXIM_WARRANTY_CAPTION)}</div>`;
}
