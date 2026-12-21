import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dashboard-worker.js';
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


test('guest checkout can initialize Paystack and Stripe without pre-payment account creation', async () => {
  const { setFeatureFlag } = await import('../api/src/feature-flags.js');
  const db=database(), env={ OBI_DB:db, PAYSTACK_SECRET_KEY:'sk_test_fixture', OBI_STRIPE_SECRET_KEY:'sk_test_fixture' };
  await setFeatureFlag(env, 'paystack_processing_charge', false, 'admin@example.test');
  const previous = globalThis.fetch, calls=[];
  globalThis.fetch = async (url, init) => {
    calls.push({ url:String(url), body:init?.body });
    return String(url).includes('stripe.com')
      ? Response.json({ id:'cs_test_abcdefghijklmnop', url:'https://checkout.stripe.com/test' })
      : Response.json({ status:true, data:{ authorization_url:'https://checkout.paystack.com/test' } });
  };
  try {
    for (const currency of ['NGN','USD']) {
      const res=await worker.fetch(new Request('https://readobiism.com/api/checkout',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'buyer@example.test',phone:'08012345678',device_token:'b'.repeat(48),currency})}),env);
      assert.equal(res.status,200,await res.clone().text());
      const checkout=await res.json();
      assert.equal(checkout.currency,currency);
    }
    assert.equal(calls.length,2);
    assert.match(calls[0].url,/api\.paystack\.co\/transaction\/initialize/);
    assert.match(calls[1].url,/api\.stripe\.com\/v1\/checkout\/sessions/);
    assert.equal(db.raw.prepare('SELECT phone FROM marketing_leads WHERE email=?').get('buyer@example.test').phone, '+2348012345678');
    assert.equal(db.raw.prepare("SELECT COUNT(*) AS count FROM marketing_lead_activity WHERE email=? AND event='checkout_attempt'").get('buyer@example.test').count, 2);
  } finally {
    globalThis.fetch=previous;
  }
});
