# OBI-ISM sales funnel: review and execution plan

**Prepared:** 12 December 2026
**Purpose:** Turn paid and organic attention into verified purchases and successful reading access, while keeping the existing OBI-ISM design.
**Status:** The first sales-page version was deployed on 12 December 2026. Follow-up layout and FAQ improvements have been implemented; their live verification is tracked below. No new advertising campaign has been launched and no production payment settings have been changed.

### Production-only configuration gates

These are external settings, not application-code gaps. The admin ad page now shows a warning when either measurement item is missing.

- **Cloudflare response headers:** GitHub Pages ignores `_headers`. Follow `docs/CLOUDFLARE-HEADERS.md` and run `node scripts/apply-cloudflare-headers.mjs` with a zone token that has **Zone:Read** and **Zone:Transform Rules:Edit**. Until then, the application still loads, but the edge does not send HSTS, `nosniff`, frame protection, or the other reviewed headers.
- **Meta Conversions API:** server-side purchase events are paused, even if a token exists, until consent withdrawal during checkout can be reliably honored. The consent-based browser Pixel continues to work; browser-only tracking can miss completed purchases when a buyer does not return.
- **Google Ads purchase conversion:** enter the real purchase conversion label in **Admin → Ad tracking**. Without a label, the browser does not emit the Google purchase conversion; do not invent one.

### Implementation progress

- [x] Created a separate sales-page draft at `/sales.html`, with the established OBI-ISM palette, the published Preface, the real book cover and the existing self/gift and Paystack/Stripe purchase controls. The homepage remains the baseline. The page checks configured prices before displaying checkout and shows the configured access period in its FAQ.
- [x] Follow-up: moved checkout before the optional guide, displayed configured prices near the hero, made FAQ answers visible and added a final purchase link. Transfer availability and the free period follow the current feature and pricing settings. The signed-in note stays hidden for anonymous visitors.
- [x] Second pass: reframed `sales.html` around Success → Tested by Character → OBI-ISM, added 4-part book overview, browser-reader preview, sticky mobile CTA bar, opt-in capture on `guide.html`, reader Gift/Bulk LTV links, unified pricing/quote loading, preserved `/sales` on Stripe cancel, replaced personal Gmail links with `admin@readobiism.com`, and added `/sales` + `/guide` clean URLs.
- [x] Added a free, immediately readable draft guide and an optional email request. Marketing permission is a separate unchecked choice. Guide contacts have an admin view and an unsubscribe control; they are not silently added to the existing reader-newsletter audience. Guide email uses the existing branded template.
- [x] Added privacy-respecting, broad session-source categories and events for Preface opens and guide requests. The analytics dashboard labels these as estimates; they are not attributed purchases. Added a separate recorded-orders breakdown that distinguishes transactions from copies and groups gross amounts by currency and status. Existing manual reporting adjustments remain separate.
- [x] Added local automated coverage for guide consent, email, unsubscribe, admin authentication and checkout return. Existing worker tests pass. Checked the sales hero in desktop and emulated 390px mobile layouts.
- [x] Added consent-aware deduplicated browser Meta `Purchase` / `Lead` / `ViewContent` and Google Ads purchase conversion wiring, sanitized UTM order attribution, `reader_activated` tracking, unit-economics breakdown (`self` / `gift` / `bulk`), and a consent-aware `guide_leads` follow-up campaign engine with automatic active-buyer suppression.
- [x] Local follow-up work: new guide opt-ins schedule a Day 2 and Day 5 sequence without duplicate enrollment. Delivery rechecks consent and active access, supports one-click unsubscribe, uses leases and a daily limit, and flags uncertain results for review. Reader journal/newsletter messages require a separate verified-email opt-in, rechecked at delivery; account creation and purchase do not count as permission. Readers can manage this on the account security page.
- [ ] Server-side Meta purchase dispatch is paused pending a design that honors consent withdrawal after checkout starts. Do not enable it merely by adding a token.
- [ ] Review and approve the guide text, sales-page copy, terms and privacy notice. Verify the complete page, checkout controls and administrator view on actual mobile devices. Add genuine, permissioned testimonials once their authenticity is confirmed; existing published entries alone do not prove this.
- [ ] Reconcile the historical audit period with the real Paystack, Stripe and D1 records, and investigate quote failures. No historical data or payment was modified.
- [ ] Reconcile recorded orders with gateways in live production and verify Meta CAPI / Google conversion test events in Events Manager & Google Ads before scaling spend.
- [ ] Verify the new newsletter consent and sequence workflows against a separate staging Worker, verified sender and designated test accounts. After deployment, previously subscribed-by-default reader accounts will not receive journal newsletters until they explicitly opt in; existing guide contacts are not backfilled into the new sequence.
- [ ] Run real gateway test-mode and Cloudflare D1 concurrency/recovery checks, including real email delivery and consent/unsubscribe, before using the page for paid ads. Local mock tests do not prove these work in production.
- [ ] Deploy the latest follow-up changes and verify the live version when deployment is requested. Do not launch or increase advertising spend until payment and measurement gates are met.

## 1. Decision

Make payment and access reliable, measure confirmed purchases, improve the offer, and then run a small controlled test. Do not increase ad spend or launch three channels at once until the payment and measurement checks pass.

The audit's central recommendation is sound: clicks alone do not establish sales. Its proposed causes and campaign figures are hypotheses until reconciled against the original exports, Paystack, Stripe, and our database.

## 2. What the audit says—and what it does not prove

The supplied audit reports ₦4,034.67 spent, 435 link clicks, 276 Meta landing-page views, about 738 recorded browsers, 17 checkout attempts, 10 handoffs, and zero purchases **attributed in its funnel**. The underlying CSV and the complete reporting period were not supplied with the audit; verify the figures and resolve its separate reference to 460 clicks before using them for decisions.

- A `checkout_quote_failed` event can be recorded while the page loads, and one browser can generate repeated events. The audit's 23 quote failures do not establish 23 distinct affected buyers or the number of lost sales.
- Checkout attempts and handoffs are events, not necessarily unique people. Our dashboard's estimated browser count is daily; adding days can count the same browser more than once. The reported 17/738 is not a reliable person-level or ad-only conversion rate.
- Meta link clicks, Meta landing-page views, and our browser estimates are measured differently and may cover different time zones, consent choices, periods and audiences. Their differences merit investigation; they do not prove page speed is the sole cause.
- Zero **tracked or attributed** purchases is not proof that nobody paid. Match the exact period and transaction references against Paystack, Stripe, the Worker and D1 before claiming zero actual sales.
- Two completed handoffs on 11 December are too few to identify why people did not pay. Do not assume payment failed, or that the creative or book failed.

## 3. Current product findings

Checked against the workspace and live public pricing/quote endpoints on 12 December:

1. **Price and access:** NGN ₦6,995 and USD $9.99; the live API reports 365 days of access and a three-day free device-transfer period. The edition is not a downloadable PDF. Avoid copy implying permanent ownership: describe the price as a one-time payment for the stated access period, with no automatic subscription. The actual period is admin-configurable and should be drawn from current settings.
2. **Quote endpoint:** `/api/paystack/quote?quantity=1` returned HTTP 200 for ₦6,995 with no additional Paystack charge at the time checked. That is a point-in-time check, not an end-to-end purchase or proof past quote failures were fixed. The page already retries a missing quote when Buy is clicked.
3. **Reader experience:** The updated web flow is intended to let a signed-in owner move an edition without a second password prompt or email verification code. A transfer fee still applies after the configured free period. Verify the live journey across browsers and clearly explain the active-device and transfer terms before purchase.
4. **Preface:** The approved Preface is already displayed on the landing page. Keep it immediately readable; an optional email sign-up can follow without forcing a visitor to submit details merely to read it. Publish only content approved for free public access.
5. **Tracking:** The inspected browser ad script supports consent-gated Meta PageView, ViewContent and InitiateCheckout. It does not itself emit a confirmed Purchase event. The internal analytics records checkout events, but the inspected event payload does not capture UTM attribution or confirmed purchases. A configurable Google Ads ID and conversion label alone do not establish that Purchase conversion tracking fires. Verify all live tag and server integrations before treating these findings as exhaustive.
6. **Reviews:** The site already has an admin-managed testimonials feature. Publish only real reader statements with permission and accurate attribution; remove any invented or unverified testimonials pending confirmation. The [FTC guidance on testimonials](https://www.ftc.gov/business-guidance/resources/consumer-reviews-testimonials-rule-questions-answers) explains why fabricated endorsements are problematic.

## 4. Workstream A: payment, delivery and support — first gate

**Owner:** technical lead, with payment account owner.
**Outcome:** A buyer can pay once, return, and open the correct edition, including when a webhook is delayed.

1. Reconcile the audit period against Paystack and Stripe transaction lists, Worker webhook/delivery logs, D1 purchase and bulk records, and support reports. Use internal references for matching; do not put customer details in analytics or public documents.
2. Investigate quote failures by time, route, browser and network. Distinguish API errors, timeouts, user navigation, browser blocking and stale page code. Add bounded retry and an actionable error only where evidence shows a gap; never guess a price or bypass server-side validation.
3. Test Paystack and Stripe in test mode with a clean browser: self purchase, gift, successful and cancelled payment, callback closed, delayed or duplicate webhook, retry and sign-in again. Check a verified payment creates exactly one appropriate entitlement, correct amount/currency, and a usable reader.
4. Confirm email delivery and receipt details using a designated test account. Verify the gift recipient can redeem; verify a bulk order is counted as one paid order with the correct number of copies and usable per-reader codes.
5. Test Chrome Android, Safari iOS and desktop Chrome, including an in-app Meta browser, a slow connection and interrupted return. For a returning buyer, test sign-in, same browser and a different browser, expired access and password recovery.
6. Use an authorized, controlled live transaction only after test mode succeeds and the owner approves the charge/refund arrangement. Check support can find and resolve a paid-but-locked edition without the customer paying twice.

Paystack recommends verified webhook processing and server-side transaction verification; fulfillment should be idempotent because both callback recovery and a webhook may arrive. See [Paystack: Verify Payments](https://paystack.com/docs/payments/verify-payments/) and [Paystack: Webhooks](https://paystack.com/docs/payments/webhooks/).

**Gate:** No unexplained paid-but-locked test, incorrect total, duplicate grant, or failure to recover a confirmed payment. Record test mode versus live mode and the result of each scenario. A green health endpoint or quote alone is not this gate.

## 5. Workstream B: trustworthy measurement — before optimizing for sales

**Owner:** technical lead and marketing lead.
**Outcome:** A verified purchase can be reconciled to the platform events and, where permitted, an acquisition source.

### Event definitions

| Event | Definition | Source of truth |
|---|---|---|
| Landing or sales page view | A page loads, subject to analytics and privacy settings | Website analytics; estimate |
| Preface engagement | User opens or reaches the approved Preface | Website event; estimate |
| Marketing opt-in | Reader explicitly chooses to receive marketing and submits valid details | Consent record |
| Checkout attempt | User submits a valid checkout action | Website; retries counted separately |
| Payment handoff | Browser is sent to a verified provider URL | Website; not a payment |
| Purchase confirmed | Gateway confirms payment and the order is recorded | Server-side order/payment record |
| Reader activated | An entitlement is bound and the reader can load | Server-side activation record |
| Revenue/refund | Recorded currency and amount; distinguish tax, fees and refunds | Payment records reconciled to gateway |

1. Track actual paid **transactions** separately from purchased **copies**, free/promotional grants, redeemed copies and active readers. A 10-copy purchase is one transaction and ten copies; activating a code is not another sale.
2. Record confirmed purchases on the server after verification. Emit provider conversion events only with applicable consent; use a stable non-sensitive event ID and deduplicate webhook/callback retries. Check Google Ads configuration, conversion label, Meta Pixel and any Conversions API integration with their test tools.
3. Tag ads with `utm_source`, `utm_medium`, `utm_campaign` and `utm_content`. Capture and retain only approved, minimal attribution data; distinguish unknown/unattributed. Tagging URLs alone will not make our existing internal dashboard report sources. [Google's source-tagging guide](https://support.google.com/analytics/answer/11242870?hl=en) describes the parameters.
4. Preserve the visitor's advertising-cookie choice and privacy signals. Review consent for any server-side ad events, lead data and retargeting before enabling them.
5. Report genuine tracked data separately from manual Facebook/offline adjustments. Display both and the calculated total, with a source and audit trail; exclude manual estimates from verified purchases and ad-platform conversion events. Avoid counting overlapping Meta views and website views as separate people.

**Gate:** Test-mode payment produces one internal purchase and, for an opted-in browser with correctly configured tags, one corresponding purchase event with the right currency and amount. Reloads, repeated webhooks, decline-consent and failed/cancelled payments do not produce false or duplicate conversions. Reconcile totals with the gateways; document expected reporting gaps.

## 6. Workstream C: focused offer and landing-page experiment

**Owner:** product/design lead and book owner.
**Outcome:** A visitor understands the book, price, device/access terms and next step without losing the established visual design.

Create a focused sales-page variant using the existing typography, colors, imagery and working checkout. Keep the current homepage as the baseline; do not replace it or change its look without review. Test the variant against the current page with comparable audiences and time windows.

Proposed order:

1. Headline matching the advertisement—for example, “Can you be honest and still succeed?”—and a concise explanation of OBI-ISM.
2. Real book cover, verified live NGN price and an accessible **Get the digital edition** action. Show USD as an easy option without removing currency choice.
3. What the buyer receives: the complete protected browser edition; how and when it opens; no installation needed; accurate access duration and the one-active-device policy. Show any configured transfer fee when applicable rather than presenting access as permanent or unlimited.
4. Approved short Preface excerpt and a way to read the existing free Preface immediately.
5. Real reader-interface screenshots with no private customer data; add genuine, approved reader feedback when available.
6. Straightforward answers on subscription, access, payment, gifts, support and refunds. Keep the Journal and group purchase route accessible without distracting from the main offer.

Measure first mobile paint, video/image transfer sizes, layout shifts and time to checkout on a realistic slow connection. Do not autoplay a heavy video when data-saving settings or motion preferences call for otherwise. Do not promise instant access in every case; explain that access follows payment confirmation and provide a retry/support route if confirmation is delayed.

**Gate:** Reviewed on mobile and desktop; prices and terms match live settings; approved editorial content only; both currency paths, gifts and sign-in work; no invented reviews; no change to the current homepage until the owner approves the variant.

### 6.1 Sales-page message: make the reader's life the focus

The Preface describes OBI-ISM as a set of principles that can be considered and practiced in everyday life. The sales page should connect those principles to recognizable personal decisions and introduce Peter Obi's life as the book's point of reference. Do not describe the book as a biography or imply that buying it guarantees personal or financial success.

**Proposed page sequence and draft copy:**

1. **Hero — a personal question.**
   - Headline: “What kind of person will success make you?”
   - Supporting copy: “Your choices about money, honesty, responsibility and the people around you shape more than your reputation. OBI-ISM invites you to think about the principles behind those choices—and the life you want to build.”
   - Show the real cover, the current configured price, **Get your copy**, and a secondary **Read the free Preface** action.
2. **Everyday stakes.** Introduce situations without claiming guaranteed results: a tempting shortcut at work; pressure to spend to impress; a difficult decision that affects other people; or the example a parent or leader sets. Sample line: “The big questions of character often appear in small, everyday choices.”
3. **What the reader can explore.** Translate the book's principles into reader-facing reasons to read:
   - **Money and prudence:** think more carefully about resources, pressure and long-term decisions.
   - **Honesty and trust:** reflect on the choices that influence trust in personal and professional life.
   - **Simplicity:** consider what matters when appearances and expectations pull in another direction.
   - **Responsibility and service:** examine how decisions affect family, colleagues and community.
   - **Patience and accountability:** consider the long-term consequences of short-term choices.
4. **Why this book.** Explain that the authors examine principles through a former aide's close perspective on Peter Obi's life, then invite readers to apply the questions to their own lives. Suggested line: “Inspired by a life observed. Written for the choices you make.” Ensure claims and author attribution match the approved manuscript.
5. **Free preview and reading experience.** Keep the approved Preface immediately accessible, show a real book cover and privacy-safe reader screenshot, and provide a short excerpt approved for public display. Follow with a clear **Continue with the complete edition** action.
6. **Who it is for.** Speak to parents, professionals, entrepreneurs, students and leaders through specific situations rather than a generic list. Example: “For the parent thinking about the example they set. For the professional weighing an easy shortcut. For the leader whose decisions affect others.”
7. **Offer, reassurance and purchase.** Explain the browser edition, current access duration, device policy, price, payment choices and support route. Preserve the existing **For myself / Buy as gift** choice and both NGN/Paystack and USD/Stripe; keep the purchase flow usable from each sales-page CTA. Avoid implying lifetime access or automatic guaranteed activation.
8. **Evidence and next step.** Show only genuine, approved reader feedback; omit testimonials if none are verified. End with the current price, a single prominent purchase button and a secondary Preface link.

**Creative tests:** Compare three messages against the current page without changing multiple factors at once: “What kind of person will success make you?” (character), “What is the real cost of the easy choice?” (decisions), and “Build a life people can trust” (trust). Align each ad with its page headline; measure qualified engagement, checkout starts and verified purchases by variant. The wording is a hypothesis, not a proven claim.

**Design and implementation constraints:** Reuse the established OBI-ISM typography, palette, images and reader UI. Build a separate sales-page variant first, keep existing landing/reader/auth designs, preserve all current checkout modes and currencies, and use the existing dynamically configured prices. Test mobile layouts and both checkout paths. Do not add fabricated reviews, unsupported claims, hidden fees or fake urgency.

## 7. Workstream D: optional follow-up and lead capture

**Owner:** marketing lead and technical lead.
**Outcome:** Interested people may choose to receive useful content without blocking anyone from reading the Preface.

- Offer a short optional email sign-up after the free Preface; name is optional. Collect WhatsApp only if there is a distinct reason and a separate opt-in for that channel.
- Record the notice, purpose, timestamp, source, channel-specific permission and unsubscribe/withdrawal. Do not treat paying for a book, reading a free Preface or an existing reader account as automatic permission for promotional messages. The [Nigeria Data Protection Commission's General Application and Implementation Directive](https://ndpc.gov.ng/wp-content/uploads/2025/03/NDP-ACT-GAID-2025-MARCH-20TH.pdf) addresses consent for direct marketing and tracking tools.
- Start with one useful welcome message and at most one or two opt-in follow-ups, then evaluate. Avoid the audit's seven-day daily sequence until content, consent, deliverability, opt-outs and reader feedback justify it.
- Existing transactional receipts, password resets and access notices remain separate from marketing subscriptions. Review the existing automatic journal-email audience and unsubscribe handling before expanding the feature.

**Suggested capture offer:** Create an approved, useful one-page guide, such as “7 questions for making better decisions,” based on the book's published principles. Let visitors read the existing Preface without a form. Beside or after the Preface, offer to email the guide with a single email field, optional name, and a separate unchecked choice for future OBI-ISM updates. Make the guide available immediately on screen as well as by email; do not make a purchase or continuing to read conditional on the marketing choice. Do not advertise the guide until it has been created and approved.

**Admin view:** Show subscribers who opted in, the permission they gave, source and date, plus unsubscribe status. Keep manual notes and confirmed purchases separate, and do not describe an anonymous page view as an identifiable lead. A visitor who leaves without submitting contact information cannot be contacted directly; consent-based ad retargeting may reach some eligible visitors without revealing their identity.

**Follow-up example for opted-in readers:** Deliver the requested guide first; later, send one useful idea from the book and an invitation to explore the edition, followed by at most one further message if approved. Each marketing message should offer an easy way to unsubscribe. Treat WhatsApp as a separate optional channel with its own permission and approved provider setup.

**Gate:** Immediate Preface access works without registration; marketing is opt-in, unsubscribes work, and no messages are sent automatically without the business owner's approval of copy and audience.

## 8. Advertising test and budget

**Owner:** marketing lead; spend approved by business owner.
**Outcome:** Learn whether a specific audience, message and offer can produce verified purchases at an acceptable cost.

1. After the payment and tracking gates, begin with **one Meta campaign**, one audience and up to three creative angles: honesty/success, money/decisions, and character/leadership. Match each ad's promise to the page.
2. Prefer the Sales objective and verified Purchase event once the event is working. Low conversion volume can limit learning; if a lead objective is tested, treat it as a separate experiment and judge it by later verified purchases, not just cheap leads. [Meta's sales-campaign guidance](https://en-gb.facebook.com/business/ads/ad-objectives/sales) describes optimization for sales events.
3. An illustrative initial cap is **₦5,000 per day for seven days = ₦35,000 total**, subject to owner approval and lower if budget is constrained. It is a learning budget, not a promised route to statistical certainty. Pause if payment or tracking breaks, or if the owner-set spend cap is reached.
4. Add a small, separate branded/high-intent Google Search test only after tracking works and there is enough budget to interpret it. Defer YouTube and complex retargeting until useful audience sizes and reliable purchase attribution exist. Do not allocate the audit's ₦300,000 monthly budget until measured economics support it.
5. Follow up personally with a small number of consenting recent buyers or checkout abandoners to learn what was confusing; do not infer personal reasons from aggregate events.

### Economics

- **CAC:** ad spend / verified new paying customers for the same period and attribution method.
- **ROAS:** attributed verified revenue / ad spend; separate NGN and USD and disclose attribution limitations.
- **Contribution per copy:** actual amount collected minus gateway charges, taxes/refunds and incremental fulfillment/support costs. Do not use gross price as profit.
- Illustration only: at ₦6,995, the published 1.5% + ₦100 local-transaction formula yields approximately ₦204.93 in fees and ₦6,790.07 before other costs, if the merchant absorbs that fee. Actual charges vary by channel and arrangement; check settlements. [Paystack pricing](https://paystack.com/pricing).
- Set a target CAC below actual contribution after the owner decides the margin to retain. No budget increase is justified solely by a cheap click or a small initial sample.

## 9. First 14 days

The calendar assumes access to test credentials and people with suitable devices. If a gate is blocked, stay on that phase rather than launching ads on schedule.

| Day | Work | Evidence or decision |
|---|---|---|
| 1 | Reconcile audit dates, 435/460 clicks, gateway transactions, dashboard and support issues | Written baseline and unresolved discrepancies |
| 2–3 | Reproduce checkout, callback, fulfillment and recovery in test mode on mobile and desktop | Scenario results and fixes; no customer charged |
| 4 | Agree controlled live test; verify receipt and reader | Payment-to-reader evidence or documented blocker |
| 5–6 | Add and test verified purchase measurement, attribution and consent | Event and gateway reconciliation |
| 7–8 | Build and review sales-page variant and approved preview | Mobile/desktop review; accurate price and terms |
| 9 | Owner approves offer, creative, copy and capped budget | Ready-to-launch decision |
| 10–14 | Run one small Meta test, monitor daily and speak to consenting readers | Daily spend, funnel, sales, support issues and decision to stop, revise or continue |

## 10. Owner decisions before implementation or spend

1. Confirm the approved free excerpt/Preface and any images of the reader.
2. Confirm how the 365-day access and device-transfer terms should be worded accurately in the offer.
3. Identify genuine reader feedback and secure permission to use names/quotes.
4. Approve the staging/test accounts and any controlled live charge/refund.
5. Approve consent wording, optional email/WhatsApp follow-up and audience.
6. Agree the maximum test budget, daily cap, target contribution/CAC and who may pause campaigns.

## 11. Scope and completion

This is a plan, not a claim that the payment issues are fixed or that any campaign will be profitable. Complete the engineering, copy and setup locally or in staging, review the changes, and only then deploy or spend as authorized. Keep the original homepage design intact while testing a separate focused sales page.
