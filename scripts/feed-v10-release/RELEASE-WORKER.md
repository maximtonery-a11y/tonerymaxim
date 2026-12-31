# Feed V10 – Woo-only production release (default OFF)
- Woo normal synchronization writes the private content-addressed source; V10 never imports, writes or forces a Woo refresh. No separate supplier download, credentials, or outbound networking is needed after provisioning.
- Private read-only mounts: existing Woo source at /woo, three private policy/evidence JSON at /inputs. Writable private /state is web /app/.tm-data/feed-v10-release. No public domain or inbound ports; run with network none, restricted resources, restart unless-stopped, private 0700 directories.
- Existing approved historical identity evidence can be migrated once using python -m v10_release.migrate. It validates prior release and current Woo manifest plus hashes, copies only per-card verified identity facts, and reuses them only while exact current Woo identity matches. No old prices, stock, model data or new guessed identifiers. Do not mount supplier XML or credentials into the worker. Use a separate private input directory for the migrated policy and the existing identifiers/photos. The migration is optional for fresh installations, but preserves previously verified facts on upgrades.
- The worker polls every 15 minutes; runs after changed Woo manifest, code or input policy, or 6 hours. First publication requires the exact reviewed digest; later updates publish the validated current Woo data and report unusual catalogue, price, URL and stock changes as warnings. Missing/poor product images do not block unrelated cards or an entire feed; image-required channels omit the affected card, while AI catalogue data may retain the card without a photo. Integrity failures (invalid source/serialization, empty output, hashes, regressed generation) still prevent promotion of corrupt data; existing dynamic feeds remain the fallback. It never forces Woo sync.
- Only a certified schema 2 Woo-only release may be exposed by the web adapter, with exact current Woo generation, current live cache and output hashes. Existing four URLs are opt-in using TM_FEED_V10_PUBLIC_CHANNELS, default blank. Missing, stale, damaged or mismatched release falls back to original live generator, never static old data. Google alias shares merchant output. Clear runtime setting to revert public routes; do not change external channel accounts or campaigns.
- Retention keeps the three newest derived generations and active pointer, with seven days minimum age. It never touches Woo, input policy or legacy supplier archive. Monitor worker logs, source and release timestamps, native channel diagnostics and fallback.
- Code only in Git. Never commit Woo records, policy/evidence, XML, credentials, previews or approval digest. Tests: python -m unittest test_release_pipeline -v; node --experimental-strip-types --test scripts/feed-v10-release.test.ts.


## Eight-channel rollout (second stage, default OFF)
One Woo snapshot and one renderer produce all eight channel-specific files. The four established feeds keep their existing release pointer and activation settings. The additional four are reviewed from the same checked preview and use a separate optional gate so an extra-channel hold never interrupts established feeds.
- Public URLs retained: /merchant-feed.xml and /google.xml (same Google output), /heureka.xml, /product-feed.xml, /chatgpt-product-feed.csv. The additional AI XML alias /ai-product-feed.xml requires both product-feed.xml and ai-product-feed.xml in TM_FEED_V10_PUBLIC_CHANNELS.
- Full AI catalogue: /chatgpt-product-feed-full.csv (price_eur, Woo ID, compatibility, colour, chip restrictions and delivery). DSA: /api/dsa-page-feed.csv (Page URL and semicolon-separated approved labels, no campaign expansion). Existing legacy outputs remain the fallback.
- New optional URLs: /meta-feed.csv (platform catalogue CSV) and /microsoft-feed.txt (native tab-separated text, not the review CSV). These return 503 with no-store when disabled, held/stale or missing. No external accounts or campaigns are auto-enrolled.
- The worker writes latest-extra-review.json privately after each successful core cycle. Before first activation, capture the **existing** full CSV and DSA feed with current Woo generation to private /state/extra-baseline/chatgpt-product-feed-full.csv and /state/extra-baseline/dsa-page-feed.csv; review counts, actual IDs, URLs, effective price, availability and DSA labels. Meta and Microsoft require a verified account baseline if there is an existing import, otherwise the review explicitly indicates a new channel with no prior baseline. Do not copy data into Git.
- After exact reviewed digest and native-platform verification, set TM_FEED_V10_EXTRA_INITIAL_APPROVAL to the current extra review digest, TM_FEED_V10_EXTRA_AUTO_PUBLISH=1 on the worker. Then independently opt in to file names in TM_FEED_V10_PUBLIC_CHANNELS on web: chatgpt-product-feed-full.csv, dsa-page-feed.csv, meta-feed.csv, microsoft-feed.txt. Existing public URLs remain in use. Verify actual import after enabling; external acceptance is not implied by local checks.
- No separate supplier connection. Both release groups require the current Woo cache/source timestamp, source digest, exact certified file hash and freshness. Clearing each opt-in reverts just that channel (or disables new URLs). Never schedule campaigns or modify pricing through this rollout.

## SK listing isolation
The immutable historical policy doubles as an upgrade input. To physically split it,
use a separate networkless validation container with the current source, inputs and
release state mounted read-only and a private empty 0700 scratch folder. Run
`python -m v10_release.listings --woo /woo --inputs /inputs --state /state --target /scratch/channel-policy.json`.
This writes a new policy only after the current source and all eight candidate file
hashes match the certified releases. It never publishes or requests a sync.
Use the checked copy with unchanged evidence files and the new worker only.
Retain the original inputs and worker together for rollback. Never give the split
policy to the legacy worker. No customer data or policy files belong in Git.

The registry entry selected by Woo ID and SKU holds one shared listing
(title with original provenance, category, product_type). Historical Google
settings retain the approved ID, exclusions, labels, shipping and images.
Use listing_overrides keyed by google, meta, microsoft or gpt_direct for reviewed
differences only. Each entry requires a reason, the exact woo_identity_sha256
from woo_identity_digest and sparse fields (title, numeric category code,
product_type, title only for gpt_direct). The Google title inherits the original
source type. Never change its provenance via an override. Recheck the entry
if identity or supplier changes. Prices, stock and technical facts always come
from the shared record. Empty overrides retain all existing values. Check the
private review queue and final serialized files before switching any policy.
The first comparison after upgrading resets internal product fingerprints once.
