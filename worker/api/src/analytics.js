import { recordMarketingActivity } from './marketing-leads.js';
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
const events=new Set(['page_view','scroll_50','preface_view','guide_signup','guide_delivered','lead_captured','lead_popup_shown','lead_popup_dismissed','lead_popup_cta','checkout_attempt','checkout_details_completed','checkout_opened','payment_initialized','payment_handoff','payment_initialization_failed','payment_success','purchase_recorded','edition_unlocked','reader_opened','payment_verification_failed','payment_timeout','checkout_review','checkout_sign_in','checkout_auth_completed','checkout_price_changed','checkout_duplicate','checkout_invalid_email','checkout_quote_failed','checkout_failed','checkout_cancelled','checkout_review_cancelled','checkout_gift_details','checkout_resume']);
const pages=new Set(['landing','sales','guide','journal','article','bulk','sign_in','reader']);
const currencies=new Set(['NGN','USD','none']);
const modes=new Set(['self','gift','bulk','none']);
const sources=new Set(['meta','google','youtube','tiktok','whatsapp','email','organic','direct','other','unknown']);
const initialized=new WeakSet();
let lastTrimDay="";
async function ensure(db){
 if(initialized.has(db))return;
 await db.prepare("CREATE TABLE IF NOT EXISTS analytics_counts (day TEXT NOT NULL,event TEXT NOT NULL,page TEXT NOT NULL,currency TEXT NOT NULL,mode TEXT NOT NULL,total INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(day,event,page,currency,mode))").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS analytics_visitors (day TEXT NOT NULL,visitor TEXT NOT NULL,PRIMARY KEY(day,visitor))").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS analytics_sources (day TEXT NOT NULL,event TEXT NOT NULL,source TEXT NOT NULL,total INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(day,event,source))").run();
 initialized.add(db);
}
const lagosDay=(date=new Date())=>new Date(date.getTime()+3600000).toISOString().slice(0,10);
export async function recordAnalytics(request,env){
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Origin not allowed'},403);
 if(!(request.headers.get('content-type')||'').toLowerCase().startsWith('application/json'))return json({error:'Invalid request'},400);
 if(Number(request.headers.get('content-length')||0)>1024)return json({error:'Request too large'},413);
 const raw=await request.text();if(raw.length>1024)return json({error:'Request too large'},413);
 let data;try{data=JSON.parse(raw)}catch{return json({error:'Invalid request'},400)}
  if(!data||!events.has(data.event)||!(pages.has(data.page)||(typeof data.page==='string'&&data.page.length<=130&&/^article:[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.page)))||!currencies.has(data.currency)||!modes.has(data.mode)||!/^[a-f0-9]{32}$/.test(data.visitor||''))return json({error:'Invalid event'},400);
 if(request.headers.get('sec-gpc')==='1'||request.headers.get('dnt')==='1'||request.cf?.botManagement?.verifiedBot||/bot|crawler|spider|headlesschrome/i.test(request.headers.get('user-agent')||''))return new Response(null,{status:204});
 const db=env.OBI_DB;await ensure(db);const day=lagosDay();
 await db.prepare('INSERT INTO analytics_counts(day,event,page,currency,mode,total) VALUES (?,?,?,?,?,1) ON CONFLICT(day,event,page,currency,mode) DO UPDATE SET total=total+1').bind(day,data.event,data.page,data.currency,data.mode).run();
  const source=sources.has(data.source)?data.source:'unknown';
   if(['page_view','scroll_50','preface_view','guide_signup','lead_captured','lead_popup_shown','lead_popup_dismissed','lead_popup_cta','checkout_attempt','checkout_details_completed','checkout_opened','payment_initialized','payment_handoff','payment_success','edition_unlocked','reader_opened'].includes(data.event))await db.prepare('INSERT INTO analytics_sources(day,event,source,total) VALUES (?,?,?,1) ON CONFLICT(day,event,source) DO UPDATE SET total=total+1').bind(day,data.event,source).run();
  if(data.visitor_key) {
   try { await recordMarketingActivity(env,{event:data.event,visitor_key:data.visitor_key,page:data.page,currency:data.currency,mode:data.mode,source,medium:data.medium,campaign:data.campaign,content:data.content,term:data.term,ad_set:data.ad_set,ad:data.ad,landing_page:data.landing_page}); } catch {}
  }
 if(data.event==='page_view')await db.prepare('INSERT OR IGNORE INTO analytics_visitors(day,visitor) VALUES (?,?)').bind(day,data.visitor).run();
 if(lastTrimDay!==day){try{const cutoff=lagosDay(new Date(Date.now()-90*86400000));await db.prepare('DELETE FROM analytics_counts WHERE day<=?').bind(cutoff).run();await db.prepare('DELETE FROM analytics_visitors WHERE day<=?').bind(cutoff).run();await db.prepare('DELETE FROM analytics_sources WHERE day<=?').bind(cutoff).run();lastTrimDay=day}catch{}}
 return new Response(null,{status:204,headers:{'cache-control':'no-store'}});
}
export async function analyticsSummary(env){
 const db=env.OBI_DB;await ensure(db);const today=lagosDay(),start=lagosDay(new Date(Date.now()-29*86400000)),nowIso=new Date().toISOString();
 const totals=await db.prepare("SELECT day,event,SUM(total) AS total FROM analytics_counts WHERE day>=? AND day<=? GROUP BY day,event ORDER BY day").bind(start,today).all();
 const visitors=await db.prepare('SELECT day,COUNT(*) AS total FROM analytics_visitors WHERE day>=? AND day<=? GROUP BY day ORDER BY day').bind(start,today).all();
 const breakdown=await db.prepare("SELECT page,event,SUM(total) AS total FROM analytics_counts WHERE day>=? AND day<=? GROUP BY page,event ORDER BY total DESC").bind(start,today).all();
 const gateways=await db.prepare("SELECT currency,mode,event,SUM(total) AS total FROM analytics_counts WHERE day>=? AND day<=? AND event IN ('checkout_attempt','checkout_opened') GROUP BY currency,mode,event ORDER BY total DESC").bind(start,today).all();
 const funnel=await db.prepare("SELECT event,currency,mode,SUM(total) AS total FROM analytics_counts WHERE day>=? AND day<=? AND event NOT IN ('page_view','checkout_attempt','checkout_opened') GROUP BY event,currency,mode ORDER BY total DESC").bind(start,today).all();
 const attribution=await db.prepare('SELECT source,event,SUM(total) AS total FROM analytics_sources WHERE day>=? AND day<=? GROUP BY source,event ORDER BY source').bind(start,today).all();
 // These are recorded payment-linked orders, not proof of gateway reconciliation.
 // A bulk order is one transaction and its quantity represents copies; zero-cost
 // grants, local tests, promo/manual references and bulk seat grants are excluded.
 let orders=null;
 try {
  const result=await db.prepare(`SELECT currency,status,SUM(orders) AS orders,SUM(copies) AS copies,SUM(amount_minor) AS amount_minor FROM (
   SELECT upper(currency) AS currency,CASE WHEN status='active' AND expires_at IS NOT NULL AND expires_at<=? THEN 'expired' ELSE status END AS status,1 AS orders,1 AS copies,amount_cents AS amount_minor
   FROM purchases WHERE date(granted_at,'+1 hour')>=? AND date(granted_at,'+1 hour')<=? AND amount_cents>0
    AND (checkout_session_id GLOB 'cs_live_*' OR checkout_session_id GLOB 'obi_*')
    AND checkout_session_id NOT GLOB 'obi_local*' AND checkout_session_id NOT GLOB 'obi_test*'
    AND COALESCE(payment_intent_id,'') NOT LIKE 'local-bulk-test:%' AND COALESCE(payment_intent_id,'') NOT LIKE 'bulk-order:%' AND COALESCE(payment_intent_id,'') NOT LIKE 'bulk-seat:%'
   UNION ALL
   SELECT upper(currency),status,1,quantity,total_minor FROM bulk_orders
   WHERE paid_at IS NOT NULL AND date(paid_at,'+1 hour')>=? AND date(paid_at,'+1 hour')<=? AND total_minor>0
  ) GROUP BY currency,status ORDER BY currency,status`).bind(nowIso,start,today,start,today).all();
  orders=result.results;
 } catch { /* Some older or fresh databases do not yet have both order tables. */ }
 let orderBreakdown=null;
 try {
  const purchasesTable=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='purchases'").first();
  const bulkTable=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='bulk_orders'").first();
  if(purchasesTable||bulkTable){
   const giftsTable=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='gift_orders'").first();
   const kindExpr=giftsTable?"CASE WHEN EXISTS (SELECT 1 FROM gift_orders g WHERE g.checkout_session_id=p.checkout_session_id) THEN 'gift' ELSE 'self' END":"'self'";
   const parts=[];const bindArgs=[];
   if(purchasesTable){
    parts.push(`SELECT ${kindExpr} AS kind,upper(p.currency) AS currency,1 AS orders,1 AS copies,p.amount_cents AS amount_minor
    FROM purchases p WHERE date(p.granted_at,'+1 hour')>=? AND date(p.granted_at,'+1 hour')<=? AND p.amount_cents>0 AND p.status='active'
     AND (p.expires_at IS NULL OR p.expires_at>?)
     AND (p.checkout_session_id GLOB 'cs_live_*' OR p.checkout_session_id GLOB 'obi_*')
     AND p.checkout_session_id NOT GLOB 'obi_local*' AND p.checkout_session_id NOT GLOB 'obi_test*'
     AND COALESCE(p.payment_intent_id,'') NOT LIKE 'local-bulk-test:%' AND COALESCE(p.payment_intent_id,'') NOT LIKE 'bulk-order:%' AND COALESCE(p.payment_intent_id,'') NOT LIKE 'bulk-seat:%'`);
    bindArgs.push(start,today,nowIso);
   }
   if(bulkTable){
    parts.push(`SELECT 'bulk' AS kind,upper(currency) AS currency,1 AS orders,quantity AS copies,total_minor AS amount_minor FROM bulk_orders
    WHERE paid_at IS NOT NULL AND status='paid' AND date(paid_at,'+1 hour')>=? AND date(paid_at,'+1 hour')<=? AND total_minor>0`);
    bindArgs.push(start,today);
   }
   const res=await db.prepare(`SELECT kind,currency,SUM(orders) AS orders,SUM(copies) AS copies,SUM(amount_minor) AS amount_minor FROM (${parts.join(' UNION ALL ')}) GROUP BY kind,currency ORDER BY kind,currency`).bind(...bindArgs).all();
   orderBreakdown=res.results;
  }
 } catch { /* Partial databases may not have all order tables. */ }
 let activations=null;
 try {
  const actTable=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='reader_activations'").first();
  if(actTable){
   const giftsTable=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='gift_orders'").first();
   const nonGift=giftsTable?" AND NOT EXISTS (SELECT 1 FROM gift_orders g WHERE g.checkout_session_id=p.checkout_session_id)":"";
   const row=await db.prepare(`SELECT COUNT(*) AS paid_single,SUM(CASE WHEN ra.checkout_session_id IS NOT NULL THEN 1 ELSE 0 END) AS activated_single
    FROM purchases p LEFT JOIN reader_activations ra ON ra.checkout_session_id=p.checkout_session_id
    WHERE date(p.granted_at,'+1 hour')>=? AND date(p.granted_at,'+1 hour')<=? AND p.amount_cents>0 AND p.status='active'
     AND (p.expires_at IS NULL OR p.expires_at>?)${nonGift}
     AND (p.checkout_session_id GLOB 'cs_live_*' OR p.checkout_session_id GLOB 'obi_*')
     AND p.checkout_session_id NOT GLOB 'obi_local*' AND p.checkout_session_id NOT GLOB 'obi_test*'
     AND COALESCE(p.payment_intent_id,'') NOT LIKE 'local-bulk-test:%' AND COALESCE(p.payment_intent_id,'') NOT LIKE 'bulk-order:%' AND COALESCE(p.payment_intent_id,'') NOT LIKE 'bulk-seat:%'`).bind(start,today,nowIso).first();
   activations={paidSingle:Number(row?.paid_single||0),activatedSingle:Number(row?.activated_single||0)};
  }
 } catch {}
 let orderAttribution=[];
 try {
  const attrTable=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='order_attribution'").first();
  if(attrTable){
   const res=await db.prepare("SELECT landing_page,source,campaign,COUNT(*) AS orders FROM order_attribution WHERE date(created_at,'+1 hour')>=? AND date(created_at,'+1 hour')<=? GROUP BY landing_page,source,campaign ORDER BY orders DESC").bind(start,today).all();
   orderAttribution=res.results||[];
  }
 } catch {}
 return json({today,start,days:totals.results,visitors:visitors.results,breakdown:breakdown.results,gateways:gateways.results,funnel:funnel.results,attribution:attribution.results,recordedOrders:orders,orderBreakdown,activations,orderAttribution,timezone:'Africa/Lagos',retentionDays:90});
}
