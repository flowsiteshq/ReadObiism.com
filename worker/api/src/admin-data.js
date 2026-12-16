import { analyticsSummary } from './analytics.js';
// Read-only administrative views. Never return password, session or device hashes.
import { bulkOrderClaims, ensureBulkOrders } from './bulk-orders.js';
import { ensureDeviceSchema } from './device-schema.js';
import { ensureAccountDeviceSchema } from './account-devices.js';
import { ensureFeedbackSchema } from './feedback-schema.js';
import { ensureEditions, editionList, liveEdition } from './edition-store.js';
import { getAccessDays } from './pricing-store.js';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const rows = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;

export async function adminData(request, env) {
  const url = new URL(request.url), db = env.OBI_DB;
  if (url.pathname === '/api/admin/analytics' && request.method === 'GET') return analyticsSummary(env);
  if (url.pathname === '/api/admin/editions') {
    await ensureEditions(env);
    const editions = await editionList(env);
    const live = await liveEdition(env);
    const days = await getAccessDays(env);
    const now = new Date().toISOString();
    const soon = new Date(Date.now() + 30 * 86400000).toISOString();
    const stats = await db.prepare(
      `SELECT
        SUM(CASE WHEN status='active' AND (expires_at IS NULL OR expires_at>?) THEN 1 ELSE 0 END) AS active,
        SUM(CASE WHEN status='active' AND expires_at IS NOT NULL AND expires_at>? AND expires_at<=? THEN 1 ELSE 0 END) AS expiring,
        SUM(CASE WHEN expires_at IS NOT NULL AND expires_at<=? THEN 1 ELSE 0 END) AS expired,
        COUNT(*) AS total
       FROM purchases`,
    ).bind(now, now, soon, now).first();
    return json({ editions, live, accessDays: days, subscriptions: stats });
  }
  if (url.pathname === '/api/admin/payment-status') {
    return json({
      paystack: { secretConfigured: typeof env.PAYSTACK_SECRET_KEY === 'string' && env.PAYSTACK_SECRET_KEY.startsWith('sk_') },
      stripe: { secretConfigured: typeof env.OBI_STRIPE_SECRET_KEY === 'string' && env.OBI_STRIPE_SECRET_KEY.startsWith('sk_'), webhookConfigured: typeof env.OBI_STRIPE_WEBHOOK_SECRET === 'string' && env.OBI_STRIPE_WEBHOOK_SECRET.startsWith('whsec_') },
    });
  }
  if (url.pathname === '/api/admin/overview') {
    await ensureAccountDeviceSchema(db);
    await ensureBulkOrders(env);
    const totals = await db.prepare(`SELECT
      (SELECT COUNT(*) FROM obi_accounts) AS readers,
      (SELECT COUNT(*) FROM purchases WHERE (amount_cents>0 OR checkout_session_id LIKE 'cs_promo_%' OR checkout_session_id LIKE 'cs_manual_%') AND COALESCE(payment_intent_id,'') NOT LIKE 'local-bulk-test:%' AND COALESCE(payment_intent_id,'') NOT LIKE 'bulk-order:%' AND COALESCE(payment_intent_id,'') NOT LIKE 'bulk-seat:%') + (SELECT COALESCE(SUM(quantity),0) FROM bulk_orders WHERE paid_at IS NOT NULL AND total_minor>0) AS purchases,
      (SELECT COUNT(*) FROM purchases WHERE status='active' AND (expires_at IS NULL OR expires_at > ?)) AS active_editions,
      (SELECT COUNT(*) FROM account_devices WHERE status='active') AS devices,
      (SELECT COUNT(*) FROM gift_orders) AS gifts,
      (SELECT COUNT(*) FROM book_sections) AS sections,
      (SELECT COUNT(*) FROM device_transfer_audit) AS transfers`).bind(new Date().toISOString()).first();
    const [registrations, purchases, statuses] = await Promise.all([
      rows(db, "SELECT substr(created_at,1,10) AS day, COUNT(*) AS total FROM obi_accounts WHERE date(created_at)>=date('now','-29 days') GROUP BY day ORDER BY day"),
      rows(db, "SELECT substr(granted_at,1,10) AS day, COUNT(*) AS total FROM purchases WHERE date(granted_at)>=date('now','-29 days') GROUP BY day ORDER BY day"),
      rows(db, "SELECT status, COUNT(*) AS total FROM purchases GROUP BY status ORDER BY total DESC"),
    ]);
    return json({ totals, registrations, purchases, statuses });
  }
  if (['/api/admin/bulk-orders', '/api/admin/purchases'].includes(url.pathname)) {
    await ensureBulkOrders(env);
  }
  if (url.pathname === '/api/admin/bulk-order') {
    if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
    const result = await bulkOrderClaims(env, url.searchParams.get('order_id') || '');
    return json(result.body, result.status);
  }
  if (url.pathname === '/api/admin/transfers') {
    await ensureDeviceSchema(env);
  }
  if (url.pathname === '/api/admin/devices') {
    await ensureDeviceSchema(env);
    await ensureAccountDeviceSchema(db);
  }
  if (url.pathname === '/api/admin/feedback') {
    await ensureFeedbackSchema(env);
  }
  const page = Math.max(1, Math.min(10000, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1));
  const requestedSize = Number(url.searchParams.get('pageSize') || 50);
  const size = [10, 25, 50, 100].includes(requestedSize) ? requestedSize : 50;
  const offset = (page - 1) * size;
  const search = (url.searchParams.get('q') || '').trim().slice(0, 100);
  const pattern = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  let query, count;
  if (url.pathname === '/api/admin/readers') {
    query = `SELECT a.id,a.email,a.phone,a.auth_provider,
       CASE WHEN a.email LIKE '%@phone.obiism.local' THEN 0 ELSE 1 END AS recovery_email,
       a.created_at,a.last_signed_in,
       (SELECT COUNT(*) FROM purchases p LEFT JOIN gift_orders g ON g.checkout_session_id=p.checkout_session_id
        WHERE p.status='active' AND (p.expires_at IS NULL OR p.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')) AND ((g.checkout_session_id IS NULL AND lower(p.purchaser_email)=lower(a.email))
        OR (g.status='redeemed' AND lower(g.recipient_email)=lower(a.email)))) AS active_editions,
       (SELECT MIN(p.expires_at) FROM purchases p LEFT JOIN gift_orders g ON g.checkout_session_id=p.checkout_session_id
        WHERE p.status='active' AND p.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now') AND ((g.checkout_session_id IS NULL AND lower(p.purchaser_email)=lower(a.email))
        OR (g.status='redeemed' AND lower(g.recipient_email)=lower(a.email)))) AS next_expiry
      FROM obi_accounts a WHERE a.email LIKE ? ESCAPE '\\' OR a.id LIKE ? ESCAPE '\\' ORDER BY a.created_at DESC,a.id DESC LIMIT ? OFFSET ?`;
    count = "SELECT COUNT(*) AS total FROM obi_accounts WHERE email LIKE ? ESCAPE '\\' OR id LIKE ? ESCAPE '\\'";
  } else if (url.pathname === '/api/admin/purchases') {
    const combined = `SELECT p.checkout_session_id,p.purchaser_email,p.amount_cents,p.currency,p.status,p.granted_at,p.expires_at,
      CASE WHEN p.payment_intent_id LIKE 'local-bulk-test:%' THEN 'Local bulk test' WHEN g.checkout_session_id IS NOT NULL THEN 'Gift' ELSE 'Checkout record' END AS source
      FROM purchases p LEFT JOIN gift_orders g ON g.checkout_session_id=p.checkout_session_id
      WHERE COALESCE(p.payment_intent_id,'') NOT LIKE 'bulk-order:%' AND COALESCE(p.payment_intent_id,'') NOT LIKE 'bulk-seat:%'
      UNION ALL SELECT id,COALESCE(NULLIF(receipt_email,''),buyer_email),total_minor,currency,status,paid_at,NULL,'Bulk order · ' || quantity || ' editions' FROM bulk_orders WHERE paid_at IS NOT NULL`;
    query = `SELECT * FROM (${combined}) WHERE purchaser_email LIKE ? ESCAPE '\\' OR checkout_session_id LIKE ? ESCAPE '\\' ORDER BY granted_at DESC,checkout_session_id DESC LIMIT ? OFFSET ?`;
    count = `SELECT COUNT(*) AS total FROM (${combined}) WHERE purchaser_email LIKE ? ESCAPE '\\' OR checkout_session_id LIKE ? ESCAPE '\\'`;
  } else if (url.pathname === '/api/admin/devices') {
    query = `SELECT d.id AS device_id,d.account_id,d.first_seen_at AS claimed_at,d.last_active_at,d.platform,d.operating_system,d.browser,d.pwa,d.nickname,
      json_object('platform',d.platform,'operatingSystem',d.operating_system,'browser',d.browser,'pwa',d.pwa,'nickname',d.nickname) AS metadata,
      a.email AS purchaser_email,CASE WHEN d.status='revoked' THEN 'Revoked' ELSE 'Active' END AS binding_status,
      (SELECT COUNT(*) FROM account_devices x WHERE x.account_id=d.account_id AND x.status='active') AS device_count
      FROM account_devices d LEFT JOIN obi_accounts a ON a.id=d.account_id
      WHERE d.id LIKE ? ESCAPE '\\' OR a.email LIKE ? ESCAPE '\\' OR d.platform LIKE ? ESCAPE '\\' OR d.browser LIKE ? ESCAPE '\\'
      ORDER BY d.last_active_at DESC,d.id DESC LIMIT ? OFFSET ?`;
    count = "SELECT COUNT(*) AS total FROM account_devices d LEFT JOIN obi_accounts a ON a.id=d.account_id WHERE d.id LIKE ? ESCAPE '\\' OR a.email LIKE ? ESCAPE '\\' OR d.platform LIKE ? ESCAPE '\\' OR d.browser LIKE ? ESCAPE '\\'";
  } else if (url.pathname === '/api/admin/gifts') {
    query = "SELECT buyer_email,recipient_email,checkout_session_id,status,created_at,redeemed_at,substr(code,-4) AS code_last4 FROM gift_orders WHERE buyer_email LIKE ? ESCAPE '\\' OR recipient_email LIKE ? ESCAPE '\\' OR checkout_session_id LIKE ? ESCAPE '\\' ORDER BY created_at DESC,checkout_session_id DESC LIMIT ? OFFSET ?";
    count = "SELECT COUNT(*) AS total FROM gift_orders WHERE buyer_email LIKE ? ESCAPE '\\' OR recipient_email LIKE ? ESCAPE '\\' OR checkout_session_id LIKE ? ESCAPE '\\'";
  } else if (url.pathname === '/api/admin/content') {
    query = "SELECT section_id,label,title,kind,position FROM book_sections WHERE title LIKE ? ESCAPE '\\' OR section_id LIKE ? ESCAPE '\\' ORDER BY position,section_id LIMIT ? OFFSET ?";
    count = "SELECT COUNT(*) AS total FROM book_sections WHERE title LIKE ? ESCAPE '\\' OR section_id LIKE ? ESCAPE '\\'";
  } else if (url.pathname === '/api/admin/transfers') {
    query = "SELECT t.checkout_session_id,t.created_at,t.metadata_json AS metadata,a.email FROM device_transfer_audit t LEFT JOIN obi_accounts a ON a.id=t.account_id WHERE t.checkout_session_id LIKE ? ESCAPE '\\' OR a.email LIKE ? ESCAPE '\\' ORDER BY t.created_at DESC,t.id DESC LIMIT ? OFFSET ?";
    count = "SELECT COUNT(*) AS total FROM device_transfer_audit t LEFT JOIN obi_accounts a ON a.id=t.account_id WHERE t.checkout_session_id LIKE ? ESCAPE '\\' OR a.email LIKE ? ESCAPE '\\'";
  } else if (url.pathname === '/api/admin/bulk-orders') {
    query = "SELECT id,COALESCE(NULLIF(receipt_email,''),buyer_email) AS buyer_email,quantity,currency,total_minor,provider,CASE WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN claims_open=0 THEN 'paused' ELSE status END AS status,discount_percentage,created_at,paid_at,(SELECT COUNT(*) FROM bulk_order_claims WHERE order_id=bulk_orders.id) AS claim_count,(SELECT COUNT(*) FROM bulk_seats WHERE order_id=bulk_orders.id) AS seat_count,(SELECT COUNT(*) FROM bulk_seats WHERE order_id=bulk_orders.id AND status='claimed') AS claimed_seats FROM bulk_orders WHERE buyer_email LIKE ? ESCAPE '\\' OR receipt_email LIKE ? ESCAPE '\\' OR id LIKE ? ESCAPE '\\' ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?";
    count = "SELECT COUNT(*) AS total FROM bulk_orders WHERE buyer_email LIKE ? ESCAPE '\\' OR receipt_email LIKE ? ESCAPE '\\' OR id LIKE ? ESCAPE '\\'";
  } else if (url.pathname === '/api/admin/feedback') {
    query = "SELECT id,purchaser_email,checkout_session_id,rating,comment,created_at,updated_at FROM book_feedback WHERE purchaser_email LIKE ? ESCAPE '\\' OR comment LIKE ? ESCAPE '\\' OR checkout_session_id LIKE ? ESCAPE '\\' ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?";
    count = "SELECT COUNT(*) AS total FROM book_feedback WHERE purchaser_email LIKE ? ESCAPE '\\' OR comment LIKE ? ESCAPE '\\' OR checkout_session_id LIKE ? ESCAPE '\\'";
  } else return json({ error: 'Not found' }, 404);
  const filters = ['/api/admin/gifts', '/api/admin/feedback', '/api/admin/bulk-orders'].includes(url.pathname) ? [pattern, pattern, pattern] : url.pathname === '/api/admin/devices' ? [pattern, pattern, pattern, pattern] : [pattern, pattern];
  const [items, total] = await Promise.all([rows(db, query, ...filters, size, offset), db.prepare(count).bind(...filters).first()]);
  return json({ items, total: total.total, page, pageSize: size });
}
