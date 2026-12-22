import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dashboard-worker.js';
import { hashDeviceToken } from '../api/src/security.js';
import { createPassword } from '../api/src/passwords.js';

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


test('paid Paystack gift is recovered before redemption when webhook is delayed', async () => {
  const db = database();
  const env = { OBI_DB: db, PAYSTACK_SECRET_KEY: 'sk_test_fixture' };
  const reference = 'obi_' + 'c'.repeat(16);
  const token = 'd'.repeat(48);
  const code = 'OBI-7K2M-P9QX-4HWD';
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({status:true,data:{id:123,status:'success',reference,currency:'NGN',amount:699500,customer:{email:'buyer@example.test'},metadata:{product_sku:'obi_ism_complete_edition',device_hash:await hashDeviceToken('b'.repeat(48)),price_minor:'699500',gift:'1',gift_code:code,recipient_name:'Reader',recipient_email:'recipient@example.test'}}});
  try {
    const status = await worker.fetch(new Request('https://readobiism.com/api/gift?session_id='+reference),env);
    assert.equal(status.status,200,await status.clone().text());
    assert.equal((await status.json()).gift.code,code);
    // Simulate an interruption after the purchase and device were written.
    db.raw.prepare('DELETE FROM gift_orders WHERE checkout_session_id=?').run(reference);
    const recovered = await worker.fetch(new Request('https://readobiism.com/api/gift?session_id='+reference),env);
    assert.equal(recovered.status,200,await recovered.clone().text());
    assert.equal((await recovered.json()).gift.code,code);
    const req = (password='24680') => new Request('https://readobiism.com/api/gift/redeem',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code,email:'recipient@example.test',password,device_token:token})});
    const missingPassword = await worker.fetch(req(''),env);
    assert.equal(missingPassword.status,400);
    const invalidPassword = await worker.fetch(req('12345678'),env);
    assert.equal(invalidPassword.status,400);
    assert.equal(db.raw.prepare('SELECT status FROM gift_orders WHERE code=?').get(code).status,'active');
    assert.equal(db.raw.prepare('SELECT count(*) n FROM obi_accounts WHERE email=?').get('recipient@example.test').n,0);
    const redeemed = await worker.fetch(req(),env);
    assert.equal(redeemed.status,200,await redeemed.clone().text());
    const redeemedBody = await redeemed.json();
    assert.equal(redeemedBody.redeemed,true);
    assert.equal(redeemedBody.account.email,'recipient@example.test');
    assert.ok(redeemedBody.token);
    assert.equal(db.raw.prepare('SELECT count(*) n FROM obi_accounts WHERE email=?').get('recipient@example.test').n,1);
    const wrongExistingPassword = await worker.fetch(req('99999'),env);
    assert.equal(wrongExistingPassword.status,401);
    const again = await worker.fetch(req(),env);
    assert.equal(again.status,200,await again.clone().text());
    assert.equal((await again.json()).alreadyRedeemed,true);
    const login = await worker.fetch(new Request('https://readobiism.com/api/account/login',{method:'POST',headers:{'content-type':'application/json',origin:'https://readobiism.com'},body:JSON.stringify({email:'recipient@example.test',password:'24680'})}),env);
    assert.equal(login.status,200,await login.clone().text());
    const loginBody = await login.json();
    assert.equal(loginBody.access,true);
    assert.equal(loginBody.sessionId,reference);
  } finally { globalThis.fetch=original; }
});

test('existing reader can redeem a gift with their legacy 8-digit password', async () => {
  const db=database(),env={OBI_DB:db};
  const reference='obi_'+'e'.repeat(16),code='OBI-AAAA-BBBB-CCCC',email='legacy-recipient@example.test';
  await worker.fetch(new Request('https://readobiism.com/api/account/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'missing@example.test',password:'12345'})}),env);
  const {hash,salt}=await createPassword('12345678');
  const now=new Date().toISOString();
  db.raw.prepare('INSERT INTO obi_accounts (id,email,password_hash,password_salt,created_at,last_signed_in) VALUES (?,?,?,?,?,?)').run('acct_legacy',email,hash,salt,now,now);
  db.raw.prepare('INSERT INTO purchases (checkout_session_id,payment_intent_id,purchaser_email,amount_cents,currency,product_sku,status,granted_at) VALUES (?,?,?,?,?,?,?,?)').run(reference,'gift-session',email,699500,'NGN','obi_ism_complete_edition','active',now);
  db.raw.prepare('INSERT INTO gift_orders (code,checkout_session_id,buyer_email,recipient_name,recipient_email,message,status,created_at) VALUES (?,?,?,?,?,?,?,?)').run(code,reference,'buyer@example.test','Friend',email,'','active',now);
  const req=(password)=>new Request('https://readobiism.com/api/gift/redeem',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code,email,password,device_token:'e'.repeat(48)})});
  const wrong=await worker.fetch(req('12345'),env);
  assert.equal(wrong.status,401);
  const ok=await worker.fetch(req('12345678'),env);
  assert.equal(ok.status,200,await ok.clone().text());
  assert.equal((await ok.json()).redeemed,true);
  assert.equal(db.raw.prepare('SELECT count(*) n FROM obi_accounts WHERE email=?').get(email).n,1);
});
