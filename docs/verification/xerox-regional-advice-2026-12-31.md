# Xerox – regionálne kazety, odborná poradňa a AI Tomáš

**Východiskový commit:** `efe9a4a8e4352db7f3143e2b4fa2067eab28173b` (#262). Zmena iba v Astro repozitári; bez zásahu do Woo, názvov, cien, zásob, feedov, objednávok, platieb alebo kompatibility v katalógu. Verejný feed 31.12.2026 obsahoval 7 298 produktov, z nich 284 s výslovným EEU/WEU označením (18 sád bez jedného kódu).

## Obsah a výsledok
- Štyri vzájomne prepojené články v existujúcej poradni, s FAQ, zdrojmi a existujúcim SEO/Article systémom. Sú súčasťou sitemap a zdroja vedomostí AI Tomáša. Referenčné OEM kódy nepredstavujú sľub dostupnosti.
- Detail produktu: krátky neutrálny informačný blok, dve navigačné odkazy, priame otvorenie AI Tomáša a voliteľné existujúce overenie kódu. Podrobné modelové návody sú v poradni. Pôvodný kontrolný algoritmus a ochrana pred zámenou regiónov zostávajú.
- AI: presný OEM kód z článku má prednosť pri vyhľadávaní zdrojov. Pri explicitnej otázke o regióne funguje aj lokálna odpoveď bez modelu, s presným referenčným kódom alebo označením z aktuálneho verejného katalógu; pri neistote neháda. Bežný nákupný tok a otázky o cene zostávajú samostatné.

## Overenie
Verejný XML snapshot bez osobných údajov a lokálny produkčný build, bez externých volaní AI a bez vykonania reálnej objednávky. Chromium, 360/393/1440 CSS px, rovnaký výrobok `xerox-c310-006r04360-cierny-renovovany-toner`, porovnanie pôvodného a nového buildu:
|Viewport|Pôvodný základný box|Pôvodný rozbalený návod|Nový základný box|
|---|---:|---:|---:|
|360|216 px|594 px|166 px|
|393|196 px|525 px|140 px|
|1440|166 px|505 px|144 px|

Na každej šírke: 3 detailové stránky (EEU 006R04360, WEU 006R04364 a regionálna CMYK sada), 4 články. Všetky HTTP 200, bez JS chyby a vodorovného pretekania. Zhodné názvy s feedom, overenie rovnakého kódu a odlišného západného kódu, odkaz na správny variant, otvorenie AI panelu, odkazy na články a aktívne prvky košíka. Simulované meranie lokálneho renderovania je ovplyvnené paralelnými testami; nie je to meranie LCP produkcie.
- Lokálne API `/api/ai-tomas`: 4/4 (006R04360, význam WEU, chyba 42, 006R04835), bez nesúvisiacej ponuky, 3 odborné odkazy.
- `npm run check`: 0 chýb, 0 varovaní, 36 existujúcich hints.
- `npm run build`: release guard 703 prešlo, 10 preskočených podľa existujúcej konfigurácie, 0 neúspešných. Build úspešný.
- Predposledná verzia: úplný `npm test` 806/806. Finálny beh `npm test` pri zápise: bez zaznamenaného zlyhania, čaká sa na dokončenie poslednej sady.
- **NEOVERENÉ:** živý OpenAI model, produkčné meranie a funkčnosť po redeployi, plná zákaznícka cesta s platbou (nesúvisiaci kód nedotknutý). Pred zlúčením vyžadovať úspech povinných GitHub Actions. Po redeployi overiť 4 živé články a 2 regionálne produkty, overenie kódu a otázky v Tomášovi.

Návrat: pred zlúčením zavrieť PR; po zlúčení revertovať výlučne tento commit/PR, nasadiť a overiť pôvodné správanie. Žiadne dátové migrácie.
