# Device binding and transfer policy

## Current model

OBI-ISM is a **one-device, one-reader licence** per purchase.

- The buyer starts checkout in a browser. That browser creates a high-entropy device token in `localStorage` under `obi-ism.reader-device.<purchase reference>`.
- The browser sends the token to the Worker over HTTPS; `reader_devices` stores its SHA-256 hash.
- The first successful claim binds the purchase to that device hash.
- `/api/reader` and narration requests must present the same device token and an active purchase.
- A different browser or device gets `409` and is offered the transfer screen.

## Transfer requirements

Moving an edition to a new device requires:

1. A signed-in account that owns the purchase (buyer or redeemed gift recipient).
2. An explicit move action and a valid new-device token. A second password or email code is not required.
3. Transfers are free during the configured number of days after purchase (default 3 days); afterward each transfer costs NGN 3,995 or USD 4.99, plus any enabled Paystack charge shown before payment.
4. Administrators can change the free period in Payment settings. Changes apply to existing and new purchases.

On success:

- `reader_devices.device_hash` is replaced with the new device hash.
- The old device immediately fails the device check.
- A row is written to `device_transfer_audit`, including the old/new hashes and audit metadata.
- For free moves, a notice is sent when email delivery is configured; a delivery failure does not block reading.

## What is recorded (and what is not)

Recorded for audit and support:

- hashed IP address (`ipHash`) — never the raw IP
- Cloudflare country, city and region
- ASN
- platform (Windows, macOS, Android, iOS, …)
- mobile/desktop hint
- browser user agent (truncated)
- transfer old/new device hashes and timestamp

Not used as a hard access key:

- IP address
- country
- browser fingerprint
- screen size, fonts or canvas fingerprint

IP and geography are **risk signals only**. Mobile networks, CGNAT, VPNs and travel change IPs legitimately. Hard IP locking would create false lockouts and is not reliable privacy protection.

## Reader watermark

The reader response includes a `license` object. The reader renders a small fixed watermark:

```text
LICENSED TO reader@example.com · 1A2B3C4D · Windows · desktop · NG
```

The watermark is a deterrent against casual screenshots and sharing. It does not prevent a determined user from using developer tools; no browser-only reader can guarantee that.

The reader also renders a centred watermark with the licensee and edition reference. Every protected chapter contains an invisible zero-width forensic watermark encoding the purchase reference. Admin → **Forensics** decodes leaked text and matches the identifier to a purchase.

Reader value features are tied to the licensed copy: a personal certificate with edition number, private bookmarks, private chapter notes, and reading-progress restore. These are stored per device and are not available to a copied file.

## Why credentials sharing cannot be fully prevented

Anyone with the owner's account credentials or an active authenticated session can move the edition. The system cannot distinguish a legitimate owner from someone the owner deliberately authorised. Readers should keep account credentials private.

The controls above make sharing inconvenient and auditable. They do **not** make it impossible.

## Recommended next steps

1. **Add passkeys/WebAuthn** as an optional simpler account sign-in method.
2. **Add optional TOTP 2FA** for accounts, especially administrator and high-value reader accounts.
3. **Add a support override** for the 7-day/3-transfer limits, with an audit reason.
4. **Add a visible “signed-in devices” page** so readers can see and revoke sessions.
5. Improve recovery for phone-only accounts; email accounts can already reset their password with a recovery code.
6. **Consider a forensic watermark** (session-specific dot pattern or invisible text) if piracy becomes a serious issue.
7. **Do not add hard IP binding.** Use IP/country only to trigger step-up verification and support review.

## Database repair

`worker/api/src/device-schema.js` adds the audit columns to databases created before this policy:

- `reader_devices.metadata_json`
- `device_transfer_audit.old_device_hash`
- `device_transfer_audit.new_device_hash`
- `device_transfer_audit.metadata_json`

The repair is idempotent and runs once per Worker isolate.


Paid transfer payments are checked with Paystack or Stripe before access moves. The existing device remains active until verification succeeds. The admin device-transfer switch remains in control; a paid transfer already in progress can still be completed if the switch is turned off. Gateway and production D1 behavior must be verified in a separate staging environment before enabling this policy.
