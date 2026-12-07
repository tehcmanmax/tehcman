import { Injectable, computed, inject, signal } from '@angular/core';
import { Api, Badges, Content, User, errMsg } from './api';
import { I18n, Key } from './i18n';

export type ToastSeverity = 'success' | 'info' | 'warn' | 'error';
export interface ToastItem { id: number; severity: ToastSeverity; summary: string; detail?: string; life: number }

/** Signal-based toast queue with translated text and pause-on-hover auto-dismiss. */
@Injectable({ providedIn: 'root' })
export class Toast {
  private i18n = inject(I18n);
  private seq = 0;
  private timers = new Map<number, number>();
  readonly items = signal<ToastItem[]>([]);

  private push(severity: ToastSeverity, summary: string, detail: string | undefined, life: number) {
    const id = ++this.seq;
    this.items.update((list) => [...list.slice(-3), { id, severity, summary, detail, life }]);
    if (life > 0) this.timers.set(id, window.setTimeout(() => this.dismiss(id), life));
  }
  dismiss(id: number) {
    const t = this.timers.get(id);
    if (t) {
      clearTimeout(t);
      this.timers.delete(id);
    }
    this.items.update((list) => list.filter((m) => m.id !== id));
  }
  pause(id: number) {
    const t = this.timers.get(id);
    if (t) {
      clearTimeout(t);
      this.timers.delete(id);
    }
  }
  resume(id: number) {
    const m = this.items().find((x) => x.id === id);
    if (m && m.life > 0 && !this.timers.has(id)) {
      this.timers.set(id, window.setTimeout(() => this.dismiss(id), Math.min(m.life, 2000)));
    }
  }
  ok(key: Key, params?: Record<string, string | number>) {
    this.push('success', this.i18n.t(key, params), undefined, 3500);
  }
  info(key: Key, params?: Record<string, string | number>, life = 4500) {
    this.push('info', this.i18n.t(key, params), undefined, life);
  }
  raw(severity: ToastSeverity, summary: string, detail?: string, life = 4500) {
    this.push(severity, summary, detail, life);
  }
  error(e: unknown) {
    this.push('error', errMsg(e, this.i18n.t('misc.error')), undefined, 5000);
  }
}

/** Who is logged in, plus unread badges. */
@Injectable({ providedIn: 'root' })
export class Session {
  private api = inject(Api);
  readonly user = signal<User | null>(null);
  readonly badges = signal<Badges>({});
  readonly loaded = signal(false);
  readonly isAdmin = computed(() => this.user()?.role === 'admin');
  readonly unread = computed(() => {
    const b = this.badges();
    return (b.messages ?? 0) + (b.pending ?? 0) + (b.contacts ?? 0);
  });

  async refresh() {
    try {
      const r = await this.api.me();
      this.user.set(r.user);
      this.badges.set(r.badges ?? {});
    } catch {
      this.user.set(null);
    } finally {
      this.loaded.set(true);
    }
  }
  set(u: User | null) {
    this.user.set(u);
    if (u) this.refresh();
    else this.badges.set({});
  }
}

/** CMS content (settings + items), loaded once and shared. */
@Injectable({ providedIn: 'root' })
export class Site {
  private api = inject(Api);
  readonly content = signal<Content | null>(null);
  readonly s = computed(() => this.content()?.settings ?? {});
  private loading: Promise<void> | null = null;

  load(force = false) {
    if (!this.loading || force) {
      this.loading = this.api.content().then((c) => this.content.set(c)).catch(() => {
        this.loading = null;
      });
    }
    return this.loading;
  }
  items<T = any>(kind: string) {
    return (this.content()?.items ?? []).filter((i) => i.kind === kind).sort((a, b) => a.sort - b.sort) as { id: string; kind: string; sort: number; data: T }[];
  }
}

/** Dark/light with a circular "ripple" reveal from the click point (View Transitions API). */
@Injectable({ providedIn: 'root' })
export class Theme {
  readonly dark = signal(document.documentElement.classList.contains('dark'));

  toggle(ev?: MouseEvent): boolean {
    const next = !this.dark();
    const apply = () => {
      document.documentElement.classList.toggle('dark', next);
      this.dark.set(next);
      try {
        localStorage.setItem('theme', next ? 'dark' : 'light');
      } catch {}
    };
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let x = window.innerWidth - 40;
    let y = 40;
    if (ev && (ev.clientX || ev.clientY)) {
      x = ev.clientX;
      y = ev.clientY;
    } else if (ev?.currentTarget instanceof Element) {
      const rect = ev.currentTarget.getBoundingClientRect();
      x = rect.left + rect.width / 2;
      y = rect.top + rect.height / 2;
    }
    const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
    if (reduce) {
      apply();
      return next;
    }
    if (!doc.startViewTransition) {
      // Fallback CSS ripple wave for browsers without View Transitions API.
      const wave = document.createElement('div');
      wave.style.cssText = `position:fixed;inset:0;z-index:9998;pointer-events:none;background:${next ? '#0a0f1d' : '#f7f7f2'};clip-path:circle(0px at ${x}px ${y}px);`;
      document.body.appendChild(wave);
      const anim = wave.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`], opacity: [0.85, 0] },
        { duration: 550, easing: 'cubic-bezier(.4,0,.2,1)' },
      );
      apply();
      anim.onfinish = () => wave.remove();
      return next;
    }
    const vt = doc.startViewTransition(apply);
    vt.ready
      .then(() => {
        document.documentElement.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
          { duration: 650, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' },
        );
      })
      .catch(() => {});
    return next;
  }
}

/** Small persisted on/off preferences. */
export function pref(key: string, fallback: boolean) {
  let v = fallback;
  try {
    const s = localStorage.getItem(key);
    if (s !== null) v = s === '1';
  } catch {}
  const sig = signal(v);
  return {
    get: sig.asReadonly(),
    set(x: boolean) {
      sig.set(x);
      try {
        localStorage.setItem(key, x ? '1' : '0');
      } catch {}
    },
  };
}

@Injectable({ providedIn: 'root' })
export class Prefs {
  readonly live = pref('pref-live', true);
  readonly music = pref('pref-music', false);
  readonly cursor = pref('pref-cursor', true);
}

/** App-shell UI state shared across routes. */
@Injectable({ providedIn: 'root' })
export class Shell {
  readonly intro = signal(false);
}
