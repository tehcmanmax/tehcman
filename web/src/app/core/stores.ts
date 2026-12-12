import { Injectable, computed, inject, signal } from '@angular/core';
import { Api, Badges, Content, Item, PostSummary, Repo, User, errMsg } from './api';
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
  private pending: Promise<void> | null = null;

  refresh(force = false) {
    if (this.pending && !force) return this.pending;
    const p = this.api
      .me()
      .then((r) => {
        this.user.set(r.user);
        this.badges.set(r.badges ?? {});
      })
      .catch(() => {
        this.user.set(null);
      })
      .finally(() => {
        this.loaded.set(true);
        if (this.pending === p) this.pending = null;
      });
    this.pending = p;
    return p;
  }
  set(u: User | null) {
    this.user.set(u);
    if (u) this.refresh(true);
    else this.badges.set({});
  }
}

const CONTENT_CACHE_KEY = 'site-content-v1';

function readCachedContent(): Content | null {
  try {
    const raw = localStorage.getItem(CONTENT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Content;
    if (parsed && typeof parsed.settings === 'object' && Array.isArray(parsed.items)) {
      return { ...parsed, items: parsed.items.filter((i) => i.kind !== 'beyond') };
    }
  } catch {}
  return null;
}

function writeCachedContent(c: Content | null) {
  try {
    if (c) localStorage.setItem(CONTENT_CACHE_KEY, JSON.stringify(c));
    else localStorage.removeItem(CONTENT_CACHE_KEY);
  } catch {}
}

/** CMS content (settings + items), plus shared posts & GitHub repo caches. */
@Injectable({ providedIn: 'root' })
export class Site {
  private api = inject(Api);
  readonly content = signal<Content | null>(readCachedContent());
  readonly s = computed(() => this.content()?.settings ?? {});
  readonly posts = signal<PostSummary[] | null>(null);
  readonly repos = signal<Repo[] | null>(null);
  private loading: Promise<void> | null = null;
  private postsLoading: Promise<PostSummary[]> | null = null;
  private reposLoading: Promise<Repo[]> | null = null;
  private rev = 0;

  load(force = false) {
    if (!this.loading || force) {
      const startRev = this.rev;
      const p = this.api
        .content(force)
        .then((c) => {
          if (this.rev !== startRev) return;
          this.content.set(c);
          writeCachedContent(c);
        })
        .catch(() => {
          if (this.loading === p) this.loading = null;
        });
      this.loading = p;
    }
    return this.loading;
  }

  replace(c: Content | null) {
    this.rev++;
    this.content.set(c);
    writeCachedContent(c);
  }

  removeItem(id: string) {
    const cur = this.content();
    if (!cur) return;
    this.replace({ ...cur, items: cur.items.filter((i) => i.id !== id) });
  }

  upsertItem(item: Item) {
    const cur = this.content();
    if (!cur) return;
    const idx = cur.items.findIndex((i) => i.id === item.id);
    const items = idx >= 0 ? cur.items.map((i) => (i.id === item.id ? item : i)) : [...cur.items, item];
    this.replace({ ...cur, items });
  }

  patchSettings(settings: Record<string, string>) {
    const cur = this.content();
    if (!cur) return;
    this.replace({ ...cur, settings: { ...cur.settings, ...settings } });
  }

  setHasCv(hasCv: boolean) {
    const cur = this.content();
    if (!cur) return;
    this.replace({ ...cur, hasCv });
  }

  loadPosts(force = false): Promise<PostSummary[]> {
    if (!force && this.posts() !== null) return Promise.resolve(this.posts()!);
    if (!this.postsLoading || force) {
      const p = this.api
        .posts()
        .then((r) => {
          this.posts.set(r.posts);
          return r.posts;
        })
        .catch(() => this.posts() ?? [])
        .finally(() => {
          if (this.postsLoading === p) this.postsLoading = null;
        });
      this.postsLoading = p;
    }
    return this.postsLoading;
  }

  invalidatePosts() {
    this.posts.set(null);
    this.postsLoading = null;
  }

  loadRepos(): Promise<Repo[]> {
    if (this.repos() !== null) return Promise.resolve(this.repos()!);
    if (!this.reposLoading) {
      const p = (async () => {
        try {
          const r = await this.api.github();
          if (r.repos.length) {
            this.repos.set(r.repos);
            return r.repos;
          }
          const user = this.s()['github_user'] || 'tehcmanmax';
          const gh = await fetch(`https://api.github.com/users/${encodeURIComponent(user)}/repos?sort=pushed&per_page=30`, {
            headers: { Accept: 'application/vnd.github+json' },
          });
          if (gh.ok) {
            const list = ((await gh.json()) as any[])
              .filter((x) => !x.fork && !x.archived)
              .slice(0, 8)
              .map((x) => ({ name: x.name, description: x.description, url: x.html_url, stars: x.stargazers_count, language: x.language, pushedAt: x.pushed_at }));
            this.repos.set(list);
            return list;
          }
        } catch {
          /* GitHub feed is optional */
        }
        this.repos.set([]);
        return [];
      })().finally(() => {
        if (this.reposLoading === p) this.reposLoading = null;
      });
      this.reposLoading = p;
    }
    return this.reposLoading;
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
