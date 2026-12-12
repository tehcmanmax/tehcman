import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { I18n, TPipe } from '../core/i18n';
import { Music } from '../core/music';
import { Prefs, Session, Shell, Site, Theme, Toast } from '../core/stores';
import { Icon } from './icon';
import { Logo } from './logo';

/** Row of toggles: theme (ripple), language, music, live room, terminal. */
@Component({
  selector: 'app-controls',
  imports: [TPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-wrap items-center gap-1">
      <button class="icon-btn" (click)="theme.toggle($event)" [attr.aria-label]="'ctl.theme' | t" [title]="'ctl.theme' | t">
        <app-icon [name]="theme.dark() ? 'sun' : 'moon'" />
      </button>
      <button class="icon-btn !w-auto px-2 font-mono text-xs font-bold" (click)="i18n.toggle()" [attr.aria-label]="'ctl.lang' | t" [title]="'ctl.lang' | t">
        {{ i18n.lang() === 'de' ? 'EN' : 'DE' }}
      </button>
      <button class="icon-btn" (click)="toggleMusic()" [attr.aria-pressed]="music.playing()" [attr.aria-label]="'ctl.music' | t" [title]="'ctl.music' | t">
        <app-icon name="music" />
        @if (music.playing()) {
          <span class="sr-only">on</span>
        }
      </button>
      <button class="icon-btn" (click)="toggleLive()" [attr.aria-pressed]="prefs.live.get()" [attr.aria-label]="'ctl.live' | t" [title]="'ctl.live' | t">
        <app-icon name="live" />
      </button>
      <button class="icon-btn hidden sm:inline-grid" (click)="prefs.cursor.set(!prefs.cursor.get())" [attr.aria-pressed]="prefs.cursor.get()" [attr.aria-label]="'ctl.cursor' | t" [title]="'ctl.cursor' | t">
        <app-icon name="pointer" />
      </button>
      <button class="icon-btn" (click)="shell.intro.set(true)" [attr.aria-label]="'ctl.terminal' | t" [title]="('ctl.terminal' | t) + ' ( \` )'">
        <app-icon name="terminal" />
      </button>
    </div>
  `,
})
export class Controls {
  theme = inject(Theme);
  i18n = inject(I18n);
  music = inject(Music);
  prefs = inject(Prefs);
  private toast = inject(Toast);
  shell = inject(Shell);

  async toggleMusic() {
    await this.music.toggle();
    this.prefs.music.set(this.music.playing());
    this.toast.info(this.music.playing() ? 'music.on' : 'music.off', undefined, 2500);
  }
  toggleLive() {
    const on = !this.prefs.live.get();
    this.prefs.live.set(on);
    if (!on) this.toast.info('live.off', undefined, 2500);
  }
}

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

/** Compact top bar for every page except the home page. */
@Component({
  selector: 'app-topbar',
  imports: [RouterLink, RouterLinkActive, TPipe, Logo, Controls, AccountLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="sticky top-0 z-40 border-b border-line/60 bg-bg/80 backdrop-blur">
      <div class="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2.5 sm:px-6">
        <a routerLink="/" class="flex items-center gap-2.5 font-bold text-ink" aria-label="Home">
          <app-logo [size]="34" />
          <span class="hidden sm:inline">{{ site.s()['short_name'] || 'Max' }}</span>
        </a>
        <nav class="ml-2 flex items-center gap-1 text-sm">
          <a routerLink="/blog" routerLinkActive="!text-accent" class="rounded-md px-2.5 py-1.5 text-ink-soft hover:text-accent">{{ 'nav.blog' | t }}</a>
          @if (session.isAdmin()) {
            <a routerLink="/admin" fragment="notes" class="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-ink-soft hover:text-accent">
              <app-icon name="lock" [size]="13" /> Notes
            </a>
          }
        </nav>
        <div class="ml-auto flex items-center gap-1">
          <app-controls class="hidden md:block" />
          <app-account-link />
        </div>
      </div>
    </header>
  `,
})
export class Topbar {
  site = inject(Site);
  session = inject(Session);
}

