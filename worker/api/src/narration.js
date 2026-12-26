// Only the licensed reader route may call this module, with text from book_sections.
const defaultVoice = "F18yf5BixLZCvKiiW0yJ"; // Steven - West African Narrator
const model = "eleven_multilingual_v2";
const format = "mp3_44100_128";
const settings = { stability: 0.58, similarity_boost: 0.8, style: 0.2, use_speaker_boost: true };

function narrator(env) {
  const id = env.ELEVENLABS_VOICE_ID?.trim() || defaultVoice;
  if (!/^[a-zA-Z0-9_-]{10,64}$/.test(id)) return null;
  const name = env.ELEVENLABS_VOICE_NAME?.trim();
  return {
    id,
    name: /^[ -~]{1,60}$/.test(name || "") ? name : id === defaultVoice ? "Steven" : "Narrator",
  };
}

async function recordingKey(id, body) {
  // The voice, settings, audio format and exact manuscript text all affect the result.
  const bytes = new TextEncoder().encode(JSON.stringify([id, format, body]));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return "v1/" + Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}

// Claim a short lease before spending credits. KV is eventually consistent, so
// keep the lease briefly after a successful write to cover propagation time.
async function reserve(db, key) {
  const now = Date.now();
  return db.prepare(
    "INSERT INTO narration_leases (recording_key, until_ms) VALUES (?, ?) " +
    "ON CONFLICT(recording_key) DO UPDATE SET until_ms=excluded.until_ms " +
    "WHERE narration_leases.until_ms<=? RETURNING until_ms",
  ).bind(key, now + 120000, now).first();
}

async function synthesize(apiKey, voiceId, body) {
  const response = await fetch(
    "https://api.elevenlabs.io/v1/text-to-speech/" + voiceId + "?output_format=" + format,
    {
      method: "POST",
      headers: { "xi-api-key": apiKey, "content-type": "application/json", accept: "audio/mpeg" },
      body,
      // Workers only supports manual/follow. Reject redirects via response.ok
      // below so the API key never follows a redirect to another host.
      redirect: "manual",
      signal: AbortSignal.timeout(45000),
    },
  );
  if (!response.ok || !/^audio\/mpeg(?:;|$)/i.test(response.headers.get("content-type") || "")) {
    console.warn("Read Along speech provider unavailable", response.status);
    await response.body?.cancel();
    return null;
  }
  const audio = await response.arrayBuffer();
  if (audio.byteLength < 4 || audio.byteLength > 12 * 1024 * 1024) return null;
  // A mislabeled provider error must never poison a paragraph for future listeners.
  const prefix = new Uint8Array(audio, 0, 3);
  const id3 = prefix[0] === 0x49 && prefix[1] === 0x44 && prefix[2] === 0x33;
  const frame = prefix[0] === 0xff && (prefix[1] & 0xe0) === 0xe0;
  if (!id3 && !frame) return null;
  return audio;
}

export async function paragraphRecording(env, text) {
  const voice = narrator(env);
  if (!voice) return null;
  const body = JSON.stringify({ text, model_id: model, voice_settings: settings });
  const key = await recordingKey(voice.id, body);
  const cache = env.OBI_NARRATION;
  if (cache) {
    // An unreadable cache must not cause a paid regeneration on every replay.
    const existing = await cache.get(key, "arrayBuffer");
    if (existing?.byteLength) return { audio: existing, name: voice.name };
  }
  const apiKey = env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) return null;
  const lease = cache ? await reserve(env.OBI_DB, key) : null;
  if (cache && !lease) return null;

  let audio;
  try {
    audio = await synthesize(apiKey, voice.id, body);
    if (!audio) return null;
    if (cache) {
      try { await cache.put(key, audio); }
      catch { console.warn("Read Along recording could not be saved"); }
    }
    return { audio, name: voice.name };
  } finally {
    if (!audio && lease) {
      await env.OBI_DB.prepare("DELETE FROM narration_leases WHERE recording_key=? AND until_ms=?")
        .bind(key, lease.until_ms).run();
    }
  }
}
