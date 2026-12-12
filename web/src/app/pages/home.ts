import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, PostSummary, Repo } from '../core/api';
import { I18n, TPipe } from '../core/i18n';
import { RouterLinks, SimpleMdPipe } from '../core/simple-md';
import { Session, Site, Toast } from '../core/stores';
import { Footer, Socials } from '../ui/chrome';
import { Comments } from '../ui/comments';
import { Gallery } from '../ui/gallery';
import { Icon } from '../ui/icon';

@Component({
  selector: 'app-home',
  imports: [RouterLink, TPipe, SimpleMdPipe, RouterLinks, Icon, Socials, Footer, Comments, Gallery],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main id="content">
      <section class="hero" id="top" aria-labelledby="welcome">
        <div class="panorama" aria-hidden="true">
          <img class="day" src="/art/alps.webp" fetchpriority="high" alt="" />
          <img class="night" src="/art/midnight.webp" fetchpriority="low" decoding="async" alt="" />
        </div>
        <div class="wrap hero-body">
          @if (s()['open_to_work'] === '1') {
            <div class="availability"><i></i>{{ 'hero.open' | t }}</div>
          }
          <h1 id="welcome">{{ 'hero.hello' | t }} {{ s()['name'] || 'Max' }}<span>.</span></h1>
          <p class="role">{{ i18n.loc(s(), 'role') }}</p>
          <p class="description">{{ i18n.loc(s(), 'tagline') }}</p>
          <div class="hero-buttons">
            <a class="primary" routerLink="/" fragment="projects">{{ 'hero.work' | t }} <app-icon name="arrow-down" [size]="17" /></a>
            <a routerLink="/" fragment="contact">{{ 'hero.collab' | t }} <app-icon name="arrow-up-right" [size]="18" /></a>
          </div>
          <div class="identity">
            <app-socials />
            <span class="location"><app-icon name="map" [size]="16" />{{ i18n.loc(s(), 'location') }}</span>
          </div>
        </div>
      </section>
      <div class="wrap portfolio">
        <section id="projects" aria-labelledby="selected">
          <div class="section-head">
            <h2 class="section-title" id="selected">{{ 'sec.projects' | t }}</h2>
            <a class="github-link" [href]="'https://github.com/' + (s()['github_user'] || 'tehcmanmax') + '?tab=repositories'" target="_blank" rel="noopener">
              {{ 'proj.all' | t }} <app-icon name="arrow-up-right" [size]="17" />
            </a>
          </div>
          <ul class="work-grid">
            @for (p of projects(); track p.id) {
              <li class="work-card">
                <h3>
                  <span class="work-icon" [attr.data-project]="p.data.name">
                    <svg viewBox="0 0 36 36" width="31" height="31" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
                      @switch (p.data.name) {
                        @case ('Saynudge') { <path d="M4 16v4m5-9v14m6-20v26m6-20v14m6-17v20m5-12v4" /> }
                        @case ('Stateris') { <path stroke-width="5.2" d="M6 23v6m8-15v15m8-11v11M30 6v23"/> }
                        @case ('MatchRent') { <path d="M4 16 18 4l14 12M7 14v16h8V20h6v10h8V14" /> }
                        @default { <path d="m13 10-9 8 9 8m10-16 9 8-9 8" /> }
                      }
                    </svg>
                  </span>
                  @if (p.data.url || p.data.repo) {
                    <a [href]="p.data.url || p.data.repo" target="_blank" rel="noopener">{{ p.data.name }}<app-icon name="arrow-up-right" [size]="22" /></a>
                  } @else { {{ p.data.name }} }
                </h3>
                <p>{{ i18n.loc(p.data, 'text') }}</p>
                <div class="stack">
                  @for (t of p.data.tags ?? []; track t) { <span>{{ t }}</span> }
                  @if (p.data.url && p.data.repo) {
                    <a [href]="p.data.repo" target="_blank" rel="noopener" [attr.aria-label]="p.data.name + ' — GitHub'"><app-icon name="github" [size]="18"/></a>
                  }
                </div>
              </li>
            }
          </ul>
            @if (!reposLoaded() || repos().length) {
              <details class="repos">
                <summary>
                  <span>{{ 'sec.github' | t }}</span>
                </summary>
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
              </details>
            }
          </section>

          <!-- about -->
          <section id="about" class="chapter" aria-label="About">
            <h2 class="section-title">{{ 'sec.about' | t }}</h2>
            <div class="prose-site" routerLinks [innerHTML]="i18n.loc(s(), 'about') | simpleMd"></div>
            <div class="mt-8">
              <h3 class="mb-3 text-sm font-semibold text-ink">{{ 'sec.languages' | t }}</h3>
              <ul class="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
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
          </section>

          <!-- life: personal photos -->
          <app-gallery />

          <!-- experience + education -->
          <section id="experience" class="chapter" aria-label="Experience">
            <h2 class="section-title">{{ 'sec.experience' | t }}</h2>
            @if (site.content()?.hasCv) {
              <a href="/api/cv" target="_blank" class="btn-ghost mb-5"><app-icon name="download" [size]="15" /> {{ 'hero.cv' | t }}</a>
            }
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

          <!-- writing -->
          <section id="writing" class="chapter" aria-label="Writing">
            <h2 class="section-title">{{ 'sec.writing' | t }}</h2>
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
          <section id="contact" class="chapter" aria-label="Contact">
            <h2 class="section-title">{{ 'sec.contact' | t }}</h2>
            <p class="mb-6">{{ 'contact.sub' | t }}</p>
            <form class="card space-y-4 p-5" (submit)="sendContact($event)">
              <div class="grid gap-4 sm:grid-cols-2">
                <label class="block">
                  <span class="label">{{ 'contact.name' | t }}</span>
                  <input class="field" name="cname" [value]="contact.name" (input)="contact.name = $any($event.target).value" required maxlength="60" autocomplete="name" />
                </label>
                <label class="block">
                  <span class="label">{{ 'contact.email' | t }}</span>
                  <input class="field" name="cemail" type="email" [value]="contact.email" (input)="contact.email = $any($event.target).value" required maxlength="120" autocomplete="email" />
                </label>
              </div>
              <label class="block">
                <span class="label">{{ 'contact.message' | t }}</span>
                <textarea class="field min-h-32" name="cmsg" [value]="contact.message" (input)="contact.message = $any($event.target).value" required maxlength="4000"></textarea>
              </label>
              <input class="hidden" name="website" tabindex="-1" autocomplete="off" [value]="contact.website" (input)="contact.website = $any($event.target).value" aria-hidden="true" />
              <div class="flex flex-wrap items-center gap-3">
                <button class="btn" [disabled]="sending()"><app-icon name="send" [size]="15" /> {{ 'contact.send' | t }}</button>
                <a [routerLink]="session.user() ? '/account' : '/login'" [queryParams]="session.user() ? {} : { next: '/account' }" class="btn-ghost">
                  <app-icon name="message" [size]="15" /> {{ 'contact.dm' | t }}
                </a>
              </div>
            </form>
          </section>

          <!-- guestbook -->
          <section id="guestbook" class="chapter" aria-label="Guestbook">
            <h2 class="section-title">{{ 'sec.guestbook' | t }}</h2>
            <p class="mb-6 text-sm">{{ 'sec.guestbook.sub' | t }}</p>
            @defer (on viewport) {
              <app-comments thread="home" />
            } @placeholder {
              <p class="text-sm text-ink-mute">{{ 'misc.loading' | t }}</p>
            }
          </section>

        <app-footer />
      </div>
    </main>
  `,
})
export class Home implements OnInit {
  site = inject(Site);
  session = inject(Session);
  i18n = inject(I18n);
  private api = inject(Api);
  private toast = inject(Toast);



  s = this.site.s;

  sending = signal(false);
  repos = signal<Repo[]>(this.site.repos() ?? []);
  reposLoaded = signal(this.site.repos() !== null);
  posts = signal<PostSummary[]>(this.site.posts()?.slice(0, 3) ?? []);
  contact = { name: '', email: '', message: '', website: '' };

  experience = computed(() => this.site.items('experience'));
  education = computed(() => this.site.items('education'));
  projects = computed(() => this.site.items('project').slice(0, 2));
  skills = computed(() => this.site.items('skill'));
  languages = computed(() => this.site.items('language'));
  certs = computed(() => this.site.items('cert'));



  ngOnInit() {
    this.site
      .loadRepos()
      .then((list) => this.repos.set(list))
      .finally(() => this.reposLoaded.set(true));
    this.site
      .loadPosts()
      .then((list) => this.posts.set(list.slice(0, 3)))
      .catch(() => {});
  }

  toTs = (iso: string) => new Date(iso).getTime();

  async sendContact(e: Event) {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    if (!form.reportValidity()) return;
    this.sending.set(true);
    try {
      await this.api.contact(this.contact);
      this.toast.ok('contact.sent');
      this.contact = { name: '', email: '', message: '', website: '' };
      form.reset();
    } catch (err) {
      this.toast.error(err);
    } finally {
      this.sending.set(false);
    }
  }
}
