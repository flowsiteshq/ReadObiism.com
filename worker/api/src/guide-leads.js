import { decisionGuideEmail } from './email-templates.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const notice = 'I would like to receive OBI-ISM emails about ideas, stories and the digital edition. I can unsubscribe at any time.';
const schema = `CREATE TABLE IF NOT EXISTS guide_leads (
  email TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', consent_notice TEXT NOT NULL,
  source TEXT NOT NULL, consented_at TEXT NOT NULL, unsubscribed_at TEXT,
  unsubscribe_hash TEXT NOT NULL UNIQUE
)`;
const initialized = new WeakSet();
async function ensure(db) {
  if (initialized.has(db)) return;
  await db.prepare(schema).run();
  initialized.add(db);
}
async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
function token() { return Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join(''); }
const originAllowed = (request, env) => {
  const origin = request.headers.get('origin');
  return origin === new URL(request.url).origin || Boolean(origin && String(env.OBI_DEV_ORIGINS || '').split(',').map(value => value.trim()).includes(origin));
};

export async function requestGuide(request, env) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (!originAllowed(request, env) || !(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) return json({ error: 'Request not allowed.' }, 403);
  const raw = await request.text();
  if (raw.length > 2048) return json({ error: 'Request too large.' }, 413);
  let body; try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid request.' }, 400); }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || name.length > 80 || /[\r\n]/.test(name)) return json({ error: 'Enter a valid email and name.' }, 400);
  const consent = body.marketing === true;
  let unsubscribe = '';
  if (consent) {
    await ensure(env.OBI_DB);
    // Keep withdrawn contacts only briefly so an administrator can see the change.
    await env.OBI_DB.prepare('DELETE FROM guide_leads WHERE unsubscribed_at IS NOT NULL AND unsubscribed_at<?').bind(new Date(Date.now() - 30 * 86400000).toISOString()).run();
    const secret = token();
    const hash = await digest(secret);
    const now = new Date().toISOString();
    await env.OBI_DB.prepare(`INSERT INTO guide_leads(email,name,consent_notice,source,consented_at,unsubscribed_at,unsubscribe_hash)
      VALUES(?,?,?,?,?,NULL,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name,consent_notice=excluded.consent_notice,
      source=excluded.source,consented_at=excluded.consented_at,unsubscribed_at=NULL,unsubscribe_hash=excluded.unsubscribe_hash`)
      .bind(email, name, notice, 'sales', now, hash).run();
    unsubscribe = `https://readobiism.com/guide-unsubscribe.html?token=${secret}`;
  }
  let emailed = false;
  const sender = env.ACCOUNT_FROM_EMAIL || env.GIFT_FROM_EMAIL;
  if (env.RESEND_API_KEY?.startsWith('re_') && sender) {
    const message = decisionGuideEmail({ name, unsubscribe });
    try {
      const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ from: sender, to: [email], subject: message.subject, html: message.html, text: message.text }), signal: AbortSignal.timeout(10000) });
      emailed = response.ok;
    } catch { /* The guide remains available directly even if delivery fails. */ }
  }
  return json({ ok: true, emailed, marketing: consent, guideUrl: '/guide.html' });
}

export async function unsubscribeGuide(request, env) {
  if (request.method !== 'POST' || !originAllowed(request, env)) return json({ error: 'Request not allowed.' }, 403);
  const raw = await request.text();
  if (raw.length > 256) return json({ error: 'Invalid request.' }, 400);
  let data; try { data = JSON.parse(raw); } catch { return json({ error: 'Invalid request.' }, 400); }
  if (!/^[a-f0-9]{64}$/.test(data.token || '')) return json({ error: 'Invalid unsubscribe link.' }, 400);
  await ensure(env.OBI_DB);
  await env.OBI_DB.prepare('UPDATE guide_leads SET unsubscribed_at=? WHERE unsubscribe_hash=? AND unsubscribed_at IS NULL').bind(new Date().toISOString(), await digest(data.token)).run();
  return json({ ok: true });
}

export async function adminGuideLeads(request, env) {
  await ensure(env.OBI_DB);
  if (request.method === 'POST') {
    if (!originAllowed(request, env) || !(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) return json({ error: 'Request not allowed.' }, 403);
    const raw = await request.text();
    if (raw.length > 512) return json({ error: 'Request too large.' }, 413);
    let body; try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid request.' }, 400); }
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (body.action !== 'unsubscribe' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Invalid contact.' }, 400);
    await env.OBI_DB.prepare('UPDATE guide_leads SET unsubscribed_at=? WHERE email=? AND unsubscribed_at IS NULL').bind(new Date().toISOString(), email).run();
    return json({ ok: true });
  }
  if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
  const result = await env.OBI_DB.prepare('SELECT email,name,source,consented_at,unsubscribed_at FROM guide_leads ORDER BY consented_at DESC LIMIT 500').all();
  return json({ items: result.results || [] });
}
