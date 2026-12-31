import type { AdviceArticle } from './advice.ts';

export const XEROX_REGION_SLUG = 'xerox-vychodna-a-zapadna-norma';
export const XEROX_IDENTIFY_SLUG = 'ako-zistit-region-tlaciarne-xerox';
export const XEROX_CODES_SLUG = 'xerox-tonery-podla-regionov';
export const XEROX_ERROR_SLUG = 'xerox-tlaciaren-nerozpoznava-toner';

const path = (slug: string) => '/poradna/' + slug;
const links = [
  { href: path(XEROX_REGION_SLUG), label: 'Rozdiel medzi východnou a západnou normou' },
  { href: path(XEROX_IDENTIFY_SLUG), label: 'Ako zistiť región svojej tlačiarne Xerox' },
  { href: path(XEROX_CODES_SLUG), label: 'Prehľad kódov tonerov podľa regiónov' },
  { href: path(XEROX_ERROR_SLUG), label: 'Čo robiť, ak Xerox nerozpozná toner' },
];
const related = (slug: string) => [...links.filter(l => l.href !== path(slug)),
  { href: '/tlaciarne/xerox', label: 'Nájsť náplne podľa modelu Xerox' }];
const date = { published: '2026-12-31', updated: '2026-12-31' };
const c310Spec = { href: 'https://www.office.xerox.com/latest/C31SS-01M.PDF#page=8', label: 'Xerox C310 – technický list a objednávacie kódy podľa regiónu' };
const c310Manual = { href: 'https://download.support.xerox.com/pub/docs/C310/userdocs/any-os/en_GB/Xerox_C310_color_sfp_ug_en-US.pdf#page=205', label: 'Xerox C310 – návod, chyba nesprávneho regiónu a testovacie stránky' };
const c235Manual = { href: 'https://download.support.xerox.com/pub/docs/C235/userdocs/any-os/en_GB/C235_color_mfp_ug_en-US.pdf#page=261', label: 'Xerox C235 – používateľský návod a chyba regiónu' };
const b410Spec = { href: 'https://www.office.xerox.com/latest/B41SS-01.PDF#page=6', label: 'Xerox B410 – technický list, objednávacie kódy a regióny' };
const c410Spec = { href: 'https://www.office.xerox.com/latest/C41SS-01G.pdf#page=6', label: 'Xerox C410 – technický list, spoločné štandardné a regionálne vysokokapacitné kazety' };
const wc6515Manual = { href: 'https://download.support.xerox.com/pub/docs/WC6515/userdocs/any-os/en_GB/WorkCentre_6515_mfp_ug_en-us.pdf', label: 'Xerox WorkCentre 6515 – používateľský návod, stav spotrebného materiálu' };
const p7500Manual = { href: 'https://download.support.xerox.com/pub/docs/7500/userdocs/any-os/en/sys_admin_guide_ES.pdf#page=59', label: 'Xerox Phaser 7500 – administrátorský návod, regionálne priradenie kaziet' };

export const xeroxRegionAdvice: AdviceArticle[] = [
  {
    ...date, slug: XEROX_REGION_SLUG, category: 'vyber-naplne', readingMinutes: 4,
    title: 'Xerox – východná a západná norma tonerov: aký je rozdiel?',
    description: 'Čo znamená EEU a WEU, prečo má jedna tlačiareň rôzne kódy tonerov a ako si jednoducho vybrať správny variant.',
    answer: 'Východná norma (EEU) a západná norma (WEU) pri toneroch Xerox označujú regionálne verzie kazety, nie kvalitu tlače. Ak máte rovnaký presný model tlačiarne a úplný kód posledného funkčného tonera zodpovedá ponúkanému produktu, regionálny variant sedí. Ak kód nesedí, môže ísť o inú kapacitu, región alebo typ kazety. AI Tomáš vám pomôže porovnať označenia pred objednaním.',
    topics: ['Xerox', 'EEU', 'WEU', 'východná norma', 'západná norma', 'regionálny toner', 'regionalizácia', '006R04360', '006R04356'],
    sections: [
      { heading: 'Čo je východná a západná norma?', paragraphs: [
        'Ide o obchodné označenie regionálnej verzie spotrebného materiálu. Nie je to norma ISO ani označenie vyššej či nižšej kvality. Kazety pre rovnaký model môžu vyzerať rovnako, ale mať odlišné objednávacie číslo a elektronické regionálne označenie.',
        'Xerox používa rôzne regionálne skupiny podľa produktovej rady. Skratky EEU a WEU na našom webe rozlišujú východnú a západnú verziu; v dokumentácii výrobcu sa môžu objaviť iné názvy skupín. Neplatí jedno pravidlo pre všetky tlačiarne.',
      ] },
      { heading: 'Praktický príklad: Xerox C310 a C315', paragraphs: [
        'Čierny toner so štandardnou kapacitou má kód 006R04360 pre variant EEU a 006R04356 pre WEU. Obe označenia vyzerajú podobne, ale nie sú zameniteľné len na základe modelu tlačiarne. Ak vo vašom zariadení funguje toner 006R04360, hľadajte náhradu s týmto označením.',
        'Kód 006R04368 patrí vysokokapacitnému čiernemu variantu EEU – odlišný kód teda nemusí znamenať odlišný región. Vždy sa porovnáva aj kapacita, farba a presný model.',
      ] },
      { heading: 'Ktorý variant mám na Slovensku?', paragraphs: [
        'Pri mnohých tlačiarňach zo slovenskej distribúcie sa stretávame s verziou EEU. Napríklad v technickom liste C310 je Slovensko mimo vymenovanej skupiny západoeurópskych krajín. To je užitočná orientácia, nie dôkaz regiónu konkrétneho zariadenia.',
        'Tlačiareň môže pochádzať z dovozu, bazára alebo inej distribúcie; pri niektorých modeloch môže región určiť prvá náhradná kazeta. Ani jazyk menu, miesto kúpy, ani sériové číslo samy osebe nepotvrdia kompatibilitu.',
      ] },
      { heading: 'Ako vybrať toner bez zbytočného skúmania', steps: [
        'Odpíšte celý model tlačiarne a kód posledného funkčného tonera.',
        'Vyhľadajte kód na ToneryMAXIM a skontrolujte zhodu modelu, farby a kapacity.',
        'Pri odlišnom kóde alebo neznámom regióne sa poraďte s AI Tomášom. Nemusíte poznať skratku EEU ani WEU.',
      ], paragraphs: ['Týmto postupom netreba zisťovať technické nastavenia, ak poznáte fungujúcu kazetu. Pri opakovanom nákupe na tú istú tlačiareň môžete využiť aj označenie z predchádzajúcej objednávky, ak náplň fungovala.'] },
      { heading: 'Platí to aj pre originálne, kompatibilné a renovované tonery?', paragraphs: [
        'Áno, ak je daná kazeta regionálne viazaná. Správny región je podmienka výberu, nie záruka rozpoznania ľubovoľnej náhrady. Niekedy má výrobca spoločný kód pre viac regiónov, inokedy sa odlišujú aj kazety Sold a Metered určené pre rôzne typy nákupu alebo servisné zmluvy.',
      ] },
    ],
    faq: [
      { question: 'Je východná norma horšia ako západná?', answer: 'Nie. Regionálne označenie nevyjadruje kvalitu alebo výťažnosť. Vyberá sa podľa regiónu tlačiarne.' },
      { question: 'Stačí, že som tlačiareň kúpil na Slovensku?', answer: 'Nie ako jednoznačné potvrdenie. Najistejšie je porovnať kód poslednej funkčnej kazety a presný model.' },
      { question: 'Môžem objednať inú kapacitu?', answer: 'Áno, ak je pre váš model a regionálnu verziu podporovaná. Iný kód nechajte porovnať s existujúcou ponukou.' },
    ],
    links: related(XEROX_REGION_SLUG), sources: [c310Spec, c310Manual, b410Spec, c410Spec, p7500Manual],
  },
  {
    ...date, slug: XEROX_IDENTIFY_SLUG, category: 'vyber-naplne', readingMinutes: 5,
    title: 'Ako zistiť správny región tlačiarne Xerox?',
    description: 'Jednoduchý postup podľa funkčnej kazety, obalu alebo menu tlačiarne. Konkrétne návody pre Xerox C310, C235 a ďalšie modely.',
    answer: 'Najjednoduchšie je odpísať celé OEM označenie poslednej funkčnej náhradnej kazety a presný model tlačiarne. Ak toto označenie zodpovedá ponuke, netreba hľadať región v menu. Ak kód nemáte, niektoré modely zobrazujú región na testovacích stránkach; AI Tomáš pomôže vyhodnotiť údaj podľa presného modelu a verzie návodu.',
    topics: ['Xerox', 'ako zistiť región', 'EEU WEU', 'štítok tonera', 'OEM', 'C230', 'C235', 'C310', 'C315', 'B305', 'B310', 'B315', 'B410', 'C410', 'Phaser 6510', 'WorkCentre 6515'],
    sections: [
      { heading: 'Najrýchlejší spôsob: pozrite posledný funkčný toner', paragraphs: [
        'Na štítku kazety alebo jej pôvodného balenia hľadajte objednávací kód, napríklad 006R04360 či 106R03488. Kód odpíšte celý vrátane núl. Nerozhodujte podľa poslednej číslice, čiarového kódu ani podľa čísla série.',
        'Ak máte len štartovaciu kazetu, univerzálnu kazetu alebo náplň zo servisnej zmluvy, jej označenie nemusí jednoznačne určiť región. Pri farebnej tlačiarni môže pomôcť kód inej funkčnej farby z tej istej jednoznačne identifikovanej rodiny.',
      ], links: [{ href: '/poradna/ako-najst-toner-podla-oem-kodu', label: 'Kde nájsť objednávací kód kazety' }, { href: '/poradna/ako-najst-napln-fotoaparatom', label: 'Ako nájsť náplň pomocou fotografie' }] },
      { heading: 'Xerox C230 / C235, C310 / C315, B305 / B310 / B315, B410 a C410', paragraphs: [
        'V menu podporovaných modelov otvorte Nastavenia (Settings) → Riešenie problémov (Troubleshooting) → Testovacie stránky kvality tlače (Print Quality Test Pages). Na výtlačku hľadajte údaje o regióne tlačiarne a kazety.',
        'Ak sa zobrazuje hlásenie nesprávneho regiónu s kódom začínajúcim 42, prvá číslica po 42 v príslušných návodoch označuje región tlačiarne a druhá región kazety. Číselné označenia sa medzi modelmi alebo verziami dokumentácie môžu líšiť. Z čísla regiónu preto automaticky neodvodzujte objednávací kód.',
        'Názov položky menu môže byť odlišný v závislosti od jazyka a firmvéru. Ak možnosť nenájdete, použite štítok funkčnej kazety alebo sa poraďte.',
      ] },
      { heading: 'Xerox Phaser 6510 / WorkCentre 6515', paragraphs: [
        'Pozrite položku Spotrebný materiál (Supplies). Na WorkCentre 6515 ju nájdete cez Domov → Zariadenie → Spotrebný materiál; ťuknutím na konkrétnu kazetu zobrazíte podrobnosti. Ak máte prístup k lokálnemu webovému rozhraniu tlačiarne (Embedded Web Server), pozrite podrobnosti o spotrebnom materiáli.',
        'Nie každá verzia rozhrania zobrazuje celý objednávací kód alebo región. Údaj o percentách náplne nie je dôkaz regiónu. Ak kód v rozhraní chýba, pozrite kazetu alebo obal.',
      ] },
      { heading: 'Staršie modely Phaser, WorkCentre a VersaLink', paragraphs: [
        'Pre staršie tlačiarne sa postupy líšia. Pri Phaser 6500 a WorkCentre 6505 môže pomôcť konfiguračná stránka, pri iných modeloch prehľad spotrebného materiálu. Nepredpokladajte, že každý prehľad zobrazí regionálne nastavenie.',
        'Ak máte iba model tlačiarne, nevyberajte čakajúc, že podľa krajiny kúpy určíte región naisto. AI Tomáš vám poradí podľa konkrétneho modelu, označenia kazety alebo textu na výtlačku.',
      ] },
      { heading: 'Čo poslať AI Tomášovi, aby vám vedel poradiť', paragraphs: ['Stačia dva údaje, napríklad: „Mám Xerox C315 a doteraz mi fungoval toner 006R04360. Ktorý toner môžem kúpiť?“ Ak kód nemáte, napíšte presný model a text z menu alebo chybového hlásenia. Môžete použiť aj fotografiu štítku.'], note: 'Na fotografii zakryte sériové číslo, sieťové údaje a osobné údaje. Na overenie náplne ich spravidla nepotrebujeme.' },
    ],
    faq: [
      { question: 'Musím vyberať toner z tlačiarne?', answer: 'Nie, ak máte jeho obal alebo kód z predchádzajúcej úspešnej objednávky. Pri vyberaní kazety postupujte podľa návodu tlačiarne.' },
      { question: 'Dá sa región zistiť zo sériového čísla?', answer: 'Samotné sériové číslo, jazyk či krajina nákupu nestačia ako spoľahlivý dôkaz. Použite funkčný OEM kód alebo doložený údaj o regióne z príslušného modelu.' },
      { question: 'Mám iba číslo regiónu 2 alebo 5. Ktorý toner mám kúpiť?', answer: 'Najskôr overte model a verziu príslušného Xerox návodu. Číselné regionálne označenia sa nesmú univerzálne prenášať medzi modelmi; AI Tomáš pomôže s ďalším krokom.' },
    ],
    links: related(XEROX_IDENTIFY_SLUG), sources: [c310Manual, c235Manual, wc6515Manual,
      { href: 'https://download.support.xerox.com/pub/docs/B410/userdocs/any-os/en_GB/Xerox_B410_sfp_ug_en-US.pdf#page=231', label: 'Xerox B410 – používateľský návod, diagnostika nesprávneho regiónu' },
      { href: 'https://download.support.xerox.com/pub/docs/C410/userdocs/any-os/en_GB/Xerox_C410_sfp_ug_en-US.pdf#page=230', label: 'Xerox C410 – používateľský návod, diagnostika nesprávneho regiónu' }],
  },
  {
    ...date, slug: XEROX_CODES_SLUG, category: 'vyber-naplne', readingMinutes: 6,
    title: 'Prehľad tonerov Xerox podľa regiónov – EEU a WEU',
    description: 'Porovnajte úplné OEM kódy východných a západných tonerov najčastejších modelových radov Xerox. Praktická orientácia pred nákupom.',
    answer: 'Pri Xerox C310/C315 napríklad 006R04360 označuje čierny štandardný toner EEU, zatiaľ čo 006R04356 je jeho variant WEU. Porovnávajte celý kód, model, farbu a kapacitu. Nasledujúci prehľad je referenčný, nie zoznam skladových zásob. Pre aktuálnu ponuku vyhľadajte presný kód na našom webe, prípadne sa poraďte s AI Tomášom.',
    topics: ['Xerox OEM', 'EEU WEU', 'regionálne kódy', 'C310 C315', 'C230 C235', 'B305 B310 B315', 'B410 B415', 'C410 C415', 'Phaser 6000 6010 6020 6022 6510', 'WorkCentre 6015 6025 6027 6515', 'VersaLink C400 C405'],
    sections: [
      { heading: 'Ako čítať prehľad', paragraphs: ['K = čierna, C = azúrová, M = purpurová, Y = žltá. Pri každej skupine je uvedené poradie farieb alebo kapacít. Prehľad obsahuje vybrané zdokumentované rady. Nie všetky referenčné kódy máme v ponuke: aktuálne produkty a dostupnosť zistíte vyhľadaním kódu.'] },
      { heading: 'Xerox C310 / C315', paragraphs: ['Poradie kódov: K / C / M / Y. Štandard a vysoká kapacita používajú rôzne objednávacie kódy.'], bullets: [
        'EEU štandard: 006R04360 / 006R04361 / 006R04362 / 006R04363.',
        'WEU štandard: 006R04356 / 006R04357 / 006R04358 / 006R04359.',
        'EEU vysoká kapacita: 006R04368 / 006R04369 / 006R04370 / 006R04371.',
        'WEU vysoká kapacita: 006R04364 / 006R04365 / 006R04366 / 006R04367.',
      ] },
      { heading: 'Xerox C230 / C235', paragraphs: ['Poradie kódov: K / C / M / Y.'], bullets: [
        'EEU štandard: 006R04387 / 006R04388 / 006R04389 / 006R04390.',
        'WEU štandard: 006R04383 / 006R04384 / 006R04385 / 006R04386.',
        'EEU vysoká kapacita: 006R04395 / 006R04396 / 006R04397 / 006R04398.',
        'WEU vysoká kapacita: 006R04391 / 006R04392 / 006R04393 / 006R04394.',
      ] },
      { heading: 'Xerox B305 / B310 / B315', paragraphs: ['Čierne tonery, poradie: 3 000 / 8 000 / 20 000 strán podľa deklarovanej kapacity.'], bullets: [
        'EEU: 006R04379 / 006R04380 / 006R04381.',
        'WEU: 006R04376 / 006R04377 / 006R04378.',
      ] },
      { heading: 'Xerox B410 / VersaLink B415', paragraphs: ['Čierne tonery, poradie: 6 000 / 14 000 / 25 000 strán.'], bullets: [
        'EEU: 006R04728 / 006R04729 / 006R04730.',
        'WEU: 006R04725 / 006R04726 / 006R04727.',
      ] },
      { heading: 'Xerox C320 / C325', paragraphs: ['Poradie kódov: K / C / M / Y.'], bullets: [
        'EEU štandard: 006R04827 / 006R04824 / 006R04825 / 006R04826.',
        'WEU štandard: 006R04823 / 006R04820 / 006R04821 / 006R04822.',
        'EEU vysoká kapacita: 006R04835 / 006R04832 / 006R04833 / 006R04834.',
        'WEU vysoká kapacita: 006R04831 / 006R04828 / 006R04829 / 006R04830.',
      ] },
      { heading: 'Xerox B225 / B230 / B235', paragraphs: ['Technický list pre našu distribúciu uvádza čierny toner 006R04403 (3 000 strán) a 006R04404 (6 000 strán). V našom katalógu sú označené EEU. Pri iných kódoch porovnajte presný model a variant; z podobnosti čísel neodvodzujte kompatibilitu.'] },
      { heading: 'Xerox C410 / VersaLink C415', paragraphs: ['Poradie kódov: K / C / M / Y. Štandardné kódy sú v oboch regionálnych stĺpcoch technického listu rovnaké – nie každá kazeta je rozdelená na EEU a WEU.'], bullets: [
        'Štandard, spoločné kódy: 006R04677 / 006R04678 / 006R04679 / 006R04680.',
        'EEU vysoká kapacita: 006R04764 / 006R04765 / 006R04766 / 006R04767.',
        'WEU vysoká kapacita: 006R04685 / 006R04686 / 006R04687 / 006R04688.',
      ] },
      { heading: 'Phaser 6000 / 6010 a WorkCentre 6015', paragraphs: ['Poradie kódov: C / M / Y / K.'], bullets: [
        'EEU: 106R01631 / 106R01632 / 106R01633 / 106R01634.',
        'WEU: 106R01627 / 106R01628 / 106R01629 / 106R01630.',
      ] },
      { heading: 'Phaser 6020 / 6022 a WorkCentre 6025 / 6027', paragraphs: ['Poradie kódov: C / M / Y / K.'], bullets: [
        'EEU: 106R02760 / 106R02761 / 106R02762 / 106R02763.',
        'WEU: 106R02756 / 106R02757 / 106R02758 / 106R02759.',
      ] },
      { heading: 'Phaser 6510 / WorkCentre 6515', paragraphs: ['Poradie kódov: K / C / M / Y. Pri vysokokapacitných kazetách sú kódy čiernej a farebných kaziet v odlišných číselných radoch.'], bullets: [
        'EEU štandard: 106R03484 / 106R03481 / 106R03482 / 106R03483.',
        'WEU štandard: 106R03476 / 106R03473 / 106R03474 / 106R03475.',
        'EEU vysoká kapacita: 106R03488 / 106R03693 / 106R03694 / 106R03695.',
        'WEU vysoká kapacita: 106R03480 / 106R03690 / 106R03691 / 106R03692.',
      ] },
      { heading: 'VersaLink C400 / C405, vysoká kapacita', paragraphs: ['Poradie kódov: K / Y / C / M. Ďalšie kapacity sa líšia; pri inom čísle použite presný kód.'], bullets: [
        'EEU: 106R03532 / 106R03533 / 106R03534 / 106R03535.',
        'WEU: 106R03528 / 106R03529 / 106R03530 / 106R03531.',
      ] },
      { heading: 'WorkCentre 7120 / 7125 / 7220 / 7225', paragraphs: ['Poradie kódov: K / Y / M / C. Ide o predajné kazety (Sold); zmluvné Metered kazety majú vlastné označenia.'], bullets: [
        'EEU: 006R01461 / 006R01462 / 006R01463 / 006R01464.',
        'WEU: 006R01457 / 006R01458 / 006R01459 / 006R01460.',
      ] },
      { heading: 'Mám iný model alebo iné OEM označenie', paragraphs: ['Pre ďalšie rady Xerox (vrátane AltaLink, VersaLink, WorkCentre, Phaser, B a C) použite vyhľadávanie podľa celého OEM kódu. Katalóg ToneryMAXIM obsahuje aj ďalšie regionálne verzie; pokiaľ pri vašom kóde nemáme produkt, nepredpokladajte zhodu s podobným číslom. AI Tomáš porovná skutočnú ponuku a pri neistote odporučí overenie.'] },
    ],
    faq: [
      { question: 'Mám Xerox C310 a fungoval mi kód 006R04360. Je to EEU?', answer: 'Áno, v referenčnom prehľade C310/C315 je 006R04360 štandardný čierny variant EEU. Ak zodpovedá presnému modelu a bola to funkčná kazeta, regionálna verzia sedí.' },
      { question: 'Sú všetky uvedené kódy v predaji?', answer: 'Nie nevyhnutne. Ide o technický prehľad, dostupnosť sa overuje podľa aktuálnej ponuky ToneryMAXIM.' },
      { question: 'Musí sa vymeniť aj valec, ak vyberám iný región?', answer: 'Nie automaticky. Niektoré zobrazovacie jednotky majú spoločné označenie pre oba regióny; vždy porovnajte kód konkrétneho dielu.' },
    ],
    links: related(XEROX_CODES_SLUG), sources: [
      c310Spec, b410Spec, c410Spec,
      { href: 'https://webshop.acknowledge.nl/en/catalog/file/download/product_id/1121907/index/0/#page=7', label: 'Xerox C320/C325 – technický list s objednávacími kódmi' },
      { href: 'https://www.asep.sk/files/prospekty/b225_b230_b235_prospekt_cz.pdf#page=4', label: 'Xerox B225/B230/B235 – technický list pre našu distribúciu' },
      { href: 'https://nextteam.sk/wp-content/uploads/2023/05/Xerox-C230-C235.pdf#page=4', label: 'Technický list Xerox C230/C235 – regionálne objednávacie kódy' },
      { href: 'https://www.shoprbc.com/images/products/rbc_icecat/_documents_/126/mmo_96677126_1683194373_0653_532.pdf#page=7', label: 'Technický list Xerox B305/B310/B315 – kódy podľa distribučnej oblasti' },
      { href: 'https://www.office.xerox.com/latest/V4BSS-010.pdf#page=13', label: 'Technický list Xerox VersaLink B415' },
      { href: 'https://www.office.xerox.com/latest/V4CSS-01G.pdf#page=12', label: 'Technický list Xerox VersaLink C415' },
      { href: 'https://www.tonersyp.sk/poradna/najcastejsie-chyby-po-vlozeni-tonera-do-tlaciarne-xerox-92n', label: 'Odborná poradňa Tonersyp – regionalizácia starších Xerox kaziet' },
      { href: 'https://www.store.xerox.eu/ie_EN/phaser/6020/phaser-6020-p-6668.htm', label: 'Xerox Store – Phaser 6020, západné objednávacie kódy' },
      { href: 'https://www.store.xerox.eu/ie_EN/phaser/6510/phaser-6510-p-7770.htm', label: 'Xerox Store – Phaser 6510, západné objednávacie kódy' },
      { href: 'https://www.profibiuro.pl/images/Instrukcja_regionalizacji_dla_Xerox_651x.pdf', label: 'Porovnanie regiónov Xerox 651x a príklad údajov vo webovom rozhraní' },
      { href: 'https://www.cartridgeweb.com/storage/media/e-catalog/pdf/CW_Catalogue_%28EU%29_for_CW_Products_Nov_2024.pdf#page=25', label: 'Cartridge Web – katalóg regionálnych verzií VersaLink C400/C405' },
      { href: 'https://www.iteminc.info/dlcuploads/Xerox-WorkCentre-7220--7225-Parts-Catalog-66c7466c4ea81.pdf#page=21', label: 'Xerox WorkCentre 7220/7225 – servisný katalóg dielov a typov kaziet' },
    ],
  },
  {
    ...date, slug: XEROX_ERROR_SLUG, category: 'riesenie-problemov', readingMinutes: 4,
    title: 'Prečo tlačiareň Xerox nerozpoznáva nový toner?',
    description: 'Riešenie nesprávneho regiónu, chyby 42 a ďalších hlásení po výmene originálneho, kompatibilného alebo renovovaného tonera Xerox.',
    answer: 'Ak Xerox zobrazí hlásenie o nesprávnom regióne, porovnajte model tlačiarne a celý kód novej a poslednej funkčnej kazety. Na podporovaných modeloch chyba začínajúca 42 môže upozorniť na nesúlad regiónov. Pri iných hláseniach môže ísť o osadenie, čip, typ kazety alebo poruchu. Nevykonávajte náhodný reset ani zmenu regiónu; AI Tomáš vám poradí s postupom podľa modelu.',
    topics: ['Xerox', 'nerozpoznáva toner', 'nekompatibilná kazeta', 'kartridž', 'chyba 42', 'region mismatch', 'nesprávny región', 'CRUM', 'EEU WEU', 'čip tonera'],
    sections: [
      { heading: '1. Zistite, čo tlačiareň hlási', paragraphs: [
        'Ak sa na displeji zobrazí Printer Region Mismatch alebo podobné hlásenie, kazeta nemusí zodpovedať regiónu zariadenia. Pri niektorých modeloch Xerox má chyba regiónu tvar kódu začínajúceho 42.',
        'Hlásenia Invalid Cartridge, Incompatible Cartridge alebo CRUM nemusia vždy znamenať nesprávny región. Príčina môže súvisieť aj s komunikáciou čipu, typom kazety či kompatibilitou. Odpíšte celé hlásenie vrátane všetkých číslic.',
      ] },
      { heading: '2. Porovnajte kód novej a poslednej funkčnej kazety', paragraphs: [
        'Napríklad pri Xerox C310 je 006R04360 EEU a 006R04356 WEU. Rovnaký model tlačiarne ešte neoprávňuje zameniť tieto kódy. Iný kód môže tiež označovať inú farbu, kapacitu alebo zmluvný typ kazety.',
        'Ak stará kazeta fungovala, porovnajte jej označenie s novou. Ak nepoznáte región, použite návod pre konkrétny model alebo sa poraďte pred ďalším nákupom.',
      ], links: [{ href: path(XEROX_CODES_SLUG), label: 'Porovnať regionálne objednávacie kódy' }, { href: path(XEROX_IDENTIFY_SLUG), label: 'Ako zistiť región tlačiarne' }] },
      { heading: '3. Ak je regionálna verzia správna, skontrolujte osadenie', steps: [
        'Podľa návodu zariadenia overte odstránenie prepravných poistiek, krytov a tesniacich prvkov.',
        'Neotvárajte telo kazety ani sa nedotýkajte čipu alebo optických plôch. Kazetu vložte správnym smerom, nikdy násilím.',
        'Poznačte si chybové hlásenie. Ak pôvodný toner ešte máte, podľa návodu skúste, či ho tlačiareň rozpozná.',
      ], paragraphs: ['Ak chyba zostala, nepovažujte zhodný región za záruku funkčnosti kazety – treba overiť čip, osadenie, model a firmware.'] },
      { heading: '4. Dá sa zmeniť región tlačiarne?', paragraphs: [
        'Možnosti sa líšia podľa modelu a regionálneho nastavenia. Pri niektorých zariadeniach existuje výrobcom určený servisný postup, nie univerzálny reset. Žiadnu zmenu regiónu ani neoficiálnu aktualizáciu firmvéru nevykonávajte naslepo.',
        'Praktickejšie je najprv vybrať kazetu zodpovedajúcu skutočnému regiónu. Pri nejasnom alebo zmluvnom zariadení sa obráťte na podporu Xerox.',
      ] },
      { heading: '5. Požiadajte o pomoc s konkrétnou kazetou', paragraphs: ['AI Tomášovi napíšte presný model, kód poslednej funkčnej kazety, kód novej kazety a chybové hlásenie. Ak ste toner kúpili u nás a ani správne osadenie nepomáha, pomôžeme preveriť príčinu a ďalší postup.'], links: [{ href: '/reklamacia-online', label: 'Online reklamácia zakúpenej kazety' }, { href: '/kontakt', label: 'Kontakt na podporu' }] },
    ],
    faq: [
      { question: 'Znamená chyba 42, že je toner pokazený?', answer: 'Nie nevyhnutne. Pri modeloch, ktoré používajú tento kód na nesprávny región, najprv overte kompatibilitu. Podrobný význam závisí od modelu a návodu.' },
      { question: 'Mám Xerox z inej krajiny. Pomôže originálny toner?', answer: 'Iba ak ide o správny typ a regionálnu verziu. Aj originálne kazety môžu byť regionálne viazané.' },
      { question: 'Môžem dať do tlačiarne inú kazetu rovnakej farby?', answer: 'Len ak je konkrétny kód podporovaný pre váš model, región a typ zariadenia. Pri nejasnosti sa najprv poraďte.' },
    ],
    links: related(XEROX_ERROR_SLUG), sources: [c310Manual, c235Manual, p7500Manual],
  },
];
