import { ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Api } from '../core/api';
import { TPipe } from '../core/i18n';
import { Live } from '../core/live';
import { Prefs, Session } from '../core/stores';
import { Icon } from './icon';

const finePointer = () => window.matchMedia('(pointer: fine)').matches && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Custom cursor (dot + trailing ring that swells over links) and the soft spotlight that follows it.
 * Runs outside Angular change detection with an on-demand RAF loop that sleeps at 0% CPU when idle.
 */
@Component({
  selector: 'app-cursor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="spot" #spot aria-hidden="true"></div>
    @if (on()) {
      <div class="ring" #ring aria-hidden="true"></div>
      <div class="dot" #dot aria-hidden="true"></div>
    }
  `,
  styles: `
    .spot {
      pointer-events: none;
      position: fixed;
      inset: 0;
      z-index: 0;
      background: radial-gradient(600px circle at var(--mx, 50%) var(--my, -20%), var(--glow), transparent 80%);
    }
    .dot,
    .ring {
      pointer-events: none;
      position: fixed;
      left: 0;
      top: 0;
      z-index: 9999;
      border-radius: 9999px;
      opacity: 0;
      will-change: transform;
      transition: opacity 0.2s;
    }
    .dot {
      width: 6px;
      height: 6px;
      margin: -3px 0 0 -3px;
      background: var(--accent);
    }
    .ring {
      width: 34px;
      height: 34px;
      margin: -17px 0 0 -17px;
      border: 1.5px solid var(--accent);
      scale: 1;
      transition:
        opacity 0.2s,
        scale 0.2s,
        background 0.2s;
    }
    .ring.hover {
      scale: 1.58;
      background: var(--accent-soft);
    }
    .ring.down {
      scale: 0.7;
    }
  `,
})
export class Cursor implements OnInit, OnDestroy {
  private zone = inject(NgZone);
  private prefs = inject(Prefs);
  private live = inject(Live);
  on = computed(() => this.prefs.cursor.get() && finePointer());
  private spot = viewChild<ElementRef<HTMLElement>>('spot');
  private ring = viewChild<ElementRef<HTMLElement>>('ring');
  private dot = viewChild<ElementRef<HTMLElement>>('dot');
  private x = -100;
  private y = -100;
  private rx = -100;
  private ry = -100;
  private spotDirty = false;
  private raf = 0;
  private visible = false;
  private docWidth = Math.max(1, document.documentElement.scrollWidth || window.innerWidth);
  private lastTarget: EventTarget | null = null;

  constructor() {
    effect(() => document.documentElement.classList.toggle('custom-cursor', this.on()));
  }

  ngOnInit() {
    this.zone.runOutsideAngular(() => {
      window.addEventListener('pointermove', this.move, { passive: true });
      window.addEventListener('pointerdown', this.down, { passive: true });
      window.addEventListener('pointerup', this.up, { passive: true });
      window.addEventListener('resize', this.onResize, { passive: true });
      document.addEventListener('pointerleave', this.leave);
    });
  }

  ngOnDestroy() {
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerdown', this.down);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('pointerleave', this.leave);
    cancelAnimationFrame(this.raf);
    document.documentElement.classList.remove('custom-cursor');
  }

  private onResize = () => {
    this.docWidth = Math.max(1, document.documentElement.scrollWidth || window.innerWidth);
  };

  private schedule() {
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  }

  private move = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    this.x = e.clientX;
    this.y = e.clientY;
    this.spotDirty = true;
    this.live.cursor(e.pageX / this.docWidth, e.pageY);
    if (!this.visible) {
      this.visible = true;
      this.rx = this.x;
      this.ry = this.y;
      this.setOpacity('1');
    }
    if (e.target !== this.lastTarget) {
      this.lastTarget = e.target;
      const t = e.target as HTMLElement | null;
      const interactive = !!t?.closest?.('a, button, [role=button], label, select, summary, .cursor-hover');
      this.ring()?.nativeElement.classList.toggle('hover', interactive);
    }
    this.schedule();
  };
  private down = () => this.ring()?.nativeElement.classList.add('down');
  private up = () => this.ring()?.nativeElement.classList.remove('down');
  private leave = () => {
    this.visible = false;
    this.lastTarget = null;
    this.setOpacity('0');
  };
  private setOpacity(o: string) {
    const r = this.ring()?.nativeElement;
    const d = this.dot()?.nativeElement;
    if (r) r.style.opacity = o;
    if (d) d.style.opacity = o;
  }

  private tick = () => {
    this.raf = 0;
    if (this.spotDirty) {
      this.spotDirty = false;
      const s = this.spot()?.nativeElement;
      if (s) {
        s.style.setProperty('--mx', `${this.x}px`);
        s.style.setProperty('--my', `${this.y}px`);
      }
    }
    const d = this.dot()?.nativeElement;
    const r = this.ring()?.nativeElement;
    if (!d && !r) return;
    const dx = this.x - this.rx;
    const dy = this.y - this.ry;
    const settling = Math.abs(dx) > 0.15 || Math.abs(dy) > 0.15;
    if (settling) {
      this.rx += dx * 0.22;
      this.ry += dy * 0.22;
    } else {
      this.rx = this.x;
      this.ry = this.y;
    }
    if (d) d.style.transform = `translate3d(${this.x}px, ${this.y}px, 0)`;
    if (r) r.style.transform = `translate3d(${this.rx}px, ${this.ry}px, 0)`;
    if (settling && this.visible) this.schedule();
  };
}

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
