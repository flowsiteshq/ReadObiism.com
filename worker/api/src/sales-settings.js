const POPUP_DELAY_KEY = 'sales_lead_popup_delay_seconds';
export const DEFAULT_POPUP_DELAY_SECONDS = 5;
export const MAX_POPUP_DELAY_SECONDS = 120;

const ensured = new WeakSet();

async function ensureSiteSettings(env) {
  if (!env?.OBI_DB || ensured.has(env.OBI_DB)) return;
  await env.OBI_DB.prepare(
    'CREATE TABLE IF NOT EXISTS site_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT)',
  ).bind().run();
  ensured.add(env.OBI_DB);
}

function validDelay(value, fallback = DEFAULT_POPUP_DELAY_SECONDS) {
  const seconds = Number(value);
  return Number.isInteger(seconds) && seconds >= 0 && seconds <= MAX_POPUP_DELAY_SECONDS
    ? seconds
    : fallback;
}

export async function getSalesSettings(env) {
  if (!env?.OBI_DB) return { popupDelaySeconds: DEFAULT_POPUP_DELAY_SECONDS };
  await ensureSiteSettings(env);
  const row = await env.OBI_DB.prepare('SELECT value FROM site_settings WHERE key=?')
    .bind(POPUP_DELAY_KEY)
    .first();
  return { popupDelaySeconds: validDelay(row?.value) };
}

export async function saveSalesSettings(env, input, updatedBy = '') {
  const raw = input?.popupDelaySeconds;
  if (raw === undefined || raw === null || raw === '') {
    return { ok: false, error: `Choose a whole-number delay from 0 to ${MAX_POPUP_DELAY_SECONDS} seconds.` };
  }
  const seconds = validDelay(raw, null);
  if (seconds === null) {
    return { ok: false, error: `Choose a whole-number delay from 0 to ${MAX_POPUP_DELAY_SECONDS} seconds.` };
  }
  await ensureSiteSettings(env);
  const now = new Date().toISOString();
  await env.OBI_DB.prepare(
    'INSERT INTO site_settings (key,value,updated_at,updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,updated_by=excluded.updated_by',
  ).bind(POPUP_DELAY_KEY, String(seconds), now, updatedBy || null).run();
  return { ok: true, settings: await getSalesSettings(env) };
}
