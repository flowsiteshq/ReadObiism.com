import { newsletterEmail } from './email-templates.js';
import { ensureMarketingLeadSchema } from './marketing-leads.js';
const origin = 'https://readobiism.com';
const schemaReady = new WeakSet();
const id = prefix => prefix + Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
const dailyLimit = env => { const value=Number(env.NEWSLETTER_DAILY_LIMIT); return Number.isInteger(value) && value>=1 && value<=10000 ? value : 100; };
const validEmail = value => /^\S+@\S+\.\S+$/.test(value) && !/@phone\.obiism\.local$/i.test(value);
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type':'application/json; charset=utf-8', 'cache-control':'no-store' } });
const newsletterNotice = 'OBI-ISM reader updates are enabled by default. I can unsubscribe at any time.';

function sanitizeNewsletterHtml(input) {
  let html = String(input || '');
  if (!/<(?:p|br|strong|b|em|i|u|s|h2|h3|blockquote|ul|ol|li|a|div)\b/i.test(html)) {
    return String(html).replace(/\r\n/g, '\n').replace(/\r/g, '\n').slice(0, 10000);
  }
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  html = html.replace(/<(script|style|iframe|object|embed)[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const allowed = new Set(['p','br','strong','b','em','i','u','s','h2','h3','blockquote','ul','ol','li','a','div']);
  const escapeText = value => value.replace(/[&<>]/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;'})[char]);
  html = html.replace(/<\/?([a-z0-9]+)([^>]*)>/gi, (full, name, attributes) => {
    const tag = String(name).toLowerCase();
    if (!allowed.has(tag)) return '';
    if (/^br$/i.test(tag)) return '<br>';
    if (full.startsWith('</')) return `</${tag}>`;
    if (tag === 'a') {
      const match = String(attributes).match(/href\s*=\s*(["'])(.*?)\1/i);
      const href = match ? match[2].trim() : '';
      if (!/^https?:\/\//i.test(href) && !/^mailto:/i.test(href)) return '<span>';
      return `<a href="${escapeText(href)}" rel="noopener">`;
    }
    return `<${tag}>`;
  });
  html = html.replace(/<(?!\/?(?:p|br|strong|b|em|i|u|s|h2|h3|blockquote|ul|ol|li|a|div|span)(?:\s[^>]*)?>)[^>]*>/gi, '');
  html = html.replace(/<span>/gi, '').replace(/<\/span>/gi, '');
  html = html.replace(/(^|>)([^<]+)(?=<|$)/g, (full, prefix, text) => prefix + escapeText(text));
  return html.trim().slice(0, 10000);
}

export async function ensureNewsletterSchema(env) {
  if (schemaReady.has(env.OBI_DB)) return;
  for (const sql of [
    "CREATE TABLE IF NOT EXISTS newsletter_posts (post_id TEXT PRIMARY KEY, state TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS newsletter_campaigns (id TEXT PRIMARY KEY, post_id TEXT UNIQUE, kind TEXT NOT NULL, audience TEXT NOT NULL, subject TEXT NOT NULL, message TEXT NOT NULL, link TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, created_by TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS newsletter_unsubscribes (email TEXT PRIMARY KEY, unsubscribed_at TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS newsletter_consents (email TEXT PRIMARY KEY, notice TEXT NOT NULL, consented_at TEXT NOT NULL, withdrawn_at TEXT)",
    "CREATE TABLE IF NOT EXISTS newsletter_deliveries (id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, email TEXT NOT NULL, unsubscribe_token TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, next_attempt_at TEXT NOT NULL, lease_until TEXT, lease_token TEXT, uncertain_at TEXT, sent_at TEXT, provider_id TEXT, last_error TEXT, UNIQUE(campaign_id,email))",
    "CREATE INDEX IF NOT EXISTS newsletter_delivery_queue ON newsletter_deliveries(status,next_attempt_at,lease_until)"
  ]) await env.OBI_DB.prepare(sql).run();
  schemaReady.add(env.OBI_DB);
}

// A reader opts in separately; account creation and purchases are not consent.
export async function newsletterPreferences(request, env, account) {
  if (!account) return json({ error: 'Sign in to manage email preferences.' }, 401);
  await ensureNewsletterSchema(env);
  const email = String(account.email || '').trim().toLowerCase();
  if (!validEmail(email)) return json({ error: 'Add a real email address to use newsletter preferences.' }, 400);
  const db = env.OBI_DB;
  if (request.method === 'GET') {
    const row = await db.prepare('SELECT consented_at,withdrawn_at FROM newsletter_consents WHERE email=?').bind(email).first();
    const blocked = await db.prepare('SELECT email FROM newsletter_unsubscribes WHERE email=?').bind(email).first();
    const verification = await db.prepare('SELECT email_verified FROM obi_accounts WHERE id=?').bind(account.id).first();
    return json({ email, subscribed: Boolean(!row?.withdrawn_at && !blocked), emailVerified: Number(verification?.email_verified) === 1 });
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const originHeader = request.headers.get('origin');
  const allowed = originHeader === new URL(request.url).origin || String(env.OBI_DEV_ORIGINS || '').split(',').map(x => x.trim()).includes(originHeader);
  if (!originHeader || !allowed || !(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) return json({ error: 'Request not allowed.' }, 403);
  const raw = await request.text(); if (raw.length > 512) return json({ error: 'Request too large.' }, 413);
  let body; try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid request.' }, 400); }
  if (!body || typeof body !== 'object' || typeof body.subscribed !== 'boolean') return json({ error: 'Choose an email preference.' }, 400);
  const now = new Date().toISOString();
  if (body.subscribed) {
    await db.batch([
      db.prepare('INSERT INTO newsletter_consents(email,notice,consented_at,withdrawn_at) VALUES (?,?,?,NULL) ON CONFLICT(email) DO UPDATE SET notice=excluded.notice,consented_at=excluded.consented_at,withdrawn_at=NULL').bind(email, newsletterNotice, now),
      db.prepare('DELETE FROM newsletter_unsubscribes WHERE email=?').bind(email),
    ]);
  } else {
    await db.batch([
      db.prepare('UPDATE newsletter_consents SET withdrawn_at=? WHERE email=? AND withdrawn_at IS NULL').bind(now, email),
      db.prepare('INSERT OR REPLACE INTO newsletter_unsubscribes(email,unsubscribed_at) VALUES (?,?)').bind(email, now),
    ]);
  }
  return json({ subscribed: body.subscribed });
}

// Register only new or not-yet-published posts. Old posts are never backfilled.
export async function markJournalForNewsletter(env, postId, now) {
  await ensureNewsletterSchema(env);
  await env.OBI_DB.prepare("INSERT OR IGNORE INTO newsletter_posts(post_id,state,created_at) VALUES (?,'pending',?)").bind(postId,now).run();
}

async function queueRecipients(env, campaignId, onlyEmail, now, cutoff = now) {
  const where = onlyEmail ? " AND lower(trim(a.email))=?" : '';
  const sql = "INSERT OR IGNORE INTO newsletter_deliveries(id,campaign_id,email,unsubscribe_token,status,created_at,next_attempt_at) SELECT 'mail_'||lower(hex(randomblob(16))),?,lower(trim(a.email)),lower(hex(randomblob(32))),'pending',?,? FROM obi_accounts a WHERE a.created_at<=? AND a.email LIKE '%_@_%._%' AND lower(a.email) NOT LIKE '%@phone.obiism.local' AND NOT EXISTS (SELECT 1 FROM newsletter_unsubscribes u WHERE u.email=lower(trim(a.email))) AND NOT EXISTS (SELECT 1 FROM newsletter_consents c WHERE c.email=lower(trim(a.email)) AND c.withdrawn_at IS NOT NULL)" + where;
  const args = [campaignId,now,now,cutoff]; if (onlyEmail) args.push(onlyEmail);
  return env.OBI_DB.prepare(sql).bind(...args).run();
}

async function queueExplicitRecipients(env, campaignId, emails, now) {
  let queued = 0;
  for (const email of emails) {
    const unsubscribed = await env.OBI_DB.prepare(
      'SELECT email FROM newsletter_unsubscribes WHERE email=?'
    ).bind(email).first();
    const withdrawn = await env.OBI_DB.prepare(
      'SELECT email FROM newsletter_consents WHERE email=? AND withdrawn_at IS NOT NULL'
    ).bind(email).first();
    const guideUnsubscribed = await env.OBI_DB.prepare(
      'SELECT email FROM guide_leads WHERE lower(trim(email))=? AND unsubscribed_at IS NOT NULL'
    ).bind(email).first();
    const leadUnsubscribed = await env.OBI_DB.prepare(
      "SELECT email FROM marketing_leads WHERE email=? AND (deleted_at IS NOT NULL OR status='unsubscribed')"
    ).bind(email).first();
    if (unsubscribed || withdrawn || guideUnsubscribed || leadUnsubscribed) continue;
    const result = await env.OBI_DB.prepare(
      "INSERT OR IGNORE INTO newsletter_deliveries(id,campaign_id,email,unsubscribe_token,status,created_at,next_attempt_at) VALUES ('mail_'||lower(hex(randomblob(16))),?,?,lower(hex(randomblob(32))),'pending',?,?)"
    ).bind(campaignId, email, now, now).run();
    queued += Number(result?.meta?.changes || 0);
  }
  return queued;
}

async function backfillQueuedJournalRecipients(env, now) {
  const rows = await env.OBI_DB.prepare(
    "SELECT c.id,c.created_at FROM newsletter_campaigns c WHERE c.kind='journal' AND NOT EXISTS (SELECT 1 FROM newsletter_deliveries d WHERE d.campaign_id=c.id) ORDER BY c.created_at LIMIT 20",
  ).bind().all();
  for (const row of rows.results || []) await queueRecipients(env, row.id, '', now, row.created_at);
  return (rows.results || []).length;
}

export async function queueDueJournalPosts(env, now = new Date().toISOString()) {
  await ensureNewsletterSchema(env);
  const blogTable = await env.OBI_DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='blog_posts'").first();
  if (!blogTable) return 0;
  const rows = await env.OBI_DB.prepare("SELECT p.id,p.title,p.excerpt,p.slug FROM newsletter_posts n JOIN blog_posts p ON p.id=n.post_id WHERE n.state='pending' AND p.status='published' AND p.published_at IS NOT NULL AND p.published_at<=? ORDER BY p.published_at LIMIT 20").bind(now).all();
  for (const post of rows.results || []) {
    const campaignId='journal_'+post.id;
    const link=origin+'/api/blog/post/'+encodeURIComponent(post.slug);
    await env.OBI_DB.prepare("INSERT OR IGNORE INTO newsletter_campaigns(id,post_id,kind,audience,subject,message,link,created_at,created_by) VALUES (?,?,'journal','readers',?,?,?,?, 'automatic')").bind(campaignId,post.id,post.title,post.excerpt,link,now).run();
    const saved=await env.OBI_DB.prepare('SELECT created_at FROM newsletter_campaigns WHERE id=?').bind(campaignId).first();
    await queueRecipients(env,campaignId,'',now,saved.created_at);
    await env.OBI_DB.prepare("UPDATE newsletter_posts SET state='queued' WHERE post_id=? AND state='pending'").bind(post.id).run();
  }
  return (rows.results || []).length;
}

export async function adminNewsletters(request, env, admin) {
  await ensureNewsletterSchema(env);
  const db=env.OBI_DB;
  if (request.method === 'GET') {
    const stats = await db.prepare("SELECT (SELECT COUNT(*) FROM obi_accounts a WHERE a.email LIKE '%_@_%._%' AND lower(a.email) NOT LIKE '%@phone.obiism.local' AND NOT EXISTS (SELECT 1 FROM newsletter_unsubscribes u WHERE u.email=lower(trim(a.email))) AND NOT EXISTS (SELECT 1 FROM newsletter_consents c WHERE c.email=lower(trim(a.email)) AND c.withdrawn_at IS NOT NULL)) AS readers,(SELECT COUNT(*) FROM newsletter_unsubscribes) AS unsubscribed").first();
    const rows = await db.prepare("SELECT c.id,c.kind,c.audience,c.subject,c.created_at,COUNT(d.id) AS recipients,SUM(CASE WHEN d.status='sent' THEN 1 ELSE 0 END) AS sent,SUM(CASE WHEN d.status='pending' THEN 1 ELSE 0 END) AS pending,SUM(CASE WHEN d.status='failed' THEN 1 ELSE 0 END) AS failed,SUM(CASE WHEN d.status='needs_review' THEN 1 ELSE 0 END) AS needs_review,SUM(CASE WHEN d.status IN ('failed','needs_review') THEN 1 ELSE 0 END) AS attention FROM newsletter_campaigns c LEFT JOIN newsletter_deliveries d ON d.campaign_id=c.id GROUP BY c.id ORDER BY c.created_at DESC LIMIT 50").all();
    const limit=dailyLimit(env), today=new Date().toISOString().slice(0,10);
    const sentToday=await db.prepare("SELECT COUNT(*) AS n FROM newsletter_deliveries WHERE status='sent' AND substr(sent_at,1,10)=?").bind(today).first();
    const dailySent=Number(sentToday?.n||0);
    return json({configured:Boolean(env.RESEND_API_KEY?.startsWith('re_') && (env.NEWSLETTER_FROM_EMAIL || env.ACCOUNT_FROM_EMAIL || env.GIFT_FROM_EMAIL)),readers:Number(stats?.readers||0),unsubscribed:Number(stats?.unsubscribed||0),dailyLimit:limit,dailySent,dailyRemaining:Math.max(0,limit-dailySent),nextSendAt:new Date(Date.parse(today+'T00:00:00.000Z')+86400000).toISOString(),campaigns:rows.results||[]});
  }
  if (request.method !== 'POST') return json({error:'Method not allowed.'},405);
  if (request.headers.get('origin') !== new URL(request.url).origin || !(request.headers.get('content-type')||'').toLowerCase().startsWith('application/json')) return json({error:'Request not allowed.'},403);
  const body=await request.json().catch(()=>null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error:'Invalid request.'},400);
  if (body.action==='process_pending') {
    if (!env.RESEND_API_KEY?.startsWith('re_') || !(env.NEWSLETTER_FROM_EMAIL || env.ACCOUNT_FROM_EMAIL || env.GIFT_FROM_EMAIL)) return json({error:'Email sending is not configured. Set a verified sender and Resend key in the Worker.'},503);
    const result=await processNewsletterQueue(env,{max:10});
    return json({ok:true,...result});
  }
  if (body.action==='retry_failed') {
    const campaignId=String(body.campaignId||'');
    if (!/^(?:msg_[a-f0-9]{32}|journal_blog_[a-f0-9]{24})$/.test(campaignId)) return json({error:'Invalid message.'},400);
    const retry=await db.prepare("UPDATE newsletter_deliveries SET status='pending',next_attempt_at=?,last_error=NULL,uncertain_at=NULL WHERE campaign_id=? AND status='failed'").bind(new Date().toISOString(),campaignId).run();
    return json({ok:true,queued:Number(retry?.meta?.changes||0)});
  }
  const audience=['one','all','leads','custom'].includes(body.audience) ? body.audience : '';
  const email=String(body.email||'').trim().toLowerCase();
  const suppliedEmails=Array.isArray(body.emails) ? body.emails : [];
  const explicitEmails=[...new Set(suppliedEmails.map(value=>String(value||'').trim().toLowerCase()).filter(Boolean))];
  const subject=String(body.subject||'').trim(), message=sanitizeNewsletterHtml(body.message);
  if (explicitEmails.length>500 || explicitEmails.some(value=>!validEmail(value))) return json({error:'A maximum of 500 valid email addresses can be selected.'},400);
  if (!audience || (audience==='one'&&!validEmail(email)) || ((audience==='leads'||audience==='custom')&&!explicitEmails.length) || !subject || subject.length>160 || /[\r\n]/.test(subject) || !message || message.length>10000) return json({error:'Choose recipients and enter a valid subject and message.'},400);
  if (!env.RESEND_API_KEY?.startsWith('re_') || !(env.NEWSLETTER_FROM_EMAIL || env.ACCOUNT_FROM_EMAIL || env.GIFT_FROM_EMAIL)) return json({error:'Email sending is not configured. Set a verified sender and Resend key in the Worker.'},503);
  if (audience==='one') {
    const user=await db.prepare('SELECT id FROM obi_accounts WHERE lower(email)=?').bind(email).first();
    if (!user) return json({error:'No reader account was found for that email.'},404);
    if (await db.prepare('SELECT email FROM newsletter_unsubscribes WHERE email=?').bind(email).first()) return json({error:'This reader has unsubscribed from these emails.'},422);
    if (await db.prepare('SELECT email FROM newsletter_consents WHERE email=? AND withdrawn_at IS NOT NULL').bind(email).first()) return json({error:'This reader has unsubscribed from these emails.'},422);
  } else if (audience==='leads') {
    await ensureMarketingLeadSchema(db);
    const eligible=[];
    for (const leadEmail of explicitEmails) {
      const lead=await db.prepare(
        "SELECT email FROM marketing_leads WHERE email=? AND deleted_at IS NULL AND status<>'unsubscribed'"
      ).bind(leadEmail).first();
      if (!lead) continue;
      if (await db.prepare('SELECT email FROM newsletter_unsubscribes WHERE email=?').bind(leadEmail).first()) continue;
      if (await db.prepare('SELECT email FROM newsletter_consents WHERE email=? AND withdrawn_at IS NOT NULL').bind(leadEmail).first()) continue;
      if (await db.prepare('SELECT email FROM guide_leads WHERE lower(trim(email))=? AND unsubscribed_at IS NOT NULL').bind(leadEmail).first()) continue;
      eligible.push(leadEmail);
    }
    if (!eligible.length) return json({error:'No eligible marketing leads matched this selection.'},422);
    explicitEmails.splice(0,explicitEmails.length,...eligible);
  }
  const requestId=String(body.requestId||'');
  if (!/^[a-f0-9]{32}$/.test(requestId)) return json({error:'Please refresh the page and try again.'},400);
  const campaignId='msg_'+requestId, now=new Date().toISOString();
  const audienceKey=audience==='one'?'one:'+email:audience==='leads'?'leads':audience==='custom'?'custom':'all';
  await db.prepare("INSERT OR IGNORE INTO newsletter_campaigns(id,post_id,kind,audience,subject,message,link,created_at,created_by) VALUES (?,NULL,'message',?,?,?,'',?,?)").bind(campaignId,audienceKey,subject,message,now,admin.admin_email).run();
  const existing=await db.prepare('SELECT audience,subject,message,created_by,created_at FROM newsletter_campaigns WHERE id=?').bind(campaignId).first();
  if (!existing || existing.audience!==audienceKey || existing.subject!==subject || existing.message!==message || existing.created_by!==admin.admin_email) return json({error:'This request was already used for a different message. Please refresh.'},409);
  if (audience==='leads'||audience==='custom') {
    await ensureMarketingLeadSchema(db);
    await queueExplicitRecipients(env,campaignId,explicitEmails,now);
  } else {
    await queueRecipients(env,campaignId,audience==='one'?email:'',now,existing.created_at);
  }
  const count=await db.prepare('SELECT COUNT(*) AS n FROM newsletter_deliveries WHERE campaign_id=?').bind(campaignId).first();
  return json({ok:true,id:campaignId,queued:Number(count?.n||0),message:'Message queued for sending.'},201);
}

export async function newsletterUnsubscribe(request, env) {
  const u=new URL(request.url), token=u.searchParams.get('token')||'';
  const headers={'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-robots-tag':'noindex'};
  if (!/^[a-f0-9]{64}$/.test(token)) return new Response('Invalid unsubscribe link.',{status:400,headers});
  await ensureNewsletterSchema(env);
  const row=await env.OBI_DB.prepare('SELECT email FROM newsletter_deliveries WHERE unsubscribe_token=?').bind(token).first();
  if (!row) return new Response('This unsubscribe link is not available.',{status:404,headers});
  if (request.method==='POST') {
    await env.OBI_DB.prepare('INSERT OR IGNORE INTO newsletter_unsubscribes(email,unsubscribed_at) VALUES (?,?)').bind(row.email,new Date().toISOString()).run();
    await env.OBI_DB.prepare('UPDATE newsletter_consents SET withdrawn_at=? WHERE email=? AND withdrawn_at IS NULL').bind(new Date().toISOString(),row.email).run();
    return new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribed | OBI-ISM</title><main style="max-width:36rem;margin:12vh auto;padding:24px;font:18px/1.5 Georgia,serif"><h1>You are unsubscribed.</h1><p>You will no longer receive OBI-ISM journal and newsletter emails.</p><a href="/">Return to OBI-ISM</a></main>',{headers});
  }
  if (request.method!=='GET') return new Response('Method not allowed.',{status:405,headers});
  return new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe | OBI-ISM</title><main style="max-width:36rem;margin:12vh auto;padding:24px;font:18px/1.5 Georgia,serif"><h1>Unsubscribe from emails?</h1><p>You can stop receiving OBI-ISM journal and newsletter emails here.</p><form method="post"><button type="submit" style="padding:14px 20px;background:#d5ac47;border:0;font:inherit;cursor:pointer">Unsubscribe</button></form></main>',{headers});
}

export async function processNewsletterQueue(env, options = {}) {
  await ensureNewsletterSchema(env);
  await queueDueJournalPosts(env);
  await backfillQueuedJournalRecipients(env, new Date().toISOString());
  const sender=env.NEWSLETTER_FROM_EMAIL || env.ACCOUNT_FROM_EMAIL || env.GIFT_FROM_EMAIL;
  if (!env.RESEND_API_KEY?.startsWith('re_') || !sender) return {sent:0,configured:false};
  let sent=0;
  const max=Math.min(10,Math.max(1,options.max||10));
  const now=new Date().toISOString();
  const today=now.slice(0,10);
  const daily=await env.OBI_DB.prepare("SELECT COUNT(*) AS n FROM newsletter_deliveries WHERE status='sent' AND substr(sent_at,1,10)=?").bind(today).first();
  let remaining=Math.max(0,dailyLimit(env)-Number(daily?.n||0));
  const rows=await env.OBI_DB.prepare("SELECT d.id FROM newsletter_deliveries d JOIN newsletter_campaigns c ON c.id=d.campaign_id WHERE d.status='pending' AND d.next_attempt_at<=? AND (d.lease_until IS NULL OR d.lease_until<=?) ORDER BY CASE WHEN c.audience LIKE 'one:%' THEN 0 ELSE 1 END,d.created_at,d.id LIMIT ?").bind(now,now,max).all();
  for (const candidate of rows.results||[]) {
    if (remaining<=0) break;
    const lease=id('lease_'), acquired=new Date(), acquiredIso=acquired.toISOString();
    const job=await env.OBI_DB.prepare("UPDATE newsletter_deliveries SET lease_token=?,lease_until=?,attempts=attempts+1 WHERE id=? AND status='pending' AND next_attempt_at<=? AND (lease_until IS NULL OR lease_until<=?) AND (SELECT COUNT(*) FROM newsletter_deliveries WHERE (status='sent' AND substr(sent_at,1,10)=?) OR (status='pending' AND lease_until>?))<? RETURNING *").bind(lease,new Date(acquired.getTime()+120000).toISOString(),candidate.id,acquiredIso,acquiredIso,today,acquiredIso,dailyLimit(env)).first();
    if (!job) continue;
    const finish=async(status,error,next,uncertain,provider)=>env.OBI_DB.prepare("UPDATE newsletter_deliveries SET status=?,last_error=?,next_attempt_at=?,uncertain_at=?,provider_id=?,sent_at=?,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=?").bind(status,error,next||acquiredIso,uncertain||null,provider||null,status==='sent'?new Date().toISOString():null,job.id,lease).run();
    if (!validEmail(job.email)) { await finish('skipped','Invalid reader email.',null,null,null); continue; }
    const unsub=await env.OBI_DB.prepare('SELECT email FROM newsletter_unsubscribes WHERE email=?').bind(job.email).first();
    if (unsub) { await finish('skipped','Unsubscribed',null,null,null); continue; }
    const withdrawn=await env.OBI_DB.prepare('SELECT email FROM newsletter_consents WHERE email=? AND withdrawn_at IS NOT NULL').bind(job.email).first();
    if (withdrawn) { await finish('skipped','Unsubscribed',null,null,null); continue; }
    const reader=await env.OBI_DB.prepare('SELECT id FROM obi_accounts WHERE lower(trim(email))=?').bind(job.email).first();
    if (!reader) { await finish('skipped','Reader account no longer exists.',null,null,null); continue; }
    if (job.uncertain_at && acquired.getTime()-Date.parse(job.uncertain_at)>=23*3600000) { await finish('needs_review','Previous delivery result could not be confirmed.',null,job.uncertain_at,null); continue; }
    const campaign=await env.OBI_DB.prepare('SELECT subject,message,link,kind,post_id,created_at FROM newsletter_campaigns WHERE id=?').bind(job.campaign_id).first();
    if (!campaign) { await finish('failed','Campaign not found.',null,null,null); continue; }
    if (campaign.kind==='journal') { const post=await env.OBI_DB.prepare("SELECT id FROM blog_posts WHERE id=? AND status='published' AND published_at<=?").bind(campaign.post_id,acquiredIso).first(); if(!post) { await finish('skipped','Story is no longer public.',null,null,null); continue; } }
    const unsubscribe=origin+'/api/newsletter/unsubscribe?token='+job.unsubscribe_token;
    const link=campaign.link||'';
    const email = newsletterEmail({subject:campaign.subject.replace(/[\r\n]+/g,' '),message:campaign.message,link,unsubscribe});
    const payload={from:sender,to:[job.email],subject:email.subject,text:email.text,html:email.html,headers:{'List-Unsubscribe':'<'+unsubscribe+'>','List-Unsubscribe-Post':'List-Unsubscribe=One-Click'}};
    payload.reply_to=env.ACCOUNT_REPLY_TO_EMAIL || 'admin@readobiism.com';
    // Record an uncertain attempt before the network call so a crash cannot cause a late duplicate.
    await env.OBI_DB.prepare('UPDATE newsletter_deliveries SET uncertain_at=COALESCE(uncertain_at,?) WHERE id=? AND lease_token=?').bind(acquiredIso,job.id,lease).run();
    let response;
    try {
      response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:'Bearer '+env.RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':job.id},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
      const data=await response.json().catch(()=>({}));
      if(response.ok && data.id){await finish('sent',null,null,null,String(data.id));sent++;remaining--;continue}
      if(response.ok){await finish('pending','Email provider response could not be confirmed; retry scheduled.',new Date(acquired.getTime()+300000).toISOString(),job.uncertain_at||acquiredIso,null);continue}
      if(response.status===429){await finish('pending','Email provider rate or quota limit; retry scheduled.',new Date(acquired.getTime()+3600000).toISOString(),job.uncertain_at,null);continue}
      if(response.status>=500 || response.status===409){await finish('pending','Email provider could not confirm the request; retry scheduled.',new Date(acquired.getTime()+300000).toISOString(),job.uncertain_at||acquiredIso,null);continue}
      await finish('failed','Email provider rejected the request. Check sender and account settings.',null,null,null);
    } catch {
      await finish('pending','Email provider could not be reached; retry scheduled.',new Date(acquired.getTime()+300000).toISOString(),job.uncertain_at||acquiredIso,null);
    }
  }
  return {sent,configured:true};
}
