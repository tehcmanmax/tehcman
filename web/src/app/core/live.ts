import { Injectable, NgZone, computed, inject, signal } from '@angular/core';

export interface Peer { id: string; name: string; color: string; auth: boolean; admin: boolean; page: string; x?: number; y?: number; seen?: number }
export interface ChatMsg { id: string; peer: string; name: string; color: string; auth: boolean; admin: boolean; text: string; at: number }

/**
 * Shared live room: everyone on the site sees each other's cursors and can chat.
 * Cursor positions are only sent while someone else is on the same page, throttled,
 * so a lone visitor costs (almost) nothing on the free tier.
 */
@Injectable({ providedIn: 'root' })
export class Live {
  private zone = inject(NgZone);
  private ws?: WebSocket;
  private retry = 0;
  private retryTimer?: number;
  private hiddenTimer?: number;
  private lastSend = 0;
  private pending?: { x: number; y: number };
  private sendTimer?: number;
  private wanted = false;
  private page = '/';

  readonly me = signal<Peer | null>(null);
  readonly peers = signal<Record<string, Peer>>({});
  readonly chat = signal<ChatMsg[]>([]);
  readonly connected = signal(false);
  readonly unread = signal(0);
  readonly slowDown = signal(0);
  readonly online = computed(() => Object.keys(this.peers()).length + (this.connected() ? 1 : 0));
  readonly samePage = computed(() => Object.values(this.peers()).filter((p) => p.page === this.page && p.x !== undefined));
  chatOpen = false;

  enable(page: string) {
    if (document.querySelector('meta[name=preview][content=read-only]')) return;
    this.page = page;
    this.wanted = true;
    if (!this.ws) this.connect();
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  disable() {
    this.wanted = false;
    document.removeEventListener('visibilitychange', this.onVisibility);
    clearTimeout(this.retryTimer);
    this.drop();
  }

  /** Reconnect, e.g. after login so the room shows the account name. */
  reconnect() {
    if (!this.wanted) return;
    this.drop();
    this.connect();
  }

  private drop() {
    const ws = this.ws;
    this.ws = undefined;
    ws?.close(1000);
    this.connected.set(false);
    this.peers.set({});
  }

  setPage(page: string) {
    if (page === this.page) return;
    this.page = page;
    this.send({ t: 'page', page });
    // force re-render of samePage
    this.peers.update((p) => ({ ...p }));
  }

  cursor(x: number, y: number) {
    if (!this.connected() || Object.values(this.peers()).every((p) => p.page !== this.page)) return;
    this.pending = { x, y };
    const now = performance.now();
    const wait = 90 - (now - this.lastSend);
    if (wait <= 0) this.flush();
    else if (!this.sendTimer) this.sendTimer = window.setTimeout(() => this.flush(), wait);
  }

  say(text: string) {
    this.send({ t: 'chat', text });
  }
  rename(name: string) {
    this.send({ t: 'name', name });
  }

  private flush() {
    this.sendTimer = undefined;
    if (!this.pending) return;
    this.lastSend = performance.now();
    this.send({ t: 'cursor', ...this.pending });
    this.pending = undefined;
  }

  private send(m: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private onVisibility = () => {
    // Drop the connection after a minute in a background tab; come back when visible.
    if (document.hidden) {
      this.hiddenTimer = window.setTimeout(() => this.drop(), 60_000);
    } else {
      clearTimeout(this.hiddenTimer);
      if (this.wanted && !this.ws) this.connect();
    }
  };

  private connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.zone.runOutsideAngular(() => {
      const ws = new WebSocket(`${proto}://${location.host}/api/live?page=${encodeURIComponent(this.page)}`);
      this.ws = ws;
      ws.onopen = () => (this.retry = 0);
      ws.onmessage = (e) => this.zone.run(() => this.onMessage(JSON.parse(e.data)));
      ws.onclose = () =>
        this.zone.run(() => {
          if (this.ws !== ws) return; // replaced or closed on purpose
          this.ws = undefined;
          this.connected.set(false);
          this.peers.set({});
          if (this.wanted && !document.hidden) {
            const delay = Math.min(30_000, 1000 * 2 ** this.retry++);
            this.retryTimer = window.setTimeout(() => this.wanted && !this.ws && this.connect(), delay);
          }
        });
    });
  }

  private onMessage(m: any) {
    switch (m.t) {
      case 'welcome': {
        this.me.set(m.me);
        const peers: Record<string, Peer> = {};
        for (const p of m.peers) peers[p.id] = p;
        this.peers.set(peers);
        this.chat.set(m.history);
        this.connected.set(true);
        break;
      }
      case 'join':
        this.peers.update((p) => ({ ...p, [m.peer.id]: m.peer }));
        break;
      case 'leave':
        this.peers.update((p) => {
          const { [m.id]: _, ...rest } = p;
          return rest;
        });
        break;
      case 'page':
        this.peers.update((p) => (p[m.id] ? { ...p, [m.id]: { ...p[m.id], page: m.page, x: undefined, y: undefined } } : p));
        break;
      case 'rename':
        if (this.me()?.id === m.id) this.me.update((me) => (me ? { ...me, name: m.name } : me));
        this.peers.update((p) => (p[m.id] ? { ...p, [m.id]: { ...p[m.id], name: m.name } } : p));
        break;
      case 'cursor':
        this.peers.update((p) => (p[m.id] ? { ...p, [m.id]: { ...p[m.id], x: m.x, y: m.y, seen: Date.now() } } : p));
        break;
      case 'chat':
        this.chat.update((c) => [...c.slice(-99), m.msg]);
        if (!this.chatOpen && m.msg.peer !== this.me()?.id) this.unread.update((n) => n + 1);
        break;
      case 'deleted':
        this.chat.update((c) => c.filter((x) => x.id !== m.id));
        break;
      case 'cleared':
        this.chat.set([]);
        break;
      case 'error':
        if (m.code === 'slow_down') this.slowDown.update((n) => n + 1);
        break;
    }
  }
}
