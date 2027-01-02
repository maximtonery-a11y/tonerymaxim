# Hodnotenia produktov · kontrola pred nasadením

2. januára 2027, pracovná vetva `reviews/agency-bridge-20270102`. Základ f8977943f226671dd7f0bfbee1ad06fdb8368631, kód 7978091fe2cfbe96d0c2e4beb1e1d4c0ca3b5165. Samostatná služba v MAXIM AI Agency vo vetve `reviews/standalone-20270102`, kód 34550a403d40ecefbd916f3d6cf720c94f3f5668, postup v docs/product-reviews.md.

## Stav a zmena

Pôvodne sa automatická žiadosť spúšťala priamo v obchode na základe stavu dokončenia. Stav tm-shipped nevyhovel kontrole zakúpeného produktu. Po zmene sa pôvodný plánovač vôbec nespúšťa a obchod môže odoslať iba overenie na priamu žiadosť návštevníka. Zostávajú existujúce hodnotenia, overené nákupy, účet, moderovanie a zobrazovanie. Stav po expedícii spĺňa kontrolu nákupu. Samotné dokončenie novej pozvánke nedáva pokyn. Do agentúry sa preniesla fronta, príprava e-mailov, formuláre a odhlásenia.

- Pokladňa vo štvrtom kroku ponúka samostatné odmietnutie MAXIM. Bez zapnutia TM_PRODUCT_REVIEW_CHOICE sa nezobrazí. Chýbajúca voľba, starý formulár alebo zmena e-mailu nepovolí pozvánku. Námietka prežije aj zmenu platby. Heureka zostáva nezávislá. Pokladňa agentúru nevolá.
- Rozhranie POST /api/review-bridge je štandardne vypnuté. Vyžaduje TM_REVIEW_BRIDGE_ENABLED, samostatný TM_REVIEW_BRIDGE_KEY a dôveryhodný Origin. Výber zmien vracia len stav, čas a ID. Detail, rezervácia a uloženie majú samostatné kontroly. Kontrolujú sa aj pôvodné značky odoslania, odmietnutia, vrátené balíky, refundácie a predchádzajúce hodnotenia. Ukladá sa iba nová recenzia na schválenie. Verifikácia dodatočne kontroluje stav tesne pred zápisom.

## Lokálne testy

- Node 24, npm run check bez chýb, npm test 1 674 úspešných testov po zohľadnení PR 277, npm run build úspešný. Izolovaný test overil trasu cez náhradné Woo až po stav hold a zmenu na vrátené pri ukladaní.
- Pred súbežnou zmenou vyhľadávania v PR 277 prešlo 1 665 projektových testov. Chromium 82 a WebKit 78 scenárov košíka a pokladne v izolovanom teste vrátane zmien platby. Firefox navyše 4 cielené priechody kontrolou objednávky na 320, 390 a 1 280 px. Prvý beh WebKitu zachytil chybu pri prípravnom dopyte vyhľadávania, ďalšie samostatné behy prešli. Žiadne reálne objednávky, platby ani e-maily.
- Po zmene v PR 277 prešli znova check, test, build a všetkých 12 cielených priechodov pokladňou v Chromiu, WebKite a Firefoxe na mobile aj PC. Samostatne boli obe časti lokálne spojené s náhradným Woo a simulovaným prenosom správ. Prešli štyri vetvy vrátane overenia nákupu, prijatia na moderovanie, vrátenia pred pozvánkou i po nej a odmietnutia zákazníkom.
- Lokálny Chromium bez vonkajších volaní. Od otvorenia pokladne po viditeľný vstup a inicializáciu, medián 21 meraní na variant, 390 px 129 → 124 ms a 1 366 px 128 → 137 ms. Behy na PC sa pohybovali od 95 do 268 ms pred a od 98 do 210 ms po. Rozdiely sú v rozptyle merania. Nejde o meranie produkcie.
- Bez živého prepojenia, nasadenia ani schválenia rozosielky. Neoverené sú reálne SMTP, zmeny Woo na produkcii, vlastnosti e-mailových klientov, fyzické zariadenia a kompletná prednasadzovacia kontrola na GitHube.

## Návrat a ďalšie kroky

Vetvu zatiaľ nezlučovať. Po schválení náhľadov overiť aktuálne verzie, úplné kontroly na GitHube, text voľby a oznámenia, námietky aj všetkých odosielateľov. Najskôr na všetkých existujúcich inštanciách zastaviť starý plánovač cez TM_REVIEW_INVITATIONS=0 a reštart, potvrdiť jeho zastavenie. Overiť prepojenie s novou službou bez pošty ešte pred prípadným povolením rozosielky. Starú rozpracovanú verziu z PR 219 nepridávať. Pri návrate zastaviť nové posielanie, zachovať registrácie námietok, databázu aj značky odoslania a ponechať TM_REVIEW_INVITATIONS=0 aj na pôvodnom kóde.

## Schválené nasadenie v skúšobnej prevádzke 2. januára 2027

Majiteľ povolil nasadenie a jeden test na svoju adresu. Zákaznícke pozvánky ostávajú zakázané. Samostatný proces má vlastný podpisový kľúč. Verejný kľúč TM_REVIEWS_SCAN_PUBLIC_KEY povoľuje výlučne čítanie zmien ID, časov a stavov bez adries. Vyžaduje sa platný podpis konkrétnej správy s platnosťou najviac 90 sekúnd od uvedeného času. Plný kľúč ani TM_REVIEW_BRIDGE_ENABLED sa pre skúšku nenastavujú. Aj správne podpísaný dopyt na detail, rezerváciu a zápis skončí 404. Vyradenie starého zdroja pozvánok je nezávislé od prepojenia. Pri návrate ponechať TM_REVIEW_INVITATIONS=0 a zrušiť verejný kľúč.
