const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const SOURCE_SET = new Set(['website_popup', 'facebook_lead_ad', 'free_guide', 'preview', 'preface', 'checkout', 'meta', 'google', 'youtube', 'tiktok', 'whatsapp', 'email', 'organic', 'direct', 'other']);
const EVENT_LABELS = Object.freeze({ page_view: 'Visited sales page', scroll_50: 'Reached 50% scroll', preface_view: 'Read the Free Preface', lead_popup_shown: 'Lead popup displayed', lead_popup_dismissed: 'Dismissed the lead popup', lead_popup_cta: 'Submitted lead form', guide_signup: 'Requested the Free Guide', lead_captured: 'Lead captured', guide_delivered: 'Free Guide email delivered', checkout_attempt: 'Started checkout', payment_handoff: 'Sent to secure payment', payment_success: 'Payment success signal · not verified', purchase_recorded: 'Purchase signal · not verified', confirmed_purchase: 'Confirmed purchase', edition_unlocked: 'Reader access signal', reader_opened: 'Opened the reader', checkout_cancelled: 'Payment not completed', payment_verification_failed: 'Payment confirmation pending' });
const EVENT_SCORE = Object.freeze({ preface_view: 2, guide_signup: 2, checkout_attempt: 5 });
const allowedEvent = new Set(Object.keys(EVENT_LABELS));
const tagPattern = /^[a-z0-9_-]{1,40}$/;
const ensureCache = new WeakSet();
const token = (size = 16) => Array.from(crypto.getRandomValues(new Uint8Array(size)), b => b.toString(16).padStart(2, '0')).join('');
const cleanText = (value, max = 80) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '';
const cleanTag = value => { const v = cleanText(value, 40).toLowerCase().replace(/\s+/g, '-'); return tagPattern.test(v) ? v : ''; };
const normalizeEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const validEmail = value => value.length <= 254 && /^\S+@\S+\.\S+$/.test(value) && !/@phone\.obiism\.local$/i.test(value);
const normalizePhone = value => {
  const raw = String(value ?? '').trim();
  const plus = raw.startsWith('+');
  let digits = raw.replace(/\D/g, '');
  if (!plus && digits.length === 11 && digits.startsWith('0')) digits = `234${digits.slice(1)}`;
  return digits.length >= 7 && digits.length <= 15 ? `+${digits}` : '';
};
const originAllowed = (request, env) => request.headers.get('origin') === new URL(request.url).origin || String(env.OBI_DEV_ORIGINS || '').split(',').map(x => x.trim()).includes(request.headers.get('origin'));
async function tagHighIntent(db,email,score,now=new Date().toISOString()) {
  if(score>=5) await db.prepare("INSERT OR IGNORE INTO marketing_lead_tags(email,tag,created_by,created_at) VALUES(?,'high-intent','system',?)").bind(email,now).run();
}

export async function ensureMarketingLeadSchema(db) {
  if (!db || ensureCache.has(db)) return;
  for (const sql of [
    `CREATE TABLE IF NOT EXISTS guide_leads (email TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', consent_notice TEXT NOT NULL, source TEXT NOT NULL, consented_at TEXT NOT NULL, unsubscribed_at TEXT, unsubscribe_hash TEXT NOT NULL UNIQUE)`,
    `CREATE TABLE IF NOT EXISTS marketing_leads (
      email TEXT PRIMARY KEY, first_name TEXT NOT NULL DEFAULT '', lead_magnet TEXT NOT NULL DEFAULT 'seven_questions_success', capture_source TEXT NOT NULL DEFAULT 'other',
      phone TEXT NOT NULL DEFAULT '',
      first_source TEXT NOT NULL DEFAULT 'other', first_medium TEXT NOT NULL DEFAULT '', first_campaign TEXT NOT NULL DEFAULT '', first_content TEXT NOT NULL DEFAULT '', first_term TEXT NOT NULL DEFAULT '', first_ad_set TEXT NOT NULL DEFAULT '', first_ad TEXT NOT NULL DEFAULT '', first_landing_page TEXT NOT NULL DEFAULT '',
      latest_source TEXT NOT NULL DEFAULT 'other', latest_medium TEXT NOT NULL DEFAULT '', latest_campaign TEXT NOT NULL DEFAULT '', latest_content TEXT NOT NULL DEFAULT '', latest_term TEXT NOT NULL DEFAULT '', latest_ad_set TEXT NOT NULL DEFAULT '', latest_ad TEXT NOT NULL DEFAULT '', latest_landing_page TEXT NOT NULL DEFAULT '',
      marketing_consent INTEGER NOT NULL DEFAULT 0, consented_at TEXT, consent_source TEXT NOT NULL DEFAULT '', privacy_policy_version TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new', lead_score INTEGER NOT NULL DEFAULT 0, visitor_key TEXT, captured_at TEXT NOT NULL, last_activity_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
    )`,
    'CREATE INDEX IF NOT EXISTS marketing_leads_source_idx ON marketing_leads(first_source,first_campaign,captured_at)',
    `CREATE TABLE IF NOT EXISTS marketing_lead_visitors (email TEXT NOT NULL, visitor_key TEXT NOT NULL, first_seen_at TEXT NOT NULL, PRIMARY KEY(email,visitor_key))`,
    'CREATE INDEX IF NOT EXISTS marketing_lead_visitors_key_idx ON marketing_lead_visitors(visitor_key)',
    `CREATE TABLE IF NOT EXISTS marketing_lead_activity (
      id TEXT PRIMARY KEY, email TEXT, visitor_key TEXT, event TEXT NOT NULL, details_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
    )`,
    'CREATE INDEX IF NOT EXISTS marketing_lead_activity_email_idx ON marketing_lead_activity(email,created_at)',
    'CREATE INDEX IF NOT EXISTS marketing_lead_activity_visitor_idx ON marketing_lead_activity(visitor_key,created_at)',
    `CREATE TABLE IF NOT EXISTS marketing_lead_notes (id TEXT PRIMARY KEY, email TEXT NOT NULL, note TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS marketing_lead_tags (email TEXT NOT NULL, tag TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(email,tag))`,
    `CREATE TABLE IF NOT EXISTS marketing_lead_segments (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, filters_json TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS facebook_lead_events (leadgen_id TEXT PRIMARY KEY, received_at TEXT NOT NULL, email TEXT NOT NULL DEFAULT '')`,
  ]) await db.prepare(sql).run();
  const columns = await db.prepare('PRAGMA table_info(marketing_leads)').all();
  if (!(columns.results || []).some(column => column.name === 'phone')) {
    try { await db.prepare("ALTER TABLE marketing_leads ADD COLUMN phone TEXT NOT NULL DEFAULT ''").run(); }
    catch (error) { if (!/duplicate column/i.test(String(error?.message || error))) throw error; }
  }
  // Existing opt-ins enter the central view without changing their consent or delivery state.
  const oldTable = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='guide_leads'").first();
  if (oldTable) {
    await db.prepare(`INSERT OR IGNORE INTO marketing_leads(email,first_name,lead_magnet,capture_source,first_source,latest_source,marketing_consent,consented_at,consent_source,status,captured_at,last_activity_at,updated_at)
      SELECT lower(trim(email)),name,'seven_questions_success',CASE source WHEN 'sales' THEN 'free_guide' WHEN 'guide' THEN 'free_guide' ELSE 'other' END,CASE source WHEN 'sales' THEN 'direct' WHEN 'guide' THEN 'direct' ELSE 'other' END,CASE source WHEN 'sales' THEN 'direct' WHEN 'guide' THEN 'direct' ELSE 'other' END,1,consented_at,'existing guide opt-in',CASE WHEN unsubscribed_at IS NULL THEN 'nurturing' ELSE 'unsubscribed' END,consented_at,COALESCE(unsubscribed_at,consented_at),COALESCE(unsubscribed_at,consented_at) FROM guide_leads`).run();
  }
  ensureCache.add(db);
}

function attributionParts(raw = {}, prefix = '') {
  const sourceRaw = cleanText(raw.source, 60).toLowerCase();
  const source = SOURCE_SET.has(sourceRaw) ? sourceRaw : 'other';
  return {
    [`${prefix}source`]: source,
    [`${prefix}medium`]: cleanTag(raw.medium),
    [`${prefix}campaign`]: cleanTag(raw.campaign),
    [`${prefix}content`]: cleanTag(raw.content),
    [`${prefix}term`]: cleanTag(raw.term),
    [`${prefix}ad_set`]: cleanTag(raw.ad_set || raw.adset),
    [`${prefix}ad`]: cleanTag(raw.ad),
    [`${prefix}landing_page`]: cleanTag(raw.landing_page),
  };
}

export async function captureMarketingLead(env, input) {
  const email = normalizeEmail(input?.email);
  if (!validEmail(email)) throw new Error('Invalid lead email.');
  await ensureMarketingLeadSchema(env.OBI_DB);
  const now = new Date().toISOString();
  const first = attributionParts(input?.attribution?.first_touch || input?.attribution || {}, 'first_');
  const latest = attributionParts(input?.attribution?.latest || input?.attribution || {}, 'latest_');
  const visitorKey = /^[a-f0-9]{32}$/.test(input?.visitor_key || '') ? input.visitor_key : '';
  const sourceRaw = cleanText(input?.source, 50).toLowerCase();
  const normalizedSource = sourceRaw === 'sales' || sourceRaw === 'guide' ? 'free_guide' : sourceRaw;
  const source = SOURCE_SET.has(normalizedSource) ? normalizedSource : (latest.latest_source !== 'other' ? latest.latest_source : 'other');
  const leadMagnet = cleanTag(input?.lead_magnet) || 'seven_questions_success';
  const firstName = cleanText(input?.name, 80);
  const consent = input?.marketing === true;
  const consentSource = consent ? cleanText(input?.consent_source || source, 60) : '';
  const policyVersion = consent ? cleanTag(input?.privacy_policy_version || 'privacy-current') : '';
  const phone = normalizePhone(input?.phone);
  await env.OBI_DB.prepare(`INSERT INTO marketing_leads(email,first_name,lead_magnet,capture_source,phone,first_source,first_medium,first_campaign,first_content,first_term,first_ad_set,first_ad,first_landing_page,latest_source,latest_medium,latest_campaign,latest_content,latest_term,latest_ad_set,latest_ad,latest_landing_page,marketing_consent,consented_at,consent_source,privacy_policy_version,status,lead_score,visitor_key,captured_at,last_activity_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(email) DO UPDATE SET first_name=CASE WHEN excluded.first_name<>'' THEN excluded.first_name ELSE marketing_leads.first_name END,
    lead_magnet=excluded.lead_magnet,phone=CASE WHEN excluded.phone<>'' THEN excluded.phone ELSE marketing_leads.phone END,latest_source=excluded.latest_source,latest_medium=excluded.latest_medium,latest_campaign=excluded.latest_campaign,latest_content=excluded.latest_content,latest_term=excluded.latest_term,latest_ad_set=excluded.latest_ad_set,latest_ad=excluded.latest_ad,latest_landing_page=excluded.latest_landing_page,
    marketing_consent=CASE WHEN excluded.marketing_consent=1 THEN 1 ELSE marketing_leads.marketing_consent END,
    consented_at=CASE WHEN excluded.marketing_consent=1 THEN COALESCE(marketing_leads.consented_at,excluded.consented_at) ELSE marketing_leads.consented_at END,
    consent_source=CASE WHEN excluded.marketing_consent=1 THEN excluded.consent_source ELSE marketing_leads.consent_source END,
    privacy_policy_version=CASE WHEN excluded.marketing_consent=1 THEN excluded.privacy_policy_version ELSE marketing_leads.privacy_policy_version END,
    status=CASE WHEN marketing_leads.status='purchased' THEN 'purchased' WHEN excluded.marketing_consent=1 THEN 'nurturing' ELSE marketing_leads.status END,
    visitor_key=COALESCE(NULLIF(marketing_leads.visitor_key,''),excluded.visitor_key),last_activity_at=excluded.last_activity_at,updated_at=excluded.updated_at,deleted_at=NULL`).bind(
    email, firstName, leadMagnet, source, phone, first.first_source, first.first_medium, first.first_campaign, first.first_content, first.first_term, first.first_ad_set, first.first_ad, first.first_landing_page,
    source, latest.latest_medium, latest.latest_campaign, latest.latest_content, latest.latest_term, latest.latest_ad_set, latest.latest_ad, latest.latest_landing_page,
    consent ? 1 : 0, consent ? now : null, consentSource, policyVersion, consent ? 'nurturing' : 'new', 0, visitorKey, now, now, now,
  ).run();
  const activityId = `la_${token(12)}`;
  await env.OBI_DB.prepare('INSERT INTO marketing_lead_activity(id,email,visitor_key,event,details_json,created_at) VALUES(?,?,?,?,?,?)').bind(activityId,email,visitorKey || null,'lead_captured',JSON.stringify({ source, lead_magnet: leadMagnet, marketing_consent: consent }),now).run();
  if (visitorKey) {
    await env.OBI_DB.prepare('INSERT OR IGNORE INTO marketing_lead_visitors(email,visitor_key,first_seen_at) VALUES(?,?,?)').bind(email,visitorKey,now).run();
    await env.OBI_DB.prepare('UPDATE marketing_lead_activity SET email=? WHERE visitor_key=? AND email IS NULL').bind(email,visitorKey).run();
    const prior = await env.OBI_DB.prepare('SELECT event,details_json FROM marketing_lead_activity WHERE email=?').bind(email).all();
    let score=0, salesVisits=0, engaged=false;
    for(const item of prior.results||[]) {
      let details={}; try{details=JSON.parse(item.details_json||'{}')}catch{}
      if(item.event==='page_view'&&details.page==='sales'){score+=salesVisits++===0?1:3;engaged=true;}
      else if(item.event==='preface_view'){score+=2;engaged=true;}
      else if(item.event==='guide_signup'||item.event==='guide_delivered')score+=2;
      else if(item.event==='checkout_attempt')score+=5;
      else if(item.event==='confirmed_purchase')score+=10;
    }
    await env.OBI_DB.prepare(`UPDATE marketing_leads SET lead_score=MIN(100,?),status=CASE WHEN status='purchased' OR status='unsubscribed' THEN status WHEN ?=1 AND status IN ('new','nurturing') THEN 'engaged' ELSE status END WHERE email=?`).bind(score,engaged?1:0,email).run();
    await tagHighIntent(env.OBI_DB,email,score,now);
  }
  const paidTable = await env.OBI_DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='purchases'").first();
  if (paidTable) {
    const columns=new Set((await env.OBI_DB.prepare('PRAGMA table_info(purchases)').all()).results.map(column=>column.name));
    const required=['checkout_session_id','purchaser_email','status','amount_cents'];
    const exclusions=columns.has('payment_intent_id')?" AND COALESCE(payment_intent_id,'') NOT LIKE 'local-bulk-test:%' AND COALESCE(payment_intent_id,'') NOT LIKE 'bulk-order:%' AND COALESCE(payment_intent_id,'') NOT LIKE 'bulk-seat:%'":'';
    const purchase=required.every(column=>columns.has(column))?await env.OBI_DB.prepare(`SELECT checkout_session_id,${columns.has('currency')?'currency':"'' AS currency"},amount_cents,${columns.has('granted_at')?'granted_at':"'' AS granted_at"} FROM purchases WHERE lower(trim(purchaser_email))=? AND status='active' AND amount_cents>0 AND (checkout_session_id GLOB 'obi_*' OR checkout_session_id GLOB 'cs_live_*') AND checkout_session_id NOT GLOB 'obi_test*' AND checkout_session_id NOT GLOB 'obi_local*' ${exclusions} ${columns.has('granted_at')?'ORDER BY granted_at DESC':''} LIMIT 1`).bind(email).first():null;
    if (purchase) await markMarketingLeadPurchased(env,email,{product:'OBI-ISM Digital Edition',currency:String(purchase.currency||'').toUpperCase(),amount_minor:Number(purchase.amount_cents),provider:String(purchase.checkout_session_id).startsWith('cs_live_')?'stripe':'paystack',granted_at:purchase.granted_at,reference:purchase.checkout_session_id});
  }
  const bulkTable=await env.OBI_DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='bulk_orders'").first();
  if(bulkTable){
    const bulk=await env.OBI_DB.prepare("SELECT id,currency,total_minor,provider,paid_at,updated_at FROM bulk_orders WHERE lower(trim(buyer_email))=? AND status='paid' AND paid_at IS NOT NULL AND total_minor>0 ORDER BY paid_at DESC LIMIT 1").bind(email).first();
    if(bulk) await markMarketingLeadPurchased(env,email,{product:'OBI-ISM Bulk Order',currency:String(bulk.currency||'').toUpperCase(),amount_minor:Number(bulk.total_minor),provider:bulk.provider,granted_at:bulk.paid_at||bulk.updated_at,reference:bulk.id});
  }
  return { email, source, leadMagnet, marketingConsent: consent, capturedAt: now };
}

// Payment contact capture is intentionally separate from marketing consent. It
// records a high-intent checkout contact for support/recovery without silently
// opting that person into a newsletter.
export async function recordCheckoutLead(env, input = {}) {
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  if (!validEmail(email)) throw new Error('Invalid checkout email.');
  await captureMarketingLead(env, {
    email,
    phone,
    name: input.name,
    source: 'checkout',
    lead_magnet: 'edition_checkout',
    marketing: false,
    attribution: input.attribution,
  });
  const now = new Date().toISOString();
  const details = {
    provider: input.provider === 'stripe' ? 'stripe' : 'paystack',
    currency: input.currency === 'USD' ? 'USD' : 'NGN',
    mode: input.mode === 'gift' ? 'gift' : 'self',
    amount_minor: Number.isSafeInteger(input.amountMinor) && input.amountMinor > 0 ? input.amountMinor : 0,
    phone,
    status: 'checkout_started',
  };
  await env.OBI_DB.prepare('INSERT INTO marketing_lead_activity(id,email,visitor_key,event,details_json,created_at) VALUES(?,?,?,?,?,?)')
    .bind(`la_${token(12)}`, email, null, 'checkout_attempt', JSON.stringify(details), now).run();
  await env.OBI_DB.prepare("UPDATE marketing_leads SET status=CASE WHEN status IN ('purchased','unsubscribed') THEN status ELSE 'checkout_started' END,last_activity_at=?,updated_at=? WHERE email=?")
    .bind(now, now, email).run();
  return { email, phone, capturedAt: now };
}

export async function recordMarketingActivity(env, input) {
  const event = cleanText(input?.event, 48);
  const visitorKey = /^[a-f0-9]{32}$/.test(input?.visitor_key || '') ? input.visitor_key : '';
  if (!allowedEvent.has(event) || event==='confirmed_purchase' || !visitorKey || !env?.OBI_DB) return false;
  await ensureMarketingLeadSchema(env.OBI_DB);
  const mapped = await env.OBI_DB.prepare('SELECT email FROM marketing_lead_visitors WHERE visitor_key=? ORDER BY first_seen_at LIMIT 1').bind(visitorKey).first();
  const page = cleanTag(input.page);
  const currency = ['NGN','USD'].includes(input.currency) ? input.currency : '';
  const mode = ['self','gift','bulk'].includes(input.mode) ? input.mode : '';
  const source = SOURCE_SET.has(input.source) ? input.source : '';
  const campaign = cleanTag(input.campaign);
  const medium=cleanTag(input.medium), content=cleanTag(input.content), term=cleanTag(input.term), adSet=cleanTag(input.ad_set), ad=cleanTag(input.ad), landingPage=cleanTag(input.landing_page);
  const details = { page, currency, mode, source, medium, campaign, content, term, ad_set:adSet, ad, landing_page:landingPage };
  const now = new Date().toISOString();
  if(event!=='lead_captured') await env.OBI_DB.prepare('INSERT INTO marketing_lead_activity(id,email,visitor_key,event,details_json,created_at) VALUES(?,?,?,?,?,?)').bind(`la_${token(12)}`,mapped?.email || null,visitorKey,event,JSON.stringify(details),now).run();
  if (mapped?.email) {
    let weight = EVENT_SCORE[event] || 0;
    if (event === 'page_view' && input.page === 'sales') {
      const previousSalesViews=await env.OBI_DB.prepare("SELECT COUNT(*) AS total FROM marketing_lead_activity WHERE visitor_key=? AND event='page_view' AND json_extract(details_json,'$.page')='sales'").bind(visitorKey).first();
      weight=Number(previousSalesViews?.total||0)>0?3:1;
    }
    const nextStatus = event === 'checkout_attempt' ? 'checkout_started' : '';
    await env.OBI_DB.prepare(`UPDATE marketing_leads SET last_activity_at=?,updated_at=?,lead_score=MIN(100,lead_score+?),latest_source=CASE WHEN ?<>'' THEN ? ELSE latest_source END,latest_medium=CASE WHEN ?<>'' THEN ? ELSE latest_medium END,latest_campaign=CASE WHEN ?<>'' THEN ? ELSE latest_campaign END,latest_content=CASE WHEN ?<>'' THEN ? ELSE latest_content END,latest_term=CASE WHEN ?<>'' THEN ? ELSE latest_term END,latest_ad_set=CASE WHEN ?<>'' THEN ? ELSE latest_ad_set END,latest_ad=CASE WHEN ?<>'' THEN ? ELSE latest_ad END,latest_landing_page=CASE WHEN ?<>'' THEN ? ELSE latest_landing_page END,status=CASE WHEN deleted_at IS NOT NULL OR status='unsubscribed' OR status='purchased' THEN status WHEN ?<>'' THEN ? WHEN status IN ('new','nurturing') AND ? IN ('page_view','preface_view','scroll_50') THEN 'engaged' ELSE status END WHERE email=?`).bind(now,now,weight,source,source,medium,medium,campaign,campaign,content,content,term,term,adSet,adSet,ad,ad,landingPage,landingPage,nextStatus,nextStatus,event,mapped.email).run();
    const leadScore=await env.OBI_DB.prepare('SELECT lead_score FROM marketing_leads WHERE email=?').bind(mapped.email).first();
    await tagHighIntent(env.OBI_DB,mapped.email,Number(leadScore?.lead_score||0),now);
    if(event==='checkout_attempt'&&mode==='gift') await env.OBI_DB.prepare("INSERT OR IGNORE INTO marketing_lead_tags(email,tag,created_by,created_at) VALUES(?,'gift','system',?)").bind(mapped.email,now).run();
    if(event==='checkout_attempt'&&mode==='bulk') await env.OBI_DB.prepare("INSERT OR IGNORE INTO marketing_lead_tags(email,tag,created_by,created_at) VALUES(?,'bulk','system',?)").bind(mapped.email,now).run();
  }
  return true;
}

export async function markMarketingLeadPurchased(env, emailValue, purchase = {}) {
  const email = normalizeEmail(emailValue);
  if (!validEmail(email) || !env?.OBI_DB) return;
  await ensureMarketingLeadSchema(env.OBI_DB);
  const lead = await env.OBI_DB.prepare('SELECT email FROM marketing_leads WHERE email=? AND deleted_at IS NULL').bind(email).first();
  if (!lead) return;
  const now = purchase.granted_at || new Date().toISOString();
  const details = { product: cleanText(purchase.product || 'OBI-ISM Digital Edition', 120), currency: ['NGN','USD'].includes(purchase.currency) ? purchase.currency : '', amount_minor: Number.isSafeInteger(purchase.amount_minor) && purchase.amount_minor > 0 ? purchase.amount_minor : 0, provider: purchase.provider === 'stripe' ? 'stripe' : 'paystack', reference: cleanText(purchase.reference, 100) };
  const duplicate = details.reference ? await env.OBI_DB.prepare("SELECT id FROM marketing_lead_activity WHERE email=? AND event='confirmed_purchase' AND json_extract(details_json,'$.reference')=? LIMIT 1").bind(email,details.reference).first() : null;
  await env.OBI_DB.prepare("UPDATE marketing_leads SET status='purchased',lead_score=MIN(100,lead_score+?),last_activity_at=?,updated_at=? WHERE email=?").bind(duplicate?0:10,now,now,email).run();
  const leadScore=await env.OBI_DB.prepare('SELECT lead_score FROM marketing_leads WHERE email=?').bind(email).first();
  await tagHighIntent(env.OBI_DB,email,Number(leadScore?.lead_score||0),now);
  if (!duplicate) await env.OBI_DB.prepare('INSERT INTO marketing_lead_activity(id,email,event,details_json,created_at) VALUES(?,?,?,?,?)').bind(`la_${token(12)}`,email,'confirmed_purchase',JSON.stringify(details),now).run();
}

export async function marketingLeadStatus(request, env) {
  if (request.method !== 'GET') return json({ error:'Method not allowed.' },405);
  const key = new URL(request.url).searchParams.get('visitor_key') || '';
  if (!/^[a-f0-9]{32}$/.test(key)) return json({ error:'Invalid visitor key.' },400);
  await ensureMarketingLeadSchema(env.OBI_DB);
  const purchasesTable=await env.OBI_DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='purchases'").first();
  const purchaseCount=purchasesTable?`(SELECT COUNT(*) FROM purchases p WHERE lower(trim(p.purchaser_email))=l.email AND p.status='active' AND p.amount_cents>0 AND (p.checkout_session_id GLOB 'obi_*' OR p.checkout_session_id GLOB 'cs_live_*') AND p.checkout_session_id NOT GLOB 'obi_test*' AND p.checkout_session_id NOT GLOB 'obi_local*' AND COALESCE(p.payment_intent_id,'') NOT LIKE 'local-bulk-test:%' AND COALESCE(p.payment_intent_id,'') NOT LIKE 'bulk-order:%' AND COALESCE(p.payment_intent_id,'') NOT LIKE 'bulk-seat:%')`:'0';
  const row = await env.OBI_DB.prepare(`SELECT l.status,${purchaseCount} AS purchases
    FROM marketing_lead_visitors v JOIN marketing_leads l ON l.email=v.email WHERE v.visitor_key=? AND l.deleted_at IS NULL LIMIT 1`).bind(key).first();
  return json({ captured:Boolean(row), purchased:Number(row?.purchases||0)>0 || row?.status==='purchased' });
}

function labelSource(source) {
  return ({ website_popup: 'Website Popup', facebook_lead_ad: 'Facebook Lead Ad', free_guide: 'Free Guide', preview: 'Chapter Preview', preface: 'Preface', checkout: 'Checkout', meta: 'Meta', google: 'Google', youtube: 'YouTube', tiktok: 'TikTok', whatsapp: 'WhatsApp', email: 'Email', organic: 'Organic', direct: 'Direct', other: 'Other' })[source] || 'Other';
}
const csvCell = value => `"${String(value ?? '').replace(/[\r\n]+/g, ' ').replace(/"/g, '""').replace(/^([=+@-])/, "'$1")}"`;

async function leadRows(db, max = 10000) {
  const purchasesTable = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='purchases'").first();
  const confirmedActivity = `,(SELECT COUNT(*) FROM marketing_lead_activity c WHERE c.email=l.email AND c.event='confirmed_purchase' ${purchasesTable?"AND NOT EXISTS (SELECT 1 FROM purchases p WHERE p.checkout_session_id=json_extract(c.details_json,'$.reference'))":''}) AS confirmed_purchase_count,
    (SELECT COALESCE(SUM(CAST(json_extract(c.details_json,'$.amount_minor') AS INTEGER)),0) FROM marketing_lead_activity c WHERE c.email=l.email AND c.event='confirmed_purchase' ${purchasesTable?"AND NOT EXISTS (SELECT 1 FROM purchases p WHERE p.checkout_session_id=json_extract(c.details_json,'$.reference'))":''}) AS confirmed_revenue_minor,
    (SELECT json_extract(c.details_json,'$.currency') FROM marketing_lead_activity c WHERE c.email=l.email AND c.event='confirmed_purchase' ORDER BY c.created_at DESC LIMIT 1) AS confirmed_currency,
    (SELECT c.created_at FROM marketing_lead_activity c WHERE c.email=l.email AND c.event='confirmed_purchase' ORDER BY c.created_at DESC LIMIT 1) AS confirmed_purchased_at`;
  const purchaseColumns = purchasesTable ? `
    (SELECT COUNT(*) FROM purchases p WHERE lower(trim(p.purchaser_email))=l.email AND p.status='active' AND p.amount_cents>0 AND (p.checkout_session_id GLOB 'obi_*' OR p.checkout_session_id GLOB 'cs_live_*') AND p.checkout_session_id NOT GLOB 'obi_test*' AND p.checkout_session_id NOT GLOB 'obi_local*' AND COALESCE(p.payment_intent_id,'') NOT LIKE 'local-bulk-test:%' AND COALESCE(p.payment_intent_id,'') NOT LIKE 'bulk-order:%' AND COALESCE(p.payment_intent_id,'') NOT LIKE 'bulk-seat:%') AS purchase_count,
    (SELECT COALESCE(SUM(p.amount_cents),0) FROM purchases p WHERE lower(trim(p.purchaser_email))=l.email AND p.status='active' AND p.amount_cents>0 AND (p.checkout_session_id GLOB 'obi_*' OR p.checkout_session_id GLOB 'cs_live_*') AND p.checkout_session_id NOT GLOB 'obi_test*' AND p.checkout_session_id NOT GLOB 'obi_local*' AND COALESCE(p.payment_intent_id,'') NOT LIKE 'local-bulk-test:%' AND COALESCE(p.payment_intent_id,'') NOT LIKE 'bulk-order:%' AND COALESCE(p.payment_intent_id,'') NOT LIKE 'bulk-seat:%') AS purchase_value_minor,
    (SELECT p.currency FROM purchases p WHERE lower(trim(p.purchaser_email))=l.email AND p.status='active' AND p.amount_cents>0 AND (p.checkout_session_id GLOB 'obi_*' OR p.checkout_session_id GLOB 'cs_live_*') ORDER BY p.granted_at DESC LIMIT 1) AS purchase_currency,
    (SELECT p.granted_at FROM purchases p WHERE lower(trim(p.purchaser_email))=l.email AND p.status='active' AND p.amount_cents>0 AND (p.checkout_session_id GLOB 'obi_*' OR p.checkout_session_id GLOB 'cs_live_*') ORDER BY p.granted_at DESC LIMIT 1) AS purchased_at,
    (SELECT p.checkout_session_id FROM purchases p WHERE lower(trim(p.purchaser_email))=l.email AND p.status='active' AND p.amount_cents>0 AND (p.checkout_session_id GLOB 'obi_*' OR p.checkout_session_id GLOB 'cs_live_*') ORDER BY p.granted_at DESC LIMIT 1) AS purchase_reference` : `0 AS purchase_count,0 AS purchase_value_minor,'' AS purchase_currency,NULL AS purchased_at,NULL AS purchase_reference`;
  const checkoutColumn = `,(SELECT a.created_at FROM marketing_lead_activity a WHERE a.email=l.email AND a.event='checkout_attempt' ORDER BY a.created_at DESC LIMIT 1) AS checkout_at`;
  const result = await db.prepare(`SELECT l.*,g.unsubscribed_at AS guide_unsubscribed,${purchaseColumns}${confirmedActivity}${checkoutColumn},
    (SELECT a.event FROM marketing_lead_activity a WHERE a.email=l.email ORDER BY a.created_at DESC LIMIT 1) AS latest_event,
    (SELECT a.created_at FROM marketing_lead_activity a WHERE a.email=l.email ORDER BY a.created_at DESC LIMIT 1) AS activity_at
    FROM marketing_leads l LEFT JOIN guide_leads g ON lower(trim(g.email))=l.email WHERE l.deleted_at IS NULL ORDER BY l.captured_at DESC LIMIT ?`).bind(max).all();
  return (result.results || []).map(row => {
    const purchased = Number(row.purchase_count || 0) + Number(row.confirmed_purchase_count||0) > 0;
    const unsubscribed = Boolean(row.guide_unsubscribed);
    let status = row.status;
    if (purchased) status = 'purchased';
    else if (row.guide_unsubscribed || row.status === 'unsubscribed') status = 'unsubscribed';
    else if (row.checkout_at && Date.now() - Date.parse(row.checkout_at) >= 30 * 60 * 1000) status = 'checkout_abandoned';
    else if (row.checkout_at) status = 'checkout_started';
    else if (row.status === 'engaged' || Number(row.lead_score) >= 2 || ['preface_view','scroll_50','page_view'].includes(row.latest_event)) status = 'engaged';
    else if (row.status === 'nurturing' && Number(row.marketing_consent)) status = 'nurturing';
    else status = 'new';
    const purchaseValue=Number(row.purchase_value_minor||0)+Number(row.confirmed_revenue_minor||0);
    return { ...row, source: labelSource(row.capture_source), source_key: row.capture_source, campaign: row.first_campaign || row.latest_campaign || '', status, purchased, unsubscribed, purchase_count: Number(row.purchase_count || 0)+Number(row.confirmed_purchase_count||0), purchase_value_minor: purchaseValue, purchase_currency: row.confirmed_purchased_at&&(!row.purchased_at||row.confirmed_purchased_at>row.purchased_at)?row.confirmed_currency||row.purchase_currency:row.purchase_currency||row.confirmed_currency, purchased_at:row.purchased_at||row.confirmed_purchased_at, purchase_reference:row.purchase_reference||'', lead_score: Number(row.lead_score || 0), intent: Number(row.lead_score || 0) >= 5 ? 'High Intent' : Number(row.lead_score || 0) >= 2 ? 'Engaged' : 'New', last_activity_at: row.activity_at || row.last_activity_at };
  });
}

export async function adminMarketingLeads(request, env, admin) {
  const db = env.OBI_DB;
  await ensureMarketingLeadSchema(db);
  const url = new URL(request.url);
  if (request.method === 'GET') {
    const rows = await leadRows(db);
    const weekStart = new Date(); weekStart.setUTCHours(0,0,0,0); weekStart.setUTCDate(weekStart.getUTCDate() - ((weekStart.getUTCDay() + 6) % 7));
    const summary = { total: rows.length, newThisWeek: rows.filter(x => Date.parse(x.captured_at) >= weekStart.getTime()).length, activeProspects: rows.filter(x => !x.purchased && !x.unsubscribed).length, customers: rows.filter(x => x.purchased).length, conversionRate: rows.length ? rows.filter(x => x.purchased).length / rows.length : 0, revenueByCurrency: {} };
    for (const item of rows) {
      if (!item.purchased) continue;
      const currency = String(item.purchase_currency || 'NGN').toUpperCase();
      summary.revenueByCurrency[currency] = (summary.revenueByCurrency[currency] || 0) + item.purchase_value_minor;
    }
    const sources = {};
    for (const item of rows) {
      const key = item.source_key;
      sources[key] ||= { source: labelSource(key), leads: 0, customers: 0, revenueByCurrency: {} };
      sources[key].leads++;
      if (item.purchased) { sources[key].customers++; const currency=String(item.purchase_currency||'NGN').toUpperCase(); sources[key].revenueByCurrency[currency]=(sources[key].revenueByCurrency[currency]||0)+item.purchase_value_minor; }
    }
    const q = cleanText(url.searchParams.get('q'), 120).toLowerCase();
    const source = cleanText(url.searchParams.get('source'), 50);
    const status = cleanText(url.searchParams.get('status'), 40);
    const campaign = cleanText(url.searchParams.get('campaign'), 40).toLowerCase();
    const purchase = url.searchParams.get('purchase');
    const intent = url.searchParams.get('intent');
    const tag = cleanTag(url.searchParams.get('tag'));
    const from = url.searchParams.get('from') || '', to = url.searchParams.get('to') || '';
    const taggedEmails = tag ? new Set((await db.prepare('SELECT email FROM marketing_lead_tags WHERE tag=?').bind(tag).all()).results.map(item=>item.email)) : null;
    const filtered = rows.filter(row => (!q || `${row.first_name} ${row.email} ${row.campaign} ${row.source}`.toLowerCase().includes(q)) && (!source || row.source_key === source) && (!status || row.status === status) && (!campaign || row.campaign.toLowerCase().includes(campaign)) && (intent !== 'high_intent' || row.lead_score >= 5) && (!taggedEmails || taggedEmails.has(row.email)) && (purchase !== 'yes' || row.purchased) && (purchase !== 'no' || !row.purchased) && (!from || row.captured_at.slice(0,10) >= from) && (!to || row.captured_at.slice(0,10) <= to));
    const segments = await db.prepare('SELECT id,name,filters_json,created_at FROM marketing_lead_segments ORDER BY name').all();
    if (url.searchParams.get('export') === 'csv') {
      const header = ['Name','Email','Source','Campaign','Lead Magnet','Status','Tags','Date Captured','Last Activity','Purchase Status','Purchase Value'];
      const lines = [header.map(csvCell).join(',')];
      for (const row of filtered) {
        const tags = await db.prepare('SELECT tag FROM marketing_lead_tags WHERE email=? ORDER BY tag').bind(row.email).all();
        const value = row.purchase_currency === 'USD' ? (row.purchase_value_minor / 100).toFixed(2) + ' USD' : '₦' + (row.purchase_value_minor / 100).toFixed(2) + ' NGN';
        lines.push([row.first_name,row.email,row.source,row.campaign,row.lead_magnet,row.status,(tags.results||[]).map(x=>x.tag).join('|'),row.captured_at,row.last_activity_at,row.purchased?'Purchased':'No purchase',row.purchased?value:''].map(csvCell).join(','));
      }
      return new Response(lines.join('\r\n'), { headers: { 'content-type':'text/csv; charset=utf-8', 'content-disposition':'attachment; filename="obi-ism-leads.csv"', 'cache-control':'no-store' } });
    }
    return json({ summary, sources: Object.values(sources), items: filtered.slice(0,500), totalFiltered: filtered.length, segments: segments.results || [], configured: Boolean(env.RESEND_API_KEY?.startsWith('re_') && (env.NEWSLETTER_FROM_EMAIL || env.ACCOUNT_FROM_EMAIL || env.GIFT_FROM_EMAIL)), integrations: { facebookLeadAds: Boolean(env.META_LEAD_VERIFY_TOKEN && env.META_APP_SECRET && env.META_LEAD_ACCESS_TOKEN), adSpend: false } });
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (!originAllowed(request, env) || !(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) return json({ error: 'Request not allowed.' }, 403);
  const raw = await request.text(); if (raw.length > 8192) return json({ error: 'Request too large.' }, 413);
  let body; try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid request.' }, 400); }
  const email = normalizeEmail(body.email);
  if (!validEmail(email)) return json({ error: 'Choose a valid lead.' }, 400);
  const now = new Date().toISOString();
  if (body.action === 'add') {
    const source = SOURCE_SET.has(body.source) ? body.source : 'other';
    try {
      await captureMarketingLead(env, { email, name: body.name, source, lead_magnet: body.lead_magnet || 'seven_questions_success', marketing: false, attribution: { source, campaign: body.campaign || '', landing_page: 'admin' } });
      return json({ ok:true },201);
    } catch { return json({ error:'Could not add this lead.' },400); }
  }
  const exists = await db.prepare('SELECT email,marketing_consent,status FROM marketing_leads WHERE email=? AND deleted_at IS NULL').bind(email).first();
  if (!exists) return json({ error: 'Lead not found.' }, 404);
  if (body.action === 'note') {
    const note = cleanText(body.note, 2000); if (!note) return json({ error: 'Enter a note.' }, 400);
    await db.prepare('INSERT INTO marketing_lead_notes(id,email,note,created_by,created_at) VALUES(?,?,?,?,?)').bind(`ln_${token(12)}`,email,note,admin?.admin_email || 'admin',now).run();
    return json({ ok:true });
  }
  if (body.action === 'status') {
    const next = ['new','nurturing','engaged','checkout_started','checkout_abandoned','purchased','unsubscribed'].includes(body.status) ? body.status : '';
    if (!next) return json({ error: 'Choose a valid status.' },400);
    if (next === 'purchased') return json({ error: 'Purchase status is set only after provider verification.' },403);
    if (next === 'unsubscribed') {
      await db.prepare('UPDATE marketing_leads SET marketing_consent=0,status=?,updated_at=? WHERE email=?').bind(next,now,email).run();
      await db.prepare("UPDATE guide_leads SET unsubscribed_at=COALESCE(unsubscribed_at,?) WHERE email=?").bind(now,email).run();
      const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='newsletter_consents'").first();
      if(table){ await db.prepare('UPDATE newsletter_consents SET withdrawn_at=COALESCE(withdrawn_at,?) WHERE email=?').bind(now,email).run(); await db.prepare('INSERT OR IGNORE INTO newsletter_unsubscribes(email,unsubscribed_at) VALUES(?,?)').bind(email,now).run(); }
    } else await db.prepare('UPDATE marketing_leads SET status=?,updated_at=? WHERE email=?').bind(next,now,email).run();
    return json({ ok:true });
  }
  if (body.action === 'tag') {
    const tag = cleanTag(body.tag); if (!tag) return json({ error: 'Enter a valid tag.' },400);
    if (body.remove === true) await db.prepare('DELETE FROM marketing_lead_tags WHERE email=? AND tag=?').bind(email,tag).run();
    else await db.prepare('INSERT OR IGNORE INTO marketing_lead_tags(email,tag,created_by,created_at) VALUES(?,?,?,?)').bind(email,tag,admin?.admin_email||'admin',now).run();
    return json({ ok:true });
  }
  if (body.action === 'segment') {
    const name = cleanText(body.name, 80); const filters = body.filters && typeof body.filters === 'object' ? body.filters : {};
    if (!name || !['source','status','purchase','campaign','intent','tag'].every(key => filters[key] == null || typeof filters[key] === 'string')) return json({ error:'Enter a valid segment name and filters.' },400);
    const id = `seg_${token(12)}`;
    try { await db.prepare('INSERT INTO marketing_lead_segments(id,name,filters_json,created_by,created_at) VALUES(?,?,?,?,?)').bind(id,name,JSON.stringify(filters),admin?.admin_email||'admin',now).run(); }
    catch { return json({ error:'A segment with that name already exists.' },409); }
    return json({ ok:true,id },201);
  }
  if (body.action === 'delete') {
    // Preserve only the minimum suppression record needed to honour prior opt-outs.
    const withdrawn = await db.prepare('SELECT unsubscribed_at FROM guide_leads WHERE email=?').bind(email).first();
    if (withdrawn?.unsubscribed_at || !Number(exists.marketing_consent)) {
      await db.prepare('DELETE FROM marketing_lead_activity WHERE email=?').bind(email).run();
      await db.prepare('DELETE FROM marketing_lead_notes WHERE email=?').bind(email).run();
      await db.prepare('DELETE FROM marketing_lead_tags WHERE email=?').bind(email).run();
      await db.prepare('DELETE FROM marketing_lead_visitors WHERE email=?').bind(email).run();
      await db.prepare('DELETE FROM marketing_leads WHERE email=?').bind(email).run();
      return json({ ok:true, deleted:true, suppressionRetained:Boolean(withdrawn?.unsubscribed_at) });
    }
    return json({ error:'Unsubscribe this contact first. Consent and suppression records must be retained to prevent future marketing sends.' },409);
  }
  return json({ error:'Invalid action.' },400);
}

export async function adminMarketingLeadDetail(request, env) {
  await ensureMarketingLeadSchema(env.OBI_DB);
  const url = new URL(request.url); const email = normalizeEmail(decodeURIComponent(url.pathname.split('/').pop() || ''));
  if (!validEmail(email)) return json({ error:'Lead not found.' },404);
  const lead = (await leadRows(env.OBI_DB)).find(item => item.email === email);
  if (!lead) return json({ error:'Lead not found.' },404);
  const activity = await env.OBI_DB.prepare('SELECT event,details_json,created_at FROM marketing_lead_activity WHERE email=? ORDER BY created_at DESC LIMIT 100').bind(email).all();
  const notes = await env.OBI_DB.prepare('SELECT note,created_by,created_at FROM marketing_lead_notes WHERE email=? ORDER BY created_at DESC LIMIT 100').bind(email).all();
  const tags = await env.OBI_DB.prepare('SELECT tag FROM marketing_lead_tags WHERE email=? ORDER BY tag').bind(email).all();
  const purchasesTable=await env.OBI_DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='purchases'").first();
  const purchases = purchasesTable ? await env.OBI_DB.prepare(`SELECT checkout_session_id AS reference,product_sku AS product,currency,amount_cents AS amount_minor,granted_at,status,expires_at,CASE WHEN checkout_session_id GLOB 'obi_*' THEN 'Paystack' ELSE 'Stripe' END AS provider FROM purchases WHERE lower(trim(purchaser_email))=? AND status='active' AND amount_cents>0 AND (checkout_session_id GLOB 'obi_*' OR checkout_session_id GLOB 'cs_live_*') AND checkout_session_id NOT GLOB 'obi_test*' AND checkout_session_id NOT GLOB 'obi_local*' AND COALESCE(payment_intent_id,'') NOT LIKE 'local-bulk-test:%' AND COALESCE(payment_intent_id,'') NOT LIKE 'bulk-order:%' AND COALESCE(payment_intent_id,'') NOT LIKE 'bulk-seat:%' ORDER BY granted_at DESC LIMIT 25`).bind(email).all() : {results:[]};
  const purchaseItems=[...(purchases.results||[])];
  const bulkTable=await env.OBI_DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='bulk_orders'").first();
  if(bulkTable){
    const bulk=await env.OBI_DB.prepare("SELECT id AS reference,'OBI-ISM Bulk Order' AS product,currency,total_minor AS amount_minor,paid_at AS granted_at,status,CASE provider WHEN 'stripe' THEN 'Stripe' ELSE 'Paystack' END AS provider FROM bulk_orders WHERE lower(trim(buyer_email))=? AND status='paid' AND paid_at IS NOT NULL AND total_minor>0 ORDER BY paid_at DESC LIMIT 25").bind(email).all();
    purchaseItems.push(...(bulk.results||[]));
  }
  const consent = await env.OBI_DB.prepare('SELECT consented_at,unsubscribed_at,source FROM guide_leads WHERE email=?').bind(email).first();
  let nurture=[];
  const deliveryTable=await env.OBI_DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='guide_deliveries'").first();
  if(deliveryTable) nurture=(await env.OBI_DB.prepare(`SELECT c.preset,c.subject,d.status,d.created_at,d.next_attempt_at,d.sent_at FROM guide_deliveries d JOIN guide_campaigns c ON c.id=d.campaign_id WHERE lower(d.email)=? ORDER BY d.created_at DESC LIMIT 20`).bind(email).all()).results||[];
  return json({ lead, activity:(activity.results||[]).map(item => ({ ...item, label:EVENT_LABELS[item.event] || item.event, details:JSON.parse(item.details_json || '{}') })), notes:notes.results||[], tags:tags.results||[], purchases:purchaseItems, nurture, consent:consent ? { marketing:!consent.unsubscribed_at, consentedAt:consent.consented_at, unsubscribedAt:consent.unsubscribed_at, source:consent.source } : { marketing:false } });
}

export async function facebookLeadWebhook(request, env) {
  const verifyToken = typeof env.META_LEAD_VERIFY_TOKEN === 'string' ? env.META_LEAD_VERIFY_TOKEN : '';
  if (request.method === 'GET') {
    const url = new URL(request.url);
    const mode = url.searchParams.get('hub.mode');
    const tokenValue = url.searchParams.get('hub.verify_token') || '';
    const challenge = url.searchParams.get('hub.challenge') || '';
    if (!verifyToken || mode !== 'subscribe' || tokenValue !== verifyToken || !/^\d{1,40}$/.test(challenge)) return new Response('Forbidden', { status:403 });
    return new Response(challenge, { status:200, headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'} });
  }
  if (request.method !== 'POST') return json({ error:'Method not allowed.' },405);
  const secret = typeof env.META_APP_SECRET === 'string' ? env.META_APP_SECRET : '';
  const accessToken = typeof env.META_LEAD_ACCESS_TOKEN === 'string' ? env.META_LEAD_ACCESS_TOKEN : '';
  if (!secret || !accessToken || !verifyToken) return json({ error:'Facebook Lead Ads integration is not configured.' },503);
  const raw = await request.text();
  if (raw.length > 128000) return json({ error:'Request too large.' },413);
  const signature = request.headers.get('x-hub-signature-256') || '';
  const match = signature.match(/^sha256=([a-f0-9]{64})$/i);
  if (!match) return json({ error:'Invalid webhook signature.' },401);
  const key = await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(raw)));
  const expected = Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
  let mismatch = expected.length ^ match[1].length;
  for(let i=0;i<expected.length;i++) mismatch |= expected.charCodeAt(i) ^ (match[1].toLowerCase().charCodeAt(i) || 0);
  if (mismatch) return json({ error:'Invalid webhook signature.' },401);
  let event; try { event=JSON.parse(raw); } catch { return json({ error:'Invalid webhook payload.' },400); }
  const changes=[];
  for (const entry of Array.isArray(event?.entry)?event.entry:[]) for (const change of Array.isArray(entry?.changes)?entry.changes:[]) {
    const value=change?.value;
    if(change?.field==='leadgen' && /^[0-9]{5,40}$/.test(String(value?.leadgen_id||''))) changes.push(value);
  }
  if (!changes.length) return json({ received:true, processed:0 });
  await ensureMarketingLeadSchema(env.OBI_DB);
  let processed=0;
  const version=/^v\d{1,2}\.\d{1,2}$/.test(env.META_LEAD_API_VERSION||'')?env.META_LEAD_API_VERSION:'v20.0';
  for (const change of changes) {
    const leadId=String(change.leadgen_id);
    const wasSeen=await env.OBI_DB.prepare('SELECT leadgen_id FROM facebook_lead_events WHERE leadgen_id=?').bind(leadId).first();
    if(wasSeen) continue;
    try {
      const graphUrl=new URL(`https://graph.facebook.com/${version}/${encodeURIComponent(leadId)}`);
      graphUrl.searchParams.set('fields','field_data,created_time,ad_id,adset_id,campaign_id,form_id');
      graphUrl.searchParams.set('access_token',accessToken);
      const response=await fetch(graphUrl,{signal:AbortSignal.timeout(10000)});
      if(!response.ok) throw new Error(`Facebook Graph API returned ${response.status}`);
      const record=await response.json();
      const fields=Object.fromEntries((Array.isArray(record.field_data)?record.field_data:[]).map(field=>[String(field.name||'').toLowerCase(),Array.isArray(field.values)?String(field.values[0]||''):'' ]));
      const email=normalizeEmail(fields.email||fields.email_address||'');
      if(!validEmail(email)) throw new Error('Facebook lead did not include a valid email');
      const name=cleanText(fields.first_name||fields.full_name||fields.name||'',80);
      const campaign=String(record.campaign_id||change.campaign_id||'');
      await captureMarketingLead(env,{email,name,source:'facebook_lead_ad',lead_magnet:'seven_questions_success',marketing:false,visitor_key:'',attribution:{first_touch:{source:'meta',medium:'paid_social',campaign,ad_set:String(record.adset_id||''),ad:String(record.ad_id||change.ad_id||''),landing_page:'sales'},latest:{source:'meta',medium:'paid_social',campaign,ad_set:String(record.adset_id||''),ad:String(record.ad_id||change.ad_id||''),landing_page:'sales'}}});
      await env.OBI_DB.prepare('INSERT OR IGNORE INTO facebook_lead_events(leadgen_id,received_at,email) VALUES(?,?,?)').bind(leadId,new Date().toISOString(),email).run();
      processed++;
    } catch(error) {
      console.error('Facebook Lead Ads delivery failed',{leadgen_id:leadId,error:String(error?.message||error).slice(0,180),timestamp:new Date().toISOString()});
      return json({error:'Lead delivery could not be completed. Facebook may retry the webhook.'},503);
    }
  }
  return json({received:true,processed});
}
