const initialized = new WeakSet();

const schema = `
CREATE TABLE IF NOT EXISTS account_devices (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  device_hash TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT '',
  operating_system TEXT NOT NULL DEFAULT '',
  browser TEXT NOT NULL DEFAULT '',
  pwa INTEGER NOT NULL DEFAULT 0,
  nickname TEXT NOT NULL DEFAULT '',
  first_seen_at TEXT NOT NULL,
  last_active_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  revoked_at TEXT,
  UNIQUE(account_id, device_hash)
);
CREATE TABLE IF NOT EXISTS account_recovery_verification (account_id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS account_reader_preferences (account_id TEXT PRIMARY KEY, font_scale REAL NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS account_device_sessions (
  account_id TEXT NOT NULL, device_id TEXT NOT NULL, token_hash TEXT NOT NULL,
  PRIMARY KEY(account_id, device_id, token_hash)
);
CREATE INDEX IF NOT EXISTS account_devices_account_idx ON account_devices(account_id, last_active_at);
`;

const id = () => `dev_${Array.from(crypto.getRandomValues(new Uint8Array(18)), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;

export async function ensureAccountDeviceSchema(db) {
  if (!db || initialized.has(db)) return;
  const statements = schema.split(";").map((statement) => statement.trim()).filter(Boolean);
  if (typeof db.batch === "function") {
    await db.batch(statements.map((statement) => db.prepare(statement)));
    initialized.add(db);
    return;
  }
  if (typeof db.exec === "function") {
    await db.exec(schema);
    initialized.add(db);
    return;
  }
  for (const statement of statements) {
    const prepared = db.prepare(statement);
    if (typeof prepared.run === "function") await prepared.run();
  }
  initialized.add(db);
}

function clean(value, max = 80) {
  return String(value || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
}

async function revokeOtherActiveDevices(db, accountId, currentDeviceId, now) {
  await db.prepare(
    "UPDATE account_devices SET status='revoked',revoked_at=? WHERE account_id=? AND status='active' AND id<>?",
  ).bind(now, accountId, currentDeviceId).run();
  // Remove the account sessions that were registered to the devices being
  // moved off the account. The new account session remains valid.
  await db.prepare(
    "DELETE FROM obi_account_sessions WHERE account_id=? AND token_hash IN (SELECT token_hash FROM account_device_sessions WHERE account_id=? AND device_id<>?)",
  ).bind(accountId, accountId, currentDeviceId).run();
  await db.prepare(
    "DELETE FROM account_device_sessions WHERE account_id=? AND device_id<>?",
  ).bind(accountId, currentDeviceId).run();
}

export async function registerAccountDevice(db, { accountId, deviceHash, metadata = {}, nickname = "" }) {
  await ensureAccountDeviceSchema(db);
  if (!accountId || !deviceHash) return null;
  const now = new Date().toISOString();
  const values = {
    platform: clean(metadata.platform, 40),
    operatingSystem: clean(metadata.operatingSystem, 40),
    browser: clean(metadata.browser, 60),
    pwa: metadata.pwa ? 1 : 0,
    nickname: clean(nickname, 80),
  };
  const existing = await db.prepare("SELECT id,nickname FROM account_devices WHERE account_id=? AND device_hash=?")
    .bind(accountId, deviceHash)
    .first();
  if (existing) {
    await db.prepare(
      "UPDATE account_devices SET platform=?,operating_system=?,browser=?,pwa=?,nickname=CASE WHEN ?<>'' THEN ? ELSE nickname END,last_active_at=?,status='active',revoked_at=NULL WHERE id=?",
    ).bind(values.platform, values.operatingSystem, values.browser, values.pwa, values.nickname, values.nickname, now, existing.id).run();
    await revokeOtherActiveDevices(db, accountId, existing.id, now);
    return { ...existing, ...values, last_active_at: now, status: "active" };
  }
  const deviceId = id();
  await db.prepare(
    "INSERT INTO account_devices(id,account_id,device_hash,platform,operating_system,browser,pwa,nickname,first_seen_at,last_active_at,status) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
  ).bind(deviceId, accountId, deviceHash, values.platform, values.operatingSystem, values.browser, values.pwa, values.nickname, now, now, "active").run();
  await revokeOtherActiveDevices(db, accountId, deviceId, now);
  return { id: deviceId, ...values, first_seen_at: now, last_active_at: now, status: "active" };
}

export async function listAccountDevices(db, accountId, currentHash = "") {
  await ensureAccountDeviceSchema(db);
  const rows = await db.prepare(
    "SELECT id,platform,operating_system,browser,pwa,nickname,first_seen_at,last_active_at,status,revoked_at,device_hash FROM account_devices WHERE account_id=? ORDER BY last_active_at DESC",
  ).bind(accountId).all();
  return (rows.results || []).map((row) => ({
    id: row.id,
    platform: row.platform,
    operating_system: row.operating_system,
    browser: row.browser,
    pwa: Number(row.pwa) === 1,
    nickname: row.nickname,
    first_seen_at: row.first_seen_at,
    last_active_at: row.last_active_at,
    status: row.status,
    revoked_at: row.revoked_at,
    current: Boolean(currentHash && row.device_hash === currentHash),
  }));
}

export async function touchActiveAccountDevice(db, { accountId, deviceHash, metadata = {} }) {
  await ensureAccountDeviceSchema(db);
  const existing = await db.prepare(
    "SELECT id,nickname,first_seen_at,status FROM account_devices WHERE account_id=? AND device_hash=?",
  ).bind(accountId, deviceHash).first();
  if (!existing || existing.status !== "active") return null;
  const now = new Date().toISOString();
  const values = {
    platform: clean(metadata.platform, 40),
    operatingSystem: clean(metadata.operatingSystem, 40),
    browser: clean(metadata.browser, 60),
    pwa: metadata.pwa ? 1 : 0,
  };
  await db.prepare(
    "UPDATE account_devices SET platform=?,operating_system=?,browser=?,pwa=?,last_active_at=? WHERE id=? AND status='active'",
  ).bind(values.platform, values.operatingSystem, values.browser, values.pwa, now, existing.id).run();
  await revokeOtherActiveDevices(db, accountId, existing.id, now);
  return { ...existing, ...values, last_active_at: now, status: "active" };
}

export async function revokeAccountDevice(db, accountId, deviceId) {
  await ensureAccountDeviceSchema(db);
  const now = new Date().toISOString();
  const result = await db.prepare(
    "UPDATE account_devices SET status='revoked',revoked_at=? WHERE id=? AND account_id=?",
  ).bind(now, deviceId, accountId).run();
  if (result?.meta?.changes) {
    await db.prepare("DELETE FROM obi_account_sessions WHERE account_id=? AND token_hash IN (SELECT token_hash FROM account_device_sessions WHERE account_id=? AND device_id=?)")
      .bind(accountId, accountId, deviceId).run();
    await db.prepare("DELETE FROM account_device_sessions WHERE account_id=? AND device_id=?").bind(accountId, deviceId).run();
  }
  return Boolean(result?.meta?.changes);
}
