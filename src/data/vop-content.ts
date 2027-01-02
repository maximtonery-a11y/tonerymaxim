import { MAXIM_GUARANTEE_CURRENT, MAXIM_GUARANTEE_V1, MAXIM_GUARANTEE_V2, maximGuaranteeSections, MAXIM_PROGRAM_LABEL } from "../lib/maxim-guarantee-copy.ts";

import { STATUTORY_DEFECTS, STATUTORY_CLAIM_DEADLINE } from "../lib/consumer-defects-copy.ts";

export const TERMS_BASE_VERSION = "vop-2027-01-v1";
export const TERMS_MAXIM_V1_VERSION = "vop-maxim-36-v1";
export const TERMS_MAXIM_V2_VERSION = "vop-maxim-36-v2";
export const TERMS_MAXIM_VERSION = "vop-maxim-36-v3";
export const TERMS_LEGACY_PDF = "legal/vop-2026-07-09.pdf";
export function termsVersion(maximActive: boolean) { return maximActive ? TERMS_MAXIM_VERSION : TERMS_BASE_VERSION; }
export function termsPdfPath(version: unknown) {
  return version === TERMS_MAXIM_VERSION || version === TERMS_MAXIM_V2_VERSION || version === TERMS_MAXIM_V1_VERSION ? "legal/" + version + ".pdf"
    : version === TERMS_BASE_VERSION ? "legal/" + TERMS_BASE_VERSION + ".pdf" : TERMS_LEGACY_PDF;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const baseSections = [
  {
    "id": "clanok-1",
    "title": "Článok I. Predávajúci a pojmy",
    "html": "<p>Predávajúcim a prevádzkovateľom e-shopu je Roman Babčan INkarus, Tajov 265, 976 34 Tajov, IČO: 37 328 344, DIČ: 1020059920, IČ DPH: SK1020059920, e-mail: <a href=\"mailto:info@tonerymaxim.sk\">info@tonerymaxim.sk</a>, telefón: <a href=\"tel:+421917859206\">+421 917 859 206</a> (pracovné dni 9:00–15:00).</p><p>E-shop je dostupný na www.tonerymaxim.sk. Spotrebiteľ je fyzická osoba, ktorá pri zmluve nekoná v rámci podnikania, povolania alebo zamestnania. Na podnikateľský nákup sa ustanovenia výslovne určené spotrebiteľom nepoužijú.</p><p>Zmluva sa uzatvára v slovenskom jazyku. Objednávku a súvisiacu dokumentáciu uchovávame v elektronickej podobe; registrovaný zákazník vidí objednávky vo svojom účte a potvrdenie dostane e-mailom.</p>"
  },
  {
    "id": "clanok-2",
    "title": "Článok II. Cena",
    "html": "<ul><li>Všetky uvádzané ceny pri tovare sú konečné a vrátane DPH.</li><li>Predávajúci je viazaný cenou uvedenou na stránke e-shopu v momente vytvorenia objednávky.</li><li>Ak sa pri tovare vyskytne zjavná technická chyba v cene, predávajúci kupujúceho bezodkladne kontaktuje.</li></ul>"
  },
  {
    "id": "clanok-3",
    "title": "Článok III. Objednávka a uzatvorenie zmluvy",
    "html": "<p>Pred odoslaním objednávky môžete skontrolovať a opraviť tovar, množstvo, kontakt, adresu, dopravu, platbu, zľavy a konečnú cenu. Objednávku odošlete tlačidlom „Objednať s povinnosťou platby“, čím výslovne potvrdzujete povinnosť zaplatiť.</p><p>Automatický e-mail potvrdzuje doručenie objednávky do systému. Kúpna zmluva vzniká naším následným potvrdením prijatia objednávky na vybavenie, prípadne expedíciou alebo iným výslovným prijatím. Ak objednávku nemožno splniť, kontaktujeme vás; prijatú platbu za nevybavenú časť vrátime bez zbytočného odkladu.</p><p>Podmienkou nákupu nie je registrácia. Údaje musia byť úplné a pravdivé. V prípade objektívnej chyby ceny alebo dostupnosti vás pred prijatím objednávky požiadame o potvrdenie opravených podmienok; bez vášho súhlasu objednávku za zmenených podmienok nevybavíme.</p>"
  },
  {
    "id": "clanok-4",
    "title": "Článok IV. Platobné podmienky",
    "html": "<p>Za tovar je možné platiť týmito spôsobmi:</p><ul><li>online platba GoPay – 0 €,</li><li>dobierka – 1,20 € s DPH,</li><li>platba prevodným príkazom vopred – 0 €,</li><li>prevodný príkaz pre štátne organizácie, školy, obce, mestá a firmy – 0 €.</li></ul><p>Pri platbe prevodom je objednávka expedovaná po prijatí úhrady, ak nebolo dohodnuté inak.</p>"
  },
  {
    "id": "clanok-5",
    "title": "Článok V. Dodacie podmienky",
    "html": "<p>Tovar skladom objednaný v pracovný deň do 15:00 expedujeme spravidla v ten deň, inak najbližší pracovný deň. Pri platbe prevodom sa príprava začína po pripísaní úhrady. Údaj o expedícii nie je garantovaným časom doručenia; bežné doručenie DPD alebo GLS je 1–2 pracovné dni od prevzatia zásielky.</p><p>Ak tovar nie je skladom alebo objednávku nemožno odoslať v oznámenom termíne, bezodkladne vás informujeme. Čiastočné plnenie vykonáme len po dohode, ak by vám spôsobilo ďalší náklad alebo podstatnú nevýhodu.</p><p>Daňový doklad zašleme elektronicky alebo s tovarom. Nebezpečenstvo škody pri spotrebiteľskom nákupe prechádza prevzatím tovaru od dopravcu; tým nie sú dotknuté zákonné výnimky pri dopravcovi zvolenom spotrebiteľom mimo našej ponuky.</p>"
  },
  {
    "id": "clanok-6",
    "title": "Článok VI. Poplatky za dopravu a platbu",
    "html": "<p>Doprava a platba sa účtujú podľa voľby a konečného súhrnu v pokladni.</p><h3>Doprava</h3><ul><li>Kuriér GLS alebo DPD – 3,90 € s DPH.</li><li>GLS ParcelShop/Balíkomat – 2,90 € s DPH.</li><li>DPD Pickup alebo DPD Pickup Box – 2,90 € s DPH.</li><li>Doprava pri hodnote tovaru po zľavách najmenej 29 € s DPH – 0 €.</li></ul><h3>Platba</h3><ul><li>Online GoPay – 0 €.</li><li>Dobierka – 1,20 € s DPH.</li><li>Prevod vopred – 0 €.</li><li>Prevod pre schválené organizácie a firmy – 0 €, po individuálnej dohode podmienok.</li></ul><p>Pri prevode použite IBAN SK62 0200 0000 0032 9932 3851, majiteľ účtu Roman Babčan INkarus, a číslo objednávky ako variabilný symbol. Podrobnosti sú na stránke <a href=\"/doprava-a-platba\">Doprava a platba</a>.</p>"
  },
  {
    "id": "clanok-7",
    "title": "Článok VII. Prevod vlastníckeho práva",
    "html": "<p>Vlastnícke právo k tovaru prechádza na kupujúceho momentom prevzatia tovaru, ak bol tovar riadne zaplatený.</p>"
  },
  {
    "id": "clanok-8",
    "title": "Článok VIII. Storno objednávky",
    "html": "<p>Kupujúci môže požiadať o storno objednávky pred jej expedíciou. Ak už bola objednávka odovzdaná dopravcovi, postupuje sa podľa pravidiel pre odstúpenie od zmluvy alebo vrátenie tovaru.</p>"
  },
  {
    "id": "clanok-9",
    "title": "Článok IX. Právo spotrebiteľa odstúpiť od zmluvy",
    "html": "<p>Spotrebiteľ môže bez uvedenia dôvodu odstúpiť do 14 dní od prevzatia tovaru. Oznámenie stačí odoslať v posledný deň lehoty. Odstúpenie môžete podať aj prostredníctvom <a href=\"/odstupenie-od-zmluvy\">online funkcie na odstúpenie od zmluvy</a>; bezodkladne vám potvrdíme jeho prijatie na trvanlivom médiu vrátane obsahu, dátumu a času odoslania. Tovar potom odošle najneskôr do 14 dní; priamy náklad na vrátenie znáša spotrebiteľ.</p><p>Vrátime prijaté platby vrátane ceny najlacnejšieho bežného dodania do 14 dní od oznámenia, rovnakým spôsobom platby, ak sa nedohodneme inak. Vrátenie môžeme zadržať do prijatia tovaru alebo preukázania jeho odoslania. Spotrebiteľ zodpovedá iba za zníženie hodnoty spôsobené zaobchádzaním nad rámec potrebný na zistenie vlastností a funkčnosti.</p><p>Odstúpenie, postup, zákonné výnimky a formulár sú na stránke <a href=\"/odstupenie-od-zmluvy\">Odstúpenie od zmluvy</a>. Zásielku neposielajte na dobierku.</p>"
  },
  {
    "id": "clanok-10",
    "title": "Článok X. Práva a povinnosti zmluvných strán",
    "html": "<p>Kupujúci je povinný prevziať objednaný tovar, zaplatiť dohodnutú cenu a pri prevzatí skontrolovať neporušenosť obalu.</p><p>Predávajúci je povinný dodať tovar v objednanom množstve, kvalite a za cenu potvrdenú v objednávke, prípadne informovať kupujúceho o zmenách dostupnosti.</p>"
  },
  {
    "id": "clanok-11",
    "title": "Článok XI. Ochrana osobných údajov",
    "html": "<p>Osobné údaje sú spracúvané v súlade s pravidlami ochrany osobných údajov a GDPR. Podrobné informácie sú uvedené na stránke <a href=\"/ochrana-osobnych-udajov\">Ochrana osobných údajov</a>.</p><p>Predávajúci spracúva osobné údaje najmä na účely vybavenia objednávky, doručenia tovaru, účtovníctva, zákazníckej podpory a plnenia zákonných povinností.</p>"
  },
  {
    "id": "clanok-12",
    "title": "Článok XII. Náhrada škody pri neprevzatí tovaru",
    "html": "<p>Ak kupujúci neprevezme objednaný tovar bez predchádzajúceho storna alebo odstúpenia od zmluvy, predávajúcemu môžu vzniknúť náklady spojené s dopravou, balením a administráciou objednávky.</p><p>Predávajúci má právo posúdiť uplatnenie náhrady škody individuálne podľa konkrétneho prípadu.</p>"
  },
  {
    "id": "clanok-13",
    "title": "Článok XIII. Záverečné ustanovenia a mimosúdne riešenie",
    "html": "<p>Pre objednávku platí znenie podmienok účinné pri jej odoslaní. Zmena podmienok nemá spätný účinok. Uplatnenie slovenského práva nezbavuje spotrebiteľa ochrany kogentných predpisov štátu jeho obvyklého pobytu, ak sa uplatnia.</p><p>Ak nie ste spokojný so spôsobom vybavenia žiadosti o nápravu alebo sme ju zamietli, môžete podať návrh na alternatívne riešenie sporu príslušnému subjektu; najmä Slovenskej obchodnej inšpekcii, Bajkalská 21/A, P. O. BOX 29, 827 99 Bratislava, <a href=\"https://www.soi.sk/alternativne-riesenie-spotrebitelskych-sporov\" rel=\"external\">soi.sk</a>, alebo inému subjektu zapísanému v zozname Ministerstva hospodárstva SR. Tým nie je dotknuté právo obrátiť sa na súd.</p><p class=\"legal-note\">Európska platforma ODR bola ukončená 20. júla 2025; preto na ňu neuvádzame nefunkčný odkaz.</p><div class=\"legal-contact-box\"><strong>Kontakt predávajúceho</strong><span>Roman Babčan INkarus</span><span>Tajov 265, 976 34 Tajov</span><span>IČO: 37 328 344 · DIČ: 1020059920 · IČ DPH: SK1020059920</span><a href=\"mailto:info@tonerymaxim.sk\">info@tonerymaxim.sk</a><a href=\"tel:+421917859206\">+421 917 859 206</a><span>Pracovné dni 9:00–15:00</span></div>"
  }
];

const claims = { id:"clanok-10a", title:"Článok X.A. Zodpovednosť za vady a reklamácia", html: [...STATUTORY_DEFECTS, STATUTORY_CLAIM_DEADLINE].map(p => "<p>" + esc(p) + "</p>").join("") + '<p>Postup uplatnenia vady je uvedený v <a href="/reklamacie">reklamačných podmienkach</a>; vadu môžete oznámiť aj prostredníctvom <a href="/reklamacia-online">online formulára</a>. <a href="/legal/eu-zakonna-zaruka-sk.webp">Oficiálne oznámenie EÚ o zákonnej záruke</a>.</p>' };
const maximSection = (version: string) => ({ id:"maxim-garancia", title: MAXIM_PROGRAM_LABEL, html: maximGuaranteeSections(version).map(s => "<h3>" + esc(s.title) + "</h3>" + s.text.map(p=>"<p>"+esc(p)+"</p>").join("")).join("") + '<p><a href="'+MAXIM_GUARANTEE_CURRENT.path+'">Samostatné podmienky MAXIM Garancie</a>. Verzia: '+version+'.</p>' });

export function termsSections(active: boolean, version = termsVersion(active)) {
  return [...baseSections.slice(0,10), claims, ...(active ? [maximSection(version === TERMS_MAXIM_V1_VERSION ? MAXIM_GUARANTEE_V1.version : version === TERMS_MAXIM_V2_VERSION ? MAXIM_GUARANTEE_V2.version : MAXIM_GUARANTEE_CURRENT.version)] : []), ...baseSections.slice(10)];
}
export function termsVersionNote(active: boolean, version = termsVersion(active)) {
  return active ? "Verzia " + version + ". MAXIM garancia platí až od jej aktivácie, len na označené položky pri nákupe. Na staršie objednávky sa nevzťahuje spätne."
    : "Verzia " + TERMS_BASE_VERSION + ". Aktualizované znenie obchodných podmienok. Pri uzavretej objednávke platí znenie účinné pri jej odoslaní.";
}
