import { seedItems, seedPosts, seedSettings } from './seed';

// Schema. Every statement is idempotent; the Worker runs them once per isolate (cheap) so a fresh
// D1 database needs no manual migration step. Bump SCHEMA_VERSION when adding statements.
export const SCHEMA_VERSION = '3';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
     id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, pw TEXT NOT NULL,
     role TEXT NOT NULL DEFAULT 'user', created_at INTEGER NOT NULL, last_seen INTEGER)`,
  `CREATE TABLE IF NOT EXISTS sessions (
     id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS posts (
     id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, title_de TEXT, summary TEXT, summary_de TEXT,
     body TEXT NOT NULL DEFAULT '', body_de TEXT, tags TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft',
     published_at INTEGER, updated_at INTEGER NOT NULL, views INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS comments (
     id TEXT PRIMARY KEY, thread TEXT NOT NULL, parent_id TEXT, user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
     guest_name TEXT, body TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL, ip_hash TEXT)`,
  `CREATE INDEX IF NOT EXISTS comments_thread ON comments(thread, status, created_at)`,
  `CREATE TABLE IF NOT EXISTS messages (
     id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, from_admin INTEGER NOT NULL,
     body TEXT NOT NULL, created_at INTEGER NOT NULL, read_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS messages_user ON messages(user_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS contacts (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, message TEXT NOT NULL, created_at INTEGER NOT NULL,
     handled INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS items (
     id TEXT PRIMARY KEY, kind TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS items_kind ON items(kind, sort)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS page_views (path TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS rate (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS files (name TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS notes (
     id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '',
     pinned INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS notes_order ON notes(pinned DESC, updated_at DESC)`,
];

let ready: Promise<void> | null = null;

export function ensureSchema(db: D1Database): Promise<void> {
  if (!ready) {
    ready = migrate(db).catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

async function migrate(db: D1Database) {
  const v = await db
    .prepare(`SELECT value FROM settings WHERE key = 'schema_version'`)
    .first<{ value: string }>()
    .catch(() => null);
  if (v?.value === SCHEMA_VERSION) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  await db.prepare(`PRAGMA foreign_keys = ON`).run();
  const seeded = await db.prepare(`SELECT value FROM settings WHERE key = 'seeded'`).first();
  if (!seeded) await seed(db);
  await db.batch([
    db.prepare(`DELETE FROM items WHERE kind = 'beyond'`),
    db.prepare(`INSERT INTO settings (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(SCHEMA_VERSION),
  ]);
}

async function seed(db: D1Database) {
  const now = Date.now();
  const stmts: D1PreparedStatement[] = [];
  for (const [k, v] of Object.entries(seedSettings)) {
    stmts.push(db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`).bind(k, v));
  }
  seedItems.forEach((it, i) => {
    stmts.push(
      db.prepare(`INSERT INTO items (id, kind, sort, data) VALUES (?, ?, ?, ?)`).bind(crypto.randomUUID(), it.kind, i, JSON.stringify(it.data)),
    );
  });
  for (const p of seedPosts) {
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO posts (id, slug, title, title_de, summary, summary_de, body, body_de, tags, status, published_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?)`,
        )
        .bind(crypto.randomUUID(), p.slug, p.title, p.title_de, p.summary, p.summary_de, p.body, p.body_de, p.tags, now, now),
    );
  }
  stmts.push(db.prepare(`INSERT INTO settings (key, value) VALUES ('seeded', '1')`));
  await db.batch(stmts);
}
