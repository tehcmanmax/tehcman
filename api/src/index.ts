import { Hono, type Context, type Next } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { marked } from 'marked';
import { ensureSchema } from './db';
import { hashPassword, newToken, safeEqual, sha256, verifyPassword } from './auth';

export { Lobby } from './lobby';

export interface Env {
  DB: D1Database;
  LOBBY: DurableObjectNamespace;
  ALLOWED_ORIGINS: string;
  ADMIN_EMAILS?: string;
  ADMIN_SETUP_CODE?: string;
  GITHUB_TOKEN?: string;
}

type User = { id: string; email: string; name: string; role: 'user' | 'admin' };
type Vars = { user: User | null; userLoaded: boolean };
type C = Context<{ Bindings: Env; Variables: Vars }>;

const SESSION_DAYS = 30;
const PRIVATE_SETTINGS = new Set(['schema_version', 'seeded']);
const now = () => Date.now();
const uid = () => crypto.randomUUID();

function weakEtag(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `W/"${(h2 >>> 0).toString(36)}-${(h1 >>> 0).toString(36)}-${s.length.toString(36)}"`;
}

function etagMatches(inm: string | undefined, etag: string): boolean {
  if (!inm || !etag) return false;
  const norm = (v: string) => v.trim().replace(/^W\//i, '');
  const target = norm(etag);
  return inm.split(',').some((part) => part.trim() === '*' || norm(part) === target);
}

function edgeCache(): Cache | null {
  try {
    return (caches as unknown as { default?: Cache })?.default ?? null;
  } catch {
    return null;
  }
}

function cacheReq(c: C, name: 'content' | 'posts'): Request {
  return new Request(new URL(`/__edge_cache/${name}`, c.req.url).toString(), { method: 'GET' });
}

async function purgeEdge(c: C, ...names: ('content' | 'posts')[]) {
  const cache = edgeCache();
  if (!cache) return;
  await Promise.all(names.map((n) => cache.delete(cacheReq(c, n)).catch(() => false)));
}

function jsonWithEtag(c: C, text: string, etag: string, cacheControl: string): Response {
  const headers: Record<string, string> = {
    'Cache-Control': cacheControl,
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
  };
  if (!cacheControl.includes('no-store') && etagMatches(c.req.header('If-None-Match'), etag)) {
    return new Response(null, { status: 304, headers });
  }
  headers['Content-Type'] = 'application/json; charset=utf-8';
  return new Response(text, { status: 200, headers });
}

class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}
const fail = (status: number, code: string, message?: string): never => {
  throw new HttpError(status, code, message);
};

const app = new Hono<{ Bindings: Env; Variables: Vars }>().basePath('/api');

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.code, message: err.message }, err.status as any);
  console.error(err);
  return c.json({ error: 'server_error', message: 'Something broke on our side.' }, 500);
});
app.notFound((c) => c.json({ error: 'not_found' }, 404));

// ---------- middleware ----------
app.use('*', async (c, next) => {
  await ensureSchema(c.env.DB);
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  // Mutating requests must come from our own pages (blocks cross-site form posts / CSRF).
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const origin = c.req.header('Origin');
    const allowed = c.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
    const self = new URL(c.req.url).origin;
    if (!origin || (origin !== self && !allowed.includes(origin))) fail(403, 'bad_origin', 'Cross-site request blocked.');
  }
  c.set('user', null);
  c.set('userLoaded', false);
  await next();
});

async function getUser(c: C): Promise<User | null> {
  if (c.get('userLoaded')) return c.get('user');
  const u = await loadUser(c);
  c.set('user', u);
  c.set('userLoaded', true);
  return u;
}

async function loadUser(c: C): Promise<User | null> {
  const token = getCookie(c, 'sid');
  if (!token) return null;
  const row = await c.env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, u.last_seen FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > ?`,
  )
    .bind(await sha256(token), now())
    .first<User & { last_seen: number | null }>();
  if (!row) return null;
  if (!row.last_seen || now() - row.last_seen > 3600_000) {
    c.executionCtx.waitUntil(c.env.DB.prepare(`UPDATE users SET last_seen = ? WHERE id = ?`).bind(now(), row.id).run());
  }
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

const requireUser = async (c: C, next: Next) => {
  if (!(await getUser(c))) fail(401, 'login_required', 'Log in first.');
  await next();
};
const requireAdmin = async (c: C, next: Next) => {
  if ((await getUser(c))?.role !== 'admin') fail(403, 'admin_only', 'Admins only.');
  await next();
};

function ip(c: C) {
  return c.req.header('CF-Connecting-IP') ?? c.req.header('X-Forwarded-For')?.split(',')[0]?.trim() ?? 'local';
}

async function rateLimit(c: C, key: string, limit: number, windowMs: number) {
  const k = `${key}:${await sha256(ip(c))}`;
  const t = now();
  const row = await c.env.DB.prepare(
    `INSERT INTO rate (key, count, reset_at) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate.reset_at < ? THEN 1 ELSE rate.count + 1 END,
       reset_at = CASE WHEN rate.reset_at < ? THEN excluded.reset_at ELSE rate.reset_at END
     RETURNING count`,
  )
    .bind(k, t + windowMs, t, t)
    .first<{ count: number }>();
  if ((row?.count ?? 0) > limit) fail(429, 'rate_limited', 'Too many requests. Try again later.');
}

async function body<T = any>(c: C): Promise<T> {
  try {
    return (await c.req.json()) as T;
  } catch {
    return fail(400, 'bad_json', 'Expected a JSON body.');
  }
}

const str = (v: unknown, min: number, max: number, field: string): string => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min) fail(400, 'invalid', `${field} is too short.`);
  if (s.length > max) fail(400, 'invalid', `${field} is too long.`);
  return s;
};
const optStr = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : null);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function startSession(c: C, userId: string) {
  const token = newToken();
  await c.env.DB.prepare(`INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)`)
    .bind(await sha256(token), userId, now() + SESSION_DAYS * 864e5)
    .run();
  setCookie(c, 'sid', token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  });
}

const adminEmails = (env: Env) =>
  (env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

// ---------- health ----------
app.get('/health', (c) => c.json({ ok: true, at: new Date().toISOString() }));

// ---------- auth ----------
app.post('/auth/register', async (c) => {
  await rateLimit(c, 'register', 5, 3600_000);
  const b = await body(c);
  const name = str(b.name, 2, 40, 'Name');
  const email = str(b.email, 3, 120, 'Email').toLowerCase();
  if (!EMAIL.test(email)) fail(400, 'invalid', 'Email looks wrong.');
  const password = str(b.password, 8, 200, 'Password');
  let role: User['role'] = 'user';
  if (adminEmails(c.env).includes(email)) {
    const code = c.env.ADMIN_SETUP_CODE ?? '';
    if (!code || !safeEqual(String(b.setupCode ?? ''), code)) fail(403, 'reserved', 'This email is reserved.');
    role = 'admin';
  }
  const exists = await c.env.DB.prepare(`SELECT 1 FROM users WHERE email = ?`).bind(email).first();
  if (exists) fail(409, 'email_taken', 'An account with this email exists. Log in instead.');
  const id = uid();
  await c.env.DB.prepare(`INSERT INTO users (id, email, name, pw, role, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(id, email, name, await hashPassword(password), role, now())
    .run();
  await startSession(c, id);
  return c.json({ user: { id, email, name, role } }, 201);
});

app.post('/auth/login', async (c) => {
  const b = await body(c);
  const email = str(b.email, 3, 120, 'Email').toLowerCase();
  await rateLimit(c, `login:${email}`, 10, 900_000);
  const row = await c.env.DB.prepare(`SELECT id, email, name, role, pw FROM users WHERE email = ?`)
    .bind(email)
    .first<User & { pw: string }>();
  // Same work whether or not the user exists, so timing does not reveal accounts.
  const ok = row ? await verifyPassword(String(b.password ?? ''), row.pw) : (await hashPassword('x'), false);
  if (!row || !ok) fail(401, 'bad_credentials', 'Wrong email or password.');
  await startSession(c, row!.id);
  return c.json({ user: { id: row!.id, email: row!.email, name: row!.name, role: row!.role } });
});

app.post('/auth/logout', async (c) => {
  const token = getCookie(c, 'sid');
  if (token) await c.env.DB.prepare(`DELETE FROM sessions WHERE id = ?`).bind(await sha256(token)).run();
  deleteCookie(c, 'sid', { path: '/' });
  return c.json({ ok: true });
});

app.get('/auth/me', async (c) => {
  const user = await getUser(c);
  if (!user) return c.json({ user: null });
  const db = c.env.DB;
  let badges: Record<string, number>;
  if (user.role === 'admin') {
    const [m, p, k] = await db.batch([
      db.prepare(`SELECT COUNT(*) n FROM messages WHERE from_admin = 0 AND read_at IS NULL`),
      db.prepare(`SELECT COUNT(*) n FROM comments WHERE status = 'pending'`),
      db.prepare(`SELECT COUNT(*) n FROM contacts WHERE handled = 0`),
    ]);
    badges = { messages: (m.results[0] as any).n, pending: (p.results[0] as any).n, contacts: (k.results[0] as any).n };
  } else {
    const m = await db.prepare(`SELECT COUNT(*) n FROM messages WHERE user_id = ? AND from_admin = 1 AND read_at IS NULL`).bind(user.id).first<{ n: number }>();
    badges = { messages: m?.n ?? 0 };
  }
  return c.json({ user, badges });
});

// ---------- account ----------
app.put('/account', requireUser, async (c) => {
  const b = await body(c);
  const name = str(b.name, 2, 40, 'Name');
  await c.env.DB.prepare(`UPDATE users SET name = ? WHERE id = ?`).bind(name, c.get('user')!.id).run();
  return c.json({ user: { ...c.get('user')!, name } });
});

app.put('/account/password', requireUser, async (c) => {
  await rateLimit(c, 'pw', 10, 3600_000);
  const b = await body(c);
  const row = await c.env.DB.prepare(`SELECT pw FROM users WHERE id = ?`).bind(c.get('user')!.id).first<{ pw: string }>();
  if (!row || !(await verifyPassword(String(b.current ?? ''), row.pw))) fail(401, 'bad_credentials', 'Current password is wrong.');
  const next = str(b.next, 8, 200, 'New password');
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE users SET pw = ? WHERE id = ?`).bind(await hashPassword(next), c.get('user')!.id),
    c.env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(c.get('user')!.id),
  ]);
  await startSession(c, c.get('user')!.id);
  return c.json({ ok: true });
});

app.get('/account/export', requireUser, async (c) => {
  const id = c.get('user')!.id;
  const db = c.env.DB;
  const [u, cm, m] = await db.batch([
    db.prepare(`SELECT id, email, name, role, created_at FROM users WHERE id = ?`).bind(id),
    db.prepare(`SELECT id, thread, body, status, created_at FROM comments WHERE user_id = ?`).bind(id),
    db.prepare(`SELECT id, from_admin, body, created_at FROM messages WHERE user_id = ?`).bind(id),
  ]);
  c.header('Content-Disposition', 'attachment; filename="tehcman-my-data.json"');
  return c.json({ exportedAt: new Date().toISOString(), user: u.results[0], comments: cm.results, messages: m.results });
});

app.delete('/account', requireUser, async (c) => {
  const b = await body(c);
  const user = c.get('user')!;
  const row = await c.env.DB.prepare(`SELECT pw FROM users WHERE id = ?`).bind(user.id).first<{ pw: string }>();
  if (!row || !(await verifyPassword(String(b.password ?? ''), row.pw))) fail(401, 'bad_credentials', 'Password is wrong.');
  if (user.role === 'admin') fail(400, 'admin_account', 'The admin account cannot delete itself here.');
  const db = c.env.DB;
  await db.batch([
    db.prepare(`DELETE FROM comments WHERE user_id = ?`).bind(user.id),
    db.prepare(`DELETE FROM messages WHERE user_id = ?`).bind(user.id),
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(user.id),
    db.prepare(`DELETE FROM users WHERE id = ?`).bind(user.id),
  ]);
  await purgeEdge(c, 'posts');
  deleteCookie(c, 'sid', { path: '/' });
  return c.json({ ok: true });
});

// ---------- public content (CMS) ----------
type ItemRow = { id: string; kind: string; sort: number; data: string };

app.get('/content', async (c) => {
  const bypass = !!getCookie(c, 'sid') || c.req.query('fresh') === '1' || (c.req.header('Cache-Control') ?? '').includes('no-cache');
  const cache = !bypass ? edgeCache() : null;
  if (cache) {
    const hit = await cache.match(cacheReq(c, 'content')).catch(() => undefined);
    if (hit) {
      const etag = hit.headers.get('ETag') ?? '';
      if (etagMatches(c.req.header('If-None-Match'), etag)) {
        return new Response(null, {
          status: 304,
          headers: { ETag: etag, 'Cache-Control': 'public, max-age=0, must-revalidate', 'X-Content-Type-Options': 'nosniff' },
        });
      }
      return new Response(hit.body, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ...(etag ? { ETag: etag } : {}),
          'Cache-Control': 'public, max-age=0, must-revalidate',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
  }
  const db = c.env.DB;
  const [s, i, f] = await db.batch([
    db.prepare(`SELECT key, value FROM settings`),
    db.prepare(`SELECT id, kind, sort, data FROM items WHERE kind != 'beyond' ORDER BY kind, sort`),
    db.prepare(`SELECT 1 FROM files WHERE name = 'cv' LIMIT 1`),
  ]);
  const settings: Record<string, string> = {};
  for (const r of s.results as { key: string; value: string }[]) if (!PRIVATE_SETTINGS.has(r.key)) settings[r.key] = r.value;
  const items = (i.results as ItemRow[]).map((r) => ({ id: r.id, kind: r.kind, sort: r.sort, data: JSON.parse(r.data) }));
  const text = JSON.stringify({ settings, items, hasCv: f.results.length > 0 });
  const etag = weakEtag(text);
  const ec = edgeCache();
  if (ec) {
    c.executionCtx.waitUntil(
      ec
        .put(
          cacheReq(c, 'content'),
          new Response(text, { headers: { 'Content-Type': 'application/json; charset=utf-8', ETag: etag, 'Cache-Control': 'public, max-age=60' } }),
        )
        .catch(() => {}),
    );
  }
  return jsonWithEtag(c, text, etag, bypass ? 'no-store' : 'public, max-age=0, must-revalidate');
});

app.get('/cv', async (c) => {
  const f = await c.env.DB.prepare(`SELECT mime, data FROM files WHERE name = 'cv'`).first<{ mime: string; data: ArrayBuffer }>();
  if (!f) fail(404, 'not_found', 'No CV uploaded.');
  return new Response(new Uint8Array(f!.data as ArrayBuffer), {
    headers: { 'Content-Type': f!.mime, 'Content-Disposition': 'inline; filename="Max-CV.pdf"', 'Cache-Control': 'public, max-age=300' },
  });
});

// Gallery images. URLs carry ?v=<upload time>, so a replaced photo gets a new URL and the
// old one can be cached forever.
const PHOTO_FULL_MAX = 1_500_000;
const PHOTO_THUMB_MAX = 400_000;
const photoFile = (id: string, thumb: boolean) => `photo:${id}${thumb ? ':t' : ''}`;
function imageMime(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}
app.get('/photos/:id', async (c) => {
  const f = await c.env.DB.prepare(`SELECT mime, data FROM files WHERE name = ?`)
    .bind(photoFile(c.req.param('id'), c.req.query('s') === 't'))
    .first<{ mime: string; data: ArrayBuffer }>();
  if (!f) fail(404, 'not_found', 'No such photo.');
  return new Response(new Uint8Array(f!.data as ArrayBuffer), {
    headers: {
      'Content-Type': f!.mime,
      'Cache-Control': c.req.query('v') ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

// Live data from the GitHub API, cached in D1 for 6 hours so we stay far below GitHub's limits.
app.get('/github', async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT s.value AS gh_user, ca.value AS cached, ca.expires_at
     FROM settings s
     LEFT JOIN cache ca ON ca.key = 'gh:' || s.value
     WHERE s.key = 'github_user'`,
  ).first<{ gh_user: string; cached: string | null; expires_at: number | null }>();
  const user = row?.gh_user;
  if (!user) return c.json({ repos: [] });
  if (row.cached && (row.expires_at ?? 0) > now()) {
    return jsonWithEtag(c, row.cached, weakEtag(row.cached), 'public, max-age=300, stale-while-revalidate=3600');
  }
  const key = `gh:${user}`;
  try {
    const headers: Record<string, string> = { 'User-Agent': 'tehcman-site', Accept: 'application/vnd.github+json' };
    if (c.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${c.env.GITHUB_TOKEN}`;
    const r = await fetch(`https://api.github.com/users/${encodeURIComponent(user)}/repos?sort=pushed&per_page=30`, { headers });
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    const repos = ((await r.json()) as any[])
      .filter((x) => !x.fork && !x.archived)
      .slice(0, 8)
      .map((x) => ({ name: x.name, description: x.description, url: x.html_url, stars: x.stargazers_count, language: x.language, pushedAt: x.pushed_at }));
    const value = JSON.stringify({ repos, fetchedAt: new Date().toISOString() });
    c.executionCtx.waitUntil(
      c.env.DB.prepare(`INSERT INTO cache (key, value, expires_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at`)
        .bind(key, value, now() + 6 * 3600_000)
        .run(),
    );
    return jsonWithEtag(c, value, weakEtag(value), 'public, max-age=300, stale-while-revalidate=3600');
  } catch (e) {
    if (row.cached) return jsonWithEtag(c, row.cached, weakEtag(row.cached), 'public, max-age=60'); // stale beats nothing
    return c.json({ repos: [], error: 'github_unavailable' });
  }
});

// ---------- posts ----------
type PostRow = {
  id: string; slug: string; title: string; title_de: string | null; summary: string | null; summary_de: string | null;
  body: string; body_de: string | null; tags: string; status: string; published_at: number | null; updated_at: number; views: number;
};
const postOut = (p: PostRow, full = false) => ({
  id: p.id,
  slug: p.slug,
  title: p.title,
  title_de: p.title_de,
  summary: p.summary,
  summary_de: p.summary_de,
  tags: p.tags ? p.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
  status: p.status,
  publishedAt: p.published_at,
  updatedAt: p.updated_at,
  views: p.views,
  ...(full ? { body: p.body, body_de: p.body_de } : {}),
});

const xmlEsc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** Wrap in CDATA; a literal "]]>" inside is split across two sections. */
const cdata = (s: string) => `<![CDATA[${s.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
/** Feed readers and importers have no base URL, so root-relative links/images must become absolute. */
const absolutize = (html: string, origin: string) => html.replace(/(\s(?:href|src))=(["'])\/(?!\/)/g, `$1=$2${origin}/`);

// Full-content RSS 2.0 feed for readers and importers (dev.to, Medium, Substack, WordPress, Feedly, ...).
// ?lang=de serves the German version of each post, falling back to English where no translation exists.
app.get('/rss.xml', async (c) => {
  const origin = new URL(c.req.url).origin;
  const de = c.req.query('lang') === 'de';
  const [settingRows, rows] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT key, value FROM settings WHERE key IN ('name', 'tagline', 'tagline_de')`),
    c.env.DB.prepare(
      `SELECT slug, title, title_de, summary, summary_de, body, body_de, tags, published_at, updated_at
       FROM posts WHERE status = 'published' ORDER BY published_at DESC LIMIT 30`,
    ),
  ]);
  const s = Object.fromEntries((settingRows.results as { key: string; value: string }[]).map((r) => [r.key, r.value]));
  const pick = (en: string | null, deText: string | null) => (de && deText) || en || '';
  const siteName = s.name || 'Max';
  const tagline = pick(s.tagline, s.tagline_de) || 'Notes on building software.';
  const posts = rows.results as PostRow[];
  const lastBuild = posts.reduce((m, p) => Math.max(m, p.updated_at, p.published_at ?? 0), 0) || now();
  const items = posts
    .map((p) => {
      const link = xmlEsc(`${origin}/blog/${p.slug}`);
      const html = absolutize(marked.parse(pick(p.body, p.body_de), { async: false, gfm: true }) as string, origin);
      const categories = (p.tags ?? '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => `      <category>${xmlEsc(t)}</category>\n`)
        .join('');
      return (
        `    <item>\n` +
        `      <title>${xmlEsc(pick(p.title, p.title_de))}</title>\n` +
        `      <link>${link}</link>\n` +
        `      <guid isPermaLink="true">${link}</guid>\n` +
        `      <pubDate>${new Date(p.published_at ?? p.updated_at).toUTCString()}</pubDate>\n` +
        `      <dc:creator>${xmlEsc(siteName)}</dc:creator>\n` +
        categories +
        `      <description>${xmlEsc(pick(p.summary, p.summary_de))}</description>\n` +
        `      <content:encoded>${cdata(html)}</content:encoded>\n` +
        `    </item>`
      );
    })
    .join('\n');
  const self = `${origin}/rss.xml${de ? '?lang=de' : ''}`;
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">\n` +
    `  <channel>\n` +
    `    <title>${xmlEsc(siteName)} — ${de ? 'Blog' : 'Writing'}</title>\n` +
    `    <link>${xmlEsc(`${origin}/blog`)}</link>\n` +
    `    <atom:link href="${xmlEsc(self)}" rel="self" type="application/rss+xml" />\n` +
    `    <description>${xmlEsc(tagline)}</description>\n` +
    `    <language>${de ? 'de' : 'en'}</language>\n` +
    `    <lastBuildDate>${new Date(lastBuild).toUTCString()}</lastBuildDate>\n` +
    `    <generator>tehcman</generator>\n` +
    `${items}\n` +
    `  </channel>\n` +
    `</rss>\n`;
  return new Response(xml, {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' },
  });
});

app.get('/posts', async (c) => {
  const bypass = !!getCookie(c, 'sid') || (c.req.header('Cache-Control') ?? '').includes('no-cache');
  const cache = !bypass ? edgeCache() : null;
  if (cache) {
    const hit = await cache.match(cacheReq(c, 'posts')).catch(() => undefined);
    if (hit) {
      const etag = hit.headers.get('ETag') ?? '';
      if (etagMatches(c.req.header('If-None-Match'), etag)) {
        return new Response(null, {
          status: 304,
          headers: { ETag: etag, 'Cache-Control': 'public, max-age=0, must-revalidate', 'X-Content-Type-Options': 'nosniff' },
        });
      }
      return new Response(hit.body, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ...(etag ? { ETag: etag } : {}),
          'Cache-Control': 'public, max-age=0, must-revalidate',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
  }
  const rows = await c.env.DB.prepare(
    `SELECT p.*, COALESCE(cc.n, 0) AS comments
     FROM posts p
     LEFT JOIN (SELECT thread, COUNT(*) n FROM comments WHERE status = 'approved' GROUP BY thread) cc
       ON cc.thread = 'post:' || p.slug
     WHERE p.status = 'published'
     ORDER BY p.published_at DESC`,
  ).all<PostRow & { comments: number }>();
  const text = JSON.stringify({ posts: rows.results.map((p) => ({ ...postOut(p), comments: p.comments })) });
  const etag = weakEtag(text);
  const ec = edgeCache();
  if (ec) {
    c.executionCtx.waitUntil(
      ec
        .put(
          cacheReq(c, 'posts'),
          new Response(text, { headers: { 'Content-Type': 'application/json; charset=utf-8', ETag: etag, 'Cache-Control': 'public, max-age=60' } }),
        )
        .catch(() => {}),
    );
  }
  return jsonWithEtag(c, text, etag, bypass ? 'no-store' : 'public, max-age=0, must-revalidate');
});

app.get('/posts/:slug', async (c) => {
  const p = await c.env.DB.prepare(`SELECT * FROM posts WHERE slug = ?`).bind(c.req.param('slug')).first<PostRow>();
  if (!p) fail(404, 'not_found', 'Post not found.');
  if (p!.status !== 'published') {
    const u = await getUser(c);
    if (u?.role !== 'admin') fail(404, 'not_found', 'Post not found.');
    return c.json({ post: postOut(p!, true) });
  }
  const text = JSON.stringify({ post: postOut(p!, true) });
  return jsonWithEtag(c, text, weakEtag(text), 'public, max-age=0, must-revalidate');
});

app.post('/posts/:slug/view', async (c) => {
  const slug = c.req.param('slug');
  // One view per visitor per post per 6 hours.
  const k = `view:${slug}:${await sha256(ip(c))}`;
  const t = now();
  const [seenRes, viewsRes] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT reset_at FROM rate WHERE key = ? AND reset_at > ?`).bind(k, t),
    c.env.DB.prepare(`SELECT views FROM posts WHERE slug = ?`).bind(slug),
  ]);
  let views = (viewsRes.results[0] as { views: number } | undefined)?.views ?? 0;
  if (!seenRes.results.length) {
    const [upd] = await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE posts SET views = views + 1 WHERE slug = ? AND status = 'published' RETURNING views`).bind(slug),
      c.env.DB.prepare(`INSERT INTO rate (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET reset_at = excluded.reset_at`).bind(k, t + 6 * 3600_000),
    ]);
    views = (upd.results[0] as { views: number } | undefined)?.views ?? views;
    c.executionCtx.waitUntil(purgeEdge(c, 'posts'));
  }
  return c.json({ views });
});

// ---------- comments ----------
type CommentRow = {
  id: string; thread: string; parent_id: string | null; user_id: string | null; guest_name: string | null; body: string;
  status: string; created_at: number; user_name: string | null; user_role: string | null;
};
const commentOut = (r: CommentRow, me: User | null) => ({
  id: r.id,
  thread: r.thread,
  parentId: r.parent_id,
  name: r.user_name ?? r.guest_name ?? 'Guest',
  verified: !!r.user_id,
  isAdmin: r.user_role === 'admin',
  isMine: !!me && r.user_id === me.id,
  body: r.body,
  status: r.status,
  createdAt: r.created_at,
});
const COMMENT_SELECT = `SELECT c.*, u.name AS user_name, u.role AS user_role FROM comments c LEFT JOIN users u ON u.id = c.user_id`;

async function validThread(c: C, thread: string) {
  if (thread === 'home') return;
  const m = /^post:([a-z0-9-]{1,80})$/.exec(thread);
  if (!m) fail(400, 'invalid', 'Unknown thread.');
  const p = await c.env.DB.prepare(`SELECT 1 FROM posts WHERE slug = ? AND status = 'published'`).bind(m![1]).first();
  if (!p) fail(404, 'not_found', 'Post not found.');
}

app.get('/comments', async (c) => {
  const thread = c.req.query('thread') ?? '';
  const me = await getUser(c);
  const rows = me
    ? await c.env.DB.prepare(
        `${COMMENT_SELECT} WHERE c.thread = ? AND (c.status = 'approved' OR c.user_id = ?) ORDER BY c.created_at ASC LIMIT 500`,
      )
        .bind(thread, me.id)
        .all<CommentRow>()
    : await c.env.DB.prepare(`${COMMENT_SELECT} WHERE c.thread = ? AND c.status = 'approved' ORDER BY c.created_at ASC LIMIT 500`)
        .bind(thread)
        .all<CommentRow>();
  return c.json({ comments: rows.results.map((r) => commentOut(r, me)) });
});

app.post('/comments', async (c) => {
  const b = await body(c);
  const me = await getUser(c);
  if (b.website) return c.json({ comment: null, status: 'pending' }, 201); // honeypot: pretend success
  await rateLimit(c, me ? `comment:${me.id}` : 'comment', me ? 20 : 5, 600_000);
  const thread = str(b.thread, 1, 100, 'Thread');
  await validThread(c, thread);
  const text = str(b.body, 1, 2000, 'Comment');
  let parentId: string | null = null;
  if (b.parentId) {
    const parent = await c.env.DB.prepare(`SELECT id, parent_id FROM comments WHERE id = ? AND thread = ?`).bind(b.parentId, thread).first<{ id: string; parent_id: string | null }>();
    if (!parent) fail(400, 'invalid', 'Reply target not found.');
    parentId = parent!.parent_id ?? parent!.id; // keep threads one level deep
  }
  const guestName = me ? null : str(b.name, 2, 40, 'Name');
  // Signed-in users publish instantly; guest comments wait for the moderator.
  const status = me ? 'approved' : 'pending';
  const id = uid();
  const createdAt = now();
  await c.env.DB.prepare(
    `INSERT INTO comments (id, thread, parent_id, user_id, guest_name, body, status, created_at, ip_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, thread, parentId, me?.id ?? null, guestName, text, status, createdAt, await sha256(ip(c)))
    .run();
  if (status === 'approved' && thread.startsWith('post:')) c.executionCtx.waitUntil(purgeEdge(c, 'posts'));
  return c.json(
    {
      comment: {
        id,
        thread,
        parentId,
        name: me?.name ?? guestName ?? 'Guest',
        verified: !!me,
        isAdmin: me?.role === 'admin',
        isMine: !!me,
        body: text,
        status,
        createdAt,
      },
      status,
    },
    201,
  );
});

app.delete('/comments/:id', requireUser, async (c) => {
  const me = c.get('user')!;
  const r = await c.env.DB.prepare(`SELECT user_id, thread FROM comments WHERE id = ?`).bind(c.req.param('id')).first<{ user_id: string | null; thread: string }>();
  if (!r) fail(404, 'not_found', 'Comment not found.');
  if (r!.user_id !== me.id && me.role !== 'admin') fail(403, 'forbidden', 'Not your comment.');
  await c.env.DB.prepare(`DELETE FROM comments WHERE id = ? OR parent_id = ?`).bind(c.req.param('id'), c.req.param('id')).run();
  if (r!.thread.startsWith('post:')) await purgeEdge(c, 'posts');
  return c.json({ ok: true });
});

// ---------- direct messages (user <-> Max) ----------
app.get('/messages', requireUser, async (c) => {
  const me = c.get('user')!;
  const rows = await c.env.DB.prepare(`SELECT id, from_admin, body, created_at, read_at FROM messages WHERE user_id = ? ORDER BY created_at ASC LIMIT 500`)
    .bind(me.id)
    .all();
  c.executionCtx.waitUntil(
    c.env.DB.prepare(`UPDATE messages SET read_at = ? WHERE user_id = ? AND from_admin = 1 AND read_at IS NULL`).bind(now(), me.id).run(),
  );
  return c.json({ messages: rows.results.map((m: any) => ({ id: m.id, fromAdmin: !!m.from_admin, body: m.body, createdAt: m.created_at, readAt: m.read_at })) });
});

app.post('/messages', requireUser, async (c) => {
  await rateLimit(c, 'dm', 20, 3600_000);
  const b = await body(c);
  const text = str(b.body, 1, 4000, 'Message');
  const id = uid();
  const at = now();
  await c.env.DB.prepare(`INSERT INTO messages (id, user_id, from_admin, body, created_at) VALUES (?, ?, 0, ?, ?)`).bind(id, c.get('user')!.id, text, at).run();
  return c.json({ message: { id, fromAdmin: false, body: text, createdAt: at, readAt: null } }, 201);
});

// ---------- contact form (no account needed) ----------
app.post('/contact', async (c) => {
  const b = await body(c);
  if (b.website) return c.json({ ok: true }, 201); // honeypot
  await rateLimit(c, 'contact', 3, 3600_000);
  const name = str(b.name, 2, 60, 'Name');
  const email = str(b.email, 3, 120, 'Email');
  if (!EMAIL.test(email)) fail(400, 'invalid', 'Email looks wrong.');
  const message = str(b.message, 5, 4000, 'Message');
  await c.env.DB.prepare(`INSERT INTO contacts (id, name, email, message, created_at) VALUES (?, ?, ?, ?, ?)`).bind(uid(), name, email, message, now()).run();
  return c.json({ ok: true }, 201);
});

// ---------- live room (cursors + chat) ----------
const lobby = (env: Env) => env.LOBBY.get(env.LOBBY.idFromName('lobby'));

app.get('/live', async (c) => {
  if (c.req.header('Upgrade') !== 'websocket') fail(426, 'upgrade_required', 'Expected a WebSocket.');
  const origin = c.req.header('Origin');
  const allowed = c.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
  if (origin && origin !== new URL(c.req.url).origin && !allowed.includes(origin)) fail(403, 'bad_origin');
  const me = await getUser(c);
  const url = new URL(c.req.url);
  const headers = new Headers({ Upgrade: 'websocket' });
  if (me) {
    headers.set('X-Peer-Auth', '1');
    headers.set('X-Peer-Name', encodeURIComponent(me.name));
    if (me.role === 'admin') headers.set('X-Peer-Admin', '1');
  }
  return lobby(c.env).fetch(`https://lobby/connect?page=${encodeURIComponent(url.searchParams.get('page') ?? '/')}`, { headers });
});

// ---------- admin ----------
const admin = new Hono<{ Bindings: Env; Variables: Vars }>();
admin.use('*', requireAdmin);

admin.get('/stats', async (c) => {
  const db = c.env.DB;
  const q = (s: string) => db.prepare(s);
  const [r, live] = await Promise.all([
    db.batch([
      q(`SELECT COUNT(*) n FROM users`),
      q(`SELECT COUNT(*) n FROM posts WHERE status = 'published'`),
      q(`SELECT COUNT(*) n FROM comments WHERE status = 'approved'`),
      q(`SELECT COUNT(*) n FROM comments WHERE status = 'pending'`),
      q(`SELECT COUNT(*) n FROM messages WHERE from_admin = 0 AND read_at IS NULL`),
      q(`SELECT COUNT(*) n FROM contacts WHERE handled = 0`),
      q(`SELECT COALESCE(SUM(views), 0) n FROM posts`),
      q(`SELECT COUNT(*) n FROM notes`),
    ]),
    lobby(c.env)
      .fetch('https://lobby/state?brief=1')
      .then((res) => res.json() as Promise<{ online: number }>),
  ]);
  const n = (i: number) => (r[i].results[0] as any).n as number;
  return c.json({ users: n(0), posts: n(1), comments: n(2), pending: n(3), unreadMessages: n(4), openContacts: n(5), postViews: n(6), notes: n(7), online: live.online });
});

// posts
admin.get('/posts', async (c) => {
  const rows = await c.env.DB.prepare(`SELECT * FROM posts ORDER BY COALESCE(published_at, updated_at) DESC`).all<PostRow>();
  return c.json({ posts: rows.results.map((p) => postOut(p, true)) });
});

function postFields(b: any) {
  const slug = str(b.slug, 1, 80, 'Slug').toLowerCase();
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) fail(400, 'invalid', 'Slug: lowercase letters, digits and dashes.');
  const status = b.status === 'published' ? 'published' : 'draft';
  const tags = Array.isArray(b.tags) ? b.tags.join(',') : String(b.tags ?? '');
  return {
    slug,
    title: str(b.title, 1, 160, 'Title'),
    title_de: optStr(b.title_de, 160),
    summary: optStr(b.summary, 400),
    summary_de: optStr(b.summary_de, 400),
    body: typeof b.body === 'string' ? b.body.slice(0, 100_000) : '',
    body_de: optStr(b.body_de, 100_000),
    tags: tags.slice(0, 200),
    status,
  };
}

admin.post('/posts', async (c) => {
  const f = postFields(await body(c));
  const id = uid();
  const t = now();
  let p: PostRow | null;
  try {
    p = await c.env.DB.prepare(
      `INSERT INTO posts (id, slug, title, title_de, summary, summary_de, body, body_de, tags, status, published_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    )
      .bind(id, f.slug, f.title, f.title_de, f.summary, f.summary_de, f.body, f.body_de, f.tags, f.status, f.status === 'published' ? t : null, t)
      .first<PostRow>();
  } catch (e: any) {
    if (String(e?.message).includes('UNIQUE')) fail(409, 'slug_taken', 'That slug is taken.');
    throw e;
  }
  await purgeEdge(c, 'posts');
  return c.json({ post: postOut(p!, true) }, 201);
});

admin.put('/posts/:id', async (c) => {
  const f = postFields(await body(c));
  const id = c.req.param('id');
  const old = await c.env.DB.prepare(`SELECT slug, published_at FROM posts WHERE id = ?`).bind(id).first<{ slug: string; published_at: number | null }>();
  if (!old) fail(404, 'not_found', 'Post not found.');
  const t = now();
  let p: PostRow | undefined;
  try {
    const [upd] = await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE posts SET slug = ?, title = ?, title_de = ?, summary = ?, summary_de = ?, body = ?, body_de = ?, tags = ?, status = ?, published_at = ?, updated_at = ?
         WHERE id = ? RETURNING *`,
      ).bind(f.slug, f.title, f.title_de, f.summary, f.summary_de, f.body, f.body_de, f.tags, f.status, old!.published_at ?? (f.status === 'published' ? t : null), t, id),
      // keep the comment thread attached if the slug changes
      c.env.DB.prepare(`UPDATE comments SET thread = ? WHERE thread = ?`).bind(`post:${f.slug}`, `post:${old!.slug}`),
    ]);
    p = upd.results[0] as PostRow | undefined;
  } catch (e: any) {
    if (String(e?.message).includes('UNIQUE')) fail(409, 'slug_taken', 'That slug is taken.');
    throw e;
  }
  await purgeEdge(c, 'posts');
  return c.json({ post: postOut(p!, true) });
});

admin.delete('/posts/:id', async (c) => {
  const p = await c.env.DB.prepare(`SELECT slug FROM posts WHERE id = ?`).bind(c.req.param('id')).first<{ slug: string }>();
  if (!p) fail(404, 'not_found', 'Post not found.');
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM comments WHERE thread = ?`).bind(`post:${p!.slug}`),
    c.env.DB.prepare(`DELETE FROM posts WHERE id = ?`).bind(c.req.param('id')),
  ]);
  await purgeEdge(c, 'posts');
  return c.json({ ok: true });
});

// personal notes (strictly admin-only — never returned from public endpoints or RSS)
type NoteRow = {
  id: string; title: string; body: string; tags: string; pinned: number; created_at: number; updated_at: number;
};
const noteOut = (r: NoteRow) => ({
  id: r.id,
  title: r.title,
  body: r.body,
  tags: r.tags ? r.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
  pinned: !!r.pinned,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
function noteFields(b: any) {
  const tags = Array.isArray(b.tags) ? b.tags.join(',') : String(b.tags ?? '');
  return {
    title: str(b.title, 1, 200, 'Title'),
    body: typeof b.body === 'string' ? b.body.slice(0, 200_000) : '',
    tags: tags.slice(0, 240),
    pinned: b.pinned ? 1 : 0,
  };
}

admin.get('/notes', async (c) => {
  const rows = await c.env.DB.prepare(`SELECT * FROM notes ORDER BY pinned DESC, updated_at DESC LIMIT 500`).all<NoteRow>();
  return c.json({ notes: rows.results.map(noteOut) });
});

admin.get('/notes/:id', async (c) => {
  const row = await c.env.DB.prepare(`SELECT * FROM notes WHERE id = ?`).bind(c.req.param('id')).first<NoteRow>();
  if (!row) fail(404, 'not_found', 'Note not found.');
  return c.json({ note: noteOut(row!) });
});

admin.post('/notes', async (c) => {
  const f = noteFields(await body(c));
  const id = uid();
  const t = now();
  const row = await c.env.DB.prepare(
    `INSERT INTO notes (id, title, body, tags, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`,
  )
    .bind(id, f.title, f.body, f.tags, f.pinned, t, t)
    .first<NoteRow>();
  return c.json({ note: noteOut(row!) }, 201);
});

admin.put('/notes/:id', async (c) => {
  const f = noteFields(await body(c));
  const id = c.req.param('id');
  const t = now();
  const row = await c.env.DB.prepare(
    `UPDATE notes SET title = ?, body = ?, tags = ?, pinned = ?, updated_at = ? WHERE id = ? RETURNING *`,
  )
    .bind(f.title, f.body, f.tags, f.pinned, t, id)
    .first<NoteRow>();
  if (!row) fail(404, 'not_found', 'Note not found.');
  return c.json({ note: noteOut(row!) });
});

admin.delete('/notes/:id', async (c) => {
  const r = await c.env.DB.prepare(`DELETE FROM notes WHERE id = ?`).bind(c.req.param('id')).run();
  if (!r.meta.changes) fail(404, 'not_found', 'Note not found.');
  return c.json({ ok: true });
});

// comments moderation
admin.get('/comments', async (c) => {
  const status = c.req.query('status');
  const rows = await c.env.DB.prepare(
    `${COMMENT_SELECT} ${status === 'pending' ? `WHERE c.status = 'pending'` : ''} ORDER BY c.created_at DESC LIMIT 300`,
  ).all<CommentRow>();
  return c.json({ comments: rows.results.map((r) => commentOut(r, c.get('user'))) });
});

admin.post('/comments/:id/approve', async (c) => {
  const r = await c.env.DB.prepare(`UPDATE comments SET status = 'approved' WHERE id = ?`).bind(c.req.param('id')).run();
  if (!r.meta.changes) fail(404, 'not_found', 'Comment not found.');
  await purgeEdge(c, 'posts');
  return c.json({ ok: true });
});

// inbox
admin.get('/inbox', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT u.id, u.name, u.email,
       (SELECT body FROM messages WHERE user_id = u.id ORDER BY created_at DESC LIMIT 1) AS last_body,
       (SELECT MAX(created_at) FROM messages WHERE user_id = u.id) AS last_at,
       (SELECT COUNT(*) FROM messages WHERE user_id = u.id AND from_admin = 0 AND read_at IS NULL) AS unread
     FROM users u WHERE EXISTS (SELECT 1 FROM messages WHERE user_id = u.id) ORDER BY last_at DESC`,
  ).all<any>();
  return c.json({
    conversations: rows.results.map((r) => ({ userId: r.id, name: r.name, email: r.email, lastBody: r.last_body, lastAt: r.last_at, unread: r.unread })),
  });
});

admin.get('/inbox/:userId', async (c) => {
  const userId = c.req.param('userId');
  const [uRes, mRes] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT id, name, email FROM users WHERE id = ?`).bind(userId),
    c.env.DB.prepare(`SELECT id, from_admin, body, created_at, read_at FROM messages WHERE user_id = ? ORDER BY created_at ASC`).bind(userId),
  ]);
  const user = uRes.results[0];
  if (!user) fail(404, 'not_found', 'User not found.');
  c.executionCtx.waitUntil(
    c.env.DB.prepare(`UPDATE messages SET read_at = ? WHERE user_id = ? AND from_admin = 0 AND read_at IS NULL`).bind(now(), userId).run(),
  );
  return c.json({ user, messages: (mRes.results as any[]).map((m) => ({ id: m.id, fromAdmin: !!m.from_admin, body: m.body, createdAt: m.created_at, readAt: m.read_at })) });
});

admin.post('/inbox/:userId', async (c) => {
  const userId = c.req.param('userId');
  const user = await c.env.DB.prepare(`SELECT id FROM users WHERE id = ?`).bind(userId).first();
  if (!user) fail(404, 'not_found', 'User not found.');
  const text = str((await body(c)).body, 1, 4000, 'Message');
  const id = uid();
  const at = now();
  await c.env.DB.prepare(`INSERT INTO messages (id, user_id, from_admin, body, created_at) VALUES (?, ?, 1, ?, ?)`).bind(id, userId, text, at).run();
  return c.json({ message: { id, fromAdmin: true, body: text, createdAt: at, readAt: null } }, 201);
});

// contact form submissions
admin.get('/contacts', async (c) => {
  const rows = await c.env.DB.prepare(`SELECT * FROM contacts ORDER BY created_at DESC LIMIT 300`).all<any>();
  return c.json({ contacts: rows.results.map((r) => ({ id: r.id, name: r.name, email: r.email, message: r.message, createdAt: r.created_at, handled: !!r.handled })) });
});
admin.put('/contacts/:id', async (c) => {
  const b = await body(c);
  await c.env.DB.prepare(`UPDATE contacts SET handled = ? WHERE id = ?`).bind(b.handled ? 1 : 0, c.req.param('id')).run();
  return c.json({ ok: true });
});
admin.delete('/contacts/:id', async (c) => {
  await c.env.DB.prepare(`DELETE FROM contacts WHERE id = ?`).bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

// users
admin.get('/users', async (c) => {
  const rows = await c.env.DB.prepare(`SELECT id, email, name, role, created_at, last_seen FROM users ORDER BY created_at DESC LIMIT 500`).all<any>();
  return c.json({ users: rows.results.map((u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, createdAt: u.created_at, lastSeen: u.last_seen })) });
});
admin.delete('/users/:id', async (c) => {
  const id = c.req.param('id');
  if (id === c.get('user')!.id) fail(400, 'invalid', 'You cannot delete yourself.');
  const db = c.env.DB;
  await db.batch([
    db.prepare(`DELETE FROM comments WHERE user_id = ?`).bind(id),
    db.prepare(`DELETE FROM messages WHERE user_id = ?`).bind(id),
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(id),
    db.prepare(`DELETE FROM users WHERE id = ? AND role != 'admin'`).bind(id),
  ]);
  await purgeEdge(c, 'posts');
  return c.json({ ok: true });
});

// site content: settings + items
admin.put('/settings', async (c) => {
  const b = await body<Record<string, unknown>>(c);
  const stmts = Object.entries(b)
    .filter(([k]) => /^[a-z0-9_]{1,40}$/.test(k) && !PRIVATE_SETTINGS.has(k))
    .map(([k, v]) =>
      c.env.DB.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(k, String(v ?? '').slice(0, 20_000)),
    );
  if (stmts.length) await c.env.DB.batch(stmts);
  await purgeEdge(c, 'content');
  return c.json({ ok: true, updated: stmts.length });
});

const KINDS = new Set(['experience', 'education', 'project', 'skill', 'language', 'cert', 'photo']);
admin.post('/items', async (c) => {
  const b = await body(c);
  if (!KINDS.has(b.kind)) fail(400, 'invalid', 'Unknown kind.');
  if (typeof b.data !== 'object' || !b.data) fail(400, 'invalid', 'data must be an object.');
  const data = JSON.stringify(b.data);
  if (data.length > 20_000) fail(400, 'invalid', 'Item too large.');
  const id = uid();
  const explicitSort = Number.isFinite(b.sort) ? b.sort : null;
  const row = await c.env.DB.prepare(
    `INSERT INTO items (id, kind, sort, data)
     VALUES (?, ?, COALESCE(?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM items)), ?)
     RETURNING sort`,
  )
    .bind(id, b.kind, explicitSort, data)
    .first<{ sort: number }>();
  await purgeEdge(c, 'content');
  return c.json({ item: { id, kind: b.kind, sort: row?.sort ?? 0, data: b.data } }, 201);
});
admin.put('/items/:id', async (c) => {
  const b = await body(c);
  if (typeof b.data !== 'object' || !b.data) fail(400, 'invalid', 'data must be an object.');
  const data = JSON.stringify(b.data);
  if (data.length > 20_000) fail(400, 'invalid', 'Item too large.');
  const r = await c.env.DB.prepare(`UPDATE items SET data = ?, sort = COALESCE(?, sort) WHERE id = ?`)
    .bind(data, Number.isFinite(b.sort) ? b.sort : null, c.req.param('id'))
    .run();
  if (!r.meta.changes) fail(404, 'not_found', 'Item not found.');
  await purgeEdge(c, 'content');
  return c.json({ ok: true });
});
admin.delete('/items/:id', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM items WHERE id = ?`).bind(id),
    // Photo items own two image files; drop them with the item.
    c.env.DB.prepare(`DELETE FROM files WHERE name IN (?, ?)`).bind(photoFile(id, false), photoFile(id, true)),
  ]);
  await purgeEdge(c, 'content');
  return c.json({ ok: true });
});

// CV upload (PDF, stored in D1)
admin.put('/cv', async (c) => {
  const buf = await c.req.arrayBuffer();
  if (buf.byteLength < 100 || buf.byteLength > 1_500_000) fail(400, 'invalid', 'PDF must be under 1.5 MB.');
  const head = new TextDecoder().decode(buf.slice(0, 5));
  if (head !== '%PDF-') fail(400, 'invalid', 'Only PDF files.');
  await c.env.DB.prepare(`INSERT INTO files (name, mime, data, updated_at) VALUES ('cv', 'application/pdf', ?, ?) ON CONFLICT(name) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`)
    .bind(new Uint8Array(buf), now())
    .run();
  await purgeEdge(c, 'content');
  return c.json({ ok: true });
});
admin.delete('/cv', async (c) => {
  await c.env.DB.prepare(`DELETE FROM files WHERE name = 'cv'`).run();
  await purgeEdge(c, 'content');
  return c.json({ ok: true });
});

// Gallery photos: metadata is a `photo` item, the image bytes live in `files`.
// The admin page resizes in the browser and uploads a full image and a thumbnail.
admin.put('/photos/:id', async (c) => {
  const id = c.req.param('id');
  const thumb = c.req.query('s') === 't';
  const buf = await c.req.arrayBuffer();
  const max = thumb ? PHOTO_THUMB_MAX : PHOTO_FULL_MAX;
  if (buf.byteLength < 100 || buf.byteLength > max) fail(400, 'invalid', `Image must be under ${Math.round(max / 1000)} KB.`);
  const mime = imageMime(new Uint8Array(buf, 0, 12));
  if (!mime) fail(400, 'invalid', 'Only JPEG, PNG or WebP images.');
  const item = await c.env.DB.prepare(`SELECT 1 FROM items WHERE id = ? AND kind = 'photo'`).bind(id).first();
  if (!item) fail(404, 'not_found', 'Photo not found.');
  await c.env.DB.prepare(
    `INSERT INTO files (name, mime, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(name) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at`,
  )
    .bind(photoFile(id, thumb), mime, new Uint8Array(buf), now())
    .run();
  return c.json({ ok: true });
});

// live room moderation
admin.post('/live/clear', async (c) => c.json(await (await lobby(c.env).fetch('https://lobby/clear', { method: 'POST' })).json()));
admin.delete('/live/:id', async (c) =>
  c.json(await (await lobby(c.env).fetch(`https://lobby/delete?id=${encodeURIComponent(c.req.param('id'))}`, { method: 'POST' })).json()),
);

app.route('/admin', admin);

export default {
  fetch: app.fetch,
  async scheduled(_e: ScheduledController, env: Env) {
    await ensureSchema(env.DB);
    const t = now();
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM sessions WHERE expires_at < ?`).bind(t),
      env.DB.prepare(`DELETE FROM rate WHERE reset_at < ?`).bind(t),
      env.DB.prepare(`DELETE FROM cache WHERE expires_at < ?`).bind(t - 7 * 864e5),
    ]);
  },
} satisfies ExportedHandler<Env>;
