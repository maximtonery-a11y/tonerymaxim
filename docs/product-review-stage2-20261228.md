# Stage 2 – product review invitations (28 December 2026)

Stacked on draft PR #218, head acbddb74af2f096601187ee477a9a8ae304639a6; production main baseline b928d0c6876cfc914d4510fcb4039b56a99c8d35. No deployment, no production data/config changes, no outbound live email. Existing storefront scheduled invitations were opt-out by worker environment only; agency also has a separately approved manual outreach system. No live checks established their actual sending history.

Proposed: independent unchecked affirmative consent at checkout, server date/version and recipient HMAC on new order metadata (both ordinary checkout and GoPay). No legacy/backfill consent, no existing order or catalogue edits. A separate versioned boundary starts only once the worker is activated. Existing 10–12 days from Woo completed is retained. For tm-shipped, the verified shipment-notification time gives a separate 14–19 day window; dispatch is not confirmation of delivery. The buyer must attest receipt/use before saving a review on the shipped path. One neutral email per qualifying order, only products bought and not already reviewed, 30-day signed personal links. Reserve once using exclusive file creation; old sent markers, even corrupt, prevent resale of invitations. SMTP acceptance is not delivery. Product reviews and on-request verification remain separate. No promo, tracking pixel, reminders or star filtering.

Withdrawal: authenticated pseudonymous token, GET confirmation only, POST commits refusal; no raw recipient in URL, noindex/no-store/no-referrer, rate and origin protection. Existing broad newsletter opt-outs also block. Review preference data lives only in persistent private storage. No automatic re-subscription.

Activation criteria (not satisfied):
- Legal review of notices, consent, retention/legal basis and process for requests sent by email.
- Confirm prior objections across agency, existing store and manual inbox, import valid objections using recipient hash and signed records. Reconcile key persistence/rotation and backups.
- Confirm sole storefront sender, agency monitoring only. Prevent any parallel invitation campaign. Validate mode and actual history of old worker; do not activate until deduplication confirmed.
- Verify SMTP from/reply-to, controlled synthetic end-to-end including unsubscribe, both payment branches, existing customer communications, mobile and desktop. No real orders or sends during testing.
- Store signed private readiness record at review-preferences/products/readiness.json only after verifying all attestations (legalReviewCompleted, historicalObjectionsImported, soleSenderVerified, deliveryTestPassed; current version and date). Ensure blocked directory exists. Then enable TM_PRODUCT_REVIEW_INVITATIONS_ENABLED=1; TM_REVIEW_INVITATIONS=0 remains emergency stop. No fictitious readiness record.
- Check authenticated publishing/moderation, review status on product page, structured data and Google Product Ratings eligibility separately. Do not copy unlicensed third-party feedback or create fake reviews.

Local: 17 focused tests passed (Heureka, historic product policy and new consent/suppression), JS syntax and diff check passed. All broader tests, live latency, live SMTP and account history remain UNVERIFIED for stage 2 until CI and controlled tests. Rollback: disable new worker flag; preserve private objection and reservation files; do not revert to old default-on sender without explicit safe review. Stage 1 must land before stage 2; rebase and rerun checks on current main.


## Authenticated read-only production check, 28 December 2026

Heureka shop 7653: active blue verified badge, six recommendations out of six (90 days), no negative recommendation; overall satisfaction 4.8/5 (two responses). For 28 Nov–27 Dec, five real orders recorded, three questionnaires sent, two pending, zero completed. Start tier: 15 questionnaires/month at no cost; Profi limit 999 at 19.99 EUR ex VAT/month. No tier changes.

Same dates Woo API GET only, two pages, 111 all orders, 109 exact storefront-source orders; 3 consent true, 106 false, 3 recorded successful Heureka submissions. Cross-system 5 versus 3 not reconciled by ID; do not infer missing data or historical consent. Current worker marker file count zero; legacy invitation worker configured default-on. Order statuses 105 tm-shipped, 3 processing, one custom email status, 2 cancelled. All 105 shipped orders contain matching _tm_email_queue_last_sent_status and valid _tm_email_queue_last_sent_at, 70 have paid date, none completed date or refunds in response. This is dispatch evidence, not carrier delivery proof. No live/customer mail, Woo, infrastructure, campaign or feed writes. No historical invitation sending.

Latest correction on this PR: real shipped status eligible only with precise dispatch notification and time (manual customer-initiated rating after 7 days and receipt attestation; invitation after 14 days and before 19 days, if explicit consent and readiness). Missing/duplicate/invalid timestamps, cancelled/refunded, non-store orders excluded. Requires current CI and controlled tests before deployment. Old consent remains unmodified.
