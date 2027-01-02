export type AdviceCategorySlug =
  | "vyber-naplne"
  | "typy-naplni"
  | "podla-znacky"
  | "riesenie-problemov"
  | "cipy-firmware"
  | "naklady-vytaznost"
  | "udrzba-bezpecnost";

export type AdviceCategory = {
  slug: AdviceCategorySlug;
  name: string;
  shortName: string;
  description: string;
  question: string;
};

export const adviceCategories: AdviceCategory[] = [
  { slug: "vyber-naplne", name: "Výber správnej náplne", shortName: "Výber náplne", description: "Presný model tlačiarne, označenie kazety, fotografia štítku a výber atramentu.", question: "Ako vybrať správny toner alebo atrament bez rizika zámeny?" },
  { slug: "typy-naplni", name: "Kompatibilné, originálne a renovované náplne", shortName: "Typy náplní", description: "Výhody jednotlivých možností, kvalita a pomoc pri výbere.", question: "Ktorý typ náplne sa oplatí pre vašu tlačiareň?" },
  { slug: "podla-znacky", name: "Návody podľa značky tlačiarne", shortName: "Podľa značky", description: "Výber náplní pre Canon, HP, Brother a Xerox podľa konkrétnych radov a modelov.", question: "Ako vybrať správnu náplň pre svoju tlačiareň?" },
  { slug: "riesenie-problemov", name: "Riešenie problémov s tlačou", shortName: "Problémy s tlačou", description: "Diagnostické postupy pri hláseniach kazety, bledej tlači, pruhoch, bodkách a ďalších chybách výtlačku.", question: "Čo skontrolovať skôr, než vymeníte toner alebo zavoláte servis?" },
  { slug: "cipy-firmware", name: "Čipy, firmvér a rozpoznanie kazety", shortName: "Čipy a firmvér", description: "No chip kazety, ukazovateľ stavu, politika kaziet a vplyv aktualizácií firmvéru na alternatívne náplne.", question: "Prečo tlačiareň kazetu nerozpozná a akú úlohu má čip?" },
  { slug: "naklady-vytaznost", name: "Náklady, kapacita a výťažnosť", shortName: "Náklady a výťažnosť", description: "Cena za stranu, ISO výťažnosť, štandardné a XL kazety aj rozdiel medzi deklarovanou a reálnou kapacitou.", question: "Ako porovnať kazety podľa skutočných nákladov na tlač?" },
  { slug: "udrzba-bezpecnost", name: "Údržba, skladovanie a bezpečnosť", shortName: "Údržba a bezpečnosť", description: "Bezpečná výmena, čistenie, skladovanie, preprava a ekologické odovzdanie spotrebného materiálu.", question: "Ako predĺžiť životnosť tlačiarne a manipulovať s tonerom bezpečne?" },
];

export function findAdviceCategory(slug: unknown): AdviceCategory | undefined {
  const key = String(slug || "").trim().toLowerCase();
  return adviceCategories.find((category) => category.slug === key);
}
