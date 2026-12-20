import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import worker from '../dashboard-worker.js';

function database() {
  const raw = new DatabaseSync(':memory:');
  return { raw, exec: async sql => raw.exec(sql), prepare(sql) { const q = { args: [], bind(...args) { q.args = args; return q; }, first: async () => raw.prepare(sql).get(...q.args) || null, all: async () => ({ results: raw.prepare(sql).all(...q.args) }), run: async () => ({ meta: { changes: Number(raw.prepare(sql).run(...q.args).changes) } }) }; return q; } };
}
const request = (path, init = {}) => new Request('https://readobiism.com' + path, init);
const post = (path, body, origin = 'https://readobiism.com') => request(path, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('guide email is separate from optional marketing consent, with admin access and unsubscribe', async t => {
  const db = database();
  db.raw.exec('CREATE TABLE request_limits(bucket TEXT PRIMARY KEY,window_start INTEGER NOT NULL,count INTEGER NOT NULL)');
  const env = { OBI_DB: db, OBI_ADMIN_EMAIL: 'admin@example.test', OBI_ADMIN_PASSWORD: 'a'.repeat(32), RESEND_API_KEY: 're_test', ACCOUNT_FROM_EMAIL: 'hello@example.test' };
  const outgoing = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => { outgoing.push(JSON.parse(options.body)); return new Response('{}', { status: 200 }); });
  let response = await worker.fetch(post('/api/guide/request', { email: 'reader@example.test', name: 'Reader', marketing: false }), env);
  assert.equal(response.status, 200); assert.equal((await response.json()).emailed, true);
  assert.equal(outgoing.length, 1); assert.ok(outgoing[0].html.includes('guide.html'));
  const captured = db.raw.prepare('SELECT email,marketing_consent,status FROM marketing_leads').get();
  assert.equal(captured.email, 'reader@example.test'); assert.equal(captured.marketing_consent, 0, 'A guide request is recorded without opting into marketing');
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS total FROM guide_leads').get().total, 0, 'Unconsented contacts are not enrolled in email nurture');
  response = await worker.fetch(post('/api/guide/request', { email: 'reader@example.test', name: '<Reader>', marketing: true }), env);
  assert.equal(response.status, 200); assert.equal(outgoing.length, 2);
  assert.ok(!outgoing[1].html.includes('<Reader>'), 'The email escapes the visitor name');
  const token = outgoing[1].text.match(/token=([a-f0-9]{64})/)[1];
  const row = db.raw.prepare('SELECT * FROM guide_leads').get();
  assert.equal(row.email, 'reader@example.test'); assert.notEqual(row.unsubscribe_hash, token); assert.equal(row.unsubscribed_at, null);
  assert.equal((await worker.fetch(request('/api/admin/guide-leads'), env)).status, 401);
  const login = await worker.fetch(post('/api/admin/login', { email: env.OBI_ADMIN_EMAIL, password: env.OBI_ADMIN_PASSWORD }), env);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const admin = await worker.fetch(request('/api/admin/guide-leads', { headers: { cookie } }), env);
  const listed = await admin.json(); assert.equal(listed.items.length, 1); assert.equal(listed.items[0].email, 'reader@example.test'); assert.equal(JSON.stringify(listed).includes(row.unsubscribe_hash), false);
  assert.equal((await worker.fetch(post('/api/guide/unsubscribe', { token }, 'https://attacker.example'), env)).status, 403);
  assert.equal((await worker.fetch(post('/api/guide/unsubscribe', { token }), env)).status, 200);
  assert.ok(db.raw.prepare('SELECT unsubscribed_at FROM guide_leads').get().unsubscribed_at);
  assert.equal((await worker.fetch(post('/api/guide/request', { email: 'bad', marketing: true }), env)).status, 400);
  assert.equal((await worker.fetch(post('/api/guide/request', { email: 'new@example.test', marketing: true }, 'https://attacker.example'), env)).status, 403);
  env.OBI_DEV_ORIGINS = 'http://127.0.0.1:5500';
  const localRequest = new Request('http://127.0.0.1:5514/api/guide/request', { method: 'POST', headers: { origin: 'http://127.0.0.1:5500', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'local@example.test', marketing: false }) });
  const localResponse = await worker.fetch(localRequest, env);
  assert.equal(localResponse.status, 200); assert.equal(localResponse.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5500');
});

test('sales checkout is the existing checkout and authentication return is restricted', async () => {
  const home = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
  const sales = await readFile(new URL('../../sales.html', import.meta.url), 'utf8');
  const checkout = await readFile(new URL('../../checkout.html', import.meta.url), 'utf8');
  for (const id of ['preface', 'edition']) {
    const section = (id === 'edition' ? checkout : home).match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`))[0];
    assert.ok(sales.includes(section), `${id} must match the existing homepage`);
  }
  for (const id of ['mode-self','mode-gift','currency-ngn','currency-usd','buy-edition']) assert.ok(sales.includes(`id="${id}"`));
  assert.ok(sales.indexOf('id="edition"') < sales.indexOf('id="guide-signup"'), 'Checkout should come before the optional guide');
  assert.ok(sales.includes('SUCCESS WILL TEST YOU'), 'Sales page should lead with Success will test you');
  assert.ok(sales.includes('PART IV'), 'Sales page should outline the four parts of the book');
  assert.ok(sales.includes('id="sales-sticky-bar"'), 'Sales page should include sticky mobile CTA bar');
  assert.ok(sales.includes('id="sales-hero-price"') && sales.includes('id="sales-final-price"'));
  assert.equal((sales.match(/<details><summary>/g) || []).length, 3, 'FAQ should disclose device and purchase details on demand');
  assert.match(sales, /What can Peter Obi's life teach you about(?:\s|<[^>]+>)*success\?/);
  assert.match(sales, /A LIFE OBSERVED\. PRINCIPLES EXAMINED\. LESSONS TO APPLY\./);
  assert.ok(!sales.includes('checkout-account-hint'), 'Guest checkout should not claim an account is required');
  assert.ok(sales.includes('id="signed-in-note" hidden'), 'Anonymous visitors must not see an account note');
  const source = await readFile(new URL('../../assets/js/custom/obi-api-checkout-20261119.js', import.meta.url), 'utf8');
  function destination(path) {
    const context = { window: {}, location: { protocol: 'https:', hostname: 'readobiism.com' }, sessionStorage: { getItem: () => path }, localStorage: { getItem: () => null } };
    vm.runInNewContext(source, context); return context.window.OBI_API.checkoutDestination();
  }
  assert.equal(destination('/sales.html'), '/sales.html?checkout=continue#edition');
  assert.equal(destination('//evil.example'), '/checkout.html?checkout=continue#edition');
  assert.equal(destination('/sales.html?redirect=evil'), '/checkout.html?checkout=continue#edition');
});
