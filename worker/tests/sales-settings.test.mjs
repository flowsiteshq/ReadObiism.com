import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dashboard-worker.js';

function database() {
  const raw = new DatabaseSync(':memory:');
  return {
    raw,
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
  };
}

const request = (path, init = {}) => new Request(`https://readobiism.com${path}`, init);

test('popup delay has a public default and can only be changed in the authenticated admin session', async () => {
  const env = {
    OBI_DB: database(),
    OBI_ADMIN_EMAIL: 'admin@example.test',
    OBI_ADMIN_PASSWORD: 'a'.repeat(32),
  };

  const publicDefault = await worker.fetch(request('/api/sales-settings'), env);
  assert.equal(publicDefault.status, 200);
  assert.deepEqual(await publicDefault.json(), { popupDelaySeconds: 5 });

  const unauthenticated = await worker.fetch(request('/api/admin/sales-settings', {
    method: 'POST',
    headers: { origin: 'https://readobiism.com', 'content-type': 'application/json' },
    body: JSON.stringify({ popupDelaySeconds: 10 }),
  }), env);
  assert.equal(unauthenticated.status, 401);

  const login = await worker.fetch(request('/api/admin/login', {
    method: 'POST',
    headers: { origin: 'https://readobiism.com', 'content-type': 'application/json' },
    body: JSON.stringify({ email: env.OBI_ADMIN_EMAIL, password: env.OBI_ADMIN_PASSWORD }),
  }), env);
  assert.equal(login.status, 200);
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];

  const current = await worker.fetch(request('/api/admin/sales-settings', { headers: { cookie } }), env);
  assert.deepEqual((await current.json()).settings, { popupDelaySeconds: 5 });

  const invalid = await worker.fetch(request('/api/admin/sales-settings', {
    method: 'POST',
    headers: { origin: 'https://readobiism.com', 'content-type': 'application/json', cookie },
    body: JSON.stringify({ popupDelaySeconds: 121 }),
  }), env);
  assert.equal(invalid.status, 400);

  const wrongOrigin = await worker.fetch(request('/api/admin/sales-settings', {
    method: 'POST',
    headers: { origin: 'https://attacker.test', 'content-type': 'application/json', cookie },
    body: JSON.stringify({ popupDelaySeconds: 0 }),
  }), env);
  assert.equal(wrongOrigin.status, 403);

  const update = await worker.fetch(request('/api/admin/sales-settings', {
    method: 'POST',
    headers: { origin: 'https://readobiism.com', 'content-type': 'application/json', cookie },
    body: JSON.stringify({ popupDelaySeconds: 12 }),
  }), env);
  assert.equal(update.status, 200);
  assert.deepEqual((await update.json()).settings, { popupDelaySeconds: 12 });

  const publicUpdated = await worker.fetch(request('/api/sales-settings'), env);
  assert.deepEqual(await publicUpdated.json(), { popupDelaySeconds: 12 });
});
