import { decisionGuideEmail, guideFollowUpEmail } from './email-templates.js';
import { captureMarketingLead, recordMarketingActivity } from './marketing-leads.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const notice = 'I would like to receive OBI-ISM emails, including two follow-ups in the next five days and future stories and updates. I can unsubscribe at any time.';
const allowedSources = new Set(['sales', 'guide', 'landing', 'article', 'website_popup', 'free_guide', 'preface', 'facebook_lead_ad']);
const schema = `CREATE TABLE IF NOT EXISTS guide_leads (
  email TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', consent_notice TEXT NOT NULL,
  source TEXT NOT NULL, consented_at TEXT NOT NULL, unsubscribed_at TEXT,
  unsubscribe_hash TEXT NOT NULL UNIQUE
)`;
const campaignSchemas = [
  `CREATE TABLE IF NOT EXISTS guide_campaigns (
    id TEXT PRIMARY KEY, preset TEXT NOT NULL, subject TEXT NOT NULL, message TEXT NOT NULL,
    cta_label TEXT NOT NULL, cta_url TEXT NOT NULL, created_at TEXT NOT NULL, created_by TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS guide_deliveries (
    id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, email TEXT NOT NULL,
    unsubscribe_token TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, next_attempt_at TEXT NOT NULL,
    sent_at TEXT, provider_id TEXT, last_error TEXT, UNIQUE(campaign_id, email)
  )`,
  `CREATE INDEX IF NOT EXISTS guide_deliveries_queue_idx ON guide_deliveries(status, next_attempt_at)`,
  `CREATE TABLE IF NOT EXISTS guide_unsubscribe_links (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, created_at TEXT NOT NULL)`,
];
const initialized = new WeakSet();
const campaignReady = new WeakSet();

export const GUIDE_PRESETS = Object.freeze({
  day2: {
    id: 'day2',
    label: 'Day 2 — Why shortcuts feel faster (and cost more later)',
    subject: 'Why shortcuts feel faster — and cost more later',
    message: [
      'When opportunity grows, shortcuts start looking harmless.',
      'In OBI-ISM, Hon. Eze Echesi examines how quiet discipline in small financial and leadership choices protects trust over the long run—long after quick wins fade.',
      'If you have not read the free Preface yet, take five minutes with it today and see how the book approaches success and character together.',
    ].join('\n\n'),
    ctaLabel: 'READ THE FREE PREFACE',
    ctaUrl: 'https://readobiism.com/sales#preface',
  },
  day5: {
    id: 'day5',
    label: 'Day 5 — Who will you become while becoming successful?',
    subject: 'Who will you become while becoming successful?',
    message: [
      'Most books ask how fast you can win. OBI-ISM asks what kind of person your ambition is building.',
      'Across four parts—the making of the philosophy, foundational principles, business and governance, and shaping institutions and family—the digital edition gives you a practical framework for choices under pressure.',
      'The digital edition is a one-time purchase. Once payment is confirmed, you can open it in your browser.',
    ].join('\n\n'),
    ctaLabel: 'GET THE DIGITAL EDITION',
    ctaUrl: 'https://readobiism.com/sales#edition',
  },
  custom: {
    id: 'custom',
    label: '30/60/90-day reflection / Journal update',
    subject: 'A short reflection from OBI-ISM',
    message: [
      'A brief idea from OBI-ISM to revisit this week as you make decisions with money, people, and responsibility.',
    ].join('\n\n'),
    ctaLabel: 'EXPLORE OBI-ISM',
    ctaUrl: 'https://readobiism.com/sales#edition',
  },
});

async function ensure(db) {
  if (initialized.has(db)) return;
  await db.prepare(schema).run();
  initialized.add(db);
}
async function ensureCampaigns(db) {
  await ensure(db);
  if (campaignReady.has(db)) return;
  for (const sql of campaignSchemas) await db.prepare(sql).run();
  const columns = await db.prepare('PRAGMA table_info(guide_deliveries)').all();
  const names = new Set((columns.results || []).map(row => row.name));
  for (const column of ['lease_until', 'lease_token', 'uncertain_at']) {
    if (names.has(column)) continue;
    try { await db.prepare(`ALTER TABLE guide_deliveries ADD COLUMN ${column} TEXT`).run(); }
    catch (error) { if (!/duplicate column/i.test(String(error))) throw error; }
  }
  campaignReady.add(db);
}
async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
function token(bytes = 32) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), b => b.toString(16).padStart(2, '0')).join('');
}
const originAllowed = (request, env) => {
  const origin = request.headers.get('origin');
  return origin === new URL(request.url).origin || Boolean(origin && String(env.OBI_DEV_ORIGINS || '').split(',').map(value => value.trim()).includes(origin));
};
const dailyLimit = env => {
  const value = Number(env.GUIDE_DAILY_LIMIT);
  return Number.isInteger(value) && value >= 1 && value <= 10000 ? value : 40;
};
async function isActiveBuyer(db, email) {
  const purchasesTable = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='purchases'").first();
  if (!purchasesTable) return false;
  const columns = await db.prepare('PRAGMA table_info(purchases)').all();
  const hasExpiry = (columns.results || []).some(row => row.name === 'expires_at');
  const active = hasExpiry ? " AND (expires_at IS NULL OR expires_at>?)" : '';
  const row = await db.prepare(
    "SELECT 1 AS found FROM purchases WHERE lower(trim(purchaser_email))=? AND status='active'" + active + ' LIMIT 1',
  ).bind(...(hasExpiry ? [email, new Date().toISOString()] : [email])).first();
  if (row) return true;
  const gifts = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='gift_orders'").first();
  if (gifts) {
    const gift = await db.prepare("SELECT 1 AS found FROM gift_orders g JOIN purchases p ON p.checkout_session_id=g.checkout_session_id WHERE lower(trim(g.recipient_email))=? AND g.status='redeemed' AND p.status='active'" + (hasExpiry ? ' AND (p.expires_at IS NULL OR p.expires_at>?)' : '') + ' LIMIT 1')
      .bind(...(hasExpiry ? [email, new Date().toISOString()] : [email])).first();
    if (gift) return true;
  }
  const claims = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='bulk_order_claims'").first();
  const accounts = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='obi_accounts'").first();
  if (claims && accounts) {
    const claim = await db.prepare("SELECT 1 AS found FROM bulk_order_claims c JOIN obi_accounts a ON a.id=c.account_id JOIN purchases p ON p.checkout_session_id=c.checkout_session_id WHERE lower(trim(a.email))=? AND p.status='active'" + (hasExpiry ? ' AND (p.expires_at IS NULL OR p.expires_at>?)' : '') + ' LIMIT 1')
      .bind(...(hasExpiry ? [email, new Date().toISOString()] : [email])).first();
    if (claim) return true;
  }
  return false;
}

// One sequence per address: repeated form submissions cannot restart the clock
// or duplicate deliveries. Existing contacts are not backfilled automatically.
async function scheduleGuideSequence(db, email, now) {
  await ensureCampaigns(db);
  for (const [presetId, days] of [['day2', 2], ['day5', 5]]) {
    const preset = GUIDE_PRESETS[presetId], campaignId = `gseq_${presetId}`;
    await db.prepare('INSERT OR IGNORE INTO guide_campaigns(id,preset,subject,message,cta_label,cta_url,created_at,created_by) VALUES (?,?,?,?,?,?,?,?)')
      .bind(campaignId, presetId, preset.subject, preset.message, preset.ctaLabel, preset.ctaUrl, now, 'automatic').run();
    await db.prepare('INSERT OR IGNORE INTO guide_deliveries(id,campaign_id,email,unsubscribe_token,status,created_at,next_attempt_at) VALUES (?,?,?,?,?,?,?)')
      .bind('gdel_' + token(12), campaignId, email, token(32), 'pending', now, new Date(Date.parse(now) + days * 86400000).toISOString()).run();
  }
}

export async function requestGuide(request, env) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (!originAllowed(request, env) || !(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) return json({ error: 'Request not allowed.' }, 403);
  const raw = await request.text();
  if (raw.length > 2048) return json({ error: 'Request too large.' }, 413);
  let body; try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid request.' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Invalid request.' }, 400);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const source = allowedSources.has(body.source) ? body.source : 'sales';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || name.length > 80 || /[\r\n]/.test(name)) return json({ error: 'Enter a valid email and name.' }, 400);
  const consent = body.marketing === true;
  const leadMagnet = typeof body.lead_magnet === 'string' ? body.lead_magnet : 'seven_questions_success';
  try {
    await captureMarketingLead(env, {
      email, name, source, lead_magnet: leadMagnet, marketing: consent,
      consent_source: consent ? source : '', privacy_policy_version: body.privacy_policy_version || '',
      visitor_key: body.visitor_key || '', attribution: body.attribution || null,
    });
  } catch (error) {
    console.error('Could not record guide lead', { source, error: String(error?.message || error).slice(0, 180), timestamp: new Date().toISOString() });
    return json({ error: 'Your request could not be saved right now. Please try again.' }, 503);
  }
  let unsubscribe = '';
  if (consent) {
    await ensureCampaigns(env.OBI_DB);
    // Keep withdrawn contacts only briefly so an administrator can see the change.
    const cutoff = new Date(Date.now() - 30 * 86400000).toISOString();
    await env.OBI_DB.prepare('DELETE FROM guide_unsubscribe_links WHERE email IN (SELECT email FROM guide_leads WHERE unsubscribed_at IS NOT NULL AND unsubscribed_at<?)').bind(cutoff).run();
    await env.OBI_DB.prepare('DELETE FROM guide_deliveries WHERE email IN (SELECT email FROM guide_leads WHERE unsubscribed_at IS NOT NULL AND unsubscribed_at<?)').bind(cutoff).run();
    await env.OBI_DB.prepare('DELETE FROM guide_leads WHERE unsubscribed_at IS NOT NULL AND unsubscribed_at<?').bind(cutoff).run();
    const secret = token();
    const hash = await digest(secret);
    const now = new Date().toISOString();
    await env.OBI_DB.prepare('INSERT OR IGNORE INTO guide_unsubscribe_links(token_hash,email,created_at) SELECT unsubscribe_hash,email,consented_at FROM guide_leads WHERE email=?').bind(email).run();
    await env.OBI_DB.prepare(`INSERT INTO guide_leads(email,name,consent_notice,source,consented_at,unsubscribed_at,unsubscribe_hash)
      VALUES(?,?,?,?,?,NULL,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name,consent_notice=excluded.consent_notice,
      source=excluded.source,consented_at=CASE WHEN guide_leads.unsubscribed_at IS NULL THEN guide_leads.consented_at ELSE excluded.consented_at END,unsubscribed_at=NULL,unsubscribe_hash=excluded.unsubscribe_hash`)
      .bind(email, name, notice, source, now, hash).run();
    await scheduleGuideSequence(env.OBI_DB, email, now);
    unsubscribe = `https://readobiism.com/guide-unsubscribe.html?token=${secret}`;
  }
  let emailed = false;
  const sender = env.ACCOUNT_FROM_EMAIL || env.GIFT_FROM_EMAIL;
  if (env.RESEND_API_KEY?.startsWith('re_') && sender) {
    const message = decisionGuideEmail({ name, unsubscribe });
    try {
      const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ from: sender, to: [email], reply_to: 'admin@readobiism.com', subject: message.subject, html: message.html, text: message.text }), signal: AbortSignal.timeout(10000) });
      emailed = response.ok;
    } catch { /* The guide remains available directly even if delivery fails. */ }
  }
  if (emailed && /^[a-f0-9]{32}$/.test(body.visitor_key || '')) {
    await recordMarketingActivity(env, { visitor_key: body.visitor_key, event: 'guide_delivered', page: 'sales', source: 'website_popup', campaign: body.attribution?.campaign || '' }).catch(() => {});
  }
  return json({ ok: true, emailed, marketing: consent, guideUrl: '/guide.html' });
}

export async function unsubscribeGuide(request, env) {
  if (request.method !== 'POST') return json({ error: 'Request not allowed.' }, 403);
  const raw = await request.text();
  if (raw.length > 256) return json({ error: 'Invalid request.' }, 400);
  let data;
  if ((request.headers.get('content-type') || '').toLowerCase().startsWith('application/x-www-form-urlencoded')) {
    const form = new URLSearchParams(raw);
    if (form.get('List-Unsubscribe') !== 'One-Click') return json({ error: 'Invalid request.' }, 400);
    data = { token: new URL(request.url).searchParams.get('token') };
  } else {
    if (!originAllowed(request, env)) return json({ error: 'Request not allowed.' }, 403);
    try { data = JSON.parse(raw); } catch { return json({ error: 'Invalid request.' }, 400); }
  }
  if (!data || !/^[a-f0-9]{64}$/.test(data.token || '')) return json({ error: 'Invalid unsubscribe link.' }, 400);
  await ensure(env.OBI_DB);
  const now = new Date().toISOString();
  const res = await env.OBI_DB.prepare('UPDATE guide_leads SET unsubscribed_at=? WHERE unsubscribe_hash=? AND unsubscribed_at IS NULL').bind(now, await digest(data.token)).run();
  if (!res?.meta?.changes) {
    const linksTable = await env.OBI_DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='guide_unsubscribe_links'").first();
    if (linksTable) {
      const oldLink = await env.OBI_DB.prepare('SELECT email FROM guide_unsubscribe_links WHERE token_hash=?').bind(await digest(data.token)).first();
      if (oldLink?.email) await env.OBI_DB.prepare('UPDATE guide_leads SET unsubscribed_at=? WHERE email=? AND unsubscribed_at IS NULL').bind(now, oldLink.email).run();
    }
    const delTable = await env.OBI_DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='guide_deliveries'").first();
    if (delTable) {
      const row = await env.OBI_DB.prepare('SELECT email FROM guide_deliveries WHERE unsubscribe_token=?').bind(data.token).first();
      if (row?.email) {
        await env.OBI_DB.prepare('UPDATE guide_leads SET unsubscribed_at=? WHERE email=? AND unsubscribed_at IS NULL').bind(now, row.email).run();
      }
    }
  }
  return json({ ok: true });
}

export async function processGuideQueue(env, options = {}) {
  if (!env?.OBI_DB) return { sent: 0, skippedBuyers: 0, configured: false };
  const hasTable = await env.OBI_DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='guide_deliveries'").first();
  if (!hasTable) return { sent: 0, skippedBuyers: 0, configured: false };
  await ensureCampaigns(env.OBI_DB);
  const sender = env.NEWSLETTER_FROM_EMAIL || env.ACCOUNT_FROM_EMAIL || env.GIFT_FROM_EMAIL;
  if (!env.RESEND_API_KEY?.startsWith('re_') || !sender) return { sent: 0, skippedBuyers: 0, configured: false };
  let sent = 0;
  let skippedBuyers = 0;
  const max = Math.min(20, Math.max(1, Number(options.max || 10)));
  const now = new Date().toISOString(), today = now.slice(0, 10);
  const rows = await env.OBI_DB.prepare("SELECT id FROM guide_deliveries WHERE status='pending' AND next_attempt_at<=? AND (lease_until IS NULL OR lease_until<=?) ORDER BY next_attempt_at,id LIMIT ?").bind(now, now, max).all();
  for (const candidate of rows.results || []) {
    const acquired = new Date(), acquiredIso = acquired.toISOString(), lease = 'lease_' + token(12);
    // The limit and lease are acquired atomically, even across concurrent cron runs.
    const job = await env.OBI_DB.prepare("UPDATE guide_deliveries SET lease_token=?,lease_until=?,attempts=attempts+1 WHERE id=? AND status='pending' AND next_attempt_at<=? AND (lease_until IS NULL OR lease_until<=?) AND (SELECT COUNT(*) FROM guide_deliveries WHERE (status='sent' AND substr(sent_at,1,10)=?) OR (status='pending' AND lease_until>?))<? RETURNING *")
      .bind(lease, new Date(acquired.getTime() + 120000).toISOString(), candidate.id, acquiredIso, acquiredIso, today, acquiredIso, dailyLimit(env)).first();
    if (!job) continue;
    const finish = (status, error = null, next = acquiredIso, uncertain = null, provider = null) =>
      env.OBI_DB.prepare('UPDATE guide_deliveries SET status=?,last_error=?,provider_id=?,sent_at=?,next_attempt_at=?,uncertain_at=?,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=?')
        .bind(status, error, provider, status === 'sent' ? new Date().toISOString() : null, next, uncertain, job.id, lease).run();
    const lead = await env.OBI_DB.prepare('SELECT name,consented_at,unsubscribed_at FROM guide_leads WHERE email=?').bind(job.email).first();
    if (!lead || lead.unsubscribed_at || lead.consented_at > job.created_at) { await finish('skipped_unsubscribed', 'Consent is no longer valid for this delivery.'); continue; }
    if (await isActiveBuyer(env.OBI_DB, job.email)) { await finish('skipped_buyer', 'Already has an active edition.'); skippedBuyers++; continue; }
    if (job.uncertain_at && acquired.getTime() - Date.parse(job.uncertain_at) >= 23 * 3600000) { await finish('needs_review', 'Previous delivery result could not be confirmed.', acquiredIso, job.uncertain_at); continue; }
    const campaign = await env.OBI_DB.prepare('SELECT subject,message,cta_label,cta_url FROM guide_campaigns WHERE id=?').bind(job.campaign_id).first();
    if (!campaign) { await finish('failed', 'Campaign not found.'); continue; }
    const unsubscribe = `https://readobiism.com/guide-unsubscribe.html?token=${job.unsubscribe_token}`;
    const oneClick = `https://readobiism.com/api/guide/unsubscribe?token=${job.unsubscribe_token}`;
    const email = guideFollowUpEmail({ name: lead.name || '', subject: campaign.subject, message: campaign.message, ctaLabel: campaign.cta_label, ctaUrl: campaign.cta_url, unsubscribe });
    await env.OBI_DB.prepare('UPDATE guide_deliveries SET uncertain_at=COALESCE(uncertain_at,?) WHERE id=? AND lease_token=?').bind(acquiredIso, job.id, lease).run();
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json', 'Idempotency-Key': job.id },
        body: JSON.stringify({ from: sender, to: [job.email], reply_to: 'admin@readobiism.com', subject: email.subject, html: email.html, text: email.text, headers: { 'List-Unsubscribe': `<${oneClick}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.id) { await finish('sent', null, acquiredIso, null, String(data.id)); sent++; continue; }
      if (response.status === 429) { await finish('pending', 'Email provider rate or quota limit; retry scheduled.', new Date(acquired.getTime() + 3600000).toISOString(), job.uncertain_at); continue; }
      if (response.ok || response.status >= 500 || response.status === 409) { await finish('pending', 'Email provider could not confirm delivery; retry scheduled.', new Date(acquired.getTime() + 300000).toISOString(), job.uncertain_at || acquiredIso); continue; }
      await finish('failed', `Provider rejected request (${response.status}).`);
    } catch { await finish('pending', 'Email provider unreachable; retry scheduled.', new Date(acquired.getTime() + 300000).toISOString(), job.uncertain_at || acquiredIso); }
  }
  return { sent, skippedBuyers, configured: true };
}

export async function adminGuideLeads(request, env, admin = null) {
  await ensure(env.OBI_DB);
  if (request.method === 'POST') {
    if (!originAllowed(request, env) || !(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) return json({ error: 'Request not allowed.' }, 403);
    const raw = await request.text();
    if (raw.length > 16384) return json({ error: 'Request too large.' }, 413);
    let body; try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid request.' }, 400); }
    if (body.action === 'unsubscribe') {
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Invalid contact.' }, 400);
      await env.OBI_DB.prepare('UPDATE guide_leads SET unsubscribed_at=? WHERE email=? AND unsubscribed_at IS NULL').bind(new Date().toISOString(), email).run();
      return json({ ok: true });
    }
    if (body.action === 'retry_failed') {
      await ensureCampaigns(env.OBI_DB);
      const campaignId = String(body.campaignId || '');
      if (!/^(?:gcamp_(?:[a-f0-9]{24}|[a-f0-9]{32})|gseq_day[25])$/.test(campaignId)) return json({ error: 'Invalid campaign.' }, 400);
      const retry = await env.OBI_DB.prepare("UPDATE guide_deliveries SET status='pending',next_attempt_at=?,last_error=NULL,uncertain_at=NULL,lease_until=NULL,lease_token=NULL WHERE campaign_id=? AND status='failed'").bind(new Date().toISOString(), campaignId).run();
      return json({ ok: true, queued: Number(retry?.meta?.changes || 0) });
    }
    if (body.action === 'queue_campaign') {
      await ensureCampaigns(env.OBI_DB);
      const preset = Object.prototype.hasOwnProperty.call(GUIDE_PRESETS, body.preset) ? body.preset : 'custom';
      const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      const ctaLabel = typeof body.ctaLabel === 'string' ? body.ctaLabel.trim().slice(0, 60) : 'EXPLORE OBI-ISM';
      let ctaUrl = typeof body.ctaUrl === 'string' ? body.ctaUrl.trim() : 'https://readobiism.com/sales#edition';
      if (ctaUrl.startsWith('/')) ctaUrl = 'https://readobiism.com' + ctaUrl;
      if (!subject || subject.length > 160 || /[\r\n]/.test(subject) || !message || message.length > 10000 || !/^https:\/\/readobiism\.com\//i.test(ctaUrl)) {
        return json({ error: 'Enter a valid subject, message, and OBI-ISM destination link.' }, 400);
      }
      const requestId = typeof body.requestId === 'string' ? body.requestId : '';
      if (requestId && !/^[a-f0-9]{32}$/.test(requestId)) return json({ error: 'Please refresh and try again.' }, 400);
      const campaignId = 'gcamp_' + (requestId || token(12));
      const now = new Date().toISOString();
      await env.OBI_DB.prepare(
        'INSERT OR IGNORE INTO guide_campaigns(id,preset,subject,message,cta_label,cta_url,created_at,created_by) VALUES (?,?,?,?,?,?,?,?)',
      ).bind(campaignId, preset, subject, message, ctaLabel || 'EXPLORE OBI-ISM', ctaUrl, now, admin?.admin_email || 'admin').run();
      const campaign = await env.OBI_DB.prepare('SELECT * FROM guide_campaigns WHERE id=?').bind(campaignId).first();
      if (!campaign || campaign.preset !== preset || campaign.subject !== subject || campaign.message !== message || campaign.cta_label !== (ctaLabel || 'EXPLORE OBI-ISM') || campaign.cta_url !== ctaUrl || campaign.created_by !== (admin?.admin_email || 'admin')) return json({ error: 'This request was already used for a different message. Refresh before starting another.' }, 409);
      const leads = await env.OBI_DB.prepare('SELECT email FROM guide_leads WHERE unsubscribed_at IS NULL AND consented_at<=?').bind(campaign.created_at).all();
      for (const lead of leads.results || []) {
        const buyer = await isActiveBuyer(env.OBI_DB, lead.email);
        const status = buyer ? 'skipped_buyer' : 'pending';
        await env.OBI_DB.prepare(
          'INSERT OR IGNORE INTO guide_deliveries(id,campaign_id,email,unsubscribe_token,status,created_at,next_attempt_at) VALUES (?,?,?,?,?,?,?)',
        ).bind('gdel_' + token(12), campaignId, lead.email, token(32), status, now, now).run();
      }
      const totals = await env.OBI_DB.prepare("SELECT SUM(CASE WHEN status<>'skipped_buyer' THEN 1 ELSE 0 END) AS queued,SUM(CASE WHEN status='skipped_buyer' THEN 1 ELSE 0 END) AS skipped FROM guide_deliveries WHERE campaign_id=?").bind(campaignId).first();
      return json({ ok: true, id: campaignId, queued: Number(totals?.queued || 0), skippedBuyers: Number(totals?.skipped || 0) }, 201);
    }
    if (body.action === 'process_queue') {
      const result = await processGuideQueue(env, { max: 20 });
      return json({ ok: true, ...result });
    }
    return json({ error: 'Invalid action.' }, 400);
  }
  if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
  const result = await env.OBI_DB.prepare('SELECT email,name,source,consented_at,unsubscribed_at FROM guide_leads ORDER BY consented_at DESC LIMIT 500').all();
  const eligible = await env.OBI_DB.prepare('SELECT COUNT(*) AS total FROM guide_leads WHERE unsubscribed_at IS NULL').first();
  let campaigns = [];
  const hasCampaigns = await env.OBI_DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='guide_campaigns'").first();
  if (hasCampaigns) {
    const campRes = await env.OBI_DB.prepare(`SELECT c.id,c.preset,c.subject,c.created_at,
      COUNT(d.id) AS total,
      SUM(CASE WHEN d.status='sent' THEN 1 ELSE 0 END) AS sent,
      SUM(CASE WHEN d.status='pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN d.status='skipped_buyer' THEN 1 ELSE 0 END) AS skipped_buyers,
      SUM(CASE WHEN d.status='failed' THEN 1 ELSE 0 END) AS failed,
      SUM(CASE WHEN d.status='needs_review' THEN 1 ELSE 0 END) AS needs_review
      FROM guide_campaigns c LEFT JOIN guide_deliveries d ON d.campaign_id=c.id
      GROUP BY c.id ORDER BY c.created_at DESC LIMIT 25`).all();
    campaigns = campRes.results || [];
  }
  const configured = Boolean(env.RESEND_API_KEY?.startsWith('re_') && (env.NEWSLETTER_FROM_EMAIL || env.ACCOUNT_FROM_EMAIL || env.GIFT_FROM_EMAIL));
  return json({
    items: result.results || [],
    eligible: Number(eligible?.total || 0),
    presets: Object.values(GUIDE_PRESETS),
    campaigns,
    configured,
    dailyLimit: dailyLimit(env),
  });
}
