import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { requestGuide, unsubscribeGuide, processGuideQueue } from '../api/src/guide-leads.js';

function setup() {
  const raw = new DatabaseSync(':memory:');
  const db = { raw, prepare(sql) { const q = { args: [], bind(...args) { q.args = args; return q; }, first: async () => raw.prepare(sql).get(...q.args) || null, all: async () => ({ results: raw.prepare(sql).all(...q.args) }), run: async () => ({ meta: { changes: Number(raw.prepare(sql).run(...q.args).changes) } }) }; return q; } };
  return { db, env: { OBI_DB: db, RESEND_API_KEY: 're_fixture', ACCOUNT_FROM_EMAIL: 'OBI-ISM <newsletter@example.test>' } };
}
const post = (path, body) => new Request('https://readobiism.com' + path, { method: 'POST', headers: { origin: 'https://readobiism.com', 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('opted-in guide requests schedule one day-2 and day-5 follow-up; one-click unsubscribe works', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-13T10:00:00Z') });
  const { db, env } = setup(); const outgoing = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => { outgoing.push({ body: JSON.parse(options.body), headers: options.headers }); return Response.json({ id: 'email_' + outgoing.length }); });
  await requestGuide(post('/api/guide/request', { email: 'reader@example.test', marketing: true }), env);
  await requestGuide(post('/api/guide/request', { email: 'reader@example.test', marketing: true }), env);
  assert.equal(db.raw.prepare('SELECT COUNT(*) n FROM guide_deliveries').get().n, 2);
  assert.deepEqual(db.raw.prepare('SELECT next_attempt_at FROM guide_deliveries ORDER BY next_attempt_at').all().map(row => row.next_attempt_at), ['2026-12-15T10:00:00.000Z', '2026-12-18T10:00:00.000Z']);
  await processGuideQueue(env); assert.equal(outgoing.length, 2);
  t.mock.timers.setTime(Date.parse('2026-12-15T10:00:00Z'));
  await processGuideQueue(env); assert.equal(outgoing.length, 3);
  assert.match(outgoing[2].headers['Idempotency-Key'], /^gdel_/);
  const oneClick = outgoing[2].body.headers['List-Unsubscribe'].slice(1, -1);
  const response = await unsubscribeGuide(new Request(oneClick, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' }), env);
  assert.equal(response.status, 200);
  t.mock.timers.setTime(Date.parse('2026-12-18T10:00:00Z'));
  await processGuideQueue(env); assert.equal(outgoing.length, 3);
  assert.equal(db.raw.prepare("SELECT status FROM guide_deliveries WHERE campaign_id='gseq_day5'").get().status, 'skipped_unsubscribed');
});

test('concurrent guide queue runs enforce the daily limit and suppress buyers', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-13T10:00:00Z') });
  const { db, env } = setup(); env.GUIDE_DAILY_LIMIT = '1';
  const outgoing = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => { outgoing.push(JSON.parse(options.body)); await new Promise(resolve => setTimeout(resolve, 15)); return Response.json({ id: 'accepted' }); });
  for (const email of ['buyer@example.test', 'one@example.test', 'two@example.test']) await requestGuide(post('/api/guide/request', { email, marketing: true }), env);
  db.raw.exec("CREATE TABLE purchases(checkout_session_id TEXT PRIMARY KEY,purchaser_email TEXT,status TEXT,amount_cents INTEGER,expires_at TEXT); INSERT INTO purchases VALUES('obi_paid','buyer@example.test','active',699500,NULL)");
  outgoing.length = 0;
  t.mock.timers.setTime(Date.parse('2026-12-15T10:00:00Z'));
  await Promise.all([processGuideQueue(env), processGuideQueue(env)]);
  assert.equal(outgoing.length, 1);
  assert.notEqual(outgoing[0].to[0], 'buyer@example.test');
  assert.equal(db.raw.prepare("SELECT COUNT(*) n FROM guide_deliveries WHERE status='sent'").get().n, 1);
  t.mock.timers.setTime(Date.parse('2026-12-16T10:00:00Z')); env.GUIDE_DAILY_LIMIT = '10';
  await processGuideQueue(env);
  assert.ok(outgoing.every(item => item.to[0] !== 'buyer@example.test'));
  assert.equal(db.raw.prepare("SELECT COUNT(*) n FROM guide_deliveries WHERE status='skipped_buyer'").get().n, 1);
});

test('a previous guide email can still unsubscribe after a repeated request', async t => {
  const { db, env } = setup(), outgoing = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => { outgoing.push(JSON.parse(options.body)); return Response.json({ id: 'accepted' }); });
  await requestGuide(post('/api/guide/request', { email: 'reader@example.test', marketing: true }), env);
  const original = outgoing[0].text.match(/token=([a-f0-9]{64})/)[1];
  await requestGuide(post('/api/guide/request', { email: 'reader@example.test', marketing: true }), env);
  assert.equal((await unsubscribeGuide(post('/api/guide/unsubscribe', { token: original }), env)).status, 200);
  assert.ok(db.raw.prepare('SELECT unsubscribed_at FROM guide_leads WHERE email=?').get('reader@example.test').unsubscribed_at);
});

test('uncertain guide deliveries stop for review after the idempotency window', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-13T10:00:00Z') });
  const { db, env } = setup(); let failure = false, attempts = 0;
  t.mock.method(globalThis, 'fetch', async () => { if (failure) { attempts++; throw new Error('network'); } return Response.json({ id: 'accepted' }); });
  await requestGuide(post('/api/guide/request', { email: 'reader@example.test', marketing: true }), env);
  failure = true; t.mock.timers.setTime(Date.parse('2026-12-15T10:00:00Z'));
  await processGuideQueue(env); assert.equal(attempts, 1);
  t.mock.timers.setTime(Date.parse('2026-12-16T10:00:00Z'));
  await processGuideQueue(env);
  assert.equal(attempts, 1);
  assert.equal(db.raw.prepare("SELECT status FROM guide_deliveries WHERE campaign_id='gseq_day2'").get().status, 'needs_review');
});
