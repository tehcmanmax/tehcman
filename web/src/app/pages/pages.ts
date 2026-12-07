import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { Api, Message, Post, PostSummary, errCode } from '../core/api';
import { I18n, TPipe } from '../core/i18n';
import { MdPipe, RouterLinks, readingMinutes } from '../core/markdown';
import { Session, Site, Toast } from '../core/stores';
import { Comments } from '../ui/comments';
import { Footer } from '../ui/chrome';
import { Icon } from '../ui/icon';

// ------------------------------------------------------------------ blog list
@Component({
  selector: 'app-blog',
  imports: [RouterLink, TPipe, Icon, Footer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main id="content" class="mx-auto max-w-3xl px-6 py-14 sm:py-20">
      <h1 class="text-4xl font-extrabold tracking-tight text-ink">{{ 'blog.title' | t }}</h1>
      <p class="mt-3 text-lg">{{ 'blog.sub' | t }}</p>
      <div class="mt-8 flex flex-wrap gap-2">
        <button class="chip" [class.!bg-accent]="!tag()" [class.!text-bg]="!tag()" (click)="tag.set(null)">#all</button>
        @for (t of tags(); track t) {
          <button class="chip" [class.!bg-accent]="tag() === t" [class.!text-bg]="tag() === t" (click)="tag.set(t)">#{{ t }}</button>
        }
      </div>
      <ul class="mt-10 space-y-10">
        @for (p of shown(); track p.id) {
          <li>
            <article>
              <p class="font-mono text-xs uppercase tracking-wider text-ink-mute">{{ i18n.date(p.publishedAt!) }}</p>
              <h2 class="mt-1 text-2xl font-bold tracking-tight text-ink">
                <a [routerLink]="['/blog', p.slug]" class="hover:text-accent">{{ i18n.loc(p, 'title') }}</a>
              </h2>
              <p class="mt-2 leading-relaxed">{{ i18n.loc(p, 'summary') }}</p>
              <p class="mt-3 flex flex-wrap items-center gap-4 text-sm text-ink-mute">
                <a [routerLink]="['/blog', p.slug]" class="font-semibold text-ink hover:text-accent">{{ 'blog.read' | t }} →</a>
                <span class="inline-flex items-center gap-1"><app-icon name="eye" [size]="14" /> {{ p.views }}</span>
                <span class="inline-flex items-center gap-1"><app-icon name="message" [size]="14" /> {{ p.comments ?? 0 }}</span>
                @for (t of p.tags; track t) {
                  <span class="chip">#{{ t }}</span>
                }
              </p>
            </article>
          </li>
        } @empty {
          <li class="text-ink-mute">{{ loaded() ? ('blog.empty' | t) : ('misc.loading' | t) }}</li>
        }
      </ul>
      <app-footer />
    </main>
  `,
})
export class Blog implements OnInit {
  private api = inject(Api);
  i18n = inject(I18n);
  posts = signal<PostSummary[]>([]);
  loaded = signal(false);
  tag = signal<string | null>(null);
  tags = computed(() => [...new Set(this.posts().flatMap((p) => p.tags))]);
  shown = computed(() => (this.tag() ? this.posts().filter((p) => p.tags.includes(this.tag()!)) : this.posts()));
  ngOnInit() {
    this.api
      .posts()
      .then((r) => this.posts.set(r.posts))
      .finally(() => this.loaded.set(true));
  }
}

// ------------------------------------------------------------------ single post
@Component({
  selector: 'app-post',
  imports: [RouterLink, TPipe, MdPipe, RouterLinks, Icon, Comments, Footer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main id="content" class="mx-auto max-w-3xl px-6 py-14 sm:py-20">
      <a routerLink="/blog" class="inline-flex items-center gap-1.5 text-sm font-semibold text-ink hover:text-accent">
        <app-icon name="arrow-left" [size]="15" /> {{ 'blog.back' | t }}
      </a>
      @if (post(); as p) {
        <article class="mt-8">
          @if (p.status === 'draft') {
            <p class="chip mb-3 !bg-amber-500/15 !text-amber-600">draft</p>
          }
          <h1 class="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">{{ i18n.loc(p, 'title') }}</h1>
          <p class="mt-4 flex flex-wrap items-center gap-4 text-sm text-ink-mute">
            <time>{{ i18n.date(p.publishedAt ?? p.updatedAt) }}</time>
            <span class="inline-flex items-center gap-1"><app-icon name="clock" [size]="14" /> {{ minutes() }} {{ 'blog.min' | t }}</span>
            <span class="inline-flex items-center gap-1"><app-icon name="eye" [size]="14" /> {{ views() ?? p.views }} {{ 'blog.views' | t }}</span>
          </p>
          <div class="prose-site mt-10 text-[1.05rem]" routerLinks [innerHTML]="i18n.loc(p, 'body') | md"></div>
          @if (p.tags.length) {
            <p class="mt-8 flex flex-wrap gap-2">
              @for (t of p.tags; track t) {
                <span class="chip">#{{ t }}</span>
              }
            </p>
          }
        </article>
        <section class="mt-16 border-t border-line pt-10" aria-label="Comments">
          <h2 class="section-title mb-6">{{ 'cm.title' | t }}</h2>
          <app-comments [thread]="'post:' + p.slug" />
        </section>
      } @else if (missing()) {
        <p class="mt-10">{{ 'nf.text' | t }}</p>
      } @else {
        <p class="mt-10 text-ink-mute">{{ 'misc.loading' | t }}</p>
      }
      <app-footer />
    </main>
  `,
})
export class PostPage {
  slug = input.required<string>();
  private api = inject(Api);
  private title = inject(Title);
  i18n = inject(I18n);
  post = signal<Post | null>(null);
  views = signal<number | null>(null);
  missing = signal(false);
  minutes = computed(() => readingMinutes(this.i18n.loc(this.post(), 'body')));

  constructor() {
    effect(() => {
      const slug = this.slug();
      this.post.set(null);
      this.missing.set(false);
      this.api
        .postBySlug(slug)
        .then((r) => {
          this.post.set(r.post);
          this.title.setTitle(`${r.post.title} — Max`);
          if (r.post.status === 'published') this.api.view(slug).then((v) => this.views.set(v.views)).catch(() => {});
        })
        .catch(() => this.missing.set(true));
    });
  }
}

// ------------------------------------------------------------------ login / signup
@Component({
  selector: 'app-login',
  imports: [FormsModule, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main id="content" class="mx-auto max-w-md px-6 py-14 sm:py-20">
      <div class="card p-6 sm:p-8">
        <div class="mb-6 grid grid-cols-2 rounded-xl bg-bg p-1 text-sm font-semibold" role="tablist">
          <button role="tab" class="rounded-lg py-2 transition" [attr.aria-selected]="mode() === 'login'" [class]="mode() === 'login' ? 'bg-surface text-ink shadow' : 'text-ink-mute'" (click)="mode.set('login')">
            {{ 'auth.login' | t }}
          </button>
          <button role="tab" class="rounded-lg py-2 transition" [attr.aria-selected]="mode() === 'signup'" [class]="mode() === 'signup' ? 'bg-surface text-ink shadow' : 'text-ink-mute'" (click)="mode.set('signup')">
            {{ 'auth.signup' | t }}
          </button>
        </div>
        <p class="mb-6 text-sm">{{ 'auth.why' | t }}</p>
        <form class="space-y-4" (ngSubmit)="submit()">
          @if (mode() === 'signup') {
            <label class="block">
              <span class="label">{{ 'auth.name' | t }}</span>
              <input class="field" name="name" [(ngModel)]="name" required minlength="2" maxlength="40" autocomplete="name" />
            </label>
          }
          <label class="block">
            <span class="label">{{ 'auth.email' | t }}</span>
            <input class="field" name="email" type="email" [(ngModel)]="email" required autocomplete="email" />
          </label>
          <label class="block">
            <span class="label">{{ 'auth.password' | t }}</span>
            <input
              class="field"
              name="password"
              type="password"
              [(ngModel)]="password"
              required
              minlength="8"
              [attr.autocomplete]="mode() === 'login' ? 'current-password' : 'new-password'"
            />
          </label>
          @if (needCode()) {
            <label class="block">
              <span class="label">{{ 'auth.setup' | t }}</span>
              <input class="field font-mono" name="setupCode" [(ngModel)]="setupCode" autocomplete="off" />
              <span class="mt-1 block text-xs text-ink-mute">{{ 'auth.setupHint' | t }}</span>
            </label>
          }
          <button class="btn w-full justify-center !py-2.5" [disabled]="busy()">{{ (mode() === 'login' ? 'auth.login' : 'auth.signup') | t }}</button>
        </form>
      </div>
    </main>
  `,
})
export class Login {
  private api = inject(Api);
  private session = inject(Session);
  private toast = inject(Toast);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  mode = signal<'login' | 'signup'>('login');
  busy = signal(false);
  needCode = signal(false);
  name = '';
  email = '';
  password = '';
  setupCode = '';

  async submit() {
    this.busy.set(true);
    try {
      const r =
        this.mode() === 'login'
          ? await this.api.login(this.email, this.password)
          : await this.api.register({ name: this.name, email: this.email, password: this.password, setupCode: this.setupCode || undefined });
      this.session.set(r.user);
      this.toast.ok('auth.welcome', { name: r.user.name });
      const next = this.route.snapshot.queryParamMap.get('next');
      this.router.navigateByUrl(next && next.startsWith('/') && !next.startsWith('//') ? next : r.user.role === 'admin' ? '/admin' : '/account');
    } catch (e) {
      if (errCode(e) === 'reserved') this.needCode.set(true);
      this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}

// ------------------------------------------------------------------ account + DMs
@Component({
  selector: 'app-account',
  imports: [FormsModule, TPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main id="content" class="mx-auto max-w-3xl space-y-8 px-6 py-14 sm:py-20">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <h1 class="text-3xl font-extrabold tracking-tight text-ink">{{ 'acc.title' | t }}</h1>
        <button class="btn-ghost" (click)="logout()"><app-icon name="logout" [size]="16" /> {{ 'auth.logout' | t }}</button>
      </div>

      <!-- messages with Max -->
      <section class="card overflow-hidden" aria-labelledby="dm-h">
        <header class="border-b border-line px-5 py-4">
          <h2 id="dm-h" class="font-bold text-ink">{{ 'acc.messages' | t }}</h2>
          <p class="text-sm text-ink-mute">{{ 'acc.messages.sub' | t }}</p>
        </header>
        <ol #thread class="max-h-[26rem] min-h-40 space-y-3 overflow-y-auto px-5 py-4">
          @for (m of messages(); track m.id) {
            <li class="flex" [class.justify-end]="!m.fromAdmin">
              <div class="max-w-[80%] rounded-2xl px-4 py-2.5 text-sm" [class]="m.fromAdmin ? 'rounded-bl-sm bg-bg text-ink' : 'rounded-br-sm bg-accent text-bg'">
                <p class="whitespace-pre-wrap break-words">{{ m.body }}</p>
                <p class="mt-1 text-[10px] opacity-70">{{ m.fromAdmin ? 'Max · ' : '' }}{{ i18n.ago(m.createdAt) }}</p>
              </div>
            </li>
          } @empty {
            <li class="py-10 text-center text-sm text-ink-mute">{{ 'acc.messages.empty' | t }}</li>
          }
        </ol>
        <form class="flex gap-2 border-t border-line p-3" (ngSubmit)="send()">
          <textarea
            class="field min-h-11 flex-1 resize-none"
            rows="1"
            name="dm"
            [(ngModel)]="dm"
            maxlength="4000"
            [placeholder]="'acc.messages.placeholder' | t"
            (keydown.enter)="enter($event)"
          ></textarea>
          <button class="btn" [disabled]="!dm.trim()"><app-icon name="send" [size]="15" /> {{ 'acc.send' | t }}</button>
        </form>
      </section>

      <div class="grid gap-8 md:grid-cols-2">
        <section class="card space-y-4 p-5" aria-labelledby="pf-h">
          <h2 id="pf-h" class="font-bold text-ink">{{ 'acc.profile' | t }}</h2>
          <p class="text-sm text-ink-mute">{{ session.user()?.email }}</p>
          <form class="flex gap-2" (ngSubmit)="rename()">
            <input class="field" name="name" [(ngModel)]="name" maxlength="40" [attr.aria-label]="'auth.name' | t" />
            <button class="btn">{{ 'acc.save' | t }}</button>
          </form>
        </section>

        <section class="card space-y-3 p-5" aria-labelledby="pw-h">
          <h2 id="pw-h" class="font-bold text-ink">{{ 'acc.password' | t }}</h2>
          <form class="space-y-3" (ngSubmit)="changePw()">
            <input class="field" type="password" name="cur" [(ngModel)]="pwCur" autocomplete="current-password" [placeholder]="'acc.current' | t" />
            <input class="field" type="password" name="new" [(ngModel)]="pwNew" minlength="8" autocomplete="new-password" [placeholder]="'acc.new' | t" />
            <button class="btn" [disabled]="pwNew.length < 8 || !pwCur">{{ 'acc.save' | t }}</button>
          </form>
        </section>
      </div>

      <section class="card flex flex-wrap items-center gap-3 p-5" aria-labelledby="data-h">
        <h2 id="data-h" class="mr-auto font-bold text-ink">{{ 'acc.data' | t }}</h2>
        <a class="btn-ghost" href="/api/account/export" download><app-icon name="download" [size]="15" /> {{ 'acc.export' | t }}</a>
        @if (!session.isAdmin()) {
          <button class="btn-ghost !text-red-500 hover:!border-red-500" (click)="remove()"><app-icon name="trash" [size]="15" /> {{ 'acc.delete' | t }}</button>
        }
      </section>
    </main>
  `,
})
export class Account implements OnInit, OnDestroy {
  private api = inject(Api);
  private toast = inject(Toast);
  private router = inject(Router);
  session = inject(Session);
  i18n = inject(I18n);
  messages = signal<Message[]>([]);
  dm = '';
  name = '';
  pwCur = '';
  pwNew = '';
  private poll?: number;

  ngOnInit() {
    this.name = this.session.user()?.name ?? '';
    this.load();
    this.poll = window.setInterval(() => !document.hidden && this.load(), 20_000);
  }
  ngOnDestroy() {
    clearInterval(this.poll);
  }

  async load() {
    try {
      const r = await this.api.messages();
      this.messages.set(r.messages);
      this.session.badges.update((b) => ({ ...b, messages: 0 }));
      setTimeout(() => document.querySelector('ol.overflow-y-auto')?.scrollTo({ top: 1e6 }));
    } catch {}
  }
  enter(e: Event) {
    const k = e as KeyboardEvent;
    if (!k.shiftKey) {
      k.preventDefault();
      this.send();
    }
  }
  async send() {
    const body = this.dm.trim();
    if (!body) return;
    try {
      const r = await this.api.sendMessage(body);
      this.messages.update((m) => [...m, r.message]);
      this.dm = '';
      setTimeout(() => document.querySelector('ol.overflow-y-auto')?.scrollTo({ top: 1e6, behavior: 'smooth' }));
    } catch (e) {
      this.toast.error(e);
    }
  }
  async rename() {
    try {
      const r = await this.api.rename(this.name);
      this.session.user.set(r.user);
      this.toast.ok('acc.saved');
    } catch (e) {
      this.toast.error(e);
    }
  }
  async changePw() {
    try {
      await this.api.changePassword(this.pwCur, this.pwNew);
      this.pwCur = this.pwNew = '';
      this.toast.ok('acc.pwChanged');
    } catch (e) {
      this.toast.error(e);
    }
  }
  async remove() {
    const pw = prompt(this.i18n.t('acc.deleteConfirm'));
    if (!pw) return;
    try {
      await this.api.deleteAccount(pw);
      this.session.set(null);
      this.toast.ok('acc.deleted');
      this.router.navigateByUrl('/');
    } catch (e) {
      this.toast.error(e);
    }
  }
  async logout() {
    await this.api.logout().catch(() => {});
    this.session.set(null);
    this.toast.ok('auth.bye');
    this.router.navigateByUrl('/');
  }
}

// ------------------------------------------------------------------ time machine
type Version = { v: string; year: string; stack: string; text: string; text_de: string; shots?: string[]; link?: string };

@Component({
  selector: 'app-time-machine',
  imports: [RouterLink, TPipe, Footer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main id="content" class="mx-auto max-w-4xl px-6 py-14 sm:py-20">
      <h1 class="text-4xl font-extrabold tracking-tight text-ink">{{ 'tm.title' | t }}</h1>
      <p class="mt-3 text-lg">{{ 'tm.sub' | t }}</p>
      <ol class="relative mt-12 space-y-14 border-l-2 border-line pl-8">
        @for (v of versions; track v.v) {
          <li class="relative">
            <span class="absolute -left-[2.6rem] top-1 grid h-8 w-8 place-items-center rounded-full border-2 border-line bg-bg font-mono text-xs font-bold text-accent">{{ v.v }}</span>
            <p class="font-mono text-xs uppercase tracking-wider text-ink-mute">{{ v.year }} · {{ v.stack }}</p>
            <h2 class="mt-1 text-xl font-bold text-ink">
              @if (v.link) {
                <a [routerLink]="v.link" class="hover:text-accent">tehcman.com {{ v.v }}</a>
                <span class="chip ml-2 align-middle">{{ 'tm.now' | t }}</span>
              } @else {
                tehcman.com {{ v.v }}
              }
            </h2>
            <p class="mt-2 max-w-2xl leading-relaxed">{{ i18n.loc(v, 'text') }}</p>
            @if (v.shots) {
              <div class="mt-5 grid gap-3 sm:grid-cols-2">
                @for (s of v.shots; track s) {
                  <button class="group overflow-hidden rounded-xl border border-line" (click)="zoom.set(s)">
                    <img [src]="s" loading="lazy" alt="Screenshot of tehcman.com {{ v.v }}" class="aspect-[4/3] w-full object-cover object-top transition duration-500 group-hover:scale-105" />
                  </button>
                }
              </div>
            }
          </li>
        }
      </ol>
      <app-footer />
    </main>
    @if (zoom(); as z) {
      <div class="fixed inset-0 z-[90] grid place-items-center bg-black/85 p-4" (click)="zoom.set(null)" role="dialog" aria-modal="true" aria-label="Screenshot preview">
        <button class="fixed right-4 top-4 rounded-full bg-white/15 px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/25" (click)="zoom.set(null)" aria-label="Close">✕</button>
        <img [src]="z" alt="Screenshot" class="max-h-[90dvh] max-w-full rounded-xl" (click)="$event.stopPropagation()" />
      </div>
    }
  `,
  host: {
    '(document:keydown.escape)': 'zoom.set(null)',
  },
})
export class TimeMachine {
  i18n = inject(I18n);
  zoom = signal<string | null>(null);
  versions: Version[] = [
    {
      v: 'v3',
      year: '2026',
      stack: 'Angular · Tailwind · Cloudflare · Quarkus',
      text: 'This one. A small CMS with accounts, comments, direct messages, a live room with everyone’s cursors, an interactive terminal intro and music generated in your browser.',
      text_de: 'Diese hier. Ein kleines CMS mit Konten, Kommentaren, Direktnachrichten, einem Live-Raum mit allen Cursorn, einem interaktiven Terminal-Intro und Musik, die in deinem Browser entsteht.',
      link: '/',
    },
    {
      v: 'v2',
      year: '2024',
      stack: 'Angular 18 · Quarkus · PostgreSQL',
      text: 'The rewrite that never shipped. A login form, a theme toggle and a docker-compose file. Its ideas made it into v3.',
      text_de: 'Der Neubau, der nie live ging. Ein Login-Formular, ein Theme-Schalter und eine docker-compose-Datei. Die Ideen sind in v3 gelandet.',
    },
    {
      v: 'v1',
      year: '2022',
      stack: 'WordPress · Elementor',
      text: 'The original: a background video, a typed System.out.println(greetings), a career timeline and star ratings for languages.',
      text_de: 'Das Original: ein Hintergrundvideo, ein getipptes System.out.println(greetings), eine Karriere-Timeline und Sterne-Bewertungen für Sprachen.',
      shots: ['/time-machine/v1-hero.jpg', '/time-machine/v1-about.jpg', '/time-machine/v1-skills.jpg', '/time-machine/v1-timeline.jpg'],
    },
  ];
}

// ------------------------------------------------------------------ privacy
@Component({
  selector: 'app-privacy',
  imports: [Footer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main id="content" class="prose-site mx-auto max-w-3xl px-6 py-14 sm:py-20">
      @if (i18n.isDe()) {
        <h1>Datenschutz</h1>
        <p>Kurz und ehrlich. Diese Seite hat keine Werbung, kein Tracking und keine Analyse-Tools von Dritten.</p>
        <h2>Was gespeichert wird</h2>
        <ul>
          <li><strong>Konto</strong>: Name, E-Mail, Passwort-Hash (PBKDF2). Ein Sitzungs-Cookie <code>sid</code> hält dich angemeldet.</li>
          <li><strong>Kommentare und Nachrichten</strong>, die du schreibst.</li>
          <li><strong>Kontaktformular</strong>: Name, E-Mail, Nachricht.</li>
          <li><strong>Missbrauchsschutz</strong>: ein Hash deiner IP-Adresse, nur für Ratenbegrenzung und Aufrufzählung.</li>
          <li><strong>Einstellungen</strong> (Theme, Sprache, Musik) liegen nur in deinem Browser (localStorage).</li>
          <li><strong>Live-Raum</strong>: Cursorposition und Chat werden in Echtzeit an andere Besucher gesendet. Die letzten 50 Chatnachrichten bleiben gespeichert.</li>
        </ul>
        <h2>Wo</h2>
        <p>Bei Cloudflare (Pages, Workers, D1). GitHub-Daten kommen live von der GitHub-API.</p>
        <h2>Deine Rechte</h2>
        <p>Unter „Konto“ kannst du deine Daten herunterladen und dein Konto löschen. Für alles andere: Kontaktformular.</p>
      } @else {
        <h1>Privacy</h1>
        <p>Short and honest. No ads, no tracking, no third-party analytics.</p>
        <h2>What is stored</h2>
        <ul>
          <li><strong>Account</strong>: name, email, password hash (PBKDF2). A session cookie <code>sid</code> keeps you logged in.</li>
          <li><strong>Comments and messages</strong> you write.</li>
          <li><strong>Contact form</strong>: name, email, message.</li>
          <li><strong>Abuse protection</strong>: a hash of your IP address, used only for rate limits and view counts.</li>
          <li><strong>Preferences</strong> (theme, language, music) stay in your browser (localStorage).</li>
          <li><strong>Live room</strong>: your cursor position and chat go to other visitors in real time. The last 50 chat messages are kept.</li>
        </ul>
        <h2>Where</h2>
        <p>On Cloudflare (Pages, Workers, D1). GitHub data comes live from the GitHub API.</p>
        <h2>Your rights</h2>
        <p>Under “Account” you can download your data and delete your account. For anything else, use the contact form.</p>
      }
      <app-footer />
    </main>
  `,
})
export class Privacy {
  i18n = inject(I18n);
}

// ------------------------------------------------------------------ 404
@Component({
  selector: 'app-not-found',
  imports: [RouterLink, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main id="content" class="mx-auto grid min-h-[70dvh] max-w-xl place-items-center px-6 text-center">
      <div>
        <p class="font-mono text-7xl font-extrabold text-accent">404</p>
        <h1 class="mt-4 text-2xl font-bold text-ink">{{ 'nf.title' | t }}</h1>
        <p class="mt-2">{{ 'nf.text' | t }}</p>
        <a routerLink="/" class="btn mt-8">{{ 'nf.home' | t }}</a>
      </div>
    </main>
  `,
})
export class NotFound {}
