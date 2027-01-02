import { STATUTORY_DEFECT_TERM, STATUTORY_FIRST_REPAIR, STATUTORY_NOTICE, STATUTORY_CLAIM_DEADLINE } from "../lib/consumer-defects-copy.ts";
import { MAXIM_GUARANTEE_ACTIVE } from "../lib/maxim-guarantee.ts";
import { MAXIM_GUARANTEE_CURRENT as maxim, MAXIM_GUARANTEE_SUMMARY, MAXIM_GUARANTEE_REMEDY, MAXIM_SET_REMEDY, MAXIM_READY_SCOPE, MAXIM_PROGRAM_LABEL } from "../lib/maxim-guarantee-copy.ts";
import { MAXIM_PRINTER_SAFETY } from "../lib/maxim-guarantee-copy.ts";
import { xeroxRegionAdvice, XEROX_REGION_SLUG, XEROX_IDENTIFY_SLUG, XEROX_ERROR_SLUG } from './xerox-region-advice.ts';
import { STORE_SERVICES } from '../lib/store-services.ts';

const phoneSupport = 'Telefonicky sme vám k dispozícii v pracovné dni od 9:00 do 15:00 na čísle +421 917 859 206.';
const emailSupport = 'Napísať nám môžete kedykoľvek na info@tonerymaxim.sk. ' + STORE_SERVICES.email;

export type AiKnowledgeItem = {
  id: string;
  intent: string;
  title: string;
  triggers: string[];
  answer: string[];
  priority?: number;
};

export const AI_CONTACT_FALLBACK = [
  'Mrzí ma, ale momentálne vám neviem správne pomôcť s vaším problémom.',
  phoneSupport + ' ' + emailSupport,
];

export const aiKnowledge: AiKnowledgeItem[] = [
  ...(MAXIM_GUARANTEE_ACTIVE ? [{
    id: 'maxim-garancia', intent: 'claim', title: MAXIM_PROGRAM_LABEL, priority: 185,
    triggers: ['maxim garancia', '36 mesiacov zaruka', 'trojrocna zaruka', 'predlzena zaruka', 'garancia kompatibility', 'zaruka na toner', 'zaruka na napln', 'garancia sady', 'zaruka na sadu', 'reklamacia sady', 'chybny toner zo sady', 'reklamovat jeden toner zo sady'],
    answer: [MAXIM_GUARANTEE_SUMMARY, MAXIM_GUARANTEE_REMEDY, MAXIM_SET_REMEDY, MAXIM_READY_SCOPE, 'Platí iba pre označené náplne a objednávky po aktivácii programu. Pri konkrétnom produkte skontrolujte označenie, pri staršej objednávke podmienky z potvrdenia. Zákonné práva zostávajú nedotknuté.', 'Úplné podmienky: https://www.tonerymaxim.sk' + maxim.path],
  }] : []),
  {
    id: 'xerox-region', intent: 'compatibility', title: 'Xerox – východná a západná norma (EEU / WEU)', priority: 125,
    triggers: ['vychodna norma', 'zapadna norma', 'xerox eeu', 'xerox weu', 'region tlaciarne xerox', 'region tonera xerox', 'regionalizacia xerox', 'vychodny a zapadny toner'],
    answer: [
      xeroxRegionAdvice.find(a => a.slug === XEROX_REGION_SLUG)!.answer,
      xeroxRegionAdvice.find(a => a.slug === XEROX_IDENTIFY_SLUG)!.answer,
      'Ak máte iba model, krajinu nákupu, štartovaciu alebo spoločnú kazetu, región nemusí byť potvrdený. Ponuku overte podľa konkrétneho OEM kódu; chýbajúci variant neznamená, že je dostupná iná regionálna náhrada.',
    ],
  },
  {
    id: 'xerox-region-error', intent: 'diagnostic', title: 'Xerox – chyba regiónu kazety', priority: 126,
    triggers: ['xerox chyba regionu', 'xerox chyba 42', 'xerox region mismatch', 'xerox nespravny region', 'xerox nerozpoznava toner', 'xerox invalid cartridge'],
    answer: [xeroxRegionAdvice.find(a => a.slug === XEROX_ERROR_SLUG)!.answer,
      'Napíšte presný model Xerox, úplné označenie funkčnej a novej kazety a celé chybové hlásenie. Číslo regiónu sa nesmie automaticky použiť ako OEM kód.'],
  },
  {
    id: 'hp-plus-nastavenie', intent: 'compatibility', title: 'HP+ a nastavenia pre kompatibilné tonery', priority: 120,
    triggers: ['co je hp+', 'co znamena hp+', 'ako vypnut hp+', 'aktivovane hp+', 'cartridge policy', 'authorized hp cartridge policy', 'cartridge protection', 'kontrola originality hp', 'ochrana kaziet hp'],
    answer: [
      'Ak máte tlačiareň HP bez aktívneho HP+, môžete používať vhodné kompatibilné náplne podľa konkrétneho modelu a jeho nastavení. HP+ sa netýka iných značiek tlačiarní.',
      'Aktivované HP+ vyžaduje originálne kazety HP počas životnosti tlačiarne. Vypnutie Cartridge Policy alebo Cartridge Protection túto podmienku nezruší.',
      'Pri tlačiarni HP bez HP+, ak model tieto voľby vyžaduje, nastavte dostupnú Cartridge Policy (politiku originálnych kaziet) aj Cartridge Protection (ochranu kaziet) na Vypnuté. Ak model ponúka Notify, môžete automatickú inštaláciu firmvéru nahradiť upozorneniami a o inštalácii rozhodovať manuálne po overení čipu. Pravidelne kontrolujte bezpečnostné opravy.',
      'Nie každý model ponúka všetky voľby. Tieto nastavenia nevypínajú dynamické zabezpečenie a samotné nezaručia funkčnosť nesprávnej kazety alebo nepodporovaného čipu. Podrobný postup nájdete v návode v odkazoch nižšie.',
    ],
  },
  {
    id: 'sortiment-prehlad', intent: 'support', title: 'Čo predáva ToneryMAXIM', priority: 190,
    triggers: ['co predavate', 'co robite', 'comu sa venujete', 'kto ste', 'co je tonerymaxim', 'ake sluzby ponukate', 'co mate v ponuke', 'aky mate sortiment', 'co sa tu da kupit', 's cim mi vies poradit', 'co ponukate', 'predstav ponuku'],
    answer: [
      'ToneryMAXIM predáva tonery, atramentové náplne a ďalší spotrebný materiál pre tlačiarne. Správny produkt viem vyhľadať podľa presného modelu tlačiarne alebo označenia náplne.',
      'V sezónnej ponuke Kalendáre MAXIM sú aj kalendáre a diáre 2027, plánovače a PF pohľadnice. Pri vybraných produktoch je možné preveriť firemnú potlač.',
      'Napíšte, čo hľadáte, napríklad „toner pre Brother HL-L2352DW“, „nástenný kalendár Tatry“ alebo „diár 2027“.',
    ],
  },
  {
    id: 'kalendare-sortiment', intent: 'support', title: 'Ponuka kalendárov a diárov 2027', priority: 170,
    triggers: ['ake kalendare mate', 'kalendare 2027', 'mate kalendare', 'mate diare', 'nastenne kalendare', 'stolove kalendare', 'trojmesacne kalendare', 'planovace', 'pf pohladnice'],
    answer: [
      'Aktuálna ponuka zahŕňa nástenné a stolové kalendáre, trojmesačné kalendáre, diáre, plánovače, podložky a PF pohľadnice na rok 2027.',
      'Napíšte, či hľadáte nástenný alebo stolový kalendár a aký motív či rozmer uprednostňujete. Môžete uviesť aj približnú cenu.',
    ],
  },
  {
    id: 'kalendare-mnozstvo-zlavy', intent: 'support', title: 'Množstevné ceny kalendárov', priority: 175,
    triggers: ['od kolkych kusov kalendar', 'kolko kusov kalendara', 'zlava na kalendare', 'mnozstevna zlava kalendare', 'cena pri 3 kusoch kalendara', 'cena pri 21 kusoch kalendara', 'jeden kalendar'],
    answer: [
      'Bežný kalendár alebo diár môžete objednať už od 1 ks.',
      'Pri 3–20 ks rovnakého produktu je jednotková cena automaticky nižšia o 5 %. Pri 21 a viac ks rovnakého produktu je zľava 15 %.',
      'Zľava sa posudzuje pre rovnaký produkt; rôzne kalendáre sa na dosiahnutie množstva nesčítavajú.',
      'Stačí nastaviť počet kusov rovnakého kalendára alebo diára v košíku. Pri 1–2 ks platí bežná cena; zľava nevyžaduje registráciu ani kupón.',
      'Zníženú cenu uvidíte pri položke a v súhrne košíka aj pokladne v riadku „Množstevná / sadová zľava“. V mobile je kupón a súhrn pod položkami; v pokladni otvorte súhrn tlačidlom „Objednávka“.',
    ],
  },
  {
    id: 'kalendare-potlac', intent: 'support', title: 'Kalendáre s firemnou potlačou', priority: 175,
    triggers: ['potlac kalendara', 'logo na kalendar', 'firemny kalendar', 'kalendare s logom', 'vlastna grafika kalendar', 'personalizovany kalendar', 'minimalne mnozstvo potlac'],
    answer: [
      'Firemnú potlač alebo personalizáciu je možné preveriť iba pri vybraných kalendároch a diároch. Minimálne množstvo, plocha potlače a podmienky sa líšia podľa konkrétneho produktu.',
      'Pošlite názov alebo kód produktu, množstvo, požadovaný termín a logo či grafiku v čo najvyššej kvalite na info@tonerymaxim.sk. Po kontrole dostanete potvrdenie možností a ceny.',
      'Možnosti potlače, termín a cenu vám potvrdíme individuálne podľa vašej požiadavky.',
    ],
  },
  {
    id: 'kalendare-dodanie', intent: 'shipping', title: 'Dodanie kalendárov', priority: 160,
    triggers: ['kedy pride kalendar', 'ako rychlo poslete kalendar', 'dodanie kalendara', 'doprava kalendarov', 'osobny odber kalendarov'],
    answer: [
      'Skladové kalendáre odosielame podľa aktuálnej dostupnosti uvedenej pri produkte. Pri zákazkovej potlači sa termín výroby a odoslania potvrdzuje individuálne.',
      'Kalendáre doručujeme kuriérom GLS alebo DPD, cez GLS Balíkomat/ParcelShop alebo DPD Pickup/Pickup Box. Osobný odber pri kalendárovom e-shope neponúkame.',
    ],
  },
  {
    id: 'kalendare-vratenie-potlac', intent: 'claim', title: 'Vrátenie kalendára a tovaru s potlačou', priority: 170,
    triggers: ['vratit kalendar', 'reklamovat kalendar', 'poskodeny kalendar', 'vratit kalendar s potlacou', 'odstupenie kalendar s logom'],
    answer: [
      'Ak kalendár prišiel poškodený alebo chybný, čo najskôr nás kontaktujte a uveďte číslo objednávky; vhodné je priložiť fotografie poškodenia a obalu.',
      'Tovar vyrobený alebo upravený podľa osobitných požiadaviek zákazníka, napríklad s vlastnou potlačou, má odlišný režim odstúpenia od zmluvy. Rozhodujú aktuálne obchodné podmienky a konkrétny prípad.',
    ],
  },
  {
    id: 'nezavisle-vseobecne-otazky', intent: 'fallback', title: 'Otázky mimo ponuky ToneryMAXIM', priority: 120,
    triggers: ['ake bude pocasie', 'kto je prezident', 'vysledok futbalu', 'napis mi basen', 'povedz vtip', 'kolko je hodin'],
    answer: [
      'Som nákupný poradca e-shopu ToneryMAXIM. Spoľahlivo odpovedám na otázky o našich produktoch, kompatibilite, nákupe, doprave, platbe, účte a reklamáciách.',
      'Na všeobecné otázky mimo e-shopu nemám pripojený overený zdroj, preto si odpoveď nebudem vymýšľať.',
    ],
  },
  {
    id: 'expedicia-kedy-posleme', intent: 'order', title: 'Kedy odošleme objednávku', priority: 120,
    triggers: ['kedy mi poslete objednavku', 'kedy odoslete objednavku', 'kedy bude odoslana objednavka', 'kedy posielate balik', 'kedy expedujete', 'objednavka odoslanie', 'odoslanie objednavky', 'kedy mi pride objednavka', 'kedy mi pride balik', 'dorucenie objednavky', 'ako rychlo dorucujete', 'rychlost dorucenia'],
    answer: [
      'Tovar označený „Skladom“ objednaný v pracovný deň do 15:00 spravidla expedujeme v ten istý pracovný deň. Po 15:00, cez víkend alebo sviatok ho spravidla expedujeme najbližší pracovný deň. Pri platbe prevodom začína príprava po pripísaní úhrady.',
      'Doručenie kuriérom alebo do výdajného miesta býva spravidla 1–2 pracovné dni od odoslania zásielky.',
      'Ak potrebujete overiť konkrétnu objednávku, použite v AI Tomášovi voľbu „Stav objednávky“. Prihlásenému zákazníkovi zobrazí objednávky z účtu; neprihlásený zákazník ich bezpečne overí číslom objednávky, e-mailom a PSČ.',
    ],
  },
  {
    id: 'doprava-ceny', intent: 'shipping', title: 'Cena dopravy', priority: 120,
    triggers: ['kolko stoji doprava', 'cena dopravy', 'postovne', 'dopravne', 'kolko stoji kurier', 'doprava zadarmo', 'od kolko je doprava zdarma', 'doprava cena', 'doprava', 'doprava pri', 'objednavka doprava', 'nakup doprava', 'mam nakup presne 29 eur', 'kosik po zlave', 'dobierka sa rata do 29', 'balik na adresu'],
    answer: [
      'Doprava kuriérom GLS alebo DPD stojí 3,90 € s DPH.',
      'GLS Balíkomat / ParcelShop stojí 2,90 € s DPH. DPD Pickup alebo DPD Pickup Box stojí 2,90 € s DPH.',
      'Doprava je zdarma, ak hodnota tovaru s DPH po všetkých zľavách dosiahne aspoň 29 €. Doplatok za dobierku sa do tejto hranice nepočíta.',
      'Ak pri prevzatí zvolíte dobierku, poplatok je 1,20 € s DPH.',
    ],
  },
  {
    id: 'zasielka-oznacena-dorucena', intent: 'order', title: 'Zásielka je označená ako doručená, ale nemáte ju', priority: 180,
    triggers: ['zasielka oznacena ako dorucena', 'balik je doruceny ale nemam ho', 'tracking ukazuje dorucene', 'kurier oznacil dorucene', 'zasielku nemam'],
    answer: [
      'Najskôr skontrolujte detail sledovania zásielky, miesto odovzdania, schránku alebo bezpečné miesto a overte prevzatie u členov domácnosti či susedov.',
      'Potom čo najskôr kontaktujte dopravcu uvedeného v sledovaní a požiadajte o preverenie GPS alebo záznamu o odovzdaní. Číslo zásielky posielajte dopravcovi, nie do voľnej správy AI.',
      'Ak zásielku nenájdete, kontaktujte ToneryMAXIM na info@tonerymaxim.sk alebo +421 917 859 206 v pracovné dni od 9:00 do 15:00 a uveďte číslo objednávky. Pomôžeme prípad riešiť s dopravcom.',
    ],
  },
  {
    id: 'doprava-dopravcovia', intent: 'shipping', title: 'Dopravcovia', priority: 110,
    triggers: ['aku dopravu pouzivate', 'cim posielate', 'cim posielate balik', 'cim posielate baliky', 'aky kurier', 'dopravcovia', 'gls', 'dpd', 'balikomat', 'parcelshop', 'pickup', 'dpd box', 'box', 'do boxu', 'balik do boxu', 'vyzdajne miesto', 'kurier', 'poslete domov', 'poslat domov', 'dorucit domov'],
    answer: [
      'Používame dopravu cez GLS a DPD.',
      'Vybrať si môžete kuriéra na adresu, GLS Balíkomat / ParcelShop alebo DPD Pickup / DPD Pickup Box podľa dostupnosti v pokladni.',
      'Presnú cenu a dostupné možnosti uvidíte vždy v košíku a v pokladni pred odoslaním objednávky.',
    ],
  },
  {
    id: 'doprava-packeta', intent: 'shipping', title: 'Doručenie cez Packetu', priority: 155,
    triggers: ['packeta', 'packetu', 'packetou', 'zasielkovna', 'zasielkovnu', 'z box', 'z-box'],
    answer: [
      'Cez Packetu ani Zásielkovňu momentálne neposielame.',
      'Vybrať si môžete kuriéra GLS alebo DPD na adresu, GLS Balíkomat / ParcelShop alebo DPD Pickup / Pickup Box podľa možností v pokladni.',
    ],
  },
  {
    id: 'doprava-osobny-odber', intent: 'shipping', title: 'Spôsoby dopravy', priority: 145,
    triggers: ['osobny odber', 'osobneho odberu', 'vyzdvihnut osobne', 'vyzdvihnutie na predajni', 'mate osobny odber'],
    answer: [
      'Momentálne ponúkame doručenie kuriérom GLS alebo DPD, do GLS Balíkomatu / ParcelShopu a do DPD Pickup alebo DPD Pickup Boxu podľa možností zobrazených v pokladni.',
      'Osobný odber na prevádzke momentálne medzi dostupnými spôsobmi dopravy nie je.',
    ],
  },
  {
    id: 'platba-hotovost', intent: 'payment', title: 'Platba v hotovosti', priority: 140,
    triggers: ['mozem platit v hotovosti', 'platba v hotovosti', 'zaplatit v hotovosti', 'hotovost', 'hotovosti'],
    answer: [
      'Priamu platbu v hotovosti v pokladni neponúkame.',
      'Ak chcete zaplatiť až pri prevzatí zásielky, vyberte dobierku. Poplatok za dobierku je 1,20 € s DPH. Spôsob úhrady pri prevzatí sa môže líšiť podľa zvoleného dopravcu a výdajného miesta.',
    ],
  },
  {
    id: 'platba-moznosti', intent: 'payment', title: 'Možnosti platby', priority: 100,
    triggers: ['ako mozem zaplatit', 'chcem platit', 'chcem platit dobierkou', 'moznosti platby', 'platba', 'kartou', 'gopay', 'dobierka', 'prevodom', 'bankovy prevod', 'kolko stoji prevod', 'faktura'],
    answer: [
      'Objednávku môžete zaplatiť online cez GoPay, dobierkou alebo bankovým prevodom podľa možností v pokladni.',
      'Platba online GoPay je bez poplatku. Bankový prevod vopred je bez poplatku. Dobierka je 1,20 € s DPH.',
      'Pre školy, obce, mestá, štátne organizácie a firmy môže byť dostupná aj platba prevodom.',
    ],
  },
  {
    id: 'zlavy-prehlad', intent: 'loyalty', title: 'Dostupné zľavy', priority: 150,
    triggers: ['ake zlavy ponukate', 'mate zlavy', 'poskytnut zlavu', 'dostat zlavu', 'individualna zlava', 'mnozstevna zlava', 'zlava na nakup'],
    answer: [
      'Po registrácii získate uvítaciu zľavu 5 %. Po dokončenej objednávke získate 7 % odmenu na ďalší nákup kompatibilných tonerov.',
      'Na kompatibilné tonery sa množstevná zľava počíta automaticky: pri 2–3 kusoch 10 % a pri 4 a viac kusoch 25 %.',
      'Pri kalendároch je zľava 5 % pri 3–20 kusoch rovnakého produktu a 15 % pri 21 a viac kusoch.',
      'Registračnú zľavu aj 7 % odmenu nájdete po prihlásení v Môj účet → Moje odmeny. Pri nákupe sa vyberie jeden použiteľný kupón s najvyššou úsporou v eurách a zobrazí sa ako „Kupónová zľava“ v košíku aj pokladni.',
      'Vernostné body nájdete v Môj účet → Vernostný program. Ich použitie ovládate v košíku voľbou „Použiť vernostnú zľavu v tejto objednávke“; odpočet je v riadku „Vernostná zľava“. Množstevná zľava sa zobrazuje samostatne ako „Množstevná / sadová zľava“.',
      'V mobile otvoríte odmeny cez „Menu účtu“. Kupónové pole v košíku je pod položkami; v mobilnej pokladni rozbaľte súhrn „Objednávka“. Na PC sú zľavy v súhrne vpravo.',
      'Individuálnu zľavu vám nemôžem schváliť. Pri väčšom firemnom odbere nám napíšte na info@tonerymaxim.sk.',
    ],
  },
  {
    id: 'faktura-firma', intent: 'payment', title: 'Faktúra a firemný nákup', priority: 90,
    triggers: ['faktura', 'fakturu', 'na firmu', 'ico', 'dic', 'ic dph', 'platca dph', 'som platca dph', 'firma', 'organizacia', 'skola', 'obec', 'mesto'],
    answer: [
      'Pri objednávke môžete zadať fakturačné údaje firmy alebo organizácie.',
      'Ak nakupujete ako firma, škola, obec, mesto alebo organizácia, vyplňte IČO, DIČ alebo IČ DPH v pokladni.',
      'Ak potrebujete pomoc s fakturáciou, napíšte nám na info@tonerymaxim.sk.',
    ],
  },
  {
    id: 'firemna-kontrola-tlace', intent: 'support', title: 'Bezplatná kontrola firemnej tlače', priority: 155,
    triggers: ['setrenie firmy na toneroch', 'preplacame tonery', 'kontrola faktury za tonery', 'audit tlace', 'firemna tlac', 'naklady firmy na tlac', 'ponuka tonerov pre firmu', 'zoznam tlaciarni vo firme'],
    answer: [
      'Na stránke /firemna-tlac môžete požiadať o bezplatnú kontrolu súčasných nákupov náplní. Stačí zoznam tlačiarní a používaných tonerov; ak poznáte ceny a približnú spotrebu, vieme porovnať aj orientačné náklady.',
      'Kontrola rozlišuje originálne, kompatibilné a renovované produkty. Nesľubuje úsporu vopred a nevytvorí automatickú objednávku.',
      'Ak si chcete najprv urobiť vlastný výpočet, použite /kalkulacka-ceny-tlace.',
    ],
  },
  {
    id: 'kalkulacka-ceny-tlace', intent: 'support', title: 'Cena za stranu a kalkulačka', priority: 145,
    triggers: ['cena za stranu', 'naklad na stranu', 'kolko stoji jedna strana', 'porovnat cenu tonerov', 'kalkulacka tlace', 'kolko usetrim na tlaci', 'mesacne naklady na tlac'],
    answer: [
      'Orientačnú cenu jednej strany vypočítate ako cenu kazety s DPH vydelenú deklarovanou výťažnosťou. Porovnávajte produkty určené pre rovnakú tlačiareň a údaje merané rovnakou metodikou.',
      'Na stránke /kalkulacka-ceny-tlace môžete porovnať dve kazety a zadať svoj mesačný počet strán. Kalkulačka ukáže orientačný mesačný aj ročný rozdiel.',
      'Výpočet nezahŕňa papier, valec, fixačnú jednotku, energiu ani servis a reálna výťažnosť závisí od pokrytia tlače.',
    ],
  },
  {
    id: 'reklamacia-postup', intent: 'claim', title: 'Ako postupovať pri reklamácii', priority: 120,
    triggers: ['reklamacia', 'reklamovat', 'reklamujem', 'ako reklamujem', 'chcem reklamovat', 'toner nefunguje', 'chybny toner', 'pokazeny toner', 'nepasuje toner', 'toner nepasuje', 'nesedi toner', 'prisiel zly toner', 'zly toner', 'vymena toneru', 'vratenie tovaru', 'rozbita krabica', 'toner bol poskodeny', 'balik prisiel poskodeny', 'tovar prisiel poskodeny', 'toner netlaci', 'poslali ste mi iny toner', 'kupil som nespravny toner'],
    answer: [
      'Ak toner nepasuje, nefunguje alebo prišiel nesprávny produkt, nepoužívajte ho nasilu a odložte ho do pôvodného obalu.',
      'Napíšte nám na info@tonerymaxim.sk číslo objednávky, názov produktu, model tlačiarne a krátky popis problému. Pomôže aj fotografia toneru, štítku tlačiarne alebo chybového hlásenia.',
      'Tovar neposielajte na dobierku. Reklamácie vybavujeme podľa reklamačných podmienok, najneskôr v zákonnej lehote.',
    ],
  },
  {
    id: 'vratenie-tovaru', intent: 'claim', title: 'Vrátenie alebo výmena tovaru', priority: 95,
    triggers: ['chcem vratit', 'vratenie tovaru', 'odstupenie', 'vymenit toner', 'vymena tovaru', 'objednal som zly', 'zle som objednal', 'kupil som nespravny toner', 'nespravny toner', 'do kolkych dni mozem vratit', 'odstupit od zmluvy', 'vratim to do 14 dni', 'reklamaciu na dobierku', 'kto plati postovne pri vrateni', 'priamy naklad na vratenie'],
    answer: [
      'Ak ste objednali nesprávny toner alebo náplň, najskôr nás kontaktujte na info@tonerymaxim.sk.',
      'Do správy uveďte číslo objednávky, model tlačiarne a produkt, ktorý ste objednali. Pomôžeme overiť správnu náhradu alebo ďalší postup.',
      'Spotrebiteľ môže pri nákupe na diaľku bez uvedenia dôvodu odstúpiť do 14 dní od prevzatia tovaru; tovar potom odošle najneskôr do 14 dní od odstúpenia. Priamy náklad na vrátenie znáša spotrebiteľ, ak sme sa nedohodli inak.',
      'Tovar pošlite na adresu: Roman Babčan INkarus, Tajov 265, 976 34 Tajov. Zásielku neposielajte na dobierku a dobre ju zabaľte, aby sa pri preprave nepoškodila.',
      'Formulár a podrobnosti nájdete na /odstupenie-od-zmluvy.',
    ],
  },
  {
    id: 'vyber-toneru', intent: 'support', title: 'Ako nájsť správny toner', priority: 85,
    triggers: ['ako najdem spravny toner', 'kde najdem oznacenie tonera', 'aky toner potrebujem', 'spravny toner', 'neviem toner', 'co zadat do vyhladavania', 'najst toner', 'model tlaciarne'],
    answer: [
      'Najistejšie je zadať presný model tlačiarne alebo označenie toneru. Príklady: CF283A, CE285A, TN-2421, CRG-054, W1420A alebo Brother DCP-L2532DW.',
      'Model býva uvedený na prednej, zadnej alebo spodnej strane tlačiarne. Nájdete ho aj v počítači v časti Tlačiarne a skenery.',
      'Ak si nie ste istý, napíšte značku a model tlačiarne. Pomôžem vám nájsť správny produkt.',
    ],
  },
  {
    id: 'kompatibilny-original-renovovany', intent: 'compatibility', title: 'Kompatibilný, originálny a renovovaný toner', priority: 100,
    triggers: ['kompatibilny original', 'kompatibilny vs original', 'rozdiel kompatibilny original', 'renovovany toner', 'originalny toner', 'alternativny toner', 'original alebo kompatibilny', 'kompatibilny alebo renovovany', 'co znamena renovovany', 'co je repasovany toner', 'co je alternativa', 'lacnejsi ako original', 'je original lepsi', 'kvalitny kompatibilny'],
    answer: [
      'Originálny toner vyrába výrobca tlačiarne, napríklad HP, Canon alebo Brother. Je najdrahší, ale je to originálna voľba výrobcu.',
      'Kompatibilný toner vyrába iný výrobca pre rovnaký model tlačiarne. Pri bežnej domácej a kancelárskej tlači má zvyčajne najlepší pomer cena/výkon.',
      'Renovovaný toner je repasovaná originálna kazeta, ktorá bola vyčistená, skontrolovaná a znovu naplnená. Je ekologickejšou alternatívou.',
    ],
  },
  {
    id: 'zaruka-kompatibilny', intent: 'compatibility', title: 'Kompatibilný toner a záruka tlačiarne', priority: 70,
    triggers: ['poskodi kompatibilny toner tlaciaren', 'zaruka tlaciarne kompatibilny toner', 'pridem o zaruku', 'pokazi tlaciaren', 'neoriginalny toner zaruka'],
    answer: [
      MAXIM_PRINTER_SAFETY,
      'Dôležité je použiť presne správny typ kazety a pri probléme netlačiť nasilu. Ak si nie ste istý kompatibilitou, napíšte model tlačiarne a toneru.',
    ],
  },
  {
    id: 'tlaci-pasy', intent: 'diagnostic', title: 'Tlačiareň tlačí pásy alebo čiary', priority: 110,
    triggers: ['tlaci pasy', 'pasy na papieri', 'ciary na papieri', 'smuhy', 'flaky', 'bodky na papieri', 'cierne bodky', 'biele pasy', 'cierne strany', 'prazdne strany', 'zle tlaci', 'spinava tlac', 'machule'],
    answer: [
      'Pásy alebo čiary na papieri najčastejšie spôsobuje toner, optický valec, znečistené kontakty alebo fixačná jednotka.',
      'Ak sa pás opakuje pravidelne na rovnakom mieste, často ide o optický valec alebo poškodený toner. Ak sa problém objavil hneď po výmene toneru, najskôr skontrolujte toner.',
      'Napíšte presný model tlačiarne a označenie toneru. Podľa toho viem poradiť, či hľadať toner, optický valec alebo inú časť.',
    ],
  },
  {
    id: 'bledy-vytlacok', intent: 'diagnostic', title: 'Bledá alebo slabá tlač', priority: 90,
    triggers: ['bledy vytlacok', 'bleda tlac', 'tlac je bleda', 'slabo tlaci', 'bledy toner', 'svetla tlac', 'slaba tlac', 'farba je slaba', 'neuplna tlac', 'vynechava tlac'],
    answer: [
      'Bledá tlač môže znamenať dochádzajúci toner, zle rozložený tonerový prášok, úsporný režim tlače alebo problém s valcom.',
      'Skúste toner vybrať a jemne ho pretrepať vodorovne zo strany na stranu. Skontrolujte aj nastavenie kvality tlače v ovládači.',
      'Ak sa kvalita nezlepší, napíšte model tlačiarne a nájdem správny toner alebo valec.',
    ],
  },
  {
    id: 'sype-toner', intent: 'diagnostic', title: 'Sype sa toner', priority: 100,
    triggers: ['sype sa toner', 'toner sa sype', 'vysypal sa toner', 'prasi toner', 'tonerovy prasok', 'rozsypany toner'],
    answer: [
      'Toner, ktorý sa sype, ďalej nepoužívajte. Opatrne ho vyberte a vložte do sáčku alebo pôvodného obalu.',
      'Nevysávajte tonerový prášok bežným vysávačom. Môže ísť o poškodenú kazetu, tesnenie alebo nesprávne vložený toner.',
      'Ak je toner nový, kontaktujte nás kvôli reklamácii alebo výmene.',
    ],
  },
  {
    id: 'tlaciaren-nepozna-toner', intent: 'diagnostic', title: 'Tlačiareň nerozpozná toner', priority: 90,
    triggers: ['tlaciaren nepozna toner', 'nerozpozna toner', 'chyba kazety', 'replace toner', 'no toner', 'toner error', 'cartridge error', 'po vymene tonera netlaci', 'chip', 'cip', 'firmware', 'toner s cipom', 'bez cipu'],
    answer: [
      'Skontrolujte, či sú odstránené označené prepravné pásky a krytky a či je toner správne zacvaknutý.',
      'Pri niektorých modeloch môže problém súvisieť s čipom alebo aktualizáciou firmvéru tlačiarne.',
      'Napíšte presný model tlačiarne, označenie toneru, verziu firmvéru a presné chybové hlásenie. Ak je dostupná novšia verzia čipu, ToneryMaxim ho môže preprogramovať alebo vymeniť; náplň je potrebné doručiť a možnosť úpravy sa najskôr overí.',
      'Aktuálny prehľad a postup nájdete na /poradna/aktualizacia-firmveru-a-kompatibilny-toner.',
    ],
  },
  {
    id: 'krutenie-rozmazavanie', intent: 'diagnostic', title: 'Papier sa krúti alebo sa toner rozmazáva', priority: 125,
    triggers: ['papier sa kruti', 'krutenie papiera', 'toner sa rozmazava', 'rozmazany toner na okraji', 'toner sa zotiera', 'tlac sa zotiera', 'papier je zvlneny'],
    answer: [
      'Najskôr overte správny typ a gramáž papiera v zásobníku aj v nastavení tlače. Použite suchý, rovný papier a skúste menší balík z nového balenia.',
      'Ak sa toner dá po vytlačení zotrieť alebo sa papier výrazne krúti najmä po prechode tlačiarňou, príčinou môže byť fixačná jednotka alebo nesprávna teplota fixácie.',
      'Pri zápachu, nezvyčajnom prehrievaní alebo poškodzovaní papiera tlačiareň ďalej nepoužívajte. Napíšte presný model tlačiarne a gramáž papiera, aby sme vedeli odporučiť bezpečný ďalší krok.',
    ],
  },
  {
    id: 'cvakanie-podavaca', intent: 'diagnostic', title: 'Podávač papiera cvaká alebo neberie papier', priority: 135,
    triggers: ['cvaka podavac', 'cvakanie podavaca', 'podavac cvaka', 'tlaciaren neberie papier', 'problem s podavanim papiera'],
    answer: [
      'Tlačiareň vypnite a odpojte od elektriny. Vyberte papier, skontrolujte, či nie je zvlnený alebo zlepený, a vložte menší rovný balík správnej gramáže.',
      'Skontrolujte, či vodiace lišty v zásobníku papier iba pridŕžajú a nie sú príliš tesné. Odstráňte iba voľný papier alebo viditeľný cudzí predmet; mechanizmus nerozoberajte a nepoužívajte silu.',
      'Ak cvakanie pokračuje aj s iným papierom alebo vidíte poškodený valček či ozubené koleso, tlačiareň ďalej nepoužívajte a obráťte sa na servis. Pre presnejší postup napíšte model tlačiarne a odkiaľ zvuk vychádza.',
    ],
  },
  {
    id: 'toner-atrament', intent: 'support', title: 'Toner alebo atramentová náplň', priority: 70,
    triggers: ['toner alebo atrament', 'laser atrament', 'atramentova napln', 'napln do tlaciarne', 'cartridge', 'inkjet'],
    answer: [
      'Laserové tlačiarne používajú toner. Atramentové tlačiarne používajú atramentové náplne.',
      'Ak neviete, aký typ máte, napíšte model tlačiarne. Podľa modelu vyberiem správnu náplň.',
    ],
  },
  {
    id: 'toner-opticky-valec', intent: 'support', title: 'Rozdiel medzi tonerom a optickým valcom', priority: 115,
    triggers: ['toner a opticky valec', 'toner alebo opticky valec', 'rozdiel toner valec', 'toner vs drum', 'je toner valec'],
    answer: [
      'Toner je kazeta s tonerovým práškom, ktorý sa pri tlači prenáša na papier. Optický valec (drum) vytvára obraz a prenáša toner; nejde o ten istý diel.',
      'Niektoré tlačiarne majú toner a valec oddelené, iné ich majú spojené v jednej kazete. Preto treba výmenu určiť podľa presného modelu tlačiarne a chybového hlásenia.',
      'Ak napíšete model tlačiarne, overím, či používa samostatný toner, samostatný valec alebo kombinovanú kazetu.',
    ],
  },
  {
    id: 'toner-valec-odpadova-nadoba', intent: 'support', title: 'Toner, optický valec a odpadová nádoba', priority: 116,
    triggers: ['toner valec odpadova nadoba', 'rozdiel odpadova nadoba', 'co je odpadova nadoba', 'waste toner'],
    answer: [
      'Toner dodáva prášok na tlač. Optický valec (drum) vytvára obraz a prenáša toner; môže byť samostatný alebo súčasťou tonerovej kazety.',
      'Odpadová nádoba zachytáva zvyškový toner, ktorý sa pri tlači nepoužil. Nie je náhradou tonera ani optického valca; pri hlásení o jej naplnení sa postupuje podľa návodu konkrétnej tlačiarne.',
      'Napíšte presný model tlačiarne a chybové hlásenie, aby sme určili správny diel.',
    ],
  },
  {
    id: 'kontakt', intent: 'contact', title: 'Kontakt na ToneryMaxim', priority: 100,
    triggers: ['kontakt', 'telefon', 'mail', 'email', 'pracovna doba', 'kedy vam mozem volat', 'cislo', 'pracujete v sobotu', 'volam vecer', 'otvorene v sobotu'],
    answer: [
      phoneSupport,
      emailSupport,
    ],
  },
  {
    id: 'ucet-heslo', intent: 'account', title: 'Účet a zabudnuté heslo', priority: 85,
    triggers: ['zabudol som heslo', 'zabudnute heslo', 'obnovit heslo', 'obnovim heslo', 'neviem sa prihlasit', 'nejde mi prihlasenie', 'prihlasenie nefunguje', 'nespravne meno alebo heslo', 'nespravny email alebo heslo', 'nespravne heslo', 'zle heslo', 'ucet', 'registracia', 'prihlasenie', 'obnova hesla', 'chcem sa zaregistrovat'],
    answer: [
      'Prihlasuje sa e-mailovou adresou použitou pri registrácii, nie používateľským menom. Skontrolujte preklep v e-maile a pomocou tlačidla Zobraziť si overte zadané heslo.',
      'Ak sa stále zobrazuje nesprávne heslo, použite stránku Zabudnuté heslo. Ak vám web oznámi, že účet na novom webe ešte neexistuje, vytvorte si novú registráciu.',
      'Ak e-mail na obnovu nepríde, skontrolujte spam alebo nás kontaktujte na info@tonerymaxim.sk.',
    ],
  },
  {
    id: 'registracia-zlava', intent: 'loyalty', title: 'Registrácia a uvítacia zľava', priority: 115,
    triggers: ['5 % zlavu', '5% zlavu', 'musim mat ucet', 'co dostanem za registraciu', 'co mam z registracie', 'registraciu', 'zlava za registraciu', 'zlava po registracii', 'vyhody registracie', 'aka je vyhoda registracie', 'kolko plati 5 percent zlava', 'kombinovat 5 a 7 percent', 'nakup bez registracie', 'musim sa registrovat', 'bez registracie'],
    answer: [
      'Nakúpiť môžete aj bez registrácie.',
      'Po vytvorení nového zákazníckeho účtu získate uvítaciu zľavu 5 % na prvý nákup. Zľava platí 1 mesiac od registrácie.',
      'Nájdete ju po prihlásení v Môj účet → Moje odmeny, v časti „Zľava 5 % po registrácii“. V mobile najprv otvorte „Menu účtu“ a potom „Moje odmeny“. Tlačidlo „Zotrieť odmenu“ odhalí kód a dátum platnosti.',
      'Na doručenie kupónu e-mailom nemusíte čakať. Prihláste sa do účtu vytvoreného pri registrácii a pridajte tovar do košíka: platný kupón sa načíta automaticky, aj bez zotretia odmeny. Ak máte viac použiteľných kupónov, vyberie sa jeden s najvyššou úsporou v eurách.',
      'Odpočet skontrolujte v košíku aj pokladni v riadku „Kupónová zľava“. Ručne môžete kód z odmeny vložiť cez „Máte zľavový kupón?“ → „Zadajte kód kupónu“ → „Použiť“. V mobile je pole v košíku pod položkami; v pokladni rozbaľte súhrn „Objednávka“. Na PC je v súhrne vpravo.',
      'Zľava je jednorazová na celý sortiment tovaru. Ak ju nevidíte, skontrolujte prihlásenie do správneho účtu, neprázdny košík, dátum platnosti a či už nebola použitá. Dátum v Moje odmeny je rozhodujúci; po registrácii je platnosť 30 dní.',
      'Registrovaný zákazník má navyše prístup k vernostným bodom, odmenám a histórii účtu.',
    ],
  },
  {
    id: 'vernost-body', intent: 'loyalty', title: 'Vernostné body', priority: 120,
    triggers: ['vernostne body', 'vernostny program', 'kolko bodov', 'body za nakup', '1 bod', '100 bodov', 'hodnota bodov'],
    answer: [
      'Za každé minuté 1 € z dokončenej objednávky získate 1 vernostný bod.',
      '100 bodov má hodnotu 1 € zľavy. Stav bodov vidíte po prihlásení vo svojom účte.',
      'Vernostné body sú samostatné od 7 % odmeny na ďalší nákup.',
      'Presný zostatok, hodnotu zľavy a históriu nájdete v Môj účet → Vernostný program. V mobile otvorte „Menu účtu“ → „Vernostný program“. Body sa pripisujú po expedovaní alebo dokončení objednávky, nie už samotnou registráciou či vytvorením objednávky.',
      'Peňažnú zľavu možno použiť od 20 bodov, teda 0,20 €. Prihlásenému zákazníkovi je predvolene zapnutá: v košíku skontrolujte „Použiť vernostnú zľavu v tejto objednávke“, v pokladni „Použiť zľavu“. Ak ste voľbu vypli, znovu ju zaškrtnite.',
      'Výsledok je v súhrne košíka aj pokladne ako „Vernostná zľava“. Body sa odpočítajú pri objednávke; zľava neprekročí zostávajúcu cenu tovaru po množstevnej a kupónovej zľave. V mobile v pokladni rozbaľte „Objednávka“; na PC nájdete súhrn vpravo.',
    ],
  },
  {
    id: 'odmena-7-percent', intent: 'loyalty', title: '7 % odmena na ďalší nákup', priority: 120,
    triggers: ['7 % odmena', '7% odmena', 'ako pouzijem 7 percent', 'nakup 7 %', 'nakupe 7 %', 'dostanem 7 %', '7 % zlavu', '7% zlavu', 'odmena na dalsi nakup', 'zlava na dalsi nakup'],
    answer: [
      'Za každú dokončenú objednávku získate 7 % zľavu na ďalší nákup kompatibilných tonerov.',
      'Táto odmena sa eviduje samostatne od vernostných bodov.',
      'Pri registrovanom zákazníkovi je dostupná v Môj účet → Moje odmeny → Aktívne kupóny. V mobile otvorte „Menu účtu“ → „Moje odmeny“. Pri ďalšom nákupe sa po prihlásení automaticky vyberie jeden použiteľný kupón s najvyššou úsporou v eurách.',
      'Neregistrovanému zákazníkovi sa kód zobrazí na stránke po úspešnom dokončení objednávky v bloku „Odmena na ďalší nákup“. Tento vydaný kód si skopírujte; v košíku alebo pokladni otvorte „Máte zľavový kupón?“, vložte ho do „Zadajte kód kupónu“ a kliknite „Použiť“. Kód vám v chate nevytvorím.',
      'Odpočet uvidíte v riadku „Kupónová zľava“ v košíku aj pokladni. V mobile je kupónové pole v košíku pod položkami a v pokladni v rozbalenom súhrne „Objednávka“; na PC v súhrne vpravo.',
      'Kupón je jednorazový na ďalší nákup, platí iba na kompatibilné tonery a nesčíta sa s 5 % kupónom. Ak sa neuplatní, skontrolujte správny účet, aktívny a ešte nepoužitý kupón, jeho podmienky a kompatibilné produkty v košíku. Nemusíte čakať na samostatný e-mail so zľavou.',
    ],
  },
  {
    id: 'kupony-uplatnenie', intent: 'loyalty', title: 'Kde a ako použiť kupón', priority: 150,
    triggers: ['kam zadam kupon', 'kde zadam zlavovy kod', 'kupon nefunguje', 'ako pouzit kupon', 'marketingovy kupon'],
    answer: [
      'Aktívne kupóny svojho účtu nájdete po prihlásení v Môj účet → Moje odmeny. V mobile otvorte „Menu účtu“ → „Moje odmeny“. Pri neprázdnom košíku sa z účtu automaticky vyberie jeden použiteľný kupón s najvyššou úsporou v eurách.',
      'Máte vydaný kód napríklad z kampane alebo z predchádzajúceho nákupu bez účtu? V košíku alebo pokladni kliknite „Máte zľavový kupón?“ → vložte kód do „Zadajte kód kupónu“ → „Použiť“. V mobile je pole v košíku pod položkami; v pokladni rozbaľte súhrn „Objednávka“. Na PC je v súhrne vpravo.',
      'Úspešné uplatnenie spoznáte podľa hlásenia „Kupón … je uplatnený“ a riadku „Kupónová zľava“ s odpočítanou sumou. Kódy sa nesčítavajú; naraz sa používa jeden kupón.',
      'Pri chybe skontrolujte presný kód, platnosť, jednorazové použitie, podmienky sortimentu a prihlásenie do účtu, ak je kupón viazaný na účet. Výšku a platnosť marketingového kupónu potvrdí až jeho overenie v košíku; z neznámeho kódu ich neviem určiť.',
    ],
  },
  {
    id: 'zlavy-kombinovanie', intent: 'loyalty', title: 'Ako sa kombinujú zľavy', priority: 155,
    triggers: ['kombinovat zlavy', 'scitaju sa zlavy', '5 a 7 percent', 'poradie zliav', 'dva kupony naraz'],
    answer: [
      'Najprv sa z ceny tovaru odpočíta množstevná / sadová zľava, potom jeden platný kupón a nakoniec zapnutá vernostná zľava z bodov. Každý odpočet má v košíku aj pokladni samostatný riadok.',
      'Uvítací kupón 5 % a odmena 7 % sa nesčítavajú na 12 %. Z použiteľných kupónov účtu sa automaticky vyberie jeden s najvyššou úsporou v eurách. Pri zmiešanom košíku nemusí vyhrať 7 %, pretože sa počíta iba z kompatibilných tonerov; 5 % platí na celý sortiment tovaru.',
      'Kupóny nájdete v Môj účet → Moje odmeny, body v Môj účet → Vernostný program. Ručný kód zadáte cez „Máte zľavový kupón?“ → „Použiť“. Body ovládate voľbou „Použiť vernostnú zľavu v tejto objednávke“ v košíku, v pokladni „Použiť zľavu“.',
      'V súhrne skontrolujte „Množstevná / sadová zľava“, „Kupónová zľava“ a „Vernostná zľava“. V mobile je kupón v košíku pod položkami a pokladničný súhrn rozbalíte cez „Objednávka“; na PC je súhrn vpravo. Doprava zdarma od 29 € sa posudzuje z hodnoty tovaru po všetkých zľavách; dobierka sa do hranice nepočíta.',
    ],
  },
  {
    id: 'mnozstevne-zlavy-tonery', intent: 'loyalty', title: 'Množstevná zľava na kompatibilné produkty', priority: 150,
    triggers: ['ako uplatnit mnozstevnu zlavu', '10 percent na tonery', '25 percent na tonery', 'zlavnene originalne tonery'],
    answer: [
      'Pri 2–3 ks rovnakého kompatibilného produktu je množstevná zľava 10 %, pri 4 a viac ks 25 %. Stačí nastaviť počet kusov pri danej položke v košíku; kupón ani registráciu nepotrebujete.',
      'Počítajú sa kusy rovnakého produktu (SKU), nie súčet rôznych tonerov alebo farieb. Pri hotovej sade sa počíta počet rovnakých balení sady, nie počet kaziet v jednom balení. Originálne ani renovované produkty túto množstevnú zľavu nemajú.',
      'Zľavnenú cenu uvidíte pri položke a celkový odpočet v košíku aj pokladni v riadku „Množstevná / sadová zľava“. V mobile je súhrn košíka pod položkami; v pokladni ho rozbaľte tlačidlom „Objednávka“. Na PC je súhrn vpravo.',
    ],
  },
  {
    id: 'vernost-papier', intent: 'loyalty', title: 'Papierová vernostná odmena', priority: 145,
    triggers: ['papier za body', 'papierova odmena', '500 bodov papier', 'ako uplatnit odmenu papier'],
    answer: [
      'Postup a dostupné papierové odmeny nájdete po prihlásení v Môj účet → Moje odmeny → Odmeny za vernostné body, zostatok a históriu v Môj účet → Vernostný program. V mobile použite „Menu účtu“.',
      'Odmeny sa počítajú z celkovo získaných bodov: pri hraniciach 500, 800 a 1 000 bodov v cykle pribudne 1, 2 a 3 balenia papiera. Po 1 000 bodoch sa začína nový cyklus. Použitie bodov na peňažnú zľavu tento postup neznižuje.',
      'Dostupná ešte nevyčerpaná odmena sa prihlásenému zákazníkovi pridá automaticky do košíka ako „Vernostná odmena – Kancelársky papier A4, 80 g, 500 hárkov“ za 0,01 € za balenie. Skontrolujte ju ako samostatnú položku košíka aj pokladne; nejde o kupón ani percentuálny odpočet.',
    ],
  },
  {
    id: 'newsletter-zlava', intent: 'loyalty', title: 'Newsletter a zľavové kódy', priority: 145,
    triggers: ['zlava za newsletter', 'kupon za newsletter', 'odber noviniek zlava'],
    answer: [
      'Samotné prihlásenie na newsletter automaticky nevytvára pevnú zľavu ani uvítací kupón. Uvítacia zľava 5 % patrí k vytvoreniu zákazníckeho účtu a nájdete ju v Môj účet → Moje odmeny; nejde o odmenu za odber noviniek.',
      'Ak ste dostali konkrétny marketingový kupón v e-maile, platia jeho podmienky. V košíku alebo pokladni otvorte „Máte zľavový kupón?“, vložte vydaný kód a kliknite „Použiť“. Overený odpočet sa zobrazí ako „Kupónová zľava“. V mobile je pole v košíku pod položkami a v pokladni v súhrne „Objednávka“; na PC v súhrne vpravo.',
    ],
  },
  {
    id: 'akciove-ceny', intent: 'loyalty', title: 'Akciová cena produktu', priority: 140,
    triggers: ['kde sa uplatni akciova cena', 'akciova cena v kosiku', 'vypredaj zlava'],
    answer: [
      'Akciová cena je už aktuálnou cenou pri konkrétnom produkte a prenesie sa do položky košíka; netreba k nej zadávať kupón. Aktuálnu cenu skontrolujte pri produkte, v košíku a pred odoslaním objednávky v pokladni.',
      'Množstevná / sadová zľava, jeden platný kupón a použitie vernostných bodov sa zobrazujú ako samostatné odpočty podľa ich podmienok. Konkrétnu akciu, cenu alebo platnosť bez zadaného produktu či vydaného kupónu nesľúbim.',
    ],
  },
  {
    id: 'zlava-upresnenie', intent: 'loyalty', title: 'Kde nájdete svoju zľavu', priority: 140,
    triggers: ['kde je moja zlava', 'zlava neprisla', 'nevidim zlavu', 'kde najdem zlavu'],
    answer: [
      'Myslíte 5 % zľavu za registráciu, 7 % odmenu na ďalší nákup, množstevnú zľavu, vydaný kupón alebo vernostné body?',
      '5 % aj 7 % odmenu nájdete po prihlásení v Môj účet → Moje odmeny; v mobile cez „Menu účtu“. Použiteľný kupón sa v neprázdnom košíku vyberie automaticky. Body nájdete v Môj účet → Vernostný program a množstevná zľava sa počíta z počtu rovnakých produktov.',
      'Odpočty overíte v košíku aj pokladni v riadkoch „Kupónová zľava“, „Vernostná zľava“ a „Množstevná / sadová zľava“. Napíšte, o ktorý typ ide, a vysvetlím presný postup.',
    ],
  },
  {
    id: 'citlive-udaje-chat', intent: 'legal', title: 'Citlivé údaje v AI chate', priority: 140,
    triggers: ['cislo karty', 'platobna karta', 'cvv', 'cvc', 'pin karty', 'heslo do banky', 'mam ti napisat heslo', 'mozem ti poslat kartu'],
    answer: [
      'Do AI chatu neposielajte citlivé alebo zbytočné osobné údaje, najmä číslo platobnej karty, CVC/CVV, PIN, heslá, rodné číslo ani prihlasovacie údaje do banky.',
      'Pri bežnom poradenstve sem neposielajte ani celú adresu, IBAN či číslo objednávky. Ak je na vybavenie prípadu potrebná identifikácia, použite radšej zákaznícky účet, e-mail info@tonerymaxim.sk alebo telefón +421 917 859 206 v pracovné dni od 9:00 do 15:00.',
      'ToneryMAXIM tieto citlivé platobné údaje nepotrebuje a číslo platobnej karty ani CVC neuchováva.',
    ],
  },
  {
    id: 'objednavka-konkretny-stav', intent: 'order', title: 'Stav konkrétnej objednávky', priority: 135,
    triggers: ['kde je moja objednavka', 'kde je balik', 'mam tracking', 'stav mojej objednavky', 'sledovat objednavku', 'tracking objednavky', 'cislo objednavky'],
    answer: [
      'Stav objednávky môžete bezpečne overiť priamo cez voľbu „Stav objednávky“ v AI Tomášovi.',
      'Prihlásenému zákazníkovi zobrazí objednávky z účtu. Neprihlásený zákazník zadá číslo objednávky, e-mail a PSČ použité v objednávke.',
      'Do voľnej správy AI neposielajte platobné údaje ani heslá.',
    ],
  },
  {
    id: 'ceska-republika', intent: 'shipping', title: 'Doručenie do Českej republiky', priority: 150,
    triggers: ['ceska republika', 'do ceska', 'do cr', 'brno', 'ostrava', 'ostravy', 'brna', 'praha', 'prahy', 'cesko', 'cz'],
    answer: [
      'Áno, tovar vieme poslať aj do Českej republiky, ale iba klasickým kuriérom na adresu.',
      'Cena kuriérskej dopravy do ČR je rovnaká ako pri odoslaní na Slovensku: GLS alebo DPD kuriér 3,90 € s DPH. Doprava je zdarma pri hodnote tovaru s DPH po všetkých zľavách od 29 €; doplatok za dobierku sa do tejto hranice nepočíta.',
      'GLS ParcelShop / Balíkomat ani DPD Pickup / Pickup Box pre Českú republiku neponúkame, pretože tieto možnosti máme v pokladni nastavené iba pre Slovensko.',
    ],
  },
  {
    id: 'ochrana-udajov', intent: 'legal', title: 'Ochrana osobných údajov', priority: 70,
    triggers: ['gdpr', 'ochrana osobnych udajov', 'osobne udaje', 'cookies', 'sukromie'],
    answer: [
      'Osobné údaje spracúvame len v rozsahu potrebnom na vybavenie objednávky, registrácie, komunikácie alebo zákonných povinností.',
      'Podrobnosti nájdete na stránkach Ochrana osobných údajov a Cookies v pätičke webu.',
    ],
  },

  {
    id: 'obchodne-podmienky', intent: 'legal', title: 'Obchodné podmienky', priority: 130,
    triggers: ['obchodne podmienky', 'vop', 'op eshopu', 'podmienky nakupu', 'kedy vznika zmluva', 'kupna zmluva', 'cena pri objednavke'],
    answer: [
      'Všeobecné obchodné podmienky nájdete na stránke Obchodné podmienky v pätičke webu.',
      'Pred odoslaním objednávky môžete skontrolovať a opraviť tovar, množstvo, kontaktné a adresné údaje, dopravu, platbu, zľavy aj konečnú cenu. Registrácia nie je podmienkou nákupu.',
      'Pre konkrétnu právnu otázku je rozhodujúce úplné aktuálne znenie obchodných podmienok na webe; AI Tomáš ho nenahrádza právnym výkladom.',
    ],
  },
  {
    id: 'storno-objednavky', intent: 'order', title: 'Storno objednávky', priority: 125,
    triggers: ['storno objednavky', 'stornovat objednavku', 'stornovat', 'zrusit objednavku', 'zrus mi objednavku', 'chcem zrusit objednavku', 'zmena objednavky pred expediciou'],
    answer: [
      'O storno objednávky môžete požiadať pred jej expedíciou. Objednávku za vás priamo v chate nezruším ani nezmením.',
      'Kontaktujte nás čo najskôr na info@tonerymaxim.sk alebo +421 917 859 206 v pracovné dni od 9:00 do 15:00. Ak už bola zásielka odovzdaná dopravcovi, postupuje sa podľa pravidiel pre odstúpenie od zmluvy alebo vrátenie tovaru.',
      'Ak bola objednávka zaplatená online a storno potvrdíme, refundáciu odošleme bez zbytočného odkladu rovnakým spôsobom platby. Pripísanie na účet potom závisí od banky a platobnej brány.',
    ],
  },
  {
    id: 'ucet-funkcie', intent: 'account', title: 'Čo nájdete v zákazníckom účte', priority: 115,
    triggers: ['co je v ucte', 'co najdem v ucte', 'zakaznicky ucet', 'historia objednavok', 'moje objednavky', 'moje faktury', 'ulozene adresy', 'ulozene tlaciarne', 'ulozene produkty', 'opakovat nakup'],
    answer: [
      'Po prihlásení máte na jednom mieste objednávky a stav nákupov, fakturačné a dodacie adresy, osobné údaje, zmenu hesla, vernostné body a odmeny.',
      'Môžete si uložiť tlačiarne a obľúbené produkty pre rýchlejší ďalší nákup. Reklamáciu môžete vytvoriť priamo z konkrétnej objednávky.',
    ],
  },
  {
    id: 'ucet-profil-heslo', intent: 'account', title: 'Profil, adresy a heslo', priority: 110,
    triggers: ['zmenit heslo', 'zmena hesla', 'zmenit adresu v ucte', 'zmenit fakturacnu adresu', 'zmenit dodaciu adresu', 'upravit profil', 'zmenit telefon', 'zmenit osobne udaje'],
    answer: [
      'Po prihlásení môžete v zákazníckom účte spravovať osobné údaje, telefón, fakturačnú a dodaciu adresu a zmeniť heslo.',
      'Uložené adresy si pri ďalšej objednávke vyberiete v pokladni. Priamo v chate vám ich nezmením.',
    ],
  },
  {
    id: 'registracia-co-uklada', intent: 'account', title: 'Registrácia a uložené údaje', priority: 105,
    triggers: ['preco sa registrovat', 'naco registracia', 'vyhody uctu', 'ulozit tlaciaren', 'ulozit toner', 'ulozit produkt'],
    answer: [
      'Registrácia nie je povinná. Účet zjednodušuje opakovaný nákup a uchováva prehľad objednávok, adresy, uložené tlačiarne a produkty, body a odmeny.',
      'Po novej registrácii získate uvítaciu zľavu 5 % na prvý nákup podľa aktuálnych podmienok uvedených na webe.',
    ],
  },
  {
    id: 'predavajuci-firma', intent: 'legal', title: 'Prevádzkovateľ e-shopu', priority: 120,
    triggers: ['kto prevadzkuje eshop', 'kto je predavajuci', 'ico firmy', 'dic firmy', 'ic dph firmy', 'sidlo firmy', 'adresa firmy', 'roman babcan', 'inkarus'],
    answer: [
      'Prevádzkovateľom a predávajúcim je Roman Babčan INkarus, Tajov 265, 976 34 Tajov, IČO 37 328 344, DIČ 1020059920, IČ DPH SK1020059920.',
      phoneSupport + ' ' + emailSupport,
    ],
  },
  {
    id: 'reklamacia-lehoty', intent: 'claim', title: 'Reklamačné lehoty a práva', priority: 115,
    triggers: ['ako dlho reklamacia', 'lehota reklamacie', '30 dni reklamacia', 'dva roky vada', 'zaruka dva roky', 'doklad k reklamacii', 'kto plati reklamaciu'],
    answer: [
      STATUTORY_DEFECT_TERM, STATUTORY_FIRST_REPAIR, STATUTORY_NOTICE,
      STATUTORY_CLAIM_DEADLINE,
      'Presný postup a úplné podmienky sú na stránke Reklamácie. Pri podnikateľskom nákupe sa pravidlá môžu líšiť.',
    ],
  },
  {
    id: 'odstupenie-vratenie-penazi', intent: 'claim', title: 'Odstúpenie a vrátenie peňazí', priority: 120,
    triggers: ['kedy vratite peniaze', 'vratenie penazi', '14 dni peniaze', 'odstupenie peniaze', 'vratite dopravu'],
    answer: [
      'Spotrebiteľ môže pri nákupe na diaľku bez uvedenia dôvodu odstúpiť do 14 dní od prevzatia tovaru. Tovar potom odošle najneskôr do 14 dní od odstúpenia.',
      'Prijaté platby vrátane ceny najlacnejšieho bežného dodania vraciame podľa podmienok do 14 dní od oznámenia; vrátenie môžeme zadržať do prijatia tovaru alebo preukázania jeho odoslania.',
      'Priamy náklad na vrátenie tovaru znáša spotrebiteľ. Úplné pravidlá a formulár sú na stránke Odstúpenie od zmluvy.',
    ],
  },
  {
    id: 'cookies-nastavenie', intent: 'legal', title: 'Cookies a súhlas', priority: 220,
    triggers: ['co robite s cookies', 'ako pouzivate cookies', 'ako vypnem cookies', 'odmietnut cookies', 'nastavenie cookies', 'analyticke cookies', 'marketingove cookies', 'musim prijat cookies'],
    answer: [
      'Nevyhnutné úložiská používame na fungovanie košíka, účtu, bezpečnosti a objednávky. Analytické a marketingové technológie sa aktivujú až po súhlase.',
      'Odmietnutie voliteľných cookies neobmedzí nákup. Súhlas môžete neskôr zmeniť cez Nastavenia cookies v pätičke alebo v prehliadači.',
    ],
  },
  {
    id: 'gdpr-prava', intent: 'legal', title: 'Vaše práva k osobným údajom', priority: 105,
    triggers: ['vymazat osobne udaje', 'vymazat ucet gdpr', 'pravo na vymaz', 'pravo na pristup', 'prenosnost udajov', 'namietka gdpr', 'odvolat suhlas'],
    answer: [
      'Podľa podmienok GDPR môžete požiadať o prístup, opravu, výmaz, obmedzenie spracúvania alebo prenosnosť údajov, namietať proti príslušnému spracúvaniu a odvolať súhlas.',
      'Žiadosť pošlite na info@tonerymaxim.sk. Podrobnosti sú na stránke Ochrana osobných údajov.',
    ],
  },
  {
    id: 'recyklacia-tonerov', intent: 'support', title: 'Prázdne tonery a recyklácia', priority: 90,
    triggers: ['co so starym tonerom', 'prazdny toner', 'recyklacia tonera', 'recyklovat toner', 'spatny odber tonerov'],
    answer: [
      'Prázdnu tonerovú kazetu nevhadzujte automaticky do bežného komunálneho odpadu. Vložte ju do ochranného obalu alebo pôvodnej krabice, aby sa nevysypali zvyšky toneru.',
      'Využiť môžete pravidlá spätného odberu, zberný dvor alebo oprávneného spracovateľa podľa miestnych možností. Ak potrebujete postup pre konkrétny prípad, kontaktujte nás.',
    ],
  },

  {
    id: 'ai-tomas-identita', intent: 'support', title: 'Kto je AI Tomáš', priority: 180,
    triggers: ['ako sa volas', 'ako sa volaš', 'kto si', 'si umela inteligencia', 'si ai', 'si robot', 'co si zac', 'si clovek'],
    answer: [
      'Volám sa AI Tomáš a som virtuálny AI poradca e-shopu ToneryMAXIM.',
      'Áno, som systém umelej inteligencie, nie človek. Pomáham s výberom tonerov a náplní, kompatibilitou, produktmi, dopravou, platbou, reklamáciami, zákazníckym účtom a základným technickým poradenstvom o tlači.',
      'Ak potrebujete človeka, napíšte mi napríklad „chcem komunikovať s človekom“ a ponúknem možnosť odovzdať otázku pracovníkovi ToneryMAXIM.'
    ],
  },
  {
    id: 'predaj-tlaciarni', intent: 'support', title: 'Predaj tlačiarní', priority: 175,
    triggers: ['predavate tlaciarne', 'mate tlaciarne', 'kupim u vas tlaciaren', 'da sa u vas kupit tlaciaren', 'ponukate tlaciarne'],
    answer: [
      'Samotné tlačiarne nepredávame. ToneryMAXIM sa špecializuje na spotrebný materiál do tlačiarní.',
      'Ak už tlačiareň máte, napíšte jej presný model zo štítku a pomôžem vám nájsť vhodný toner, atrament alebo ďalší spotrebný materiál z našej ponuky.'
    ],
  },

  {
    id: 'typy-tlaciarni-prehlad', intent: 'support', title: 'Laserová, atramentová a tanková tlačiareň', priority: 125,
    triggers: ['aka je tankova tlaciaren', 'co je tankova tlaciaren', 'tankova tlaciaren', 'laserova alebo atramentova', 'laser alebo tank', 'atrament alebo tank', 'typy tlaciarni', 'aky typ tlaciarne'],
    answer: [
      'Laserová tlačiareň používa tonerový prášok. Je veľmi vhodná na častú kancelársku tlač, najmä textu; čiernobiele laserové modely bývajú rýchle a majú nízke prevádzkové náklady.',
      'Klasická atramentová tlačiareň používa atramentové kazety. Vie veľmi dobre tlačiť farby a fotografie, ale pri lacných modeloch s malými kazetami môže byť cena jednej strany vyššia.',
      'Tanková atramentová tlačiareň nemá malé jednorazové kazety ako bežná atramentová tlačiareň. Atrament sa dolieva z fľaštičiek do zásobníkov. Obstarávacia cena tlačiarne býva vyššia, ale pri väčšom objeme tlače má tankový systém spravidla veľmi nízku cenu za stranu.',
      'Najvhodnejší typ závisí od toho, koľko strán mesačne tlačíte, či potrebujete farbu/fotografie a aké sú ceny spotrebného materiálu pre konkrétny model.',
    ],
  },
  {
    id: 'naklady-na-stranu-typ-tlaciarne', intent: 'support', title: 'Ktorý typ tlačiarne má najlacnejšiu tlač', priority: 130,
    triggers: ['pri akom type je najlacnejsia tlac', 'najlacnejsia tlac laser tank atrament', 'co tlaci najlacnejsie', 'najlacnejsia cena za stranu', 'laser tank atrament cena za stranu', 'ktora tlaciaren ma najlacnejsiu prevadzku', 'najlacnejsia prevadzka tlaciarne'],
    answer: [
      'Pri vysokom objeme tlače má zvyčajne najnižšie náklady na jednu stranu tanková atramentová tlačiareň, pretože atrament sa dopĺňa z veľkoobjemových fľaštičiek.',
      'Pri prevažne čiernobielej kancelárskej tlači je veľmi výhodná aj čiernobiela laserová tlačiareň, najmä s vysokokapacitným tonerom. Výhodou je rýchlosť, odolnosť výtlačku a menšie riziko zasychania pri nepravidelnej tlači.',
      'Klasická lacná atramentová tlačiareň s malými kazetami má často najvyššiu cenu za stranu. Neplatí to však pre každý model, preto treba porovnávať cenu náplne a jej deklarovanú výťažnosť.',
      'Ak mi napíšete približný počet strán mesačne, či tlačíte čiernobielo alebo farebne a čo najčastejšie tlačíte, poradím vhodnejší typ tlačiarne.',
    ],
  },
  {
    id: 'cena-za-stranu-vypocet', intent: 'support', title: 'Ako vypočítať cenu jednej vytlačenej strany', priority: 130,
    triggers: ['cena za jednu stranu', 'cena za stranu', 'naklad na stranu', 'kolko stoji jedna strana', 'prepocet na stranu', 'pomer cena strana', 'cena toneru na stranu'],
    answer: [
      'Orientačná cena spotrebného materiálu na jednu stranu sa vypočíta ako cena náplne delená deklarovanou výťažnosťou. Napríklad toner za 20 € s výťažnosťou 2 000 strán vychádza približne na 0,01 € za stranu, teda 1 cent.',
      'Výťažnosť tonerov sa zvyčajne udáva podľa normovanej metodiky pri približne 5 % pokrytí strany. Reálna cena preto závisí od toho, čo tlačíte; plné grafiky spotrebujú výrazne viac.',
      'Pri farebnej laserovej tlači treba počítať so spotrebou štyroch farieb CMYK a podľa tlačiarne aj s ďalšími spotrebnými dielmi, napríklad valcom, pásom alebo fixačnou jednotkou.',
      'Napíšte mi presný model tlačiarne alebo označenie toneru. Ak máme uvedenú cenu a výťažnosť vhodných náplní, pomôžem vám ich porovnať aj podľa orientačnej ceny za stranu.',
    ],
  },
  {
    id: 'najlacnejsi-toner-bez-modelu', intent: 'support', title: 'Najlacnejší toner závisí od modelu tlačiarne', priority: 135,
    triggers: ['odporuc mi najlacnejsi toner do ciernbielej tlaciarne', 'odporuc najlacnejsi toner do ciernobielej tlaciarne', 'najlacnejsi toner do ciernobielej', 'najlacnejsi toner do farebnej', 'najlacnejsi toner pre farebnu tlaciaren', 'aky je najlacnejsi toner'],
    answer: [
      'Najlacnejší toner sa nedá bezpečne vybrať iba podľa toho, či je tlačiareň čiernobiela alebo farebná. Toner musí byť kompatibilný s presným modelom tlačiarne.',
      'Napíšte značku a presný model tlačiarne zo štítku, napríklad Brother HL-L2352DW alebo HP LaserJet M110w. Potom môžem z kompatibilných možností porovnať cenu, typ náplne a kapacitu.',
      'Pri rozhodovaní nepozerajte iba na cenu kazety. Toner za 25 € s kapacitou 3 000 strán môže byť výhodnejší než toner za 15 € s kapacitou 1 000 strán.',
    ],
  },
  {
    id: 'najlepsi-pomer-toner', intent: 'support', title: 'Najlepší pomer ceny a počtu strán', priority: 135,
    triggers: ['ktore tonery maju najlepsi pomer', 'najlepsi pomer cena strana', 'najvyhodnejsi toner na stranu', 'toner najlepsi cena vykon', 'najlacnejsi toner na jednu stranu', 'najlepsia cena za stranu toner'],
    answer: [
      'Najlepší pomer sa má porovnávať iba medzi tonermi kompatibilnými s tou istou tlačiarňou. Rozhodujúca nie je len cena kazety, ale najmä jej deklarovaná kapacita.',
      'Porovnanie robíme orientačne ako cena toneru ÷ deklarovaný počet strán. Vysokokapacitné XL/HC tonery preto často vychádzajú lacnejšie na jednu stranu, aj keď samotná kazeta stojí viac.',
      'Pri kompatibilnom, originálnom a renovovanom toneri treba okrem ceny za stranu zohľadniť aj kvalitu, požadovaný typ použitia a spoľahlivosť. Ak mi napíšete presný model tlačiarne, porovnám iba produkty, ktoré sú preň určené.',
    ],
  },
  {
    id: 'vyber-tlaciarne-podla-pouzitia', intent: 'support', title: 'Ako vybrať ekonomickú tlačiareň', priority: 120,
    triggers: ['aku tlaciaren kupit', 'odporuc tlaciaren', 'najlacnejsia tlaciaren na prevadzku', 'tlaciaren na vela tlace', 'tlaciaren na malo tlace', 'tlaciaren domov', 'tlaciaren do kancelarie'],
    answer: [
      'Ak tlačíte hlavne veľa čiernobieleho textu, zvyčajne dáva zmysel čiernobiela laserová tlačiareň s dostupným vysokokapacitným tonerom.',
      'Ak tlačíte veľa farebných strán a chcete nízke náklady na atrament, veľmi zaujímavá je tanková atramentová tlačiareň. Na fotografie je atramentová technológia spravidla vhodnejšia než laser.',
      'Ak tlačíte iba občas, treba myslieť aj na to, že atrament v tlačovej hlave môže pri dlhom nepoužívaní zasychať; laserová tlačiareň tento problém nemá.',
      'Pri kúpe preto porovnávajte nielen cenu tlačiarne, ale aj cenu a výťažnosť náplní, dostupnosť kompatibilných náplní a prípadné ďalšie spotrebné diely.',
    ],
  },
];

// Poznámka: znalostná databáza je jediný zdroj firemných faktov pre AI Tomáša.
// Ak sa obchodné podmienky zmenia, upravte najprv tento súbor a regression testy.
