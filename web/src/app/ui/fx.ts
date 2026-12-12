import { ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, OnInit, effect, inject, signal, viewChild } from '@angular/core';
import { Api } from '../core/api';
import { TPipe } from '../core/i18n';
import { Live } from '../core/live';
import { Session } from '../core/stores';
import { Icon } from './icon';

/** Other visitors' cursors, drawn where they are on the same page. */
@Component({
  selector: 'app-live-cursors',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (p of live.samePage(); track p.id) {
      <div
        class="pointer-events-none absolute left-0 top-0 z-[60] transition-transform duration-100 ease-linear"
        [style.transform]="'translate3d(' + (p.x! * width()) + 'px,' + p.y + 'px,0)'"
        aria-hidden="true"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" [attr.fill]="p.color" stroke="white" stroke-width="1.5">
          <path d="M4.04 4.66a.5.5 0 0 1 .62-.62l15.5 5.3a.5.5 0 0 1-.07.97l-6.1 1.2a2 2 0 0 0-1.56 1.56l-1.2 6.1a.5.5 0 0 1-.97.07Z" />
        </svg>
        <span class="ml-4 -mt-1 inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold text-white shadow" [style.background]="p.color">
          {{ p.name }}
        </span>
      </div>
    }
  `,
})
export class LiveCursors implements OnInit, OnDestroy {
  private zone = inject(NgZone);
  live = inject(Live);
  width = signal(document.documentElement.scrollWidth);

  constructor() {
    // Only the existing shared live room needs mouse positions.
    effect((cleanup) => {
      if (!this.live.connected() || this.live.online() < 2) return;
      const move = (event: PointerEvent) => {
        if (event.pointerType === 'mouse') this.live.cursor(event.pageX / Math.max(1, this.width()), event.pageY);
      };
      this.zone.runOutsideAngular(() => window.addEventListener('pointermove', move, { passive: true }));
      cleanup(() => window.removeEventListener('pointermove', move));
    });
  }

  private onResize = () => {
    const w = document.documentElement.scrollWidth;
    if (w !== this.width()) this.zone.run(() => this.width.set(w));
  };
  ngOnInit() {
    this.zone.runOutsideAngular(() => window.addEventListener('resize', this.onResize, { passive: true }));
  }
  ngOnDestroy() {
    window.removeEventListener('resize', this.onResize);
  }
}

/** Floating "N online" pill that opens the public chat. */
@Component({
  selector: 'app-live-chat',
  imports: [TPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (live.connected()) {
      <div class="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-3 sm:bottom-6 sm:right-6">
        @if (open()) {
          <section
            class="card flex h-[26rem] max-h-[70dvh] w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden shadow-2xl"
            role="dialog"
            [attr.aria-label]="'live.chat' | t"
          >
            <header class="flex items-center justify-between border-b border-line px-4 py-3">
              <div>
                <h2 class="text-sm font-bold text-ink">{{ 'live.chat' | t }}</h2>
                <p class="text-xs text-ink-mute">{{ 'live.rules' | t }}</p>
              </div>
              <button class="icon-btn" (click)="toggle()" aria-label="Close"><app-icon name="x" /></button>
            </header>
            <ol #list class="flex-1 space-y-2 overflow-y-auto px-4 py-3 text-sm" aria-live="polite">
              @for (m of live.chat(); track m.id) {
                <li class="group">
                  <span class="font-semibold" [style.color]="m.color">{{ m.name }}</span>
                  @if (m.admin) {
                    <span class="chip ml-1 !px-1.5 !py-0 !text-[10px]">Max</span>
                  }
                  @if (m.peer === live.me()?.id) {
                    <span class="text-xs text-ink-mute"> ({{ 'live.you' | t }})</span>
                  }
                  <span class="text-ink-soft">: {{ m.text }}</span>
                  @if (session.isAdmin()) {
                    <button class="ml-1 hidden text-xs text-red-500 group-hover:inline" (click)="remove(m.id)">✕</button>
                  }
                </li>
              } @empty {
                <li class="py-8 text-center text-ink-mute">{{ 'live.empty' | t }}</li>
              }
            </ol>
            <form class="flex flex-col gap-2 border-t border-line p-3" (submit)="say($event)">
              @if (!live.me()?.auth) {
                <input
                  class="field !py-1.5 text-xs"
                  name="nick"
                  [value]="live.me()?.name ?? ''"
                  (change)="rename($event)"
                  maxlength="24"
                  [attr.aria-label]="'live.name' | t"
                  [placeholder]="'live.name' | t"
                />
              }
              <div class="flex gap-2">
                <input
                  class="field"
                  name="text"
                  [value]="text()"
                  (input)="text.set($any($event.target).value)"
                  maxlength="280"
                  autocomplete="off"
                  [placeholder]="'live.placeholder' | t"
                />
                <button class="btn !px-3" [disabled]="!text().trim()" aria-label="Send"><app-icon name="send" [size]="16" /></button>
              </div>
            </form>
          </section>
        }
        <button
          class="card flex items-center gap-2 rounded-full !px-4 !py-2 text-sm font-semibold text-ink shadow-lg transition hover:-translate-y-0.5"
          (click)="toggle()"
          [attr.aria-expanded]="open()"
        >
          <span class="relative flex h-2.5 w-2.5">
            <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
            <span class="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500"></span>
          </span>
          {{ 'live.online' | t: { n: live.online() } }}
          <app-icon name="message" [size]="16" />
          @if (live.unread() > 0) {
            <span class="rounded-full bg-accent px-1.5 text-xs text-bg">{{ live.unread() }}</span>
          }
        </button>
      </div>
    }
  `,
})
export class LiveChat {
  live = inject(Live);
  session = inject(Session);
  private api = inject(Api);
  open = signal(false);
  text = signal('');
  private list = viewChild<ElementRef<HTMLElement>>('list');

  constructor() {
    effect(() => {
      this.live.chat();
      const el = this.list()?.nativeElement;
      if (el) queueMicrotask(() => (el.scrollTop = el.scrollHeight));
    });
  }

  toggle() {
    this.open.update((o) => !o);
    this.live.chatOpen = this.open();
    if (this.open()) this.live.unread.set(0);
  }
  say(e: Event) {
    e.preventDefault();
    const t = this.text().trim();
    if (!t) return;
    this.live.say(t);
    this.text.set('');
  }
  rename(e: Event) {
    const v = (e.target as HTMLInputElement).value.trim();
    if (v) this.live.rename(v);
  }
  remove(id: string) {
    this.api.deleteChat(id).catch(() => {});
  }
}
