# Úplný výber značiek tlačiarní – 20. 12. 2026

Východiskový commit: `3f2e0ded738ea010afa8a0badd1bcff337fa0378` (main). Astro 7.3.2, Node 24, Node adapter 11.1.5. Záloha/rollback: samostatný PR, návrat revertom jeho merge commitu a opätovný redeploy overenej verzie v Coolify. Woo dáta, ceny, sklad, platby, feedy a objednávky sa nemenia.

## Pôvodný stav a príčina

- Používateľom dodaný mobilný screenshot a živý PC prehliadač: 12 značiek na `/tlaciarne`. Zoznam natvrdo uvedený v Astro sa používal aj v JSON-LD.
- Živé `/api/printers?limit=10000`, generácia `2026-12-20T05:08:58.859Z`: 8 571 zoskupených modelov, 17 značiek v modeloch; samostatný pevný zoznam API mal iba 15 značiek, blokoval filtrované požiadavky na DEVELOP, Sharp a Pantum. Pôvodný GET stránky HTTP 200, TTFB 5,278 s (jedno vzdialené meranie vrátane sieťovej vrstvy; nie porovnateľné s lokálnym).
- Živé `/api/products?facets=1`: 28 rozpoznaných značiek plus 135 položiek bez rozpoznanej značky. Overené počty modelov: HP 2 900, Canon 1 544, Epson 981, Brother 976, Lexmark 570, OKI 416, Konica Minolta 268, Kyocera 247, Xerox 226, Samsung 201, Ricoh 75, Dell 57, Pantum 30, Sharp 26, DEVELOP 25, Toshiba 22, Utax 7.
- Zvyšných 11 značiek: Dymo 23 produktov, STAR 12, Panasonic 12, IBM 7, Citizen 6, Philips 4, Fujitsu 2, Olivetti 2, Seikosha 2, Casio 1, Selex 1. Všetky ich verejné filtrované produkty boli načítané; pole kompatibilných tlačiarní je pri nich prázdne. Žiadne modely ani prepojenia sa nevymýšľajú.

## Oprava

Jedna katalogová funkcia odvodzuje zoznam zo skutočných publikovateľných náplní a ich existujúcich modelových priradení. Nezamieňa značku náplne (ORINK/Hatona/toneryMAXIM) so značkou tlačiarne. Zachované poradie prvých 12 značiek; ostatné zoradené abecedne. Ak sú skutočné priradenia modelov, odkazuje na existujúcu `/tlaciarne/<značka>`. Inak používa presný katalogový filter `refine=1&brand=...`. Pri nedostupnej/prázdnej cache zachová pôvodnú núdzovú navigáciu. Zoznam pre mobil, PC, ItemList a API je jednotný. API povolené modelové značky odvodzuje od kanonickej definície SEO_BRANDS; neznáme vstupy stále neobsadzujú cache. Nové značky rozpoznané katalogovou politikou sa pridajú po aktualizácii dát. Fantómové/neznáme značky sa nevytvárajú.

## Kontroly pred/po

- Nový regresný test reprodukoval chybu (pôvodný zoznam API 15 namiesto 17 značiek v prvej sade fixture); po rozšírení testu na všetkých 28 značiek úspešný. Kontrola presných filtrovaných ciest, druhej generácie katalógu, nezobrazovania ORINK ako značky tlačiarne a správnych modelových ciest. 18/18 cielených testov vrátane HP+, OKI, Samsung a cache.
- `npm run check`: 763 súborov; 0 chýb, 0 warnings, 30 hints. `npm run build`: release guard 619 úspešných, 10 preskočených, 0 zlyhaní; Astro build úspešný.
- `npm test` na pôvodnom aj opravenom commite: prvý reklamný balík 94/96, dve identické zlyhania kvôli chýbajúcemu reálnemu `.tm-cache/products.json` a Woo konfigurácii. Tieto nesúvisiace integračné testy neboli prehlásené za úspešné; nebol použitý živý prístup do Woo.
- Samostatne ďalšie sady (keďže `npm test` končí pri prvom zlyhaní): search 85/85, performance 30/30, Woo 21/21, DPD 36/36, migration 7/7, security 14/14, price history 5/5. SEO 129/132, production 224/242, AI 644/777: rovnaké počty a identické názvy všetkých neúspešných testov aj na pôvodnom main (chýbajúca reálna produktová cache/konfigurácia a existujúce zlyhania), žiadne nové zlyhanie. Podmienka zlučovania: CI nad aktuálnym PR musí úspešne prejsť.
- Rovnaká lokálna SSR fixture pred/po (8 643 syntetických produktov vytvorených z verejne overených názvov modelov a počtov menších značiek; žiadne reálne objednávky ani externý fetch): 12 → 28 odkazov na PC i mobile HTML; rovnaké odkazy/počet v ItemList. 28/28 cieľov HTTP 200, 17/17 modelových značiek cez API na modelovú stránku HTTP 200, 11/11 presných filtrov neprázdnych. Rovnaký profil, 7 požiadaviek: studená 104,7 → 325,3 ms (navyše čítanie katalógu pri prvom použití), teplý medián 3,5 → 4,4 ms. Malý odvodený zoznam je cachovaný WeakMap podľa poľa produktov, po dennom syncu sa sám prepočíta.
- Skutočná vizuálna prehliadačová kontrola lokálne **NEOVERENÁ**: chromium wrapper existuje, binárny prehliadač v prostredí chýba. Pridaný izolovaný Playwright smoke do povinného CI na šírkach 320, 390, 1440 px, 28 viditeľných značiek, bez horizontálneho pretečenia, výber 5 doplnených modelových značiek a presná Dymo cesta.
- Ďalší krok: počkať na CI nad aktuálnym PR, pri úspechu zlúčiť a po manuálnom Coolify redeploy overiť živú stránku, aktuálnu generáciu a prekliky. Pri zlyhaní CI nenasadzovať.
