import { DurableObject } from 'cloudflare:workers';

// One shared room for everyone on the site: live cursors + a small chat.
// Uses the WebSocket Hibernation API so an idle room costs nothing.

type Peer = {
  id: string;
  name: string;
  color: string;
  auth: boolean;
  admin: boolean;
  page: string;
  chats: number[]; // timestamps of recent chat messages, for rate limiting
};
type ChatMsg = { id: string; peer: string; name: string; color: string; auth: boolean; admin: boolean; text: string; at: number };

const COLORS = ['#f97316', '#22c55e', '#06b6d4', '#a855f7', '#ec4899', '#eab308', '#3b82f6', '#ef4444', '#14b8a6', '#84cc16'];
const ANIMALS = ['Otter', 'Lynx', 'Heron', 'Ibex', 'Marmot', 'Fox', 'Owl', 'Panda', 'Koala', 'Gecko', 'Bison', 'Puffin', 'Yak', 'Llama'];
const HISTORY = 50;
const MAX_PEERS = 200;

const clean = (s: unknown, n: number) =>
  String(s ?? '')
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, ' ')
    .trim()
    .slice(0, n);

const decodeHeader = (s: string | null) => {
  if (!s) return '';
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export class Lobby extends DurableObject {
  private peers(): { ws: WebSocket; p: Peer }[] {
    return this.ctx.getWebSockets().flatMap((ws) => {
      const p = ws.deserializeAttachment() as Peer | null;
      return p ? [{ ws, p }] : [];
    });
  }

  private send(ws: WebSocket, msg: unknown) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket already closing */
    }
  }

  private broadcast(msg: unknown, except?: WebSocket, page?: string) {
    const data = JSON.stringify(msg);
    for (const { ws, p } of this.peers()) {
      if (ws === except) continue;
      if (page && p.page !== page) continue;
      try {
        ws.send(data);
      } catch {
        /* ignore */
      }
    }
  }

  private pub = (p: Peer) => ({ id: p.id, name: p.name, color: p.color, auth: p.auth, admin: p.admin, page: p.page });

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/clear' && req.method === 'POST') {
      await this.ctx.storage.put('history', []);
      this.broadcast({ t: 'cleared' });
      return Response.json({ ok: true });
    }
    if (url.pathname === '/delete' && req.method === 'POST') {
      const id = url.searchParams.get('id');
      const h = ((await this.ctx.storage.get<ChatMsg[]>('history')) ?? []).filter((m) => m.id !== id);
      await this.ctx.storage.put('history', h);
      this.broadcast({ t: 'deleted', id });
      return Response.json({ ok: true });
    }
    if (url.pathname === '/state') {
      if (url.searchParams.get('brief') === '1') return Response.json({ online: this.peers().length });
      return Response.json({ online: this.peers().length, history: (await this.ctx.storage.get<ChatMsg[]>('history')) ?? [] });
    }
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
    if (this.peers().length >= MAX_PEERS) return new Response('Room full', { status: 503 });

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const id = crypto.randomUUID().slice(0, 8);
    const auth = req.headers.get('X-Peer-Auth') === '1';
    const n = parseInt(id, 16);
    const peer: Peer = {
      id,
      name: auth ? clean(decodeHeader(req.headers.get('X-Peer-Name')), 24) || 'Visitor' : `${ANIMALS[n % ANIMALS.length]} ${id.slice(0, 3)}`,
      color: COLORS[n % COLORS.length],
      auth,
      admin: req.headers.get('X-Peer-Admin') === '1',
      page: clean(url.searchParams.get('page'), 120) || '/',
      chats: [],
    };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(peer);
    const history = (await this.ctx.storage.get<ChatMsg[]>('history')) ?? [];
    this.send(server, { t: 'welcome', me: this.pub(peer), peers: this.peers().filter((x) => x.p.id !== id).map((x) => this.pub(x.p)), history });
    this.broadcast({ t: 'join', peer: this.pub(peer) }, server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > 2000) return;
    const p = ws.deserializeAttachment() as Peer;
    let m: any;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    switch (m?.t) {
      case 'cursor': {
        const x = Number(m.x);
        const y = Number(m.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        this.broadcast({ t: 'cursor', id: p.id, x: Math.round(x * 1e4) / 1e4, y: Math.round(y) }, ws, p.page);
        return;
      }
      case 'page': {
        p.page = clean(m.page, 120) || '/';
        ws.serializeAttachment(p);
        this.broadcast({ t: 'page', id: p.id, page: p.page }, ws);
        return;
      }
      case 'name': {
        if (p.auth) return; // signed-in names come from the account
        const name = clean(m.name, 24);
        if (!name) return;
        p.name = name;
        ws.serializeAttachment(p);
        this.broadcast({ t: 'rename', id: p.id, name }, undefined);
        return;
      }
      case 'chat': {
        const text = clean(m.text, 280);
        if (!text) return;
        const now = Date.now();
        p.chats = p.chats.filter((t) => now - t < 30_000);
        if (p.chats.length >= 5) {
          this.send(ws, { t: 'error', code: 'slow_down' });
          return;
        }
        p.chats.push(now);
        ws.serializeAttachment(p);
        const msg: ChatMsg = { id: crypto.randomUUID().slice(0, 12), peer: p.id, name: p.name, color: p.color, auth: p.auth, admin: p.admin, text, at: now };
        const h = (await this.ctx.storage.get<ChatMsg[]>('history')) ?? [];
        h.push(msg);
        await this.ctx.storage.put('history', h.slice(-HISTORY));
        this.broadcast({ t: 'chat', msg });
        return;
      }
      case 'ping':
        this.send(ws, { t: 'pong' });
        return;
    }
  }

  async webSocketClose(ws: WebSocket) {
    this.leave(ws);
  }

  async webSocketError(ws: WebSocket) {
    this.leave(ws);
  }

  private leave(ws: WebSocket) {
    const p = ws.deserializeAttachment() as Peer | null;
    try {
      ws.close(1000, 'bye');
    } catch {
      /* already closed */
    }
    if (p) this.broadcast({ t: 'leave', id: p.id }, ws);
  }
}
