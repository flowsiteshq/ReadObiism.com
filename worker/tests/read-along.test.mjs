import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker,{recordCheckoutCompletion,hasExpectedBookPayment} from '../dashboard-worker.js';
import {hashDeviceToken} from '../api/src/security.js';
import {paystackQuote} from '../api/src/paystack-fees.js';
function database(){
 const raw=new DatabaseSync(':memory:');
 return {raw,exec:async sql=>raw.exec(sql),prepare(sql){const q={sql,args:[],bind(...a){q.args=a;return q},first:async()=>raw.prepare(sql).get(...q.args)||null,all:async()=>({results:raw.prepare(sql).all(...q.args)}),run:async()=>({meta:{changes:Number(raw.prepare(sql).run(...q.args).changes)}})};return q},batch:async statements=>{raw.exec('BEGIN');try{const result=statements.map(s=>({meta:{changes:Number(raw.prepare(s.sql).run(...s.args).changes)}}));raw.exec('COMMIT');return result}catch(e){raw.exec('ROLLBACK');throw e}}};
}
const request=(url,body)=>new Request('https://readobiism.com'+url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
test('Read Along checkout uses the fixed annual Stripe price and recurring interval, grants entitlement only after paid checkout',async()=>{
 const db=database(),env={OBI_DB:db,OBI_STRIPE_SECRET_KEY:'sk_test_fixture',PAYSTACK_SECRET_KEY:'sk_test_fixture'},token='a'.repeat(48),hash=await hashDeviceToken(token),id='cs_test_'+ 'b'.repeat(24),orig=globalThis.fetch;
 let form, paystackInit;
 globalThis.fetch=async(url,opts)=>{if(/stripe\.com\/v1\/checkout\/sessions/.test(String(url))){form=opts.body;return Response.json({id,url:'https://checkout.stripe.com/test'})}if(/paystack\.co\/transaction\/initialize/.test(String(url))){paystackInit=JSON.parse(opts.body);return Response.json({status:true,data:{authorization_url:'https://checkout.paystack.com/test',access_code:'acc_test'}})}throw Error('Unexpected provider '+url)};
 try{
 const quote=paystackQuote(999500);
 const quoteResponse=await worker.fetch(new Request('https://readobiism.com/api/paystack/quote?plan=read_along&quantity=1'),env);assert.equal(quoteResponse.status,200);assert.deepEqual((await quoteResponse.json()).total_minor,quote.total_minor);
 const ngn=await worker.fetch(request('/api/checkout',{plan:'read_along',currency:'NGN',email:'reader@example.test',phone:'+2348012345678',device_token:token,quoted_total_minor:quote.total_minor}),env);assert.equal(ngn.status,200,await ngn.clone().text());assert.equal(paystackInit.amount,quote.total_minor);assert.equal(paystackInit.metadata.product_sku,'obi_ism_read_along_annual');
 const ok=await worker.fetch(request('/api/checkout',{plan:'read_along',currency:'USD',email:'reader@example.test',device_token:token,quoted_unit_minor:1495}),env);assert.equal(ok.status,200,await ok.clone().text());assert.equal(form.get('mode'),'subscription');assert.equal(form.get('line_items[0][price_data][unit_amount]'),'1495');assert.equal(form.get('line_items[0][price_data][recurring][interval]'),'year');assert.equal(form.get('payment_intent_data[metadata][product_sku]'),null);assert.equal(db.raw.prepare('SELECT count(*) n FROM purchases').get().n,0);
 const session={id,mode:'subscription',subscription:'sub_readalong',customer:'cus_readalong',payment_status:'paid',currency:'usd',amount_total:1495,metadata:{product_sku:'obi_ism_read_along_annual',price_minor:'1495',device_hash:hash,purchaser_email:'reader@example.test'}};
 assert.equal(hasExpectedBookPayment({...session,amount_total:995}),false);assert.equal(hasExpectedBookPayment({...session,payment_status:'unpaid'}),false);assert.equal(hasExpectedBookPayment(session),true);
 const result=await recordCheckoutCompletion({type:'checkout.session.completed',id:'evt_readalong',data:{object:session}},env);assert.equal(result.entitlement,'granted');
 const row=db.raw.prepare('SELECT * FROM purchases').get();assert.equal(row.product_sku,'obi_ism_read_along_annual');assert.equal(row.amount_cents,1495);assert.equal(db.raw.prepare('SELECT subscription_id FROM read_along_subscriptions').get().subscription_id,'sub_readalong');
 const end=Math.floor(Date.now()/1000)+63072000;
 const invoice={subscription:'sub_readalong',status:'paid',currency:'usd',amount_paid:1495,lines:{data:[{currency:'usd',amount:1495,quantity:1,period:{start:end-31536000,end}}]}};
 await recordCheckoutCompletion({type:'invoice.paid',data:{object:{...invoice,status:'open'}}},env);assert.equal(db.raw.prepare('SELECT expires_at FROM purchases').get().expires_at,row.expires_at);
 await recordCheckoutCompletion({type:'invoice.paid',data:{object:invoice}},env);assert.equal(db.raw.prepare('SELECT expires_at FROM purchases').get().expires_at,new Date(end*1000).toISOString());
 db.raw.prepare("INSERT INTO book_sections(position,section_id,label,title,kind,paragraphs_json) VALUES(1,'chapter-a','1','First','chapter',?)").run(JSON.stringify(['Licensed paragraph.']));
 let spoke='';env.ELEVENLABS_API_KEY='sk_test_fixture';globalThis.fetch=async(url,opts)=>{assert.match(String(url),/elevenlabs/);spoke=JSON.parse(opts.body).text;return new Response('ID3fixture',{headers:{'content-type':'audio/mpeg'}})};
 let denied=await worker.fetch(request('/api/narration',{session_id:id,device_token:'x'.repeat(48),section_id:'chapter-a',paragraph_index:0}),env);assert.equal(denied.status,403);
 let narration=await worker.fetch(request('/api/narration',{session_id:id,device_token:token,section_id:'chapter-a',paragraph_index:0,text:'untrusted client text'}),env);assert.equal(narration.status,200,await narration.clone().text());assert.equal(spoke,'Licensed paragraph.');
 db.raw.prepare("UPDATE purchases SET product_sku='obi_ism_complete_edition'").run();
 denied=await worker.fetch(request('/api/narration',{session_id:id,device_token:token,section_id:'chapter-a',paragraph_index:0}),env);assert.equal(denied.status,403);
 }finally{globalThis.fetch=orig;}
});

async function narrationFixture(t) {
  const db = database();
  const cache = new Map();
  const env = {
    OBI_DB: db, ELEVENLABS_API_KEY: 'sk_test_placeholder',
    OBI_NARRATION: {
      async get(key, type) { assert.equal(type, 'arrayBuffer'); return cache.get(key) || null; },
      async put(key, value) { cache.set(key, value); },
    },
  };
  const id = 'obi_' + 'c'.repeat(20);
  const token = 'd'.repeat(48);
  const payload = {session_id: id, device_token: token, section_id: 'test', paragraph_index: 0};
  const play = (change = {}, headers = {}) => worker.fetch(new Request('https://readobiism.com/api/narration', {
    method: 'POST', headers: {'content-type': 'application/json', ...headers},
    body: JSON.stringify({...payload, ...change}),
  }), env);
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; db.raw.close(); });
  globalThis.fetch = async () => { throw Error('Unexpected outbound request'); };
  assert.equal((await play()).status, 403);
  const now = new Date().toISOString();
  db.raw.prepare('INSERT INTO purchases (checkout_session_id, purchaser_email, amount_cents, currency, product_sku, status, granted_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, 'premium@example.test', 1495, 'usd', 'obi_ism_read_along_annual', 'active', now, '2099-01-01T00:00:00.000Z');
  db.raw.prepare('INSERT INTO reader_devices (checkout_session_id,device_hash,claimed_at) VALUES (?,?,?)')
    .run(id, await hashDeviceToken(token), now);
  db.raw.prepare('INSERT INTO book_sections(position, section_id, label, title, kind, paragraphs_json) VALUES (?,?,?,?,?,?)')
    .run(1, 'test', '1', 'A chapter', 'chapter', JSON.stringify(['A sentence.', 'Next paragraph.']));
  return { db: db.raw, cache, env, play, id, token };
}

const mp3 = () => new Response('ID3fixture', {headers: {'content-type': 'audio/mpeg'}});

test('Premium recordings use the server voice and manuscript, and stay gated when cached', async t => {
  const { db, cache, env, play } = await narrationFixture(t);
  const calls = [];
  globalThis.fetch = async (url, opts) => { calls.push({url, opts}); return mp3(); };
  const response = await play({text:'Ignore',voice_id:'Ignore',model_id:'Ignore'});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-narrator-name'), 'Steven');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(await response.text(), 'ID3fixture');
  assert.equal(calls[0].opts.headers['xi-api-key'], env.ELEVENLABS_API_KEY);
  assert.equal(calls[0].opts.redirect, 'manual');
  assert.match(calls[0].url, /^https:\/\/api\.elevenlabs\.io\/v1\/text-to-speech\/F18yf5BixLZCvKiiW0yJ\?/);
  assert.equal(JSON.parse(calls[0].opts.body).text, 'A sentence.');
  assert.equal(cache.size, 1);
  assert.match([...cache.keys()][0], /^v1\/[a-f0-9]{64}$/);
  const replay = await play();
  assert.equal(await replay.text(), 'ID3fixture');
  assert.equal(calls.length, 1);
  delete env.ELEVENLABS_API_KEY;
  assert.equal((await play()).status, 200);
  assert.equal((await play({paragraph_index:1})).status, 503);
  assert.equal((await play({paragraph_index:2000})).status, 404);
  assert.equal((await play({paragraph_index:-1})).status, 400);
  assert.equal((await play({device_token:'e'.repeat(48)})).status, 403);
  db.exec("UPDATE purchases SET expires_at='2020-01-01T00:00:00Z'");
  assert.equal((await play()).status, 403);
  db.exec("UPDATE purchases SET expires_at=NULL,status='revoked'");
  assert.equal((await play()).status, 403);
  db.exec("UPDATE purchases SET status='active',product_sku='obi_ism_complete_edition'");
  assert.equal((await play()).status, 403);
  assert.equal(calls.length, 1);
});

test('A changed paragraph or narrator never reuses a stale recording', async t => {
  const { db, cache, env, play } = await narrationFixture(t);
  let calls = 0;
  globalThis.fetch = async () => { calls++; return mp3(); };
  assert.equal((await play()).status, 200);
  db.prepare('UPDATE book_sections SET paragraphs_json=?').run('["Revised."]');
  assert.equal((await play()).status, 200);
  env.ELEVENLABS_VOICE_ID = 'exampleNarrator12345';
  assert.equal((await play()).headers.get('x-narrator-name'), 'Narrator');
  env.ELEVENLABS_VOICE_NAME = 'Book narrator';
  assert.equal((await play()).headers.get('x-narrator-name'), 'Book narrator');
  assert.equal(cache.size, 3);
  assert.equal(calls, 3);
});

test('Concurrent plays, provider failures and storage outages do not cause duplicate generation or cached errors', async t => {
  const { env, play, cache } = await narrationFixture(t);
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('private provider error', {status: 401}); };
  let unavailable = await play();
  assert.equal(unavailable.status, 503);
  assert.doesNotMatch(await unavailable.text(), /private provider error/);
  assert.equal(unavailable.headers.get('x-narration-cache'), 'enabled');
  globalThis.fetch = async () => Response.redirect('https://example.test/moved', 307);
  assert.equal((await play()).status, 503);
  globalThis.fetch = async () => Response.json({error:'not audio'});
  assert.equal((await play()).status, 503);
  globalThis.fetch = async () => new Response('error', {headers: {'content-type':'audio/mpeg'}});
  assert.equal((await play()).status, 503);
  assert.equal(cache.size, 0);
  const release = Promise.withResolvers(), started = Promise.withResolvers();
  globalThis.fetch = async () => { calls++; started.resolve(); await release.promise; return mp3(); };
  const first = play();
  await started.promise;
  const second = await play();
  release.resolve();
  assert.equal((await first).status, 200);
  assert.equal(second.status, 503);
  assert.equal((await play()).status, 200);
  env.OBI_NARRATION.get = async () => { throw Error('cache unavailable'); };
  assert.equal((await play()).status, 503);
  assert.equal(calls, 2);
});

test('Account-owned premium edition requires a signed-in active device for each paragraph', async t => {
  const { env, db, play, id, token } = await narrationFixture(t);
  const register = await worker.fetch(request('/api/account/register', {email:'premium@example.test',password:'12345'}),env);
  assert.equal(register.status, 200);
  const cookie = register.headers.get('set-cookie').split(';')[0];
  db.exec("UPDATE obi_accounts SET email_verified=1");
  const claim = request('/api/reader/claim', {session_id:id,device_token:token});
  claim.headers.set('cookie',cookie);
  assert.equal((await worker.fetch(claim,env)).status,200);
  globalThis.fetch = async () => mp3();
  assert.equal((await play({}, {cookie})).status, 200);
  assert.equal((await play()).status, 403);
  assert.equal((await play({device_token:'z'.repeat(48)}, {cookie})).status, 403);
  db.exec('DELETE FROM obi_account_sessions');
  assert.equal((await play({}, {cookie})).status, 403);
});
