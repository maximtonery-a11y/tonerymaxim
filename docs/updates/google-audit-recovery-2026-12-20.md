# Google/GEO recovery – 20.12.2026

Baseline GitHub main: `61bb253a3c1b1998a8065c1317920250ba8e29dd` (PR #194/#195 already deployed). Target snapshot SHA256 `667bbce3446b1618784a4a3c9ebfe4ca45dbbb2aeae813eca094b952ddc2c9da`; rollback by reverting this PR and rebuilding. No Woo, database, advertising budgets, destinations or pricing changes.

## Production before change (20.12.2026 ~21:22 CET)

AI XML 7,609, direct GPT CSV 7,473, full GPT CSV 7,609, Merchant 3,844, Heureka 3,524, advertising JSON 1,277; shared ID/price/availability/URL agree. 110 former misattributed generic manufacturer brand values corrected, 11 Konica→Konica Minolta corrected. Merchant 9068319 cache from XML source 184359826: three image_too_small (38385, 38386, 38388), plus independent automatic-source missing availability on HP B8350 printer collection. Four older photo issues 37657/43932/52661/38353 eligible in available diagnostics. Account intake time not available. Auto-created product 12568941623961934012 from source 10430205350 requires targeted removal in Merchant UI (not deletion/noindex of the live collection); API-only source deletion cannot remove it. Merchant help: https://support.google.com/merchants/answer/13982673 .

## 26 exact URL recoveries
All targets live HTTP 200, canonical self, nonempty assortment, included in model sitemap. Fourteen prior HTTP 200 sources have the same product URL set as targets; twelve missing sources have exact model identity. Only redirect if canonical target exists and any existing source has the same product IDs; preserve query. No generic family or suffix redirects.

| Old path on ToneryMAXIM | Status | Target path | Product links |
|---|---:|---|---:|
| /tlaciarne/samsung/samsung-xpress-sl-c480w | 404 | /tlaciarne/samsung/samsung-xpress-c480w | 20 |
| /tlaciarne/brother/brother-l8250cdn | 404 | /tlaciarne/brother/brother-hl-l8250cdn | 21 |
| /tlaciarne/samsung/samsung-m2070w | 404 | /tlaciarne/samsung/samsung-xpress-m2070w | 6 |
| /tlaciarne/brother/brother-l2460dn | 404 | /tlaciarne/brother/brother-hl-l2460dn | 8 |
| /tlaciarne/hp/hp-laserjet-pro-100-mfp-m175 | 404 | /tlaciarne/hp/hp-laserjet-pro-100-color-mfp-m175 | 18 |
| /tlaciarne/konica-minolta/opticky-valec-je-kompatibilny-s-tlaciarnami-konica-minolta-bizhub-c227 | 404 | /tlaciarne/konica-minolta/konica-minolta-bizhub-c227 | 10 |
| /tlaciarne/konica-minolta/opticky-valec-je-kompatibilny-s-tlaciarnami-konica-minolta-magicolor-4650 | 404 | /tlaciarne/konica-minolta/konica-minolta-magicolor-4650 | 8 |
| /tlaciarne/samsung/samsung-sl-m2070w | 404 | /tlaciarne/samsung/samsung-xpress-m2070w | 6 |
| /tlaciarne/samsung/samsung-xpress-sl-c430w | 404 | /tlaciarne/samsung/samsung-xpress-c430w | 20 |
| /tlaciarne/samsung/samsung-xpress-sl-c482w | 404 | /tlaciarne/samsung/samsung-xpress-c482w | 18 |
| /tlaciarne/hp/hp-deskjet-2720e-all-in-one | 404 | /tlaciarne/hp/hp-deskjet-2720e | 6 |
| /tlaciarne/hp/hp-deskjet-2722e-all-in-one | 404 | /tlaciarne/hp/hp-deskjet-2722e | 6 |
| /tlaciarne/hp/hp-laserjet-mfp-m234dw | 200 | /tlaciarne/hp/hp-laserjet-pro-mfp-m234dw | 5 |
| /tlaciarne/hp/hp-laserjet-m1522n-mfp | 200 | /tlaciarne/hp/hp-laserjet-mfp-m1522n | 5 |
| /tlaciarne/hp/hp-laserjet-m1522n | 200 | /tlaciarne/hp/hp-laserjet-mfp-m1522n | 5 |
| /tlaciarne/hp/hp-laserjet-pro-m1212nf-mfp | 200 | /tlaciarne/hp/hp-laserjet-pro-mfp-m1212nf | 5 |
| /tlaciarne/hp/hp-laserjet-m1212nf | 200 | /tlaciarne/hp/hp-laserjet-pro-mfp-m1212nf | 5 |
| /tlaciarne/hp/hp-laserjet-p1102w | 200 | /tlaciarne/hp/hp-laserjet-pro-p1102w | 5 |
| /tlaciarne/hp/hp-laserjet-pro-mfp-m234d | 200 | /tlaciarne/hp/hp-laserjet-mfp-m234d | 5 |
| /tlaciarne/hp/hp-laserjet-enterprise-m501 | 200 | /tlaciarne/hp/hp-laserjet-pro-m501 | 6 |
| /tlaciarne/hp/hp-laserjet-enterprise-m527 | 200 | /tlaciarne/hp/hp-laserjet-enterprise-mfp-m527 | 6 |
| /tlaciarne/hp/hp-color-laserjet-pro-m280nw | 200 | /tlaciarne/hp/hp-color-laserjet-pro-mfp-m280nw | 28 |
| /tlaciarne/hp/hp-laserjet-p3015 | 200 | /tlaciarne/hp/hp-laserjet-enterprise-p3015 | 7 |
| /tlaciarne/hp/hp-laserjet-enterprise-m4555-mfp | 200 | /tlaciarne/hp/hp-laserjet-enterprise-mfp-m4555 | 7 |
| /tlaciarne/hp/hp-laserjet-mfp-m234sdwe | 200 | /tlaciarne/hp/hp-laserjet-pro-mfp-m234sdwe | 2 |
| /tlaciarne/hp/hp-laserjet-pro-mfp-m234sdn | 200 | /tlaciarne/hp/hp-laserjet-mfp-m234sdn | 5 |

## Exact OKI original photos
The current 96×73 photos are replaced with native full-frame files from the product-linked ABIX export and Eurodata image endpoint. Four specific original optical drums, not toner cartridges; preserve SKU/color/type. No invented, upscaled or competitor image. Woo's future different primary image wins automatically. The 350 px native sources pass the current 100×100 threshold for non-apparel; they don't meet the upcoming 500×500 requirement effective 31.01.2027. Request larger authentic photographs separately; no fake enlargement. See https://support.google.com/merchants/answer/6324350 .

| Woo ID | ABIX SKU | OEM | Exact supplier photo | Native dimensions | SHA256 |
|---|---:|---|---|---|---|
| 38385 | 031669 | 44844472 | https://www.eurodata.sk/img.asp?stiid=35159 | 350×280 | `e0245f83119d5cde496a11f3a6cab4144722a0fb82e2946c5348d472a4c14e65` |
| 38386 | 031670 | 44844471 | https://www.eurodata.sk/img.asp?stiid=35160 | 350×283 | `63ffd8fd4b9cfc622a7a45b63f5ca55582216ea9048e8006c40809f8f767aab6` |
| 38387 | 031671 | 44844470 | https://www.eurodata.sk/img.asp?stiid=35161 | 350×276 | `684c5aaf5d7728ccad8b93750d32441918e2e148067ea59d32b431b5a22a3f8c` |
| 38388 | 031672 | 44844469 | https://www.eurodata.sk/img.asp?stiid=35162 | 350×278 | `eafaccf72f6f602cbc05e2b573af9be2f9f2686d77912c543743ac11e220a35a` |

## Product identity
Use actual original product name rather than reconstructing it from first OEM token; preserve XL/XXL, multi-packs and count. Retain exact compatible aliases, photo black and explicit page-yield suffix. 36 verified Canon original references in `verified-catalog-corrections.ts`, keyed by product ID, supplier SKU and exact name; preserve any existing source MPN. No new GTIN guessed. Four ambiguous pack variants (37176,37181,37118,37127) retain exact names but not a guessed single-pack MPN; indicate that original identifiers exist and preserve exact source MPN when available. Resolve actual packaging with supplier; leave other same-name Samsung/OKI pairs alone until identity is verified.
Sources:
- Canon MG7150 manufacturer data sheet, retail references and EAN: https://colour-laser-printers.co.uk/pdfs/8335B008AA.pdf#page=3
- Canon TS8252 manufacturer data sheet, references for standard/XL/XXL: https://rbs.rdsoft.ch/images/canon/2987c046/2987c046.pdf#page=4
- Canon 718VP, original manufacturer: https://www.canon.de/store/canon-718vp-toner-cartridge-schwarz-value-pack-mit-zwei-cartridges/2662B005/
- Canon PG-560XL + CL-561XL + paper: https://www.canon.de/store/canon-pg-560xl-schwarz-und-cl-561xl-farbe-fotopapier-vorteilspack/3712C008/
- Canon PG-560XL x2 + CL-561XL: https://www.canon.at/store/canon-multipack-mit-2-ergiebigen-canon-pg-560xl-cl-561xl-tintenpatronen/3712C009/
- Remaining single-pack identity linked via Canon manufacturer retail designation and SKU-matched ABIX export.

## Testing and rollout
Focused regression tests cover every approved Canon reference, every photo, every alias, changed source identity, original package titles, compatibility aliases, and photo black. TypeScript: no errors or warnings (31 pre-existing hints). Full npm test, build and exact-head GitHub Actions required before merge. Compare baseline and candidate using the same offline catalogue fixture derived from public AI XML and earlier cache. Do not equate fixture results, public HTTP and fresh Merchant approval. Record suite/CI results and production verification in PR. No changes to checkout/payment/order traffic or advertising spend. Account approvals and further consumer AI ranking are not established by this PR.
