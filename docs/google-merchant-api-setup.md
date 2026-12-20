# Priame napojenie Merchant API – ToneryMAXIM 9068319

## Rozsah a pôvodný stav (20.12.2026)
Main pri príprave: c1b4f9bc5c8f2267b294e3a66905e34af627e6a5. Existujúci Ads workflow používa WIF v projekte tonerymaxim-ads-intelligence, číslo 1094572604603; jeho konfigurácia a prístup sa nemenia. Produkčný feed zdroja 184359826 bol overený v PR #183, manuálne obnovený používateľom; Windsor vracia starú cache, nie dôkaz spracovania. Priamy Merchant API prístup zatiaľ NIE JE potvrdený. Nevyžaduje sa Coolify redeploy; žiadny zásah do webu, cien, oprávnenosti, dopravných vetiev, Ads kampaní ani rozpočtu 20+8+2 EUR/deň.

Samostatný workflow používa iba GET zdroja, jeho posledného spracovania a všetkých stránok produktov. Porovnáva aktuálny verejný XML s primárnym spracovaným zdrojom po ID a všetkých piatich custom labels; počíta unikátne hodnoty v celom Merchant účte, limit 800. Kontroluje ďalšie zdroje, prekrývajúce sa ID, zmenu XML/stavu počas čítania. Nevykonáva fetch, POST, PATCH ani DELETE. Stav `merchantSyncVerified` **nie je** Ads readback, aktivácia pilotu, overenie oprávnenosti alebo impresií. Pri nezhode exit 2, pri chybe exit 1. V logu sú iba agregáty, ID a indexy odlišných labelov; bez tokenov, údajov zákazníkov a celých API odpovedí.

## Jednorazová autorizácia (vlastník Google Cloud)
V Google Cloud Shell pod účtom, ktorý vlastní projekt, skopírujte nasledujúci blok. Overí správny projekt a vytvorí **nový** účet a samostatný pool/provider, bez privátnych kľúčov, bez rolí Editor/Owner na projekte a bez zmien existujúceho Ads poolu. Pri chybe (vrátane už existujúceho zdroja) zastaviť, neprepisovať ani nemažte existujúce nastavenia.

```bash
(
  set -euo pipefail
  PROJECT=tonerymaxim-ads-intelligence
  NUMBER=1094572604603
  SA=tonerymaxim-merchant@${PROJECT}.iam.gserviceaccount.com
  test "$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')" = "$NUMBER"
  gcloud services enable merchantapi.googleapis.com iamcredentials.googleapis.com sts.googleapis.com --project="$PROJECT"
  gcloud iam service-accounts create tonerymaxim-merchant --display-name="ToneryMAXIM Merchant API" --project="$PROJECT"
  gcloud iam workload-identity-pools create tonerymaxim-merchant --location=global --display-name="ToneryMAXIM Merchant" --project="$PROJECT"
  gcloud iam workload-identity-pools providers create-oidc github-actions --location=global --workload-identity-pool=tonerymaxim-merchant --issuer-uri="https://token.actions.githubusercontent.com/" --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" --attribute-condition="assertion.repository_id == '1266074631' && assertion.ref == 'refs/heads/main' && assertion.workflow_ref == 'maximtonery-a11y/tonerymaxim/.github/workflows/google-merchant.yml@refs/heads/main' && assertion.event_name == 'workflow_dispatch'" --project="$PROJECT"
  gcloud iam service-accounts add-iam-policy-binding "$SA" --role=roles/iam.workloadIdentityUser --member="principalSet://iam.googleapis.com/projects/${NUMBER}/locations/global/workloadIdentityPools/tonerymaxim-merchant/attribute.repository_id/1266074631" --project="$PROJECT"
  echo "Merchant WIF ready: $SA"
)
```

Potom v Merchant Center **9068319** (Nastavenia → Prístup a služby → Pridať osobu) pridajte `tonerymaxim-merchant@tonerymaxim-ads-intelligence.iam.gserviceaccount.com` s právom **Len na čítanie / Pouze pro čtení**. Neudeľovať správcu. Nevytvárať ani neposielať JSON kľúč. Na prvú kontrolu stačí read-only. Pri neskoršom schválenom refreshi potrebujeme Standard a samostatný validovaný workflow; momentálne bez refresh operácie.

Registrácia projektu Merchant API je jednorazová. Ak prvý read-only beh vráti HTTP 401, najprv diagnostikovať IAM vs povinnú registráciu projektu. Ak chýba registrácia, iba oprávnený správca primárneho Merchant účtu má vykonať `registerGcp` so správnym Cloud projektom a skutočným e-mailom technického kontaktu; nevykonávať pod iným účtom ani tajne zvyšovať service account rolu. Nepokračovať pri ALREADY_REGISTERED pre iný Merchant účet. Porovnať po 5 minútach. Ak je potrebný jednorazový dočasný admin prístup, vyžiadať výslovný súhlas a hneď ho vrátiť na read-only.

## Overenie a rollback
Testy offline: `python3 scripts/test-google-merchant-connection.py` (12 umelých scenárov). PR workflow offline s content read a bez OIDC; autentifikovaný manuálny job iba na main a konkrétnom repo ID. Pin akcií rovnaký ako overené Ads workflow. Po zlúčení a autorizácii spustiť Google Merchant API verification v Actions, bez súbežného zápisu. Živý API run a IAM ešte neoverené; žiadne automatické spúšťanie v tejto fáze. Pre rollback najprv odstrániť osobitný účet zo Merchant prístupu alebo deaktivovať nový provider, potom revert iba tohto PR, nikdy neodstrániť Ads pool ani existujúci primárny XML zdroj. Žiadny redeploy webu.

Primárne zdroje:
- https://developers.google.com/merchant/api/reference/rest/products_v1/accounts.products/list
- https://developers.google.com/merchant/api/guides/data-sources/monitor-status
- https://developers.google.com/merchant/api/guides/quickstart/registration
- https://support.google.com/merchants/answer/12160472
- https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines
