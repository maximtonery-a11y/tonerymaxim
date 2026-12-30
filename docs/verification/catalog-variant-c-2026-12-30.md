# Variant C – produktové výpisy (30. 12. 2026)

## Rozsah, východisko a koordinácia
Pôvodné východisko main `961ddbd1f07d3ecf8bf12abffd833ae890a8c67d` (#231); po zlúčení #233 sa finálne PR zakladá na `1ee56c2e9442dbc0f4175ab1367072fd1a07b774`, všetkých osem dotknutých existujúcich blobov overených ako nezmenených. Záloha `backup/catalog-variant-c-20261230-1ee56c2`. Použiť výhradne samostatnú vetvu. #233 (hybrid košíka) má odlišné 4 súbory; do jeho konverzácie pridaná koordinácia, preferujeme dokončenie jeho merge/deploy a živej kontroly najskôr. Neprepisovať zmeny košíka ani iných súbežných PR. Pred merge znovu overiť main, diff s #233 a aktuálne CI kombinovanej verzie.

Živý pôvodný výpis `/produkty?s=CRG-067` na PC: 28 ponúk; prvá kompatibilná sada 94,53 € na objednávku, druhá 95,26 € skladom; čierny štandard 26,19 € / 1350 strán bol pred 26,46 € / 3130 strán a farebné kapacity sa miešali. Pôvodná paleta zelená/modrá/oranžová zachovaná. Ide o zmenu prezentácie na výsledkoch vyhľadávania, API pre výpis a SEO/modelových stránkach, nie o zmenu zhôd vyhľadávania, skladov, cien, Woo, importu, obrázkov, košíka, platby, feedov či analytiky. Explicitné radenie zákazníka sa rešpektuje.

## Pravidlá
V už nájdených produktoch zoskupiť len doložené, navzájom sa prekrývajúce modely jednej značky/série/typu a druhu. Pri textovom hľadaní zachovať prioritné balenie presnej zhody; vo výpise modelu sady, potom čierna, azúrová, purpurová, žltá. Skladom pred objednávkou; €/strana pri preukázaných stránkach, €/ml pri samostatnej doloženej objemovej kapacite. Pri CMYK sa porovnávajú samostatne všetky štyri deklarované výťažnosti, nie súčet strán. Pri nezhodnej množine tlačiarní alebo čipe iba podmienený fakt o nákladoch a upozornenie na overenie. Bez doloženej porovnateľnosti žiadne tvrdenie o najvýhodnosti. Bez výslovnej dostupnosti sa odznak nezobrazí. SSR/API rovnaké poradie pred stránkovaním; manuálne radenie nezamení odporúčanie za výber zákazníka. Cena, SKU, odkazy, obrázky, dodanie a tlačidlá vychádzajú z existujúcich údajov/obsluhy.

## Kontroly pred vydaním
- Lokálne Node 24.24.0: 5/5 cielených testov, presné aktuálne zdrojové závislosti z main. Astro parser bez syntaktických diagnostík pre tri upravené šablóny; JS syntax OK.
- Priamo na produkcii pozorovaný pôvodný scenár uvedený vyššie. Úplný clone v aktuálnom prostredí odmietol TLS certifikát; neobchádzali sme ho. Úplný lokálny projekt check/test/build, reálne meranie výkonu novej verzie a živý stav C **NEOVERENÉ** pred CI.
- Povinné Release checks na aktuálnom head (npm check, regresie, build, browser, native VAT). Rozšírený existujúci izolovaný browser scenár 320/390/1440 px: poradie, sady, filtrovanie skladom a manuálne lacné radenie, košík podľa presného SKU, ceny, 44px CTA, neprítomnosť horizontálneho pretečenia a prekrytia popisu. Test iba na syntetickom katalógu.
- Pred merge a nasadením zastaviť pri zlyhaní. Po vydaní overiť živé Canon 067/HP 106, model, sklad a kompatibilitu, presný SKU košíka a existujúci hybridný košík; nevytvárať reálnu objednávku ani platbu. Výsledky CI, čas do použiteľného výpisu v izolovanom teste a živý smoke doplniť v PR.

## Návrat
Návrat samostatným revertom merge Variant C a štandardným Coolify deployom, nie plošným návratom main na 961ddbd (ten by odstránil medzičasom nasadený hybrid košíka). Záloha pôvodného commitu je dodatočná evidencia. Pred nasadením určiť poslednú skutočne funkčnú kombinovanú verziu.
