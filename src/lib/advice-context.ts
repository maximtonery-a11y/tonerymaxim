import type { AdviceArticle } from "../data/advice.ts";

/** Scope follows the printer, not the cartridge's retail brand (toneryMAXIM). */
export function adviceBrand(slug: string): "HP" | "Brother" | "Xerox" | undefined {
  if (/^hp-|^aky-toner-do-hp-/.test(slug)) return "HP";
  if (/^brother-/.test(slug)) return "Brother";
  if (/^xerox-|^ako-zistit-region-tlaciarne-xerox$/.test(slug)) return "Xerox";
  return undefined;
}

export function adviceScope(slug: string): string | undefined {
  const brand = adviceBrand(slug);
  if (slug.startsWith("hp-plus-")) return "Len pre tlačiarne HP. Služba HP+ sa netýka tlačiarní Canon, Brother, Epson, Xerox ani iných značiek.";
  if (brand) return `Tento návod je určený pre uvedené modely tlačiarní ${brand}.`;
  if (slug === "toner-bez-cipu-no-chip-co-to-znamena") return "Návod platí iba pre kazety označené „bez čipu“, ktoré čip potrebujú. Hotové náplne s čipom ani výrobky, ktoré čip nepotrebujú, si takúto úpravu nevyžadujú.";
  if (slug === "aktualizacia-firmveru-a-kompatibilny-toner") return "Zmeny rozpoznávania kaziet sa týkajú len niektorých modelov a verzií firmvéru, nie všetkých tlačiarní ani všetkých kompatibilných náplní.";
  return undefined;
}

export function relatedAdvice(article: AdviceArticle, all: AdviceArticle[]): AdviceArticle[] {
  const brand = adviceBrand(article.slug);
  const candidates = all.filter(item => item.slug !== article.slug &&
    (!adviceBrand(item.slug) || adviceBrand(item.slug) === brand));
  const score = (item: AdviceArticle) =>
    (brand && adviceBrand(item.slug) === brand ? 8 : 0) +
    (item.category === article.category ? 4 : 0) +
    (article.links.some(link => link.href === `/poradna/${item.slug}`) ? 2 : 0);
  return candidates.filter(item => score(item) > 0).sort((a,b) => score(b) - score(a)).slice(0,3);
}
