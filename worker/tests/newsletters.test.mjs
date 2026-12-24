import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { adminBlog } from '../api/src/blog.js';
import { adminNewsletters, newsletterUnsubscribe, newsletterPreferences, processNewsletterQueue } from '../api/src/newsletters.js';
import { captureMarketingLead } from '../api/src/marketing-leads.js';
import worker from '../dashboard-worker.js';
function database(){const raw=new DatabaseSync(':memory:');return {raw,exec:async sql=>raw.exec(sql),prepare(sql){const q={args:[],bind(...args){q.args=args;return q},first:async()=>raw.prepare(sql).get(...q.args)||null,all:async()=>({results:raw.prepare(sql).all(...q.args)}),run:async()=>({meta:{changes:Number(raw.prepare(sql).run(...q.args).changes)}})};return q},batch:async statements=>{raw.exec('BEGIN');try{const result=[];for(const q of statements)result.push(await q.run());raw.exec('COMMIT');return result}catch(e){raw.exec('ROLLBACK');throw e}}}}
const origin='https://readobiism.com',request=(path,options={})=>new Request(origin+path,options),post=(path,data)=>request(path,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(data)}),admin={admin_email:'admin@example.test'};
function setup(){const db=database();db.raw.exec("CREATE TABLE obi_accounts(id TEXT PRIMARY KEY,email TEXT NOT NULL,created_at TEXT NOT NULL,email_verified INTEGER DEFAULT 1); INSERT INTO obi_accounts(id,email,created_at) VALUES ('a','one@example.test','2026-01-01T00:00:00.000Z'),('b','two@example.test','2026-01-01T00:00:00.000Z'),('c','123@phone.obiism.local','2026-01-01T00:00:00.000Z'); CREATE TABLE newsletter_consents(email TEXT PRIMARY KEY,notice TEXT NOT NULL,consented_at TEXT NOT NULL,withdrawn_at TEXT); INSERT INTO newsletter_consents VALUES('one@example.test','fixture consent','2026-01-01T00:00:00.000Z',NULL),('two@example.test','fixture consent','2026-01-01T00:00:00.000Z',NULL)");return {db,env:{OBI_DB:db,RESEND_API_KEY:'re_fixture',ACCOUNT_FROM_EMAIL:'OBI-ISM <newsletter@example.test>'}}}
test('scheduled journal emails send once, use brand template, and honor unsubscribe',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-01T09:00:00.000Z')});const {db,env}=setup();
 const story={title:'A story',slug:'a-story',excerpt:'An idea worth sharing.',body:'Words',author:'OBI-ISM',status:'scheduled',scheduled_at:'2026-12-01T10:00:00.000Z'};
 const saved=await adminBlog(post('/api/admin/blog',story),env);assert.equal(saved.status,200);const storyId=(await saved.json()).id;
 let sends=[];const old=globalThis.fetch;globalThis.fetch=async(url,init)=>{sends.push({url:String(url),body:JSON.parse(init.body),headers:init.headers});return Response.json({id:'provider_'+sends.length})};
 try{await processNewsletterQueue(env);assert.equal(sends.length,0);t.mock.timers.setTime(Date.parse('2026-12-01T10:00:01.000Z'));await processNewsletterQueue(env);assert.equal(sends.length,2);await processNewsletterQueue(env);assert.equal(sends.length,2);assert.equal((await adminBlog(post('/api/admin/blog',{...story,id:storyId,status:'published',excerpt:'Updated description.'}),env)).status,200);await processNewsletterQueue(env);assert.equal(sends.length,2);
 assert.match(sends[0].body.html,/IDEAS/);assert.match(sends[0].body.html,/A story/);assert.match(sends[0].body.html,/Unsubscribe/);assert.match(sends[0].headers['Idempotency-Key'],/^mail_/);
 const token=db.raw.prepare('SELECT unsubscribe_token FROM newsletter_deliveries WHERE email=?').get('one@example.test').unsubscribe_token;const link='/api/newsletter/unsubscribe?token='+token;
 assert.equal((await newsletterUnsubscribe(request(link),env)).status,200);assert.equal(db.raw.prepare('SELECT count(*) n FROM newsletter_unsubscribes').get().n,0);
 assert.equal((await newsletterUnsubscribe(request(link,{method:'POST'}),env)).status,200);
 const res=await adminNewsletters(post('/api/admin/newsletters',{requestId:'1'.repeat(32),audience:'all',subject:'Hello',message:'A note'}),env,admin);assert.equal(res.status,201);assert.equal((await res.json()).queued,1);
 }finally{globalThis.fetch=old}
});
test('manual messages are idempotent and restricted to reader emails',async()=>{
 const {db,env}=setup(),body={requestId:'2'.repeat(32),audience:'one',email:'one@example.test',subject:'Hello',message:'Private note'};
 const send=()=>adminNewsletters(post('/api/admin/newsletters',body),env,admin);
 assert.equal((await send()).status,201);assert.equal((await send()).status,201);assert.equal(db.raw.prepare('SELECT count(*) n FROM newsletter_deliveries').get().n,1);
 assert.equal((await adminNewsletters(post('/api/admin/newsletters',{...body,message:'Different'}),env,admin)).status,409);
 assert.equal((await adminNewsletters(post('/api/admin/newsletters',{...body,requestId:'3'.repeat(32),email:'not-a-reader@example.test'}),env,admin)).status,404);
 const unauthorized=await worker.fetch(request('/api/admin/newsletters'),{...env,OBI_ADMIN_EMAIL:'admin@example.test',OBI_ADMIN_PASSWORD:'a'.repeat(32)});assert.equal(unauthorized.status,401);
});
test('manual messages support selected leads and comma-separated custom addresses',async()=>{
 const {db,env}=setup();
 const now='2026-12-24T09:00:00.000Z';
 await captureMarketingLead(env,{email:'lead@example.test',name:'Lead',source:'facebook_lead_ad',lead_magnet:'seven_questions_success',marketing:false});
 const leads=await adminNewsletters(post('/api/admin/newsletters',{requestId:'c'.repeat(32),audience:'leads',emails:['lead@example.test','not-consented@example.test'],subject:'Lead update',message:'Hello lead'}),env,admin);
 assert.equal(leads.status,201);assert.equal((await leads.json()).queued,1);
 assert.equal(db.raw.prepare("SELECT marketing_consent FROM marketing_leads WHERE email='lead@example.test'").get().marketing_consent,0);
 db.raw.prepare("INSERT INTO guide_leads(email,name,consent_notice,source,consented_at,unsubscribed_at,unsubscribe_hash) VALUES(?,?,?,?,?,?,?)").run('guide-unsub@example.test','','fixture','guide',now,now,'token-hash');
 db.raw.prepare("INSERT OR REPLACE INTO newsletter_unsubscribes(email,unsubscribed_at) VALUES (?,?)").run('blocked@example.test',now);
 const custom=await adminNewsletters(post('/api/admin/newsletters',{requestId:'d'.repeat(32),audience:'custom',emails:['random@example.test','second@example.test','blocked@example.test','guide-unsub@example.test'],subject:'Custom update',message:'Hello'}),env,admin);
 assert.equal(custom.status,201);assert.equal((await custom.json()).queued,2);
});
test('manual messages preserve approved rich HTML and strip unsafe markup',async()=>{
  const {db,env}=setup();
  const body={requestId:'e'.repeat(32),audience:'one',email:'one@example.test',subject:'Rich update',message:'<h2>Welcome</h2><p>Hello <strong>reader</strong>.</p><script>alert(1)</script><a href="javascript:alert(1)">bad link</a><a href="https://readobiism.com">Good link</a>'};
  const result=await adminNewsletters(post('/api/admin/newsletters',body),env,admin);
  assert.equal(result.status,201);
  const campaign=db.raw.prepare('SELECT message FROM newsletter_campaigns WHERE id=?').get('msg_'+body.requestId);
  assert.match(campaign.message,/^<h2>Welcome<\/h2>/);
  assert.match(campaign.message,/Hello <strong>reader<\/strong>/);
  assert.doesNotMatch(campaign.message,/script|javascript:/i);
  assert.match(campaign.message,/https:\/\/readobiism\.com/);
});
test('provider quota retries without duplication and uncertain sends stop after a day',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-01T09:00:00.000Z')});const {db,env}=setup();const body={requestId:'4'.repeat(32),audience:'one',email:'one@example.test',subject:'Hello',message:'Note'};
 await adminNewsletters(post('/api/admin/newsletters',body),env,admin);const old=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({error:'limit'},{status:429})};
 try{await processNewsletterQueue(env);assert.equal(db.raw.prepare('SELECT status FROM newsletter_deliveries').get().status,'pending');t.mock.timers.setTime(Date.parse('2026-12-01T10:01:00.000Z'));globalThis.fetch=async()=>{calls++;throw Error('network')};await processNewsletterQueue(env);t.mock.timers.setTime(Date.parse('2026-12-02T10:02:00.000Z'));await processNewsletterQueue(env);assert.equal(db.raw.prepare('SELECT status FROM newsletter_deliveries').get().status,'needs_review');assert.equal(calls,2)}finally{globalThis.fetch=old}
});
test('daily newsletter limit leaves remaining mail queued',async()=>{
 const {db,env}=setup();env.NEWSLETTER_DAILY_LIMIT='1';const body={requestId:'5'.repeat(32),audience:'all',subject:'Hello',message:'Note'};await adminNewsletters(post('/api/admin/newsletters',body),env,admin);
 const old=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({id:'test_mail'})};try{await processNewsletterQueue(env);await processNewsletterQueue(env);assert.equal(calls,1);assert.equal(db.raw.prepare("SELECT count(*) n FROM newsletter_deliveries WHERE status='pending'").get().n,1)}finally{globalThis.fetch=old}
});
test('admin can process a pending batch and see the daily send window',async()=>{
 const {env}=setup(),body={requestId:'5'.repeat(32),audience:'all',subject:'Hello',message:'Note'};await adminNewsletters(post('/api/admin/newsletters',body),env,admin);
 const old=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({id:'manual_'+calls})};
 try { const processed=await adminNewsletters(post('/api/admin/newsletters',{action:'process_pending'}),env,admin);assert.equal(processed.status,200);assert.equal((await processed.json()).sent,2);const view=await adminNewsletters(request('/api/admin/newsletters'),env,admin);const data=await view.json();assert.equal(data.dailySent,2);assert.equal(data.dailyRemaining,98); } finally { globalThis.fetch=old; }
});
test('failed deliveries can be retried without retrying uncertain deliveries',async()=>{
 const {db,env}=setup(),body={requestId:'6'.repeat(32),audience:'all',subject:'Hello',message:'Note'};const created=await adminNewsletters(post('/api/admin/newsletters',body),env,admin);const campaign=(await created.json()).id;
 db.raw.prepare("UPDATE newsletter_deliveries SET status='failed' WHERE email='one@example.test'").run();db.raw.prepare("UPDATE newsletter_deliveries SET status='needs_review' WHERE email='two@example.test'").run();
 const retry=await adminNewsletters(post('/api/admin/newsletters',{action:'retry_failed',campaignId:campaign}),env,admin);assert.equal(retry.status,200);assert.equal((await retry.json()).queued,1);assert.equal(db.raw.prepare("SELECT status FROM newsletter_deliveries WHERE email='one@example.test'").get().status,'pending');assert.equal(db.raw.prepare("SELECT status FROM newsletter_deliveries WHERE email='two@example.test'").get().status,'needs_review');
});
test('unpublished and deleted stories are not sent',async()=>{
 const {db,env}=setup();const saved=await adminBlog(post('/api/admin/blog',{title:'Draft',slug:'draft-story',excerpt:'Private',body:'Words',author:'OBI-ISM',status:'scheduled',scheduled_at:'2099-12-01T10:00:00.000Z'}),env);const item=await saved.json();
 db.raw.prepare("UPDATE blog_posts SET status='draft',published_at='2020-01-01T00:00:00.000Z' WHERE id=?").run(item.id);await processNewsletterQueue(env);assert.equal(db.raw.prepare('SELECT count(*) n FROM newsletter_deliveries').get().n,0);
});
test('queued messages escape untrusted text and skip deleted or unsubscribed accounts',async()=>{
 const {db,env}=setup();const body={requestId:'7'.repeat(32),audience:'all',subject:'<test>',message:'<script>alert(1)</script>'};await adminNewsletters(post('/api/admin/newsletters',body),env,admin);
 db.raw.prepare('DELETE FROM obi_accounts WHERE email=?').run('two@example.test');let delivered=[];const old=globalThis.fetch;globalThis.fetch=async(url,init)=>{delivered.push(JSON.parse(init.body));return Response.json({id:'ok'})};
 try{await processNewsletterQueue(env);assert.equal(delivered.length,1);assert.doesNotMatch(delivered[0].html,/<script>alert/);assert.match(delivered[0].html,/&lt;script&gt;/);assert.equal(db.raw.prepare("SELECT status FROM newsletter_deliveries WHERE email='two@example.test'").get().status,'skipped')}finally{globalThis.fetch=old}
});
test('overlapping workers do not bypass the daily newsletter limit',async()=>{
 const {db,env}=setup();env.NEWSLETTER_DAILY_LIMIT='1';await adminNewsletters(post('/api/admin/newsletters',{requestId:'8'.repeat(32),audience:'all',subject:'Hello',message:'Note'}),env,admin);
 let calls=0;const old=globalThis.fetch;globalThis.fetch=async()=>{calls++;await new Promise(r=>setTimeout(r,20));return Response.json({id:'ok'})};try{await Promise.all([processNewsletterQueue(env),processNewsletterQueue(env)]);assert.equal(calls,1);assert.equal(db.raw.prepare("SELECT count(*) n FROM newsletter_deliveries WHERE status='sent'").get().n,1)}finally{globalThis.fetch=old}
});
test('a newly published story queues a newsletter without backfilling older stories',async()=>{
 const {db,env}=setup();await adminBlog(request('/api/admin/blog'),env);db.raw.prepare("INSERT INTO blog_posts(id,slug,title,excerpt,body,author,status,created_at,updated_at,published_at) VALUES ('blog_aaaaaaaaaaaaaaaaaaaaaaaa','old-story','Old story','Old','Text','OBI-ISM','published','2026-01-01','2026-01-01','2026-01-01')").run();await adminBlog(post('/api/admin/blog',{title:'New story',slug:'new-story',excerpt:'Fresh ideas',body:'Text',author:'OBI-ISM',status:'published'}),env);
 let calls=0;const old=globalThis.fetch;globalThis.fetch=async()=>{calls++;return Response.json({id:'accepted'})};try{await processNewsletterQueue(env);assert.equal(calls,2);assert.equal(db.raw.prepare('SELECT count(*) n FROM newsletter_campaigns').get().n,1)}finally{globalThis.fetch=old}
});
test('newsletter messages default to all valid readers and respect withdrawal',async()=>{
 const {db,env}=setup();db.raw.exec('DELETE FROM newsletter_consents');
 const body={requestId:'9'.repeat(32),audience:'all',subject:'Update',message:'Story'};
 let result=await adminNewsletters(post('/api/admin/newsletters',body),env,admin);assert.equal((await result.json()).queued,2);
 assert.equal((await newsletterPreferences(post('/api/account/newsletter',{subscribed:true},'https://attacker.test'),env,null)).status,401);
 db.raw.prepare('UPDATE obi_accounts SET email_verified=0 WHERE id=?').run('a');
 const account={id:'a',email:'one@example.test'};
 const forged=request('/api/account/newsletter',{method:'POST',headers:{origin:'https://attacker.test','content-type':'application/json'},body:JSON.stringify({subscribed:true})});
 assert.equal((await newsletterPreferences(forged,env,account)).status,403);
 assert.equal((await newsletterPreferences(post('/api/account/newsletter',{subscribed:true}),env,account)).status,200);
 const current=await newsletterPreferences(request('/api/account/newsletter'),env,account);assert.equal((await current.json()).subscribed,true);
 assert.equal((await newsletterPreferences(post('/api/account/newsletter',{subscribed:false}),env,account)).status,200);
 const later={...body,requestId:'a'.repeat(32)};result=await adminNewsletters(post('/api/admin/newsletters',later),env,admin);assert.equal((await result.json()).queued,1);
 const withdrawn=await newsletterPreferences(request('/api/account/newsletter'),env,account);assert.equal((await withdrawn.json()).subscribed,false);
});
test('a later unsubscribe suppresses a previously queued newsletter',async()=>{
 const {db,env}=setup();
 const body={requestId:'b'.repeat(32),audience:'one',email:'one@example.test',subject:'Old news',message:'Old story'};
 assert.equal((await adminNewsletters(post('/api/admin/newsletters',body),env,admin)).status,201);
 db.raw.prepare("INSERT OR REPLACE INTO newsletter_unsubscribes(email,unsubscribed_at) VALUES (?,?)").run('one@example.test','2026-12-01T00:00:00.000Z');
 let calls=0;const old=globalThis.fetch;globalThis.fetch=async()=>{calls++;return Response.json({id:'ok'})};
 try{await processNewsletterQueue(env);assert.equal(calls,0);assert.equal(db.raw.prepare('SELECT status FROM newsletter_deliveries').get().status,'skipped')}finally{globalThis.fetch=old}
});
