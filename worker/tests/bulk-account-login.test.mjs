import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dashboard-worker.js';
import { claimBulkSeat, ensureBulkOrders, seatsForOrder } from '../api/src/bulk-orders.js';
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

const origin = 'https://readobiism.com';
const post = (path, body, extraHeaders = {}) => new Request(origin + path, {
  method: 'POST',
  headers: { origin, 'content-type': 'application/json', ...extraHeaders },
  body: JSON.stringify(body),
});

test('bulk seat claimant can sign back in with email and 5-digit password', async () => {
  const db = database();
  const env = {
    OBI_DB: db,
    BULK_CODE_ENCRYPTION_KEY: 'c7'.repeat(32),
    OBI_PUBLIC_APP_URL: origin,
  };
  const email = 'bulk-reader@example.test';
  const password = '13579';
  const registration = await worker.fetch(post('/api/account/register', { email, password }), env);
  assert.equal(registration.status, 200, await registration.clone().text());
  await ensureBulkOrders(env);
  const orderId = 'bprod_' + 'a'.repeat(32);
  const now = new Date().toISOString();
  db.raw.prepare(`INSERT INTO bulk_orders
    (id,code_hash,code_last4,buyer_email,quantity,currency,unit_amount_minor,total_minor,provider,status,created_at,paid_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,'paid',?,?,?)`)
    .run(orderId, 'code-hash', 'XXXX', 'buyer@example.test', 1, 'NGN', 699500, 699500, 'paystack', now, now, now);
  const seats = await seatsForOrder(env, orderId);
  const token = new URL(seats.seats[0].link).searchParams.get('seat');
  assert.match(token, /^seat_/);
  const account = await db.prepare('SELECT id,email FROM obi_accounts WHERE email=?').bind(email).first();
  const claim = await claimBulkSeat(env, account, token, await hashDeviceToken('k'.repeat(48)));
  assert.equal(claim.status, 200, JSON.stringify(claim.body));
  const login = await worker.fetch(post('/api/account/login', { email, password }), env);
  assert.equal(login.status, 200, await login.clone().text());
  const body = await login.json();
  assert.equal(body.access, true);
  assert.equal(body.sessionId, claim.body.session_id);
});
