// API contract tests. Run against any implementation (Cloudflare Worker or the Quarkus twin):
//   BASE=http://localhost:8790 ADMIN_EMAIL=admin@example.com SETUP_CODE=dev-setup-code node --test test/
// Set SKIP_LIVE=1 for backends without the realtime lobby.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.BASE ?? 'http://localhost:8790';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@example.com';
const SETUP_CODE = process.env.SETUP_CODE ?? 'dev-setup-code';
const ORIGIN = process.env.ORIGIN ?? new URL(BASE).origin;
const tag = Date.now().toString(36);
// A fresh client IP per run keeps local re-runs clear of the rate limits (Cloudflare's edge overwrites it in production).
const FAKE_IP = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

class Client {
  cookie = '';
  async req(method, path, body, extra = {}) {
    const headers = { Origin: ORIGIN, 'CF-Connecting-IP': FAKE_IP, ...(extra.headers ?? {}) };
    if (this.cookie) headers.Cookie = this.cookie;
    let payload = body;
    if (body !== undefined && !(body instanceof Uint8Array)) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const r = await fetch(BASE + '/api' + path, { method, headers, body: payload, redirect: 'manual' });
    const set = r.headers.getSetCookie?.() ?? [];
    for (const c of set) {
      const [kv] = c.split(';');
      const [k, v] = kv.split('=');
      if (k === 'sid') this.cookie = v ? `sid=${v}` : '';
      if (/Max-Age=0|expires=Thu, 01 Jan 1970/i.test(c) && k === 'sid') this.cookie = '';
    }
    const ct = r.headers.get('content-type') ?? '';
    const data = ct.includes('json') ? await r.json() : await r.text();
    return { status: r.status, data, headers: r.headers };
  }
  get = (p) => this.req('GET', p);
  post = (p, b = {}) => this.req('POST', p, b);
  put = (p, b = {}) => this.req('PUT', p, b);
  del = (p, b) => this.req('DELETE', p, b);
}

const guest = new Client();
const alice = new Client();
const admin = new Client();
const aliceEmail = `alice-${tag}@example.com`;
let aliceId;

test('health and public content', async () => {
  assert.equal((await guest.get('/health')).status, 200);
  const c = await guest.get('/content');
  assert.equal(c.status, 200);
  assert.ok(c.data.settings.name);
  assert.ok(c.data.items.some((i) => i.kind === 'experience'));
  assert.equal(c.data.settings.schema_version, undefined, 'internal settings stay private');
  const p = await guest.get('/posts');
  assert.ok(p.data.posts.length >= 1);
  const one = await guest.get('/posts/' + p.data.posts[0].slug);
  assert.ok(one.data.post.body.length > 10);
  assert.equal((await guest.get('/posts/does-not-exist')).status, 404);
  const rss = await guest.get('/rss.xml');
  assert.equal(rss.status, 200);
  assert.ok(rss.headers.get('content-type')?.includes('rss+xml'));
  assert.ok(rss.data.includes('<rss version="2.0"') && rss.data.includes(p.data.posts[0].slug));
  // Full content so other apps can import whole posts, not just teasers
  assert.ok(rss.data.includes('<content:encoded><![CDATA[<'), 'feed carries rendered post HTML');
  assert.ok(rss.data.includes('<language>en</language>'));
  const rssDe = await guest.get('/rss.xml?lang=de');
  assert.equal(rssDe.status, 200);
  assert.ok(rssDe.data.includes('<language>de</language>') && rssDe.data.includes('rss.xml?lang=de'));
});

test('cross-site writes are blocked', async () => {
  const r = await guest.req('POST', '/contact', { name: 'x', email: 'x@y.z', message: 'hello there' }, { headers: { Origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
});

test('register, me, logout, login', async () => {
  const bad = await alice.post('/auth/register', { name: 'A', email: 'nope', password: '123' });
  assert.equal(bad.status, 400);
  const r = await alice.post('/auth/register', { name: 'Alice Test', email: aliceEmail, password: 'alice-pass-1' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  aliceId = r.data.user.id;
  assert.equal(r.data.user.role, 'user');
  assert.equal((await alice.get('/auth/me')).data.user.email, aliceEmail);
  assert.equal((await guest.post('/auth/register', { name: 'Dup', email: aliceEmail, password: 'whatever-1' })).status, 409);
  await alice.post('/auth/logout');
  assert.equal((await alice.get('/auth/me')).data.user, null);
  assert.equal((await alice.post('/auth/login', { email: aliceEmail, password: 'wrong-pass' })).status, 401);
  const ok = await alice.post('/auth/login', { email: aliceEmail, password: 'alice-pass-1' });
  assert.equal(ok.status, 200);
  assert.equal((await alice.get('/auth/me')).data.user.name, 'Alice Test');
});

test('admin email is reserved without the setup code', async () => {
  const r = await guest.post('/auth/register', { name: 'Impostor', email: ADMIN_EMAIL, password: 'impostor-1' });
  assert.equal(r.status, 403);
  let a = await admin.post('/auth/register', { name: 'Max', email: ADMIN_EMAIL, password: 'admin-pass-1', setupCode: SETUP_CODE });
  if (a.status === 409) a = await admin.post('/auth/login', { email: ADMIN_EMAIL, password: 'admin-pass-1' });
  assert.ok([200, 201].includes(a.status), JSON.stringify(a.data));
  assert.equal(a.data.user.role, 'admin');
});

test('comments: guests are moderated, signed-in users publish instantly', async () => {
  const g = await guest.post('/comments', { thread: 'home', name: 'Guest Gary', body: `guest comment ${tag}` });
  assert.equal(g.status, 201);
  assert.equal(g.data.status, 'pending');
  let list = await guest.get('/comments?thread=home');
  assert.ok(!list.data.comments.some((c) => c.body === `guest comment ${tag}`), 'pending hidden');

  const u = await alice.post('/comments', { thread: 'home', body: `alice comment ${tag}` });
  assert.equal(u.data.status, 'approved');
  list = await guest.get('/comments?thread=home');
  const mine = list.data.comments.find((c) => c.body === `alice comment ${tag}`);
  assert.ok(mine && mine.verified);

  const reply = await alice.post('/comments', { thread: 'home', body: 'reply', parentId: mine.id });
  assert.equal(reply.data.comment.parentId, mine.id);

  assert.equal((await guest.post('/comments', { thread: 'home', body: 'no name' })).status, 400);
  assert.equal((await guest.post('/comments', { thread: 'post:nope', name: 'Gina', body: 'x' })).status, 404);
  assert.equal((await guest.post('/comments', { thread: 'evil', name: 'Gina', body: 'x' })).status, 400);
  // honeypot
  assert.equal((await guest.post('/comments', { thread: 'home', name: 'Bot', body: 'spam', website: 'http://spam' })).status, 201);

  const pending = await admin.get('/admin/comments?status=pending');
  const gc = pending.data.comments.find((c) => c.body === `guest comment ${tag}`);
  assert.ok(gc);
  assert.ok(!pending.data.comments.some((c) => c.body === 'spam'), 'honeypot never stored');
  assert.equal((await admin.post(`/admin/comments/${gc.id}/approve`)).status, 200);
  list = await guest.get('/comments?thread=home');
  assert.ok(list.data.comments.some((c) => c.body === `guest comment ${tag}`));

  // users can delete only their own
  assert.equal((await alice.del('/comments/' + gc.id)).status, 403);
  assert.equal((await alice.del('/comments/' + mine.id)).status, 200);
  assert.equal((await admin.del('/comments/' + gc.id)).status, 200);
});

test('direct messages between a user and the admin', async () => {
  assert.equal((await guest.get('/messages')).status, 401);
  const m = await alice.post('/messages', { body: `hi max ${tag}` });
  assert.equal(m.status, 201);
  const me = await admin.get('/auth/me');
  assert.ok(me.data.badges.messages >= 1);
  const inbox = await admin.get('/admin/inbox');
  const conv = inbox.data.conversations.find((x) => x.userId === aliceId);
  assert.ok(conv && conv.unread >= 1);
  const thread = await admin.get('/admin/inbox/' + aliceId);
  assert.equal(thread.data.messages.at(-1).body, `hi max ${tag}`);
  assert.equal((await admin.post('/admin/inbox/' + aliceId, { body: 'hey alice' })).status, 201);
  assert.equal((await alice.get('/auth/me')).data.badges.messages, 1);
  const mine = await alice.get('/messages');
  assert.equal(mine.data.messages.at(-1).fromAdmin, true);
  assert.equal((await alice.get('/admin/inbox')).status, 403);
});

test('contact form lands in the admin inbox', async () => {
  const r = await guest.post('/contact', { name: 'Recruiter', email: 'r@example.com', message: `job offer ${tag}` });
  assert.equal(r.status, 201);
  const list = await admin.get('/admin/contacts');
  const c = list.data.contacts.find((x) => x.message === `job offer ${tag}`);
  assert.ok(c);
  assert.equal((await admin.put('/admin/contacts/' + c.id, { handled: true })).status, 200);
  assert.equal((await admin.del('/admin/contacts/' + c.id)).status, 200);
});

test('CMS: posts, items, settings', async () => {
  const slug = `test-post-${tag}`;
  const p = await admin.post('/admin/posts', { slug, title: 'Test', body: '# Hi', status: 'draft', tags: ['a', 'b'] });
  assert.equal(p.status, 201, JSON.stringify(p.data));
  assert.equal((await guest.get('/posts/' + slug)).status, 404, 'drafts hidden');
  assert.equal((await admin.post('/admin/posts', { slug, title: 'Dup', body: '' })).status, 409);
  const u = await admin.put('/admin/posts/' + p.data.post.id, { slug, title: 'Test 2', body: '# Hi', status: 'published', tags: 'a' });
  assert.equal(u.data.post.status, 'published');
  assert.ok(u.data.post.publishedAt);
  assert.equal((await guest.get('/posts/' + slug)).data.post.title, 'Test 2');
  const v = await guest.post(`/posts/${slug}/view`);
  assert.equal(v.data.views, 1);
  assert.equal((await guest.post(`/posts/${slug}/view`)).data.views, 1, 'one view per visitor');
  const cm = await alice.post('/comments', { thread: 'post:' + slug, body: 'nice post' });
  assert.equal(cm.status, 201);
  assert.equal((await admin.del('/admin/posts/' + p.data.post.id)).status, 200);
  assert.equal((await guest.get('/comments?thread=post:' + slug)).data.comments.length, 0);

  const it = await admin.post('/admin/items', { kind: 'cert', data: { name: `Cert ${tag}`, year: '2026' } });
  assert.equal(it.status, 201);
  assert.equal((await admin.put('/admin/items/' + it.data.item.id, { data: { name: `Cert ${tag}!`, year: '2026' } })).status, 200);
  const afterUpd = await guest.get('/content');
  assert.ok(afterUpd.data.items.some((i) => i.data.name === `Cert ${tag}!`));
  assert.ok(!afterUpd.headers.get('cache-control')?.includes('max-age=30'), 'content should not stay stale for 30s');
  assert.equal((await admin.del('/admin/items/' + it.data.item.id)).status, 200);
  assert.ok(!(await guest.get('/content')).data.items.some((i) => i.id === it.data.item.id), 'deleted item gone immediately');
  assert.equal((await admin.post('/admin/items', { kind: 'beyond', data: {} })).status, 400);
  assert.equal((await admin.post('/admin/items', { kind: 'virus', data: {} })).status, 400);

  const before = (await guest.get('/content')).data.settings.location;
  await admin.put('/admin/settings', { location: 'Test City', schema_version: '999' });
  assert.equal((await guest.get('/content')).data.settings.location, 'Test City');
  await admin.put('/admin/settings', { location: before });

  assert.equal((await alice.post('/admin/posts', { slug: 'x', title: 'x' })).status, 403);
  const stats = await admin.get('/admin/stats');
  assert.ok(stats.data.users >= 2);
});

test('personal notes are strictly admin-only (CRUD + no public leak)', async () => {
  const secretMarker = `private-note-secret-${tag}`;
  assert.equal((await guest.get('/admin/notes')).status, 403);
  assert.equal((await alice.get('/admin/notes')).status, 403);
  assert.equal((await alice.post('/admin/notes', { title: 'Nope', body: 'no' })).status, 403);

  const created = await admin.post('/admin/notes', {
    title: `Stateris Note ${tag}`,
    body: `# Summary\n\n${secretMarker}`,
    tags: ['stateris', 'android'],
    pinned: true,
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const noteId = created.data.note.id;
  assert.equal(created.data.note.pinned, true);
  assert.deepEqual(created.data.note.tags, ['stateris', 'android']);

  const list = await admin.get('/admin/notes');
  assert.equal(list.status, 200);
  assert.ok(list.data.notes.some((n) => n.id === noteId));

  const one = await admin.get('/admin/notes/' + noteId);
  assert.equal(one.status, 200);
  assert.ok(one.data.note.body.includes(secretMarker));

  // Regular user & guest cannot read or mutate even with exact note id
  assert.equal((await guest.get('/admin/notes/' + noteId)).status, 403);
  assert.equal((await alice.get('/admin/notes/' + noteId)).status, 403);
  assert.equal((await alice.put('/admin/notes/' + noteId, { title: 'Hacked', body: '' })).status, 403);
  assert.equal((await alice.del('/admin/notes/' + noteId)).status, 403);

  // Never leaked in public endpoints or RSS
  assert.ok(!JSON.stringify((await guest.get('/content')).data).includes(secretMarker));
  assert.ok(!JSON.stringify((await guest.get('/posts')).data).includes(secretMarker));
  assert.ok(!(await guest.get('/rss.xml')).data.includes(secretMarker));

  const updated = await admin.put('/admin/notes/' + noteId, {
    title: `Stateris Note Updated ${tag}`,
    body: `Updated ${secretMarker}`,
    tags: 'stateris, release',
    pinned: false,
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.note.pinned, false);
  assert.deepEqual(updated.data.note.tags, ['stateris', 'release']);

  const stats = await admin.get('/admin/stats');
  assert.ok(stats.data.notes >= 1);

  assert.equal((await admin.del('/admin/notes/' + noteId)).status, 200);
  assert.equal((await admin.get('/admin/notes/' + noteId)).status, 404);
});

test('CV upload accepts PDFs only', async () => {
  assert.equal((await admin.req('PUT', '/admin/cv', new TextEncoder().encode('not a pdf'.repeat(20)), { headers: { 'Content-Type': 'application/pdf' } })).status, 400);
  const pdf = new TextEncoder().encode('%PDF-1.4\n' + 'x'.repeat(200));
  assert.equal((await admin.req('PUT', '/admin/cv', pdf, { headers: { 'Content-Type': 'application/pdf' } })).status, 200);
  assert.equal((await guest.get('/content')).data.hasCv, true);
  const r = await fetch(BASE + '/api/cv');
  assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.equal((await admin.del('/admin/cv')).status, 200);
  assert.equal((await guest.get('/content')).data.hasCv, false);
});

test('gallery photos: admin uploads images, anyone can view them', async () => {
  const jpeg = new Uint8Array(400);
  jpeg.set([0xff, 0xd8, 0xff, 0xe0]);
  // Uploads need an existing photo item.
  assert.equal((await admin.req('PUT', '/admin/photos/nope', jpeg, { headers: { 'Content-Type': 'image/jpeg' } })).status, 404);
  const made = await admin.post('/admin/items', { kind: 'photo', data: { place: 'Zermatt', date: '2025', caption: 'Hike', w: 4, h: 3, v: 1 } });
  assert.equal(made.status, 201);
  const id = made.data.item.id;
  assert.equal((await alice.req('PUT', `/admin/photos/${id}`, jpeg, { headers: { 'Content-Type': 'image/jpeg' } })).status, 403);
  const notImage = new TextEncoder().encode('<svg>'.repeat(40));
  assert.equal((await admin.req('PUT', `/admin/photos/${id}`, notImage, { headers: { 'Content-Type': 'image/jpeg' } })).status, 400);
  assert.equal((await admin.req('PUT', `/admin/photos/${id}`, jpeg, { headers: { 'Content-Type': 'image/jpeg' } })).status, 200);
  assert.equal((await admin.req('PUT', `/admin/photos/${id}?s=t`, jpeg, { headers: { 'Content-Type': 'image/jpeg' } })).status, 200);
  const c = await guest.get('/content?fresh=1');
  assert.ok(c.data.items.some((i) => i.id === id && i.kind === 'photo' && i.data.place === 'Zermatt'));
  for (const q of ['?v=1', '?s=t&v=1']) {
    const r = await fetch(`${BASE}/api/photos/${id}${q}`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'image/jpeg');
    assert.match(r.headers.get('cache-control') ?? '', /immutable/);
    assert.equal((await r.arrayBuffer()).byteLength, 400);
  }
  assert.equal((await admin.del('/admin/items/' + id)).status, 200);
  assert.equal((await fetch(`${BASE}/api/photos/${id}?v=1`)).status, 404, 'deleting the item drops its images');
});

test('live room: cursors and chat', { skip: !!process.env.SKIP_LIVE }, async () => {
  const wsUrl = BASE.replace(/^http/, 'ws') + '/api/live?page=/';
  const open = (headers = {}) =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl, { headers: { Origin: ORIGIN, ...headers } });
      setTimeout(() => reject(new Error('websocket did not open')), 5000);
      const inbox = [];
      ws.onmessage = (e) => inbox.push(JSON.parse(e.data));
      ws.onopen = () => resolve({ ws, inbox });
      ws.onerror = reject;
    });
  const until = async (inbox, pred, ms = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const hit = inbox.find(pred);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('timeout waiting for message; got ' + JSON.stringify(inbox.map((m) => m.t)));
  };
  const a = await open({ Cookie: alice.cookie });
  const b = await open();
  try {
    const welcomeA = await until(a.inbox, (m) => m.t === 'welcome');
    assert.equal(welcomeA.me.name, 'Alice Test');
    assert.equal(welcomeA.me.auth, true);
    const welcomeB = await until(b.inbox, (m) => m.t === 'welcome');
    assert.equal(welcomeB.me.auth, false);
    await until(a.inbox, (m) => m.t === 'join' && m.peer.id === welcomeB.me.id);
    b.ws.send(JSON.stringify({ t: 'cursor', x: 0.5, y: 300 }));
    const cur = await until(a.inbox, (m) => m.t === 'cursor');
    assert.equal(cur.id, welcomeB.me.id);
    b.ws.send(JSON.stringify({ t: 'chat', text: `hello room ${tag}` }));
    const chat = await until(a.inbox, (m) => m.t === 'chat' && m.msg.text === `hello room ${tag}`);
    assert.equal(chat.msg.auth, false);
    for (let i = 0; i < 6; i++) b.ws.send(JSON.stringify({ t: 'chat', text: `spam ${i}` }));
    await until(b.inbox, (m) => m.t === 'error' && m.code === 'slow_down');
    // admin can delete a chat message
    assert.equal((await admin.del('/admin/live/' + chat.msg.id)).status, 200);
    await until(a.inbox, (m) => m.t === 'deleted' && m.id === chat.msg.id);
    b.ws.close();
    await until(a.inbox, (m) => m.t === 'leave' && m.id === welcomeB.me.id);
  } finally {
    a.ws.close();
    b.ws.close();
  }
});

test('account: rename, export, password change, delete', async () => {
  assert.equal((await alice.put('/account', { name: 'Alice Renamed' })).data.user.name, 'Alice Renamed');
  const ex = await alice.get('/account/export');
  assert.equal(ex.data.user.email, aliceEmail);
  assert.ok(ex.data.messages.length >= 2);
  assert.equal((await alice.put('/account/password', { current: 'nope', next: 'alice-pass-2' })).status, 401);
  assert.equal((await alice.put('/account/password', { current: 'alice-pass-1', next: 'alice-pass-2' })).status, 200);
  assert.equal((await alice.get('/auth/me')).data.user.name, 'Alice Renamed', 'still logged in after change');
  assert.equal((await alice.del('/account', { password: 'alice-pass-1' })).status, 401);
  assert.equal((await alice.del('/account', { password: 'alice-pass-2' })).status, 200);
  assert.equal((await alice.get('/auth/me')).data.user, null);
  assert.equal((await guest.post('/auth/login', { email: aliceEmail, password: 'alice-pass-2' })).status, 401);
});
