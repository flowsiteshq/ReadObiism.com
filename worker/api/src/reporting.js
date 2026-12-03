import { analyticsSummary } from './analytics.js';
const response = (body, status=200) => new Response(JSON.stringify(body), {status, headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
const validDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10) === value;
const fields = ['browsers','views','attempts','handoffs','sales'];
async function ensure(db) { await db.prepare(`CREATE TABLE IF NOT EXISTS reporting_adjustments (day TEXT PRIMARY KEY, browsers INTEGER NOT NULL DEFAULT 0, views INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, handoffs INTEGER NOT NULL DEFAULT 0, sales INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL, updated_by TEXT NOT NULL)`).run(); }
export async function adminReporting(request, env, admin) {
 const db=env.OBI_DB;
 if(request.method==='GET') {
  await ensure(db);
  const analytics=await (await analyticsSummary(env)).json();
  const adjustments=await db.prepare('SELECT day,browsers,views,attempts,handoffs,sales,source,note,updated_at FROM reporting_adjustments WHERE day>=? AND day<=? ORDER BY day DESC').bind(analytics.start,analytics.today).all();
  const sales=await db.prepare("SELECT date(granted_at,'+1 hour') AS day,COUNT(*) AS total FROM purchases WHERE amount_cents>0 AND status='active' AND date(granted_at,'+1 hour') BETWEEN ? AND ? GROUP BY day ORDER BY day").bind(analytics.start,analytics.today).all();
  return response({ ...analytics, adjustments:adjustments.results, sales:sales.results });
 }
 if(request.method!=='POST')return response({error:'Method not allowed.'},405);
 if(request.headers.get('origin')!==new URL(request.url).origin || !(request.headers.get('content-type')||'').toLowerCase().startsWith('application/json')) return response({error:'Request not allowed.'},403);
 const raw=await request.text(); if(raw.length>4096)return response({error:'Request is too large.'},413);
 let input;try{input=JSON.parse(raw)}catch{return response({error:'Invalid request.'},400)}
 if(!input || typeof input!=='object' || !validDay(input.day)||!fields.every(k=>Number.isSafeInteger(input[k]) && Math.abs(input[k])<=10000000)||typeof input.source!=='string'||input.source.length>100||typeof input.note!=='string'||input.note.length>500) return response({error:'Please provide a valid date, whole numbers, source and note.'},400);
 await ensure(db);
 await db.prepare(`INSERT INTO reporting_adjustments(day,browsers,views,attempts,handoffs,sales,source,note,updated_at,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(day) DO UPDATE SET browsers=excluded.browsers,views=excluded.views,attempts=excluded.attempts,handoffs=excluded.handoffs,sales=excluded.sales,source=excluded.source,note=excluded.note,updated_at=excluded.updated_at,updated_by=excluded.updated_by`).bind(input.day,...fields.map(k=>input[k]),input.source.trim(),input.note.trim(),new Date().toISOString(),admin.admin_email).run();
 return response({ok:true});
}
