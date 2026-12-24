import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dashboard-worker.js';
import { markMarketingLeadPurchased } from '../api/src/marketing-leads.js';

function database() {
  const raw = new DatabaseSync(':memory:');
  return { raw, exec: async sql => raw.exec(sql), prepare(sql) { const q={args:[],bind(...args){q.args=args;return q;},first:async()=>raw.prepare(sql).get(...q.args)||null,all:async()=>({results:raw.prepare(sql).all(...q.args)}),run:async()=>({meta:{changes:Number(raw.prepare(sql).run(...q.args).changes)}})};return q;} };
}
const req=(path,init={})=>new Request('https://readobiism.com'+path,init);
const post=(path,body,origin='https://readobiism.com')=>req(path,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});

test('Meta file import previews, deduplicates, and preserves existing consent and status on repeat uploads', async () => {
  const { importMetaLeads, parseMetaLeads } = await import('../api/src/meta-lead-import.js');
  const db = database();
  const csv = 'full_name,email,whatsapp_number,campaign_name,created_time\r\n"Reader, A",A@example.test,08012345678,"A ""quoted"" campaign",2026-12-23T21:04:37+01:00\r\nReader,a@example.test,,,\r\nOther,b@example.test,2.34805E+12,,\r\nMissing,,,,';
  const preview = await importMetaLeads(db, csv, false);
  assert.deepEqual(preview, { total: 4, count: 2, invalid: 1, duplicates: 1, skippedPhones: 1 });
  assert.equal(db.raw.prepare('SELECT COUNT(*) n FROM marketing_leads').get().n, 0);
  assert.equal((await importMetaLeads(db, csv, true)).count, 2);
  const row = db.raw.prepare('SELECT * FROM marketing_leads WHERE email=?').get('a@example.test');
  assert.equal(row.phone, '+2348012345678');
  assert.equal(row.first_campaign, 'A "quoted" campaign');
  assert.equal(row.captured_at, '2026-12-23T20:04:37.000Z');
  assert.equal(row.marketing_consent, 0);
  db.raw.prepare("UPDATE marketing_leads SET status='unsubscribed' WHERE email=?").run(row.email);
  assert.equal((await importMetaLeads(db, csv, true)).count, 0);
  assert.equal(db.raw.prepare('SELECT status FROM marketing_leads WHERE email=?').get(row.email).status, 'unsubscribed');
  assert.equal(parseMetaLeads('\uFEFFemail\tplatform\na@example.test\tig').leads[0].platform, 'ig');
  assert.throws(() => parseMetaLeads('first_name\nName'), /email column/);
  assert.throws(() => parseMetaLeads('email,name\na@example.test,"oops'), /quotation/);
});

test('guide captures share one deduplicated lead, preserve first touch, and link anonymous activity',async t=>{
  const db=database(); const env={OBI_DB:db,OBI_ADMIN_EMAIL:'admin@example.test',OBI_ADMIN_PASSWORD:'a'.repeat(32)};
  const visitor='a'.repeat(32);
  let response=await worker.fetch(post('/api/guide/request',{email:'Person@Example.test',name:'Person',source:'website_popup',lead_magnet:'seven_questions_success',marketing:false,visitor_key:visitor,attribution:{source:'meta',medium:'paid_social',campaign:'first-campaign',landing_page:'sales'}}),env);
  assert.equal(response.status,200);
  await worker.fetch(post('/api/metrics/events',{event:'preface_view',page:'sales',currency:'none',mode:'none',visitor:'b'.repeat(32),visitor_key:visitor,source:'meta',campaign:'return-campaign'}),env);
  response=await worker.fetch(post('/api/guide/request',{email:'person@example.test',name:'Person',source:'facebook_lead_ad',lead_magnet:'seven_questions_success',marketing:false,visitor_key:visitor,attribution:{source:'google',medium:'email',campaign:'later-campaign',landing_page:'sales'}}),env);
  assert.equal(response.status,200);
  const lead=db.raw.prepare('SELECT * FROM marketing_leads').get();
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS total FROM marketing_leads').get().total,1);
  assert.equal(lead.capture_source,'website_popup','duplicate activity must not replace original capture source');
  assert.equal(lead.first_source,'meta'); assert.equal(lead.first_campaign,'first-campaign');
  assert.equal(lead.latest_source,'facebook_lead_ad'); assert.equal(lead.latest_campaign,'later-campaign');
  assert.equal(lead.marketing_consent,0,'guide delivery is not marketing consent');
  assert.ok(lead.lead_score>=2,'preface interaction before capture contributes intent');
  assert.equal(db.raw.prepare("SELECT COUNT(*) AS total FROM marketing_lead_activity WHERE email='person@example.test' AND event='preface_view'").get().total,1);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS total FROM guide_leads').get().total,0,'unconsented guide requests are not enrolled in follow-ups');
});

test('lead dashboard distinguishes checkout activity from confirmed revenue, supports private actions and CSV',async()=>{
  const db=database();const env={OBI_DB:db,OBI_ADMIN_EMAIL:'admin@example.test',OBI_ADMIN_PASSWORD:'a'.repeat(32)};const visitor='c'.repeat(32);
  await worker.fetch(post('/api/guide/request',{email:'buyer@example.test',name:'Buyer',source:'website_popup',marketing:false,visitor_key:visitor,attribution:{source:'meta',campaign:'campaign-a',landing_page:'sales'}}),env);
  await worker.fetch(post('/api/metrics/events',{event:'checkout_attempt',page:'sales',currency:'NGN',mode:'self',visitor:'d'.repeat(32),visitor_key:visitor,source:'meta',campaign:'campaign-a'}),env);
  await worker.fetch(post('/api/metrics/events',{event:'payment_success',page:'reader',currency:'NGN',mode:'self',visitor:'e'.repeat(32),visitor_key:visitor,source:'meta',campaign:'campaign-a'}),env);
  db.raw.exec(`CREATE TABLE purchases(checkout_session_id TEXT PRIMARY KEY,payment_intent_id TEXT,purchaser_email TEXT,reader_name TEXT,amount_cents INTEGER,currency TEXT,product_sku TEXT,status TEXT,granted_at TEXT,expires_at TEXT,edition_no INTEGER)`);
  let response=await worker.fetch(req('/api/admin/leads'),env);assert.equal(response.status,401);
  const login=await worker.fetch(post('/api/admin/login',{email:env.OBI_ADMIN_EMAIL,password:env.OBI_ADMIN_PASSWORD}),env);const cookie=login.headers.get('set-cookie').split(';')[0];
  const adminRequest=(path,init={})=>new Request('https://readobiism.com'+path,{...init,headers:{...(init.headers||{}),cookie}});
  response=await worker.fetch(adminRequest('/api/admin/leads'),env);assert.equal(response.status,200);
  let data=await response.json();assert.equal(data.summary.customers,0);assert.deepEqual(data.summary.revenueByCurrency,{});assert.equal(data.items[0].status,'checkout_started');
  await worker.fetch(post('/api/metrics/events',{event:'payment_handoff',page:'sales',currency:'NGN',mode:'self',visitor:'f'.repeat(32),visitor_key:visitor,source:'meta',campaign:'campaign-a'}),env);
  db.raw.prepare('INSERT INTO purchases VALUES(?,?,?,?,?,?,?,?,?,?,?)').run('obi_live_123','pay_123','buyer@example.test','Buyer',699500,'NGN','obiism-digital','active','2026-12-13T12:00:00.000Z','2027-12-13T12:00:00.000Z',1);
  await markMarketingLeadPurchased(env,'buyer@example.test',{product:'obiism-digital',currency:'NGN',amount_minor:699500,provider:'paystack',reference:'obi_live_123',granted_at:'2026-12-13T12:00:00.000Z'});
  db.raw.exec('CREATE TABLE bulk_orders(id TEXT PRIMARY KEY,buyer_email TEXT,receipt_email TEXT,quantity INTEGER,currency TEXT,total_minor INTEGER,provider TEXT,status TEXT,paid_at TEXT)');
  db.raw.prepare('INSERT INTO bulk_orders VALUES(?,?,?,?,?,?,?,?,?)').run('bprod_123','buyer@example.test','buyer@example.test',2,'NGN',349750,'stripe','paid','2026-12-13T12:30:00.000Z');
  await markMarketingLeadPurchased(env,'buyer@example.test',{product:'OBI-ISM Bulk Order',currency:'NGN',amount_minor:349750,provider:'stripe',reference:'bprod_123',granted_at:'2026-12-13T12:30:00.000Z'});
  response=await worker.fetch(adminRequest('/api/admin/leads'),env);data=await response.json();assert.equal(data.summary.customers,1);assert.equal(data.summary.revenueByCurrency.NGN,1049250);assert.equal(data.items[0].status,'purchased');
  response=await worker.fetch(adminRequest('/api/admin/leads',{method:'POST',headers:{'content-type':'application/json',origin:'https://readobiism.com'},body:JSON.stringify({action:'note',email:'buyer@example.test',note:'Interested in gift copies.'})}),env);assert.equal(response.status,200);
  response=await worker.fetch(adminRequest('/api/admin/leads',{method:'POST',headers:{'content-type':'application/json',origin:'https://readobiism.com'},body:JSON.stringify({action:'tag',email:'buyer@example.test',tag:'gift'})}),env);assert.equal(response.status,200);
  response=await worker.fetch(adminRequest('/api/admin/leads?export=csv'),env);assert.equal(response.status,200);assert.match(await response.text(),/buyer@example\.test/);
  response=await worker.fetch(adminRequest('/api/admin/leads/buyer%40example.test'),env);const detail=await response.json();assert.equal(response.status,200);assert.equal(detail.notes[0].note,'Interested in gift copies.');assert.equal(detail.tags[0].tag,'gift');assert.equal(detail.purchases.length,2);assert.equal(detail.purchases.find(item=>item.provider==='Paystack').product,'obiism-digital');assert.ok(detail.activity.some(item=>item.event==='payment_success'&&item.label.includes('not verified')));assert.ok(detail.activity.some(item=>item.event==='confirmed_purchase'&&item.label==='Confirmed purchase'));
});

test('Meta lead webhook verifies the subscription token and request signature before import',async t=>{
  const db=database();const env={OBI_DB:db,META_LEAD_VERIFY_TOKEN:'verify-me',META_APP_SECRET:'app-secret',META_LEAD_ACCESS_TOKEN:'token'};
  const verify=await worker.fetch(req('/api/meta/lead-webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345'),env);assert.equal(verify.status,200);assert.equal(await verify.text(),'12345');
  const body=JSON.stringify({entry:[{changes:[{field:'leadgen',value:{leadgen_id:'123456789'}}]}]});
  const bad=await worker.fetch(req('/api/meta/lead-webhook',{method:'POST',headers:{'content-type':'application/json','x-hub-signature-256':'sha256='+'0'.repeat(64)},body}),env);assert.equal(bad.status,401);
  t.mock.method(globalThis,'fetch',async url=>{assert.match(String(url),/graph\.facebook\.com/);return new Response(JSON.stringify({field_data:[{name:'email',values:['meta@example.test']},{name:'first_name',values:['Meta']}],campaign_id:'campaign123',ad_id:'ad123'}),{status:200,headers:{'content-type':'application/json'}});});
  const signatureBytes=new Uint8Array(await crypto.subtle.sign('HMAC',await crypto.subtle.importKey('raw',new TextEncoder().encode('app-secret'),{name:'HMAC',hash:'SHA-256'},false,['sign']),new TextEncoder().encode(body)));
  const signature=Array.from(signatureBytes,b=>b.toString(16).padStart(2,'0')).join('');
  const ok=await worker.fetch(req('/api/meta/lead-webhook',{method:'POST',headers:{'content-type':'application/json','x-hub-signature-256':`sha256=${signature}`},body}),env);assert.equal(ok.status,200);
  assert.equal(db.raw.prepare('SELECT email,capture_source,first_source,first_campaign FROM marketing_leads').get().email,'meta@example.test');
  const duplicate=await worker.fetch(req('/api/meta/lead-webhook',{method:'POST',headers:{'content-type':'application/json','x-hub-signature-256':`sha256=${signature}`},body}),env);assert.deepEqual(await duplicate.json(),{received:true,processed:0});
});
