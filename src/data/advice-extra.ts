import { MAXIM_CHIP_FACT } from "../lib/maxim-guarantee-copy.ts";
import type { AdviceArticle } from "./advice";
import { hpPlusAdviceArticle } from './hp-plus-advice.ts';
import { photoSearchAdvice } from './photo-search-advice.ts';

const dates = { published: "2026-08-14", updated: "2026-08-14" };

export const additionalAdviceArticles: AdviceArticle[] = [
  {
    published: "2026-12-31", updated: "2026-12-31", category: "vyber-naplne",
    slug: "hp-4302fdw-tonery-220a-alebo-220x", readingMinutes: 4,
    title: "HP 4302fdw: tonery 220A alebo 220X?",
    description: "Presné kódy štyroch farieb HP 220A a 220X, rozdiel vo výťažnosti, porovnanie ceny za stranu a kontrola čipu pred nákupom.",
    answer: "Pre európsky model HP Color LaserJet Pro MFP 4302fdw výrobca uvádza tonery HP 220A a HP 220X. 220A je štandardná kapacita, 220X vyššia kapacita: pri origináloch HP je deklarovaných pre čiernu kazetu približne 2 000 alebo 7 500 strán a 1 800 alebo 5 500 strán na farebnú kazetu. Vyššiu kapacitu porovnávajte podľa ceny za stranu. Pri alternatívnej kazete overte presný model, deklarovanú výťažnosť a aktuálnu kompatibilitu čipu.",
    topics: ["HP Color LaserJet Pro MFP 4302fdw", "HP 220A", "HP 220X", "W2200X", "CMYK sada", "výťažnosť tonera"],
    sections: [
      {
        heading: "Ktorý toner patrí do HP 4302fdw",
        paragraphs: ["Pri výmene jednej farby vyberte jej úplný kód. Písmeno A alebo X označuje kapacitu, nie farbu. Podľa špecifikácie HP sú pre tento model určené tieto štyri dvojice."],
        bullets: [
          "Čierna: W2200A / W2200X.",
          "Azúrová: W2201A / W2201X.",
          "Žltá: W2202A / W2202X.",
          "Purpurová: W2203A / W2203X.",
        ],
        note: "Pri tlačiarni kúpenej v inom regióne si overte označenia pôvodných kaziet a regionálnu kompatibilitu.",
      },
      {
        heading: "Kedy sa oplatí 220X a kedy 220A",
        paragraphs: [
          "HP uvádza pre originálnu čiernu 220A približne 2 000 strán a pre 220X približne 7 500. Pri jednotlivých farebných origináloch je deklarovaných približne 1 800 a 5 500 strán. Hodnoty vychádzajú zo štandardizovanej skúšky ISO/IEC 19798; skutočná spotreba sa mení s obsahom výtlačku.",
          "Pri častej firemnej tlači je vyššia kapacita výhodná, ak je cena za jednu deklarovanú stranu nižšia. Pri malej spotrebe môže uprednostnenie 220A znížiť počiatočný výdavok. Pre každý toner vydeľte jeho aktuálnu cenu jeho vlastnou deklarovanou výťažnosťou; pri kompatibilnom produkte použite údaj z konkrétnej ponuky, nie automaticky údaj originálu.",
        ],
        note: "Výťažnosti štyroch kaziet v CMYK sade sa pri farebnej tlači nesčítavajú. Tlačiareň spotrebúva jednotlivé farby nerovnomerne.",
      },
      {
        heading: "Jednotlivý toner alebo kompletná CMYK sada",
        paragraphs: ["Ak chýba iba jedna farba, môžete kúpiť jej samostatnú kazetu. Ak potrebujete doplniť všetky štyri, porovnajte aktuálnu cenu sady 220A alebo 220X so súčtom rovnakých samostatných kaziet. Na stránke modelu si môžete pozrieť kompatibilné aj originálne varianty s aktuálnou dostupnosťou."],
        links: [
          { href: "/produkt/hp-220a-cmyk-kompatibilna-sada-tonerov-nefunguje-v-hp", label: "Kompatibilná sada HP 220A (4 ks)" },
          { href: "/produkt/hp-220x-cmyk-kompatibilna-sada-tonerov-nefunguje-v-hp", label: "Kompatibilná sada HP 220X (4 ks)" },
          { href: "/tlaciarne/hp/hp-color-laserjet-pro-mfp-4302fdw", label: "Všetky ponuky pre HP 4302fdw" },
        ],
      },
      {
        heading: "Dôležité: čip a dynamické zabezpečenie HP",
        paragraphs: ["HP pri tomto modeli uvádza dynamické zabezpečenie, ktoré môže odmietnuť kazetu s čipom iného výrobcu. Aktualizácia firmvéru môže ovplyvniť rozpoznanie alternatív. Pri kompatibilnom toneri si preto skontrolujte konkrétny údaj o čipe a pri pochybnostiach nám pred nákupom pošlite presný model, verziu firmvéru a označenie kazety.", "Ak už zakúpenú kazetu tlačiareň nerozpoznala, najskôr overte označenie, prepravné poistky a správne osadenie podľa návodu. Ak chyba zostáva, obráťte sa na našu podporu; čip ani kazetu násilím neupravujte. Nejde o bezpodmienečnú garanciu funkčnosti po každej budúcej aktualizácii."],
        links: [
          { href: "/poradna/aktualizacia-firmveru-a-kompatibilny-toner", label: "Firmvér a kompatibilné tonery" },
          { href: "/reklamacia-online", label: "Online reklamácia" },
        ],
      },
    ],
    faq: [
      { question: "Funguje HP 220X v HP Color LaserJet Pro MFP 4302fdw?", answer: "Áno, originálne kazety série HP 220X sú podľa HP určené pre tento európsky model. Pri alternatívnej kazete treba overiť čip, región a aktuálny firmvér." },
      { question: "Aký je rozdiel medzi W2200A a W2200X?", answer: "Obe sú čierne kazety pre daný model. Originál W2200A má deklarovanú výťažnosť približne 2 000 strán, W2200X približne 7 500 strán; skutočný výsledok závisí od tlače." },
      { question: "Potrebujem kúpiť celú farebnú sadu?", answer: "Nie. Ak je potrebné vymeniť len jednu farbu, môžete kúpiť príslušnú samostatnú kazetu. CMYK sada obsahuje všetky štyri farby." },
    ],
    links: [
      { href: "/tlaciarne/hp/hp-color-laserjet-pro-mfp-4302fdw", label: "Tonery a náplne pre HP 4302fdw" },
      { href: "/oem/w2200a", label: "Porovnať čierne tonery W2200A" },
      { href: "/oem/w2200x", label: "Porovnať čierne tonery W2200X" },
      { href: "/kontakt", label: "Overiť kompatibilitu u ToneryMAXIM" },
    ],
    sources: [
      { href: "https://www.hp.com/sk-sk/products/printers/product-details/product-specifications/2100840201", label: "HP Slovensko – špecifikácie a náhradné kazety pre 4302fdw" },
      { href: "https://www.hp.com/sk-sk/products/printers/product-details/2100840201", label: "HP Slovensko – informácie o dynamickom zabezpečení tlačiarne" },
    ],
  },
  {
    published: "2026-12-31", updated: "2026-12-31", category: "vyber-naplne",
    slug: "hp-3302fdw-tonery-219a-alebo-219x", readingMinutes: 4,
    title: "HP 3302fdw: tonery 219A alebo 219X?",
    description: "Ako vybrať kompatibilnú CMYK sadu HP 219X pre HP Color LaserJet Pro MFP 3302fdw, porovnať 219A a overiť čip.",
    answer: "Pre európsku tlačiareň HP Color LaserJet Pro MFP 3302fdw (499Q8F) určuje HP kazety 219A a 219X. Štvorfarebná sada 219X obsahuje W2190X, W2191X, W2192X a W2193X. Pri nákupe rozlišujte kompatibilnú sadu, renovovanú sadu a štyri samostatné kazety. V ToneryMAXIM si môžete otvoriť konkrétnu kompatibilnú sadu 219X alebo 219A s aktuálnou cenou, dostupnosťou a údajmi o čipe.",
    topics: ["HP Color LaserJet Pro MFP 3302fdw", "HP 219X CMYK sada", "HP 219A", "W2190X", "W2191X", "W2192X", "W2193X"],
    sections: [
      {
        heading: "Kde nájdete kompletnú kompatibilnú sadu pre HP 3302fdw",
        paragraphs: ["Ak potrebujete naraz všetky štyri farby, hľadajte balenie so štyrmi samostatnými kazetami, nie iba jeden toner s označením 219X. V našom katalógu sú samostatné ponuky pre oba kapacitné varianty. Cenu, aktuálnu dostupnosť a údaj o čipe overte priamo v detaile konkrétnej ponuky."],
        links: [
          { href: "/produkt/hp-219x-cmyk-kompatibilna-sada-tonerov", label: "Kompatibilná sada HP 219X CMYK (4 ks)" },
          { href: "/produkt/hp-219a-cmyk-kompatibilna-sada-tonerov", label: "Kompatibilná sada HP 219A CMYK (4 ks)" },
          { href: "/tlaciarne/hp/hp-color-laserjet-pro-mfp-3302fdw", label: "Všetky tonery pre HP Color LaserJet Pro MFP 3302fdw" },
        ],
      },
      {
        heading: "Presné kódy a deklarovaná výťažnosť jednotlivých farieb",
        paragraphs: ["Podľa technických údajov HP sa rady 219A a 219X líšia najmä výťažnosťou originálnych kaziet. Číslo v kóde označuje farbu, prípona A alebo X kapacitný variant."],
        bullets: [
          "Čierna: W2190A (1 300 strán) / W2190X (3 200 strán).",
          "Azúrová: W2191A (1 200 strán) / W2191X (2 500 strán).",
          "Žltá: W2192A (1 200 strán) / W2192X (2 500 strán).",
          "Purpurová: W2193A (1 200 strán) / W2193X (2 500 strán).",
        ],
        note: "Ide o približné výťažnosti originálnych kaziet podľa ISO/IEC 19798 pri nepretržitej tlači. Pri alternatívach použite deklarovanú výťažnosť z detailu výrobku. Výťažnosti štyroch farieb sa nesčítavajú.",
      },
      {
        heading: "Akú sadu vybrať pri pravidelnej kancelárskej tlači",
        paragraphs: ["Pri častej tlači porovnajte cenu za stranu čiernej a každej farebnej kazety zvlášť. Vyššia kapacita 219X sa oplatí, ak je cena za deklarovanú stranu nižšia a kazety stihnete využiť. Pri občasnej tlači môže byť 219A vhodnejšia z hľadiska počiatočného výdavku.", "Pri porovnaní predajcov kontrolujte, či ide o rovnakú kapacitu, všetky štyri farby a rovnaký typ výrobku. Nová kompatibilná sada nie je totožná s renovovanou sadou ani s originálnymi tonermi. Najnižšia cena jednej kazety nehovorí, koľko bude stáť celý CMYK sada štyroch tonerov."],
        links: [{ href: "/poradna/ako-vypocitat-cenu-za-stranu", label: "Ako porovnať cenu za vytlačenú stranu" }],
      },
      {
        heading: "Overenie čipu, firmvéru a regiónu tlačiarne",
        paragraphs: ["HP 3302fdw používa dynamické zabezpečenie. HP upozorňuje, že čipy alebo obvody iných výrobcov môžu byť odmietnuté; nastavenie či aktualizácia firmvéru môže ovplyvniť rozpoznanie kazety. Informácia o aktuálnej verzii čipu v konkrétnej ponuke nie je bezpodmienečnou zárukou funkčnosti po každej budúcej aktualizácii.", "Pred objednaním skontrolujte celý model (3302fdw), región zariadenia a kódy používaných kaziet. Ak si nie ste istí, pošlite nám tieto informácie a verziu firmvéru. Pri nerozpoznaní náplne postupujte podľa návodu výrobcu, kazetu ani čip mechanicky neupravujte."],
        links: [{ href: "/poradna/aktualizacia-firmveru-a-kompatibilny-toner", label: "Firmvér a alternatívne kazety" }, { href: "/kontakt", label: "Overiť kompatibilitu pred objednaním" }],
      },
    ],
    faq: [
      { question: "Fungujú HP 219X v HP Color LaserJet Pro MFP 3302fdw?", answer: "Originálne kazety 219X sú podľa HP určené pre tento európsky model. Pri alternatíve overte označenie, čip a aktuálny firmvér." },
      { question: "Ktoré štyri kazety sú v sade 219X CMYK?", answer: "Čierna W2190X, azúrová W2191X, žltá W2192X a purpurová W2193X. Skontrolujte, že balenie obsahuje všetky štyri." },
      { question: "Musím meniť všetky štyri farby naraz?", answer: "Nie. Ak tlačiareň vyžaduje iba jednu farbu, vyberte jej samostatnú kazetu. Sada je praktická pri doplnení všetkých štyroch." },
    ],
    links: [
      { href: "/tlaciarne/hp/hp-color-laserjet-pro-mfp-3302fdw", label: "Tonery HP 3302fdw" },
      { href: "/produkt/hp-219x-cmyk-kompatibilna-sada-tonerov", label: "Kompatibilná sada HP 219X" },
      { href: "/produkt/hp-219a-cmyk-kompatibilna-sada-tonerov", label: "Kompatibilná sada HP 219A" },
    ],
    sources: [
      { href: "https://www.hp.com/sk-sk/products/printers/product-details/product-specifications/2101440398", label: "HP Slovensko – špecifikácie a náhradné kazety pre 3302fdw" },
      { href: "https://www.hp.com/sk-sk/products/printers/product-details/2101440398", label: "HP Slovensko – dynamické zabezpečenie HP 3302fdw" },
    ],
  },
  hpPlusAdviceArticle,
  photoSearchAdvice,
  {
    ...dates, updated: "2026-12-20", category: "riesenie-problemov", slug: "hp-supply-memory-error-co-robit", readingMinutes: 6,
    title: "HP Supply Memory Error: čo chyba znamená a čo skontrolovať",
    description: "Presný diagnostický postup pri chybe Supply Memory Error: kompatibilita kazety, ochranné prvky, čip, kontakty, osadenie a firmvér.",
    answer: "Supply Memory Error znamená, že tlačiareň nevie správne prečítať údaje z kazety. Najskôr overte úplný OEM kód a model tlačiarne, odstráňte všetky prepravné prvky, kazetu znovu osaďte a vizuálne skontrolujte čip. Ak pôvodná kazeta funguje a nová nie, pravdepodobnou príčinou je čip, nesprávny variant alebo jeho nekompatibilita s aktuálnym firmvérom.",
    topics: ["HP Supply Memory Error", "chyba pamäte spotrebného materiálu", "HP toner", "čip tonera"],
    sections: [
      { heading: "Čo tlačiareň pri tejto chybe kontroluje", paragraphs: ["Kazeta komunikuje s tlačiarňou prostredníctvom čipu a kontaktov. Zariadenie kontroluje identifikáciu spotrebného materiálu a údaje potrebné na jeho prevádzku. Chyba preto nemusí znamenať prázdny toner."], bullets: ["správny model kazety", "nepoškodený čip", "čisté a dosadajúce kontakty", "podporovaný región a firmvér"] },
      { heading: "Bezpečný postup bez rozoberania kazety", paragraphs: ["Tlačiareň vypnite, počkajte približne desať sekúnd a kazetu vyberte podľa návodu. Skontrolujte poistky a pásky, potom ju vložte rovno až do koncovej polohy. Kontaktov sa nedotýkajte a nepoužívajte tekutiny."], bullets: ["Porovnajte OEM kód s pôvodnou kazetou.", "Odfoťte presné hlásenie.", "Vyskúšajte pôvodnú známu funkčnú kazetu."] },
      { heading: "Kde overiť vhodný toner a vyriešiť chybu",
        paragraphs: ["Pred objednaním novej kazety pošlite presný model, OEM kód a hlásenie Supply Memory Error. Pomôžeme rozlíšiť nesprávnu kazetu od problému čipu. " + MAXIM_CHIP_FACT + " Pri tlačiarni s aktivovaným HP+ používajte originálne kazety. Na e-mail odpovieme najneskôr do 24 hodín."],
        links: [{ href: "/tlaciarne/hp", label: "Náplne pre presný model HP" }, { href: "/poradna/aktualizacia-firmveru-a-kompatibilny-toner", label: "Pomoc po aktualizácii firmvéru" }, { href: "/kontakt", label: "Overiť správnu kazetu" }, { href: "/reklamacia-online", label: "Online reklamácia náplne kúpenej u nás" }],
      },
      { heading: "Kedy riešiť reklamáciu alebo firmvér", paragraphs: ["Ak pôvodná kazeta funguje a nová po opätovnom vložení nie, ďalšie náhodné resetovanie nepomáha. Predajcovi pošlite model tlačiarne, OEM kód, fotografiu čipu a verziu firmvéru. Návrat na starší firmvér nerobte bez oficiálneho postupu výrobcu."], note: "Kazetu násilím neupravujte. Mechanický zásah môže skomplikovať diagnostiku aj reklamáciu." },
    ],
    faq: [
      { question: "Je Supply Memory Error dôkaz, že je toner prázdny?", answer: "Nie. Ide o problém identifikácie alebo komunikácie kazety, nie o priame meranie množstva prášku." },
      { question: "Pomôže vyčistiť čip alkoholom?", answer: "Bez pokynu výrobcu nie. Najprv vykonajte iba vizuálnu kontrolu; nevhodná kvapalina alebo statická elektrina môžu čip poškodiť." },
      { question: "Môže chybu spôsobiť aktualizácia?", answer: "Pri niektorých alternatívnych čipoch áno. Najskôr však vylúčte nesprávny kód, neodstránenú poistku a zlé osadenie." },
    ],
    links: [{ href: "/poradna/tlaciaren-po-vymene-nerozpoznala-toner", label: "Kazeta nebola rozpoznaná" }, { href: "/poradna/toner-bez-cipu-no-chip-co-to-znamena", label: "Toner bez čipu" }, { href: "/kontakt", label: "Poslať chybu na kontrolu" }],
  },
  {
    ...dates, updated: "2026-12-20", category: "riesenie-problemov", slug: "brother-replace-toner-po-vymene", readingMinutes: 7,
    title: "Brother stále hlási Replace Toner po výmene: správny postup",
    description: "Ako odlíšiť neosadenú kazetu, nesprávnu kombináciu toner–valec, neaktivovaný mechanizmus a počítadlo konkrétneho modelu Brother.",
    answer: "Ak Brother po výmene stále hlási Replace Toner, overte presný kód TN kazety, správne spojenie tonerovej kazety s jednotkou DR a úplné zasunutie zostavy. Nový toner musí aktivovať mechanizmus rozpoznania konkrétneho modelu. Univerzálny reset nepoužívajte: postup resetu sa líši podľa tlačiarne a pri niektorých modeloch sa má vykonať iba podľa oficiálneho návodu.",
    topics: ["Brother Replace Toner", "Brother toner reset", "TN kazeta", "DR valec"],
    sections: [
      { heading: "Najskôr rozlíšte toner TN a valec DR", paragraphs: ["V mnohých tlačiarňach Brother sa toner vkladá do samostatného optického valca. Hlásenie Toner a hlásenie Drum sa týkajú iných dielov. Nesprávne zacvaknutie kazety do jednotky DR môže zabrániť rozpoznaniu."], bullets: ["TN označuje tonerovú kazetu.", "DR označuje optický valec.", "Oba diely musia patriť do presnej modelovej rodiny."] },
      { heading: "Príklad: Brother DCP-L2532DW – TN-2411, TN-2421 alebo DR-2401?",
        paragraphs: ["Výrobca pre európsky model Brother DCP-L2532DW uvádza štandardný toner TN-2411, toner s vyššou kapacitou TN-2421 a samostatný optický valec DR-2401. Pri hlásení Replace Toner nekupujte automaticky nový valec. Najskôr overte, či je problém v tonerovej kazete a jej osadení. Ak hľadáte kompatibilnú náhradu, v ToneryMAXIM nájdete TN-2421 aj modelový prehľad všetkých priradených náplní.", "Ak tlačiareň kazetu stále nerozpoznáva, pošlite model, označenie tonera a chybové hlásenie. Na e-mail odpovieme najneskôr do 24 hodín; pri nákupe u nás môžete využiť online reklamáciu."],
        links: [{ href: "/tlaciarne/brother/brother-dcp-l2532dw", label: "Všetky náplne pre Brother DCP-L2532DW" }, { href: "/produkt/brother-tn-2421-cierny-kompatibilny-toner", label: "Brother TN-2421 – kompatibilný čierny toner" }, { href: "/produkt/brother-dr-2401-cierny-kompatibilny-opticky-valec", label: "Brother DR-2401 – samostatný kompatibilný valec" }, { href: "/reklamacia-online", label: "Online reklamácia" }, { href: "https://www.brother.eu/-/media/Product-Downloads/Devices/Printers/DCP/DCPL2532DW/sk/Brother-DCP-L2532DW_Datasheet_SK.ashx#page=5", label: "Oficiálne technické údaje Brother DCP-L2532DW, strana 5" }],
      },
      { heading: "Kontrola osadenia", paragraphs: ["Zostavu vyberte podľa návodu, toner odpojte od valca a znovu ho vložte, kým poistka správne nezapadne. Odstráňte prepravný kryt a tesnenie určené výrobcom kazety. Potom zasuňte celú zostavu bez násilia."], bullets: ["Skontrolujte celý OEM kód.", "Neposúvajte páčky, ktoré návod nespomína.", "Po zatvorení krytu počkajte na inicializáciu."] },
      { heading: "Reset len pre konkrétny model", paragraphs: ["Niektoré modely používajú automatické rozpoznanie, iné majú výrobcom určený postup cez ovládací panel. Postup z iného modelu môže meniť nesprávne počítadlo alebo prekryť skutočný problém."], note: "Vyhľadajte oficiálny návod podľa celého modelu tlačiarne, nie iba podľa podobnej číselnej rady." },
    ],
    faq: [
      { question: "Aký kompatibilný toner použiť do Brother DCP-L2532DW?", answer: "Výrobca uvádza TN-2411 a TN-2421. Kompatibilný TN-2421 nájdete v ToneryMAXIM podľa presného modelu DCP-L2532DW. Ak kazeta nie je rozpoznaná, overíme model, kód a hlásenie; na e-mail odpovieme najneskôr do 24 hodín." },
      { question: "Mám resetovať aj optický valec?", answer: "Nie, ak ste menili iba toner. Počítadlo valca sa resetuje iba pri výmene valca a podľa postupu konkrétneho modelu." },
      { question: "Prečo pôvodná kazeta funguje a nová nie?", answer: "Nová môže mať nesprávny kód, zle osadený mechanizmus alebo výrobnú chybu. Tento porovnávací test je užitočný pre reklamáciu." },
      { question: "Je TN-2420 to isté ako TN-2421?", answer: "Nie automaticky. Ide o regionálne odlišné rodiny; vždy rozhoduje presný model tlačiarne a trh." },
    ],
    links: [{ href: "/poradna/toner-alebo-opticky-valec", label: "Toner alebo valec" }, { href: "/tlaciarne/brother", label: "Tlačiarne Brother" }, { href: "/kontakt", label: "Overiť presný model" }],
  },
  {
    ...dates, category: "riesenie-problemov", slug: "opakujuce-sa-bodky-na-vytlacku", readingMinutes: 6,
    title: "Opakujúce sa bodky na výtlačku: toner, valec alebo fixačná jednotka?",
    description: "Diagnostika pravidelne sa opakujúcich bodiek podľa rozostupu, farby a testovacej strany bez zbytočnej výmeny dielov.",
    answer: "Pravidelne sa opakujúca bodka zvyčajne vzniká na rotujúcom diele. Zmerajte vzdialenosť medzi rovnakými bodkami, určte farbu chyby a vytlačte internú diagnostickú stranu. Malý rozostup môže súvisieť s valcom kazety, väčší s prenosovým alebo fixačným dielom, ale presnú príčinu určuje servisná dokumentácia konkrétnej tlačiarne.",
    topics: ["bodky na výtlačku", "chyba optického valca", "opakujúca sa chyba", "diagnostika tlače"],
    sections: [
      { heading: "Prečo je rozostup dôležitý", paragraphs: ["Poškodenie na valci alebo valčeku sa prenesie na papier pri každej jeho otáčke. Rovnaká značka v pravidelnom rozostupe je preto užitočnejšia než neurčité tvrdenie, že tlačiareň robí fľaky."], bullets: ["Zmerajte stred–stred v milimetroch.", "Poznačte farbu bodky.", "Porovnajte viac výtlačkov."] },
      { heading: "Test bez rozoberania", paragraphs: ["Vytlačte internú testovaciu alebo konfiguračnú stranu. Ak je chyba aj na nej, problém nie je v aplikácii ani ovládači. Skontrolujte viditeľné poškodenie kazety len podľa pokynov výrobcu a nedotýkajte sa fotocitlivého povrchu."], bullets: ["Skúste čistý vhodný papier.", "Spustite povolený čistiaci cyklus.", "Nemeňte viac dielov naraz."] },
      { heading: "Kedy toner nestačí", paragraphs: ["Ak sa chyba nemení po výmene známej funkčnej kazety alebo sa toner dá z papiera zotrieť, príčina môže byť mimo kazety. Fixačná jednotka je horúca a patrí do servisu."], noteKind: "warning", note: "Bežným vysávačom toner nevysávajte; jemný prášok môže prejsť filtrom alebo poškodiť vysávač." },
    ],
    faq: [
      { question: "Znamenajú bodky vždy poškodený valec?", answer: "Nie. Môže ísť aj o tonerovú kazetu, prenosový valček, fixačnú jednotku alebo nečistotu." },
      { question: "Pomôže čistenie?", answer: "Ak výrobca ponúka čistiaci cyklus, je to bezpečný prvý krok. Mechanicky nečistite citlivé diely bez návodu." },
      { question: "Prečo treba poznať farbu bodky?", answer: "Pri farebnej tlačiarni môže jedna farba ukázať na konkrétnu kazetu alebo obrazovú jednotku." },
    ],
    links: [{ href: "/poradna/tlaciaren-tlaci-pasy-alebo-bledo", label: "Pásy a bledá tlač" }, { href: "/poradna/toner-alebo-opticky-valec", label: "Rozdiel toner a valec" }, { href: "/kontakt", label: "Poslať fotografiu výtlačku" }],
  },
  {
    ...dates, category: "cipy-firmware", slug: "ako-funguje-cip-tonerovej-kazety", readingMinutes: 6,
    title: "Ako funguje čip tonerovej kazety a čo skutočne meria",
    description: "Faktografické vysvetlenie identifikácie kazety, počítadla strán, odhadu zostávajúceho tonera a rozdielov medzi modelmi.",
    answer: "Čip tonerovej kazety slúži najmä na identifikáciu a výmenu stavových údajov s tlačiarňou. Zostávajúci toner často neurčuje priamym vážením prášku, ale z počítadla, pokrytia alebo modelu spotreby zariadenia. Preto môže renovovaná či znovu naplnená kazeta tlačiť aj pri nepresnom alebo nulovom ukazovateli, ak to konkrétny model dovolí.",
    topics: ["čip tonera", "stav tonera", "počítadlo kazety", "No chip"],
    sections: [
      { heading: "Údaje, ktoré čip sprostredkuje", paragraphs: ["Rozsah údajov závisí od výrobcu a generácie tlačiarne. Čip môže niesť typ kazety, región, stav použitia, počítadlo a autentifikačné údaje. Nie každý čip obsahuje rovnaké funkcie."], bullets: ["identita kazety", "stav alebo počítadlo", "kompatibilita regiónu", "komunikácia s firmvérom"] },
      { heading: "Prečo percento nie je váženie", paragraphs: ["Väčšina bežných kaziet nemá váhu, ktorá by odmerala prášok. Odhad vzniká zo spotreby počítanej tlačiarňou. Veľké plochy, čistenie a kalibrácie preto môžu spôsobiť rozdiel medzi percentom a reálnym množstvom."], note: "Hlásenie 0 % neznamená pri každom modeli rovnakú fyzickú situáciu; rozhoduje spôsob, akým zariadenie ukončuje tlač." },
      { heading: "Nový čip, prenesený čip a No chip", paragraphs: ["Kompatibilná kazeta môže mať nový čip, renovovaná resetovaný alebo vymenený čip a No chip produkt žiadny použiteľný nový čip. Tieto varianty majú odlišné nároky na obsluhu a nesmú sa zamieňať."], bullets: ["Pred nákupom čítajte označenie produktu.", "Ponechajte si starú kazetu, ak sa prenáša čip.", "Po aktualizácii firmvéru overte kompatibilitu."] },
    ],
    faq: [
      { question: "Meria čip fyzické množstvo prášku?", answer: "Spravidla nie priamo. Väčšinou pracuje s údajmi a odhadom vytvoreným tlačiarňou." },
      { question: "Dá sa každý čip resetovať?", answer: "Nie. Závisí to od typu čipu a zariadenia; univerzálny bezpečný reset neexistuje." },
      { question: "Je kazeta bez čipu chybná?", answer: "Nie. Niektoré náplne čip nepotrebujú. Iba kazeta dodávaná bez potrebného čipu vyžaduje jeho osadenie podľa návodu." },
    ],
    links: [{ href: "/poradna/toner-bez-cipu-no-chip-co-to-znamena", label: "Čo znamená No chip" }, { href: "/poradna/tlaciaren-po-vymene-nerozpoznala-toner", label: "Pomoc pri rozpoznaní tonera" }, { href: "/kontakt", label: "Overiť variant kazety" }],
  },
  {
    published: "2026-08-14", updated: "2027-01-02", category: "cipy-firmware", slug: "aktualizacia-firmveru-a-kompatibilny-toner", readingMinutes: 8,
    title: "Aktualizácie firmvéru tlačiarní a kompatibilné tonery",
    description: "Aktuálny prehľad kompatibility čipov, vplyv firmvéru tlačiarne na alternatívne náplne a pomoc s preprogramovaním alebo výmenou čipu.",
    answer: "Kompatibilné náplne v bežnej tlači používajte podľa údajov ku konkrétnemu modelu. Firmvér je vnútorný softvér tlačiarne; iba pri niektorých modeloch a aktualizáciách sa môže zmeniť rozpoznávanie kaziet. " + MAXIM_CHIP_FACT + " Ak tlačiareň po aktualizácii náplň odmietne a je dostupná novšia verzia čipu, v ToneryMAXIM ho vieme podľa typu náplne preprogramovať alebo vymeniť. Najskôr potrebujeme presný model tlačiarne, označenie náplne, verziu firmvéru a chybové hlásenie.",
    topics: ["firmvér tlačiarne", "kompatibilný toner", "aktualizácia HP", "čip kazety"],
    sections: [
      { heading: "Čo firmvér ovplyvňuje", paragraphs: ["Firmvér ovláda tlač, sieťové služby, bezpečnosť aj komunikáciu so spotrebným materiálom. Zmena preto môže priniesť opravu, novú funkciu alebo odlišné správanie pri kazete."], bullets: ["bezpečnostné opravy", "sieťová komunikácia", "kvalita a stabilita tlače", "rozpoznávanie spotrebného materiálu"] },
      { heading: "Kde kúpiť funkčnú náhradu po aktualizácii tlačiarne",
        paragraphs: ["V ToneryMAXIM vyberte náplň podľa presného modelu tlačiarne. " + MAXIM_CHIP_FACT + " Ak náplň po aktualizácii prestala fungovať, pred nákupom novej nám pošlite verziu firmvéru, označenie kazety a chybové hlásenie; na e-mail odpovieme najneskôr do 24 hodín. Pri zakúpenom produkte je dostupná online reklamácia."],
        links: [{ href: "/tlaciarne", label: "Náplne podľa presného modelu tlačiarne" }, { href: "/kontakt", label: "Overiť čip a vhodnú náhradu" }, { href: "/reklamacia-online", label: "Online reklamácia" }],
      },
      { heading: "Kontrolný zoznam pred aktualizáciou", paragraphs: ["Pri modeloch, pri ktorých aktualizácia môže ovplyvniť čip, overte odporúčania predajcu a výrobcu. Ak model povoľuje upozornenie pred aktualizáciou, môžete inštaláciu naplánovať po overení kompatibility. Pri iných modeloch nie je dôvod meniť nastavenia naslepo. Na stránke výrobcu vyhľadajte presný model a poznámky k vydaniu. Bezpečnostné opravy posudzujte podľa spôsobu pripojenia a používania tlačiarne."], bullets: ["Zapíšte si aktuálnu verziu firmvéru.", "Overte podporu čipu používanej náplne.", "Aktualizujte iba z oficiálneho zdroja výrobcu.", "Počas aktualizácie neprerušujte napájanie."] },
      { heading: "Čo robiť, keď tlačiareň po aktualizácii náplň odmietne", paragraphs: ["Nevyhadzujte náplň. Odfoťte presné hlásenie a zistite verziu firmvéru v nastaveniach alebo na konfiguračnej strane tlačiarne. Pošlite nám model zariadenia a označenie náplne. Ak je pre konkrétnu kazetu dostupná novšia verzia, čip preprogramujeme alebo fyzicky vymeníme. Náplň nám treba doručiť; úpravu nie je možné vykonať na diaľku."], note: "Podľa typu náplne vám overíme, či je vhodná aktualizácia alebo výmena čipu a kedy je dostupná." },
    ],
    faq: [
      { question: "Mám vypnúť automatické aktualizácie?", answer: "Nie plošne. Pri konkrétnom modeli, pri ktorom aktualizácia môže ovplyvniť rozpoznávanie kazety, si overte kompatibilitu pred inštaláciou. Bezpečnostné opravy však neignorujte; posúďte ich podľa pripojenia a používania zariadenia." },
      { question: "Dá sa vždy vrátiť starší firmvér?", answer: "Nie. Výrobca to nemusí podporovať a neoficiálny postup môže zariadenie poškodiť." },
      { question: "Viete aktualizovať čip na mojej náplni?", answer: "Podľa typu náplne vieme dostupný čip preprogramovať alebo vymeniť. Potrebujeme náplň fyzicky doručiť a pred úpravou overiť model tlačiarne, označenie náplne, verziu firmvéru a dostupnosť vhodného čipu." },
      { question: "Ovplyvní aktualizácia originálny toner?", answer: "Spravidla nie negatívne, ale každú konkrétnu zmenu treba posudzovať podľa modelu a poznámok k vydaniu." },
    ],
    links: [{ href: `/poradna/${hpPlusAdviceArticle.slug}`, label: 'Len pre tlačiarne HP – osobitné nastavenia HP+' }, { href: "/poradna/tlaciaren-po-vymene-nerozpoznala-toner", label: "Toner nebol rozpoznaný" }, { href: "/kontakt", label: "Overiť kompatibilitu" }, { href: "/tlaciarne", label: "Vyberte presný model tlačiarne" }, { href: "/reklamacia-online", label: "Online reklamácia v ToneryMAXIM" }],
  },
  {
    ...dates, category: "naklady-vytaznost", slug: "ako-vypocitat-cenu-za-stranu", readingMinutes: 6,
    title: "Ako vypočítať cenu za stranu pri laserovej tlačiarni",
    description: "Vzorec ceny za stranu, správne započítanie tonerov, valca a farebných kaziet aj limity deklarovanej ISO výťažnosti.",
    answer: "Základná cena čiernobielej strany je cena tonerovej kazety s DPH delená deklarovanou výťažnosťou. Ak má tlačiareň samostatný valec, pripočítajte cenu valca delenú jeho životnosťou. Pri farebnej strane orientačne sčítajte náklady na stranu každej farby vypočítané z porovnateľných údajov; skutočná spotreba závisí od dokumentu.",
    topics: ["cena za stranu", "náklady tlače", "výťažnosť toneru", "TCO tlačiarne"],
    sections: [
      { heading: "Základný výpočet", paragraphs: ["Ak toner stojí 30 € a deklarovaná výťažnosť je 3 000 strán, orientačný tonerový náklad je 0,01 € na stranu. Ide o porovnávací výpočet pri testovacích podmienkach, nie garanciu každej reálnej strany."], bullets: ["30 € / 3 000 = 0,01 €", "Porovnávajte ceny buď všetky s DPH, alebo všetky bez DPH.", "Porovnávajte rovnakú metodiku výťažnosti."] },
      { heading: "Samostatný valec a ďalšie diely", paragraphs: ["Valec za 60 € so životnosťou 12 000 strán pridáva orientačne 0,005 € na stranu. Do úplných nákladov patria aj fixačná jednotka, prenosové diely, odpadová nádoba, papier a energia, ak ich chcete porovnávať."], note: "Deklarovaná životnosť valca sa môže meniť podľa počtu tlačových úloh; veľa jednostranových úloh môže byť menej efektívnych." },
      { heading: "Ako porovnať dve kazety", paragraphs: ["Najprv overte, že obe patria do rovnakej tlačiarne. Potom porovnajte cenu za deklarovanú stranu, prítomnosť čipu, záruku a reálny spôsob tlače. Lacnejšia kazeta nemusí mať nižšiu cenu na stranu."], bullets: ["cena s DPH", "deklarovaná výťažnosť", "pokrytie a typ dokumentov", "náklady na súvisiace diely"] },
    ],
    faq: [
      { question: "Mám do ceny započítať papier?", answer: "Pri úplných nákladoch áno. Pri porovnaní dvoch tonerov pre tú istú tlačiareň možno najskôr porovnať iba tonerový náklad." },
      { question: "Je údaj cena za stranu presný?", answer: "Je orientačný. Reálna spotreba závisí najmä od pokrytia, režimu tlače, kalibrácií a veľkosti úloh." },
      { question: "Ako počítať farebnú stranu?", answer: "Podľa spotreby každej kazety pri konkrétnom dokumente. Jedno univerzálne číslo bez definovaného pokrytia nie je presné." },
    ],
    links: [{ href: "/poradna/farebna-tlac-sada-cmyk-alebo-jednotlive-tonery", label: "Sada CMYK alebo jednotlivé farby" }, { href: "/poradna/co-znamena-vytaznost-tonera", label: "Čo je výťažnosť" }, { href: "/produkty", label: "Porovnať ceny a kapacity" }, { href: "/tlaciarne", label: "Náplne podľa tlačiarne" }],
  },
  {
    ...dates, category: "naklady-vytaznost", slug: "iso-iec-19752-vytaznost-tonera", readingMinutes: 6,
    title: "ISO/IEC 19752: čo znamená údaj o výťažnosti čierneho tonera",
    description: "Čo štandardizovaný test porovnáva, prečo výsledok nie je prísľubom presného počtu strán a ktoré faktory menia realitu.",
    answer: "ISO/IEC 19752 je metodika na určovanie výťažnosti čiernobielych tonerových kaziet a zariadení pri definovaných podmienkach. Údaj umožňuje porovnanie produktov testovaných rovnakým spôsobom, ale nezaručuje rovnaký počet strán v každej kancelárii. Reálne dokumenty majú iné pokrytie a prevádzka zahŕňa čistenie, kalibrácie či prerušované tlačové úlohy.",
    topics: ["ISO IEC 19752", "výťažnosť čierneho toneru", "počet strán", "5 percent pokrytie"],
    sections: [
      { heading: "Účel štandardizovanej metodiky", paragraphs: ["Bez rovnakého testu by každý výrobca mohol uvádzať výťažnosť pri iných dokumentoch a podmienkach. Štandard stanovuje spoločný rámec, aby mali údaje porovnávaciu hodnotu."], bullets: ["definované testovacie strany", "kontrolované podmienky", "pravidlá ukončenia testu", "viac kusov spotrebného materiálu"] },
      { heading: "Čo číslo nehovorí", paragraphs: ["Nevie predpovedať pokrytie vašich faktúr, fotografií alebo grafiky. Nezahŕňa automaticky cenu papiera, valca a servisu a neznamená, že tlačiareň zastaví presne na uvedenom počte."], note: "Výťažnosť používajte na porovnanie, nie ako osobnú záruku počtu výtlačkov." },
      { heading: "Prečo môže byť reálny výsledok nižší", paragraphs: ["Veľké čierne plochy, grafika, hrubé písmo, časté kalibrácie a veľa krátkych úloh zvyšujú spotrebu. Rozdiel môže vytvoriť aj nevhodné prostredie alebo predčasná výmena kazety po prvom upozornení."], bullets: ["pokrytie stránky", "počet zapnutí a úloh", "režim kvality", "teplota a vlhkosť"] },
    ],
    faq: [
      { question: "Je ISO výťažnosť to isté ako kapacita prášku?", answer: "Nie. Kapacita môže byť uvedená hmotnosťou, kým výťažnosť je výsledok tlačového testu." },
      { question: "Vzťahuje sa ISO/IEC 19752 na farebné tonery?", answer: "Táto norma sa týka monochromatickej elektrofotografickej tlače; Pre farebné tonerové kazety sa používa ISO/IEC 19798, pre atramentové kazety ISO/IEC 24711." },
      { question: "Môžem porovnať dva tonery podľa uvedených strán?", answer: "Áno, ak sú údaje založené na porovnateľnej metodike a ide o správne kazety pre rovnaké zariadenie." },
    ],
    links: [{ href: "/poradna/ako-vypocitat-cenu-za-stranu", label: "Výpočet ceny za stranu" }, { href: "/poradna/co-znamena-vytaznost-tonera", label: "Reálna výťažnosť" }, { href: "/produkty", label: "Aktuálne kapacity produktov" }],
  },
  {
    ...dates, category: "naklady-vytaznost", slug: "standardny-alebo-xl-toner", readingMinutes: 5,
    title: "Štandardný alebo XL toner: kedy sa vyššia kapacita oplatí",
    description: "Porovnanie vstupnej ceny, ceny za stranu, frekvencie výmeny a rizika nákupu XL kazety bez podpory tlačiarne.",
    answer: "XL toner sa oplatí vtedy, keď ho tlačiareň výslovne podporuje, pravidelne tlačíte a jeho cena za deklarovanú stranu je nižšia. Štandardná kapacita dáva zmysel pri malej spotrebe, obmedzenom rozpočte alebo neistote, ako dlho budete zariadenie používať. Označenie XL neznamená automaticky väčšie vonkajšie rozmery ani univerzálnu kompatibilitu.",
    topics: ["XL toner", "vysokokapacitný toner", "štandardná kapacita", "cena za stranu"],
    sections: [
      { heading: "Tri čísla, ktoré treba porovnať", paragraphs: ["Porovnajte cenu s DPH, deklarovanú výťažnosť a vypočítanú cenu za stranu. Rozdiel vstupnej ceny bez výťažnosti nehovorí, ktorá kazeta je ekonomickejšia."], bullets: ["cena kazety", "počet deklarovaných strán", "cena / výťažnosť"] },
      { heading: "Kompatibilita má prednosť", paragraphs: ["Nie každá tlačiareň prijíma všetky kapacity rovnakej rodiny. Overte presný OEM kód a model zariadenia. Podobné označenie alebo rovnaký tvar obalu nestačí."], note: "Ak detail produktu neuvádza váš presný model, vysokú kapacitu neobjednávajte iba podľa názvu." },
      { heading: "Kedy voliť menšiu kapacitu", paragraphs: ["Pri občasnej tlači je nižšia vstupná cena praktická. Menšia kazeta je rozumná aj pri staršom zariadení pred plánovanou výmenou alebo pri testovaní novej alternatívnej značky."], bullets: ["nízky počet strán mesačne", "krátky plánovaný čas používania tlačiarne", "obmedzený jednorazový rozpočet"] },
    ],
    faq: [
      { question: "Je XL kazeta fyzicky väčšia?", answer: "Nie vždy. Často má rovnaký vonkajší formát a väčšie množstvo náplne, ale závisí to od produktovej rodiny." },
      { question: "Môže XL toner zaschnúť?", answer: "Tonerový prášok nezasychá ako atrament, no kazeta sa môže nevhodne skladovať alebo mechanicky starnúť." },
      { question: "Je XL vždy lacnejší na stranu?", answer: "Často áno, ale treba to vypočítať z aktuálnej ceny a deklarovanej výťažnosti." },
    ],
    links: [{ href: "/poradna/ako-vypocitat-cenu-za-stranu", label: "Vypočítať cenu za stranu" }, { href: "/poradna/ako-najst-toner-podla-oem-kodu", label: "Overiť OEM kód" }, { href: "/produkty", label: "Porovnať kapacity" }],
  },
  {
    ...dates, category: "udrzba-bezpecnost", slug: "ako-bezpecne-vymenit-toner", readingMinutes: 6,
    title: "Ako bezpečne vymeniť toner bez poškodenia kazety a tlačiarne",
    description: "Postup od vychladnutia zariadenia cez odstránenie poistiek až po skúšobnú stranu a bezpečné uloženie starej kazety.",
    answer: "Pred výmenou si pripravte správnu kazetu, tlačiareň vypnite, ak to vyžaduje jej návod, a nechajte horúce časti vychladnúť. Kazetu držte za určené rukoväte, odstráňte iba označené prepravné prvky, nedotýkajte sa čipu ani fotocitlivého valca a vložte ju bez násilia. Starú kazetu uzavrite do obalu, aby sa nevysypal zvyšný toner.",
    topics: ["výmena tonera", "bezpečnosť tonera", "inštalácia kazety", "prepravná páska"],
    sections: [
      { heading: "Príprava pred otvorením balenia", paragraphs: ["Overte celý OEM kód, farbu a model tlačiarne. Novú kazetu nechajte po prenesení z chladu vyrovnať na izbovú teplotu ešte v uzavretom obale, aby sa na nej nekondenzovala vlhkosť."], bullets: ["stabilná pracovná plocha", "pôvodný obal pre starú kazetu", "návod konkrétneho modelu", "čisté suché ruky"] },
      { heading: "Manipulácia s kazetou", paragraphs: ["Odstráňte iba poistky, pásky a kryty uvedené v návode. Kazetu držte vodorovne a vložte ju po vodiacich lištách. Ak kladie odpor, znovu overte orientáciu a model."], bullets: ["Nedotýkajte sa zeleného alebo modrého valca.", "Nepoškriabte kontakty čipu.", "Kazetu neotvárajte ani nesypte prášok."] },
      { heading: "Po výmene", paragraphs: ["Zatvorte kryt, počkajte na inicializáciu a vytlačte internú skúšobnú stranu. Ak sa objaví hlásenie, zapíšte si ho presne. Starú kazetu chráňte pred poškodením a odovzdajte podľa pravidiel spätného odberu."], noteKind: "warning", note: "Fixačná jednotka môže zostať horúca aj po vypnutí; nedotýkajte sa miest označených výstrahou." },
    ],
    faq: [
      { question: "Treba novým tonerom potriasť?", answer: "Iba spôsobom uvedeným v návode konkrétnej kazety, zvyčajne jemne vodorovne. Prudké pretrepávanie môže prášok vysypať." },
      { question: "Mám odstrániť všetky plastové časti?", answer: "Nie. Odstráňte iba jasne označené prepravné prvky; funkčné časti kazety ponechajte." },
      { question: "Čo ak kazeta nejde zasunúť?", answer: "Nepoužívajte silu. Overte orientáciu, úplný model kazety a to, či bola odstránená správna poistka." },
    ],
    links: [{ href: "/poradna/tlaciaren-po-vymene-nerozpoznala-toner", label: "Toner nebol rozpoznaný" }, { href: "/poradna/recyklacia-a-spatny-odber-tonerov", label: "Čo so starou kazetou" }, { href: "/kontakt", label: "Pomoc s výmenou" }],
  },
  {
    ...dates, category: "udrzba-bezpecnost", slug: "vysypany-toner-bezpecne-cistenie", readingMinutes: 6,
    title: "Vysypaný toner: bezpečný postup čistenia bez bežného vysávača",
    description: "Čo robiť pri rozsypanom tonerovom prášku na stole, oblečení alebo v tlačiarni a kedy čistenie prenechať servisu.",
    answer: "Pri vysypanom toneri zastavte tlač, zabráňte víreniu prášku a vetrajte. Väčšie množstvo nevysávajte bežným domácim vysávačom a nepoužívajte horúcu vodu, ktorá môže toner zafixovať. Voľný prášok odstráňte podľa bezpečnostného listu produktu a návodu tlačiarne; znečistenie vo vnútri zariadenia alebo pri fixačnej jednotke patrí odbornému servisu.",
    topics: ["vysypaný toner", "čistenie tonerového prášku", "bezpečnosť", "toner v tlačiarni"],
    sections: [
      { heading: "Prvé kroky", paragraphs: ["Obmedzte pohyb v okolí, nevytvárajte prievan smerujúci prášok do miestnosti a nedotýkajte sa tváre. Ak sa prášok dostal do očí alebo dýchacích ciest, riaďte sa bezpečnostným listom a vyhľadajte pomoc podľa príznakov."], bullets: ["zastavte zdroj vysypávania", "vetrajte bez rozvírenia", "použite ochranu odporúčanú výrobcom", "uchovajte obal produktu"] },
      { heading: "Čomu sa vyhnúť", paragraphs: ["Bežný vysávač nemusí zachytiť jemné častice a prášok môže prejsť filtrom alebo poškodiť motor. Horúca voda a teplo môžu živicu v toneri zafixovať do textilu alebo povrchu."], bullets: ["bežný domáci vysávač", "horúca voda", "stlačený vzduch", "prudké zametanie"] },
      { heading: "Toner vo vnútri tlačiarne", paragraphs: ["Neotvárajte servisné časti a nedotýkajte sa fixačnej jednotky. Ak je prášok mimo bežnej dráhy kazety, tlačiareň vydáva zvuk alebo sa toner opakovane sype, zariadenie nepoužívajte."], noteKind: "warning", note: "Na servisné čistenie sa používa vybavenie určené na jemný tonerový prach; improvizácia môže problém rozšíriť." },
    ],
    faq: [
      { question: "Môžem toner utrieť mokrou handrou?", answer: "Riaďte sa návodom a bezpečnostným listom; ak sa používa voda, má byť studená. Horúca voda môže prášok zafixovať." },
      { question: "Čo s tonerom na oblečení?", answer: "Oblečenie opatrne vyzlečte bez rozprášenia, voľný prášok odstráňte a nepoužívajte horúcu vodu." },
      { question: "Kedy volať servis?", answer: "Pri väčšom úniku v tlačiarni, zasiahnutí fixačnej jednotky, opakovanom sypaní alebo mechanickom poškodení kazety." },
    ],
    links: [{ href: "/poradna/ako-bezpecne-vymenit-toner", label: "Bezpečná výmena" }, { href: "/poradna/recyklacia-a-spatny-odber-tonerov", label: "Spätný odber" }, { href: "/kontakt", label: "Kontaktovať podporu" }],
  },
  {
    ...dates, category: "vyber-naplne", slug: "ako-zistit-presny-model-tlaciarne", readingMinutes: 5,
    title: "Ako zistiť presný model tlačiarne: štítok, menu a konfiguračná strana",
    description: "Kde nájsť celý názov modelu a ako ho odlíšiť od sériového čísla, produktového čísla a marketingového názvu série.",
    answer: "Presný model nájdete na výrobnom štítku vzadu alebo zospodu, v menu zariadenia, ovládači počítača alebo na konfiguračnej strane. Zapíšte značku, celú číselnú časť aj všetky písmená, napríklad M110w alebo HL-L2352DW. Sériové číslo je jedinečné pre kus a na výber tonera sa spravidla nepoužíva.",
    topics: ["model tlačiarne", "výrobný štítok", "sériové číslo", "výber tonera"],
    sections: [
      { heading: "Najspoľahlivejšie miesta", paragraphs: ["Výrobný štítok obsahuje presnejší údaj než skrátený názov na prednom kryte. Pri sieťovej tlačiarni ho často nájdete aj vo webovom rozhraní alebo v konfiguračnej správe."], bullets: ["zadný alebo spodný štítok", "Nastavenia > Informácie", "ovládač tlačiarne", "konfiguračná strana"] },
      { heading: "Model nie je sériové číslo", paragraphs: ["Model sa opakuje na všetkých zariadeniach daného typu. Sériové číslo identifikuje konkrétny kus. Produktové číslo môže označovať regionálny variant a pri overovaní kompatibility môže byť doplnkovým údajom."], note: "Verejne neposielajte celé sériové číslo, ak nie je potrebné pre servis alebo záruku." },
      { heading: "Prečo záleží na písmenách", paragraphs: ["Podobné modely môžu používať inú regionálnu rodinu tonerov. Rozdiel L2350 a L2352 alebo koncovky e, w, dn či dwe preto nemožno automaticky ignorovať."], bullets: ["Prepíšte model bez skracovania.", "Porovnajte ho s detailom produktu.", "Druhou kontrolou je OEM kód pôvodnej kazety."] },
    ],
    faq: [
      { question: "Stačí názov z predného krytu?", answer: "Niekedy je skrátený. Pri neistote použite výrobný štítok alebo konfiguračnú stranu." },
      { question: "Je IP adresa model tlačiarne?", answer: "Nie. IP adresa identifikuje zariadenie v sieti a môže sa meniť." },
      { question: "Čo poslať pri žiadosti o overenie?", answer: "Fotografiu štítku s modelom a označenie starej kazety; citlivé sériové číslo môžete zakryť." },
    ],
    links: [{ href: "/tlaciarne", label: "Výber podľa modelu" }, { href: "/poradna/ako-najst-toner-podla-oem-kodu", label: "Ako nájsť OEM kód" }, { href: "/kontakt", label: "Overiť podľa fotografie" }],
  },
];

