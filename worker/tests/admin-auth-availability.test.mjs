import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAdminAuth } from '../api/src/admin-auth.js';
const env = db => ({ OBI_DB: db, OBI_ADMIN_EMAIL: 'admin@example.test', OBI_ADMIN_PASSWORD: 'a'.repeat(32) });
const request = (path, options={}) => new Request('https://readobiism.com'+path, options);
test('anonymous admin checks do not require the database', async () => {
 const db={exec(){throw Error('database unavailable')},prepare(){throw Error('database unavailable')}};
 for(const path of ['/api/admin/session','/api/admin/pricing']) { const res=await handleAdminAuth(request(path),env(db)); assert.equal(res.status,401); }
 const out=await handleAdminAuth(request('/api/admin/logout',{method:'POST',headers:{origin:'https://readobiism.com'}}),env(db)); assert.equal(out.status,200);
});
test('admin session lookup initializes missing local schema and stays unauthenticated', async () => {
 let exists=false, setups=0, queries=0; const db={exec:async()=>{setups++;exists=true},prepare(){return {bind(){return {first:async()=>{queries++;if(!exists)throw Error('D1_ERROR: no such table: admin_sessions');return null}}}}}};
 const res=await handleAdminAuth(request('/api/admin/session',{headers:{cookie:'obi_admin_session='+ 'a'.repeat(64)}}),env(db));
 assert.equal(res.status,401);assert.equal(setups,1);assert.equal(queries,2);
});
test('admin lookup propagates database failures instead of accepting a session', async () => {
 const db={prepare(){return {bind(){return {first:async()=>{throw Error('D1 unavailable')}}}}}};
 await assert.rejects(handleAdminAuth(request('/api/admin/session',{headers:{cookie:'obi_admin_session='+ 'a'.repeat(64)}}),env(db)),/D1 unavailable/);
});
