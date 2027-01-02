// Versioned customer-facing policy. Once a version has been offered, retain it
// unchanged for the corresponding orders and emails. No runtime configuration here.
export const MAXIM_GUARANTEE_V1 = {
  version: "maxim-36-v1",
  name: "MAXIM Garancia kompatibility a predĺžená záruka 36 mesiacov",
  path: "/garancia-kompatibility",
  warrantyMonths: 36,
  firstUseMonths: 12,
  replacementWorkdays: 10,
  provider: "Roman Babčan INkarus, Tajov 265, 976 34 Tajov, IČO 37 328 344",
  email: "info@tonerymaxim.sk",
} as const;
export const MAXIM_GUARANTEE_V2 = { ...MAXIM_GUARANTEE_V1, version: "maxim-36-v2" } as const;
export const MAXIM_GUARANTEE_CURRENT = { ...MAXIM_GUARANTEE_V1, version: "maxim-36-v3" } as const;
const policy = MAXIM_GUARANTEE_CURRENT;
export function isMaximGuaranteeVersion(version: unknown): boolean {
  return version === MAXIM_GUARANTEE_V1.version || version === MAXIM_GUARANTEE_V2.version || version === policy.version;
}
export const MAXIM_WARRANTY = `${policy.warrantyMonths} mesiacov`;
export const MAXIM_COMPATIBILITY_LABEL = "MAXIM Garancia kompatibility";
export const MAXIM_WARRANTY_LABEL = `MAXIM predĺžená záruka ${MAXIM_WARRANTY}`;
export const MAXIM_PROGRAM_LABEL = `MAXIM Garancia kompatibility a predĺžená záruka ${MAXIM_WARRANTY}`;
export const MAXIM_COMPATIBILITY_PATH = policy.path + "#maxim-kompatibilita";
export const MAXIM_WARRANTY_PATH = policy.path + "#maxim-predlzena-zaruka";
export const MAXIM_COMPATIBILITY_CAPTION = `Prvé použitie do ${policy.firstUseMonths} mesiacov`;
export const MAXIM_WARRANTY_CAPTION = `${MAXIM_WARRANTY} na vady`;
// These are the same commitments in the product dialog, FAQ, terms and order document.
export const MAXIM_DEFECTS = `Na označené nové kompatibilné náplne poskytujeme vlastnú záruku na vady počas ${policy.warrantyMonths} mesiacov od doručenia, bez príplatku.`;
export const MAXIM_FIRST_USE = `Ak správne vybranú náplň tlačiareň pri prvom použití do ${policy.firstUseMonths} mesiacov od doručenia nerozpozná alebo odmietne, problém vyriešime aj vtedy, ak sa od kúpy zmenil firmvér.`;
export const MAXIM_FREE_REMEDY = "Pri oprávnenom nároku náplň bezplatne opravíme alebo vymeníme; potrebnú dopravu na reklamáciu aj späť hradíme my.";
export const MAXIM_REFUND = `Ak náplň neopravíme ani nezabezpečíme funkčnú náhradu do ${policy.replacementWorkdays} pracovných dní od jej prevzatia, bez zbytočného odkladu vrátime cenu, ktorú ste za ňu zaplatili.`;
export const MAXIM_SET_SCOPE = "Obe garancie platia aj na každú náplň z označenej kompatibilnej sady. Prvé použitie každej náplne posudzujeme samostatne, do 12 mesiacov od doručenia sady; záruka na vady trvá 36 mesiacov od doručenia sady.";
export const MAXIM_SET_REMEDY = "Ak je chybná len jedna náplň zo sady, môžete reklamovať iba túto náplň. Ostatné funkčné náplne nemusíte vracať, pokiaľ ich posúdenie nie je nevyhnutné na zistenie vady. Ak do 10 pracovných dní od prevzatia reklamovanej náplne nezabezpečíme opravu ani funkčnú náhradu, vrátime primeranú časť skutočne zaplatenej ceny sady zodpovedajúcu hodnote dotknutej náplne; ak vznikne právo na vrátenie celej sady, vrátime celú zaplatenú cenu. Priaznivejšie zákonné práva na nápravu, zľavu alebo odstúpenie od zmluvy zostávajú zachované.";
export const MAXIM_SET_SHORT = "Pri označenej sade platia obe garancie na každú náplň. Reklamovať môžete aj jediný chybný toner alebo atramentovú kazetu.";
export const MAXIM_GUARANTEE_SUMMARY = MAXIM_DEFECTS + " " + MAXIM_FIRST_USE + " " + MAXIM_SET_SHORT;
export const MAXIM_GUARANTEE_REMEDY = MAXIM_FREE_REMEDY + " " + MAXIM_REFUND;
export const MAXIM_DISPATCH_REPLACEMENT = "Po dohode o výmene odošleme náhradu, ktorú máme skladom, najbližší pracovný deň.";
export const MAXIM_NO_LIMITATION = "Obe výhody MAXIM sú navyše. Nijako neobmedzuje vaše zákonné práva pri vadách, vrátane práva na bezplatné riešenie od predávajúceho.";
export const MAXIM_DIALOG_NOTE = "Bežné spotrebovanie náplne nie je vada. Funkčnosť negarantujeme pri dodatočnej aktivácii nepodporovaného HP+ alebo pri blokácii už používanej náplne po neskoršej aktualizácii firmvéru. Zákonné práva zostávajú zachované.";
export const MAXIM_CHIP_FACT = "Pri kompatibilnej kazete, pri ktorej je v detaile výslovne uvedená garancia aktuálnej verzie čipu, dodávateľ garantuje aktuálnu verziu čipu v čase predaja.";
export const MAXIM_CHIP_SUPPORT = "Po aktualizácii firmvéru overíme, či je dostupný vhodný čip alebo náhradná kazeta. Ak sa problém prejaví pri prvom použití označenej náplne do 12 mesiacov od doručenia, platí MAXIM Garancia kompatibility podľa podmienok. Neskoršiu blokáciu už používanej náplne posúdime individuálne; nesľubujeme funkčnosť po každej aktualizácii.";
export const MAXIM_PRINTER_SAFETY = "Samotné použitie kompatibilnej náplne nie je dôkazom, že spôsobila poruchu tlačiarne. Dôležitý je presný model a správna montáž. Ak sa z kazety sype prášok, uniká atrament alebo máte podozrenie na poškodenie, náplň ďalej nepoužívajte a kontaktujte nás. Prípadné poškodenie posúdime podľa príčiny; vaše zákonné práva zostávajú zachované.";

export const MAXIM_GUARANTEE_SECTIONS_V1 = [
  { title: "Kto poskytuje záruku a na čo platí", text: [
    `Poskytovateľ: ${policy.provider}, ${policy.email}. Ide o dobrovoľnú záruku predávajúceho, nie výrobcu tlačiarne ani záruku životnosti náplne. Je bez príplatku pre spotrebiteľov aj podnikateľov. Obe výhody sa vzťahujú na nové kompatibilné náplne označené MAXIM garanciou kompatibility a predĺženou zárukou pri objednaní na ToneryMAXIM.sk od účinnosti programu. Rozhodujú údaje konkrétnej položky objednávky.`,
    MAXIM_DEFECTS,
    "Rozhoduje presný model tlačiarne, označenie kazety a kompatibilita uvedená v našej ponuke alebo potvrdená našou podporou. Ak sme vám odporučili nesprávnu náplň alebo uviedli chybnú kompatibilitu, nárok neodmietneme iba z dôvodu nesprávneho výberu.",
  ] },
  { id: "maxim-predlzena-zaruka", title: MAXIM_WARRANTY_LABEL + " – vady náplne", text: [
    "Kryje vady náplne, ktoré sa prejavia pri riadnom používaní počas prvých 36 mesiacov od jej doručenia. Napríklad chybný čip, únik tonerového prášku alebo atramentu či pruhy a iné chyby tlače, ak je ich príčinou vada náplne. Nekryje bežné spotrebovanie náplne.",
    "Vadu nám oznámte čo najskôr, najneskôr do dvoch mesiacov od jej zistenia. Ak sa vada prejaví pred uplynutím 36 mesiacov, môžete ju v tejto dvojmesačnej lehote oznámiť aj po skončení záruky. Rovnaké pravidlo platí pre oznámenie nekompatibility zistenej pri prvom použití do 12 mesiacov. Zákonné lehoty tým nie sú dotknuté.",
  ] },
  { id: "maxim-kompatibilita", title: MAXIM_COMPATIBILITY_LABEL + ` – prvé použitie do ${policy.firstUseMonths} mesiacov`, text: [
    MAXIM_FIRST_USE,
    "Garancia platí aj pri nákupe náplne do zásoby, ak ju prvýkrát vložíte do správnej tlačiarne do 12 mesiacov od doručenia. Ak už používanú náplň zablokuje až neskoršia aktualizácia, preveríme možnosť nápravy a vaše zákonné alebo dohodnuté nároky, ale nesľubujeme funkčnosť po každej budúcej aktualizácii.",
  ] },
  { title: "Výmena, oprava alebo vrátenie peňazí", text: [
    MAXIM_FREE_REMEDY,
    MAXIM_REFUND,
    MAXIM_DISPATCH_REPLACEMENT,
    "Spôsob nápravy dohodneme so zákazníkom pri zachovaní jeho zákonného práva výberu. Pri výmene sa MAXIM záruka neskráti: trvá najmenej do konca pôvodnej doby, prípadná dlhšia záruka na náhradu a zákonná zodpovednosť za vymenený tovar zostávajú zachované. Inú náplň alebo doplatok ponúkneme iba s jeho súhlasom. Ak zo zákona vyplýva priaznivejší spôsob nápravy alebo skoršia lehota, použije sa zákon. Desať pracovných dní je záväzok tejto dobrovoľnej garancie – nie zákonná lehota na reklamáciu.",
  ] },
  { title: "Čo garancia nepokrýva", text: [
    "Bežné spotrebovanie, opotrebenie a problém preukázateľne spôsobený nesprávnym skladovaním, manipuláciou alebo mechanickým poškodením zákazníkom nie sú vadou, ktorú kryje táto záruka. Výťažnosť je deklarovaná podľa testovacej metodiky; skutočný počet výtlačkov závisí od pokrytia a používania.",
    "Garancia kompatibility nepokrýva zákazníkom nesprávne zvolený model napriek správnym informáciám pri kúpe ani dodatočne aktivovaný nepodporovaný režim HP+. Výnimka sa neuplatní, ak sme náplň nesprávne odporučili. Náplne bez čipu, renovované náplne, originály, príslušenstvo a neoverené sady nie sú automaticky súčasťou programu.",
    "Otvorenie obalu alebo prvé vyskúšanie garanciu neruší. Pôvodný obal nie je podmienkou. Zárukou nie sú dotknuté zákonné nároky pri vadách ani nároky na náhradu škody.",
  ] },
  { title: "Ako garanciu uplatniť", text: [
    "Vadu nám môžete oznámiť online bez registrácie na https://www.tonerymaxim.sk/reklamacia-online, e-mailom na info@tonerymaxim.sk alebo písomne na adresu Roman Babčan INkarus, Tajov 265, 976 34 Tajov. Telefonická pomoc: +421 917 859 206 (pracovné dni 9:00–15:00). AI Tomáš vám môže poradiť, ale jeho využitie ani predchádzajúci telefonát nie sú podmienkou reklamácie.",
    "Uveďte doklad alebo číslo objednávky, presný model tlačiarne, označenie náplne a opis problému. Nákup možno preukázať aj iným hodnoverným spôsobom. Fotografia, výtlačok alebo verzia firmvéru pomôžu pri diagnostike, nie sú však povinné vo všetkých prípadoch. Pri oprávnenom nároku hradíme potrebnú prepravu; odporúčame vopred dohodnúť spôsob odoslania.",
    "Na e-mail odpovieme najneskôr do 24 hodín. To nie je lehota na vybavenie reklamácie. Ak z kazety uniká prášok či atrament alebo máte podozrenie na poškodenie tlačiarne, náplň ďalej nepoužívajte.",
  ] },
  { title: "Zákonné práva a záručný list", text: [
    MAXIM_NO_LIMITATION,
    "Spotrebiteľ má podľa Občianskeho zákonníka právo na bezplatnú nápravu vady od predávajúceho, prípadne zľavu alebo odstúpenie od zmluvy za zákonných podmienok. Pri podnikateľskom nákupe zostávajú zachované dohodnuté a zákonné nároky.",
    "Záručný list s označením dotknutých položiek a znením podmienok v slovenčine poskytujeme v e-mailovom potvrdení objednávky najneskôr pri dodaní. Platí znenie účinné pri kúpe; priaznivejšie podmienky z reklamy, ktoré neboli pred uzavretím zmluvy riadne zosúladené, zostávajú zachované.",
  ] },
] as const;
// V1 is preserved verbatim for previous purchase documents and deferred mail.
// V2 only adds protection for verified sets; all existing single-cassette terms stay.
export const MAXIM_GUARANTEE_SECTIONS_V2 = MAXIM_GUARANTEE_SECTIONS_V1.map((section,index) => ({
  ...section,
  text: index === 0 ? [...section.text, MAXIM_SET_SCOPE, "Označenie sady udeľujeme len vtedy, ak zloženie a kompatibilitu všetkých náplní vieme overiť a každá z nich spĺňa podmienky programu."]
    : index === 3 ? [...section.text, MAXIM_SET_REMEDY] : [...section.text],
}));
// V3 extends the same seller promise to complete compatible consumables
// that do not require a chip. Retain the exact old terms for V1/V2 orders.
export const MAXIM_READY_SCOPE = "Obe výhody platia aj na označené plne funkčné kompatibilné výrobky, ktoré čip nepotrebujú (napríklad niektoré tonery, optické valce a atramenty vo fľaši). Nevzťahujú sa na kazety dodávané bez potrebného čipu, ktoré vyžadujú jeho doplnenie alebo prenesenie.";
export const MAXIM_GUARANTEE_SECTIONS = MAXIM_GUARANTEE_SECTIONS_V2.map((section,index) => ({
  ...section,
  text: index === 0 ? [...section.text, MAXIM_READY_SCOPE, "Pojmom náplň v týchto podmienkach rozumieme aj každý ďalší označený kompatibilný spotrebný výrobok vrátane optického valca a atramentu vo fľaši. Použitie znamená riadnu montáž alebo doplnenie podľa návodu; bežný reset počítadla pri výmene valca nie je výmena čipu."]
    : index === 4 ? section.text.map(p => p.replace("Náplne bez čipu, renovované náplne, originály, príslušenstvo a neoverené sady nie sú automaticky súčasťou programu.", "Výrobky dodávané bez potrebného čipu, renovované náplne, originály a neoverené sady nie sú súčasťou programu. Plne funkčné označené kompatibilné výrobky, ktoré čip nepotrebujú, do programu patria."))
    : section.text,
}));
export function maximGuaranteeSections(version: unknown) {
  return version === MAXIM_GUARANTEE_V1.version ? MAXIM_GUARANTEE_SECTIONS_V1
    : version === MAXIM_GUARANTEE_V2.version ? MAXIM_GUARANTEE_SECTIONS_V2
    : version === policy.version ? MAXIM_GUARANTEE_SECTIONS : [];
}
export function maximGuaranteeText(version: unknown): string {
  if (!isMaximGuaranteeVersion(version)) return "";
  return [policy.name + " – podmienky (" + version + ")", ...maximGuaranteeSections(version).flatMap(section => [section.title, ...section.text])].join("\n\n");
}

// Public catalogue prose can contain an explicit, stale generic warranty.
// Rewrite only warranty numbers adjoining the warranty label (including HTML
// label markup), never unrelated 24-month statements or manufacturer terms.
export function maximWarrantyCopy(value: string): string {
  return value.split(/(?<=[.!?;])(?=\s|<)|(?=<\/(?:p|li|div|tr)>)/giu).map(part => {
    // Attributed third-party and statutory warranties must remain untouched, even
    // when the qualifier is before or after a duration.
    if (/(?:výrobc|dodávateľ|originál|zákonn|zodpovednosť za vady|manufacturer|supplier)/iu.test(part)) return part;
    return part
      .replace(/((?:MAXIM\s+)?záruk(?:a|y|e|u|ou)?\s*(?::|je|v trvaní)?\s*(?:<\/[^>]+>\s*)*)(?:24|36)\s*(?:mesiacov|mesiace|mesiac|mes\.?)/giu, (_m, label) => label + MAXIM_WARRANTY)
      .replace(/\b24[ -]mesačn(á|ej|ú|ou)\s+záruk/giu, (_m, ending) => '36-mesačn' + ending + ' záruk');
  }).join("");
}
