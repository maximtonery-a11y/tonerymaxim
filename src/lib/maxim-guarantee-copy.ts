// Versioned customer-facing policy. Once a version has been offered, retain it
// unchanged for the corresponding orders and emails. No runtime configuration here.
export const MAXIM_GUARANTEE_V1 = {
  version: "maxim-36-v1",
  name: "MAXIM Garancia",
  path: "/garancia-kompatibility",
  warrantyMonths: 36,
  firstUseMonths: 12,
  replacementWorkdays: 10,
  provider: "Roman Babčan INkarus, Tajov 265, 976 34 Tajov, IČO 37 328 344",
  email: "info@tonerymaxim.sk",
} as const;
const policy = MAXIM_GUARANTEE_V1;
export const MAXIM_WARRANTY = `${policy.warrantyMonths} mesiacov`;
export const MAXIM_WARRANTY_LABEL = `MAXIM záruka ${MAXIM_WARRANTY}`;
export const MAXIM_GUARANTEE_SUMMARY = `Na označené nové kompatibilné náplne poskytujeme obchodnú záruku na vady ${MAXIM_WARRANTY} od doručenia. Pri prvom použití do ${policy.firstUseMonths} mesiacov zároveň garantujeme riešenie nekompatibility pre správne zvolený model tlačiarne.`;
export const MAXIM_GUARANTEE_REMEDY = `Oprávnenú vadu alebo nekompatibilitu vyriešime bezplatnou nápravou či výmenou vrátane potrebnej dopravy. Ak funkčnú náhradu nezabezpečíme do ${policy.replacementWorkdays} pracovných dní od prevzatia náplne, vrátime zaplatenú cenu dotknutej náplne.`;
export const MAXIM_CHIP_FACT = "Pri kompatibilnej kazete, pri ktorej je v detaile výslovne uvedená garancia aktuálnej verzie čipu, dodávateľ garantuje aktuálnu verziu čipu v čase predaja.";
export const MAXIM_CHIP_SUPPORT = "Po aktualizácii firmvéru preveríme dostupnosť vhodného čipu alebo funkčnej náhrady; nie každý čip je možné upraviť a nejde o bezpodmienečnú garanciu funkčnosti po všetkých budúcich aktualizáciách.";
export const MAXIM_PRINTER_SAFETY = "Správne zvolená kvalitná kompatibilná náplň spravidla tlačiareň nepoškodzuje, ale mechanická vada alebo nesprávny typ môžu spôsobiť problém. Ak máte podozrenie na poškodenie, náplň nepoužívajte a kontaktujte nás. Zákonné práva zostávajú zachované.";

export const MAXIM_GUARANTEE_SECTIONS = [
  { title: "Poskytovateľ, rozsah a trvanie", text: [
    `Poskytovateľ: ${policy.provider}, ${policy.email}. Garancia je dobrovoľný záväzok predávajúceho pre spotrebiteľov aj podnikateľov. Vzťahuje sa na nové kompatibilné náplne označené MAXIM garanciou pri kúpe prostredníctvom ToneryMAXIM.sk, objednané po jej aktivácii. Začína doručením konkrétnej náplne.`,
    MAXIM_GUARANTEE_SUMMARY,
    "Rozhoduje presný model tlačiarne, označenie kazety a kompatibilita uvedená v našej ponuke alebo potvrdená našou podporou. Nesprávne odporúčanie alebo chybný údaj z našej strany riešime v rámci garancie.",
  ] },
  { title: "Čo pokrýva", text: [
    "Predĺžená obchodná záruka pokrýva vady náplne, ktoré sa prejavia pri riadnom používaní počas jej platnosti (vrátane vady čipu, netesnosti alebo chybnej tlače spôsobenej vadou náplne), nie bežné spotrebovanie.",
    `Garancia prvého použitia do ${policy.firstUseMonths} mesiacov od doručenia pokrýva aj odmietnutie správne vybranej náplne pri prvom vložení vrátane zmeny firmvéru od nákupu. Pri neskoršej blokácii už používanej náplne preveríme možnosť nápravy a zákonné alebo dohodnuté nároky; negarantujeme funkčnosť po každej budúcej aktualizácii firmvéru.`,
    MAXIM_GUARANTEE_REMEDY,
    "Skladovú náhradu odošleme najbližší pracovný deň po dohode o výmene. Ak nie je možné zabezpečiť nápravu skôr, peniaze vrátime bez zbytočného odkladu po rozhodnutí. Iný produkt či doplatok len po dohode so zákazníkom. Pri zákonných nárokoch platí aj prípadná skoršia lehota alebo iný zákonný spôsob nápravy.",
  ] },
  { title: "Primerané podmienky a výnimky", text: [
    "Garancia nekryje vyčerpanie náplne, bežné opotrebovanie ani problém preukázateľne spôsobený nesprávnym skladovaním, manipuláciou alebo mechanickým poškodením zákazníkom. Deklarovaná výťažnosť sa posudzuje podľa metodiky a pokrytia; nejde o záruku presného počtu strán.",
    "Garancia kompatibility nekryje nesprávne vybraný model napriek správnym informáciám pri nákupe ani dodatočne aktivovaný nepodporovaný režim HP+; výnimka neplatí, ak sme náplň nesprávne odporučili. Náplne bez čipu, renovované náplne, originály, príslušenstvo a neoverené sady nie sú v tomto programe, pokiaľ pri nich výslovne nebola poskytnutá osobitná MAXIM garancia.",
    "Otvorenie obalu alebo prvé vyskúšanie garanciu samo osebe neruší. Nevyžadujeme pôvodný obal. Týmto nie je dotknutá zákonná zodpovednosť za vady ani prípadné nároky na náhradu škody.",
  ] },
  { title: "Ako garanciu uplatniť", text: [
    "Kontaktujte AI Tomáša, online reklamačný formulár bez registrácie (/reklamacia-online), e-mail info@tonerymaxim.sk alebo telefón +421 917 859 206 (pracovné dni 9:00–15:00). AI nie je povinným krokom reklamácie.",
    "Uveďte číslo objednávky alebo iný doklad o kúpe, presný model tlačiarne, označenie náplne a opis problému. Fotografia alebo verzia firmvéru môže pomôcť pri diagnostike, nie je všeobecnou podmienkou uplatnenia. Potrebnú dopravu pri oprávnenom nároku zabezpečíme na naše náklady po dohode.",
    "Na e-mail odpovieme najneskôr do 24 hodín. To nie je lehota na vyriešenie reklamácie. Ak máte podozrenie na poškodenie tlačiarne, náplň ďalej nepoužívajte.",
  ] },
  { title: "Zákonné práva", text: [
    "Táto obchodná záruka nijako nenahrádza, neobmedzuje ani nepodmieňuje práva spotrebiteľa voči predávajúcemu zo zákonnej zodpovednosti za vady, vrátane bezplatného odstránenia vady, výmeny, zľavy alebo odstúpenia za zákonných podmienok. Pri podnikateľských nákupoch zostávajú zachované dohodnuté a zákonné nároky.",
    "Rozhoduje verzia podmienok platná pri kúpe. Text podmienok a označenie dotknutých položiek sú súčasťou potvrdenia objednávky na trvanlivom médiu.",
  ] },
] as const;
export function maximGuaranteeText(version: unknown): string {
  if (version !== policy.version) return "";
  return [policy.name + " – podmienky (" + policy.version + ")", ...MAXIM_GUARANTEE_SECTIONS.flatMap(section => [section.title, ...section.text])].join("\n\n");
}


// Public catalogue prose can contain an explicit, stale generic warranty.
// Rewrite only warranty numbers adjoining the warranty label (including HTML
// label markup), never unrelated 24-month statements or manufacturer terms.
export function maximWarrantyCopy(value: string): string {
  return value
    .replace(/((?:MAXIM\s+)?záruk(?:a|y|e|u|ou)?\s*(?::|je|v trvaní)?\s*(?:<\/[^>]+>\s*)*)(?:24|36)\s*(?:mesiacov|mesiace|mesiac|mes\.?)/giu, (_m, label) => label + MAXIM_WARRANTY)
    .replace(/\b24[ -]mesačn(á|ej|ú|ou)\s+záruk/giu, (_m, ending) => '36-mesačn' + ending + ' záruk');
}
