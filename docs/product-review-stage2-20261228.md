# Stage 2 – product review invitations (28 December 2026)

Stacked on draft PR #218, head acbddb74af2f096601187ee477a9a8ae304639a6; production main baseline b928d0c6876cfc914d4510fcb4039b56a99c8d35. No deployment, no production data/config changes, no outbound live email. Existing storefront scheduled invitations were opt-out by worker environment only; agency also has a separately approved manual outreach system. No live checks established their actual sending history.

Proposed: independent unchecked affirmative consent at checkout, server date/version and recipient HMAC on new order metadata (both ordinary checkout and GoPay). No legacy/backfill consent, no existing order or catalogue edits. A separate versioned boundary starts only once the worker is activated. Existing 10–12 days from Woo completed is retained (not proof of physical delivery). One neutral email per qualifying order, only products bought and not already reviewed, 30-day signed personal links. Reserve once using exclusive file creation; old sent markers, even corrupt, prevent resale of invitations. SMTP acceptance is not delivery. Product reviews and on-request verification remain separate. No promo, tracking pixel, reminders or star filtering.

Withdrawal: authenticated pseudonymous token, GET confirmation only, POST commits refusal; no raw recipient in URL, noindex/no-store/no-referrer, rate and origin protection. Existing broad newsletter opt-outs also block. Review preference data lives only in persistent private storage. No automatic re-subscription.

Activation criteria (not satisfied):
- Legal review of notices, consent, retention/legal basis and process for requests sent by email.
- Confirm prior objections across agency, existing store and manual inbox, import valid objections using recipient hash and signed records. Reconcile key persistence/rotation and backups.
- Confirm sole storefront sender, agency monitoring only. Prevent any parallel invitation campaign. Validate mode and actual history of old worker; do not activate until deduplication confirmed.
- Verify SMTP from/reply-to, controlled synthetic end-to-end including unsubscribe, both payment branches, existing customer communications, mobile and desktop. No real orders or sends during testing.
- Store signed private readiness record at review-preferences/products/readiness.json only after verifying all attestations (legalReviewCompleted, historicalObjectionsImported, soleSenderVerified, deliveryTestPassed; current version and date). Ensure blocked directory exists. Then enable TM_PRODUCT_REVIEW_INVITATIONS_ENABLED=1; TM_REVIEW_INVITATIONS=0 remains emergency stop. No fictitious readiness record.
- Check authenticated publishing/moderation, review status on product page, structured data and Google Product Ratings eligibility separately. Do not copy unlicensed third-party feedback or create fake reviews.

Local: 16 focused tests passed (Heureka, historic product policy and new consent/suppression), JS syntax and diff check passed. All broader tests, live latency, live SMTP and account history remain UNVERIFIED for stage 2 until CI and controlled tests. Rollback: disable new worker flag; preserve private objection and reservation files; do not revert to old default-on sender without explicit safe review. Stage 1 must land before stage 2; rebase and rerun checks on current main.
