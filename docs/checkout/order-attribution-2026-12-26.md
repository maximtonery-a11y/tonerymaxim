# Marketing attribution on Astro-created Woo orders

Before: the Woo sales-channel field identifies the storefront but not the marketing origin.
After: browser evidence is collected only with analytics consent and passed in the existing checkout
request. The server independently checks the consent cookie, sanitizes data, and embeds it in
the original Woo creation request (including pending GoPay orders). Payment retries must not
overwrite the original evidence. Direct/unknown is not proof of a direct visit.

The primary report uses last non-direct touch within 30 days, while consented first and last
touches are separately retained. Woo native attribution fields are populated where evidence
exists. No raw click identifier, full referrer URL or search term is stored. Ads type is known
only when explicitly evidenced; Google Ads IDs can later be joined to the campaign inventory.
GA4 and native Woo marketing attribution are not causal proof or guaranteed to agree.

Historical: GA4 purchase transactionId corresponds to tm_order_number, not necessarily
Woo number or payment transaction_id. Before applying, run an aggregate-only dry run using
planHistoricalAttribution, using ALL order pages and a complete GA4 report. The planner requires
a single row, a unique order ID, the same date, exactly one purchase, a non-direct source,
and no existing attribution fields. GA4 historical evidence is explicitly distinguished
from observed checkout evidence. Do not send customer records to the model. Do not write
until the Woo metadata-only path is tested, then re-read the metadata before updating and
verify the result without sending emails, changing status, or touching prices. Never overwrite
existing source data. The planner does not perform writes. Unknown remains unknown.

Verification: unit tests cover source distinctions, checkout entry points, no consent,
private URLs, expiry, internal and GoPay returns, idempotency, exact historical matching.
Production QA should check native Order attribution metadata display and both checkout
payment paths with consent and without. Do not create live orders without authorization.
Rollback: revert the PR; existing metadata remains intact; no schema migration.
