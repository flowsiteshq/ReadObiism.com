const LANDING_PAGES = new Set(['landing', 'sales', 'journal', 'guide', 'bulk', 'article', 'sign_in', 'unknown']);
const SOURCES = new Set(['meta', 'google', 'whatsapp', 'email', 'direct', 'other', 'unknown']);
const TAG_RE = /^[a-z0-9_-]{1,40}$/;

export function sanitizeAttribution(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const landing_page = LANDING_PAGES.has(raw.landing_page) ? raw.landing_page : 'unknown';
  const source = SOURCES.has(raw.source) ? raw.source : 'unknown';
  const rawCampaign = typeof raw.campaign === 'string' ? raw.campaign.trim().toLowerCase() : '';
  const rawContent = typeof raw.content === 'string' ? raw.content.trim().toLowerCase() : '';
  const campaign = TAG_RE.test(rawCampaign) ? rawCampaign : '';
  const content = TAG_RE.test(rawContent) ? rawContent : '';
  return { landing_page, source, campaign, content };
}

export function attributionFromMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') return null;
  if (!metadata.landing_page && !metadata.source && !metadata.utm_campaign && !metadata.utm_content) {
    return null;
  }
  return sanitizeAttribution({
    landing_page: metadata.landing_page,
    source: metadata.source,
    campaign: metadata.utm_campaign,
    content: metadata.utm_content,
  });
}

export async function purchaseEventId(orderId) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('obi-purchase:' + String(orderId || '')));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return 'ord_' + hex.slice(0, 24);
}

export async function saveOrderAttribution(env, orderId, orderKind, metadata, now = new Date().toISOString()) {
  const attr = attributionFromMetadata(metadata);
  const adConsent = String(metadata?.ad_consent || '') === '1' ? 1 : 0;
  if (!attr && !adConsent) return;
  const clean = attr || { landing_page: 'unknown', source: 'unknown', campaign: '', content: '' };
  try {
    await env.OBI_DB.prepare('CREATE TABLE IF NOT EXISTS order_attribution (order_id TEXT PRIMARY KEY, order_kind TEXT NOT NULL, landing_page TEXT NOT NULL, source TEXT NOT NULL, campaign TEXT NOT NULL DEFAULT \'\', content TEXT NOT NULL DEFAULT \'\', ad_consent INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)').run();
    await env.OBI_DB.prepare('INSERT OR IGNORE INTO order_attribution (order_id,order_kind,landing_page,source,campaign,content,ad_consent,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(orderId, orderKind, clean.landing_page, clean.source, clean.campaign, clean.content, adConsent, now).run();
  } catch { /* Analytics must never block a paid edition. */ }
}

// Do not re-report old purchases when a reader returns in a new browser or
// enables ads later. Missing consent records fail closed without blocking access.
export async function mayReportPurchase(env, orderId, paidAt) {
  const time = Date.parse(paidAt || ''), age = Date.now() - time;
  if (!Number.isFinite(time) || age < 0 || age > 48 * 3600000) return false;
  try {
    const row = await env.OBI_DB.prepare('SELECT ad_consent FROM order_attribution WHERE order_id=?').bind(orderId).first();
    return Number(row?.ad_consent) === 1;
  } catch { return false; }
}

// Server-side conversion dispatch is paused: a checkout-time consent snapshot
// cannot reflect a later withdrawal while a payment is in progress. Do not
// store new browser context until revocation can be reliably enforced.
export async function saveMetaContext() { return false; }

// Browser context is only useful for the short purchase-reporting window.
// Remove it on the scheduled run even when no new checkout creates a row.
export async function cleanupMetaContext(env, olderThanHours = 48) {
  if (!env?.OBI_DB) return;
  try {
    const cutoff = new Date(Date.now() - Math.max(1, Number(olderThanHours) || 48) * 3600000).toISOString();
    await env.OBI_DB.prepare('DELETE FROM ad_conversion_context WHERE created_at<?').bind(cutoff).run();
  } catch { /* The optional table may not exist yet. */ }
}

// Fail closed even when a token is configured or callers pass old checkout
// metadata. Consented browser Pixel and Google events are handled separately.
export async function sendMetaCapiPurchase() { return false; }

export async function dispatchMetaCapiPurchase() { return false; }
