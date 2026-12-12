import { ChangeDetectionStrategy, Component, ElementRef, NgZone, OnInit, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { ToastHost } from './ui/toast';
import { I18n, TPipe } from './core/i18n';
import { Live } from './core/live';
import { Music } from './core/music';
import { Prefs, Session, Shell, Site, Toast } from './core/stores';
import { Topbar } from './ui/chrome';
import { Cursor, LiveChat, LiveCursors } from './ui/fx';
import { Icon } from './ui/icon';
import { Intro } from './ui/intro';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ToastHost, TPipe, Topbar, Cursor, LiveCursors, LiveChat, Intro, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a href="#content" class="sr-only z-[200] rounded-md bg-accent px-4 py-2 font-semibold text-bg focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
      {{ 'nav.skip' | t }}
    </a>
    <div #bar class="fixed inset-x-0 top-0 z-[70] h-0.5 origin-left bg-accent will-change-transform" style="transform: scaleX(0)" aria-hidden="true"></div>
    <app-cursor />
    @if (!isHome()) {
      <app-topbar />
    }
    <div class="relative z-10">
      <router-outlet />
    </div>
    <app-live-cursors />
    <app-live-chat />
    @if (showTop()) {
      <button
        class="card fixed bottom-4 left-4 z-40 grid h-10 w-10 place-items-center rounded-full text-ink shadow-lg transition hover:-translate-y-0.5 hover:text-accent sm:bottom-6 sm:left-6"
        (click)="top()"
        aria-label="Back to top"
      >
        <app-icon name="arrow-up" [size]="18" />
      </button>
    }
    @defer (when shell.intro()) {
      @if (shell.intro()) {
        <app-intro (closed)="shell.intro.set(false)" />
      }
    }
    <app-toast />
    <div class="adsbox-bait ad-banner adsbygoogle textads banner-ads" #bait aria-hidden="true">&nbsp;</div>
  `,
})
export class App implements OnInit {
  private router = inject(Router);
  private zone = inject(NgZone);
  private session = inject(Session);
  private site = inject(Site);
  private live = inject(Live);
  private prefs = inject(Prefs);
  private music = inject(Music);
  private toast = inject(Toast);
  private i18n = inject(I18n);
  private bar = viewChild<ElementRef<HTMLElement>>('bar');
  shell = inject(Shell);

  isHome = signal(location.pathname === '/');
  showTop = signal(false);
  private path = location.pathname;
  private liveReady = false;
  private scrollRaf = 0;

  constructor() {
    // Live room follows the preference, the current page and the logged-in identity.
    // Defer the initial WebSocket handshake until idle so it doesn't compete with first paint.
    effect(() => {
      const on = this.prefs.live.get();
      untracked(() => {
        if (!on) {
          this.live.disable();
        } else if (this.liveReady) {
          this.live.enable(this.path);
        }
      });
    });
    let lastUser: string | null | undefined;
    effect(() => {
      const id = this.session.user()?.id ?? null;
      if (lastUser !== undefined && id !== lastUser) untracked(() => this.live.reconnect());
      lastUser = id;
    });
    let slow = 0;
    effect(() => {
      const n = this.live.slowDown();
      if (n > slow) untracked(() => this.toast.info('live.slow', undefined, 2500));
      slow = n;
    });
    let welcomed = false;
    effect(() => {
      if (this.live.connected() && this.live.online() > 1 && !welcomed) {
        welcomed = true;
        untracked(() => this.toast.info('live.connected', undefined, 3500));
      }
    });
    effect(() => {
      // keep <title> language-neutral; refresh lang attr for screen readers
      document.documentElement.lang = this.i18n.lang();
    });
  }

  ngOnInit() {
    this.session.refresh();
    this.site.load();

    // Open the live WebSocket once the browser finishes initial paint / critical requests.
    const startLive = () => {
      this.liveReady = true;
      if (this.prefs.live.get()) this.live.enable(this.path);
    };
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback;
    if (ric) ric(startLive, { timeout: 600 });
    else window.setTimeout(startLive, 300);

    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe((e) => {
      this.path = (e as NavigationEnd).urlAfterRedirects.split(/[?#]/)[0];
      this.isHome.set(this.path === '/');
      this.live.setPage(this.path);
      const el = this.bar()?.nativeElement;
      if (el) el.style.transform = 'scaleX(0)';
      if (this.showTop()) this.showTop.set(false);
    });

    this.zone.runOutsideAngular(() => {
      window.addEventListener(
        'scroll',
        () => {
          if (this.scrollRaf) return;
          this.scrollRaf = requestAnimationFrame(() => {
            this.scrollRaf = 0;
            const h = document.documentElement.scrollHeight - innerHeight;
            const p = h > 0 ? Math.min(1, Math.max(0, scrollY / h)) : 0;
            const el = this.bar()?.nativeElement;
            if (el) el.style.transform = `scaleX(${p})`;
            const show = p > 0.25;
            if (show !== this.showTop()) this.zone.run(() => this.showTop.set(show));
          });
        },
        { passive: true },
      );
      document.addEventListener('keydown', (e) => {
        const t = e.target as HTMLElement;
        if (e.key === '`' && !/INPUT|TEXTAREA|SELECT/.test(t.tagName) && !t.isContentEditable) {
          e.preventDefault();
          this.zone.run(() => this.shell.intro.update((v) => !v));
        }
      });
      // Browsers block audio until a gesture: resume music on the first click if it was on last time.
      if (this.prefs.music.get()) {
        const resume = () => {
          this.music.start();
          window.removeEventListener('pointerdown', resume);
          window.removeEventListener('keydown', resume);
        };
        window.addEventListener('pointerdown', resume);
        window.addEventListener('keydown', resume);
      }
    });

    // Interactive intro on the first visit to the home page.
    let seen = false;
    try {
      seen = localStorage.getItem('intro-seen') === '1';
    } catch {}
    if (!seen && location.pathname === '/' && !navigator.webdriver) this.shell.intro.set(true);

    setTimeout(() => this.detectAdblock(), 2500);
  }

  top() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** Classic bait element: ad blockers hide anything that looks like an ad slot. */
  private detectAdblock() {
    const bait = document.querySelector('.adsbox-bait') as HTMLElement | null;
    if (!bait) return;
    const blocked = bait.offsetHeight === 0 || getComputedStyle(bait).display === 'none' || getComputedStyle(bait).visibility === 'hidden';
    let told = false;
    try {
      told = sessionStorage.getItem('adblock-told') === '1';
    } catch {}
    if (blocked && !told) {
      this.toast.info('adblock', undefined, 7000);
      try {
        sessionStorage.setItem('adblock-told', '1');
      } catch {}
    }
  }
}
