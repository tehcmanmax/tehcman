import { ChangeDetectionStrategy, Component, ElementRef, inject, input, signal } from '@angular/core';

let nextLogoId = 0;

/**
 * Animated "MD" monogram: the strokes draw themselves on load, a terminal caret blinks,
 * and hovering redraws it with a colour sweep.
 */
@Component({
  selector: 'app-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      [attr.width]="size()"
      [attr.height]="size()"
      viewBox="0 0 56 48"
      class="logo"
      [class.redraw]="redraw()"
      (mouseenter)="again()"
      role="img"
      aria-label="MD logo"
    >
      <defs>
        <linearGradient [attr.id]="gradId" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stop-color="var(--accent)" />
          <stop offset="1" stop-color="#a78bfa" />
        </linearGradient>
      </defs>
      <path class="s s1" pathLength="1" [attr.stroke]="'url(#' + gradId + ')'" d="M6 38V10l9 14 9-14v28" />
      <path class="s s2" pathLength="1" [attr.stroke]="'url(#' + gradId + ')'" d="M30 10h5a14 14 0 0 1 0 28h-5z" />
      <rect class="caret" x="47" y="34" width="7" height="4" rx="1" />
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .s {
      fill: none;
      stroke-width: 4.5;
      stroke-linecap: round;
      stroke-linejoin: round;
      stroke-dasharray: 1;
      stroke-dashoffset: 1;
      animation: draw 1.1s cubic-bezier(0.65, 0, 0.35, 1) forwards;
    }
    .s2 {
      animation-delay: 0.45s;
    }
    .caret {
      fill: var(--accent);
      opacity: 0;
      animation:
        show 0s 1.4s forwards,
        blink 1.1s 1.4s steps(1) infinite;
    }
    .redraw .s {
      animation: draw 0.9s cubic-bezier(0.65, 0, 0.35, 1) forwards;
    }
    .redraw .s2 {
      animation-delay: 0.2s;
    }
    @keyframes draw {
      from {
        stroke-dashoffset: 1;
      }
      to {
        stroke-dashoffset: 0;
      }
    }
    @keyframes show {
      to {
        opacity: 1;
      }
    }
    @keyframes blink {
      50% {
        opacity: 0;
      }
    }
  `,
})
export class Logo {
  private host: ElementRef<HTMLElement> = inject(ElementRef);
  readonly gradId = `md-lg-${++nextLogoId}`;
  size = input(44);
  redraw = signal(false);
  private busy = false;
  again() {
    if (this.busy) return;
    this.busy = true;
    this.redraw.set(false);
    requestAnimationFrame(() => {
      // restart the CSS animation by toggling the class on the next frame
      const el = this.host.nativeElement.querySelectorAll<SVGPathElement>('.s');
      el.forEach((p: SVGPathElement) => (p.style.animation = 'none'));
      requestAnimationFrame(() => {
        el.forEach((p: SVGPathElement) => (p.style.animation = ''));
        this.redraw.set(true);
        setTimeout(() => (this.busy = false), 1000);
      });
    });
  }
}
