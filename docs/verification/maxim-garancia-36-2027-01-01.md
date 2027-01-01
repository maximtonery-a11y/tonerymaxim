# MAXIM Garancia – návrh 2027-01-01 (NENASADENÉ)

Východisko: main 396b05ff7b21a8b49b5adf976ea08d746ad064ef. Požiadavka: 36-mesačná záruka a odstránenie strachu z kompatibilných výrobkov bez preusporiadania detailu a bez nasadenia pred schválením.

## Jeden zdroj pravdy
- `src/lib/maxim-guarantee-copy.ts`: verzia maxim-36-v1, 36 mesiacov obchodná záruka na vady, 12 mesiacov garancia prvého použitia, náprava/výmena alebo vrátenie ceny pri nezabezpečení náhrady do 10 pracovných dní; zákonné práva ostávajú zachované. Konečné právne a prevádzkové schválenie potrebné.
- `src/lib/maxim-guarantee.ts`: konzervatívna aktivácia a výber iba označených nových kompatibilných jednotlivých náplní s overeným dodávaným čipom a známou kompatibilitou. Originály, renovácie, bezčipové produkty, neoverené sady a príslušenstvo nie sú automaticky zahrnuté; dlhšia existujúca záruka sa neskracuje. Žiadny zápis do Woo produktov.
- Verejný katalóg, detail, zoznamy, alternatívy, AI Tomáš, košík a serverová pokladňa používajú verejnú hodnotu a verziu. Pri objednávke sa verzia uloží do line metadata a snapshotu; potvrdenie objednávky ho používa aj po deaktivácii. Zákazník dostane text podmienok na trvanlivom médiu. Staré objednávky nezískajú automaticky novú záruku.
- Zjednotené články, FAQ, reklamačná stránka, VOP, odkazy, AI kontext, zdroje feedu. Bez tvrdenia, že každá budúca aktualizácia firmvéru je garantovaná. Existujúce poradie detailu sa nemení.

## Stav a blokátory aktivácie
- Funkcia predvolene vypnutá. Pre aktiváciu musí byť výslovne nastavené `TM_MAXIM_GUARANTEE_ENABLED=1` a platné `TM_MAXIM_GUARANTEE_EFFECTIVE_DATE=YYYY-MM-DD` v príslušných službách. Ak dátum chýba, záruka sa neaktivuje. Na produkcii nič nenastavovať.
- Lokálne overené na výreze aktuálneho zdrojového kódu: 5 testov garancie + 14 testov objednávok/pošty, 19/19. Kontrola syntaxe upravených JS, Python a TS/Astro, žiadna skutočná objednávka ani odoslanie e-mailu.
- Pred merge: plné npm check, test, build a CI; skontrolovať funkčný návrh na mobile i PC (vrátane košíka, detailu, účtu a otvorenia podmienok), testovacie objednávky a e-maily; test s aktiváciou aj bez nej.
- Overiť celý reálny katalóg a vybrané hraničné SKU; vrátane záznamov s nejasnou garanciou, zákazníckeho účtu, existujúcich 24-mesačných textov a feedových popisov. Starý predvolený údaj 24 mesiacov pri neoznačených produktoch zostáva mimo rozsah tejto zmeny; overiť jeho právnu a údajovú správnosť samostatne.
- Overiť živé generované feedy a všetky relevantné kanály, nie iba zdrojový kód. Prevádzkové nastavenie workerov musí mať rovnakú verziu a dátum; nevytvárať rozdielne sľuby v reklame. Overiť, že nesprávne alebo neisté modely nebudú označené.
- Existujúci obchodne-podmienky.pdf (9.7.2026) neobsahuje novú garanciu a nie je totožný s novšou verziou online VOP; pred aktiváciou právne zjednotiť PDF a web vrátane starších ustanovení a overiť kontakty. Zachovať archivované verzie podmienok a nároky už predaných položiek.
- Schváliť presný rozsah, náklady dopravy, pravidlo 10 pracovných dní, znenie reklamačných záväzkov a právne posúdenie slovenského spotrebiteľského práva. Žiadne nasadenie, žiadny merge pred výslovným odsúhlasením.

## Návrat
Pred nasadením stačí zavrieť draft PR. Po budúcej aktivácii vypnutie flagu zastaví nové ponuky, nie existujúce zmluvné záväzky. Zachovať uloženú verziu a text garancie pre historické objednávky; nikdy nemeniť znenie v1 spätne.

## Dokončenie kontroly 1. 1. 2027 – lokálna testovacia kópia
- Presná rekonštrukcia stromu pôvodnej draft vetvy 6f7bfd735967b033af96a85cd74b7115f8479706; závislosti podľa lockfile. Verejný katalógový snapshot 7 298 produktov, 931 oprávnených (z 1 639 kompatibilných), 6 367 neoznačených. Audit celej vzorky: 0 chybných priradení, 0 zostávajúcich starých generických 24-mesačných údajov na označených produktoch. Súkromný Woo katalóg nebol menený ani čítaný pri tomto teste.
- VOP vytvára jeden zdroj `src/data/vop-content.ts` vrátane verzie MAXIM. PDF z rovnakého zdroja, odkazy smerujú na verziu podľa aktivácie; staré PDF zachované. Validácia extrahovaného textu: 69 a 91 blokov, test hashov PDF a zdroja. Verzia účinných VOP uložená k objednávke, správna PDF príloha podľa objednávky, aj po deaktivácii. Pôvodný dokument 9.7.2026 archivovaný, existujúce zmluvy sa neprepisujú.
- Celá regresná sada 1 648 testov bez zlyhania pred záverečným doplnením verzie feed release; dodatočné cielené testy 12/12 a pošta 14/14. Plný npm check 0 chýb, 0 varovaní a úspešný produkčný build lokálne; CI nad posledným commitom ešte musí dobehnúť.
- Reálny produkt Brother TN-2421, 12,39 EUR, súkromný server z produkčného buildu (verejný snapshot, externé volania blokované). Chromium 390×844 a 1440×1000, aktivácia ON aj OFF: HTTP 200, bez horizontálneho pretečenia a JS výnimiek. Otvorenie/zatvorenie dialógu, Escape, 36/12/10 v aktívnych podmienkach; bez novej garancie pri OFF; správne údaje v dátach tlačidiel košíka. Simulované viewporty, nie fyzické zariadenia ani živý e-shop. Bez realizácie objednávky, platby alebo e-mailu.
- Feed V10: release musí mať zhodnú verziu politiky s webom; starý release sa pri nezhode nepoužije. Pred budúcim zapnutím koordinovať nový zdroj a release, všetky worker env a kontrolu dostupnosti kanálov (niektoré extra kanály bez zálohy vracajú 503 do publikácie zhodného release). Žiadne overenie ingestu externých kanálov bez aktivácie.
- Žiadny merge, deploy, Woo zmena ani zmena produkčných premenných. Pred schválením overiť právne a prevádzkové záväzky a aktuálny stav CI.
