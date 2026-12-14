const schema = `CREATE TABLE IF NOT EXISTS preview_entitlements (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  section_id TEXT NOT NULL,
  reader_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  converted_purchase_id TEXT
)`;

const initialized = new WeakSet();
const PREVIEW_CHAR_LIMIT = 2400;
const PREVIEW_PARAGRAPH_LIMIT = 5;

const token = (bytes = 24) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

export async function ensurePreviewSchema(db) {
  if (!db || initialized.has(db)) return;
  await db.prepare(schema).run();
  initialized.add(db);
}

export async function previewCatalog(db) {
  await ensurePreviewSchema(db);
  const rows = await db
    .prepare(
      "SELECT section_id,label,title,kind,position FROM book_sections WHERE kind='chapter' ORDER BY position ASC",
    )
    .all();
  return (rows.results || []).map((row) => ({
    id: row.section_id,
    label: row.label,
    title: row.title,
    kind: row.kind,
  }));
}

export async function createPreview(db, { email, sectionId, readerName = "" }) {
  await ensurePreviewSchema(db);
  const section = await db
    .prepare("SELECT section_id,label,title,kind FROM book_sections WHERE section_id=? AND kind='chapter'")
    .bind(sectionId)
    .first();
  if (!section) return { ok: false, error: "Choose an available chapter." };

  const existing = await db
    .prepare("SELECT id,section_id,status FROM preview_entitlements WHERE email=?")
    .bind(email)
    .first();
  if (existing) {
    return {
      ok: true,
      existing: true,
      id: existing.id,
      sectionId: existing.section_id,
      status: existing.status,
    };
  }

  const now = new Date().toISOString();
  const id = `prv_${token()}`;
  await db
    .prepare(
      "INSERT INTO preview_entitlements(id,email,section_id,reader_name,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
    )
    .bind(id, email, section.section_id, readerName, "active", now, now)
    .run();
  return { ok: true, existing: false, id, sectionId: section.section_id, status: "active" };
}

export async function previewForAccount(db, id, email) {
  await ensurePreviewSchema(db);
  return db
    .prepare(
      "SELECT id,email,section_id,reader_name,status,created_at,updated_at,converted_purchase_id FROM preview_entitlements WHERE id=? AND email=?",
    )
    .bind(id, email)
    .first();
}

export async function previewExcerpt(db, sectionId) {
  const section = await db
    .prepare("SELECT section_id,label,title,kind,paragraphs_json FROM book_sections WHERE section_id=? AND kind='chapter'")
    .bind(sectionId)
    .first();
  if (!section) return null;
  let paragraphs = [];
  try {
    paragraphs = JSON.parse(section.paragraphs_json);
  } catch {
    paragraphs = [];
  }
  const excerpt = [];
  let characters = 0;
  let clipped = false;
  for (const paragraph of paragraphs) {
    if (excerpt.length >= PREVIEW_PARAGRAPH_LIMIT || characters >= PREVIEW_CHAR_LIMIT) break;
    const text = String(paragraph || "").trim();
    if (!text) continue;
    const remaining = PREVIEW_CHAR_LIMIT - characters;
    if (text.length > remaining) {
      excerpt.push(`${text.slice(0, remaining).trimEnd()}…`);
      characters = PREVIEW_CHAR_LIMIT;
      clipped = true;
      break;
    }
    excerpt.push(text);
    characters += text.length;
  }
  return {
    id: section.section_id,
    label: section.label,
    title: section.title,
    kind: section.kind,
    paragraphs: excerpt,
    hasMore: clipped || excerpt.length < paragraphs.filter((paragraph) => String(paragraph || "").trim()).length,
  };
}
