# Newsletters and reader messages

The admin Newsletters page can queue a message to one reader or all eligible reader accounts. New journal stories created or scheduled after this feature is enabled are queued when they become public. Editing a previously published story does not send it again. Previously scheduled stories are not retroactively enrolled.

Eligible recipients are reader accounts with a verified, usable email address and an explicit journal/newsletter opt-in. Existing accounts are not automatically subscribed: a reader can opt in or withdraw on the Account security page. Synthetic phone addresses and people who unsubscribe are excluded. Eligibility is checked again immediately before delivery, including for messages queued before this change. A later re-subscription does not reactivate older queued messages. Each email includes an unsubscribe link and one-click unsubscribe headers. GET requests do not unsubscribe readers; the form or one-click POST must be submitted.

The separate optional guide signup includes consent for two guide follow-ups, scheduled two and five days after an opted-in request. Repeated requests do not create duplicate sequence deliveries. Existing contacts are not backfilled. Sending checks the latest consent and suppresses active edition holders; no account or purchase is required for the free guide. Guide contacts are not silently added to the reader newsletter audience. Guide follow-ups use the same five-minute cron, their own `GUIDE_DAILY_LIMIT` (default 40, maximum 10,000), per-message idempotency keys and leases. Provider acceptance is not proof of inbox delivery. Ambiguous results are retried within the idempotency window and then marked for review.

Emails use the existing OBI-ISM email shell. The dashboard reports provider acceptance, not confirmed inbox delivery. Failed provider rejections can be retried from the dashboard. An ambiguous delivery that remains unresolved near the end of the provider idempotency window is marked for review rather than resent automatically.

## Configuration and delivery

- Set RESEND_API_KEY and a verified sender in NEWSLETTER_FROM_EMAIL, ACCOUNT_FROM_EMAIL, or GIFT_FROM_EMAIL. ACCOUNT_REPLY_TO_EMAIL is optional.
- Both Wrangler configurations define a five-minute Cron Trigger. Deployment adds the production schedule, and new published stories will automatically queue emails.
- The default newsletter limit is 40 accepted messages per UTC day. The optional NEWSLETTER_DAILY_LIMIT Worker variable can set a value from 1 to 10000. Remaining messages stay queued. The limit reduces newsletter load but does not reserve provider capacity for other messages. Confirm the Resend plan and usage before raising it.
- Queue data is retained in D1 for delivery history. Never copy customer addresses or messages into public files or logs.
- If sending has an ambiguous network outcome, retry the same message in the same browser tab. The tab retains an idempotency fingerprint to prevent an accidental duplicate.

## Tests

Run `node --test worker/tests/newsletters.test.mjs worker/tests/guide-sequence.test.mjs worker/tests/admin-data-pagination.test.mjs`. The tests use local SQLite and mocked Resend; they do not send real emails. Before production, test a staging Worker with a verified sender and separate recipients, including immediate and scheduled publishing, unsubscribing, provider failure and recovery. Verify the Cron Trigger and provider quota after deployment.
