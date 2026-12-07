import { ChangeDetectionStrategy, Component, NgZone, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, PostSummary, Repo } from '../core/api';
import { I18n, Key, TPipe } from '../core/i18n';
import { MdPipe, RouterLinks } from '../core/markdown';
import { Session, Site, Toast } from '../core/stores';
import { AccountLink, Controls, Footer, Socials } from '../ui/chrome';
import { Comments } from '../ui/comments';
import { Icon } from '../ui/icon';
import { Logo } from '../ui/logo';

const SECTIONS: { id: string; key: Key }[] = [
  { id: 'about', key: 'nav.about' },
  { id: 'experience', key: 'nav.experience' },
  { id: 'projects', key: 'nav.projects' },
  { id: 'writing', key: 'nav.writing' },
  { id: 'contact', key: 'nav.contact' },
  { id: 'guestbook', key: 'nav.guestbook' },
];

@Component({
  selector: 'app-home',
  imports: [FormsModule, RouterLink, TPipe, MdPipe, RouterLinks, Icon, Logo, Controls, Socials, AccountLink, Footer, Comments],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="relative z-10 mx-auto min-h-screen max-w-screen-xl px-6 py-12 sm:px-12 md:py-16 lg:px-24 lg:py-0">
      <div class="lg:flex lg:justify-between lg:gap-8">
        <!-- ================= left: sticky identity column ================= -->
        <header class="lg:sticky lg:top-0 lg:flex lg:max-h-screen lg:w-[46%] lg:flex-col lg:justify-between lg:py-20">
          <div>
            <div class="flex items-center justify-between">
              <app-logo [size]="56" />
              <div class="lg:hidden"><app-account-link /></div>
            </div>
            <h1 class="mt-6 text-4xl font-extrabold tracking-tight text-ink sm:text-5xl">
              <a routerLink="/">{{ s()['name'] || 'Max' }}</a>
            </h1>
            <h2 class="mt-3 text-lg font-medium tracking-tight text-ink sm:text-xl">
              {{ i18n.loc(s(), 'role') }} <span class="text-ink-mute">· {{ i18n.loc(s(), 'location') }}</span>
            </h2>
            <p class="mt-4 max-w-sm leading-normal">{{ i18n.loc(s(), 'tagline') }}</p>
            <div class="mt-6 flex flex-wrap items-center gap-3">
              @if (s()['open_to_work'] === '1') {
                <span class="chip gap-1.5"><span class="h-1.5 w-1.5 rounded-full bg-accent"></span>{{ 'hero.open' | t }}</span>
              }
              <a href="#contact" class="btn !py-1.5" (click)="jump($event, 'contact')">{{ 'hero.collab' | t }}</a>
              @if (site.content()?.hasCv) {
                <a href="/api/cv" target="_blank" class="btn-ghost !py-1.5"><app-icon name="download" [size]="15" /> {{ 'hero.cv' | t }}</a>
              }
            </div>

            <nav class="nav hidden lg:block" aria-label="In-page">
              <ul class="mt-14 w-max">
                @for (sec of sections; track sec.id) {
                  <li>
                    <a class="group flex items-center py-2.5" [href]="'#' + sec.id" (click)="jump($event, sec.id)" [class.active]="active() === sec.id">
                      <span
                        class="mr-4 h-px w-8 bg-ink-mute transition-all group-hover:w-16 group-hover:bg-ink motion-reduce:transition-none"
                        [class.!w-16]="active() === sec.id"
                        [class.!bg-accent]="active() === sec.id"
                      ></span>
                      <span
                        class="text-xs font-bold uppercase tracking-widest text-ink-mute group-hover:text-ink"
                        [class.!text-ink]="active() === sec.id"
                        >{{ sec.key | t }}</span
                      >
                    </a>
                  </li>
                }
              </ul>
            </nav>
          </div>

          <div class="mt-8 flex flex-col gap-5 lg:mt-0">
            <app-controls />
            <div class="flex items-center gap-5">
              <app-socials />
              <div class="hidden lg:block"><app-account-link /></div>
            </div>
          </div>
        </header>

        <!-- ================= right: content ================= -->
        <main id="content" class="pt-16 lg:w-[54%] lg:py-20">
          <!-- about -->
          <section id="about" class="mb-20 scroll-mt-16 lg:mb-32 lg:scroll-mt-24" aria-label="About">
            <h2 class="section-title sticky-head">{{ 'sec.about' | t }}</h2>
            <div class="prose-site" routerLinks [innerHTML]="i18n.loc(s(), 'about') | md"></div>
            <div class="mt-8 grid gap-6 sm:grid-cols-2">
              <div>
                <h3 class="mb-3 text-sm font-semibold text-ink">{{ 'sec.languages' | t }}</h3>
                <ul class="space-y-1.5 text-sm">
                  @for (l of languages(); track l.id) {
                    <li class="flex items-center justify-between gap-3">
                      <span>{{ i18n.loc(l.data, 'name') }} <span class="text-ink-mute">· {{ i18n.loc(l.data, 'note') }}</span></span>
                      <span class="flex gap-1" [attr.aria-label]="l.data.level + ' / 5'">
                        @for (d of [1, 2, 3, 4, 5]; track d) {
                          <span class="h-1.5 w-3 rounded-full" [class]="d <= l.data.level ? 'bg-accent' : 'bg-line'"></span>
                        }
                      </span>
                    </li>
                  }
                </ul>
              </div>
              <div>
                <h3 class="mb-3 text-sm font-semibold text-ink">{{ 'sec.beyond' | t }}</h3>
                <ul class="space-y-1.5 text-sm">
                  @for (b of beyond(); track b.id) {
                    <li><span class="mr-2" aria-hidden="true">{{ b.data.icon }}</span>{{ i18n.loc(b.data, 'text') }}</li>
                  }
                </ul>
              </div>
            </div>
          </section>

          <!-- experience + education -->
          <section id="experience" class="mb-20 scroll-mt-16 lg:mb-32 lg:scroll-mt-24" aria-label="Experience">
            <h2 class="section-title sticky-head">{{ 'sec.experience' | t }}</h2>
            <ol class="dimlist group/list space-y-3">
              @for (e of experience(); track e.id) {
                <li class="row">
                  <div class="row-bg"></div>
                  <p class="row-date">{{ i18n.loc(e.data, 'period') }}</p>
                  <div class="relative z-10 sm:col-span-6">
                    <h3 class="font-medium leading-snug text-ink">
                      @if (e.data.url) {
                        <a [href]="e.data.url" target="_blank" rel="noopener" class="group/link inline-flex items-baseline hover:text-accent">
                          <span class="absolute -inset-x-4 -inset-y-2.5 hidden rounded md:-inset-x-6 md:-inset-y-4 lg:block"></span>
                          {{ i18n.loc(e.data, 'role') }} · {{ e.data.org }}
                          <app-icon name="arrow-up-right" [size]="14" class="ml-1 translate-y-px transition group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5" />
                        </a>
                      } @else {
                        {{ i18n.loc(e.data, 'role') }} · {{ e.data.org }}
                      }
                    </h3>
                    <p class="mt-2 text-sm leading-normal">{{ i18n.loc(e.data, 'text') }}</p>
                    <ul class="mt-3 flex flex-wrap gap-1.5" aria-label="Technologies">
                      @for (t of e.data.tags ?? []; track t) {
                        <li class="chip">{{ t }}</li>
                      }
                    </ul>
                  </div>
                </li>
              }
            </ol>

            <h3 class="mb-4 mt-14 text-sm font-semibold uppercase tracking-widest text-ink">{{ 'sec.education' | t }}</h3>
            <ol class="dimlist group/list space-y-3">
              @for (e of education(); track e.id) {
                <li class="row">
                  <div class="row-bg"></div>
                  <p class="row-date">{{ i18n.loc(e.data, 'period') }}</p>
                  <div class="relative z-10 sm:col-span-6">
                    <h3 class="font-medium leading-snug text-ink">{{ i18n.loc(e.data, 'title') }}</h3>
                    <p class="text-sm text-ink-mute">{{ e.data.org }}</p>
                    <p class="mt-2 text-sm leading-normal">{{ i18n.loc(e.data, 'text') }}</p>
                  </div>
                </li>
              }
            </ol>

            <div class="mt-14 grid gap-8 sm:grid-cols-2">
              <div>
                <h3 class="mb-3 text-sm font-semibold uppercase tracking-widest text-ink">{{ 'sec.skills' | t }}</h3>
                @for (g of skills(); track g.id) {
                  <p class="mb-1 mt-3 text-xs font-semibold text-ink-mute">{{ i18n.loc(g.data, 'group') }}</p>
                  <ul class="flex flex-wrap gap-1.5">
                    @for (x of g.data.items; track x) {
                      <li class="chip">{{ x }}</li>
                    }
                  </ul>
                }
              </div>
              <div>
                <h3 class="mb-3 text-sm font-semibold uppercase tracking-widest text-ink">{{ 'sec.certs' | t }}</h3>
                <ul class="space-y-2 text-sm">
                  @for (c of certs(); track c.id) {
                    <li class="flex justify-between gap-3">
                      @if (c.data.url) {
                        <a [href]="c.data.url" target="_blank" rel="noopener" class="link !font-normal">{{ c.data.name }}</a>
                      } @else {
                        <span>{{ c.data.name }}</span>
                      }
                      <span class="font-mono text-xs text-ink-mute">{{ c.data.year }}</span>
                    </li>
                  }
                </ul>
              </div>
            </div>
          </section>

          <!-- projects -->
          <section id="projects" class="mb-20 scroll-mt-16 lg:mb-32 lg:scroll-mt-24" aria-label="Projects">
            <h2 class="section-title sticky-head">{{ 'sec.projects' | t }}</h2>
            <ul class="dimlist group/list space-y-3">
              @for (p of projects(); track p.id) {
                <li class="row">
                  <div class="row-bg"></div>
                  <div class="relative z-10 sm:order-2 sm:col-span-6">
                    <h3 class="font-medium leading-snug text-ink">
                      @if (p.data.url || p.data.repo) {
                        <a [href]="p.data.url || p.data.repo" target="_blank" rel="noopener" class="group/link inline-flex items-baseline hover:text-accent">
                          <span class="absolute -inset-x-4 -inset-y-2.5 hidden rounded md:-inset-x-6 md:-inset-y-4 lg:block"></span>
                          {{ p.data.name }}
                          <app-icon name="arrow-up-right" [size]="14" class="ml-1 translate-y-px transition group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5" />
                        </a>
                      } @else {
                        {{ p.data.name }}
                      }
                    </h3>
                    <p class="mt-2 text-sm leading-normal">{{ i18n.loc(p.data, 'text') }}</p>
                    @if (p.data.url && p.data.repo) {
                      <a [href]="p.data.repo" target="_blank" rel="noopener" class="relative z-20 mt-2 inline-flex items-center gap-1 text-sm font-medium text-ink hover:text-accent">
                        <app-icon name="github" [size]="14" /> {{ 'proj.code' | t }}
                      </a>
                    }
                    <ul class="mt-3 flex flex-wrap gap-1.5">
                      @for (t of p.data.tags ?? []; track t) {
                        <li class="chip">{{ t }}</li>
                      }
                    </ul>
                  </div>
                  <div class="relative z-10 mb-2 mt-1 sm:order-1 sm:col-span-2">
                    <div class="grid aspect-[4/3] w-24 place-items-center rounded-lg border border-line bg-bg font-mono text-2xl font-bold text-accent sm:w-full">
                      {{ initials(p.data.name) }}
                    </div>
                  </div>
                </li>
              }
            </ul>

            @if (!reposLoaded() || repos().length) {
              <div class="mt-12">
                <div class="mb-4 flex items-baseline justify-between gap-3">
                  <h3 class="text-sm font-semibold uppercase tracking-widest text-ink">{{ 'sec.github' | t }}</h3>
                  <span class="text-xs text-ink-mute">{{ 'sec.github.note' | t }}</span>
                </div>
                <ul class="grid gap-3 sm:grid-cols-2">
                  @for (r of repos(); track r.name) {
                    <li>
                      <a [href]="r.url" target="_blank" rel="noopener" class="card block h-full p-4 transition hover:-translate-y-0.5 hover:border-accent">
                        <p class="flex items-center gap-2 font-mono text-sm font-semibold text-ink">
                          <app-icon name="github" [size]="15" /> <span class="truncate">{{ r.name }}</span>
                        </p>
                        <p class="mt-1.5 line-clamp-2 text-xs leading-relaxed">{{ r.description || '—' }}</p>
                        <p class="mt-2 flex items-center gap-3 text-xs text-ink-mute">
                          @if (r.language) {
                            <span>{{ r.language }}</span>
                          }
                          <span class="inline-flex items-center gap-1"><app-icon name="star" [size]="12" /> {{ r.stars }}</span>
                          <span>{{ i18n.ago(toTs(r.pushedAt)) }}</span>
                        </p>
                      </a>
                    </li>
                  } @empty {
                    <li class="text-sm text-ink-mute">{{ 'misc.loading' | t }}</li>
                  }
                </ul>
              </div>
            }
          </section>

          <!-- writing -->
          <section id="writing" class="mb-20 scroll-mt-16 lg:mb-32 lg:scroll-mt-24" aria-label="Writing">
            <h2 class="section-title sticky-head">{{ 'sec.writing' | t }}</h2>
            <ul class="dimlist group/list space-y-3">
              @for (p of posts(); track p.id) {
                <li class="row">
                  <div class="row-bg"></div>
                  <p class="row-date">{{ i18n.date(p.publishedAt!) }}</p>
                  <div class="relative z-10 sm:col-span-6">
                    <h3 class="font-medium leading-snug text-ink">
                      <a [routerLink]="['/blog', p.slug]" class="group/link hover:text-accent">
                        <span class="absolute -inset-x-4 -inset-y-2.5 hidden rounded md:-inset-x-6 md:-inset-y-4 lg:block"></span>
                        {{ i18n.loc(p, 'title') }}
                      </a>
                    </h3>
                    <p class="mt-2 text-sm leading-normal">{{ i18n.loc(p, 'summary') }}</p>
                    <p class="mt-2 flex gap-3 text-xs text-ink-mute">
                      <span class="inline-flex items-center gap-1"><app-icon name="eye" [size]="12" /> {{ p.views }}</span>
                      <span class="inline-flex items-center gap-1"><app-icon name="message" [size]="12" /> {{ p.comments ?? 0 }}</span>
                    </p>
                  </div>
                </li>
              } @empty {
                <li class="text-sm text-ink-mute">{{ 'blog.empty' | t }}</li>
              }
            </ul>
            <a routerLink="/blog" class="mt-8 inline-flex items-center gap-1 font-semibold text-ink hover:text-accent">
              {{ 'blog.all' | t }} <app-icon name="arrow-up-right" [size]="15" />
            </a>
          </section>

          <!-- contact -->
          <section id="contact" class="mb-20 scroll-mt-16 lg:mb-32 lg:scroll-mt-24" aria-label="Contact">
            <h2 class="section-title sticky-head">{{ 'sec.contact' | t }}</h2>
            <p class="mb-6">{{ 'contact.sub' | t }}</p>
            <form class="card space-y-4 p-5" (ngSubmit)="sendContact()">
              <div class="grid gap-4 sm:grid-cols-2">
                <label class="block">
                  <span class="label">{{ 'contact.name' | t }}</span>
                  <input class="field" name="cname" [(ngModel)]="contact.name" required maxlength="60" autocomplete="name" />
                </label>
                <label class="block">
                  <span class="label">{{ 'contact.email' | t }}</span>
                  <input class="field" name="cemail" type="email" [(ngModel)]="contact.email" required maxlength="120" autocomplete="email" />
                </label>
              </div>
              <label class="block">
                <span class="label">{{ 'contact.message' | t }}</span>
                <textarea class="field min-h-32" name="cmsg" [(ngModel)]="contact.message" required maxlength="4000"></textarea>
              </label>
              <input class="hidden" name="website" tabindex="-1" autocomplete="off" [(ngModel)]="contact.website" aria-hidden="true" />
              <div class="flex flex-wrap items-center gap-3">
                <button class="btn" [disabled]="sending()"><app-icon name="send" [size]="15" /> {{ 'contact.send' | t }}</button>
                <a [routerLink]="session.user() ? '/account' : '/login'" [queryParams]="session.user() ? {} : { next: '/account' }" class="btn-ghost">
                  <app-icon name="message" [size]="15" /> {{ 'contact.dm' | t }}
                </a>
              </div>
            </form>
          </section>

          <!-- guestbook -->
          <section id="guestbook" class="mb-16 scroll-mt-16 lg:scroll-mt-24" aria-label="Guestbook">
            <h2 class="section-title sticky-head">{{ 'sec.guestbook' | t }}</h2>
            <p class="mb-6 text-sm">{{ 'sec.guestbook.sub' | t }}</p>
            <app-comments thread="home" />
          </section>

          <app-footer />
        </main>
      </div>
    </div>

    <!-- "you can scroll" cue: fades out after the first scroll -->
    <button
      class="scroll-cue card fixed bottom-6 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full !bg-surface/90 px-3.5 py-2 text-[11px] font-semibold uppercase tracking-widest text-ink-soft shadow-lg backdrop-blur transition-opacity duration-500 hover:border-accent hover:text-accent"
      [class.opacity-0]="scrolled()"
      [class.pointer-events-none]="scrolled()"
      (click)="nudge()"
      [attr.aria-label]="'hero.scroll' | t"
    >
      <span class="mouse"><span class="wheel"></span></span>
      {{ 'hero.scroll' | t }}
    </button>
  `,
  styles: `
    .sticky-head {
      position: sticky;
      top: 0;
      z-index: 20;
      margin: 0 -1.5rem 1rem;
      padding: 1.25rem 1.5rem;
      background: color-mix(in srgb, var(--bg) 75%, transparent);
      backdrop-filter: blur(8px);
    }
    @media (min-width: 1024px) {
      .sticky-head {
        position: static;
        margin: 0 0 1.5rem;
        padding: 0;
        background: none;
        backdrop-filter: none;
      }
    }
    .row {
      position: relative;
      display: grid;
      gap: 0.5rem;
      padding: 1rem 0;
      transition: opacity 0.3s;
    }
    @media (min-width: 640px) {
      .row {
        grid-template-columns: repeat(8, minmax(0, 1fr));
        gap: 2rem;
      }
    }
    @media (min-width: 1024px) {
      /* hovering one card dims its siblings */
      .dimlist:hover .row {
        opacity: 0.5;
      }
      .dimlist .row:hover {
        opacity: 1;
      }
      .row:hover .row-bg {
        background: color-mix(in srgb, var(--surface) 70%, transparent);
        box-shadow: inset 0 1px 0 0 color-mix(in srgb, var(--ink) 8%, transparent);
      }
    }
    .row-bg {
      position: absolute;
      inset: 0 -1.5rem;
      border-radius: 0.6rem;
      transition: background 0.2s;
    }
    .row-date {
      position: relative;
      z-index: 10;
      margin-top: 0.15rem;
      font-size: 0.72rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--ink-mute);
      grid-column: span 2 / span 2;
    }
    .mouse {
      width: 15px;
      height: 22px;
      border: 1.75px solid currentColor;
      border-radius: 9px;
      display: flex;
      justify-content: center;
      padding-top: 3px;
    }
    .wheel {
      width: 2.5px;
      height: 5px;
      border-radius: 2px;
      background: var(--accent);
      animation: wheel 1.6s ease-in-out infinite;
    }
    .scroll-cue {
      animation: bob 2.4s ease-in-out infinite;
    }
    @keyframes wheel {
      0% {
        transform: translateY(0);
        opacity: 1;
      }
      80% {
        transform: translateY(7px);
        opacity: 0;
      }
      100% {
        opacity: 0;
      }
    }
    @keyframes bob {
      50% {
        transform: translate(-50%, -6px);
      }
    }
  `,
})
export class Home implements OnInit, OnDestroy {
  site = inject(Site);
  session = inject(Session);
  i18n = inject(I18n);
  private api = inject(Api);
  private toast = inject(Toast);
  private zone = inject(NgZone);

  sections = SECTIONS;
  s = this.site.s;
  active = signal('about');
  scrolled = signal(false);
  sending = signal(false);
  repos = signal<Repo[]>([]);
  reposLoaded = signal(false);
  posts = signal<PostSummary[]>([]);
  contact = { name: '', email: '', message: '', website: '' };

  experience = computed(() => this.site.items('experience'));
  education = computed(() => this.site.items('education'));
  projects = computed(() => this.site.items('project'));
  skills = computed(() => this.site.items('skill'));
  languages = computed(() => this.site.items('language'));
  certs = computed(() => this.site.items('cert'));
  beyond = computed(() => this.site.items('beyond'));

  private observer?: IntersectionObserver;

  ngOnInit() {
    this.loadRepos();
    this.api.posts().then((r) => this.posts.set(r.posts.slice(0, 3))).catch(() => {});
    this.zone.runOutsideAngular(() => window.addEventListener('scroll', this.onScroll, { passive: true }));
    // Highlight the nav entry of the section in view.
    setTimeout(() => {
      this.observer = new IntersectionObserver(
        (entries) => {
          for (const e of entries) if (e.isIntersecting) this.zone.run(() => this.active.set(e.target.id));
        },
        { rootMargin: '-35% 0px -60% 0px' },
      );
      for (const s of SECTIONS) {
        const el = document.getElementById(s.id);
        if (el) this.observer.observe(el);
      }
    });
  }

  ngOnDestroy() {
    window.removeEventListener('scroll', this.onScroll);
    this.observer?.disconnect();
  }

  private async loadRepos() {
    try {
      const r = await this.api.github();
      if (r.repos.length) {
        this.repos.set(r.repos);
        return;
      }
      // Fallback if the edge IP hits GitHub's unauthenticated rate limit: query directly from the browser.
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
      }
    } catch {
      /* GitHub feed is optional */
    } finally {
      this.reposLoaded.set(true);
    }
  }

  private onScroll = () => {
    const sc = window.scrollY > 60;
    if (sc !== this.scrolled()) this.zone.run(() => this.scrolled.set(sc));
  };

  jump(e: Event, id: string) {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    history.replaceState(null, '', '#' + id);
  }

  nudge() {
    window.scrollBy({ top: window.innerHeight * 0.8, behavior: 'smooth' });
  }

  initials = (n: string) =>
    n
      .replace(/[^A-Za-z0-9 ./-]/g, '')
      .split(/[\s./-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('');
  toTs = (iso: string) => new Date(iso).getTime();

  async sendContact() {
    this.sending.set(true);
    try {
      await this.api.contact(this.contact);
      this.toast.ok('contact.sent');
      this.contact = { name: '', email: '', message: '', website: '' };
    } catch (e) {
      this.toast.error(e);
    } finally {
      this.sending.set(false);
    }
  }
}
