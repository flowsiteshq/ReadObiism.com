import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { ensureBulkOrders, ensureBulkSeats, seatsForOrder, assignBulkSeat, revokeBulkSeat, claimBulkSeat, claimBulkOrder, bulkOrderClaims, generateBulkShortCodes, verifyBulkOrderPayment } from '../api/src/bulk-orders.js';
import { hashDeviceToken } from '../api/src/security.js';

function database() {
  const raw = new DatabaseSync(':memory:');
  const db = {
    exec: async (sql) => raw.exec(sql),
    prepare(sql) {
      const api = {
        sql,
        args: [],
        bind(...args) { api.args = args; return api; },
        first: async () => raw.prepare(sql).get(...api.args) || null,
        all: async () => ({ results: raw.prepare(sql).all(...api.args) }),
        run: async () => ({ meta: { changes: Number(raw.prepare(sql).run(...api.args).changes) } }),
      };
      return api;
    },
    batch: async (statements) => {
      raw.exec('BEGIN');
      try {
        const result = statements.map((statement) => ({
          meta: { changes: Number(raw.prepare(statement.sql).run(...statement.args).changes) },
        }));
        raw.exec('COMMIT');
        return result;
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    },
    raw,
  };
  return db;
}

const orderId = 'bprod_' + 'a'.repeat(32);

async function seed(env) {
  await ensureBulkOrders(env);
  env.OBI_DB.raw.exec(`CREATE TABLE IF NOT EXISTS purchases (checkout_session_id TEXT PRIMARY KEY,payment_intent_id TEXT,purchaser_email TEXT,reader_name TEXT,amount_cents INTEGER NOT NULL,currency TEXT NOT NULL,product_sku TEXT NOT NULL,status TEXT NOT NULL,granted_at TEXT NOT NULL,expires_at TEXT,edition_no INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS reader_devices (checkout_session_id TEXT PRIMARY KEY,device_hash TEXT NOT NULL,claimed_at TEXT NOT NULL,metadata_json TEXT);`);
  const now = new Date().toISOString();
  env.OBI_DB.raw.prepare(`INSERT INTO bulk_orders
    (id,code_hash,code_last4,buyer_email,quantity,currency,unit_amount_minor,total_minor,provider,status,created_at,paid_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,'paid',?,?,?)`)
    .run(orderId, 'code-hash', 'XXXX', 'buyer@example.test', 3, 'NGN', 700000, 2100000, 'paystack', now, now, now);
}

test('per-seat links generate, assign, claim, revoke and reassign', async () => {
  const db = database();
  const env = { OBI_DB: db, BULK_CODE_ENCRYPTION_KEY: 'c7'.repeat(32), OBI_PUBLIC_APP_URL: 'https://readobiism.com' };
  await seed(env);
  const order = await db.prepare('SELECT * FROM bulk_orders WHERE id=?').bind(orderId).first();
  await ensureBulkSeats(env, order);
  assert.equal(db.raw.prepare('SELECT count(*) n FROM bulk_seats WHERE order_id=?').get(orderId).n, 3);

  const seats = await seatsForOrder(env, orderId);
  assert.equal(seats.seats.length, 3);
  assert.match(seats.seats[0].link, /^https:\/\/readobiism\.com\/bulk-redeem\?seat=seat_/);

  const assigned = await assignBulkSeat(env, orderId, 1, { label: 'Chile', email: 'chile@example.test' }, 'buyer@example.test');
  assert.equal(assigned.status, 200);
  assert.equal(assigned.body.seat.recipient_email, 'chile@example.test');

  const token = new URL(seats.seats[0].link).searchParams.get('seat');
  const wrong = await claimBulkSeat(env, { id: 'acct_wrong', email: 'wrong@example.test' }, token, 'device-hash');
  assert.equal(wrong.status, 403);

  const claimed = await claimBulkSeat(env, { id: 'acct_chile', email: 'chile@example.test' }, token, 'device-hash');
  assert.equal(claimed.status, 200);
  assert.match(claimed.body.session_id, /^obi_/);
  assert.equal(db.raw.prepare('SELECT status FROM purchases WHERE checkout_session_id=?').get(claimed.body.session_id).status, 'active');

  const retry = await claimBulkSeat(env, { id: 'acct_chile', email: 'chile@example.test' }, token, 'device-hash');
  assert.equal(retry.status, 200);
  assert.equal(retry.body.alreadyClaimed, true);

  const other = await claimBulkSeat(env, { id: 'acct_other', email: 'other@example.test' }, token, 'device-hash');
  assert.equal(other.status, 409);

  const revoked = await revokeBulkSeat(env, orderId, 1, 'buyer@example.test');
  assert.equal(revoked.status, 200);
  assert.equal(db.raw.prepare('SELECT status FROM purchases WHERE checkout_session_id=?').get(claimed.body.session_id).status, 'revoked');

  const blocked = await claimBulkSeat(env, { id: 'acct_other', email: 'other@example.test' }, token, 'device-hash');
  assert.equal(blocked.status, 409);

  const reassigned = await assignBulkSeat(env, orderId, 1, { label: 'New Reader', email: 'new@example.test' }, 'buyer@example.test');
  assert.equal(reassigned.status, 200);
  assert.equal(reassigned.body.seat.status, 'available');

  const reclaimed = await claimBulkSeat(env, { id: 'acct_new', email: 'new@example.test' }, token, 'device-hash-2');
  assert.equal(reclaimed.status, 200);
  assert.notEqual(reclaimed.body.session_id, claimed.body.session_id);
});
test('admin bulk details show generated codes and the account that claimed each code',async()=>{const {bulkOrderClaims}=await import('../api/src/bulk-orders.js');const db=database(),env={OBI_DB:db,BULK_CODE_ENCRYPTION_KEY:'c7'.repeat(32),OBI_PUBLIC_APP_URL:'https://readobiism.com'};await seed(env);db.raw.exec('CREATE TABLE obi_accounts(id TEXT PRIMARY KEY,email TEXT,phone TEXT)');db.raw.prepare('INSERT INTO obi_accounts VALUES(?,?,?)').run('acct_one','reader@example.test','');const order=await db.prepare('SELECT * FROM bulk_orders WHERE id=?').bind(orderId).first();await ensureBulkSeats(env,order);db.raw.prepare("UPDATE bulk_seats SET status='claimed',claimed_by_account=?,claimed_at=? WHERE order_id=? AND seat_no=1").run('acct_one','2026-12-11',orderId);const result=await bulkOrderClaims(env,orderId);assert.equal(result.status,200);assert.equal(result.body.codes.length,3);assert.match(result.body.codes[0].code,/^seat_[a-f0-9]{48}$/);assert.equal(result.body.codes[0].status,'claimed');assert.equal(result.body.codes[0].claimant_email,'reader@example.test');assert.equal(result.body.order.remaining,2);assert.equal('code_encrypted' in result.body.order,false)});

test('paid unclaimed order converts to unique short codes with claims and revocation', async () => {
  const db=database(), env={OBI_DB:db,BULK_CODE_ENCRYPTION_KEY:'c7'.repeat(32)};
  await seed(env);
  db.raw.exec('CREATE TABLE obi_accounts(id TEXT PRIMARY KEY,email TEXT,phone TEXT)');
  db.raw.prepare('INSERT INTO obi_accounts VALUES(?,?,?)').run('acct_one','reader@example.test','');
  const shared='OBI-BULK-'+'A'.repeat(48);
  db.raw.prepare('UPDATE bulk_orders SET quantity=10,code_hash=? WHERE id=?').run(await hashDeviceToken(shared),orderId);
  const generated=await generateBulkShortCodes(env,orderId,'admin@example.test');
  assert.equal(generated.status,200); assert.equal(generated.body.generated,10);
  const details=await bulkOrderClaims(env,orderId);
  assert.equal(details.body.codes.length,10);
  assert.equal(new Set(details.body.codes.map(row=>row.code)).size,10);
  assert.ok(details.body.codes.every(row=>/^\d{5}$/.test(row.code)));
  assert.equal((await generateBulkShortCodes(env,orderId)).status,409);
  assert.equal((await claimBulkOrder(env,{id:'acct_old',email:'old@example.test'},shared,'device')).status,409);
  const code=details.body.codes[0].code;
  const claim=await claimBulkSeat(env,{id:'acct_one',email:'reader@example.test'},code,'device');
  assert.equal(claim.status,200);
  assert.equal((await claimBulkSeat(env,{id:'acct_other',email:'other@example.test'},code,'device')).status,409);
  assert.equal((await bulkOrderClaims(env,orderId)).body.codes[0].claimant_email,'reader@example.test');
  assert.equal((await revokeBulkSeat(env,orderId,1,'admin@example.test')).status,200);
  assert.equal(db.raw.prepare('SELECT status FROM purchases WHERE checkout_session_id=?').get(claim.body.session_id).status,'revoked');
  assert.equal((await claimBulkSeat(env,{id:'acct_other',email:'other@example.test'},code,'device')).status,409);
  const verify=await verifyBulkOrderPayment(env,orderId);
  assert.equal(verify.body.managed_by_admin,true); assert.equal(verify.body.code,undefined);
});

test('shared orders with claims cannot be converted',async()=>{
  const db=database(),env={OBI_DB:db,BULK_CODE_ENCRYPTION_KEY:'c7'.repeat(32)}; await seed(env);
  db.raw.prepare('INSERT INTO bulk_order_claims VALUES (?,?,?,?)').run(orderId,'acct_one','old_ref','2026-12-11');
  assert.equal((await generateBulkShortCodes(env,orderId)).status,409);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM bulk_seats').get().n,0);
});

test('new short codes are emailed to the order receipt address', async () => {
  const db=database(),env={OBI_DB:db,BULK_CODE_ENCRYPTION_KEY:'c7'.repeat(32),RESEND_API_KEY:'re_test',ACCOUNT_FROM_EMAIL:'OBI-ISM <admin@example.test>'};
  await seed(env);
  db.raw.prepare('UPDATE bulk_orders SET quantity=10,receipt_email=? WHERE id=?').run('buyer@example.test',orderId);
  const originalFetch=globalThis.fetch; let email;
  globalThis.fetch=async (_url, options) => {email=JSON.parse(options.body);return new Response('{}',{status:200});};
  try {
    const result=await generateBulkShortCodes(env,orderId,'admin@example.test');
    assert.equal(result.body.generated,10); assert.equal(result.body.email_sent,true);
    assert.deepEqual(email.to,['buyer@example.test']);
    assert.equal(email.text.match(/^\d+\. \d{5}$/gm).length,10);
    assert.match(email.text,/bulk-redeem/);
    assert.equal((email.html.match(/Share on WhatsApp/g) || []).length,10);
    assert.equal((await verifyBulkOrderPayment(env,orderId)).body.codes_emailed,true);
  } finally {globalThis.fetch=originalFetch;}
});

test('explicitly queued conversion generates codes when the paid order is verified',async()=>{
  const db=database(),env={OBI_DB:db,BULK_CODE_ENCRYPTION_KEY:'c7'.repeat(32),RESEND_API_KEY:'re_test',ACCOUNT_FROM_EMAIL:'OBI-ISM <admin@example.test>'};await seed(env);
  db.raw.prepare('INSERT INTO bulk_order_events VALUES (?,?,?,?,?,?)').run('requested',orderId,'short_codes_conversion_requested','administrator',null,'2026-12-11');
  const originalFetch=globalThis.fetch;let sends=0;globalThis.fetch=async()=>{sends++;return new Response('{}',{status:200})};
  try{const first=await verifyBulkOrderPayment(env,orderId);assert.equal(first.status,200);assert.equal(first.body.managed_by_admin,true);assert.equal(first.body.codes_emailed,true);assert.equal(db.raw.prepare('SELECT count(*) AS n FROM bulk_seats').get().n,3);const again=await verifyBulkOrderPayment(env,orderId);assert.equal(again.status,200);assert.equal(sends,1)}finally{globalThis.fetch=originalFetch}
});
