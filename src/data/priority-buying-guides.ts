type GuideLink = { href: string; label: string };
export type PriorityBuyingGuide = {
  answer: string;
  detail: string;
  links: GuideLink[];
  source: GuideLink;
};

const oem = (code: string, label: string): GuideLink => ({ href: `/oem/${code}`, label });
const canon054: GuideLink = { href: "https://gdlp01.c-wss.com/gds/3/0300034693/02/MF740_640Series_UsersGuide_EN_1.pdf#page=648", label: "Návod Canon pre rad MF640" };
const canon067: GuideLink = { href: "https://canon.a.bigcontent.io/v1/static/mf651cw_mf655cdw_mf657cdw_datasheet_pl_final_forweb_4157d0aca9834d7daaba3c8ed845d0c1#page=4", label: "Katalóg spotrebného materiálu Canon" };
const canon075: GuideLink = { href: "https://canon.a.bigcontent.io/v1/static/i-sensys-mf664cdw_i-sensys-mf667cdw_datasheet_sk_final_hr_b369c83453b34c86a62c135d0c594228#page=3", label: "Technické údaje Canon" };

const pathMf655 = "/tlaciarne/canon/canon-i-sensys-mf655cdw";
const pathMf664 = "/tlaciarne/canon/canon-i-sensys-mf664cdw";
const pathLbp646 = "/tlaciarne/canon/canon-i-sensys-lbp646cdw";
const pathMf643 = "/tlaciarne/canon/canon-i-sensys-mf643cdw";
const pathMf644 = "/tlaciarne/canon/canon-imageclass-mf644cdw";
const links054 = [{ href: pathMf643, label: "Canon i-SENSYS MF643Cdw" }, { href: pathMf644, label: "Canon imageCLASS MF644Cdw – regionálne kódy" }];
const links067 = [{ href: pathMf655, label: "Canon i-SENSYS MF655Cdw" }];
const links075 = [{ href: pathMf664, label: "Canon i-SENSYS MF664Cdw" }, { href: pathLbp646, label: "Canon i-SENSYS LBP646Cdw" }];
const family067 = [oem("crg-067", "Kazety a sady 067"), oem("crg-067h", "Kazety a sady 067H")];
const family075 = [oem("crg-075", "Kazety a sady 075"), oem("crg-075h", "Kazety a sady 075H")];

const guides: Record<string, PriorityBuyingGuide> = {
  "/tlaciarne/hp/hp-laserjet-m110w": {
    answer: "HP LaserJet M110w používa čierny toner HP 142A (W1420A).",
    detail: "Pred výberom kompatibilnej kazety si na štítku skontrolujte celý model. Podobne označený M110we môže mať odlišné podmienky používania alternatívnych kaziet.",
    links: [oem("w1420a", "Kazety HP W1420A"), { href: "/poradna/aky-toner-do-hp-laserjet-m110w", label: "Návod pre M110w" }],
    source: { href: "https://www.hp.com/sk-sk/products/printers/product-details/product-specifications/34443734", label: "Technické údaje HP" },
  },
  "/tlaciarne/hp/hp-laserjet-pro-mfp-m234dw": {
    answer: "Pre HP LaserJet M234dw v slovenskej ponuke HP uvádza čierne tonery HP 135A (W1350A) a HP 135X (W1350X).",
    detail: "HP 135A má deklarovanú výťažnosť približne 1 100 strán, HP 135X približne 2 400. Pri dovezenej tlačiarni porovnajte kód s pôvodnou kazetou a pri modeli s koncovkou e overte podmienky HP+.",
    links: [oem("w1350a", "Toner HP W1350A"), oem("w1350x", "Toner HP W1350X")],
    source: { href: "https://www.hp.com/sk-sk/products/printers/product-details/product-specifications/34370708", label: "Technické údaje HP" },
  },
  [pathMf655]: {
    answer: "Canon i-SENSYS MF655Cdw používa farebné tonerové kazety Canon 067 a 067H.",
    detail: "067 je štandardná a 067H vyššia kapacita. Pri jednej kazete vyberte presnú farbu, pri výmene všetkých farieb hľadajte balenie so štyrmi kazetami CMYK.",
    links: family067,
    source: canon067,
  },
  [pathMf664]: {
    answer: "Canon i-SENSYS MF664Cdw používa farebné tonerové kazety Canon 075 a 075H.",
    detail: "Pri pravidelnej farebnej tlači porovnajte vyššiu kapacitu 075H. Ak dopĺňate iba čiernu alebo jednu farbu, vyberte samostatnú kazetu s daným kódom a farbou.",
    links: family075,
    source: canon075,
  },
  [pathLbp646]: {
    answer: "Canon i-SENSYS LBP646Cdw používa tonery Canon 075 a 075H v čiernej, azúrovej, purpurovej a žltej farbe.",
    detail: "Pre menej častú tlač porovnajte štandardný variant 075. Pri vyššom objeme tlače sa oplatí porovnať cenu a deklarovanú výťažnosť rovnakých farieb v rade 075H.",
    links: family075,
    source: { href: "https://canon.a.bigcontent.io/v1/static/i-sensys-lbp646cdw_i-sensys-lbp647cdw_datasheet_de_final_hr_d74ddd362531476d8552e0a47598088c#page=2", label: "Technické údaje Canon pre LBP646Cdw" },
  },
  "/tlaciarne/epson/epson-workforce-wf-3820dwf": {
    answer: "Epson WorkForce Pro WF-3820DWF používa atramentové kazety Epson 405 a 405XL.",
    detail: "Pri občasnej tlači porovnajte 405, pri pravidelnej tlači 405XL. Vyberte jednotlivú farbu alebo sadu CMYK podľa toho, ktoré kazety potrebujete vymeniť.",
    links: [{ href: "#produkty", label: "Zobraziť kazety pre WF-3820DWF" }],
    source: { href: "https://www.epson.sk/sk_SK/produkty/tla%C4%8Diarne/inkjet/microbusiness/workforce-pro-wf-3820dwf-a4-multifunction-wireless-inkjet-printer/p/29620", label: "Kompatibilné kazety podľa Epsonu" },
  },
  "/oem/crg054": {
    answer: "Canon CRG‑054 je štandardný rad farebných tonerov, ktorý používa napríklad i-SENSYS MF643Cdw.",
    detail: "Jednotlivé kazety sa objednávajú podľa farby. Pri modeli imageCLASS MF644Cdw porovnajte aj koncovku regionálneho kódu.",
    links: [oem("crg-054h", "Porovnať vyššiu kapacitu 054H"), ...links054],
    source: canon054,
  },
  "/oem/crg054h": {
    answer: "Canon CRG‑054H je vysokokapacitný rad 054. Canon ho uvádza napríklad pre i-SENSYS MF643Cdw.",
    detail: "Sada CMYK obsahuje štyri farby. Pri kazete pre dovezenú tlačiareň imageCLASS overte celý kód z pôvodnej kazety.",
    links: [oem("crg-054", "Porovnať štandardné 054"), ...links054],
    source: canon054,
  },
  "/oem/crg067": {
    answer: "Canon CRG‑067 je štandardný rad tonerov. Používa ho napríklad Canon i-SENSYS MF655Cdw.",
    detail: "Samostatná kazeta dopĺňa jednu farbu. Sada CMYK je určená na nákup všetkých štyroch farieb naraz.",
    links: [oem("crg-067h", "Porovnať vyššiu kapacitu 067H"), ...links067],
    source: canon067,
  },
  "/oem/crg067h": {
    answer: "Canon CRG‑067H je vysokokapacitná verzia radu 067, napríklad pre Canon i-SENSYS MF655Cdw.",
    detail: "Pri porovnaní s 067 zvoľte rovnakú farbu a rovnaký typ produktu. Deklarovaná výťažnosť kompatibilných kaziet je uvedená pri každom výrobku.",
    links: [oem("crg-067", "Porovnať štandardné 067"), ...links067],
    source: canon067,
  },
  "/oem/crg075": {
    answer: "Canon CRG‑075 je štandardný rad farebných tonerov pre modely ako i-SENSYS MF664Cdw a LBP646Cdw.",
    detail: "Kód 075 treba pri objednávke skombinovať so správnou farbou alebo vybrať sadu CMYK. Vyššia kapacita tej istej rodiny má označenie 075H.",
    links: [oem("crg-075h", "Porovnať vyššiu kapacitu 075H"), ...links075],
    source: canon075,
  },
  "/oem/crg075h": {
    answer: "Canon CRG‑075H je vysokokapacitný rad pre modely ako i-SENSYS MF664Cdw a LBP646Cdw.",
    detail: "Pri nákupe čiernej kazety vyberte variant Black. Pri porovnávaní s balením CMYK skontrolujte počet kaziet, farby a kapacitu každého kusu.",
    links: [oem("crg-075", "Porovnať štandardné 075"), ...links075],
    source: canon075,
  },
  "/produkt/epson-604xl-cmyk-kompatibilna-sada-atramentovych-naplni-4-ks": {
    answer: "Táto kompatibilná sada Epson 604XL obsahuje štyri samostatné kazety CMYK. Je určená napríklad pre Epson Expression Home XP-2200, ak používa rad 604.",
    detail: "Pri výmene všetkých farieb vyberte sadu. Ak potrebujete len jednu farbu, v ponuke podľa tlačiarne môžete vybrať samostatnú kazetu.",
    links: [{ href: "/tlaciarne/epson/epson-expression-home-xp-2200", label: "Náplne pre Epson XP-2200" }],
    source: { href: "https://www.epson.sk/sk_SK/inkfinder", label: "Vyhľadávač atramentov Epson" },
  },
};

export function priorityBuyingGuide(path: string): PriorityBuyingGuide | undefined {
  const key = path.startsWith("/oem/") ? path.replace(/-/g, "") : path;
  if (!Object.hasOwn(guides, key)) return undefined;
  const guide=guides[key];
  if (/^\/oem\/crg|^\/tlaciarne\/canon\//.test(key)) return {...guide,links:[...guide.links,{href:'/poradna/canon-kompatibilne-tonery-vyber',label:'Ako vybrať toner Canon a jeho kapacitu'}]};
  if (/^\/(?:produkt|tlaciarne)\/epson/.test(key)) return {...guide,links:[...guide.links,{href:'/poradna/ako-vybrat-atrament-do-tlaciarne',label:'Ako vybrať správny atrament'}]};
  return guide;
}
