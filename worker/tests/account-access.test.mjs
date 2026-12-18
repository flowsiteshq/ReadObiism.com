import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dashboard-worker.js';

function database() {
  const raw = new DatabaseSync(':memory:');
  const db = {
    exec: async (sql) => raw.exec(sql),
    prepare(sql) {
      const api = { sql, args: [], bind(...args) { api.args = args; return api; }, first: async () => raw.prepare(sql).get(...api.args) || null, all: async () => ({ results: raw.prepare(sql).all(...api.args) }), run: async () => ({ meta: { changes: Number(raw.prepare(sql).run(...api.args).changes) } }) };
      return api;
    },
    batch: async (statements) => statements.map((statement) => ({ meta: { changes: Number(raw.prepare(statement.sql).run(...statement.args).changes) } })),
    raw,
  };
  return db;
}

async function seed(db) {
  const now = new Date().toISOString();
  db.raw.exec(`CREATE TABLE purchases (checkout_session_id TEXT PRIMARY KEY, payment_intent_id TEXT, purchaser_email TEXT, reader_name TEXT, amount_cents INTEGER NOT NULL, currency TEXT NOT NULL, product_sku TEXT NOT NULL, status TEXT NOT NULL, granted_at TEXT NOT NULL, expires_at TEXT);
    CREATE TABLE reader_devices (checkout_session_id TEXT PRIMARY KEY, device_hash TEXT NOT NULL, claimed_at TEXT NOT NULL, metadata_json TEXT);
    CREATE TABLE book_sections (position INTEGER PRIMARY KEY, section_id TEXT UNIQUE NOT NULL, label TEXT NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL, paragraphs_json TEXT NOT NULL);`);
  db.raw.prepare('INSERT INTO purchases (checkout_session_id,purchaser_email,reader_name,amount_cents,currency,product_sku,status,granted_at) VALUES (?,?,?,?,?,?,?,?)').run('obi_' + 'a'.repeat(16), 'owner@example.test', 'Owner', 700000, 'NGN', 'obi_ism_complete_edition', 'active', now);
  db.raw.prepare('INSERT INTO reader_devices (checkout_session_id,device_hash,claimed_at) VALUES (?,?,?)').run('obi_' + 'a'.repeat(16), 'legacy-device-hash', now);
  db.raw.prepare('INSERT INTO book_sections (position,section_id,label,title,kind,paragraphs_json) VALUES (?,?,?,?,?,?)').run(1, 'chapter-one', 'CHAPTER ONE', 'Character', 'chapter', '["Opening"]');
  return 'obi_' + 'a'.repeat(16);
}

const jsonRequest = (url, method, body, headers = {}) => new Request(url, { method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('account owners read on multiple active devices and retain synced reader state', async () => {
  const db = database();
  const env = { OBI_DB: db };
  const sessionId = await seed(db);
  const registration = await worker.fetch(jsonRequest('https://readobiism.com/api/account/register', 'POST', { email: 'owner@example.test', password: 'password-123' }, { Origin: 'https://readobiism.com' }), env);
  assert.equal(registration.status, 200, await registration.clone().text());
  const cookie = registration.headers.get('set-cookie').split(';')[0];
  db.raw.prepare("UPDATE obi_accounts SET email_verified=1 WHERE email='owner@example.test'").run();
  const firstToken = 'f'.repeat(48);
  const secondToken = 'g'.repeat(48);
  const firstClaim = await worker.fetch(jsonRequest('https://readobiism.com/api/reader/claim', 'POST', { session_id: sessionId, device_token: firstToken }, { Cookie: cookie }), env);
  assert.equal(firstClaim.status, 200, await firstClaim.clone().text());
  assert.equal((await firstClaim.json()).accountAccess, true);
  const saved = await worker.fetch(jsonRequest('https://readobiism.com/api/reader/state', 'POST', { session_id: sessionId, device_token: firstToken, section_id: 'chapter-one', bookmark: true, note: 'Keep this.', progress: 0.42 }, { Cookie: cookie }), env);
  assert.equal(saved.status, 200, await saved.clone().text());
  const secondClaim = await worker.fetch(jsonRequest('https://readobiism.com/api/reader/claim', 'POST', { session_id: sessionId, device_token: secondToken }, { Cookie: cookie }), env);
  assert.equal(secondClaim.status, 200, await secondClaim.clone().text());
  assert.equal((await secondClaim.json()).accountAccess, true);
  const firstReader = await worker.fetch(new Request(`https://readobiism.com/api/reader?session_id=${sessionId}`, { headers: { Cookie: cookie, 'x-obi-device-token': firstToken } }), env);
  assert.equal(firstReader.status, 200);
  const secondReader = await worker.fetch(new Request(`https://readobiism.com/api/reader?session_id=${sessionId}`, { headers: { Cookie: cookie, 'x-obi-device-token': secondToken } }), env);
  assert.equal(secondReader.status, 200, await secondReader.clone().text());
  const synced = await worker.fetch(new Request(`https://readobiism.com/api/reader/state?session_id=${sessionId}`, { headers: { Cookie: cookie, 'x-obi-device-token': secondToken } }), env);
  assert.equal(synced.status, 200);
  assert.equal((await synced.json()).last.progress, 0.42);
  const devices = await worker.fetch(new Request('https://readobiism.com/api/account/devices', { headers: { Cookie: cookie, 'x-obi-device-token': secondToken } }), env);
  assert.equal(devices.status, 200);
  const body = await devices.json();
  assert.equal(body.devices.length, 2);
  assert.equal(body.devices.filter((device) => device.current).length, 1);
  assert.equal(body.devices.filter((device) => device.status === 'active').length, 2);
  assert.equal(body.devices.filter((device) => device.status === 'revoked').length, 0);
});

test('a second-device login registers independently and revocation ends only its session', async () => {
  const db = database();
  const env = { OBI_DB: db };
  const sessionId = await seed(db);
  const registration = await worker.fetch(jsonRequest('https://readobiism.com/api/account/register', 'POST', { email: 'owner@example.test', password: 'password-123' }, { Origin: 'https://readobiism.com' }), env);
  const firstCookie = registration.headers.get('set-cookie').split(';')[0];
  db.raw.prepare("UPDATE obi_accounts SET email_verified=1 WHERE email='owner@example.test'").run();
  const firstToken = 'f'.repeat(48);
  const secondToken = 'g'.repeat(48);
  const claimed = await worker.fetch(jsonRequest('https://readobiism.com/api/reader/claim', 'POST', { session_id: sessionId, device_token: firstToken }, { Cookie: firstCookie }), env);
  assert.equal(claimed.status, 200, await claimed.clone().text());

  const login = await worker.fetch(jsonRequest('https://readobiism.com/api/account/login', 'POST', { email: 'owner@example.test', password: 'password-123', device_token: secondToken }, { Origin: 'https://readobiism.com' }), env);
  assert.equal(login.status, 200, await login.clone().text());
  const loginBody = await login.json();
  assert.equal(loginBody.deviceTransferRequired, false);
  const secondCookie = login.headers.get('set-cookie').split(';')[0];

  const moved = await worker.fetch(jsonRequest('https://readobiism.com/api/account/devices', 'POST', { action: 'transfer', device_token: secondToken }, { Cookie: secondCookie, Origin: 'https://readobiism.com', 'x-obi-device-token': secondToken }), env);
  assert.equal(moved.status, 200, await moved.clone().text());
  assert.equal(db.raw.prepare('SELECT device_hash FROM reader_devices WHERE checkout_session_id=?').get(sessionId).device_hash.length, 64);

  const oldReader = await worker.fetch(new Request(`https://readobiism.com/api/reader?session_id=${sessionId}`, { headers: { Cookie: firstCookie, 'x-obi-device-token': firstToken } }), env);
  assert.equal(oldReader.status, 200);
  const newReader = await worker.fetch(new Request(`https://readobiism.com/api/reader?session_id=${sessionId}`, { headers: { Cookie: secondCookie, 'x-obi-device-token': secondToken } }), env);
  assert.equal(newReader.status, 200, await newReader.clone().text());
  const devices = await worker.fetch(new Request('https://readobiism.com/api/account/devices',{headers:{Cookie:firstCookie,'x-obi-device-token':firstToken}}),env);
  const other = (await devices.json()).devices.find(d=>!d.current);
  const revoked=await worker.fetch(jsonRequest('https://readobiism.com/api/account/devices','POST',{device_id:other.id},{Cookie:firstCookie,Origin:'https://readobiism.com'}),env);
  assert.equal(revoked.status,200);
  const denied=await worker.fetch(new Request(`https://readobiism.com/api/reader?session_id=${sessionId}`,{headers:{Cookie:secondCookie,'x-obi-device-token':secondToken}}),env);
  assert.equal(denied.status,401);
});

test('fresh browser restores paid access without a checkout and preferences follow the account', async () => {
 const db=database(),env={OBI_DB:db},sessionId=await seed(db);
 const registration=await worker.fetch(jsonRequest('https://readobiism.com/api/account/register','POST',{email:'owner@example.test',password:'password-123'},{Origin:'https://readobiism.com'}),env);
 const cookie=registration.headers.get('set-cookie').split(';')[0];
 assert.equal((await registration.json()).verificationRequired,true);
 const blocked=await worker.fetch(jsonRequest('https://readobiism.com/api/reader/claim','POST',{session_id:sessionId,device_token:'z'.repeat(48)},{Cookie:cookie}),env);
 assert.equal((await blocked.json()).code,'verify_email');
 db.raw.prepare("UPDATE obi_accounts SET email_verified=1 WHERE email='owner@example.test'").run();
 const prefs=await worker.fetch(jsonRequest('https://readobiism.com/api/account/reader-preferences','POST',{fontScale:1.2},{Cookie:cookie,Origin:'https://readobiism.com'}),env);
 assert.equal(prefs.status,200);
 const fresh=await worker.fetch(jsonRequest('https://readobiism.com/api/account/login','POST',{email:'owner@example.test',password:'password-123'},{Origin:'https://readobiism.com'}),env);
 const freshCookie=fresh.headers.get('set-cookie').split(';')[0];
 const access=await worker.fetch(new Request('https://readobiism.com/api/account/access',{headers:{Cookie:freshCookie}}),env);
 assert.equal((await access.json()).sessionId,sessionId);
 const claim=await worker.fetch(jsonRequest('https://readobiism.com/api/reader/claim','POST',{session_id:sessionId,device_token:'z'.repeat(48)},{Cookie:freshCookie}),env);
 assert.equal(claim.status,200);
 env.AI={run:async()=>({response:"chapters"})};
 const ai=await worker.fetch(jsonRequest("https://readobiism.com/api/account/reader-assistant","POST",{query:"Show my notes"},{Cookie:freshCookie,Origin:"https://readobiism.com"}),env);
 assert.deepEqual(await ai.json(),{action:"chapters",ai:true});
 const restored=await worker.fetch(new Request('https://readobiism.com/api/account/reader-preferences',{headers:{Cookie:freshCookie}}),env);
 assert.equal((await restored.json()).fontScale,1.2);
 const noCookie=await worker.fetch(new Request(`https://readobiism.com/api/reader?session_id=${sessionId}`,{headers:{'x-obi-device-token':'z'.repeat(48)}}),env);
 assert.equal(noCookie.status,401);
});
