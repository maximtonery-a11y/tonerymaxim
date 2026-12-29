# Vlastná analytika – prevádzkový záznam 29.12.2026

Východisko: ed9ff839f4ce079a5b2da900c33447f5d38d1e0d. Na produkcii chýbal odkaz na tm-analytics.js; dnešná vlastná analytika bola prázdna. Zaznamenané boli dve zamietnutia API pre neplatnú dopravu, ale bez väzby na konkrétnu návštevu. Nejde o dôkaz dôvodu odchodu zákazníka.

Zmena: externý skript defer na verejných stránkach vrátane košíka, pokladne a návratu z platby; účty, prihlasovanie, reset hesla a administrácia vylúčené. Žiadny nový panel, skript tretej strany ani zmena vzhľadu. Súhlas analytických cookies sa vyžaduje na klientovi aj serveri. Prevádzkový vypínač TM_ANALYTICS_ENABLED=false; na zapnutie true alebo nezadaná premenná. Dáta na VPS v šifrovanom events.jsonl; čítanie cez existujúci autorizovaný /api/admin/analytics?date=YYYY-MM-DD&includeOwner=0. Testy označiť existujúcim owner markerom a použiť includeOwner=1 iba pri verifikácii. Do GitHubu patria iba kód, testy a dokumentácia, nie dáta zákazníkov ani kľúče.

## Zaznamenané udalosti
- pageview, page_duration, scroll, heartbeat: zdroj, kampane, hrubá návštevnosť a pohyb, zariadenie (existujúce).
- page_load: čas načítania z Navigation Timing, client_error: najviac raz za kategóriu a stránku, bez stack traces, URL zdroja a surových chýb.
- product_view, add_to_cart, remove_from_cart, cart_view, cart_quantity, cart_cleared.
- search_submit, search_select, search_result: stav výsledku; najviac 8 zmien stavu na stránke, bez písaného textu či fotiek.
- checkout_start, checkout_step, checkout_progress: dosiahnuté kroky, len názvy krokov a stavy.
- shipping_select, payment_select, pickup_selected: iba technické kódy, nikdy adresa alebo ID výdajného miesta.
- checkout_validation_error, checkout_submit_error, coupon_result: enum dôvodu/stavu, nie hodnoty polí, kód kupónu či surová chyba.
- cart_exit_v1_offer (po otvorení modalu), cart_exit_v1_control (kontrolná skupina), cart_exit_v1_accept, cart_exit_v1_dismiss (explicitné tlačidlo/Escape).
- order_submit, order_created (API potvrdilo vytvorenie), order_complete (potvrdenie), payment_state, payment_failed (len pozorované zlyhanie/storno/timeout; neukončená platba nie je chyba).

## Interpretácia a ochrana prevádzky
Dávkový zápis a existujúci pamäťový limit ostávajú. Nečaká sa na analytiku pri nákupe. Nepridávame sentenciu o skutočnej motivácii návštevníka; neukončená návšteva znamená posledný pozorovaný krok, nie istý dôvod odchodu. Odmietnutie súhlasu, zablokovaný skript, pamäťový tlak, zatvorenie stránky pred odoslaním alebo oneskorenie zápisu môže znamenať chýbajúcu udalosť. Existujúce AI a foto metriky zostávajú samostatné. Žiadna zmena Woo, cien, dopravy, GoPay ani Google Ads.

Pred zlúčením: node --experimental-strip-types --test scripts/checkout-analytics.test.ts; npm run check, npm test, npm run build a úspešné Release checks. Po deployi: skontrolovať HTTP 200 na /,/kosik,/pokladna a prítomnosť defer skriptu, priepustnosť/čas odpovede pred a po, test označený owner, šifrovaný zápis a odmietnutie bez súhlasu, bez vytvárania objednávky. Skutočná zákaznícka konverzia sa overuje až reálnou prevádzkou.
Návrat: vypnúť TM_ANALYTICS_ENABLED=false, alebo revert príslušného merge commitu a znovu nasadiť; nie reset hlavnej vetvy. Dáta a ich šifrovanie nemaž.

## Doplnenie po produkčnom overení
PR #222 zlúčený v e01b7a172ecd38e2c92e8eaba000592643b516ea, Release checks #977 úspešné. Coolify redeploy úspešný; /, /kosik, /pokladna, /tm-analytics.js HTTP 200, skript prítomný. Prvý serverový test zápisu odhalil HTTP 410 na starom /api/analytics; nula testovacích udalostí, žiadna objednávka. Stará trasa ostáva úmyselne vypnutá. Nový /api/storefront-events využíva existujúce origin kontroly a obmedzenie 180 požiadaviek/min/IP, streamovaný limit tela 16 KB, rovnakú ochranu súhlasu pred parsovaním a pri zápise, existujúci pamäťový limit a šifrovaný dávkový zápis. Vypínač TM_ANALYTICS_ENABLED=false platí aj na prijímacom bode. Nová trasa vyžaduje samostatný green CI a živý test.
