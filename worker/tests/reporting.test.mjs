import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from '../dashboard-worker.js';
function database(){const raw=new DatabaseSync(':memory:');return {raw,exec:async sql=>raw.exec(sql),prepare(sql){const q={args:[],bind(...args){q.args=args;return q},first:async()=>raw.prepare(sql).get(...q.args)||null,all:async()=>({results:raw.prepare(sql).all(...q.args)}),run:async()=>({meta:{changes:Number(raw.prepare(sql).run(...q.args).changes)}})};return q}}}
const req=(path,init={})=>new Request('https://readobiism.com'+path,init);
test('reporting requires an admin and preserves tracked analytics while saving adjustments',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-03T12:00:00Z')});
 const db=database();db.raw.exec("CREATE TABLE purchases(granted_at TEXT,amount_cents INTEGER,status TEXT); INSERT INTO purchases VALUES ('2026-12-03T10:00:00Z',699500,'active'),('2026-12-03T11:00:00Z',0,'active')");
 const env={OBI_DB:db,OBI_ADMIN_EMAIL:'admin@example.test',OBI_ADMIN_PASSWORD:'a'.repeat(32)};
 assert.equal((await worker.fetch(req('/api/admin/reporting'),env)).status,401);
 const login=await worker.fetch(req('/api/admin/login',{method:'POST',headers:{origin:'https://readobiism.com','content-type':'application/json'},body:JSON.stringify({email:env.OBI_ADMIN_EMAIL,password:env.OBI_ADMIN_PASSWORD})}),env);const cookie=login.headers.get('set-cookie').split(';')[0];
 const save=(body,origin='https://readobiism.com')=>worker.fetch(req('/api/admin/reporting',{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify(body)}),env);
 const input={day:'2026-12-03',browsers:3,views:10,attempts:1,handoffs:0,sales:1,source:'Facebook',note:'Missing activity'};
 assert.equal((await save(input,'https://evil.test')).status,403);assert.equal((await save({...input,views:1.5})).status,400);assert.equal((await save({...input,day:'2026-02-30'})).status,400);
 assert.equal((await save(input)).status,200);
 const result=await (await worker.fetch(req('/api/admin/reporting',{headers:{cookie}}),env)).json();assert.equal(result.adjustments[0].views,10);assert.equal(result.adjustments[0].source,'Facebook');assert.equal(result.sales[0].total,1);assert.equal(result.days.length,0);
 assert.equal((await save({...input,views:12})).status,200);assert.equal(db.raw.prepare('SELECT count(*) as n FROM reporting_adjustments').get().n,1);
});
