import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dashboard-worker.js';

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

test('scheduled Paystack reconciliation grants a successful checkout when the webhook is missed', async () => {
  const db = database();
  const env = { OBI_DB: db, PAYSTACK_SECRET_KEY: 'sk_test_fixture' };
  const original = globalThis.fetch;
  let initialized;
  globalThis.fetch = async (url, options) => {
    if (String(url).endsWith('/transaction/initialize')) {
      initialized = JSON.parse(options.body);
      return Response.json({ status: true, data: { authorization_url: 'https://checkout.paystack.com/test' } });
    }
    assert.match(String(url), /\/transaction\/verify\//);
    return Response.json({
      status: true,
      data: {
        id: 123,
        status: 'success',
        reference: initialized.reference,
        currency: 'NGN',
        amount: initialized.amount,
        customer: { email: 'buyer@example.test' },
        // Exercise the server-owned metadata fallback.
        metadata: null,
      },
    });
  };
  try {
    const checkout = await worker.fetch(new Request('https://readobiism.com/api/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'buyer@example.test',
        device_token: 'b'.repeat(48),
        currency: 'NGN',
        quoted_total_minor: 719993,
      }),
    }), env);
    assert.equal(checkout.status, 200, await checkout.clone().text());
    assert.equal(db.raw.prepare('SELECT status FROM paystack_checkout_attempts').get().status, 'pending');

    let scheduled;
    await worker.scheduled({}, env, { waitUntil(promise) { scheduled = promise; } });
    await scheduled;

    assert.equal(db.raw.prepare('SELECT count(*) AS count FROM purchases').get().count, 1);
    assert.equal(db.raw.prepare('SELECT status FROM paystack_checkout_attempts').get().status, 'paid');
    const post = (route, body, token = '') => worker.fetch(new Request('http://localhost/api/' + route, {
      method: 'POST', headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) },
      body: JSON.stringify(body),
    }), env);
    const claim = { session_id: initialized.reference, device_token: 'b'.repeat(48) };
    assert.equal((await post('reader/claim', claim)).status, 401);
    const status = await post('paystack/status', { reference: initialized.reference, device_token: claim.device_token });
    assert.deepEqual(await status.json(), {
      status: 'paid',
      gift: false,
      activationMode: 'register',
      email: 'buyer@example.test',
    });
    const credentials = { password: '01234', activation_reference: initialized.reference, device_token: claim.device_token };
    assert.equal((await post('account/register', { ...credentials, password: '01234567' })).status, 400);
    assert.equal((await post('account/register', { ...credentials, password: 'abcdefgh' })).status, 400);
    assert.equal((await post('account/register', { ...credentials, device_token: 'c'.repeat(48) })).status, 403);
    assert.equal((await post('account/register', { ...credentials, email: 'other@example.test' })).status, 403);
    const account = await (await post('account/register', { ...credentials, email: 'buyer@example.test' })).json();
    assert.equal(account.account.email, 'buyer@example.test');
    assert.equal(account.access, true);
    assert.equal(account.verificationRequired, false);
    assert.equal((await post('reader/claim', claim, account.token)).status, 200);
    assert.equal((await post('account/register', { ...credentials, password: '22334' })).status, 409);
    const login = await (await post('account/login', { email: 'buyer@example.test', password: credentials.password })).json();
    assert.equal(login.sessionId, initialized.reference);
    assert.equal((await post('reader/claim', claim, login.token)).status, 200);
  } finally {
    globalThis.fetch = original;
  }
});

test('Paystack checkout restricts channels to the buyer selected payment method', async () => {
  const db = database();
  const env = { OBI_DB: db, PAYSTACK_SECRET_KEY: 'sk_test_fixture' };
  const original = globalThis.fetch;
  const initialized = [];
  globalThis.fetch = async (url, options) => {
    if (String(url).endsWith('/transaction/initialize')) {
      initialized.push(JSON.parse(options.body));
      return Response.json({
        status: true,
        data: { authorization_url: 'https://checkout.paystack.com/test', access_code: 'acc_test_12345' },
      });
    }
    throw new Error(`Unexpected fetch ${url}`);
  };
  try {
    for (const [requested, expected] of [
      ['bank_transfer', 'bank_transfer'],
      ['card', 'card'],
      ['bank', 'bank_transfer'],
      [undefined, undefined],
    ]) {
      const response = await worker.fetch(new Request('https://readobiism.com/api/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'buyer@example.test',
          device_token: 'b'.repeat(48),
          currency: 'NGN',
          quoted_total_minor: 719993,
          ...(requested ? { payment_method: requested } : {}),
        }),
      }), env);
      assert.equal(response.status, 200, await response.clone().text());
      const body = initialized.at(-1);
      if (expected) {
        assert.deepEqual(body.channels, [expected]);
        assert.equal(body.metadata.payment_method, expected);
        const attempt = db.raw.prepare('SELECT metadata_json FROM paystack_checkout_attempts ORDER BY rowid DESC LIMIT 1').get();
        assert.equal(JSON.parse(attempt.metadata_json).payment_method, expected);
      } else {
        assert.equal('channels' in body, false);
        assert.equal('payment_method' in body.metadata, false);
      }
    }
  } finally {
    globalThis.fetch = original;
  }
});
