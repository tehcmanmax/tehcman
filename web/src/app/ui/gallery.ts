import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { I18n, TPipe } from '../core/i18n';
import { Photo, photoUrl } from '../core/photos';
import { Site } from '../core/stores';
import { Icon } from './icon';

type Shot = { id: string; data: Photo; ratio: number; thumb: string; full: string; place: string; caption: string };

/**
 * "Away from the keyboard": a swipeable strip of personal photos with a full-screen viewer.
 * Photos are managed in /admin → Site content → Photos. The section hides itself when there are none.
 */
@Component({
  selector: 'app-gallery',
  imports: [TPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shots().length) {
      <section id="life" class="life" aria-labelledby="life-title">
        <div class="section-head">
          <div>
            <h2 class="section-title" id="life-title">{{ 'sec.life' | t }}</h2>
            <p class="life-sub">{{ 'life.sub' | t }}</p>
          </div>
          <div class="life-arrows">
            <button type="button" (click)="page(-1)" [disabled]="atStart()" [attr.aria-label]="'life.prev' | t">
              <app-icon name="chevron-left" [size]="20" />
            </button>
            <button type="button" (click)="page(1)" [disabled]="atEnd()" [attr.aria-label]="'life.next' | t">
              <app-icon name="chevron-right" [size]="20" />
            </button>
          </div>
        </div>
        <ul class="life-strip" #strip (scroll)="edges()">
          @for (p of shots(); track p.id; let i = $index) {
            <li class="life-card" [style.--ratio]="p.ratio">
              <button type="button" (click)="open(i)" [attr.aria-label]="'life.open' | t: { name: p.place || p.caption || i + 1 }">
                <img [src]="p.thumb" [attr.width]="p.data.w" [attr.height]="p.data.h" [alt]="p.caption || p.place" loading="lazy" decoding="async" draggable="false" />
              </button>
              @if (p.place || p.data.date) {
                <p class="life-meta">
                  <span>{{ p.place }}</span>
                  @if (p.data.date) { <time>{{ p.data.date }}</time> }
                </p>
              }
            </li>
          }
        </ul>
      </section>
    }

    <dialog #viewer class="lightbox" aria-labelledby="lightbox-caption" (close)="closed()" (cancel)="close()" (keydown)="key($event)">
      @if (current(); as p) {
        <div class="lightbox-bar">
          <span class="font-mono">{{ 'life.count' | t: { i: index() + 1, n: shots().length } }}</span>
          <button type="button" class="lightbox-btn" (click)="close()" [attr.aria-label]="'life.close' | t" autofocus>
            <app-icon name="x" [size]="20" />
          </button>
        </div>
        <div class="lightbox-stage" (click)="stageClick($event)" (pointerdown)="down($event)" (pointerup)="up($event)" (pointercancel)="start = null">
          @for (s of [p]; track s.id) {
            <img [attr.src]="isOpen() ? s.full : null" [attr.width]="s.data.w" [attr.height]="s.data.h" [alt]="s.caption || s.place" draggable="false"
              [style.background-image]="'url(' + s.thumb + ')'" />
          }
          @if (shots().length > 1) {
            <button type="button" class="lightbox-btn lightbox-prev" (click)="step(-1)" [attr.aria-label]="'life.photo.prev' | t">
              <app-icon name="chevron-left" [size]="22" />
            </button>
            <button type="button" class="lightbox-btn lightbox-next" (click)="step(1)" [attr.aria-label]="'life.photo.next' | t">
              <app-icon name="chevron-right" [size]="22" />
            </button>
          }
        </div>
        <div class="lightbox-caption" id="lightbox-caption" aria-live="polite">
          <p>
            <strong>{{ p.place }}</strong>
            @if (p.data.date) { <time>{{ p.data.date }}</time> }
          </p>
          @if (p.caption) { <p>{{ p.caption }}</p> }
        </div>
      }
    </dialog>
  `,
})
export class Gallery {
  private site = inject(Site);
  private i18n = inject(I18n);
  private strip = viewChild<ElementRef<HTMLUListElement>>('strip');
  private viewer = viewChild.required<ElementRef<HTMLDialogElement>>('viewer');

  shots = computed<Shot[]>(() =>
    this.site
      .items<Photo>('photo')
      .filter((p) => p.data?.v)
      .map((p) => ({
        id: p.id,
        data: p.data,
        // Clamp extreme panoramas / tall shots so the strip keeps an even rhythm.
        ratio: Math.min(1.8, Math.max(0.62, (p.data.w || 4) / (p.data.h || 3))),
        thumb: photoUrl(p.id, p.data, true),
        full: photoUrl(p.id, p.data),
        place: this.i18n.loc(p.data, 'place'),
        caption: this.i18n.loc(p.data, 'caption'),
      })),
  );
  index = signal(0);
  current = computed<Shot | undefined>(() => this.shots()[this.index()]);
  isOpen = signal(false);
  atStart = signal(true);
  atEnd = signal(false);
  start: { x: number; y: number } | null = null;
  private opener: HTMLElement | null = null;

  constructor() {
    // Re-measure the bleed and the arrow state whenever the list or the window changes size.
    effect(() => {
      this.shots();
      untracked(() => requestAnimationFrame(() => this.layout()));
    });
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const ro = new ResizeObserver(() => this.layout());
      ro.observe(document.documentElement);
      destroy.onDestroy(() => ro.disconnect());
    });
    // Warm the cache for the neighbours so stepping through feels instant.
    effect(() => {
      const list = this.shots();
      if (!this.isOpen() || list.length < 2) return;
      const i = this.index();
      for (const d of [1, -1]) new Image().src = list[(i + d + list.length) % list.length].full;
    });
  }

  /** Lets the strip run to the viewport edges while its first photo lines up with the page column. */
  private layout() {
    const el = this.strip()?.nativeElement;
    const col = el?.parentElement;
    if (!el || !col) return;
    const r = col.getBoundingClientRect();
    el.style.setProperty('--bleed-l', `${Math.max(0, r.left)}px`);
    el.style.setProperty('--bleed-r', `${Math.max(0, document.documentElement.clientWidth - r.right)}px`);
    this.edges();
  }

  edges() {
    const el = this.strip()?.nativeElement;
    if (!el) return;
    this.atStart.set(el.scrollLeft <= 4);
    this.atEnd.set(el.scrollLeft + el.clientWidth >= el.scrollWidth - 4);
  }

  page(dir: 1 | -1) {
    const el = this.strip()?.nativeElement;
    if (!el) return;
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: smooth ? 'smooth' : 'auto' });
  }

  open(i: number) {
    this.opener = document.activeElement as HTMLElement | null;
    this.index.set(i);
    this.isOpen.set(true);
    this.viewer().nativeElement.showModal();
  }

  close() {
    this.viewer().nativeElement.close();
  }

  closed() {
    this.isOpen.set(false);
    this.start = null;
    // Return focus to the photo that was opened, and keep it in view.
    const card = this.strip()?.nativeElement.children[this.index()] as HTMLElement | undefined;
    const target = (card?.querySelector('button') as HTMLElement | null) ?? this.opener;
    target?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  step(d: number) {
    const n = this.shots().length;
    if (n) this.index.update((i) => (i + d + n) % n);
  }

  key(e: KeyboardEvent) {
    if (e.key === 'ArrowRight') this.step(1);
    else if (e.key === 'ArrowLeft') this.step(-1);
    else return;
    e.preventDefault();
  }

  /** Clicking the dark area around the photo closes the viewer. */
  stageClick(e: MouseEvent) {
    if (e.target === e.currentTarget) this.close();
  }

  down(e: PointerEvent) {
    if (e.pointerType !== 'mouse') this.start = { x: e.clientX, y: e.clientY };
  }

  up(e: PointerEvent) {
    if (!this.start) return;
    const dx = e.clientX - this.start.x;
    const dy = e.clientY - this.start.y;
    this.start = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) this.step(dx < 0 ? 1 : -1);
    else if (dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.4) this.close();
  }
}
