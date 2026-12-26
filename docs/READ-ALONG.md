# Read Along narration

The Premium Package uses the existing annual entitlement. Each request to
`POST /api/narration` checks the active purchase and reader device before
reading the licensed paragraph, including when the audio is already stored.
Standard editions do not receive a player or an audio stream.

## Configuration

- Set `ELEVENLABS_API_KEY` as a **Worker secret** on the production API.
  Use a dedicated key with text-to-speech access and a credit limit appropriate
  to the publisher. Keep the key out of the public repository and browser.
- The configured default is Steven, the West African Narrator. To change it,
  set `ELEVENLABS_VOICE_ID` on the Worker and optionally set
  `ELEVENLABS_VOICE_NAME` to its short display name. Use the same settings in
  both Wrangler configurations for non-secret values that must survive builds.
  The voice must be available to the workspace that owns the key.
- The `OBI_NARRATION` KV binding holds private MP3s. The lookup includes the
  provider voice, model, settings, format and unwatermarked paragraph. A change
  to any of these causes a new recording on the next play. No private text,
  reader identifiers or credentials are used as raw storage keys.
- A D1 lease keeps simultaneous cache misses from spending credits twice.
  Generation starts only on playback. The player identifies the actual
  narrator or shows “Device voice” during fallback. Stop and Play retries
  cloud audio. A denied session stops playback.

## Verification

Run `node --test worker/tests/read-along.test.mjs tests/read-along-player.test.mjs`
and `node scripts/build-pages.mjs`. Deploy the Worker before the static reader
and follow the publishing steps in DEPLOYMENT.md. Use an authorized premium
account to play a paragraph twice. Confirm the narrator label and a playable
MP3, then check that the second play did not use more provider credits.
