import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dashboard-worker.js';

function database() {
  const raw = new DatabaseSync(':memory:');
  return {
    raw,
    exec: async (sql) => raw.exec(sql),
    prepare(sql) {
      const query = { sql, args: [], bind(...args) { query.args = args; return query; } };
      query.first = async () => raw.prepare(sql).get(...query.args) || null;
      query.all = async () => ({ results: raw.prepare(sql).all(...query.args) });
      query.run = async () => ({ meta: { changes: Number(raw.prepare(sql).run(...query.args).changes) } });
      return query;
    },
    batch: async (statements) => statements.map((statement) => ({ meta: { changes: Number(raw.prepare(statement.sql).run(...statement.args).changes) } })),
  };
}

const request = (path, init = {}) => new Request(`https://readobiism.com${path}`, init);
const post = (path, body, cookie = '') => request(path, {
  method: 'POST',
  headers: { origin: 'https://readobiism.com', 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
  body: JSON.stringify(body),
});

test('chapter preview registers a lead and returns only one selected excerpt', async () => {
  const db = database();
  const env = { OBI_DB: db };
  const registration = await worker.fetch(post('/api/account/register', { email: 'preview@example.test', password: 'password-123' }), env);
  assert.equal(registration.status, 200);
  const cookie = registration.headers.get('set-cookie').split(';')[0];
  db.raw.prepare('INSERT INTO book_sections (position,section_id,label,title,kind,paragraphs_json) VALUES (?,?,?,?,?,?)').run(1, 'chapter-one', 'CHAPTER 1', 'Character and Choice', 'chapter', JSON.stringify(['Opening paragraph.', 'Second paragraph.', 'Third paragraph.', 'Fourth paragraph.', 'Fifth paragraph.', 'Paid paragraph that must not be returned.']));
  db.raw.prepare('INSERT INTO book_sections (position,section_id,label,title,kind,paragraphs_json) VALUES (?,?,?,?,?,?)').run(2, 'chapter-two', 'CHAPTER 2', 'A Second Idea', 'chapter', JSON.stringify(['Another opening.']));

  const catalog = await worker.fetch(request('/api/preview/catalog'), env);
  assert.deepEqual((await catalog.json()).chapters.map((chapter) => chapter.id), ['chapter-one', 'chapter-two']);

  const start = await worker.fetch(post('/api/preview/start', { section_id: 'chapter-one', reader_name: 'Reader', marketing: true }, cookie), env);
  assert.equal(start.status, 200);
  const started = await start.json();
  assert.match(started.previewId, /^prv_[a-f0-9]{48}$/);
  assert.equal(db.raw.prepare('SELECT status,capture_source,lead_magnet FROM marketing_leads WHERE email=?').get('preview@example.test').status, 'nurturing');

  const preview = await worker.fetch(request(`/api/preview?preview_id=${started.previewId}`, { headers: { cookie } }), env);
  assert.equal(preview.status, 200);
  const body = await preview.json();
  assert.equal(body.access, 'preview');
  assert.equal(body.selected.id, 'chapter-one');
  assert.equal(body.selected.hasMore, true);
  assert.equal(body.selected.paragraphs.includes('Paid paragraph that must not be returned.'), false);
  assert.equal(body.chapters.find((chapter) => chapter.id === 'chapter-two').locked, true);

  const second = await worker.fetch(post('/api/preview/start', { section_id: 'chapter-two' }, cookie), env);
  assert.equal((await second.json()).sectionId, 'chapter-one');
});
