# GEO: dohľadateľnosť kompatibilných produktov a tlačiarní (20. 12. 2026)

## Dôvod a pôvodný stav

Po nasadení PR #181 pri kontrolných nákupných otázkach Gemini/Perplexity ešte používali staršie úryvky, bez aktuálnej podpory; v jednom prípade sa našiel iba originál. Nejde o dôkaz interného poradia AI. Search Console URL Inspection potvrdil 14/14 URL Submitted and indexed, zhodné kanonické adresy, povolené robots a úspešné načítanie, ale posledné načítanie 2. 11.–16. 12. 2026. Príklady: kategória 29. 11., DCP-L2532DW 2. 12., TN-2421 kompatibilný 3. 12., MF667Cdw 14. 12., CRG-075 sada 16. 12., HP W1106A 15. 12., CF217A 6. 11., W2210X 2. 11. Nové zmeny 20. 12. ešte v týchto meraniach nie sú.

Pôvodný commit b2c3e6480f1d4489830295c02ca3d41c2b305d6d, archív SHA256 18b5b365b19565c415242f463e1894e6ff051fb19272e62fec77212c3b9849d0. Počas práce main postúpil na 3175c01e5b76fe4298a089b7148e36cfc0e34489 (#182, Search preview: 5 súborov reklám). Nový archív SHA256 6d9a7a5d7e76c95f6ca11048fb9c0dccbdd43517dfb8bc0805361ebaee825b08. Všetky menené existujúce súbory ostali na novom main bitovo identické s pôvodným, nové nekolidujú. Vetva vychádza z #182 a nemení jeho súbory. Návrat: revert iba merge commitu tohto PR a redeploy; bez zásahu do Woo, dát či reklám.

## Rozsah

Samostatný webový meta description (nie Merchant title, opis v AI/Google/Heureka feedoch ani Product JSON-LD) pre kompatibilný produkt. Kód vyberá výhradne skutočne priradené modely, vylučuje HP+ modely označené ako nekompatibilné. Poradie: konkrétne reprodukované prípady DCP-L2532DW a MF667Cdw, potom 557 jednoznačných kľúčov modelov odvodených zo slovenských dopytov GSC 21.11.–17.12. (3845 riadkov; 1090 jednoznačne priradených dopytov, 100 nejednoznačných alebo nepriradených vynechaných). Bez raw dopytov alebo metrík v repozitári. Garancia aktuálneho čipu len pri zdrojovom pozitívnom príznaku podľa schváleného pravidla dodávateľa; pri bezčipových výslovne zachovaný typ bez čipu, nevytvára sa náhradné tvrdenie o čipe. Žiadna pevná cena ani sklad v novom popise. Reálne ceny/sklady ostávajú v HTML, JSON-LD a feedoch. Modelová stránka zdôrazňuje relevantný materiál a iba kompatibilné kódy, riešenie nerozpoznania a servis. Kategória zdôrazňuje pomoc, reklamácie, DPD/GLS. Pôvodný titul, viditeľný obsah, objednávky, doprava, zľavy a reklamy nemeníme.

## Kontroly nad reálnym výberom

Projekcia verejného kompletného GPT CSV z 20.12. (7609 ponúk, nejde o priamy export Woo, ani potvrdenie prijatia feedu). Nový generátor 1630/1630 kompatibilných; 1616/1616 s priradeným modelom majú skutočný model; 14 bez modelov sa nedopĺňajú odhadom. 885 majú dopytovo zoradený model, ostatné deterministické skutočné priradenia. 951/951 s doloženým čipom majú garanciu; 49/49 bez čipu zachovávajú označenie; 931 explicitný e-mail do 24 h, ostatné aspoň pomoc po nákupe. 0/5979 iných produktov zmenených. Žiadny nový kompatibilný úryvok mimo 35–158 znakov alebo s HTML.

Príklady:
* Brother TN-2421: Brother TN-2421 čierny kompatibilný toner. Pre DCP-L2532DW, DCP-L2552DN. Dodávateľ garantuje aktuálny čip. Pomoc aj po nákupe. Odpoveď e-mailom do 24 h.
* Canon CRG-075: Canon CRG-075 CMYK kompatibilná sada tonerov (4 ks). Pre i-SENSYS MF667Cdw, MF664Cdw. Dodávateľ garantuje aktuálny čip. Pomoc aj po nákupe. Online reklamácia.

## Regresie

10 nových testov vrátane kontroly napojenia do hlavičky, pôvodného SEO v tele/feede, skutočných modelov, pozitívneho čipu, bezčipových, HP+, atramentových náplní, nepodporených a originálnych. Pred integráciou #182 npm run check (774 súborov, 0 chýb, 0 warnings, 31 hints), npm test 1539/1539, npm run build PASS. Opakované kontroly na najnovšej báze a CI v PR.

SSR porovnanie s rovnakým lokálnym katalógovým fixture (7750 položiek): 8/8 existujúcich URL HTTP 200, neexistujúci tlačiarenský model HTTP 404. Na všetkých 9 rovnaký viditeľný text main, odkazy, SKU, ceny, skladové stavy a množstvá, titul, robots, canonical. Product JSON-LD identický; len popis CollectionPage na dotknutých výpisoch zmenený. Kontrolované: TN-2421 kompatibilný/originálny, CRG-075 sada, DCP-L2532DW, MF667Cdw, EcoTank L3250, kompatibilná kategória, homepage a neexistujúci model. 5, 5, 2, 8, 28, 10, 80 záznamov na príslušných produktových/výpisových stránkach. Pred/po paralelná cold SSR odozva približne 2.6/2.5 s lokálne, nie meranie reálneho zariadenia ani dôkaz zlepšenia výkonu.

## Po zlúčení a redeployi

Overiť živé HTML a rozdiely oproti dnešnej vzorke, ponechať platnosť feedov a obchodných dát; opakovaná GSC URL Inspection na skutočných prioritných URL. IndexNow pre podporované vyhľadávače až po overení novej produkčnej verzie a v rámci existujúceho mechanizmu. GSC indexovanie žiadať cez podporovaný nástroj, nie Google Indexing API pre produkty. Opakovať identické slovenské nebrandové nákupné otázky v prístupných spotrebiteľských AI a zaznamenať dátum, odpovede a citované URL, oddeliť PREVZATIE od schválenia/odporučenia. Meta description nemusí byť samotný výsledný úryvok a nezaručuje citáciu ani poradie. Neoverené: produkcia po tejto zmene, nové načítanie externými indexmi, skutočný efekt v AI odpovediach, samostatné reálne mobilné meranie. Bez zmeny rozpočtu.
