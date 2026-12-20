# GEO, fáza 1 – čitateľnosť konkrétnej ponuky (20. 12. 2026)

## Dôvod a rozsah
Východisko main `859b74c37bc61788e115a617960c59b5aad20845`, Astro 7.3.2, Node 24, adapter 11.1.5. Overený postup podľa AGENTS.md a product-service-evidence-2026-12-16.md. Samostatná vetva fix/ai-product-discovery-20261220. Rollback: revert merge PR v novej vetve, kontroly a redeploy v Coolify. Zmeny iba v šablónach a zostavovaní popisov, nie v Woo, cache/importoch, cenách, obrázkoch, rozpočtoch alebo pravidlách zaradenia.

Audit 20. 12.: Claude nenašiel produkt CRG-075 pred dodaním URL, Gemini a Microsoft mali problém s načítaním konkrétnych URL, AI Mode Google zobrazil aj ToneryMAXIM. Nie je to dôkaz interného poradia algoritmu. V produkčnom AI XML bolo 912 z 1 616 kompatibilných položiek s uvedenými modelmi bez jediného celého modelu v popise; v Heureke 764 z 1 338. Product JSON-LD doteraz používalo krátku SEO vetu. Servisné odpovede existovali najmä v expandovateľných sekciách. Cieľ je zlepšiť schopnosť vyhľadávania/citovania, nie sľúbiť vyššie pozície.

- Spoločné fakty používajú len existujúce explicitné modely produktu, bez pridávania iných kapacít/verzií, bez skracovania suffixov. Limit textu zoznamu 1 800 znakov, celé modely; kompletné pôvodné samostatné polia zostávajú.
- HTML: stručný zoznam najviac štyroch katalógových modelov pri popise, samostatné viditeľné odkazy a podmienky pomoci pri nerozpoznaní, online reklamácie, výmeny, odstúpenia a doručenia. Rozlíšený nadpis dialógu. Zachované existujúce detaily, recenzie obchodu, 24 h reakcia (nie garancia vyriešenia) a podmienený odosielaný náhradný tovar.
- Product JSON-LD: produktový popis s existujúcimi technickými faktmi a modelmi, zachované pripravené Woo metadata; meta description doplní model iba ak sa zmestí bez odrezania pôvodnej informácie. Žiadne nové tvrdenie o čipe/firmvéri ani neoverené hodnotenia.
- AI XML, úplný GPT CSV a importný GPT CSV: modely aj v samotnom popise. Heureka: identita a modely v popise bez reklamy alebo benefitov obchodu; Google Merchant zostáva na existujúcom optimalizovanom produktovom popise, vrátane ručne schválených textov. Nesľubovať, že feed ktoréhokoľvek kanála bol prijatý alebo AI odporučí obchod.

## Pred/po – rovnaké dáta
Uložená verejná testovacia cache z 17. 11. 2026 obsahovala 7 750 produktov; nie aktuálne živé ceny. Oba buildy na rovnakom snapshote a fixnom čase okna expedície. Počet kompatibilných ponúk s deklarovanými modelmi a počet takých, kde popis neobsahoval ani jeden celý názov modelu:

| Výstup | Počet ponúk | Kompatibilné s modelmi | Pred | Po |
|---|---:|---:|---:|---:|
| AI XML | 7750 | 1436 | 688 | 0 |
| GPT full CSV | 7750 | 1436 | 688 | 0 |
| GPT import CSV | 7075 | 1336 | 0 | 0 |
| Heureka XML | 3604 | 1273 | 574 | 0 |
| Google Merchant | 3751 | 1184 | 0 | 0 |
| Product JSON-LD | 7750 | 1436 | 79 | 0 |

ID, ceny, akcie, dostupnosť, identifikátory, ostatné XML a CSV polia: totožné pri parsovaní každého exportu, Google XML bajtovo totožné. Product JSON-LD: všetky doterajšie fakty, ponuky a ostatné vlastnosti zhodné okrem rozšírenia popisu a nového faktu o modeloch. Jednorazová veľkosť/generovanie (lokálne paralelné, vrátane zápisu, nejde o produkčné percentily): AI XML 17.55 → 19.16 MB / 1774 → 1706 ms; full CSV 13.20 → 14.81 MB / 728 → 907 ms; import CSV 8.49 → 8.77 MB / 395 → 466 ms; Heureka 7.43 → 8.54 MB / 122 → 306 ms. Nárast účelný, po nasadení zmerať HTTP.

## Kontroly
- `npm run test:seo` 140/140 pred, 141/141 po (chýbajúcu cache doplnil historický snapshot pre oba rovnaké behy). Nový regresný test CRG-075 s troma presnými modelmi, krátkym Woo popisom, deduplikácia, limit celého modelu, nezmenená cena a identita.
- `npm run check`: 764 súborov, 0 chýb/varovaní, 30 existujúcich hints. `npm run build`: úspech, release guard 662 úspešných, 10 preskočených, 0 chýb.
- Lokálny SSR test toner-care-render-smoke: úspech, vrátane anonymnej podpory, dostupnosti, XML a oboch CSV. Úplný npm test: 1 514/1 514, 0 chýb; CI stav v PR. Externý HTTP pri testoch blokovaný, loopback povolený. Mobil/PC a fyzické zariadenia, produkčný redeploy, schválenie účtov, odporúčanie jednotlivých AI: NEOVERENÉ do príslušnej kontroly.

## CI nález a oprava
Prvý úplný beh 50604375385: critical-checks-and-build, native-woo-vat a responsive toner-care úspešné, Chromium zákaznícky scenár 320×640 zlyhal v checkDescription (dve položky s triedou pd-info-copy, očakávaná presne jedna). Nezlučovať. Oddelená prezentačná trieda pd-info-compatibility, zachovaná jedinečná technická trieda/pôvodný dialogový obsah; test pridáva kontrolu viditeľnosti presného modelu a servisného súhrnu, kontrolu jediného originálneho popisu ponecháva. Aktualizovaný prístupný názov dialógu, testované presné pomenovanie. Znovu spustiť povinné kontroly na novom SHA.

## Nasledujúci krok
Po úspešnom CI a redeployi overiť aktuálny celý katalóg, konkrétne CRG-075 (sada), TN-2421/Brother DCP-L2532DW, bezčipové produkty, varianty HP+, ORINK na objednávku. Overiť indexovateľnosť v GSC a Bing, potom zopakovať nové nebrandové dopyty v samostatných spotrebiteľských AI a zaznamenať citácie. Dodatočná kontrola aktuálneho Google XML: z 1 299 kompatibilných ponúk s deklarovanými modelmi má 1 229 g:description a 70 g:structured_description. Po zohľadnení oboch formátov obsahuje presný celý model 1 298 ponúk; ID 36677 (Epson T01D1) uvádza skrátené rodiny WF-C529R a WF-C579R. Chýbanie g:description samo o sebe nie je chyba; pred prípadným doplnením konkrétnych variantov overiť ich zhodu. Schválené reklamné texty neprepisovať naslepo. Ďalšia fáza: modelovo/OEM podmienené nákupné a servisné odpovede podľa overených údajov, prepojenie s poradňou, monitoring zdrojov a test odporúčaní. Žiadne plošné tvrdenie o najnovšom čipe bez dôkazu.
