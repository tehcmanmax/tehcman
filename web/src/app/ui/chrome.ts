import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n, Key, TPipe } from '../core/i18n';
import { Music } from '../core/music';
import { Prefs, Session, Shell, Site, Theme, Toast } from '../core/stores';
import { Icon } from './icon';
import { Logo } from './logo';

/** Social links. */
@Component({
  selector: 'app-socials',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="flex items-center gap-4" aria-label="Social media">
      <li>
        <a class="block text-ink-mute transition hover:text-accent" [href]="'https://github.com/' + (site.s()['github_user'] || 'tehcmanmax')" target="_blank" rel="noopener" aria-label="GitHub">
          <app-icon name="github" [size]="22" />
        </a>
      </li>
      @if (site.s()['linkedin_url']; as li) {
        <li>
          <a class="block text-ink-mute transition hover:text-accent" [href]="li" target="_blank" rel="noopener" aria-label="LinkedIn">
            <app-icon name="linkedin" [size]="22" />
          </a>
        </li>
      }
      @if (site.s()['email_public']; as em) {
        <li>
          <a class="block text-ink-mute transition hover:text-accent" [href]="'mailto:' + em" aria-label="Email"><app-icon name="mail" [size]="22" /></a>
        </li>
      }
    </ul>
  `,
})
export class Socials {
  site = inject(Site);
}

/** Buy-me-a-coffee link and/or crypto tip jar modal (configured in /admin → Site content). */
@Component({
  selector: 'app-donate',
  imports: [TPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (site.s()['donate_url']; as url) {
      <a
        [href]="url"
        target="_blank"
        rel="noopener"
        class="inline-flex items-center gap-2 rounded-full bg-[#ffdd00] px-4 py-2 text-sm font-bold text-[#0d0c22] shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
      >
        <app-icon name="coffee" [size]="16" /> {{ 'donate' | t }}
      </a>
    }
    @if (wallets().length) {
      <button
        type="button"
        (click)="open.set(true)"
        [class]="
          site.s()['donate_url']
            ? 'btn-ghost !rounded-full !py-2 !text-sm'
            : 'inline-flex items-center gap-2 rounded-full bg-[#ffdd00] px-4 py-2 text-sm font-bold text-[#0d0c22] shadow-sm transition hover:-translate-y-0.5 hover:shadow-md'
        "
      >
        <app-icon name="coffee" [size]="16" /> {{ (site.s()['donate_url'] ? 'tip.btn' : 'donate') | t }}
      </button>
    }
    @if (open()) {
      <div
        class="fixed inset-0 z-[95] grid place-items-center bg-black/75 p-4 backdrop-blur-sm"
        (click)="open.set(false)"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tip-title"
      >
        <div class="card w-full max-w-md space-y-4 p-6 text-left shadow-2xl" (click)="$event.stopPropagation()">
          <header class="flex items-start justify-between gap-3">
            <div>
              <h2 id="tip-title" class="text-lg font-bold text-ink">{{ 'tip.title' | t }}</h2>
              <p class="mt-1 text-xs leading-relaxed text-ink-mute">{{ 'tip.sub' | t }}</p>
            </div>
            <button type="button" class="icon-btn -mr-1 -mt-1" (click)="open.set(false)" aria-label="Close">
              <app-icon name="x" [size]="18" />
            </button>
          </header>
          <ul class="space-y-3">
            @for (w of wallets(); track w.key) {
              <li class="rounded-xl border border-line bg-bg p-3.5">
                <div class="flex items-center justify-between gap-2">
                  <span class="flex items-center gap-2 text-sm font-bold text-ink">
                    <span class="chip !px-2 !py-0 font-mono text-[11px]">{{ w.symbol }}</span>
                    {{ w.label }}
                  </span>
                  <button type="button" class="btn-ghost !px-2.5 !py-1 text-xs" (click)="copy(w.key, w.address)">
                    <app-icon [name]="copied() === w.key ? 'check' : 'copy'" [size]="13" />
                    {{ (copied() === w.key ? 'tip.copied' : 'tip.copy') | t }}
                  </button>
                </div>
                <p class="mt-2 select-all break-all font-mono text-xs text-ink-soft">{{ w.address }}</p>
                <p class="mt-1 text-[11px] text-ink-mute">{{ w.network }}</p>
              </li>
            }
          </ul>
          <p class="text-[11px] text-ink-mute">{{ 'tip.note' | t }}</p>
        </div>
      </div>
    }
  `,
  host: {
    class: 'contents',
    '(document:keydown.escape)': 'open.set(false)',
  },
})
export class Donate {
  site = inject(Site);
  private toast = inject(Toast);
  open = signal(false);
  copied = signal<string | null>(null);

  wallets = computed(() => {
    const s = this.site.s();
    const defs = [
      { key: 'tip_btc', symbol: 'BTC', label: 'Bitcoin', network: 'Bitcoin mainnet' },
      { key: 'tip_eth', symbol: 'ETH', label: 'Ethereum / EVM', network: 'Ethereum, Arbitrum, Base, Optimism (ETH / USDC)' },
      { key: 'tip_sol', symbol: 'SOL', label: 'Solana', network: 'Solana mainnet (SOL / USDC)' },
    ];
    return defs
      .map((d) => ({ ...d, address: (s[d.key] ?? '').trim() }))
      .filter((d) => d.address.length > 0);
  });

  async copy(key: string, address: string) {
    try {
      await navigator.clipboard.writeText(address);
      this.copied.set(key);
      this.toast.ok('misc.copy');
      window.setTimeout(() => {
        if (this.copied() === key) this.copied.set(null);
      }, 2000);
    } catch {
      this.toast.raw('info', address);
    }
  }
}

/** Footer with the license line. */
@Component({
  selector: 'app-footer',
  imports: [RouterLink, TPipe, Donate, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <footer class="mt-24 space-y-5 border-t border-line pt-8 text-sm text-ink-mute">
      <div class="flex flex-wrap items-center gap-x-5 gap-y-3">
        <app-donate />
        <a routerLink="/time-machine" class="inline-flex items-center gap-1.5 hover:text-accent"><app-icon name="clock_rewind" [size]="16" /> {{ 'footer.time' | t }}</a>
        <a routerLink="/blog" class="hover:text-accent">{{ 'nav.blog' | t }}</a>
        <a routerLink="/privacy" class="hover:text-accent">{{ 'footer.privacy' | t }}</a>
        <a [href]="i18n.feed()" class="inline-flex items-center gap-1.5 hover:text-accent"><app-icon name="rss" [size]="15" /> RSS</a>
      </div>
      <p class="max-w-md leading-relaxed">{{ 'footer.built' | t }}</p>
      <p class="font-mono text-xs">
        <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="license noopener" class="hover:text-accent">CC BY-NC-SA 4.0</a>
        2021-PRESENT © {{ site.s()['name'] || 'Max' }}
      </p>
    </footer>
  `,
})
export class Footer {
  site = inject(Site);
  i18n = inject(I18n);
}

/** Log in / account link with unread badge. */
@Component({
  selector: 'app-account-link',
  imports: [RouterLink, TPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (session.user(); as u) {
      <a [routerLink]="session.isAdmin() ? '/admin' : '/account'" class="btn-ghost relative !py-1.5" [attr.aria-label]="(session.isAdmin() ? 'nav.admin' : 'nav.account') | t">
        <app-icon [name]="session.isAdmin() ? 'shield' : 'user'" [size]="16" />
        <span class="max-w-28 truncate">{{ u.name }}</span>
        @if (session.unread() > 0) {
          <span class="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] font-bold text-bg">{{ session.unread() }}</span>
        }
      </a>
    } @else {
      <a routerLink="/login" class="btn-ghost !py-1.5"><app-icon name="user" [size]="16" /> {{ 'nav.login' | t }}</a>
    }
  `,
})
export class AccountLink {
  session = inject(Session);
}

@Component({
  selector: 'app-topbar',
  imports: [RouterLink, TPipe, Logo, AccountLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="masthead">
      <div class="wrap toolbar">
        <a class="wordmark" routerLink="/" fragment="top" aria-label="tehcman">
          <app-logo />tehcman
        </a>
        <nav class="wide-nav" [attr.aria-label]="'nav.home' | t">
          @for (section of sections(); track section.id) {
            <a routerLink="/" [fragment]="section.id">{{ section.label | t }}</a>
          }
          <a routerLink="/blog">{{ 'nav.blog' | t }}</a>
          <a routerLink="/" fragment="contact">{{ 'nav.contact' | t }}</a>
        </nav>
        <div class="header-actions">
          <button class="radio" (click)="music.toggle()" [attr.aria-pressed]="music.playing()" [attr.aria-busy]="music.pending()"
            [title]="i18n.isDe() ? 'Lo-Fi-Radio umschalten' : 'Toggle lo-fi radio'">
            <span class="waveform" aria-hidden="true">
              @for (height of [6,13,19,10,16,8,4]; track $index) {
                <i [style.height.px]="height" [style.animation-delay.ms]="-$index * 147"></i>
              }
            </span>
            Radio
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              @if (music.playing() || music.pending()) {
                <path d="M1 1h3.4v10H1zm6.6 0H11v10H7.6z" />
              } @else {
                <path d="M2 1Q2 0 3 .6l8 4.7q1 .7 0 1.4l-8 4.7Q2 12 2 11z" />
              }
            </svg>
          </button>
          <button class="menu-toggle" popovertarget="site-menu" [attr.aria-label]="i18n.isDe() ? 'Menü' : 'Menu'">
            <app-icon name="menu" [size]="26" [stroke]="1.7"/>
          </button>
        </div>
        <div #menu id="site-menu" popover="auto" (click)="closeLink($event, menu)">
          <nav class="compact-nav">
            @for (section of sections(); track section.id) {
              <a routerLink="/" [fragment]="section.id">{{ section.label | t }}</a>
            }
            <a routerLink="/blog">{{ 'nav.blog' | t }}</a>
            <a routerLink="/" fragment="contact">{{ 'nav.contact' | t }}</a>
          </nav>
          <a routerLink="/" fragment="guestbook">{{ 'nav.guestbook' | t }}</a>
          <a routerLink="/time-machine">{{ 'footer.time' | t }}</a>
          @if (session.isAdmin()) { <a routerLink="/admin" fragment="notes">Notes</a> }
          <div class="menu-tools">
            <button class="icon-btn" [disabled]="music.playing()" (click)="theme.toggle($event)" [attr.aria-label]="'ctl.theme' | t" [title]="'ctl.theme' | t">
              <app-icon [name]="theme.dark() ? 'sun' : 'moon'" />
            </button>
            <button class="icon-btn font-mono text-sm" (click)="i18n.toggle()" [attr.aria-label]="'ctl.lang' | t" [title]="'ctl.lang' | t">
              {{ i18n.isDe() ? 'EN' : 'DE' }}
            </button>
            <button class="icon-btn" (click)="toggleLive()" [attr.aria-pressed]="prefs.live.get()" [attr.aria-label]="'ctl.live' | t" [title]="'ctl.live' | t">
              <app-icon name="live" />
            </button>
            <button class="icon-btn" (click)="menu.hidePopover(); shell.intro.set(true)" [attr.aria-label]="'ctl.terminal' | t" [title]="'ctl.terminal' | t">
              <app-icon name="terminal" />
            </button>
          </div>
          @if (music.playing()) {
            <button class="rain-control" role="switch" [attr.aria-checked]="prefs.rain.get()" (click)="prefs.rain.set(!prefs.rain.get())">
              {{ 'ctl.rain' | t }} <span aria-hidden="true"></span>
            </button>
          }
          <app-account-link />
        </div>
      </div>
    </header>
  `,
})
export class Topbar {
  private site = inject(Site);
  /** "Life" only shows up once there are photos to look at. */
  readonly sections = computed((): { id: string; label: Key }[] => [
    { id: 'projects', label: 'nav.projects' },
    { id: 'about', label: 'nav.about' },
    ...(this.site.items('photo').length ? [{ id: 'life', label: 'nav.life' as Key }] : []),
    { id: 'experience', label: 'nav.experience' },
  ]);
  session = inject(Session);
  music = inject(Music);
  theme = inject(Theme);
  i18n = inject(I18n);
  prefs = inject(Prefs);
  shell = inject(Shell);
  private toast = inject(Toast);

  closeLink(event: Event, menu: HTMLElement) {
    if ((event.target as Element).closest('a')) menu.hidePopover();
  }

  toggleLive() {
    const on = !this.prefs.live.get();
    this.prefs.live.set(on);
    if (!on) this.toast.info('live.off', undefined, 2500);
  }
}
